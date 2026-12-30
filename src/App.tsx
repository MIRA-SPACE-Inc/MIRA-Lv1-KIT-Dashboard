import { useEffect, useState } from 'react';
import Login from './components/Login';
import MissionConsoleHost from './components/MissionConsoleHost';
import { MiraThemeProvider } from './theme';
import { readSession, saveSession, sessionUrl, type Creds, type MissionSession } from './lib/session';
import { endFirmwareSession } from './mission/firmware';
import './appearance.css';
import './components/LaunchpadStudio.css';
import './mission/palette.css';
/** Device-first: first visit opens the device login. ?login=1 always
 *  shows the device login, even when a device session is stored.
 *  readSession() decides the initial session: a stored device session is
 *  restored, anything else shows the login. */
export default function App() {
 const [session,setSession]=useState<MissionSession|null>(()=>{try{return readSession(window.location.search,sessionStorage);}catch{return null;}});
 useEffect(()=>{
   saveSession(session);
   const sync=()=>{window.history.replaceState(window.history.state,'',sessionUrl(window.location.href));};
   sync();window.addEventListener('popstate',sync);return()=>window.removeEventListener('popstate',sync);
 },[session]);
 const login=(creds:Creds)=>setSession({mode:'device',creds});
 const disconnect=()=>{const creds=session?.creds;if(creds)void endFirmwareSession(creds.baseUrl);saveSession(null);window.history.replaceState(null,'',sessionUrl(window.location.href));setSession(null);};
 return <MiraThemeProvider>{session?<MissionConsoleHost {...session.creds} onDisconnect={disconnect}/>:<Login onLogin={login}/>}</MiraThemeProvider>;
}
