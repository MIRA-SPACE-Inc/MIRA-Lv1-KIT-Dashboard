import { useEffect, useState } from 'react';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import { MiraThemeProvider } from './theme';
import { readSession, saveSession, sessionUrl, type Creds, type MissionSession } from './lib/session';
import './appearance.css';
import './components/LaunchpadStudio.css';
import './mission/palette.css';
export default function App() {
 const [session,setSession]=useState<MissionSession|null>(()=>{try{return readSession(window.location.search,sessionStorage);}catch{return readSession(window.location.search,{getItem:()=>null});}});
 useEffect(()=>{
   saveSession(session);
   const sync=()=>{window.history.replaceState(window.history.state,'',sessionUrl(session,window.location.href));};
   sync();window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);
 },[session]);
 const login=(creds:Creds)=>setSession({mode:'device',creds});
 const disconnect=()=>{saveSession(null);try{localStorage.removeItem('mira.master');localStorage.removeItem('mira.token');}catch{}window.history.replaceState(null,'',sessionUrl(null,window.location.href));setSession(null);};
 return <MiraThemeProvider>{session?<Dashboard {...session.creds} demoMode={session.mode==='demo'} onDisconnect={disconnect}/>:<Login onLogin={login}/>}</MiraThemeProvider>;
}
