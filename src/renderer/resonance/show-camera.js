import {V,sat,sin,cos,pi} from './atelier.js';
const ease=t=>{t=sat(t);return t*t*(3-2*t)};
const wide=[0,1,2,3,4,5,6,7,1,8,2,4,7,3,6,5];
const quiet=[0,4,1,5,2,6,4,1];
const game=[0,1,0,2,3,1,4,2,0,3];
// Планы меняются по музыкальным фразам. В игре фигура остаётся сбоку
// от линии удара, макро и проезды вдоль струн доступны в концерте.
export function showCamera(camera){
  const target=V(),position=V(),up=V(0,1,0),depart=V(),aim=V(),grip=V();
  const eye0=V(0,1.33,.08),neck0=V(.23,1,.19),bridge0=V(-.14,.91,.2);
  return function compose(state,anchors,aspect,flags){
    const {t,b,power,beat,map}=state;
    const {cinema,menu,fit,steady,reduced}=flags;
    const fixed=steady||reduced;
    const move=fixed?0:1,step=b*pi*.5;
    const figure=anchors?.eye||eye0,neck=anchors?.neck||neck0;
    const bridge=anchors?.bridge||bridge0;
    // Камера сопровождает середину рабочей зоны. Быстрые смены позиций
    // видны в кадре, но не поворачивают объектив вслед за каждым пальцем.
    const hand=grip.copy(neck).lerp(bridge,.11).lerp(anchors?.fret||neck,.29);
    const bar=map?.bar||4,tempo=Math.max(68,Math.min(190,map?.bpm||118));
    const span=bar*(tempo>155?2:1);
    const start=map?.offset||0;
    const blocks=Math.max(0,(b-start)/span);
    const i=Math.floor(blocks),p=blocks-i;

    let x=.5,y=.5,roll=0,fov=36,name='Сцена',idx=0;
    function place(i,p){
      const k=move*(ease(p)-.5);
      roll=0;idx=0;
      if(fit){
        target.set(.01,.784,0);position.set(.24,1.066,3.06);
        fov=35;x=aspect>1.16?.37:.5;y=aspect>1.16?.50:.415;name='Образ';
      }else if(menu||!map){
        const pan=move*.12*sin(.35*t);
        target.set(.065,.911,.051);position.set(.53+pan,1.05+.065*pan,2.50+pan*.53);
        fov=37.5;x=aspect>1.18?.742:.768;y=.518;
        name='Саундчек';
      }else if(!cinema){
        idx=fixed?0:game[i%game.length];
        x=aspect<1.38?.188:.202;y=.441;
        const scale=aspect<1.38?.89:1;
        target.set(.089,.96,.04);
        switch(idx){
          case 1:position.set(-.83+.24*k,1.10+.12*k,2.27);name='Слева от сцены';break;
          case 2:position.set(.78-.28*k,.88-.20*k,2.39);name='У грифа';break;
          case 3:position.set(-.18+.26*k,.63+.12*k,2.50);name='От монитора';break;
          case 4:position.set(.31+.33*k,1.43-.11*k,2.36);name='С балкона';break;
          default:position.set(.34+.37*k,1.01,2.61);name='Фронт';
        }
        fov=36/scale;
        roll=.010*move*sin(step*.5);position.z-=.072*power*move;
      }else{
        // Режиссёр выбирает силу движения по энергии в начале такта.
        // Дальше камера сохраняет этот план до следующей границы.
        const phraseStart=Math.max(0,map.beats?.[i*span+start]||0);
        const a=map.energy?.[Math.floor((phraseStart+.28)*50)]/255;
        idx=fixed?0:(a<.32?quiet[i%quiet.length]:wide[i%wide.length]);
        const drive=power*move;
        switch(idx){
          case 1:{
            // От головки к левой руке, струны ведут взгляд к лицу.
            target.copy(hand).lerp(figure,.19);target.y+=.023;
            position.copy(neck).add(V(.748-.31*k,.19+.124*k,.48+.14*k));
            fov=31.5;roll=-.067-.11*k;name='Вдоль грифа';break;
          }
          case 2:
            target.copy(bridge).add(V(.131,.027,.004));
            position.copy(bridge).add(V(-.43+.34*k,.22-.17*k,.746-.11*k));
            fov=29.2;roll=.08+.08*k;name='Медиатор';break;
          case 3:
            target.set(.056,.968,.032);position.set(-.75+1.23*k,.225+.18*k,2.054+.17*k);
            fov=40;roll=.041-.068*k;name='Нижняя точка';break;
          case 4:
            target.copy(figure).lerp(neck,.31);target.y-=.036;
            position.copy(target).add(V(-.47+.52*k,.14+.084*k,1.22-.26*k));
            fov=29.5;name='Взгляд';break;
          case 5:
            target.set(.015,.884,.035);position.set(1.37-.58*k,1.65+.35*k,2.38+.72*k);
            fov=38.5;roll=-.021;name='Галерея';break;
          case 6:
            target.set(.051,1.053,.032);position.set(-1.16+.42*k,1.38-.26*k,1.41+.38*k);
            fov=34;name='За плечом грифа';break;
          case 7:
            target.copy(hand).lerp(bridge,.12);
            position.copy(target).add(V(.138-.29*k,.14+.11*k,.631+.14*k));
            fov=27.8;roll=.085*k;name='Смена лада';break;
          case 8:
            target.set(.03,.93,.091);position.set(.67-.70*k,.452+.21*k,1.996-.32*k);
            fov=37;roll=-.064;name='Соло';break;
          default:
            target.set(.059,.855,.017);
            position.set(.43-.66*k,1.08-.19*k,2.83-.34*k);
            fov=36.8;name='Общий план';
        }
        position.lerp(target,move*ease((.23-p)/.23)*.012*(.36+power));
        fov+=aspect<1.3?(1.3-aspect)*14:0;
        fov-=drive*.83;
        if(move){
          position.x+=.006*sin(t*1.35);
          position.y+=.004*cos(t*2.35);
          roll+=.003*sin(t*2.04)+.002*drive*(beat-.5);
        }
      }
    }
    place(i,p);
    // В конце такта за полсекунды выходим на следующий ракурс.
    // Интерполяция зависит только от доли, в том числе после перемотки.
    let transit=0;
    const window=Math.min(.32,(cinema?.56:.71)*tempo/(60*span));
    if(move&&map&&!fit&&!menu&&p>1-window){
      transit=ease((p+window-1)/window);
      depart.copy(position);aim.copy(target);
      const oldRoll=roll,oldFov=fov,oldName=name,oldIndex=idx;
      place(i+1,0);
      target.lerp(aim,1-transit);
      position.lerp(depart,1-transit);
      position.z+=.072*sin(pi*transit);
      roll=oldRoll+(roll-oldRoll)*transit;
      fov=oldFov+(fov-oldFov)*transit;
      if(transit<.5){name=oldName;idx=oldIndex}
    }
    const distance=target.distanceTo(position);
    camera.position.copy(position);
    camera.up.copy(up);camera.lookAt(target);camera.rotateZ(roll);
    camera.fov=fov;camera.aspect=aspect;
    if(x!==.5||y!==.5)camera.setViewOffset(1000*aspect,1000,(.5-x)*1000*aspect,(.5-y)*1000,1000*aspect,1000);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
    return {shot:name,index:idx,focus:distance,transit,smear:0,zoom:0,
      lead:cinema&&!fixed?i:0,eye:camera.position.toArray(),target:target.toArray()};
  };
}
