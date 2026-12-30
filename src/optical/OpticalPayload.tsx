/**
 * 거리센서 page.
 *
 * One simple page with only what the hardware actually measures:
 * the ToF distance (metres) and the TCS34725 colour counts
 * (R/G/B/Clear), plus lux/CCT computed from those counts (labelled
 * as computed) and each sensor's ACK/ERR state. The page name is
 * shown as '거리센서' in every language. Anything without fresh
 * sensor data shows N/A instead of invented numbers.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { tx, useLanguage } from '../i18n';
import type { Snapshot } from '../mission/model';
import { fresh } from '../mission/model';
import { chromaticity, dn40, signalQuality } from './optics';
import { chartSegments } from '../lib/chartSegments';
import type { Rgbc } from './optics';
import './optical.css';

export interface OpticalPayloadProps {
  s: Snapshot;
  live: boolean;
  apiBase?: string;
  telemetryStale?: boolean;
  capture?: () => Promise<void>;
  image?: string;
  ledCtlToggle?: () => void;
  ledCtlBusy?: boolean;
}

const fmt = (v: number | null | undefined, d = 1) =>
  v === null || v === undefined || !Number.isFinite(v) ? 'N/A' : v.toFixed(d);
const timeStr = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });

/**
 * ACK/ERR with the dashboard-wide hysteresis: a single failed sample
 * must not blink a sensor to ERR. ERR only after failures continue
 * for 1 s or more; ACK returns as soon as a good sample arrives.
 */
function useAck(rawOk: boolean, now: number): boolean {
  const [ack, setAck] = useState(rawOk);
  const failSince = useRef<number | null>(null);
  useEffect(() => {
    if (rawOk) {
      failSince.current = null;
      setAck(true);
    } else if (failSince.current === null) {
      failSince.current = now;
    } else if (now - failSince.current >= 1000) {
      setAck(false);
    }
  }, [rawOk, now]);
  return ack;
}

/** Measured distance history, metres over the last 60 s of real
 *  receive time (now-60 s .. now). Invalid/out-of-range samples stay
 *  in the series as nulls and receive gaps over 600 ms break the
 *  line (lib/chartSegments) instead of being bridged. */
function DistanceChart({ points, now, emptyLabel }: {
  points: { time: number; value: number | null }[];
  now: number;
  emptyLabel: string;
}) {
  const valid = points.filter((p) => p.value !== null && Number.isFinite(p.value));
  if (valid.length < 2) return <div className="empty-state">{emptyLabel}</div>;
  const W = 640, H = 150, L = 46, R = 12, T = 14, B = 26;
  const ys = valid.map((p) => p.value as number);
  const x0 = now - 60000, x1 = now;
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (y1 - y0 < 0.05) { y1 += 0.025; y0 = Math.max(0, y0 - 0.025); }
  const pad = (y1 - y0) * 0.1; y0 = Math.max(0, y0 - pad); y1 += pad;
  const X = (x: number) => L + ((x - x0) / Math.max(1, x1 - x0)) * (W - L - R);
  const Y = (y: number) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  const segments = chartSegments(points.filter((p) => p.time > x0), 600)
    .map((seg) => seg.map((p) => `${X(p.time).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' '));
  return (
    <svg className="dist-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="distance history">
      {[y0, (y0 + y1) / 2, y1].map((v, i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeDasharray={i ? '3 4' : undefined} />
          <text x={L - 6} y={Y(v) + 4} textAnchor="end" className="dist-axis">{v.toFixed(2)}</text>
        </g>
      ))}
      {segments.map((pts, i) => (
        <polyline key={i} fill="none" stroke="#4da3ff" strokeWidth="2" points={pts} />
      ))}
      <text x={L} y={H - 6} className="dist-axis">{timeStr(x0)}</text>
      <text x={W - R} y={H - 6} textAnchor="end" className="dist-axis">{timeStr(x1)}</text>
    </svg>
  );
}

export default function OpticalPayload(p: OpticalPayloadProps) {
  const { language } = useLanguage();
  const ko = language === 'ko';
  const t = (a: string, b: string) => (ko ? a : language === 'en' ? b : tx(a));
  const { s } = p;
  const sat = s.A;

  /* Colour sensor (TCS34725) measured counts. */
  const reading = sat?.color ?? null;
  const colorLive = !!reading && fresh(reading, s.now) && !p.telemetryStale && reading.valid;
  const v = colorLive ? reading!.value : null;
  const counts: Rgbc | null = v ? { red: v.red, green: v.green, blue: v.blue, clear: v.clear } : null;
  const exposure = { gain: v?.gain ?? null, integrationMs: v?.integrationMs ?? null };
  const dn = counts ? dn40(counts, exposure, { saturated: v?.saturated }) : null;
  const quality = counts ? signalQuality(counts, exposure.integrationMs, v?.saturated) : null;
  const chroma = counts ? chromaticity(counts) : null;
  const opt = sat?.opticalStatus;

  /* Distance sensor (ToF) measured distance, metres. ACK means the
   * sensor answers — out_of_range (nothing in front) is still ACK. */
  const distReading = sat?.distance ?? null;
  const distLive = !!distReading && fresh(distReading, s.now) && !p.telemetryStale && distReading.valid;
  const distM = distLive ? distReading!.value : null;
  const distStatus = opt?.distance ?? null;
  const outOfRange = !!sat && !p.telemetryStale && distStatus === 'out_of_range';

  const distAck = useAck(
    !!sat && !p.telemetryStale && (distStatus === 'ok' || distStatus === 'out_of_range' || distLive),
    s.now,
  );
  const colorAck = useAck(colorLive, s.now);

  const distHistory = useMemo(() => s.history
    .filter((h) => h.role === 'A')
    .map((h) => ({ time: h.time, value: h.satellite.distance?.valid ? h.satellite.distance.value : null })), [s.history]);

  const badge = (kind: 'measured' | 'computed') => (
    <span className={`dist-badge ${kind}`}>
      {kind === 'measured' ? t('측정값', 'measured') : t('계산값', 'computed')}
    </span>
  );
  const kv = (label: string, value: ReactNode) => (
    <div className="kv"><span>{label}</span><b>{value}</b></div>
  );
  const swatch = chroma
    ? `rgb(${Math.round(chroma.r * 408)},${Math.round(chroma.g * 408)},${Math.round(chroma.b * 408)})`
    : 'var(--inset)';
  const signalState = !quality ? 'N/A'
    : quality.saturated ? t('포화', 'saturated')
      : quality.lowSignal ? t('저신호', 'low signal')
        : quality.nearSaturation ? t('포화 근접', 'near saturation')
          : t('정상', 'ok');

  return (
    <section className="page on" id="page-distance">
      <div className="page-head">
        <h2>거리센서</h2>
        <p>{t('앞쪽 거리와 빛의 색을 실측값으로 보여줍니다. 조도와 색온도는 측정값에서 계산한 값이며, 데이터가 없으면 N/A입니다.',
          'Measured front distance and light colour. Illuminance and colour temperature are computed from the measurements; missing data shows N/A.')}</p>
      </div>
      <div className="dist-status">
        <span className={distAck || colorAck ? 'badge ok' : 'badge err'}>
          {distAck || colorAck ? `${t('실시간 수신', 'LIVE')}${sat ? ` · ${sat.id}` : ''}` : t('연결 대기', 'WAITING')}
        </span>
        <span className="tag">{t('거리', 'Distance')} {distM !== null ? `${fmt(distM, 2)} m` : 'N/A'}</span>
        <span className="tag">Clear {counts?.clear ?? 'N/A'}</span>
        <span className="tag">lux {fmt(dn?.lux, 1)}</span>
        {quality?.saturated && <span className="badge err">{t('포화', 'SATURATED')}</span>}
      </div>

      <div className="grid g2">
        <div className="card">
          <h3>거리센서 (ToF) {badge('measured')}</h3>
          <p className="sub">TOF10120 · {t('측정 범위 0.1–1.8 m', 'range 0.1–1.8 m')}</p>
          <div className="dist-big">
            {distM !== null
              ? <>{fmt(distM, 2)} <small>m</small></>
              : outOfRange ? t('범위 밖', 'Out of range') : 'N/A'}
          </div>
          {kv(t('거리', 'Distance'), distM !== null ? `${fmt(distM * 1000, 0)} mm` : 'N/A')}
          {sat?.distanceRawMm != null && kv(t('원시 거리', 'Raw distance'), `${fmt(sat.distanceRawMm, 0)} mm`)}
          {kv(t('마지막 수신', 'Last received'),
            distReading && distLive ? timeStr(distReading.receivedAt) : t('실시간 데이터 없음', 'no live data'))}
          <DistanceChart points={distHistory} now={s.now}
            emptyLabel={t('거리 기록이 아직 없습니다', 'No distance history yet')} />
          <p className="note">{t('그래프는 유효하게 측정된 거리만 그립니다. 앞에 물체가 없으면 범위 밖으로 표시됩니다.',
            'The chart plots valid measured distances only. With nothing in front it shows out of range.')}</p>
        </div>

        <div className="card">
          <h3>{t('컬러센서', 'Colour sensor')} (TCS34725) {badge('measured')}</h3>
          <p className="sub">{t('RGB · Clear 원시 카운트입니다. 게인·적분시간이 다르면 직접 비교할 수 없습니다.',
            'Raw R/G/B/Clear counts. Not directly comparable across gain/integration settings.')}</p>
          <div className="swatch-row">
            <div className="swatch" role="img" aria-label={t('측정 색 스와치', 'measured colour swatch')} style={{ background: swatch }} />
            <div>
              <b style={{ fontSize: 18 }}>{v?.name ?? 'N/A'}</b>
              <p className="note">{colorLive
                ? `${t('수신', 'received')} ${timeStr(reading!.receivedAt)} · ${v?.model ?? 'TCS34725'}`
                : t('실시간 데이터 없음', 'no live data')}</p>
            </div>
          </div>
          {counts ? (
            <div className="dist-bars">
              {([['R', counts.red, '#f87171'], ['G', counts.green, '#22c55e'], ['B', counts.blue, '#4da3ff'], ['Clear', counts.clear, '#a3a3a3']] as const).map(([label, val, color]) => (
                <div className="dist-bar-row" key={label}><span>{label}</span>
                  <div className="dist-bar-track">
                    <i style={{ width: `${quality?.limit ? Math.min(100, val / quality.limit * 100) : 0}%`, background: color }} />
                  </div>
                  <b>{val}{quality?.limit ? ` / ${quality.limit}` : ''}</b></div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <strong>{t('연결 대기', 'Waiting for connection')}</strong>
              <span>{t('컬러센서 실시간 측정값이 없습니다. 위성에 연결하면 실제 값만 표시됩니다.',
                'No live colour-sensor measurement. Only real values are shown once connected.')}</span>
            </div>
          )}
          {kv('Gain / Integration', `${exposure.gain ?? 'N/A'}× / ${exposure.integrationMs ?? 'N/A'} ms`)}
          {kv(t('신호 상태', 'Signal state'), signalState)}
          {kv(t('풀스케일 사용률', 'Full-scale use'), quality?.fullScalePct != null ? `${fmt(quality.fullScalePct, 1)} %` : 'N/A')}
          {kv(t('조명 LED', 'Illumination LED'), opt?.ledCtl === 'on' ? t('켜짐', 'on') : opt?.ledCtl === 'off' ? t('꺼짐', 'off') : 'N/A')}
          <h3 style={{ marginTop: 16 }}>{t('조도 · 색온도', 'Illuminance · colour temperature')} {badge('computed')}</h3>
          {kv(t('조도', 'Illuminance'), dn?.lux != null ? `${fmt(dn.lux, 1)} lux` : 'N/A')}
          {kv(t('색온도', 'Colour temperature'), dn?.cctK != null ? `${fmt(dn.cctK, 0)} K` : 'N/A')}
          <p className="note">{t('조도·색온도는 RGB/Clear 측정값에서 계산한 값입니다. 포화·저신호이거나 백색 광원이 아니면 표시하지 않습니다.',
            'Illuminance and colour temperature are computed from the RGB/Clear measurements, and are not shown when saturated, low-signal, or the source is not white.')}</p>
          {quality?.saturated && (
            <p className="dist-warn">{t('센서가 포화되어 색을 정확히 잴 수 없습니다. 빛을 줄이거나 센서를 가려 보세요.',
              'The sensor is saturated and cannot measure colour accurately. Reduce the light or shade the sensor.')}</p>
          )}
        </div>

        <div className="card dist-span">
          <h3>{t('센서 상태', 'Sensor status')}</h3>
          <p className="sub">{t('센서가 응답하면 ACK, 1초 이상 응답이 없으면 ERR입니다. 앞에 물체가 없어 범위 밖인 것은 ERR이 아닙니다.',
            'ACK when the sensor answers, ERR after 1 s or more without a response. Out of range with nothing in front is not ERR.')}</p>
          <div className="dist-ack">
            <div className="ack-row">
              <div className="name"><b>거리센서 TOF10120</b><span>{t('앞쪽 거리 측정', 'front distance')}</span></div>
              <span className={`badge ${distAck ? 'ok' : 'err'}`}>{distAck ? 'ACK' : 'ERR'}</span>
            </div>
            <div className="ack-row">
              <div className="name"><b>{t('컬러센서', 'Colour sensor')} {v?.model ?? 'TCS34725'}</b><span>{t('RGB · Clear 측정', 'RGB · Clear measurement')}</span></div>
              <span className={`badge ${colorAck ? 'ok' : 'err'}`}>{colorAck ? 'ACK' : 'ERR'}</span>
            </div>
          </div>
          {kv(t('연결 상태', 'Link'), p.live && sat && !p.telemetryStale
            ? t('연결됨', 'connected') : t('연결 대기', 'waiting'))}
          {kv(t('위성 ID', 'Satellite ID'), sat?.id ?? 'N/A')}
        </div>
      </div>
    </section>
  );
}
