import { useId } from 'react';
import type { Attitude } from '../lib/attitude';
export default function FlightInstrument({ roll, pitch, yaw, valid = true, altitude }: Attitude & {valid?: boolean; altitude?: string}) {
  const id = useId().replace(/:/g, '');
  const alt = altitude !== undefined && altitude !== "" && Number.isFinite(Number(altitude)) ? Number(altitude) : null;
  const heading = ((yaw % 360) + 360) % 360;
  return <div className="flight-instrument">
    <svg viewBox="0 0 425 302" role="img" aria-label={valid ? `자세 계기판: 롤 ${roll.toFixed(1)}도, 피치 ${pitch.toFixed(1)}도, 방위 ${heading.toFixed(1)}도` : '자세 데이터 수신 대기'}>
      <defs><clipPath id={id}><circle cx="180" cy="143" r="107" /></clipPath><clipPath id={`${id}a`}><rect x="336" y="60" width="76" height="165" rx="4"/></clipPath><linearGradient id={`${id}s`} x2="0" y2="1"><stop stopColor="#164971"/><stop offset="1" stopColor="#4291b2"/></linearGradient><linearGradient id={`${id}g`} x2="0" y2="1"><stop stopColor="#735442"/><stop offset="1" stopColor="#342f2e"/></linearGradient></defs>
      <circle cx="180" cy="143" r="135" fill="var(--instrument-ring)" stroke="var(--line)"/>
      <g clipPath={`url(#${id})`}>
        <g transform={`translate(180 143) rotate(${-roll}) translate(0 ${pitch * 2.5})`}>
          <rect x="-650" y="-650" width="1300" height="650" fill={`url(#${id}s)`}/><rect x="-650" width="1300" height="650" fill={`url(#${id}g)`}/>
          <path d="M-650 0H650" stroke="#fff" strokeWidth="2"/>
          {Array.from({length:35},(_,i)=>(i-17)*5).filter(a=>a!==0).map(a=><g key={a} transform={`translate(0 ${-a*2.5})`} fill="#fff" stroke="#fff" opacity={a%10===0 ? .95 : .55}><path d={`M${a%10===0?-28:-15} 0H${a%10===0?28:15}`} strokeWidth="1"/>{a%10===0 && <><text x="-38" y="4" textAnchor="end" stroke="none" fontSize="11">{Math.abs(a)}</text><text x="38" y="4" stroke="none" fontSize="11">{Math.abs(a)}</text></>}</g>)}
        </g>
      </g>
      <circle cx="180" cy="143" r="108" fill="none" stroke="var(--line)" strokeWidth="2"/>
      {[-60,-45,-30,-20,-10,0,10,20,30,45,60].map(a=><g key={a} transform={`rotate(${a} 180 143)`}><path d={`M180 22v${a%30===0?12:7}`} stroke="var(--text)" strokeWidth="1.5"/>{a%30===0 && a!==0 && <text x="180" y="14" fontSize="10" textAnchor="middle" fill="var(--muted)">{Math.abs(a)}</text>}</g>)}
      <path d="M180 28l-6 10h12z" fill="#64e4c6" transform={`rotate(${-roll} 180 143)`}/>
      <path d="M124 143h32v7h12 M192 150h12v-7h32" fill="none" stroke="#ffcc64" strokeWidth="4" strokeLinejoin="round"/><circle cx="180" cy="143" r="3" fill="#ffcc64"/>
      <rect x="149" y="214" width="62" height="23" rx="4" fill="#101a25" stroke="#8c9aa7"/><text x="180" y="230" textAnchor="middle" fill="#fff" fontSize="12">{valid ? `${roll.toFixed(1)}°` : '—'}</text>
      <text x="180" y="279" textAnchor="middle" fill="var(--muted)" fontSize="11" letterSpacing="2">RELATIVE ATTITUDE</text>
      <text x="374" y="42" textAnchor="middle" fill="var(--muted)" fontSize="10" letterSpacing="1">ALT / m</text>
      <rect x="336" y="60" width="76" height="165" rx="4" fill="var(--instrument-ring)" stroke="var(--line)"/>
      <g clipPath={`url(#${id}a)`}>{Array.from({length:15},(_,i)=>Math.floor((alt??0)/10)*10+(i-7)*10).map(v=><g key={v} transform={`translate(336 ${143- (v-(alt??0))*2})`}><path d="M0 0h9" stroke="var(--muted)"/><text x="63" y="4" textAnchor="end" fill="var(--muted)" fontSize="11">{v}</text></g>)}</g>
      <path d="M333 143l9-13h68v26h-68z" fill="var(--panel)" stroke="var(--accent)"/><text x="378" y="147" textAnchor="middle" fill="var(--accent)" fontSize="14">{alt===null?'—':alt.toFixed(1)}</text><text x="374" y="245" textAnchor="middle" fill="var(--muted)" fontSize="9">BARO</text><text x="374" y="259" textAnchor="middle" fill="var(--muted)" fontSize="8">SEA LEVEL</text>
    </svg>
    <div className="heading-tape">{[-3,-2,-1].map(i=><span key={i}>{String(((Math.floor(heading/30)*30+i*30)%360+360)%360).padStart(3,'0')}</span>)}<strong>{valid ? `${heading.toFixed(1).padStart(5,'0')}°` : '—'}<small>REL YAW</small></strong>{[1,2,3].map(i=><span key={i}>{String((Math.floor(heading/30)*30+i*30)%360).padStart(3,'0')}</span>)}</div>
  </div>;
}
