// node scripts/build-resonance-ab.mjs <выходной HTML>.
// Изолируем модули в замыканиях, чтобы стенд открывался через file:// без сервера.
import fs from 'node:fs';
if(!process.argv[2])throw Error('Укажи путь для автономного стенда');
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
let js='';
for(const mod of ['music','session','sky','road']){
  const src=read('../src/renderer/resonance/'+mod+'.js');
  const names=[...src.matchAll(/^export (?:const|function|class) (\w+)/gm)].map(x=>x[1]).join(',');
  const body=src.replace(/^import .*$/gm,'').replace(/^export /gm,'');
  js+='const {'+names+'}=(()=>{\n'+body+'\nreturn {'+names+'};})();\n';
}
js+=read('resonance-ab.js');
const html=`<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><title>Резонанс · Сравнение</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;color:white;background:#060c1f;font:500 clamp(15px,1.3vw,20px)/1.5 "Segoe UI",sans-serif}canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}
main{width:100%;min-height:100vh;position:relative;background:linear-gradient(90deg,#03071bf2,#0b1022ce 35%,transparent 72%);padding:10vh 47vw 10vh 7vw;align-content:center}
header{position:absolute;inset:6vh 5vw auto;color:white;font-weight:650}#score{float:right}small{font-size:.77em;letter-spacing:.13em;color:#9affdf;font-weight:750}
h1{font-size:clamp(38px,5.3vw,80px);line-height:1;font-weight:800;letter-spacing:-.05em;transform:skewX(-7deg);margin:18px 0 32px}p{color:#d5ddef}b{color:#fff}
button{color:#061526;font:inherit;font-weight:700;background:#a2ffeb;border:0;border-radius:12px;padding:.7em 1.2em;cursor:pointer;margin-top:.7em}
button:hover{background:white}@media(max-width:820px){main{padding:10vw;background:#060c1fc9}}
</style><canvas id="bg"></canvas><canvas id="road"></canvas><header hidden><span id="track"></span><span id="score"></span></header><main></main><script type="module">${js}</script></html>`;

fs.writeFileSync(process.argv[2],html);
