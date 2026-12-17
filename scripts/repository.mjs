// Без параметров только показывает подготовленное описание.
import {execFileSync} from 'node:child_process';
const repo='GhostOFFantasy/zvuk-glass';
const description='Звук (СберЗвук) на ПК — неофициальное приложение для Windows 10 и 11. Мой поток, FLAC, эквалайзер, тексты и плейлисты. Zvuk Nova · SberZvuk desktop music player for Windows.';
const topics=['zvuk','sberzvuk','sber-zvuk','zvuk-desktop','zvuk-player','zvuk-nova','zvuk-glass','windows','windows-10','windows-11','windows-app','desktop-app','desktop-music-player','audio-player','music-player','music-streaming','flac','equalizer','rust','tauri'];
if(process.argv.length===2){
 console.log(JSON.stringify({repo,description,topics},null,2));
}else if(process.argv.length===3&&process.argv[2]==='--apply'){
 const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8'}).trim();
 const before=JSON.parse(gh('api','repos/'+repo));
 if(!before.permissions?.admin)throw Error('Нужны права администратора');
 console.log('Прежние значения',JSON.stringify({description:before.description,topics:before.topics}));
 gh('repo','edit',repo,'--description',description);
 gh('api','--method','PUT','repos/'+repo+'/topics',...topics.flatMap(name=>['-f','names[]='+name]));
 const result=JSON.parse(gh('api','repos/'+repo));
 if(result.description!==description||result.topics.slice().sort().join()!==topics.slice().sort().join())throw Error('Проверьте описание и темы на GitHub');
 console.log('Описание и темы обновлены');
}else throw Error('Без параметров для предпросмотра, --apply для публикации');
