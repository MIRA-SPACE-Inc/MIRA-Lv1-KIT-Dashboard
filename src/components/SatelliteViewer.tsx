import {tx} from '../i18n';
import { Component, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei/core/OrbitControls';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { FiBox, FiCrosshair, FiMaximize, FiRotateCcw, FiUpload, FiSettings, FiX } from 'react-icons/fi';
import type { Attitude } from '../lib/attitude';
import { useMiraTheme } from '../theme';

function dispose(model: THREE.Object3D) { model.traverse(node => { if (node instanceof THREE.Mesh) { node.geometry.dispose(); const mats = Array.isArray(node.material) ? node.material : [node.material]; mats.forEach(m => { Object.values(m).forEach(value => { if(value instanceof THREE.Texture) value.dispose(); }); m.dispose(); }); } }); }
function Model({model, attitude, quaternion, offset, axes}: {model: THREE.Object3D; attitude: Attitude; quaternion?:[number,number,number,number]; offset:number[]; axes:boolean}) {
  const ref = useRef<THREE.Group>(null);
  const target = useRef(new THREE.Quaternion());
  useFrame(() => { if (!ref.current) return; if(quaternion)target.current.fromArray(quaternion).normalize();else target.current.setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(attitude.pitch), THREE.MathUtils.degToRad(-attitude.yaw), THREE.MathUtils.degToRad(-attitude.roll), 'XYZ')); ref.current.quaternion.copy(target.current); });
  return <group ref={ref}><group rotation={offset.map(v=>THREE.MathUtils.degToRad(v)) as [number,number,number]}><primitive object={model}/></group>{tx(axes && <axesHelper args={[1.7]}/>)}</group>;
}
class CanvasBoundary extends Component<{children:ReactNode}, {error:boolean}> { state={error:false}; static getDerivedStateFromError(){ return {error:true}; } render(){return this.state.error ? <div className="viewer-empty">{tx("3D 렌더링을 시작할 수 없습니다. WebGL 설정을 확인해 주세요.")}</div> : this.props.children;} }
export default function SatelliteViewer({attitude, quaternion, demo, valid}: {attitude:Attitude; quaternion?:[number,number,number,number]; demo:boolean; valid:boolean}) {
 const { theme } = useMiraTheme();
 const [model, setModel] = useState<THREE.Object3D|null>(null);
 const [name,setName] = useState('MIRA Lv.1 · 1U');
 const [loading,setLoading] = useState(true);
 const [error,setError] = useState('');
 const [axes,setAxes] = useState(false);
 const [settings,setSettings] = useState(false);
 const [offset,setOffset] = useState([0,0,0]);
 const [view,setView] = useState(0);
 const box = useRef<HTMLDivElement>(null);
 const input = useRef<HTMLInputElement>(null);
 const request = useRef(0);
 useEffect(()=>{let active=true; new GLTFLoader().load('/models/mira-lv1.glb',g=>{ if(active&&request.current===0){setModel(g.scene);setLoading(false);}else dispose(g.scene);},undefined,()=>{if(active){setError('기본 모델을 불러오지 못했습니다. GLB 파일을 선택해 주세요.');setLoading(false);}}); return()=>{active=false;};},[]);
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
    const bounds=new THREE.Box3().setFromObject(gltf.scene); const size=bounds.getSize(new THREE.Vector3());const extent=Math.max(size.x,size.y,size.z);if(!Number.isFinite(extent)||extent<=0)throw new Error('표시할 수 있는 3D 형상이 없습니다.');
    const center=bounds.getCenter(new THREE.Vector3());gltf.scene.position.sub(center);const normalized=new THREE.Group();normalized.add(gltf.scene);normalized.scale.setScalar(2/extent);
    if(id!==request.current){dispose(normalized);return;}setModel(normalized);setName(file.name);setView(v=>v+1);
   }catch(e){setError(e instanceof Error?e.message:'모델 파일을 확인해 주세요.');}finally{if(id===request.current)setLoading(false);}
 }
 return <div className="satellite-view" ref={box}>
   <div className="viewer-grid"/><div className="viewer-orbit orbit-one"/><div className="viewer-orbit orbit-two"/>
   <div className="viewer-label"><span className="tiny-dot"/>{tx(demo?'DEMO ATTITUDE':valid?'ATTITUDE TRACKING':'AWAITING TELEMETRY')}</div>
   <div className="viewer-top-right">1U<br/><span>CUBESAT</span></div>
   <CanvasBoundary><Canvas key={view} dpr={[1,1.5]} camera={{position:[3.5,2.5,3.8],fov:37}} gl={{antialias:true}} fallback={<div className="viewer-empty">{tx("WebGL을 지원하는 브라우저가 필요합니다.")}</div>}><ambientLight intensity={theme==='light'?1.8:1.3}/><hemisphereLight args={['#d9e9ff','#666a8c',2]}/><directionalLight position={[4,6,4]} intensity={3}/><directionalLight position={[-4,2,-2]} color="#7bbfff" intensity={2}/><Suspense fallback={null}>{tx(model&&<Model model={model} attitude={attitude} quaternion={quaternion} axes={axes} offset={offset}/>)}</Suspense><OrbitControls makeDefault enablePan={false} minDistance={2.5} maxDistance={9}/></Canvas></CanvasBoundary>
   {tx(loading&&<div className="viewer-loading">{tx("위성 모델 불러오는 중…")}</div>)}
   {tx(error&&<div className="viewer-error" role="alert">{tx(error)}<button aria-label={tx("오류 닫기")} onClick={()=>setError('')}><FiX/></button></div>)}
   <div className="viewer-caption"><FiBox/><span>{tx(name)}<small>{tx("드래그하여 회전 · 스크롤하여 확대")}</small></span></div>
   <div className="viewer-tools">
     <button title={tx("시점 초기화")} aria-label={tx("시점 초기화")} onClick={()=>setView(v=>v+1)}><FiRotateCcw/></button>
     <button title={tx("좌표축 표시")} aria-label={tx("좌표축 표시")} aria-pressed={axes} onClick={()=>setAxes(!axes)}><FiCrosshair/></button>
     <button title={tx("모델 방향 보정")} aria-label={tx("모델 방향 보정")} aria-pressed={settings} onClick={()=>setSettings(!settings)}><FiSettings/></button>
     <button title={tx("GLB/GLTF 불러오기")} aria-label={tx("GLB/GLTF 불러오기")} onClick={()=>input.current?.click()}><FiUpload/></button>
     <button title={tx("전체 화면")} aria-label={tx("전체 화면")} onClick={()=>{const task=document.fullscreenElement?document.exitFullscreen():box.current?.requestFullscreen();task?.catch(()=>setError('이 브라우저에서는 전체 화면을 사용할 수 없습니다.'));}}><FiMaximize/></button>
   </div>
   <input ref={input} hidden type="file" accept=".glb,.gltf" onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/>
   {tx(settings&&<div className="model-settings"><strong>{tx("모델 기준 방향")}</strong>{tx(['X','Y','Z'].map((axis,i)=><label key={axis}>{tx(axis)}<input type="number" min="-180" max="180" step="1" value={offset[i]} onChange={e=>setOffset(v=>v.map((x,j)=>i===j?Math.max(-180,Math.min(180,Number(e.target.value))):x))}/>°</label>))}<button onClick={()=>setOffset([0,0,0])}>{tx("보정 초기화")}</button></div>)}
 </div>;
}
