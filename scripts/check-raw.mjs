import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const compile = source => `data:text/javascript;base64,${Buffer.from(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText).toString('base64')}`;
const rawUrl=compile(fs.readFileSync('src/lib/rawProtocol.ts','utf8'));
const {
  parseRawAttitude, parseRawTelemetry, codeName, vec3Numbers, quatNumbers,
  RAW_ATTITUDE_FIELDS, RAW_TELEMETRY_FIELDS, RAW_TELEMETRY_FIELDS_NO_SAFE_MODE, RAW_TELEMETRY_FIELDS_LEGACY,
  RTC_STATUS_BY_CODE, COLOR_NAME_BY_CODE, TCS_STATUS_BY_CODE, RGB_LED_BY_CODE,
  RGB_MODE_BY_CODE, TX_RESULT_BY_CODE, DISTANCE_STATUS_BY_CODE,
  WHITE_STATUS_BY_CODE, SENSOR_BUS_STATUS_BY_CODE, IMU_STATUS_BY_CODE,
  CHARGE_STATE_LABELS,
}=await import(rawUrl);
assert.equal(RAW_ATTITUDE_FIELDS,24);
assert.equal(RAW_TELEMETRY_FIELDS,152);
assert.equal(RAW_TELEMETRY_FIELDS_NO_SAFE_MODE,151);
assert.equal(RAW_TELEMETRY_FIELDS_LEGACY,149);

// 프로토콜 문서 샘플 줄 (mira-lv1-raw-protocol.md §2/§3)
const A_LINE='A,12345,123450,1,0.000000,0.000000,0.707107,0.707107,1.250,-0.500,45.000,0.0100,-0.0060,0.9990,18.20,-6.80,31.50,1,0,1,100.0,0,0,7';
const T_LINE='T,42,123456,24.5,40.1,1013.2,0.012,-0.008,0.998,0.12,-0.05,0.03,0.02,-0.01,0.005,120,-45,210,0.01,-0.006,0.999,18.2,-6.8,31.5,0.0,0.0,0.0,1.0,31.25,1,1,100.0,36.4,7,0,0,2026,12,12,20,45,10,24.5,0,1,3.92,62.0,0.35,1.372,35.0,219,5.1,0.12,0.612,12.0,219,3.955,1,1.25,0.84,2.1,0.32,1200,500,600,400,4,24.0,0,1,128,153,102,0,68,42.5,0,,0,0,255,170,190,0,0,0,0,1,1,0,0,0,0,0,100,450,450,0,1,0,0,0,10,0,0,,,,170,190,0,1,1,1,2640,1,1,1,1,0,0,12,1,1,0,,,,,,,,,,,,,,,,,,,,,,,,';

{ // 빠른 자세 A 샘플
  const a=parseRawAttitude(A_LINE);
  assert.equal(a.sequence,12345);
  assert.equal(a.uptimeMs,123450);
  assert.equal(a.ready,true);
  assert.deepEqual(a.quatXyzw,[0,0,0.707107,0.707107]); // Z축 90°
  assert.deepEqual(a.gyroDpsCorr,[1.25,-0.5,45]);
  assert.deepEqual(a.accelGCorr,[0.01,-0.006,0.999]);
  assert.deepEqual(a.magUtCorr,[18.2,-6.8,31.5]);
  assert.equal(a.magValid,true);
  assert.equal(a.still,false);
  assert.equal(a.magCalibrated,true);
  assert.equal(a.fusionRateHz,100);
  assert.equal(a.accelRejected,false);
  assert.equal(a.magRejected,false);
  assert.equal(a.calibFlags,7); // 자이로+가속도+자력 전부 완료
  assert.equal(a.line,A_LINE);
}
{ // 전체 텔레메트리 T 샘플: 순서표 전 구간
  const t=parseRawTelemetry(T_LINE);
  assert.equal(t.sequence,42);
  assert.equal(t.uptimeMs,123456);
  assert.deepEqual(t.environment,{temperatureC:24.5,humidityPct:40.1,pressureHpa:1013.2});
  // BMP280은 습도 칸이 비어 옴 (대시보드가 습도 칸으로 BME/BMP 구분)
  assert.equal(parseRawTelemetry(T_LINE.replace(',40.1,',',,')).environment.humidityPct,null);
  assert.deepEqual(t.imu.accelGRaw,[0.012,-0.008,0.998]);
  assert.deepEqual(t.imu.gyroDpsCorr,[0.02,-0.01,0.005]);
  assert.deepEqual(t.imu.magCountsRaw,[120,-45,210]);
  assert.deepEqual(t.imu.quatXyzw,[0,0,0,1]);
  assert.equal(t.imu.chipTempC,31.25);
  assert.equal(t.imu.ahrsReady,true);
  assert.equal(t.imu.still,true);
  assert.equal(t.imu.magFieldUt,36.4);
  assert.equal(t.imu.calibFlags,7);
  assert.deepEqual([t.rtc.year,t.rtc.month,t.rtc.day,t.rtc.hour,t.rtc.minute,t.rtc.second],[2026,12,12,20,45,10]);
  assert.equal(t.rtc.statusCode,0);
  assert.equal(t.rtc.clockSynced,true);
  // 전원: 측정값과 추정값
  assert.equal(t.power.batteryRailV,3.92); // 측정
  assert.equal(t.power.batteryLevelEstPct,62); // 추정
  assert.equal(t.power.loadA,0.35);
  assert.equal(t.power.mainInaType,219);
  assert.equal(t.power.solarV,5.1);
  assert.equal(t.power.solarA,0.12);
  assert.equal(t.power.solarInaType,219);
  assert.equal(t.power.batteryTerminalVEst,3.955); // 추정
  assert.equal(t.power.chargeStateCode,1); // 솔라 충전 중 (추정)
  assert.deepEqual(t.cdsV,[1.25,0.84,2.1,0.32]);
  assert.deepEqual([t.color.clear,t.color.red,t.color.green,t.color.blue],[1200,500,600,400]);
  assert.equal(t.color.nameCode,1); // 흰색
  assert.deepEqual(t.color.previewRgb,[128,153,102]);
  assert.equal(t.color.chipId,68); // TCS34725
  assert.equal(t.color.ledOnDuringSample,null); // 78번 칸 빈 칸
  assert.equal(t.optical.tcsStatusCode,0);
  assert.deepEqual(t.optical.rgbLedPwm,[255,170,190]);
  assert.equal(t.optical.ledCtl,true); // 89번 칸
  assert.equal(t.optical.builtinLed,false); // 90번 칸 ESP32 내장 LED
  assert.equal(t.distance.validMm,450);
  assert.equal(t.distance.tofAck,true);
  assert.equal(t.whiteCalibration.target,10);
  assert.deepEqual(t.whiteCalibration.whiteRgb,[null,null,null]); // 106-108 빈 칸
  assert.equal(t.whiteCalibration.ledWhiteG,170);
  assert.deepEqual(t.statusLed,{red:false,green:true,blue:true});
  assert.equal(t.system.cameraModelCode,2640);
  assert.equal(t.system.i2cAckCount,12);
  assert.equal(t.system.extBleReady,true); // 123번 칸: 외장 모듈(BoT-nLE523) 준비됨
  assert.equal(t.system.extBleCollector,true); // 124번 칸: 연결을 거는 쪽(Client)
  assert.equal(t.system.peerCount,0); // 125번 칸: 상대 위성 수
  assert.equal(t.peers[0].rssiDbm,null); // 상대 위성 없음: 뒤쪽 칸 전부 빈 칸
  assert.equal(t.peers[1].cameraReady,null);
  assert.equal(t.bleBridge.rxBytes,null);
  assert.equal(t.bleBridge.connectedPin,null);
  // 구 펌웨어 149칸: 촬영 토큰 칸이 없어 null(값 없음)
  assert.deepEqual(t.cameraTokens,{remaining:null,total:null});
  assert.equal(t.safeMode,null); // 152번 칸 없음
}
{ // 촬영 토큰 150-151번 칸 (151칸): 남은 수/전체 수, 안전 모드 칸 없음
  const t=parseRawTelemetry(T_LINE+',7,10');
  assert.deepEqual(t.cameraTokens,{remaining:7,total:10});
  assert.equal(t.safeMode,null); // 구 펌웨어 151칸: 값 없음
  assert.equal(t.sequence,42); // 앞 칸 순서 그대로
  assert.equal(t.bleBridge.connectedPin,null); // 149번 칸 그대로
  const spent=parseRawTelemetry(T_LINE+',0,10');
  assert.deepEqual(spent.cameraTokens,{remaining:0,total:10}); // 소진
  // 빈 칸·정수 아님·음수는 값 없음(null)으로 둔다
  assert.deepEqual(parseRawTelemetry(T_LINE+',,').cameraTokens,{remaining:null,total:null});
  assert.deepEqual(parseRawTelemetry(T_LINE+',7.5,-1').cameraTokens,{remaining:null,total:null});
}
{ // 안전 모드 152번 칸 (152칸): 0/1, 빈 칸은 null
  assert.equal(parseRawTelemetry(T_LINE+',7,10,1').safeMode,true);
  assert.equal(parseRawTelemetry(T_LINE+',7,10,0').safeMode,false);
  assert.equal(parseRawTelemetry(T_LINE+',7,10,').safeMode,null);
  const t=parseRawTelemetry(T_LINE+',7,10,1');
  assert.deepEqual(t.cameraTokens,{remaining:7,total:10}); // 앞 칸 순서 그대로
  assert.equal(t.sequence,42);
}
{ // 빈 칸: 칸 수가 고정이라 순서가 밀리지 않는다
  const fields=T_LINE.split(',');
  fields[3]=''; // 온도 없음
  fields[45]=''; // 배터리 레일 전압 없음
  const t=parseRawTelemetry(fields.join(','));
  assert.equal(t.environment.temperatureC,null);
  assert.equal(t.environment.humidityPct,40.1); // 다음 칸 그대로
  assert.equal(t.power.batteryRailV,null);
  assert.equal(t.power.batteryLevelEstPct,62);
  const aFields=A_LINE.split(',');
  aFields[3]='0'; // ready=0, 뒤 칸 비움
  for(let i=4;i<24;i++)aFields[i]='';
  const a=parseRawAttitude(aFields.join(','));
  assert.equal(a.ready,false);
  assert.deepEqual(a.quatXyzw,[null,null,null,null]);
  assert.equal(quatNumbers(a.quatXyzw),null);
  assert.equal(vec3Numbers([1,null,3]),null);
  assert.deepEqual(vec3Numbers([1,2,3]),[1,2,3]);
}
{ // 형식 오류: 종류/칸 수/순번이 틀리면 throw (호출 쪽은 마지막 값 유지)
  assert.throws(()=>parseRawAttitude(T_LINE));
  assert.throws(()=>parseRawTelemetry(A_LINE));
  assert.throws(()=>parseRawTelemetry('T,1,2,3'));
  assert.throws(()=>parseRawTelemetry(T_LINE+',7')); // 150칸: 토큰 반쪽
  assert.throws(()=>parseRawTelemetry(T_LINE+',7,10,0,0')); // 153칸
  assert.throws(()=>parseRawAttitude(A_LINE+',0')); // 25칸
  assert.throws(()=>parseRawTelemetry(T_LINE.replace('T,42','T,'))); // 순번 없음
  assert.throws(()=>parseRawAttitude(''));
  // 개행/공백은 허용
  assert.equal(parseRawAttitude('  '+A_LINE+'\r\n').sequence,12345);
}
{ // 코드표: 숫자 -> 기존 상태 문자열
  assert.equal(codeName(RTC_STATUS_BY_CODE,0),'ok');
  assert.equal(codeName(RTC_STATUS_BY_CODE,2),'clock_needs_setting');
  assert.equal(codeName(COLOR_NAME_BY_CODE,1),'white');
  assert.equal(codeName(COLOR_NAME_BY_CODE,10),'manual');
  assert.equal(codeName(TCS_STATUS_BY_CODE,1),'tx_paused');
  assert.equal(codeName(TCS_STATUS_BY_CODE,12),'disabled'); // 안전 모드 컬러 비활성
  assert.equal(codeName(DISTANCE_STATUS_BY_CODE,4),'disabled'); // 안전 모드 거리 비활성
  assert.equal(codeName(RGB_LED_BY_CODE,7),'disabled'); // 안전 모드 RGB 비활성
  assert.equal(codeName(RGB_LED_BY_CODE,0),'applied');
  assert.equal(codeName(RGB_MODE_BY_CODE,2),'tx');
  assert.equal(codeName(TX_RESULT_BY_CODE,9),'other');
  assert.equal(codeName(DISTANCE_STATUS_BY_CODE,1),'out_of_range');
  assert.equal(codeName(WHITE_STATUS_BY_CODE,9),'other');
  assert.equal(codeName(SENSOR_BUS_STATUS_BY_CODE,9),'other');
  assert.equal(codeName(IMU_STATUS_BY_CODE,3),'wrong_id');
  assert.equal(codeName(IMU_STATUS_BY_CODE,null),null);
  assert.equal(codeName(IMU_STATUS_BY_CODE,99),null); // 모르는 코드
  assert.match(CHARGE_STATE_LABELS[1],/솔라 충전/);
  assert.match(CHARGE_STATE_LABELS[2],/완료 추정/);
  assert.match(CHARGE_STATE_LABELS[4],/외부 전원 추정/);
}
console.log('PASS: raw protocol parser (A 24칸/T 152칸·구 펌웨어 151/149칸 샘플, 촬영 토큰 150-151칸, 안전 모드 152칸, 빈 칸, ready=0, 형식 오류, 코드표 disabled 79=12/80=7/98=4, 충전 상태 라벨, 외장 모듈 123-125칸)');
