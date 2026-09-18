import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToString} from 'react-dom/server';
globalThis.matchMedia=()=>({matches:false});
globalThis.localStorage={getItem:()=>null,setItem:()=>{}};
const server=await createServer({server:{middlewareMode:true,hmr:false},appType:'custom'});
try{
 const {default:MissionConsole}=await server.ssrLoadModule('/src/components/MissionConsole.tsx');
 const {MiraThemeProvider}=await server.ssrLoadModule('/src/theme.tsx');
 const noop=()=>{};
 const base={data:null,samples:[],attitude:{roll:0,pitch:0,yaw:0},zeroOffset:{roll:0,pitch:0,yaw:0},demo:false,connection:'DISCONNECTED',device:'test-device',events:[],image:'',tokens:0,busy:false,led:false,unoLed:false,calibration:'NORMAL',capture:noop,toggleLed:noop,toggleUnoLed:noop,zero:noop,calibrate:noop,rtc:noop,grant:noop,exportMission:noop,exportEvents:noop,exportImage:noop,command:'',setCommand:noop,sendCommand:noop};
 const render=props=>renderToString(React.createElement(MiraThemeProvider,null,React.createElement(MissionConsole,props)));
 const empty=render(base);assert.ok(empty.includes('DISCONNECTED'));assert.ok(empty.includes('WAITING FOR SIGNAL'));assert.ok(!empty.includes('NaN'));
 const frame={ax:'0',ay:'0',az:'1',gx:'0',gy:'0',gz:'0',mx:'0',my:'0',mz:'0',roll:'179',pitch:'-20',yaw:'359',temp:'25.5',pressure:'1013',altitude:'34.6',humidity:'42',battRaw:'612',lightRaw:'480'};
 const demo=render({...base,data:frame,samples:[{time:Date.now(),frame}],attitude:{roll:179,pitch:-20,yaw:359},demo:true,connection:'LIVE'});assert.ok(demo.includes('SIMULATION MODE'));assert.ok(demo.includes('DEMO SESSION'));assert.ok(demo.includes('34.6'));assert.ok(!demo.includes('NaN'));assert.ok(demo.includes('Mission overview'));
 console.log('PASS: empty/disconnected and live demo dashboard render, instrument altitude, truthful session labels, no NaN values');
}finally{await server.close();}
