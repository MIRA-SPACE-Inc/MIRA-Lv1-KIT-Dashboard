import en from './english.json';
import ja from './ja.json';
import zh from './zh.json';
import fr from './fr.json';
import hi from './hi.json';
import ru from './ru.json';
// Topbar connect button: ko/zh/ja/hi keep their full label; en/fr/ru
// use the short verb alone (Connect / Connecter / Подключить) so the
// topbar fits on one line.
export const english:Record<string,string>={...en,'장치 연결':'Connect','라이트 모드':'Light mode','다크 모드':'Dark mode','언어 선택':'Language','브라우저 언어 사용':'Use browser language'};
export const catalog:Record<string,Record<string,string>>={en:english,ja,zh,fr,hi,ru};
const extras:Record<string,string[]>={ja:['デバイス接続','ライトモード','ダークモード','言語','ブラウザーの言語を使用'],zh:['连接设备','浅色模式','深色模式','语言','使用浏览器语言'],fr:['Connecter','Mode clair','Mode sombre','Langue','Langue du navigateur'],hi:['डिवाइस कनेक्ट करें','लाइट मोड','डार्क मोड','भाषा','ब्राउज़र की भाषा'],ru:['Подключить','Светлая тема','Тёмная тема','Язык','Язык браузера']};
for(const [lang,values] of Object.entries(extras))['장치 연결','라이트 모드','다크 모드','언어 선택','브라우저 언어 사용'].forEach((key,i)=>catalog[lang][key]=values[i]);
