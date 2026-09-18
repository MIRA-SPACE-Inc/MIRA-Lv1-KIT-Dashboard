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
 vm.runInNewContext(compile(source('index.ts')),{exports,require:name=>name==='react'?{useSyncExternalStore:()=>{}}:messages.exports,navigator:{languages:langs,language:langs[0]},document,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
 return {api:exports,document};
}
const {english,catalog}=messages.exports;
for(const lang of ['ja','zh','fr','hi','ru'])for(const key of Object.keys(english))assert.ok(catalog[lang][key]?.trim(),`${lang}: ${key}`);
for(const lang of ['ko','en','ja','zh','fr','hi','ru']){const {api,document}=load(undefined,[lang+'-XX']);assert.equal(document.documentElement.lang,lang);const translated=api.tx('시스템 설정');assert.equal(translated,lang==='ko'?'시스템 설정':catalog[lang]['시스템 설정']);assert.equal(api.tx('MIRA-A01'), 'MIRA-A01');const object={id:'MIRA-B02'};assert.equal(api.tx(object),object);api.setLanguage('fr');assert.equal(storage.get('mira.language'),'fr');assert.equal(document.documentElement.lang,'fr');}
assert.equal(load('ja',['ko-KR']).document.documentElement.lang,'ja');
assert.equal(load('unsupported',['xx-YY','ru-RU']).document.documentElement.lang,'ru');
assert.equal(load(undefined,['xx-YY']).document.documentElement.lang,'en');
const {api}=load('en');assert.equal(api.tx(' · 마지막 A 수신 '),' · Last A reception ');assert.ok(!/[가-힣]/.test(api.tx('MIRA-A01 · 측정 12:30 · 수신 12:31 · 0.2초 전 · #42')));
console.log('PASS: seven locale catalogs, browser language detection, saved override, fallback, display-only translation and dynamic metadata');
