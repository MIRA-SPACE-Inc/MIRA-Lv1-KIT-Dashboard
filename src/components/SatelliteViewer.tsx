import {tx} from '../i18n';
import { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei/core/OrbitControls';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as THREE from 'three';
import { FiBox, FiCrosshair, FiMaximize, FiMinus, FiPlus, FiRotateCcw, FiUpload, FiSettings, FiX } from 'react-icons/fi';
import type { Attitude } from '../lib/attitude';
import { AttitudeSmoother, predictQuat } from '../lib/attitudeSmoother';
import type { AttitudeFrameRef } from '../hooks/useMiraTelemetry';
import { ATTITUDE_POLL_MS } from '../mission/firmware';
import { useMiraTheme } from '../theme';
import { EARTH_TEXTURE_DATA_URI } from '../assets/earthTexture';

function dispose(model: THREE.Object3D) { model.traverse(node => { if (node instanceof THREE.Sprite) node.material.dispose(); if (node instanceof THREE.Mesh) { node.geometry.dispose(); const mats = Array.isArray(node.material) ? node.material : [node.material]; mats.forEach(m => { Object.values(m).forEach(value => { if(value instanceof THREE.Texture) value.dispose(); }); m.dispose(); }); } }); }
// Exploded view: one entry per top-level scene child that moves apart.
// dir is a unit vector in glTF space (Y-up; Blender Z is glTF +Y, Blender Y is glTF -Z).
// dist is a fraction of the model extent, converted to model units in normalizeModel.
type ExplodePart = { node: THREE.Object3D; base: THREE.Vector3; dir: THREE.Vector3; dist: number };
/** Exploded-view cap: the toggle opens to only 35% of the original full
 *  separation (exploded = 0.35); off stays fully assembled. Single source
 *  of truth — the boolean `exploded` prop is converted to this value in
 *  SatelliteViewer below and clamped again in Model, so no caller can
 *  separate the parts further. */
export const EXPLODE_MAX = 0.35;
/** Bundled models — both must be the same Blender v2 export, or the
 *  assembled and exploded views will not match. The exterior
 *  (mira-launchpad-engraved-web-exterior-v2.glb, 3.4 MB) paints first; the
 *  full model (mira-launchpad-engraved-web-v2.glb, ~19 MB) is preloaded in
 *  the background and then becomes the one model for both views. A v1 full
 *  GLB (14 MB, different solar panel / engraving) must NOT be used here. */
const EXTERIOR_MODEL_URL = '/models/mira-lv1.glb';
const FULL_MODEL_URL = '/models/mira-lv1-full.glb';
// GLTFLoader renames every node at load time (three.js PropertyBinding.sanitizeNodeName:
// whitespace -> '_', and '.', ':', '/', '[', ']' are stripped). The names seen at runtime are
// therefore 'S-SIDE_(X)' and 'PCB_assembly_origin', NOT the 'S-SIDE (X)' / 'PCB assembly origin'
// written in the GLB file. Match against the name with '_' restored to a space, so the
// patterns below keep working for both the bundled GLBs and user-uploaded ones.
// (This was the side-panel bug: the old code tested the raw GLB names, so the four S-SIDE
// patterns never matched and only TOP/BOTTOM moved.)
// TOP group — one lump: the S-Top frame and everything mounted on it.
// The solar panel (two 82x40 mm half-cells, centre gold busbar, 82 fingers)
// is a separate top-level node in the bundled v2 full GLB ('SolarPanel_80x80',
// one mesh) while the frame is 'S-Top (Z)'. They MUST share one direction
// and one distance, so at full explode the panel rides with the frame instead
// of lifting off it and reading as a second, separate piece. (Before, S-Top
// moved 0.8 and SolarPanel 1.05, so the panel floated 0.25 further up than
// the frame.) The /^Solar/ pattern also covers a re-export that splits the
// panel into separate top-level nodes (SolarCell, SolarBusbar, fingers, ...):
// every solar piece gets the same TOP motion, so the cells can never split
// apart from each other either.
type ExplodeSpec = { dir: [number, number, number]; dist: number };
const TOP_EXPLODE: ExplodeSpec = { dir: [0, 1, 0], dist: 0.8 };
const BOTTOM_EXPLODE: ExplodeSpec = { dir: [0, -1, 0], dist: 0.85 };
// Side faces in glTF space (body +Y is glTF -Z, body -Y is glTF +Z).
const PLUS_X_EXPLODE: ExplodeSpec = { dir: [1, 0, 0], dist: 0.8 };
const MINUS_X_EXPLODE: ExplodeSpec = { dir: [-1, 0, 0], dist: 0.8 };
const PLUS_Y_EXPLODE: ExplodeSpec = { dir: [0, 0, -1], dist: 0.8 };
const MINUS_Y_EXPLODE: ExplodeSpec = { dir: [0, 0, 1], dist: 0.8 };
// Screws travel the same direction as their panel but a little further,
// so they read as backed out of the panel instead of still seated in it:
// 0.93 vs the panel's 0.8 is ~4.6 mm extra at full explode (0.35 cap on a
// 100 mm cube) — just clear of the panel, not flying away from it.
const screwExplode = (panel: ExplodeSpec): ExplodeSpec => ({ dir: panel.dir, dist: 0.93 });
function explodeSpecFor(rawName: string): ExplodeSpec | null {
  const name = rawName.replace(/_/g, ' ');
  if (/^S-Top/.test(name)) return TOP_EXPLODE;
  if (/^Solar/.test(name)) return TOP_EXPLODE;
  if (/^S-Bottom|^Bottom V1/.test(name)) return BOTTOM_EXPLODE;
  if (/^S-SIDE \(X\)/.test(name)) return PLUS_X_EXPLODE;
  if (/^S-SIDE \(-X\)/.test(name)) return MINUS_X_EXPLODE;
  if (/^S-SIDE \(Y\)/.test(name)) return PLUS_Y_EXPLODE;
  if (/^S-SIDE \(-Y\)/.test(name)) return MINUS_Y_EXPLODE;
  // The PCB assembly does NOT move in the exploded view (it used to drop
  // 0.35): the board, ESP32-CAM, camera bracket assembly and every socket
  // on it stay exactly where they are assembled, and only the panels (with
  // their mounted parts) separate around it. No spec for 'PCB assembly'
  // here, and the wire A-endpoints below need no socket displacement.
  // Parts mounted on a panel ride with that panel, so they stay attached
  // to it for the whole exploded view instead of floating where the panel
  // used to be. They are all top-level nodes in the GLB, not panel
  // children, so each one needs its panel's direction and distance here —
  // one lump, like S-Top + solar. Their wire B-endpoints are children of
  // these nodes, so the dynamic wires below stretch to follow them.
  // Bottom panel: TCS34725 colour module ('R1.001', sanitised to 'R1001'
  // by GLTFLoader) over its colour window, the LiPo battery in the bottom
  // bay (pouch, label and both holder clips are separate top-level
  // nodes), and the kill switch in its bottom slot (body + lever).
  if (/^R1\.?001/.test(name)) return BOTTOM_EXPLODE;
  if (/^Battery/.test(name)) return BOTTOM_EXPLODE;
  if (/^KillSwitch/.test(name)) return BOTTOM_EXPLODE;
  // +X face: ToF distance module behind its slot (module, sensor block
  // and header are separate nodes) and its optical-head housing
  // ('Optical head - housing', low on the +X wall around the ToF sensor).
  if (/^ToF (Module|Sensor|Header)/.test(name)) return PLUS_X_EXPLODE;
  if (/^Optical head/.test(name)) return PLUS_X_EXPLODE;
  // The camera does NOT ride the +X panel: 'S-CAM-Bracket', the OV2640
  // lens / FPC ribbon / stiffener / bracket screws and the ESP32-CAM (in
  // the PCB assembly) all stay fixed together on the PCB side, so the
  // lens never separates from the bracket or the ESP32 in the exploded
  // view. (S-CAM-Bracket used to get PLUS_X_EXPLODE here, which pulled
  // the bracket off the static lens/ESP32.)
  // CdS light sensors, one inside the top of each wall (engraving
  // 'CdS 1..4'): CdS1 +X, CdS2 +Y, CdS3 -X, CdS4 -Y.
  if (/^CdS1/.test(name)) return PLUS_X_EXPLODE;
  if (/^CdS2/.test(name)) return PLUS_Y_EXPLODE;
  if (/^CdS3/.test(name)) return MINUS_X_EXPLODE;
  if (/^CdS4/.test(name)) return MINUS_Y_EXPLODE;
  // -Y face: state-LED strip behind the three LED domes (R/G/B).
  if (/^LED (Strip|Dome)/.test(name)) return MINUS_Y_EXPLODE;
  // M3 screws, four per side panel plus four in the bottom face, named
  // for their face ('Screw_M3_+X_00', 'Screw_M3_-Y4th_flap-fitted_15',
  // 'Screw_M3_-Z_16', ...): same direction as the panel, slightly
  // further (see screwExplode). The bottom screws were missing here --
  // the pattern only matched [XY] faces, so they stayed behind in the
  // assembled position while the bottom panel dropped away.
  const screw = /^Screw M3 ([+-][XYZ])/.exec(name);
  if (screw) {
    if (screw[1] === '+X') return screwExplode(PLUS_X_EXPLODE);
    if (screw[1] === '-X') return screwExplode(MINUS_X_EXPLODE);
    if (screw[1] === '+Y') return screwExplode(PLUS_Y_EXPLODE);
    if (screw[1] === '-Y') return screwExplode(MINUS_Y_EXPLODE);
    if (screw[1] === '-Z') return screwExplode(BOTTOM_EXPLODE);
    return screwExplode(TOP_EXPLODE);
  }
  return null;
}
// Dynamic wires for the exploded view. The full GLB carries 29 static
// Wire_* tube meshes plus named endpoint empties: Wire_*_A at the PCB
// socket, Wire_*_B at the part (a child of the part, so it rides with
// the solar panel / colour module / ToF module / CdS / LED strip /
// battery / kill switch when they move with their panels). A static
// mesh cannot stretch, so while the model is exploded at all the static
// meshes are hidden and each wire is redrawn as a Catmull-Rom tube
// between its two endpoints, rebuilt whenever the explode amount changes
// — the wire stays attached to socket and part and lengthens smoothly
// with the animation. Fully assembled, the original static meshes show.
//
// Endpoint / routing quirks of the GLB contract, handled here:
// - The A empties are top-level (not children of the PCB), but the PCB
//   itself no longer moves during explode, so the socket end stays put
//   and only the B end (on the moving panel part) displaces.
// - Control points are sampled from the static mesh itself (vertex
//   centroids binned along the A->B axis), so the redrawn tube keeps the
//   original routing, and each control point blends the B displacement
//   with a smoothstep, so the ends move exactly with socket/part and
//   the middle stretches between them.
// - The kill-switch leads are named Wire_KillSw_A / Wire_KillSw_B — the
//   mesh names themselves end in _A/_B, with endpoints
//   Wire_KillSw_A_A/_B and Wire_KillSw_B_A/_B. They must not be filtered
//   out as endpoint empties (that was the exploded-view disconnect: the
//   static meshes stayed behind while the bottom panel carried the
//   switch away). Endpoint empties have no mesh, so instanceof Mesh is
//   the only filter needed; a wire is then kept only if both of its
//   endpoint nodes exist.
// - The ToF leads are the exception to sampled control points: their
//   static route leaves the J11 socket, runs west past the PCB edge,
//   drops below the board and crosses under it to the +X module. Binning
//   along the A->B axis loses that westward detour (it projects behind
//   A), so the redrawn tube cut diagonally through the PCB. ToF wires
//   therefore get explicit routing points around/under the measured
//   PCB carrier bounds (see tofControls below).
// - The battery and colour leads have the same westward detour as ToF
//   (socket -> west past the PCB edge -> down the west gap -> under /
//   across the bottom bay), which axis binning also loses: the first
//   sampled centroid already sits under the board, so the redrawn tube
//   cut diagonally through the PCB's west edge. They also end in an
//   overshoot hook in the static model: the bundle runs a little past
//   its socket (over the battery pouch top / over the colour module
//   top) and curves back down into it, like the ToF cable looping over
//   its plug -- binning clamps that overshoot too (it projects past
//   B). Both modules therefore get explicit routing points like ToF
//   (see batteryControls / colorControls below), ending in the hook;
//   the hook points' t values are close to 1, so the hook rides with
//   the bottom panel in explode.
// - All three explicit-routed modules (ToF / battery / colour) are
//   twisted bundles in the static model, so their redraw must twist
//   too. The explicit points are generated from the bundle CENTRE
//   endpoints (mean of the leads' A / B pins), identical for every
//   lead in the module, with only the first/last point swapped back
//   to the lead's own pin; each lead then winds helically around that
//   shared centreline (see TWIST_BUNDLES). Generating the points per
//   lead instead left battery/colour as parallel lines, and winding
//   ToF around its own pin-offset centreline (pin spacing ~2 mm >
//   helix diameter) never actually intertwined the leads -- the
//   exploded cables read as untwisted next to the sampled modules.
type WireControlPoint = { point: THREE.Vector3; t: number };
// Every module is a twisted bundle in the static model, so every
// redrawn lead winds helically around its bundle's shared centreline
// (explicit routing for ToF/battery/colour, sampled-mean centreline
// for the rest -- averaging the strands' binned centrelines cancels
// the twist). Sampling each strand on its own (12 axis bins) destroys
// the twist phase, and the redrawn tubes then pass through each
// other. Parameters match the static model (fix_wire_clearance.py,
// which searched phase/taper for wire-vs-wire clearance): pitchMm,
// helix radiusMm, wire radius wireMm, phase direction (colour -1 so
// strands fan out to the header in pin order without crossing),
// global phaseDeg, end taperMm, and endScaleA (tube radius scale at
// the socket end; battery 0.68 because its socket pins are 1.26 mm
// apart but the wire is 1.6 mm in diameter). Helix radii are larger
// than the just-touching value: closest points of helical strands
// sit at different arc parameters, so a just-touching radius lets
// strands pass through each other where they cross.
type TwistBundle = {
  prefix: string; leads: string[]; pitchMm: number; radiusMm: number;
  wireMm: number; direction: number; phaseDeg: number; taperMm: number;
  endScaleA: number; explicit?: 'tof' | 'battery' | 'color' | 'solar';
};
const TWIST_BUNDLES: TwistBundle[] = [
  { prefix: 'Wire_Battery_', leads: ['Pos', 'Neg'], pitchMm: 16, radiusMm: 1.0, wireMm: 0.8, direction: 1, phaseDeg: 180, taperMm: 8, endScaleA: 0.68, explicit: 'battery' },
  { prefix: 'Wire_Solar_', leads: ['Pos', 'Neg'], pitchMm: 22, radiusMm: 1.0, wireMm: 0.8, direction: 1, phaseDeg: 185, taperMm: 8, endScaleA: 0.88, explicit: 'solar' },
  { prefix: 'Wire_KillSw_', leads: ['A', 'B'], pitchMm: 18, radiusMm: 0.75, wireMm: 0.6, direction: 1, phaseDeg: 90, taperMm: 8, endScaleA: 0.88 },
  { prefix: 'Wire_Color_', leads: ['VCC', 'GND', 'SCL', 'SDA', 'LED'], pitchMm: 18, radiusMm: 1.25, wireMm: 0.5, direction: -1, phaseDeg: 0, taperMm: 8, endScaleA: 0.88, explicit: 'color' },
  { prefix: 'Wire_ToF_', leads: ['VCC', 'GND', 'SCL', 'SDA'], pitchMm: 18, radiusMm: 0.95, wireMm: 0.5, direction: 1, phaseDeg: 315, taperMm: 8, endScaleA: 0.88, explicit: 'tof' },
  { prefix: 'Wire_LED_R_', leads: ['Anode', 'Cath'], pitchMm: 20, radiusMm: 0.65, wireMm: 0.5, direction: 1, phaseDeg: 15, taperMm: 8, endScaleA: 0.88 },
  { prefix: 'Wire_LED_G_', leads: ['Anode', 'Cath'], pitchMm: 20, radiusMm: 0.65, wireMm: 0.5, direction: 1, phaseDeg: 175, taperMm: 8, endScaleA: 0.88 },
  { prefix: 'Wire_LED_B_', leads: ['Anode', 'Cath'], pitchMm: 20, radiusMm: 0.65, wireMm: 0.5, direction: 1, phaseDeg: 85, taperMm: 8, endScaleA: 0.88 },
  { prefix: 'Wire_CdS1_', leads: ['Pos', 'Neg'], pitchMm: 20, radiusMm: 0.65, wireMm: 0.5, direction: 1, phaseDeg: 90, taperMm: 8, endScaleA: 0.88 },
  { prefix: 'Wire_CdS2_', leads: ['Pos', 'Neg'], pitchMm: 20, radiusMm: 0.65, wireMm: 0.5, direction: 1, phaseDeg: 10, taperMm: 8, endScaleA: 0.88 },
  { prefix: 'Wire_CdS3_', leads: ['Pos', 'Neg'], pitchMm: 20, radiusMm: 0.65, wireMm: 0.5, direction: 1, phaseDeg: 30, taperMm: 8, endScaleA: 0.88 },
  { prefix: 'Wire_CdS4_', leads: ['Pos', 'Neg'], pitchMm: 20, radiusMm: 0.65, wireMm: 0.5, direction: 1, phaseDeg: 70, taperMm: 8, endScaleA: 0.88 },
];
type DynamicWire = {
  mesh: THREE.Mesh;
  bNode: THREE.Object3D;
  a0: THREE.Vector3;
  b0: THREE.Vector3;
  // Shared bundle centreline controls (centre endpoints, not pins).
  controls: WireControlPoint[];
  tube: THREE.Mesh;
  radius: number;
  extent: number;
  bundle?: TwistBundle;
  leadIndex: number;
};
type WireRig = { group: THREE.Group; wires: DynamicWire[]; lastExplode: number };
// Explicit under-PCB routing for the ToF leads, in scene-local units.
// pcb is the carrier board's bounds in the same space (measured from the
// GLB: roughly x -44..44 mm, y -3.4..-1.8 mm on the 100 mm cube). The
// wire leaves the socket westward above the board, drops clear of the
// west edge, crosses under the board ~3 mm below it (the static route's
// height, clear of the solder terminals hanging to ~-4.9 mm), and rises
// only at the module end, east of the board edge once exploded. The
// west drop sits 1 mm EAST of the carrier bounds' west face: those
// bounds include a thin artwork sliver west of the board's main west
// edge, and the static bundle descends in the gap between that edge
// and the -X wall's inner face -- dropping west of the bounds would
// put the (now twisted) tube inside the wall panel at small explode
// amounts. BVH simulation of this route over explode 0.02..0.35
// (check_dynamic_final4.py) shows no carrier/wall overlap. The t values double as the smoothstep displacement
// weights: the west points barely move (so the drop stays west of the
// board at every explode amount instead of being dragged east through
// it), the module end moves fully with the +X panel.
function tofControls(a0: THREE.Vector3, b0: THREE.Vector3, pcb: THREE.Box3, extent: number): WireControlPoint[] {
  const westX = pcb.min.x + extent * 0.01;
  const eastX = pcb.max.x - extent * 0.02;
  // Colour bundle runs 1.2 mm lower under the board (static routes:
  // colour z43, ToF z44.2 in model mm) so the two bundles do not
  // pass through each other on the under-PCB run.
  const underY = pcb.min.y - extent * 0.024;
  const zAt = (f: number) => a0.z + (b0.z - a0.z) * f;
  const at = (x: number, y: number, z: number, t: number): WireControlPoint => ({ point: new THREE.Vector3(x, y, z), t });
  // Extra points along the under-board run keep the Catmull-Rom spline
  // flat at underY: with only the midpoint, the spline bulged up to
  // ~2 mm before the east drop, into the solder terminals under the
  // board.
  return [
    { point: a0, t: 0 },
    at(westX, a0.y, zAt(0.35), 0.03),
    at(westX, (a0.y + underY) / 2, zAt(0.55), 0.05),
    at(westX, underY, zAt(0.7), 0.08),
    at(westX + (eastX - westX) * 0.25, underY, zAt(0.95), 0.22),
    at((westX + eastX) / 2, underY, zAt(1.05), 0.4),
    at(eastX - extent * 0.2, underY, zAt(1.08), 0.68),
    at(eastX - extent * 0.08, underY, b0.z, 0.78),
    at(eastX, underY, b0.z, 0.85),
    { point: b0, t: 1 },
  ];
}
// Explicit routing for the battery / colour leads, mirroring the
// static model's route like tofControls does for ToF: west past the
// PCB edge, down the west gap (same westX as ToF), then across the
// bottom bay -- battery over the bottom-structure ribs, colour under
// the PCB -- ending in the overshoot hook: a little past the socket
// (battery: over the pouch top, 3.3 mm past B; colour: over the module
// top, 6.8 mm past B) and curving back down into it. Hook offsets are
// [dx, dy] in mm from B (x east, y up; each lead keeps its own pin z).
// t values double as displacement weights: west points barely move (the
// drop stays west of the board), hook points move with the bottom
// panel. Heights keep the leads clear of the ribs (top ~7 mm above B)
// and of the pouch/module top in the assembled position.
function hookPoints(kind: 'battery' | 'color', b0: THREE.Vector3, extent: number): WireControlPoint[] {
  const mm = extent / 100;
  const offsets: [number, number, number][] = kind === 'battery'
    ? [[-1.8, 7.2, 0.84], [1.9, 7.6, 0.88], [3.3, 6.6, 0.92], [2.0, 5.8, 0.96], [0.6, 3.8, 0.98]]
    : [[1.5, 9.3, 0.84], [5.5, 6.8, 0.88], [6.8, 4.6, 0.92], [4.0, 3.0, 0.96], [1.4, 1.6, 0.98]];
  return [
    ...offsets.map(([dx, dy, t]) => ({ point: new THREE.Vector3(b0.x + dx * mm, b0.y + dy * mm, b0.z), t })),
    { point: b0, t: 1 },
  ];
}
function batteryControls(a0: THREE.Vector3, b0: THREE.Vector3, pcb: THREE.Box3, extent: number): WireControlPoint[] {
  const mm = extent / 100;
  const westX = pcb.min.x + extent * 0.01;
  const zAt = (f: number) => a0.z + (b0.z - a0.z) * f;
  const at = (x: number, y: number, z: number, t: number): WireControlPoint => ({ point: new THREE.Vector3(x, y, z), t });
  return [
    { point: a0, t: 0 },
    at(westX, a0.y, a0.z, 0.03),
    at(westX, (a0.y + b0.y) / 2 + 8 * mm, zAt(0.3), 0.06),
    at(westX, b0.y + 16 * mm, zAt(0.55), 0.1),
    at(b0.x - 13 * mm, b0.y + 10 * mm, zAt(0.72), 0.35),
    at(b0.x - 9 * mm, b0.y + 7.2 * mm, b0.z, 0.62),
    ...hookPoints('battery', b0, extent),
  ];
}
function colorControls(a0: THREE.Vector3, b0: THREE.Vector3, pcb: THREE.Box3, extent: number): WireControlPoint[] {
  const mm = extent / 100;
  const westX = pcb.min.x + extent * 0.01;
  const underY = pcb.min.y - extent * 0.036;
  const zAt = (f: number) => a0.z + (b0.z - a0.z) * f;
  const at = (x: number, y: number, z: number, t: number): WireControlPoint => ({ point: new THREE.Vector3(x, y, z), t });
  return [
    { point: a0, t: 0 },
    at(westX, a0.y, zAt(0.2), 0.03),
    at(westX, (a0.y + underY) / 2, zAt(0.45), 0.05),
    at(westX, underY, zAt(0.65), 0.08),
    at(westX + (b0.x - westX) * 0.3, underY, zAt(0.85), 0.25),
    at((westX + b0.x) / 2, underY, zAt(0.85), 0.45),
    at(b0.x - 8 * mm, underY, zAt(0.93), 0.62),
    at(b0.x - 3 * mm, b0.y + 15 * mm, b0.z, 0.76),
    ...hookPoints('color', b0, extent),
  ];
}
// Explicit centreline for the solar pair, mirroring the static route:
// west wall up, then a near-vertical approach into the panel-centre
// pads. The sampled-mean centreline approaches diagonally along the
// pin axis (pads are +/-1 mm in x), so the strands converged and
// passed through each other at the pads. Offsets are mm from the
// socket centre in glTF axes (x east, y up, z south), t = arc weight.
function solarControls(a0: THREE.Vector3, b0: THREE.Vector3, extent: number): WireControlPoint[] {
  const mm = extent / 100;
  const offsets: [number, number, number, number][] = [
    [-3.8, 12, -2.8, 0.18], [-1, 26, -1.8, 0.38], [12, 36, 6.2, 0.62],
    [27.5, 38.5, 15.2, 0.82], [35, 39.5, 18.7, 0.92],
  ];
  return [
    { point: a0, t: 0 },
    ...offsets.map(([dx, dy, dz, t]) => ({
      point: new THREE.Vector3(a0.x + dx * mm, a0.y + dy * mm, a0.z + dz * mm), t,
    })),
    { point: b0, t: 1 },
  ];
}
function createWireRig(scene: THREE.Object3D, extent: number): WireRig | null {
  const byName = new Map<string, THREE.Object3D>();
  const wireMeshes: THREE.Mesh[] = [];
  let carrier: THREE.Object3D | null = null;
  scene.traverse(node => {
    if (!byName.has(node.name)) byName.set(node.name, node);
    // No _A/_B suffix filter: Wire_KillSw_A/_B are meshes (see above).
    if (node instanceof THREE.Mesh && /^Wire_/.test(node.name)) wireMeshes.push(node);
    if (!carrier && /^Carrier/.test(node.name)) carrier = node;
  });
  if (!wireMeshes.length) return null;
  // Update the WHOLE chain, parents included, before measuring anything.
  // Box3.setFromObject does not update ancestors (it calls
  // updateWorldMatrix(false, true)), while scene.worldToLocal does
  // update them -- so with only scene.updateMatrixWorld(true) here, the
  // carrier bounds were measured without the normalize scale (2/extent)
  // and then converted back WITH it, shrinking the PCB bounds ~20x to a
  // few mm around the origin. The ToF route then dropped at x ~-5 mm,
  // straight through the middle of the PCB, instead of west of it.
  scene.updateWorldMatrix(true, true);
  // PCB carrier bounds in scene-local space, for the ToF under-board
  // routing. Box3.setFromObject is world-space; with every matrixWorld
  // current (above), converting the corners back is exact.
  let pcbBounds: THREE.Box3 | null = null;
  if (carrier) {
    const world = new THREE.Box3().setFromObject(carrier);
    pcbBounds = new THREE.Box3(scene.worldToLocal(world.min), scene.worldToLocal(world.max));
  }
  // First pass: per-lead pins + binned static centrelines.
  type LeadInfo = {
    mesh: THREE.Mesh; bNode: THREE.Object3D;
    a0: THREE.Vector3; b0: THREE.Vector3;
    bins: (THREE.Vector3 | null)[];
  };
  const binCount = 12;
  const leads: LeadInfo[] = [];
  const vertex = new THREE.Vector3();
  for (const mesh of wireMeshes) {
    const aNode = byName.get(`${mesh.name}_A`);
    const bNode = byName.get(`${mesh.name}_B`);
    if (!aNode || !bNode) continue;
    const a0 = scene.worldToLocal(aNode.getWorldPosition(new THREE.Vector3()));
    const b0 = scene.worldToLocal(bNode.getWorldPosition(new THREE.Vector3()));
    const axis = b0.clone().sub(a0);
    const axisLengthSq = axis.lengthSq();
    if (!(axisLengthSq > 0)) continue;
    const bins = Array.from({ length: binCount }, () => ({ sum: new THREE.Vector3(), count: 0 }));
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i);
      mesh.localToWorld(vertex);
      scene.worldToLocal(vertex);
      const t = THREE.MathUtils.clamp(vertex.clone().sub(a0).dot(axis) / axisLengthSq, 0, 1);
      const bin = bins[Math.min(binCount - 1, Math.floor(t * binCount))];
      bin.sum.add(vertex);
      bin.count++;
    }
    leads.push({
      mesh, bNode, a0, b0,
      bins: bins.map(bin => bin.count ? bin.sum.divideScalar(bin.count) : null),
    });
  }
  if (!leads.length) return null;
  const leadByName = new Map(leads.map(lead => [lead.mesh.name, lead]));
  // Shared bundle centreline per module: explicit routing for
  // ToF/battery/colour, otherwise the mean of the strands' binned
  // centrelines (the twist cancels in the mean).
  const bundleControls = new Map<string, WireControlPoint[]>();
  for (const bundle of TWIST_BUNDLES) {
    const members = bundle.leads.map(lead => leadByName.get(`${bundle.prefix}${lead}`));
    if (members.some(member => !member)) continue;
    const centreA = new THREE.Vector3(); const centreB = new THREE.Vector3();
    for (const member of members) { centreA.add(member!.a0); centreB.add(member!.b0); }
    centreA.divideScalar(members.length); centreB.divideScalar(members.length);
    let controls: WireControlPoint[];
    if (bundle.explicit && pcbBounds) {
      controls = bundle.explicit === 'tof' ? tofControls(centreA, centreB, pcbBounds, extent)
        : bundle.explicit === 'battery' ? batteryControls(centreA, centreB, pcbBounds, extent)
        : bundle.explicit === 'solar' ? solarControls(centreA, centreB, extent)
        : colorControls(centreA, centreB, pcbBounds, extent);
    } else {
      controls = [{ point: centreA, t: 0 }];
      for (let i = 0; i < binCount; i++) {
        const t = (i + 0.5) / binCount;
        if (t < 0.08 || t > 0.92) continue;
        const mean = new THREE.Vector3(); let count = 0;
        for (const member of members) {
          const bin = member!.bins[i];
          if (bin) { mean.add(bin); count++; }
        }
        if (!count) continue;
        mean.divideScalar(count);
        if (mean.distanceTo(controls[controls.length - 1].point) > extent * 0.02) {
          controls.push({ point: mean, t });
        }
      }
      if (controls.length < 2) {
        controls.push({ point: centreA.clone().add(centreB).multiplyScalar(0.5), t: 0.5 });
      }
      controls.push({ point: centreB, t: 1 });
    }
    bundleControls.set(bundle.prefix, controls);
  }
  const group = new THREE.Group();
  group.name = 'DynamicWires';
  const wires: DynamicWire[] = [];
  for (const lead of leads) {
    const bundle = TWIST_BUNDLES.find(candidate =>
      candidate.leads.some(name => lead.mesh.name === `${candidate.prefix}${name}`));
    const controls = bundle ? bundleControls.get(bundle.prefix) : undefined;
    const leadIndex = bundle
      ? bundle.leads.findIndex(name => lead.mesh.name === `${bundle.prefix}${name}`) : -1;
    // Fallback (unknown wire): its own sampled centreline, no twist.
    const fallback: WireControlPoint[] = [{ point: lead.a0, t: 0 }];
    lead.bins.forEach((bin, i) => {
      const t = (i + 0.5) / binCount;
      if (bin && t >= 0.08 && t <= 0.92) fallback.push({ point: bin, t });
    });
    fallback.push({ point: lead.b0, t: 1 });
    const tube = new THREE.Mesh(new THREE.BufferGeometry(), lead.mesh.material);
    tube.name = `${lead.mesh.name}_dynamic`;
    tube.visible = false;
    tube.frustumCulled = false;
    group.add(tube);
    wires.push({
      mesh: lead.mesh, bNode: lead.bNode, a0: lead.a0, b0: lead.b0,
      controls: controls ?? fallback, tube,
      radius: extent * (bundle ? bundle.wireMm / 100
        : (/^Wire_(Battery|Solar|KillSw)/.test(lead.mesh.name) ? 0.008 : 0.005)),
      extent,
      bundle: controls ? bundle : undefined,
      leadIndex,
    });
  }
  if (!wires.length) return null;
  scene.add(group);
  return { group, wires, lastExplode: -1 };
}
function updateWireRig(model: THREE.Object3D, explodeCur: number) {
  const rig = model.userData.wireRig as WireRig | undefined;
  if (!rig) return;
  const active = explodeCur > 0.0005;
  for (const wire of rig.wires) {
    wire.mesh.visible = !active;
    wire.tube.visible = active;
  }
  if (!active) { rig.lastExplode = -1; return; }
  if (Math.abs(explodeCur - rig.lastExplode) < 0.0001) return;
  rig.lastExplode = explodeCur;
  const scene = rig.group.parent;
  if (!scene) return;
  model.updateMatrixWorld(true);
  // The socket (A) end never displaces: the PCB stays put in the
  // exploded view, so only the part (B) end moves, with its panel.
  const bCurrent = new THREE.Vector3();
  for (const wire of rig.wires) {
    bCurrent.copy(wire.bNode.getWorldPosition(new THREE.Vector3()));
    scene.worldToLocal(bCurrent);
    const dB = bCurrent.clone().sub(wire.b0);
    const points = wire.controls.map(({ point, t }) => {
      const w = t * t * (3 - 2 * t); // smoothstep: ends exact, middle stretches
      return point.clone().addScaledVector(dB, w);
    });
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const samples = curve.getSpacedPoints(160);
    const arc = [0];
    for (let i = 1; i < samples.length; i++) arc.push(arc[i - 1] + samples[i].distanceTo(samples[i - 1]));
    const total = arc[arc.length - 1] || 1;
    const mm = wire.extent / 100;
    const smooth = (x: number) => { const f = THREE.MathUtils.clamp(x, 0, 1); return f * f * (3 - 2 * f); };
    // Parallel-transport frame along the centreline (no flips at bends).
    const tangents: THREE.Vector3[] = [];
    const normals: THREE.Vector3[] = [];
    const binormals: THREE.Vector3[] = [];
    {
      const normal = new THREE.Vector3();
      for (let i = 0; i < samples.length; i++) {
        const prev = samples[Math.max(0, i - 1)];
        const next = samples[Math.min(samples.length - 1, i + 1)];
        const tangent = next.clone().sub(prev).normalize();
        tangents.push(tangent);
        if (i === 0) {
          const seed = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
          normal.copy(seed).addScaledVector(tangent, -seed.dot(tangent)).normalize();
        } else {
          normal.addScaledVector(tangent, -normal.dot(tangent));
          if (normal.lengthSq() < 1e-12) {
            const seed = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
            normal.copy(seed).addScaledVector(tangent, -seed.dot(tangent));
          }
          normal.normalize();
        }
        normals.push(normal.clone());
        binormals.push(new THREE.Vector3().crossVectors(tangent, normal));
      }
    }
    // Strand points: helix around the shared centreline with an
    // angular end blend -- angle/radius/axial offset interpolate
    // from the pin offset to the helix over taperMm of arc, so the
    // strand lands exactly on its pin without crossing its neighbours
    // while fanning out (a Cartesian offset blend crosses them).
    let strand = samples;
    if (wire.bundle) {
      const bundle = wire.bundle;
      const pitch = bundle.pitchMm * mm;
      const helixR = bundle.radiusMm * mm;
      const taper = bundle.taperMm * mm;
      const twists = total / pitch;
      const pinAt = (pin: THREE.Vector3, i: number) => {
        const offset = pin.clone().sub(samples[i]);
        const axial = offset.dot(tangents[i]);
        const radial = offset.addScaledVector(tangents[i], -axial);
        const r = radial.length();
        const angle = r > 1e-9 ? Math.atan2(radial.dot(binormals[i]), radial.dot(normals[i])) : null;
        return { axial, r, angle };
      };
      const aPin = wire.a0;
      const bPin = wire.b0.clone().add(dB);
      const pinA = pinAt(aPin, 0);
      const pinB = pinAt(bPin, samples.length - 1);
      const base = bundle.phaseDeg * Math.PI / 180
        + bundle.direction * wire.leadIndex * 2 * Math.PI / bundle.leads.length;
      const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
      const dA = pinA.angle === null ? 0 : wrap(pinA.angle - base);
      const dBend = pinB.angle === null ? 0 : wrap(pinB.angle - (base + 2 * Math.PI * twists));
      strand = samples.map((point, i) => {
        const wA = 1 - smooth(arc[i] / taper);
        const wB = smooth((arc[i] - (total - taper)) / taper);
        const theta = base + 2 * Math.PI * twists * (arc[i] / total) + dA * wA + dBend * wB;
        const r = helixR + (pinA.r - helixR) * wA + (pinB.r - helixR) * wB;
        const axial = pinA.axial * wA + pinB.axial * wB;
        return point.clone()
          .addScaledVector(tangents[i], axial)
          .addScaledVector(normals[i], Math.cos(theta) * r)
          .addScaledVector(binormals[i], Math.sin(theta) * r);
      });
      strand[0] = aPin.clone();
      strand[strand.length - 1] = bPin;
    }
    // Tube with a radius profile: tapered socket entry (endScaleA at
    // the A end, 0.88 at the B end, ramping to full over a few mm),
    // matching the static model so close-spaced pins clear each other.
    const scaleA = wire.bundle ? wire.bundle.endScaleA : 1;
    const rampA = (scaleA < 0.8 ? 8 : 4) * mm;
    const radiusAt = (i: number) => {
      let scale = 1 - (1 - scaleA) * (1 - smooth(arc[i] / rampA));
      scale = Math.min(scale, 1 - 0.12 * smooth((arc[i] - (total - 4 * mm)) / (4 * mm)));
      return wire.radius * scale;
    };
    const SEG = 8;
    const positions: number[] = [];
    const normalsOut: number[] = [];
    const indices: number[] = [];
    // Strand frame for the tube rings (parallel transport again).
    {
      const normal = new THREE.Vector3();
      for (let i = 0; i < strand.length; i++) {
        const prev = strand[Math.max(0, i - 1)];
        const next = strand[Math.min(strand.length - 1, i + 1)];
        const tangent = next.clone().sub(prev).normalize();
        if (i === 0) {
          const seed = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
          normal.copy(seed).addScaledVector(tangent, -seed.dot(tangent)).normalize();
        } else {
          normal.addScaledVector(tangent, -normal.dot(tangent));
          if (normal.lengthSq() < 1e-12) {
            const seed = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
            normal.copy(seed).addScaledVector(tangent, -seed.dot(tangent));
          }
          normal.normalize();
        }
        const binormal = new THREE.Vector3().crossVectors(tangent, normal);
        const rr = radiusAt(i);
        for (let k = 0; k < SEG; k++) {
          const a = 2 * Math.PI * k / SEG;
          const dir = normal.clone().multiplyScalar(Math.cos(a))
            .addScaledVector(binormal, Math.sin(a));
          const v = strand[i].clone().addScaledVector(dir, rr);
          positions.push(v.x, v.y, v.z);
          normalsOut.push(dir.x, dir.y, dir.z);
        }
        if (i > 0) {
          for (let k = 0; k < SEG; k++) {
            const a0 = (i - 1) * SEG + k;
            const b0 = (i - 1) * SEG + (k + 1) % SEG;
            indices.push(a0, b0, b0 + SEG, a0, b0 + SEG, a0 + SEG);
          }
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normalsOut, 3));
    geometry.setIndex(indices);
    wire.tube.geometry.dispose();
    wire.tube.geometry = geometry;
  }
}
// Simple stand-in PCB (green FR-4 board + ESP32-CAM, BME280, RTC modules) used only
// when the full model with the real PCB is not available. Sizes are in model units:
// the cube is ~0.1 units across, so the 80 mm board is ~0.08 units wide.
function attachFallbackPcb(normalized: THREE.Group) {
  const extent = (normalized.userData.explodeExtent ?? 0.1) as number;
  const scene = normalized.children[0];
  if (!scene) return;
  const pcb = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.8 * extent, 0.05 * extent, 0.8 * extent), new THREE.MeshStandardMaterial({ color: '#178a4e', roughness: 0.55, metalness: 0.1 }));
  pcb.add(board);
  const silver = new THREE.MeshStandardMaterial({ color: '#c8ccd2', roughness: 0.35, metalness: 0.7 });
  const esp32 = new THREE.Mesh(new THREE.BoxGeometry(0.28 * extent, 0.06 * extent, 0.2 * extent), silver);
  esp32.position.set(0.14 * extent, 0.055 * extent, -0.18 * extent);
  pcb.add(esp32);
  const cam = new THREE.Mesh(new THREE.BoxGeometry(0.14 * extent, 0.08 * extent, 0.14 * extent), new THREE.MeshStandardMaterial({ color: '#1a1d22', roughness: 0.5, metalness: 0.3 }));
  cam.position.set(0.02 * extent, 0.065 * extent, 0.2 * extent);
  pcb.add(cam);
  const rtc = new THREE.Mesh(new THREE.BoxGeometry(0.2 * extent, 0.05 * extent, 0.16 * extent), silver);
  rtc.position.set(-0.2 * extent, 0.05 * extent, -0.05 * extent);
  pcb.add(rtc);
  const gold = new THREE.Mesh(new THREE.BoxGeometry(0.5 * extent, 0.02 * extent, 0.06 * extent), new THREE.MeshStandardMaterial({ color: '#d4af37', roughness: 0.4, metalness: 0.8 }));
  gold.position.set(-0.05 * extent, 0.045 * extent, 0.28 * extent);
  pcb.add(gold);
  pcb.position.set(0, -0.12 * extent, 0);
  scene.add(pcb);
  // Like the real PCB assembly, the stand-in board (with its ESP32-CAM)
  // stays fixed in the exploded view — it is not an explode part.
}
/** Viewer-side material tuning (the GLB itself is untouched). The model
 *  was authored in Blender against an HDRI, so several materials rely on
 *  environment reflections this viewer did not have: the M3 screws are
 *  metalness 1.0 / roughness 0.22 (Screw_NiCr), standoffs 0.95, tin and
 *  solder 0.89, and the PCB soldermask artwork is even metalness 1.0 /
 *  roughness 1.0 with a texture. A metal has no diffuse term, so with
 *  only directional lights those parts reflected almost nothing and read
 *  as black holes — black screws, a black PCB, invisible silver parts.
 *  The viewer now supplies a procedural environment (StudioEnvironment
 *  below, fully offline), and this pass keeps the metals readable at
 *  dashboard scale: screws and other bare-metal hardware become matte
 *  grey metal (low metalness, higher roughness — the real screws are
 *  dull grey, not mirror chrome), the soldermask becomes the dielectric
 *  it really is so its artwork shows, and the camera lens glass gets a
 *  low-roughness sheen so it separates from the black panel around it. */
function tuneMaterials(scene: THREE.Object3D) {
  const seen = new Set<THREE.Material>();
  scene.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial) || seen.has(mat)) continue;
      seen.add(mat);
      // Gentle environment contribution everywhere; specific parts below
      // raise or lower it. Keeps the assembled exterior from washing out.
      mat.envMapIntensity = 0.7;
      // No fully-metallic surfaces: cap metalness so every part keeps a
      // diffuse floor and cannot fall to black between reflections.
      if (mat.metalness > 0.8) mat.metalness = 0.8;
      const name = mat.name;
      if (/^Screw_(NiCr|Silver_Phillips)$/.test(name)) {
        // Matte grey screw heads, not mirror chrome and not black.
        // The GLB base colour (0.70 linear) blows out to white under
        // the viewer lights, so the grey is set explicitly here.
        mat.color.setRGB(0.09, 0.095, 0.10);
        mat.metalness = 0.3;
        mat.roughness = 0.6;
        mat.envMapIntensity = 0.4;
      } else if (name === 'Screw_Socket_Dark' || name === 'Screw_Slot_Dark') {
        // Hex socket / slot: dark grey recess, still readable as a socket.
        mat.color.setRGB(0.02, 0.02, 0.022);
        mat.metalness = 0.2;
        mat.roughness = 0.6;
        mat.envMapIntensity = 0.4;
      } else if (/^LED_On_(Red|Green|Blue)$/.test(name)) {
        // State-LED domes sit recessed behind the panel holes, so only
        // a crescent shows at dashboard angles; a smooth sheen helps
        // the unlit coloured plastic read. On/off itself is driven by
        // applyLedState below (emissive + glow), unchanged.
        mat.roughness = 0.25;
        mat.envMapIntensity = 1.1;
      } else if (/^(Standoff_(Nickel|Stud)|KillSwitch_Plate_Silver|CdS_Lead)$/.test(name)) {
        // Matte nickel hardware inside the cube (grey, not white:
        // the GLB base colours blow out under the viewer lights).
        mat.color.setRGB(0.20, 0.21, 0.22);
        mat.metalness = 0.45;
        mat.roughness = 0.5;
        mat.envMapIntensity = 0.6;
      } else if (/@3x$/.test(name) || /^Engraving_Inner_/.test(name)) {
        // Side/bottom panel artwork (black panel + gold laser engraving,
        // one texture per face) and the matching inner faces. The GLB
        // ships these at metalness 0.65 / roughness 0.42, so once the
        // procedural environment arrived the flat panels mirror-reflected
        // the bright room boxes: at the attitude where a face caught the
        // reflection the whole panel washed out white/grey and the
        // engraving vanished, then snapped back as the satellite turned
        // past the angle (the solar cell, metalness 0, never did this).
        // A painted/anodised panel is a dielectric, not a metal: kill the
        // metalness, soften the finish and keep only a whisper of
        // environment so the black + engraving texture reads at every
        // attitude.
        mat.metalness = 0;
        mat.roughness = 0.62;
        mat.envMapIntensity = 0.22;
      } else if (/soldermask and (top|bottom) production film$/.test(name)) {
        // PCB artwork film: soldermask is a dielectric, not a metal.
        // At metalness 1.0 the texture only showed as a dim reflection
        // and the board read as empty black in the exploded view.
        mat.metalness = 0;
        mat.roughness = 0.55;
        mat.envMapIntensity = 0.5;
      } else if (/lens$/i.test(name) || name === 'OV2640_LensCentre') {
        // Camera lens glass: near-black in the GLB (0.003, 0.008, 0.013),
        // indistinguishable from the black panel. A deep blue-black with
        // a smooth sheen reads as glass; the magenta lens centre stays.
        if (/lens$/i.test(name)) mat.color.setRGB(0.015, 0.04, 0.08);
        mat.metalness = 0.1;
        mat.roughness = 0.15;
        mat.envMapIntensity = 1.5;
      } else if (name === 'black optical bezel' || name === 'smoked IR optical glass') {
        // ToF window / bezel: same treatment, a touch less glossy.
        mat.metalness = 0.1;
        mat.roughness = 0.2;
        mat.envMapIntensity = 1.2;
      }
    }
  });
}
// The Blender GLB is modelled at real scale (100mm cube -> ~0.1 glTF units, origin-centred).
// The camera is framed for a model about 2 units across, so centre + uniformly scale
// every loaded model to a max extent of 2, exactly like a user-uploaded GLB. Without this
// the 0.1-unit model would fill only ~3% of the viewport height.
function normalizeModel(scene: THREE.Object3D) {
  tuneMaterials(scene);
  const bounds = new THREE.Box3().setFromObject(scene);
  const size = bounds.getSize(new THREE.Vector3());
  const extent = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(extent) || extent <= 0) throw new Error('표시할 수 있는 3D 형상이 없습니다.');
  const center = bounds.getCenter(new THREE.Vector3());
  scene.position.sub(center);
  const normalized = new THREE.Group();
  normalized.add(scene);
  normalized.scale.setScalar(2 / extent);
  const parts: ExplodePart[] = [];
  scene.children.forEach(child => {
    const spec = explodeSpecFor(child.name);
    if (spec) parts.push({ node: child, base: child.position.clone(), dir: new THREE.Vector3(...spec.dir), dist: spec.dist * extent });
  });
  normalized.userData.explodeParts = parts;
  normalized.userData.explodeExtent = extent;
  // After bounds/parts: dynamic exploded-view wires (full model only;
  // the exterior GLB has no Wire_* nodes, so this is null there).
  normalized.userData.wireRig = createWireRig(scene, extent);
  return normalized;
}
// 위성 본체 축 -> Three.js 월드 축 (GLB 실측, glTF Y-up):
// 본체 +X -> +X, 본체 +Y -> -Z, 본체 +Z(상단 솔라 패널) -> +Y.
// GLB 노드 위치로 확인: 'S-SIDE (X)' +X, 'S-SIDE (Y)' -Z, 'S-Top (Z)' +Y,
// 'S-Bottom (-Z)' -Y. 이 기저 변환은 X축 기준 -90도 회전이다.
// 주의: 이 매핑은 "센서 프레임 = 본체 프레임"이라는 가정이다. MPU9250 장착
// 방향은 스키매틱으로 확정할 수 없어(PCB 배치 정보 없음) 실물 중력 검증이
// 필요하다. 검증 전에는 위 매핑 가정을 바꾸지 않는다 (분석 보고서 §2.3 참조).
// 펌웨어 쿼터니언은 본체->월드(오른손 좌표계)이므로, 그대로 쓰면 본체 Y축 회전이
// 수직축 회전처럼 보이는 등 축이 뒤섞인다. 렌더용 쿼터니언은 이 변환으로 켤레해야 한다.
const BODY_TO_WORLD = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const WORLD_TO_BODY = BODY_TO_WORLD.clone().invert();
function toWorldQuaternion(q: THREE.Quaternion): THREE.Quaternion {
  return q.clone().premultiply(BODY_TO_WORLD).multiply(WORLD_TO_BODY);
}
function quaternionFromRPY(attitude: Attitude): THREE.Quaternion {
  // src/mission/model.ts quaternionRPY의 역변환: R = Rz(yaw)·Ry(pitch)·Rx(roll)
  const roll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(attitude.roll));
  const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(attitude.pitch));
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(attitude.yaw));
  return yaw.multiply(pitch).multiply(roll);
}
// 본체 고정 좌표축: 자세로 회전하는 Model 그룹 안, 모델 primitive 옆에 두어
// 위성이 돌아가면 축도 함께 돈다. (이전에는 Model 그룹 밖에 있어 월드 고정이었다.)
// 모형 각인과 일치시키는 회전: X축 기준 -90도(group.rotation.x = -Math.PI/2).
// 본체->월드 기저 변환(BODY_TO_WORLD)과 같은 회전이라, 수평 자세에서 색상 축이
// 모형의 각인 방향과 정확히 겹친다: 빨강 X -> 월드 +X(모형 +X면),
// 파랑 Y -> 월드 -Z(모형 +Y면), 초록 Z -> 월드 +Y(모형 +Z, 상단 솔라 패널).
// X축 기준 180도 뒤집기(rotation.x = Math.PI)만으로는 Y가 월드 -Y,
// Z가 월드 -Z를 가리켜 모형과 맞지 않았다.
// axesHelper 기본 색상을 쓰지 않고 색상을 명시한다: X 빨강, Y 파랑, Z 초록.
// 기본 톤매핑(ACES)이 빨강을 주황/금색, 파랑을 청록처럼 보이게 하므로 toneMapped:false로 두어 색상을 그대로 표시한다.
const AXIS_DEFS: { letter: string; position: [number, number, number]; color: string }[] = [
  { letter: 'X', position: [1.95, 0, 0], color: '#ff0000' },
  { letter: 'Y', position: [0, 1.95, 0], color: '#0000ff' },
  { letter: 'Z', position: [0, 0, 1.95], color: '#00ff00' },
];
function makeAxisLabelSprite(letter: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('축 라벨을 그릴 수 없습니다.');
  ctx.font = '700 84px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(10,12,18,0.75)';
  ctx.strokeText(letter, 64, 70);
  ctx.fillStyle = color;
  ctx.fillText(letter, 64, 70);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, toneMapped: false, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(0.34);
  return sprite;
}
function BodyAxes() {
  const group = useMemo(() => {
    const g = new THREE.Group();
    // X축 기준 -90도: 본체 축을 glTF 좌표(모형 각인 방향)에 맞추는 회전.
    // 이 그룹이 자세로 회전하는 Model 그룹 안에 있으므로, 이 회전은 본체
    // 프레임 기준이며 위성 자세와 함께 돈다. (X축 기준 180도는 Y·Z를
    // 뒤집어 모형과 어긋난다.)
    g.rotation.x = -Math.PI / 2;
    const helper = new THREE.AxesHelper(1.7);
    // 기본 색상을 쓰지 않고 명시적으로 지정: X 빨강, Y 파랑, Z 초록.
    helper.setColors(new THREE.Color('#ff0000'), new THREE.Color('#0000ff'), new THREE.Color('#00ff00'));
    (helper.material as THREE.LineBasicMaterial).toneMapped = false;
    g.add(helper);
    for (const def of AXIS_DEFS) {
      const label = makeAxisLabelSprite(def.letter, def.color);
      label.position.set(...def.position);
      g.add(label);
    }
    return g;
  }, []);
  useEffect(() => () => {
    group.traverse(node => {
      if (node instanceof THREE.Sprite) { node.material.map?.dispose(); node.material.dispose(); }
      if (node instanceof THREE.LineSegments) { node.geometry.dispose(); (node.material as THREE.Material).dispose(); }
    });
  }, [group]);
  return <primitive object={group} />;
}

/** Backdrop: stars in every direction plus a slowly turning Earth limb
 *  along the bottom, in the spirit of a geostationary GeoColor view
 *  (blue oceans, cloud swirls, a day/night terminator) but fully
 *  offline: the surface texture is bundled in the repo (NASA Blue
 *  Marble, public domain — see src/assets/earthTexture.ts) and the
 *  cloud layer is generated procedurally at startup, so the viewer
 *  makes no external requests and works on the satellite AP with no
 *  internet. The Earth sits far below/behind the model, darkened, and
 *  depth-tests against it, so it never covers the satellite; the
 *  attitude readouts and explode button are DOM overlays above the
 *  canvas. In light mode the Earth fades to a pale watermark and the
 *  stars become faint slate specks. */
function seededRandom(seed:number){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
function makeStarSprite():THREE.CanvasTexture{
 const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;
 const ctx=canvas.getContext('2d')!;
 const g=ctx.createRadialGradient(32,32,0,32,32,32);
 g.addColorStop(0,'rgba(255,255,255,1)');
 g.addColorStop(.35,'rgba(255,255,255,.85)');
 g.addColorStop(1,'rgba(255,255,255,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
 return new THREE.CanvasTexture(canvas);
}
function makeStarGeometry(count:number,seed:number):THREE.BufferGeometry{
 const rnd=seededRandom(seed);
 const positions=new Float32Array(count*3);
 const colors=new Float32Array(count*3);
 const tint=new THREE.Color();
 for(let i=0;i<count;i++){
  // Uniform directions over the whole sphere (z uniform in [-1,1]),
  // so stars surround the satellite in every direction.
  const z=rnd()*2-1, theta=rnd()*Math.PI*2, r=Math.sqrt(Math.max(0,1-z*z));
  const radius=45+rnd()*30;
  positions.set([r*Math.cos(theta)*radius,r*Math.sin(theta)*radius,z*radius],i*3);
  // Mostly white/blue-white, a few warm: colour multiplies the
  // material colour, so light mode can re-tint the same geometry.
  const pick=rnd();
  tint.set(pick<.7?'#ffffff':pick<.9?'#cfe0ff':'#ffe9c4');
  const dim=.55+rnd()*.45;
  colors.set([tint.r*dim,tint.g*dim,tint.b*dim],i*3);
 }
 const geometry=new THREE.BufferGeometry();
 geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
 geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
 return geometry;
}
function Starfield({light}:{light:boolean}){
 const sprite=useMemo(makeStarSprite,[]);
 const faint=useMemo(()=>makeStarGeometry(1400,105),[]);
 const bright=useMemo(()=>makeStarGeometry(320,600),[]);
 useEffect(()=>()=>{sprite.dispose();faint.dispose();bright.dispose();},[sprite,faint,bright]);
 const color=light?'#5b6b82':'#ffffff';
 return <>
  <points geometry={faint}>
   <pointsMaterial map={sprite} vertexColors color={color} size={.38} sizeAttenuation transparent opacity={light?.45:.85} depthWrite={false}/>
  </points>
  <points geometry={bright}>
   <pointsMaterial map={sprite} vertexColors color={color} size={.7} sizeAttenuation transparent opacity={light?.55:.95} depthWrite={false}/>
  </points>
 </>;
}
/** Procedural cloud alpha map (equirectangular, seamless in longitude):
 *  periodic value-noise fBm with extra coverage near the equator and
 *  the mid-latitude storm tracks, fading at the poles. Generated once
 *  at startup — no asset file, no network. */
function makeCloudTexture():THREE.CanvasTexture{
 const W=1024,H=512;
 const canvas=document.createElement('canvas');canvas.width=W;canvas.height=H;
 const ctx=canvas.getContext('2d')!;
 const img=ctx.createImageData(W,H);
 const rnd=seededRandom(20261212);
 // Random grids per octave; x wraps so the seam at lon +/-180 matches.
 const octaves=[4,8,16,32,64].map(fx=>{
  const fy=fx/2, grid=new Float32Array(fx*fy);
  for(let i=0;i<grid.length;i++)grid[i]=rnd();
  return {fx,fy,grid};
 });
 const smooth=(t:number)=>t*t*(3-2*t);
 const noise=(u:number,v:number,fx:number,fy:number,grid:Float32Array)=>{
  const x=u*fx, y=Math.min(v*fy,fy-0.001);
  const x0=Math.floor(x), y0=Math.floor(y);
  const tx=smooth(x-x0), ty=smooth(y-y0);
  const at=(xx:number,yy:number)=>grid[Math.min(yy,fy-1)*fx+((xx%fx)+fx)%fx];
  const top=at(x0,y0)+(at(x0+1,y0)-at(x0,y0))*tx;
  const bottom=at(x0,y0+1)+(at(x0+1,y0+1)-at(x0,y0+1))*tx;
  return top+(bottom-top)*ty;
 };
 for(let py=0;py<H;py++){
  const v=py/H, lat=(0.5-v)*180;
  const band=Math.exp(-Math.pow(lat/16,2))*.10
    +Math.exp(-Math.pow((Math.abs(lat)-52)/14,2))*.07;
  const polarFade=Math.min(1,Math.max(0,(82-Math.abs(lat))/14));
  for(let px=0;px<W;px++){
   const u=px/W;
   let fbm=0, amp=.5;
   for(const o of octaves){fbm+=amp*noise(u,v,o.fx,o.fy,o.grid);amp*=.55;}
   fbm/=1.1;
   const a=Math.min(1,Math.max(0,(fbm+band-.50)/.26))*polarFade;
   const idx=(py*W+px)*4, val=Math.round(a*255);
   img.data[idx]=val;img.data[idx+1]=val;img.data[idx+2]=val;img.data[idx+3]=255;
  }
 }
 ctx.putImageData(img,0,0);
 const texture=new THREE.CanvasTexture(canvas);
 texture.wrapS=THREE.RepeatWrapping;
 return texture;
}
const EARTH_RADIUS=15;
// Fixed sun direction (world space): lights the limb from the upper
// left so a soft terminator crosses the visible cap, GeoColor-style.
const EARTH_SUN=new THREE.Vector3(-.75,.30,.55).normalize();
const earthVertexShader=`
 varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorldPos;
 void main(){
  vUv=uv;
  vNormalW=normalize(mat3(modelMatrix)*normal);
  vec4 wp=modelMatrix*vec4(position,1.0);
  vWorldPos=wp.xyz;
  gl_Position=projectionMatrix*viewMatrix*wp;
 }`;
const earthFragmentShader=`
 uniform sampler2D uMap; uniform vec3 uSun; uniform float uOpacity; uniform float uBrightness;
 varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorldPos;
 void main(){
  vec3 tex=texture2D(uMap,vUv).rgb;
  vec3 n=normalize(vNormalW);
  float diffuse=dot(n,uSun);
  float day=smoothstep(-.14,.38,diffuse);
  vec3 color=tex*(.07+.93*day)*uBrightness;
  // Warm tint right at the terminator.
  color+=vec3(.45,.20,.05)*pow(max(0.,1.-abs(diffuse)),10.)*.35;
  // Atmosphere fresnel brightening at the limb.
  vec3 viewDir=normalize(cameraPosition-vWorldPos);
  float fres=pow(1.-max(dot(viewDir,n),0.),3.);
  color+=vec3(.22,.45,.95)*fres*(.12+.5*day);
  gl_FragColor=vec4(color,uOpacity);
 }`;
const cloudFragmentShader=`
 uniform sampler2D uMap; uniform vec3 uSun; uniform float uOpacity;
 varying vec2 vUv; varying vec3 vNormalW; varying vec3 vWorldPos;
 void main(){
  float alpha=texture2D(uMap,vUv).g;
  float diffuse=dot(normalize(vNormalW),uSun);
  float day=smoothstep(-.14,.38,diffuse);
  vec3 color=vec3(.96,.98,1.)*(.10+.90*day);
  gl_FragColor=vec4(color,alpha*uOpacity*(.18+.82*day));
 }`;
function EarthBackdrop({light}:{light:boolean}){
 const earth=useRef<THREE.Mesh>(null);
 const clouds=useRef<THREE.Mesh>(null);
 const earthTexture=useMemo(()=>{
  const texture=new THREE.TextureLoader().load(EARTH_TEXTURE_DATA_URI);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
 },[]);
 const cloudTexture=useMemo(makeCloudTexture,[]);
 const earthUniforms=useMemo(()=>({
  uMap:{value:earthTexture},uSun:{value:EARTH_SUN},
  uOpacity:{value:.95},uBrightness:{value:.85},
 }),[earthTexture]);
 const cloudUniforms=useMemo(()=>({
  uMap:{value:cloudTexture},uSun:{value:EARTH_SUN},uOpacity:{value:.55},
 }),[cloudTexture]);
 useEffect(()=>()=>{earthTexture.dispose();cloudTexture.dispose();},[earthTexture,cloudTexture]);
 // Dark mode: a dimmed but clearly blue Earth. Light mode: the same
 // limb as a pale watermark so panels and readouts stay readable.
 earthUniforms.uOpacity.value=light?.34:.95;
 earthUniforms.uBrightness.value=light?1.05:.80;
 cloudUniforms.uOpacity.value=light?.30:.55;
 // Slow rotation — one full turn in about 18 minutes, clouds drifting
 // slightly faster than the surface. This is the backdrop only; the
 // satellite itself has no auto-rotation.
 useFrame((_,delta)=>{
  const step=Math.min(delta,.05);
  if(earth.current)earth.current.rotation.y+=step*.0058;
  if(clouds.current)clouds.current.rotation.y+=step*.0072;
 });
 return <group position={[-4.5,-21.5,-16]} rotation={[-.45,0,.02]}>
  <mesh ref={earth} rotation={[0,2.00,0]}>
   <sphereGeometry args={[EARTH_RADIUS,64,48]}/>
   <shaderMaterial transparent uniforms={earthUniforms}
    vertexShader={earthVertexShader} fragmentShader={earthFragmentShader}/>
  </mesh>
  <mesh ref={clouds} scale={1.008} rotation={[0,2.20,0]}>
   <sphereGeometry args={[EARTH_RADIUS,56,40]}/>
   <shaderMaterial transparent depthWrite={false} uniforms={cloudUniforms}
    vertexShader={earthVertexShader} fragmentShader={cloudFragmentShader}/>
  </mesh>
  {/* Atmosphere rim glow just outside the limb. */}
  <mesh scale={1.035}>
   <sphereGeometry args={[EARTH_RADIUS,56,40]}/>
   <shaderMaterial
    transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.BackSide}
    uniforms={{uColor:{value:new THREE.Color('#3d8bff')},uStrength:{value:light?.22:.85}}}
    vertexShader={'varying vec3 vNormal;void main(){vNormal=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}'}
    fragmentShader={'uniform vec3 uColor;uniform float uStrength;varying vec3 vNormal;void main(){float rim=pow(0.70-dot(vNormal,vec3(0.0,0.0,1.0)),3.5);gl_FragColor=vec4(uColor,1.0)*rim*uStrength;}'}
   />
  </mesh>
 </group>;
}
/** Procedural studio environment for PBR reflections. The GLB metals
 *  (screws, standoffs, tin, solder) need something to reflect; without
 *  an environment map they rendered black. RoomEnvironment is generated
 *  in code at startup — no asset file, no network — so the viewer still
 *  works offline on the satellite AP. It only lights the model
 *  (scene.environment), never the background: the Earth/stars backdrop
 *  stays exactly as it was. Intensity is kept modest so the assembled
 *  exterior does not wash out; per-material envMapIntensity (see
 *  tuneMaterials) does the fine balancing. */
function StudioEnvironment({ light }: { light: boolean }) {
  const gl = useThree(state => state.gl);
  const scene = useThree(state => state.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const envScene = new RoomEnvironment();
    const envMap = pmrem.fromScene(envScene, 0.04).texture;
    scene.environment = envMap;
    return () => {
      if (scene.environment === envMap) scene.environment = null;
      envMap.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  useEffect(() => {
    scene.environmentIntensity = light ? 0.65 : 0.5;
  }, [scene, light]);
  return null;
}
/** Real device LED state from telemetry, mirrored onto the 3D model:
 *  builtin = ESP32-CAM flash LED (GPIO4, T field 90), status = side-wall
 *  R/G/B state LEDs (TCA9536: red camera error / green AP client / blue
 *  AP active, behind the LED_Dome_R/G/B meshes), rgbPwm = PCB D7/D8 RGB
 *  LED drive (LP5569, changes with the detected colour), ledCtl =
 *  colour-module illumination LED (LED_CTL GPIO15, 'LED phosphor').
 *  null/undefined = not reported yet: the model LED stays off rather
 *  than showing a made-up light. */
export type LedState = {
  builtin?: boolean | null;
  status?: { red?: boolean; green?: boolean; blue?: boolean } | null;
  rgbPwm?: readonly number[] | null;
  ledCtl?: boolean | null;
};
type LedMats = { mat: THREE.MeshStandardMaterial; base: THREE.Color; emissive: THREE.Color }[];
function collectLedMats(model: THREE.Object3D, names: string[]): LedMats {
  const found: LedMats = [];
  const seen = new Set<THREE.Material>();
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial && names.includes(m.name) && !seen.has(m)) {
        seen.add(m);
        found.push({ mat: m, base: m.color.clone(), emissive: m.emissive.clone() });
      }
    }
  });
  return found;
}
let glowTexture: THREE.Texture | null = null;
function makeGlowTexture(): THREE.Texture {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  glowTexture = new THREE.CanvasTexture(c);
  return glowTexture;
}
type LedGlow = { sprite: THREE.Sprite; scaleK: number };
type LedGlows = Record<string, LedGlow[]>;
/** Additive glow sprites at the physical LED positions. The emissive
 *  meshes alone are a few pixels at dashboard scale; the sprite makes
 *  the light readable, including through the translucent TOP frame
 *  while assembled (transparent, depth-tested so opaque panels still
 *  occlude it). Positions come from the GLB nodes themselves.
 *
 *  Each sprite is a CHILD of its LED node, so it rides the panel/dome
 *  through explode and reassembly by construction — no per-frame
 *  follow maths that can fall behind. (The sprites used to live on the
 *  scene root and be repositioned every frame from the node's world
 *  position; that part was exact, but makeLedGlows ran on every Model
 *  mount and added a fresh set without removing the old one. The
 *  view-reset button remounts the Canvas, so after explode -> view
 *  reset -> reassemble the orphaned set stayed frozen, still lit, at
 *  the exploded position while the panel came back without it — the
 *  glowing part that would not merge back. The set is therefore also
 *  cached on the model and reused across remounts.)
 *
 *  scaleK converts the scene-local glow sizes in applyLedState to the
 *  sprite's local scale under its node: the domes sit at node scale
 *  ~0.098, the PCB LEDs under a ~0.97 assembly, the colour module
 *  under a ~982x node — without the conversion the same sprite scale
 *  would render wildly different sizes per LED. dy is the old
 *  scene-local +Y lift (metres), converted into node-local space. */
function makeLedGlows(model: THREE.Object3D): LedGlows {
  const cached = model.userData.ledGlows as LedGlows | undefined;
  if (cached) return cached;
  model.updateWorldMatrix(true, true);
  const byName = new Map<string, THREE.Object3D>();
  model.traverse(n => { if (n.name && !byName.has(n.name)) byName.set(n.name, n); });
  // normalizeModel scales the model group uniformly to extent 2; glow
  // sizes below are in unscaled scene metres, hence this factor.
  const modelScale = model.scale.x || 1;
  const spriteAt = (names: string[], dy = 0): LedGlow[] => {
    for (const name of names) {
      const node = byName.get(name) ?? byName.get(name.replace(/ /g, '_'));
      if (!node) continue;
      const nodeScale = node.getWorldScale(new THREE.Vector3()).x || 1;
      const scaleK = modelScale / nodeScale;
      const mat = new THREE.SpriteMaterial({ map: makeGlowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const sprite = new THREE.Sprite(mat);
      sprite.name = 'LedGlow';
      if (dy) {
        const world = node.getWorldPosition(new THREE.Vector3());
        world.y += dy * modelScale;
        sprite.position.copy(node.worldToLocal(world));
      }
      sprite.scale.setScalar(0.001 * scaleK);
      sprite.renderOrder = 20;
      node.add(sprite);
      return [{ sprite, scaleK }];
    }
    return [];
  };
  const glows: LedGlows = {
    domeR: spriteAt(['LED_Dome_R']),
    domeG: spriteAt(['LED_Dome_G']),
    domeB: spriteAt(['LED_Dome_B']),
    espFlash: spriteAt(['ESP32-CAM assembly', 'ESP32-CAM | silver'], 0.004),
    rgb: [...spriteAt(['D7'], 0.002), ...spriteAt(['D8'], 0.002)],
    phosphor: spriteAt(['R1.001', 'R1001'], 0.002),
  };
  model.userData.ledGlows = glows;
  return glows;
}
/** Drive the model LEDs from the device state. PCB LEDs (ESP32 flash,
 *  D7/D8 RGB) glow bright while assembled so the light reads through
 *  the translucent TOP structure, and settle to a plain PCB glow once
 *  exploded (explode01: 0 assembled, 1 fully exploded at the 35% cap).
 *  The side-wall R/G/B domes stay modest — visible, not blinding. */
function applyLedState(mats: Record<string, LedMats>, glows: LedGlows, led: LedState | undefined, explode01: number) {
  const pcbGlow = 5 + (2.2 - 5) * explode01;
  // offScale/offEmissive: how the part looks unlit. A real R/G/B dome
  // is coloured plastic even when off, but the domes sit recessed
  // behind the panel holes and only a crescent shows, so diffuse alone
  // read as black holes (the old code also dimmed the base colour to
  // 0.22). The domes therefore keep their full base colour plus a
  // colour floor (0.45, under a third of the on-state 1.6, with
  // no glow sprite) so R/G/B stay identifiable; the genuinely-on state
  // is still unmistakable from the strong emissive + glow.
  const set = (list: LedMats, on: boolean, color: THREE.Color, intensity: number, offScale?: number, offEmissive = 0) => {
    for (const { mat, base, emissive } of list) {
      if (on) {
        mat.emissive.copy(color);
        mat.emissiveIntensity = intensity;
        if (offScale !== undefined) mat.color.copy(color);
      } else {
        mat.emissive.copy(emissive).multiplyScalar(offEmissive);
        mat.emissiveIntensity = 1;
        mat.color.copy(base);
        if (offScale !== undefined) mat.color.multiplyScalar(offScale);
      }
    }
  };
  const RED = new THREE.Color(1, 0.05, 0.03), GREEN = new THREE.Color(0.05, 1, 0.15), BLUE = new THREE.Color(0.1, 0.35, 1);
  set(mats.domeR, led?.status?.red === true, RED, 1.6, 1, 0.45);
  set(mats.domeG, led?.status?.green === true, GREEN, 1.6, 1, 0.45);
  set(mats.domeB, led?.status?.blue === true, BLUE, 1.6, 1, 0.45);
  set(mats.espFlash, led?.builtin === true, new THREE.Color(1, 0.96, 0.88), pcbGlow);
  const pwm = led?.rgbPwm;
  const rgbOn = !!pwm && pwm.length >= 3 && Math.max(pwm[0], pwm[1], pwm[2]) > 0;
  const rgbColor = rgbOn ? new THREE.Color(pwm![0] / 255, pwm![1] / 255, pwm![2] / 255) : new THREE.Color(0, 0, 0);
  set(mats.rgbWell, rgbOn, rgbColor, pcbGlow, 0.62);
  set(mats.rgbChips, rgbOn, rgbColor, pcbGlow * 0.8, 0.62);
  set(mats.phosphor, led?.ledCtl === true, new THREE.Color(1, 0.93, 0.8), 1.4 + (0.9 - 1.4) * explode01);
  // Glow sprites: PCB LEDs shine larger/brighter assembled (readable
  // through the translucent TOP) and smaller once exploded (plain PCB
  // light); side-wall domes stay modest.
  const glow = (list: LedGlow[], on: boolean, color: THREE.Color, scale: number, opacity: number) => {
    for (const { sprite, scaleK } of list) {
      const m = sprite.material as THREE.SpriteMaterial;
      m.color.copy(color); m.opacity = on ? opacity : 0;
      sprite.scale.setScalar((on ? scale : 0.001) * scaleK);
    }
  };
  const pcbScale = 0.03 + (0.018 - 0.03) * explode01;
  const pcbOpacity = 0.9 + (0.6 - 0.9) * explode01;
  // Domes: the coloured plastic sits recessed ~2 mm behind the panel
  // holes, so at dashboard angles the hole tunnel hides the dome
  // itself and an unlit LED read as a black hole. A small, faint
  // colour marker (depth-tested, so it only shows through the hole)
  // keeps R/G/B identifiable while off; on is larger and brighter.
  const domeGlow = (list: LedGlow[], on: boolean, color: THREE.Color) =>
    glow(list, true, color, on ? 0.016 : 0.011, on ? 0.75 : 0.55);
  domeGlow(glows.domeR, led?.status?.red === true, RED);
  domeGlow(glows.domeG, led?.status?.green === true, GREEN);
  domeGlow(glows.domeB, led?.status?.blue === true, BLUE);
  glow(glows.espFlash, led?.builtin === true, new THREE.Color(1, 0.96, 0.88), pcbScale, pcbOpacity);
  glow(glows.rgb, rgbOn, rgbColor, pcbScale, pcbOpacity);
  glow(glows.phosphor, led?.ledCtl === true, new THREE.Color(1, 0.93, 0.8), 0.012, 0.55);
}
function Model({model, attitude, quaternion, gyroDps, still, attitudeSource, zeroQuaternion, onFps, offset, exploded, showAxes, ledState}: {model: THREE.Object3D; ledState?: LedState; attitude: Attitude; quaternion?:[number,number,number,number]; gyroDps?: readonly [number,number,number] | null; still?:boolean; attitudeSource?:AttitudeFrameRef|null; zeroQuaternion?:[number,number,number,number]|null; onFps?:(fps:number)=>void; offset:number[]; exploded?:number; showAxes?:boolean}) {
  const ref = useRef<THREE.Group>(null);
  const target = useRef(new THREE.Quaternion());
  const lastTarget = useRef(new THREE.Quaternion());
  const haveTarget = useRef(false);
  const fpsEma = useRef(60);
  const lastFpsReport = useRef(0);
  const ledKeyRef = useRef('');
  const ledMats = useMemo(() => { ledKeyRef.current = ''; return ({
    domeR: collectLedMats(model, ['LED_On_Red']),
    domeG: collectLedMats(model, ['LED_On_Green']),
    domeB: collectLedMats(model, ['LED_On_Blue']),
    espFlash: collectLedMats(model, ['ESP32-CAM | flash']),
    rgbWell: collectLedMats(model, ['AAA3528_RGB OpticalWell']),
    rgbChips: collectLedMats(model, ['AAA3528_RGB Chip2', 'AAA3528_RGB Chip3', 'AAA3528_RGB Chip4']),
    phosphor: collectLedMats(model, ['LED phosphor']),
  }); }, [model]);
  // Exterior GLB paints first, full model swaps in later: the LED
  // materials/glows are per-model, so the apply key resets above or
  // the full model's LEDs would never light.
  const ledGlows = useMemo(() => makeLedGlows(model), [model]);
  // Raw 자세 적용 (50 ms 폴링): attitudeSource ref를 렌더 프레임마다 직접
  // 읽으므로 100 ms 엔진 틱이나 React 재렌더를 거치지 않습니다. 새 순번이
  // 오면 계산 시각 기준 나이(ageMs)만큼 보정 자이로로 예측한 쿼터니언을
  // 목표로 삼고(predictQuat, 최대 60 ms), 스무더가 측정 간격의 80%
  // (16–160 ms)로 slerp한 뒤, 다음 샘플까지 자이로 데드레커닝(최대
  // 250 ms, 2 deg/s 데드밴드)으로 이어 갑니다. 순번이 같은 재전송
  // (mutex 바쁨)은 새 목표로 삼지 않아 예측이 그 틈을 메웁니다.
  // 데드레커닝 오차는 스냅 없이 다음 보간에 흡수됩니다. 45 deg 초과
  // 점프(영점 리셋/첫 샘플)만 스냅합니다. 숫자·그래프는 원샘플을 그대로
  // 쓰고, 3D 움직임만 이렇게 다듬습니다.
  // Two additions in the smoother (src/lib/attitudeSmoother.ts):
  // micro-steps (<= 3 deg) converge exponentially at ATTITUDE_SMOOTHING
  // = 18/s instead of opening a 100 ms window for a fraction of a
  // degree, and while the firmware reports still, changes under 0.5 deg
  // are held — the AHRS itself says the satellite is not moving, so
  // the residual is filter noise. Neither is a deadband: slow real
  // rotation still arrives as a run of micro-steps and is tracked,
  // and any move over 0.5 deg while still is still followed.
  const smoother = useRef(new AttitudeSmoother());
  // Resume the model's explode amount across a Canvas remount (the
  // view-reset button): a fresh ref would snap an exploded model shut
  // and reopen it, stranding anything positioned for the exploded view.
  const explodeCur = useRef((model.userData.explodeCur as number | undefined) ?? 0);
  const lastSourceSeq = useRef<number|null>(null);
  const sourceGyro = useRef<readonly [number,number,number]|null>(null);
  const sourceStill = useRef(false);
  useFrame((state, delta) => { if (!ref.current) return;
    // Live raw attitude (50 ms) wins over the snapshot props while fresh
    // (<500 ms): predict by gyro x frame age, apply the common zero in
    // quaternion space, then the body->world conjugation. Only a new
    // sequence becomes a new smoother target.
    const frame = attitudeSource?.current ?? null;
    const frameFresh = !!frame && Date.now() - frame.receivedAt < 500;
    if (frameFresh && frame.sequence !== lastSourceSeq.current) {
      lastSourceSeq.current = frame.sequence;
      sourceGyro.current = frame.gyroDpsCorr;
      sourceStill.current = frame.still;
      const ageMs = frame.ageMs + Math.max(0, Date.now() - frame.receivedAt);
      const predicted = predictQuat(frame.quat, frame.gyroDpsCorr, ageMs, frame.still);
      target.current.fromArray(predicted).normalize();
      if (zeroQuaternion) {
        const zero = new THREE.Quaternion().fromArray(zeroQuaternion).normalize().invert();
        target.current.premultiply(zero);
      }
      target.current.copy(toWorldQuaternion(target.current));
      lastTarget.current.copy(target.current);
      haveTarget.current = true;
      const nowMs0 = state.clock.elapsedTime * 1000;
      smoother.current.updateTarget([target.current.x, target.current.y, target.current.z, target.current.w], frame.gyroDpsCorr, nowMs0, ATTITUDE_POLL_MS, frame.still);
    } else if (!frameFresh) {
      if(quaternion)target.current.fromArray(quaternion).normalize();else target.current.copy(quaternionFromRPY(attitude)); target.current.copy(toWorldQuaternion(target.current));
    }
    // Rendering FPS: exponential average of the real frame delta,
    // reported at most twice a second so the readout does not
    // re-render the page every frame. 60 FPS is the target; under
    // ~30 FPS the motion visibly steps even with perfect samples.
    if (delta > 0 && delta < 1) fpsEma.current += (1 / delta - fpsEma.current) * 0.05;
    const nowMs = state.clock.elapsedTime * 1000;
    if (onFps && nowMs - lastFpsReport.current >= 500) { lastFpsReport.current = nowMs; onFps(Math.round(fpsEma.current)); }
    if (!frameFresh && (!haveTarget.current || target.current.angleTo(lastTarget.current) > THREE.MathUtils.degToRad(0.01))) {
      lastTarget.current.copy(target.current);
      haveTarget.current = true;
      smoother.current.updateTarget([target.current.x, target.current.y, target.current.z, target.current.w], gyroDps ?? null, nowMs, ATTITUDE_POLL_MS, still ?? false);
    }
    const q = smoother.current.update(nowMs, Math.min(Math.max(delta, 0), 0.05));
    ref.current.quaternion.set(q[0], q[1], q[2], q[3]);
    const explodeTarget = Math.min(Math.max(exploded ?? 0, 0), EXPLODE_MAX); const k = 1 - Math.exp(-Math.min(6 * delta, 1)); explodeCur.current += (explodeTarget - explodeCur.current) * k; if (Math.abs(explodeTarget - explodeCur.current) < 0.0005) explodeCur.current = explodeTarget; const parts = (model.userData.explodeParts ?? []) as ExplodePart[]; for (const p of parts) p.node.position.copy(p.base).addScaledVector(p.dir, p.dist * explodeCur.current); updateWireRig(model, explodeCur.current);
    model.userData.explodeCur = explodeCur.current;
    const ledKey = JSON.stringify(ledState ?? null) + ':' + Math.round((explodeCur.current / EXPLODE_MAX) * 20);
    if (ledKey !== ledKeyRef.current) { ledKeyRef.current = ledKey; applyLedState(ledMats, ledGlows, ledState, Math.min(1, explodeCur.current / EXPLODE_MAX)); }
    // No glow follow loop: each glow sprite is a child of its LED node
    // (see makeLedGlows), so domes/colour module ride their panels and
    // PCB LEDs stay put, in both directions, with nothing to lag.
  });
  // 본체 고정 축은 모델 primitive와 같은 보정 그룹 안에 둔다: 자세 쿼터니언이
  // 적용되는 바깥 그룹 안에서 회전하고, 사용자 방향 보정(offset)까지 함께
  // 받으므로 축이 항상 모형의 각인된 X/Y/Z 면에 붙어 있다.
  return <group ref={ref}><group rotation={offset.map(v=>THREE.MathUtils.degToRad(v)) as [number,number,number]}><primitive object={model}/>{showAxes && <BodyAxes/>}</group></group>;
}
class CanvasBoundary extends Component<{children:ReactNode}, {error:boolean}> { state={error:false}; static getDerivedStateFromError(){ return {error:true}; } render(){return this.state.error ? <div className="viewer-empty">{tx("3D 렌더링을 시작할 수 없습니다. WebGL 설정을 확인해 주세요.")}</div> : this.props.children;} }
export default function SatelliteViewer({attitude, quaternion, gyroDps, still, attitudeSource, zeroQuaternion, onFps, valid, large, exploded, onExplodedChange, onResetOrientation, resetOrientationDisabled, showAttitudeReadout, ledState}: {attitude:Attitude; ledState?: LedState; quaternion?:[number,number,number,number]; gyroDps?: readonly [number,number,number] | null; still?:boolean; attitudeSource?:AttitudeFrameRef|null; zeroQuaternion?:[number,number,number,number]|null; onFps?:(fps:number)=>void; valid:boolean; large?:boolean; exploded?:boolean; onExplodedChange?:(v:boolean)=>void; onResetOrientation?:()=>void; resetOrientationDisabled?:boolean; showAttitudeReadout?:boolean}) {
 const { theme } = useMiraTheme();
 const [model, setModel] = useState<THREE.Object3D|null>(null);
 // Model unification: ONE v2 model for the assembled view and the exploded
 // view. The light exterior loads first so the viewer paints fast; the full
 // model is preloaded in the background once the exterior is on screen and
 // then swaps in while still assembled. The swap is invisible by
 // construction: both GLBs come from the same Blender v2 export (every
 // exterior node name, transform and mesh index is identical in the full
 // file — the full file only adds the 'PCB assembly origin' node) and both
 // go through the same normalizeModel (centred, max extent 2). From then
 // on the assembled and exploded views render the SAME full-model object;
 // exploding only moves its parts, so there is no model swap, no flicker,
 // no loading wait and no solar-panel change at explode time. If the full
 // model fails to load, the exterior stays with its simple fallback PCB.
 const [fullModel, setFullModel] = useState<THREE.Object3D|null>(null);
 const [fullFailed, setFullFailed] = useState(false);
 const fullTried = useRef(false);
 const customModel = useRef(false);
 useEffect(()=>{ if (!model || fullTried.current || customModel.current) return; fullTried.current = true;
   // Background preload: never blocks the first paint — start shortly
   // after the exterior appears, so the full model is usually ready
   // before the user ever opens the exploded view.
   const timer = window.setTimeout(()=>{ new GLTFLoader().load(FULL_MODEL_URL, g => { try { setFullModel(normalizeModel(g.scene)); } catch { setFullFailed(true); } }, undefined, () => { setFullFailed(true); }); }, 800);
   return ()=>window.clearTimeout(timer);
 },[model]);
 // Once the full model is showing, the exterior placeholder is freed.
 useEffect(()=>{ if (fullModel && model) dispose(model); },[fullModel, model]);
 useEffect(()=>()=>{ if (fullModel) dispose(fullModel); },[fullModel]);
 const shown = fullModel ?? model;
 const [name,setName] = useState('MIRA EduSAT Lv.1 · 1U');
 const [loading,setLoading] = useState(true);
 const [error,setError] = useState('');
 const [axes,setAxes] = useState(false);
 const [settings,setSettings] = useState(false);
 const [offset,setOffset] = useState([0,0,0]);
 const box = useRef<HTMLDivElement>(null);
 // Zoom is button-only: OrbitControls zoom (mouse wheel and pinch) stays
 // disabled below, and the +/- toolbar buttons dolly the camera toward /
 // away from the origin (the controls target), clamped to the same
 // min/max distance the controls declare. Scaling the position keeps the
 // viewing direction, and OrbitControls picks the new distance up on its
 // next update.
 // Default view starts at the previous fully-zoomed-out distance
 // (large 7, small 9) along the previous viewing direction, so the whole
 // model — exploded view included — fits in frame on entry. The max
 // distance is extended beyond that (large 10.5, small 13.5) so the -
 // button can still zoom out further from the default view.
 const cameraRef = useRef<THREE.Camera|null>(null);
 const controlsRef = useRef<{target:THREE.Vector3;update:()=>void}|null>(null);
 // View reset moves the camera back; it must NOT remount the Canvas
 // (the old key={view} remount recreated the WebGL context, snapped
 // the explode animation shut and orphaned a set of LED glow sprites
 // at the exploded position — see makeLedGlows).
 const resetView = ()=>{ const camera=cameraRef.current; if(camera) camera.position.set(...(large?[4.254,3.019,4.666]:[5.488,3.92,5.959]) as [number,number,number]); const controls=controlsRef.current; if(controls){ controls.target.set(0,0,0); controls.update(); } };
 const zoomStep = (factor:number)=>{ const camera=cameraRef.current; if(!camera) return; const min=large?2.2:2.5; const max=large?10.5:13.5; const distance=THREE.MathUtils.clamp(camera.position.length()*factor,min,max); camera.position.setLength(distance); };
 const input = useRef<HTMLInputElement>(null);
 const request = useRef(0);
 useEffect(()=>{let active=true; new GLTFLoader().load(EXTERIOR_MODEL_URL,g=>{ if(active&&request.current===0){try{const normalized=normalizeModel(g.scene); attachFallbackPcb(normalized); setModel(normalized);}catch{setError('모델 파일을 확인해 주세요.');}setLoading(false);}else dispose(g.scene);},undefined,()=>{if(active){setError('기본 모델을 불러오지 못했습니다. GLB 파일을 선택해 주세요.');setLoading(false);}}); return()=>{active=false;};},[]);
 useEffect(()=>()=>{if(model)dispose(model);},[model]);
 async function upload(file?:File) {
   if(!file)return;
   if(file.size>100*1024*1024){setError('100MB 이하 모델을 선택해 주세요.');return;}
   const id=++request.current;setLoading(true);setError('');
   try {
    const buffer=await file.arrayBuffer();
    const isGlb=file.name.toLowerCase().endsWith('.glb');
    if(!isGlb){const json=JSON.parse(new TextDecoder().decode(buffer)); const resources=[...(json.buffers??[]),...(json.images??[])]; if(resources.some((v:{uri?:string})=>v.uri&&!v.uri.startsWith('data:')))throw new Error('외부 리소스가 포함되어 있습니다. 모든 리소스를 포함한 GLB로 내보내 주세요.');}
    const gltf=await new GLTFLoader().parseAsync(isGlb?buffer:new TextDecoder().decode(buffer),'');
    const normalized=normalizeModel(gltf.scene);
    if(id!==request.current){dispose(normalized);return;} if(fullModel)dispose(fullModel); setFullModel(null); setFullFailed(false); customModel.current = true; setModel(normalized);setName(file.name);resetView();
   }catch(e){setError(e instanceof Error?e.message:'모델 파일을 확인해 주세요.');}finally{if(id===request.current)setLoading(false);}
 }
 return <div className="satellite-view" ref={box}>
   <div className="viewer-label"><span className="tiny-dot"/>{tx(valid?'ATTITUDE TRACKING':'AWAITING TELEMETRY')}</div>
   <div className="viewer-top-right">1U<br/><span>CUBESAT</span></div>
   <CanvasBoundary><Canvas onCreated={({camera})=>{cameraRef.current=camera;}} dpr={[1,1.5]} camera={large?{position:[4.254,3.019,4.666],fov:35}:{position:[5.488,3.92,5.959],fov:37}} gl={{antialias:true, toneMappingExposure:1.3}} fallback={<div className="viewer-empty">{tx("WebGL을 지원하는 브라우저가 필요합니다.")}</div>}>{/* Lighting: procedural environment (reflections for the metals)
    plus directional key/fill. Ambient/hemisphere came down when the
    environment arrived so the assembled exterior keeps its contrast
    while screws, lens and interior parts become readable. */}
   <StudioEnvironment light={theme==='light'}/><ambientLight intensity={theme==='light'?1.5:1.2}/><hemisphereLight args={['#ffffff','#3a3a3a',1.6]}/><directionalLight position={[4,6,4]} intensity={3.4}/><directionalLight position={[-4,2,-2]} color="#d4d4d4" intensity={2.2}/><directionalLight position={[0,-5,3]} color="#f5f5f4" intensity={1.1}/><Starfield light={theme==='light'}/><EarthBackdrop light={theme==='light'}/><Suspense fallback={null}>{tx(shown&&<Model model={shown} attitude={attitude} quaternion={quaternion} gyroDps={gyroDps} still={still} attitudeSource={attitudeSource} zeroQuaternion={zeroQuaternion} onFps={onFps} offset={offset} exploded={exploded ? EXPLODE_MAX : 0} showAxes={axes} ledState={ledState}/>)}</Suspense>{/* enableZoom=false: no wheel/pinch zoom — +/- buttons only (zoomStep). */}<OrbitControls ref={controlsRef as never} makeDefault enablePan={false} enableZoom={false} minDistance={large?2.2:2.5} maxDistance={large?10.5:13.5} enableDamping dampingFactor={0.08}/></Canvas></CanvasBoundary>
   {tx(loading&&<div className="viewer-loading">{tx("위성 모델 불러오는 중…")}</div>)}
   {tx(large&&exploded&&fullFailed&&<div className="viewer-loading">{tx("전체 모델이 없어 PCB를 간단한 모형으로 표시합니다.")}</div>)}
   {tx(error&&<div className="viewer-error" role="alert">{tx(error)}<button aria-label={tx("오류 닫기")} onClick={()=>setError('')}><FiX/></button></div>)}
   {/* Bottom-left controls: exploded-view toggle with the attitude
       reset beside it (same zeroA as the attitude page's 방향 초기화).
       The wrapper is inside the viewer box, so both stay visible in
       fullscreen, which is requested on the box itself. */}
   {tx((onExplodedChange||onResetOrientation)&&<div className="viewer-bottom-left">{tx(onExplodedChange&&<button type="button" className="viewer-explode" aria-pressed={!!exploded} onClick={()=>onExplodedChange(!exploded)}>{tx(exploded?'조립 상태로 되돌리기':'분해 보기')}</button>)}{tx(onResetOrientation&&<button type="button" className="viewer-reset-orientation" disabled={resetOrientationDisabled} onClick={onResetOrientation}>{tx("자세 초기화")}</button>)}</div>)}
   {tx(showAttitudeReadout&&<div className="viewer-rpy" aria-label={tx("롤 Roll")}>{tx(([['롤 Roll',attitude.roll],['피치 Pitch',attitude.pitch],['요 Yaw',attitude.yaw]] as [string,number][]).map(([label,value])=><div key={label}><span>{tx(label)}</span><b>{tx(`${Number.isFinite(value)?value.toFixed(1):'—'}°`)}</b></div>))}</div>)}
   <div className="viewer-drag-hint">{tx("드래그하여 회전")}</div>
   <div className="viewer-caption"><FiBox/><span>{tx(name)}</span></div>
   <div className="viewer-tools">
     <button title={tx("시점 초기화")} aria-label={tx("시점 초기화")} onClick={resetView}><FiRotateCcw/></button>
     <button title={tx("축소")} aria-label={tx("축소")} onClick={()=>zoomStep(1.25)}><FiMinus/></button>
     <button title={tx("확대")} aria-label={tx("확대")} onClick={()=>zoomStep(0.8)}><FiPlus/></button>
     <button title={tx("좌표축 표시")} aria-label={tx("좌표축 표시")} aria-pressed={axes} onClick={()=>setAxes(!axes)}><FiCrosshair/></button>
     <button title={tx("모델 방향 보정")} aria-label={tx("모델 방향 보정")} aria-pressed={settings} onClick={()=>setSettings(!settings)}><FiSettings/></button>
     <button title={tx("GLB/GLTF 불러오기")} aria-label={tx("GLB/GLTF 불러오기")} onClick={()=>input.current?.click()}><FiUpload/></button>
     <button title={tx("전체 화면")} aria-label={tx("전체 화면")} onClick={()=>{const task=document.fullscreenElement?document.exitFullscreen():box.current?.requestFullscreen();task?.catch(()=>setError('이 브라우저에서는 전체 화면을 사용할 수 없습니다.'));}}><FiMaximize/></button>
   </div>
   <input ref={input} hidden type="file" accept=".glb,.gltf" onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/>
   {tx(settings&&<div className="model-settings"><strong>{tx("모델 기준 방향")}</strong>{tx(['X','Y','Z'].map((axis,i)=><label key={axis}>{tx(axis)}<input type="number" min="-180" max="180" step="1" value={offset[i]} onChange={e=>setOffset(v=>v.map((x,j)=>i===j?Math.max(-180,Math.min(180,Number(e.target.value))):x))}/>°</label>))}<button onClick={()=>setOffset([0,0,0])}>{tx("보정 초기화")}</button></div>)}
 </div>;
}
