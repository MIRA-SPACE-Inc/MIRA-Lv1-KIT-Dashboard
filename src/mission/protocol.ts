/** ESP32 integration proposal v1. This is a proposal only: the V1 firmware
 *  (MiraCamV1) does NOT implement this WebSocket contract. The firmware
 *  speaks HTTP only — POST/GET/DELETE /api/v1/session, GET
 *  /api/v1/telemetry, GET /api/v1/photo, POST /api/v1/color/* — polled once
 *  a second. See src/mission/firmware.ts and
 *  docs/mira-lv1-firmware-protocol-manual.md for the real contract. */
import type {Satellite, Reading, Role, LinkState, Network} from './model';
export type WireReading<T> = Pick<Reading<T>, 'value'|'valid'|'measuredAt'|'deviceTime'>;
type ReadingKeys = 'attitude'|'battery'|'environment'|'distance'|'cds'|'spectrum';
type ValueOf<T> = T extends Reading<infer V> ? V : never;
export type WireSatellite = Omit<Satellite, ReadingKeys|'receivedAt'> & {
 [K in ReadingKeys]: WireReading<ValueOf<NonNullable<Satellite[K]>>> | null
};
export interface TelemetryMessage {version:1;type:'telemetry';satellite:WireSatellite}
export interface StatusMessage {version:1;type:'status';network?:Omit<Network,'reportedAt'>;ble?:{state:LinkState;peerId:string|null;rssi:number|null;confirmed:boolean}}
export interface CommandMessage {version:1;type:'command';commandId:string;action:string;target:Role;args:Record<string,unknown>;requestedAt:number}
export interface AckMessage {version:1;type:'ack';commandId:string;status:'ack'|'complete'|'failed';message:string}
export interface PhotoMessage {version:1;type:'photo';commandId:string;satelliteId:string;fileId:string;capturedAt:number;distance:number|null;url:string}
export type DeviceMessage=TelemetryMessage|StatusMessage|AckMessage|PhotoMessage;
