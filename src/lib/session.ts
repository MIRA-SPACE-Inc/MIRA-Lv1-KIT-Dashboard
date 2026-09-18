export type Creds = { baseUrl: string; user: string; pass: string };
export type MissionSession = { mode: 'device' | 'demo'; creds: Creds };
const KEY = 'mira.session';
export function readSession(search: string, storage: Pick<Storage, 'getItem'>): MissionSession | null {
  const query = new URLSearchParams(search);
  if (query.has('demo')) return {mode:'demo',creds:{baseUrl:'http://localhost',user:'demo',pass:''}};
  try { const raw=storage.getItem(KEY); if(!raw)return null; const value=JSON.parse(raw); if((value.mode==='device'||value.mode==='demo') && typeof value.creds?.baseUrl==='string' && typeof value.creds.user==='string' && typeof value.creds.pass==='string')return value; } catch {}
  return null;
}
export function saveSession(session: MissionSession | null) { try { if(session)sessionStorage.setItem(KEY,JSON.stringify(session));else sessionStorage.removeItem(KEY); } catch {} }
export function sessionUrl(session: MissionSession | null, href: string) {
 const url=new URL(href); ['master','bypass','tab','demo'].forEach(key=>url.searchParams.delete(key));
 if(session?.mode==='demo')url.searchParams.set('demo','1');
 return url.pathname+url.search+url.hash;
}
