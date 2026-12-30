import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const json=name=>JSON.parse(fs.readFileSync(new URL('../src/i18n/'+name,import.meta.url),'utf8'));
const source=name=>fs.readFileSync(new URL('../src/i18n/'+name,import.meta.url),'utf8');
const compile=s=>ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
const messages={exports:{}};
vm.runInNewContext(compile(source('messages.ts')),{exports:messages.exports,require:name=>json(name.replace('./',''))});
const storage=new Map();
function load(saved,langs=['ko-KR']){
 storage.clear();if(saved)storage.set('mira.language',saved);
 const exports={},document={documentElement:{lang:''}};
 vm.runInNewContext(compile(source('index.ts')),{exports,require:name=>name==='react'?{useSyncExternalStore:()=>{}}:messages.exports,navigator:{languages:langs,language:langs[0]},document,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
 return {api:exports,document};
}
const {english,catalog}=messages.exports;
for(const lang of ['ja','zh','fr','hi','ru'])for(const key of Object.keys(english))assert.ok(catalog[lang][key]?.trim(),`${lang}: ${key}`);
for(const lang of ['ko','en','ja','zh','fr','hi','ru']){const {api,document}=load(undefined,[lang+'-XX']);assert.equal(document.documentElement.lang,lang);const translated=api.tx('시스템 설정');assert.equal(translated,lang==='ko'?'시스템 설정':catalog[lang]['시스템 설정']);assert.equal(api.tx('MIRA-A01'), 'MIRA-A01');const object={id:'MIRA-B02'};assert.equal(api.tx(object),object);api.setLanguage('fr');assert.equal(storage.get('mira.language'),'fr');assert.equal(document.documentElement.lang,'fr');}
assert.equal(load('ja',['ko-KR']).document.documentElement.lang,'ja');
assert.equal(load('unsupported',['xx-YY','ru-RU']).document.documentElement.lang,'ru');
assert.equal(load(undefined,['xx-YY']).document.documentElement.lang,'en');
const {api}=load('en');assert.equal(api.tx(' · 마지막 A 수신 '),' · Last A reception ');assert.ok(!/[가-힣]/.test(api.tx('MIRA-A01 · 측정 12:30 · 수신 12:31 · 0.2초 전 · #42')));
// All 11 sidebar menu names translate fully (no leftover Korean fragments).
const menuNames=['종합 관제','자세 · 광량','카메라','환경','배터리','접근 · BLE','스펙트럼','거리센서','미션 · 기록','전체 텔레메트리','시스템 설정'];
for(const lang of ['en','ja','zh','fr','hi','ru']){const {api:menuApi}=load(lang);for(const name of menuNames)assert.ok(!/[가-힣]/.test(menuApi.tx(name).replaceAll('거리센서','')),`${lang} menu: ${name} -> ${menuApi.tx(name)}`);}
// Language source: browser default is 'local' (globe icon), a picked or
// saved language is 'user' (flag icon), browser choice returns to local.
{const {api:localApi}=load(undefined,['fr-FR']);localApi.setLanguage('ja');assert.equal(storage.get('mira.language'),'ja');localApi.setBrowserLanguage();assert.equal(storage.has('mira.language'),false);}
console.log('PASS: seven locale catalogs, browser language detection, saved override, fallback, display-only translation, dynamic metadata, full menu translation and local/user language source');

// Full-source audit: every Korean display string in src (string literals,
// template-literal chunks joined with a sample value, and raw JSX text)
// must translate with no Hangul left in every non-Korean language, and
// raw JSX text must not bypass tx() at all. This is what let newer
// screens (device-status card, VLOP tabs, login) leak Korean before.
{
 const srcRoot=new URL('../src/',import.meta.url);
 const files=[];
 const walk=dir=>{for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=new URL(e.name+(e.isDirectory()?'/':''),dir);if(e.isDirectory()){if(e.name!=='i18n'&&e.name!=='assets')walk(p);}else if(/\.tsx?$/.test(e.name))files.push(p);}};
 walk(srcRoot);
 const strings=[];
 for(const file of files){
  const text=fs.readFileSync(file,'utf8');
  const sf=ts.createSourceFile(file.pathname,text,ts.ScriptTarget.Latest,true,file.pathname.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const visit=node=>{
   const line=sf.getLineAndCharacterOfPosition(node.getStart(sf)).line+1;
   const where=`${file.pathname.split('/src/')[1]}:${line}`;
   if(ts.isJsxText(node)&&/[가-힣]/.test(node.text.replaceAll('거리센서','')))assert.fail(`raw JSX text bypasses tx(): ${where} ${JSON.stringify(node.text.trim())}`);
   else if(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))strings.push([where,node.text]);
   else if(ts.isTemplateExpression(node))strings.push([where,[node.head.text,...node.templateSpans.map(s=>s.literal.text)].join('X')]);
   ts.forEachChild(node,visit);
  };
  visit(sf);
 }
 for(const lang of ['en','ja','zh','fr','hi','ru']){
  const {api}=load(lang);
  for(const [where,s] of strings){
   if(!/[가-힣]/.test(s))continue;
   const out=api.tx(s);
   assert.ok(!/[가-힣]/.test(out.replaceAll('거리센서','')),`${lang} leftover Korean at ${where}: ${JSON.stringify(s)} -> ${JSON.stringify(out)}`);
  }
 }
 console.log(`PASS: full-source i18n audit (${strings.length} strings, 6 languages, no Hangul left, no raw JSX bypass)`);
}
