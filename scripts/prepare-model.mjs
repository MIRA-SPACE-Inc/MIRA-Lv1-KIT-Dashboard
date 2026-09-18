import fs from 'node:fs';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
globalThis.FileReader = class { readAsArrayBuffer(blob) { blob.arrayBuffer().then(v => { this.result = v; this.onloadend?.(); }); } readAsDataURL(blob) { blob.arrayBuffer().then(v => {this.result = `data:${blob.type};base64,${Buffer.from(v).toString('base64')}`; this.onloadend?.();}); } };
const model = new OBJLoader().parse(fs.readFileSync('public/models/Mira_lv1.obj', 'utf8'));
const groups = new Map();
model.updateMatrixWorld(true);
model.traverse(node => { if (!node.isMesh) return; const key = Array.isArray(node.material) ? 'default' : node.material.name; if (!groups.has(key)) groups.set(key, []); const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld); geometry.deleteAttribute('uv'); groups.get(key).push(geometry); });
const output = new THREE.Group();
for (const [name, geometries] of groups) { const rgb = name.match(/\d+/g)?.slice(0,3).map(Number); const color = rgb?.length === 3 ? new THREE.Color(rgb[0]/255,rgb[1]/255,rgb[2]/255) : new THREE.Color('#777e89'); const mesh = new THREE.Mesh(mergeVertices(mergeGeometries(geometries), 0.0001), new THREE.MeshStandardMaterial({ color, metalness: .45, roughness: .42 })); mesh.name = name; output.add(mesh); }
const box = new THREE.Box3().setFromObject(output); const center = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3());
output.position.copy(center).multiplyScalar(-1); const root = new THREE.Group(); root.add(output); root.scale.setScalar(2 / Math.max(size.x,size.y,size.z));
const result = await new GLTFExporter().parseAsync(root, { binary: true });
fs.writeFileSync('public/models/mira-lv1.glb', Buffer.from(result));
console.log(JSON.stringify({groups:groups.size,size:size.toArray(),bytes:result.byteLength}));
