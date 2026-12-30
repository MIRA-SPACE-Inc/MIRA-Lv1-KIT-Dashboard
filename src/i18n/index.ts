import {useSyncExternalStore} from 'react';
import {catalog,english} from './messages';
export const languages=[['ko','한국어'],['en','English'],['ja','日本語'],['zh','中文'],['fr','Français'],['hi','हिन्दी'],['ru','Русский']] as const;
export type Language=typeof languages[number][0];
/** Where the active language came from: 'local' is the browser/OS default
 *  (the topbar shows a globe icon), 'user' is a language the user picked
 *  themselves (the topbar shows that language's flag). A saved choice from
 *  an earlier visit counts as 'user'; choosing "use browser language"
 *  clears the saved choice and returns to 'local'. */
export type LanguageSource='local'|'user';
export function resolveLanguage(values:readonly string[]):Language {for(const value of values){const base=value.toLowerCase().split(/[-_]/)[0];if(languages.some(([key])=>key===base))return base as Language;}return 'en';}
function browserLanguage():Language{return resolveLanguage(navigator.languages.length?navigator.languages:[navigator.language]);}
function initialState():{language:Language;source:LanguageSource}{try{const saved=localStorage.getItem('mira.language');if(languages.some(([key])=>key===saved))return {language:saved as Language,source:'user'};}catch{/* Storage can be unavailable; keep the in-memory language. */}return {language:browserLanguage(),source:'local'};}
const initial=initialState();
let current=initial.language;
let source:LanguageSource=initial.source;
const listeners=new Set<()=>void>();
function publish(){document.documentElement.lang=current;listeners.forEach(fn=>fn());}
export function setLanguage(value:Language){current=value;source='user';try{localStorage.setItem('mira.language',value);}catch{/* Storage can be unavailable; keep the in-memory language. */}publish();}
export function setBrowserLanguage(){current=browserLanguage();source='local';try{localStorage.removeItem?.('mira.language');}catch{/* Storage can be unavailable; keep the in-memory language. */}publish();}
document.documentElement.lang=current;
export function useLanguage(){const language=useSyncExternalStore(fn=>{listeners.add(fn);return()=>{listeners.delete(fn);};},()=>current,()=>current);const languageSource=useSyncExternalStore(fn=>{listeners.add(fn);return()=>{listeners.delete(fn);};},()=>source,()=>source);return {language,setLanguage,languageSource,setBrowserLanguage};}
export function locale(){return {ko:'ko-KR',en:'en-US',ja:'ja-JP',zh:'zh-CN',fr:'fr-FR',hi:'hi-IN',ru:'ru-RU'}[current];}
const keys=Object.keys(english).sort((a,b)=>b.length-a.length);
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const fragments=new RegExp(keys.map(escape).join('|'),'g');
/** Translate display strings only. Device IDs, protocol values and state enums stay intact. */
export function tx<T>(value:T):T {if(current==='ko'||typeof value!=='string')return value;const table=catalog[current]??{};const text=value.trim();const translated=table[text]??english[text];if(translated!==undefined)return value.replace(text,translated) as T;return value.replace(fragments,key=>table[key]??english[key]) as T;}
