import {tx,locale,useLanguage,languages} from '../i18n';
import {useState} from 'react';
import {useMiraTheme} from '../theme';
import type {ReactNode} from 'react';
import {FiSun,FiMoon,FiGlobe,FiMenu,FiChevronsLeft,FiGrid,FiBluetooth,FiTarget,FiCamera,FiBarChart2,FiZap,FiThermometer,FiTerminal,FiActivity,FiSettings,FiDownload,FiWifi,FiCheck,FiRefreshCw,FiClock} from 'react-icons/fi';
import type {Attitude} from '../lib/attitude';
import type {MiraTelemetryFrame,MiraTelemetrySample,TelemetryConnectionState,MiraHealthData} from '../hooks/useMiraTelemetry';
import {useMissionSystem} from '../mission/useMissionSystem';
import LaunchpadPages,{pageNames,Card,NetworkStatus,ConnectionSettings,TelemetryTable} from '../mission/LaunchpadPages';
import type {MissionPage} from '../mission/LaunchpadPages';
import {exportSession} from '../mission/export';
import {fresh,missions} from '../mission/model';
import './MissionConsole.css';
interface Props {
 health?:MiraHealthData|null;
 onDisconnect?:()=>void;
 zeroOffset:Attitude; data:MiraTelemetryFrame|null; samples:MiraTelemetrySample[]; attitude:Attitude; demo:boolean; connection:TelemetryConnectionState; device:string;
 events:{t:string;tag:string;msg:string}[]; image:string; tokens:number; busy:boolean; led:boolean; unoLed:boolean; calibration:string;
 capture:()=>Promise<void>; toggleLed:()=>Promise<void>; toggleUnoLed:()=>Promise<void>; zero:()=>void; calibrate:(command:string)=>Promise<void>; rtc:()=>Promise<void>; grant:()=>Promise<void>;
 exportMission:()=>void; exportEvents:()=>void; exportImage:()=>Promise<void>; command:string; setCommand:(value:string)=>void; sendCommand:()=>Promise<void>;
}
export default function MissionConsole(p:Props){
 const {theme,toggleTheme}=useMiraTheme();
 const {language,setLanguage}=useLanguage();
 const logo=theme==='dark'?'W':'B';
 const [page,setPage]=useState<MissionPage>('overview');
 const [menuOpen,setMenuOpen]=useState(()=>window.innerWidth>800);
 const [notice,setNotice]=useState('');
 const [working,setWorking]=useState(false);
 const system=useMissionSystem({demo:p.demo,data:p.data,receivedAt:p.samples[p.samples.length-1]?.time??0,device:p.device,health:p.health,connection:p.connection,capture:p.capture,image:p.image});
 const {s}=system;
 function navigate(next:MissionPage){setPage(next);window.scrollTo({top:0,behavior:'instant'});if(window.innerWidth<=800)setMenuOpen(false);}
 async function legacy(action:()=>void|Promise<void>){setWorking(true);try{await action();setNotice(p.demo?'Demo: 실제 장비 명령은 전송하지 않았습니다.':'기존 장비 응답을 받았습니다.');}catch(e){setNotice('실패: '+String(e));}finally{setWorking(false);}}
 const nav:[MissionPage,ReactNode][]=[['overview',<FiGrid/>],['approach',<FiBluetooth/>],['attitude',<FiTarget/>],['camera',<FiCamera/>],['spectrum',<FiBarChart2/>],['battery',<FiZap/>],['environment',<FiThermometer/>],['logs',<FiTerminal/>]];
 const disabled=working||p.busy||(!p.demo&&!fresh(s.A?.attitude,s.now));
 return <div className={`mission-console ${menuOpen?'menu-expanded':'menu-collapsed'}`}>
 <aside className="mission-nav"><div className="mission-nav-top"><div className="mission-nav-brand"><img className={menuOpen?'mission-nav-logo':'mission-nav-symbol'} src={menuOpen?`/branding/MIRA_${logo}.png`:`/branding/MIRA-${logo}-sym.svg`} alt="MIRA SPACE"/>{tx(menuOpen&&<small>CONTROL-CENTER</small>)}</div></div><nav id="mission-navigation" aria-label={tx("관제 메뉴")}>{tx(nav.map(([key,icon],i)=><button key={key} title={tx(pageNames[key])} aria-label={tx(pageNames[key])} aria-current={page===key?'page':undefined} className={page===key?'selected':''} onClick={()=>navigate(key)}>{tx(icon)}<span>{tx(pageNames[key])}</span><small>0{tx(i+1)}</small></button>))}</nav><div className="mission-nav-bottom"><button aria-label={tx("전체 텔레메트리")} title={tx("전체 텔레메트리")} onClick={()=>navigate('telemetry')} className={page==='telemetry'?'selected':''}><FiActivity/><span>{tx("전체 텔레메트리")}</span></button><button aria-label={tx("시스템 설정")} title={tx("시스템 설정")} onClick={()=>navigate('settings')} className={page==='settings'?'selected':''}><FiSettings/><span>{tx("시스템 설정")}</span></button><button className="mission-nav-toggle" aria-label={tx(menuOpen?'메뉴 접기':'메뉴 펼치기')} title={tx(menuOpen?'메뉴 접기':'메뉴 펼치기')} aria-expanded={menuOpen} aria-controls="mission-navigation" onClick={()=>setMenuOpen(!menuOpen)}>{tx(menuOpen?<FiChevronsLeft/>:<FiMenu/>)}<span>{tx("메뉴 접기")}</span></button><small>MIRA Lv.1 / GROUND OPERATIONS</small></div></aside>
 {tx(menuOpen&&<button className="mission-nav-backdrop" aria-label={tx("메뉴 닫기")} onClick={()=>setMenuOpen(false)}/>)}
 <div className="mc-workspace"><section className="studio-lab"><header className="mc-topbar"><div className="studio-lab-brand">MIRA / GROUND STATION <span className="connection-pill">{tx(s.mode==='demo'?'SIMULATION':s.connected?'LIVE':'LIVE · OFFLINE')}</span></div><div className="topbar-right"><span className="utc-time"><FiClock/>{tx(new Date(s.now).toISOString().slice(11,19))} UTC</span><button onClick={()=>exportSession(s)}><FiDownload/>{tx("CSV 내보내기")}</button><button onClick={p.onDisconnect}><FiWifi/>{tx('장치 연결')}</button><button className="theme-switch" type="button" onClick={toggleTheme} aria-label={tx(theme==='dark'?'라이트 모드':'다크 모드')} title={tx(theme==='dark'?'라이트 모드':'다크 모드')}>{theme==='dark'?<FiSun/>:<FiMoon/>}<span>{tx(theme==='dark'?'라이트 모드':'다크 모드')}</span></button><label className="language-switch"><FiGlobe aria-hidden="true"/><select aria-label={tx('언어 선택')} value={language} onChange={e=>setLanguage(e.target.value as typeof language)}>{languages.map(([code,name])=><option key={code} value={code}>{name}</option>)}</select></label></div></header><NetworkStatus system={system}/><div className="studio-ribbon"><span>LOCAL <b>{tx(s.A?.id??'미수신')}</b> / PEER <b>{tx(s.B?.id??'연결 대기')}</b>{tx(" · 마지막 A 수신 ")}{tx(s.A?new Date(s.A.receivedAt).toLocaleTimeString(locale()):'—')}</span><span>{tx(s.mission?`${missions.find(m=>m.id===s.mission!.id)?.title} · ${s.mission.status}`:'임무 대기')}</span></div>
 <main className="mc-main"><div className="page-heading"><div><div className="eyebrow">MISSION CONTROL / {tx(page.toUpperCase())}</div><h1>{tx(page==='overview'?'두 위성, 하나의 관제 화면.':pageNames[page])}</h1><p>{tx(s.mode==='demo'?'하드웨어 없이 센서·연결·교육 미션을 체험하는 Demo입니다.':'ESP32가 보고한 측정값과 명령 응답을 표시합니다.')}</p></div>{tx(page!=='logs'&&<button className="primary" onClick={()=>navigate('logs')}>{tx("교육 미션 열기")}</button>)}</div>
 {tx(s.error&&<div className="alerts-list" role="alert"><span>{tx(s.error)}</span><button onClick={p.onDisconnect}>{tx("연결 설정 / Demo 선택")}</button></div>)}
 {tx(s.mission?.status==='running'&&page!=='logs'&&<div className="active-mission-strip"><span>{tx(missions.find(m=>m.id===s.mission!.id)?.title)} · {tx(s.mission.progress.toFixed(0))}%<small>{tx(s.mission.message)}</small></span><button onClick={system.stop}>{tx("미션 중지")}</button></div>)}
 <LaunchpadPages system={system} page={page} navigate={navigate}/>
 {tx(page==='telemetry'&&<TelemetryTable s={s}/>)}
 {tx(page==='settings'&&<><ConnectionSettings system={system}/><div className="mission-two"><Card title={tx("기존 장비 센서 보정")} kicker="LEGACY / MPU9250"><p>{tx("자이로는 정지 상태에서, 가속도는 수평으로, 자기계는 여러 방향으로 회전시켜 보정하세요.")}</p><div className="action-row">{tx([['CAL_GYRO','자이로'],['CAL_ACCEL','가속도'],['CAL_MAG','자기장'],['CAL_FULL','전체'],['CAL_RESET','보정 초기화']].map(([cmd,label])=><button key={cmd} disabled={disabled} onClick={()=>void legacy(()=>p.calibrate(cmd))}><FiRefreshCw/>{tx(label)}</button>))}<button disabled={disabled} onClick={()=>void legacy(p.zero)}>{tx("기존 A 영점")}</button></div><p>{tx("보고된 보정 상태: ")}{tx(p.calibration)}</p></Card><Card title={tx("기존 장비 관리")} kicker="LEGACY DEVICE"><div className="action-row"><button disabled={disabled} onClick={()=>void legacy(p.rtc)}>{tx("RTC 동기화")}</button><button disabled={disabled} onClick={()=>void legacy(p.toggleLed)}>ESP32 LED {tx(p.led?'끄기':'켜기')}</button><button disabled={disabled} onClick={()=>void legacy(p.toggleUnoLed)}>UNO LED {tx(p.unoLed?'끄기':'켜기')}</button><button disabled={disabled} onClick={()=>void legacy(p.grant)}>{tx("촬영 토큰 충전 (")}{tx(p.tokens)}/10)</button></div><p className="mission-note">{tx("LED 보조 제어는 기존 펌웨어 명령입니다. 상단 네트워크 LED의 상태 보고와는 별개입니다.")}</p></Card></div><Card title={tx("기존 펌웨어 명령")} kicker="LEGACY CONSOLE"><form className="command-form" onSubmit={e=>{e.preventDefault();void legacy(p.sendCommand);}}><input aria-label={tx("위성 명령")} value={p.command} onChange={e=>p.setCommand(e.target.value)} placeholder="CAL_GYRO"/><button disabled={disabled||!p.command.trim()}>{tx("전송")}</button></form><p className="mission-note">{tx("이 경로는 기존 프로토콜을 그대로 사용합니다. 확장 명령 ID·ACK 상태는 미션·기록 화면에 별도 표시됩니다.")}</p></Card></>)}
 <footer className="mc-footer"><span>MIRA LAUNCHPAD LEVEL 1 · {tx(s.mode.toUpperCase())}</span><span>{tx("A / B 장치 시각 동기화 ")}{tx(s.A?.clockSynced&&s.B?.clockSynced?'확인':'미확인')}{tx(" · 저장 ")}{tx(s.history.length)}{tx(" 프레임")}</span></footer>
 </main></section></div>{tx(notice&&<div className="mc-toast" role="status"><FiCheck/>{tx(notice)}<button aria-label={tx("알림 닫기")} onClick={()=>setNotice('')}>×</button></div>)}</div>;
}
