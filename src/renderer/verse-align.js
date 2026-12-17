'use strict';
// A forced alignment over the supplied lyric. A frame either emits a word piece,
// stays blank, or skips noise. Missing letters carry a penalty, never a made-up hit.
globalThis.VerseAlign=(()=>{
  const {split,weight,clamp}=VerseCore;
  const norm=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,'');
  const FRAME=.08;
  function vocab(tokens){
    return tokens.trim().split(/\r?\n/).map(s=>{
      const piece=s.slice(0,s.lastIndexOf(' '));
      return piece.startsWith('<')?null:{part:norm(piece),start:piece.startsWith('▁')};
    });
  }
  function frames(dst,raw,start,skip,stop,table){
    for(let n=0;n<raw.length/49;n++){
      const t=start+FRAME*n;if(t<skip-.001||t>=stop-.001)continue;
      const row=raw.subarray(n*49,n*49+49),best=Math.max(row[0],row[2]);
      if(row[2]<-10)continue;
      const pieces=[];
      for(let j=1;j<49;j+=2){
        const p=table[row[j]],v=row[j+1];
        if(v<best-9)break;
        if(!p?.part)continue;
        pieces.push({p,v:v-best,prob:Math.exp(v)});
      }
      if(pieces.length)dst.push({t,pieces});
    }
  }
  function fit(units,rows){
    const labels=units.map(norm),text=labels.join('');
    const hits=units.map(()=>[]);
    if(!text.length||!rows.length||text.length*rows.length>18000000)return hits;
    const offsets=[],owner=[],lookup=new Map();
    for(let i=0;i<labels.length;i++){
      offsets.push(owner.length);
      for(const ch of labels[i]){
        if(!lookup.has(ch))lookup.set(ch,[]);
        lookup.get(ch).push(owner.length);owner.push(i);
      }
    }
    const width=text.length+1,history=new Int8Array(rows.length*width);
    let prev=new Float32Array(width),cur=new Float32Array(width);
    for(let i=1;i<width;i++)prev[i]=-i*1.7;
    for(let f=0;f<rows.length;f++){
      const base=f*width;
      cur.set(prev);
      for(const {p:{part,start},v,prob} of rows[f].pieces){
        const len=part.length;
        for(const i of lookup.get(part[0])||[]){
          if(!text.startsWith(part,i)||owner[i+len-1]!==owner[i])continue;
          const boundary=offsets[owner[i]]===i;
          if(start&&!boundary)continue;
          const value=prev[i]+len*2.35+v*.85+Math.min(1,prob*2)+(start?.75:0);
          if(value>cur[i+len]){cur[i+len]=value;history[base+i+len]=len}
        }
      }
      for(let k=1;k<width;k++){
        if(cur[k-1]-1.7>cur[k]){cur[k]=cur[k-1]-1.7;history[base+k]=-1}
      }
      [cur,prev]=[prev,cur];
    }
    let pos=text.length;
    for(let f=rows.length-1;f>=0&&pos>0;){
      const step=history[f*width+pos];
      if(step===-1){pos--;continue}
      if(step>0){
        const j=pos-step,k=owner[j];
        const e=rows[f].pieces.find(q=>q.p.part===text.slice(j,pos)&&(!q.p.start||offsets[k]===j));
        if(e&&e.v>-5.5)hits[k].unshift({t:rows[f].t,len:step,offset:j-offsets[k],score:clamp(1+e.v/6,0,1)*clamp(e.prob*12,.25,1)});
        pos=j;
      }
      f--;
    }
    return hits;
  }
  // 20 ms RMS of the isolated voice, with hysteresis at breathing gaps.
  function energy(pcm){
    const env=new Float32Array(Math.ceil(pcm.length/320));
    for(let i=0;i<env.length;i++){
      let total=0;
      for(let j=i*320;j<Math.min(pcm.length,(i+1)*320);j++)total+=pcm[j]*pcm[j];
      env[i]=Math.sqrt(total/320);
    }
    return env;
  }
  function voices(env,lo,hi){
    let peak=.0001;lo=Math.max(0,Math.floor(lo*50));hi=Math.min(env.length,Math.ceil(hi*50));
    for(let i=lo;i<hi;i++)peak=Math.max(peak,env[i]);
    const threshold=Math.max(.00025,peak*.055),out=[];
    for(let i=lo;i<hi;i++){
      if(env[i]<threshold)continue;
      const a=i/50,b=(i+1)/50;
      if(!out.length||a-out.at(-1).end>.14)out.push({t:a,end:b});
      else out.at(-1).end=b;
    }
    return out.filter(x=>x.end-x.t>=.075);
  }
  function confidence(h,u){
    return h.reduce((s,x)=>s+x.len*x.score,0)/Math.max(1,norm(u).length);
  }
  // On melismas most of the time belongs to vowels, especially the cadence.
  // Choose nearby consonant/attack valleys jointly instead of spacing letters uniformly.
  function phraseStarts(units,env,from,to){
    const len=to-from,n=units.length,weights=units.map(weight);
    const total=weights.reduce((a,b)=>a+b,0);
    const target=Math.min(len,total*.18);
    const stretch=len>5&&n>=8 ? .66 : .32;
    const pace=(target+stretch*(len-target))/total;
    let t=from;const starts=[from];
    for(let i=1;i<n;i++){
      t+=pace*weights[i-1];
      const width=clamp(.65*pace*weights[i-1],.13,.43);
      let best=t,value=0;
      for(let j=Math.ceil(Math.max(starts.at(-1)+.09,t-width)*50);j<Math.min(env.length-4,(t+width)*50);j++){
        if(env[j]>env[j-1]||env[j]>env[j+1])continue;
        const before=Math.max(...env.subarray(Math.max(0,j-6),j));
        const after=Math.max(...env.subarray(j+1,j+7));
        const attack=Math.min(before,after);
        const score=1-env[j]/(attack+.00001)-.68*((j*.02-t)/width)**2;
        if(score>value){best=j*.02;value=score}
      }
      starts.push(clamp(best,starts.at(-1)+.04,to-(n-i)*.04));
    }
    starts.push(to);
    return starts;
  }
  function line(l,bound,env,isolated,hits){
    const units=split(l.text),n=units.length;
    if(!n||l.words||bound-l.t<.09)return null;
    const confidenceByWord=hits.map((h,k)=>confidence(h,units[k]));
    const fraction=confidenceByWord.filter(x=>x>=.34).length/n;
    const good=fraction>=.48&&confidenceByWord.reduce((s,v)=>s+v,0)/n>=.38;
    const anchors=hits.map((h,i)=>good&&confidenceByWord[i]>=.31?h:null);
    const first=anchors.find(Boolean)?.[0]?.t,last=anchors.findLast(Boolean)?.at(-1)?.t;
    let activity=isolated?voices(env,l.t,bound):[];
    if(activity.length){
      const relevant=[];
      for(const v of activity){
        if(v.t-(relevant.at(-1)?.end??l.t)>1.65&&!(last>=v.t-.32))break;
        relevant.push(v);
      }
      activity=relevant;
    }
    if(!good&&!activity.length)return null;
    let t=l.t;
    if(activity.length&&activity[0].t<t+1.6)t=Math.max(t,activity[0].t);
    if(first!=null&&first<t+.6&&anchors[0])t=clamp(Math.min(t,first-.06),l.t,bound);
    let end=activity.at(-1)?.end;
    if(last!=null)end=Math.max(end||0,last+.16);
    if(!end||end<t+.08)return null;
    if(!isolated&&(!anchors.at(-1)||bound-end<.5))end=bound-end<3?bound:Math.min(bound,end+1.1);
    end=Math.min(end+.035,bound);
    if(end-t<Math.max(.09,n*.038))return null;
    if(activity.length&&activity[0].t>t+.7&&!good)return null;
    if(!good&&activity.length===1&&activity[0].end-activity[0].t<.12*n)return null;
    const starts=new Array(n+1);starts[0]=t;starts[n]=end;
    let prev=0;
    for(let k=1;k<=n;k++){
      if(k<n){
        if(!anchors[k])continue;
        const left=anchors[prev]?.at(-1)?.t??starts[prev],right=anchors[k][0].t;
        let v=k===prev+1&&anchors[prev]?(left+right)*.5:right-.08;
        const region=activity.find(a=>a.t>left+.04&&a.t<=right+.09&&a.end>right-.12);
        if(region)v=region.t;
        const min=starts[prev]+.032*(k-prev),max=end-.032*(n-k);
        if(min>=max)continue;
        starts[k]=clamp(v,min,max);
      }
      const parts=units.slice(prev,k).map(weight);
      let total=parts.reduce((s,w)=>s+w,0);
      for(let j=prev+1;j<k;j++){
        starts[j]=starts[j-1]+(starts[k]-starts[j-1])*parts[j-prev-1]/total;
        total-=parts[j-prev-1];
      }
      prev=k;
    }
    if(!good&&activity.length&&end-t>.09*n){
      const alternate=phraseStarts(units,env,t,end);
      for(let i=1;i<n;i++)starts[i]=alternate[i];
    }
    // Snap inferred boundaries to separated vocal phrases and leave rests unpainted.
    for(let k=1;k<n;k++){
      let dist=anchors[k]?.length?.18:.55;
      const target=starts[k];
      for(const v of activity){
        if(v.t<=starts[k-1]+.04||v.t>=starts[k+1]-.04||Math.abs(v.t-target)>=dist)continue;
        starts[k]=v.t;dist=Math.abs(v.t-target);
      }
    }
    const words=units.map((text,k)=>{
      let stop=starts[k+1];
      const tail=activity.findLast(v=>v.t<stop-.025&&v.end>starts[k]+.04);
      if(tail&&tail.end<stop-.09)stop=tail.end;
      return {text,t:starts[k],end:stop};
    });
    return {t,end:words.at(-1).end,words,kind:good?'ctc':'voice'};
  }
  // A line tag is a prior. Fit both sides of the boundary together, so the
  // final syllables still compete with the next phrase after an early tag.
  function transitions(lines,rows,env,isolated,duration){
    const units=lines.map(l=>split(l.text));
    const at=i=>lines[i]?.t??duration;
    const fixed=l=>!l?.text||l.words?.length||l.end!=null;
    const cues=lines.map(l=>({t:l.t,floor:l.t,solid:false}));
    let cursor=0;
    for(let i=0;i<lines.length;i++){
      const l=lines[i],prev=lines[i-1],t=l.t;
      if(fixed(l))continue;
      const left=prev&&!fixed(prev)?units[i-1]:[],right=units[i];
      if(!right.length||at(i+1)-t<.28)continue;
      const lo=Math.max(t-9,(left.length?prev.t:t)-.42),hi=Math.min(t+9,at(i+1)+.22);
      while(cursor<rows.length&&rows[cursor].t<lo)cursor++;
      let stop=cursor;while(stop<rows.length&&rows[stop].t<hi)stop++;
      if(stop===cursor)continue;
      const u=left.concat(right),hits=fit(u,rows.slice(cursor,stop)),mid=left.length;
      const score=k=>confidence(hits[k],u[k]);
      const near=(a,b)=>hits.slice(a,b).some((h,j)=>h.length&&score(a+j)>=.35);
      const h=hits[mid],tail=hits[mid-1]?.at(-1),first=h[0],cue=cues[i];
      const min=prev&&!prev.text?t-Math.min(.62,(t-prev.t)*.28):t;
      const max=t+Math.min(1.45,(at(i+1)-t)*.45);
      // A single short token can belong to a backing vocal. Require
      // confirmation from neighbouring words and the correct piece boundary.
      if(tail&&tail.t>t-.09&&tail.t<max&&score(mid-1)>=.46&&tail.score>=.4&&
         tail.offset+tail.len===norm(u[mid-1]).length&&near(Math.max(0,mid-4),mid-1)){
        cue.floor=tail.t+.105;
      }
      if(first&&first.offset===0&&first.score>=.42&&score(mid)>=.48&&
         near(mid+1,mid+4)&&first.t>=min&&first.t<=max+.12){
        const onset=first.t-.12;
        const earlier=min<t&&onset<t-.27&&cue.floor===t&&h.at(-1).t<t+.24&&
          score(mid)>=.75&&(!tail||tail.t<onset);
        if(earlier)cue.floor=min;
        if(onset>=t+.16||earlier)cue.t=onset;
        cue.onset=cue.solid=Math.abs(onset-t)<=.16||cue.t!==t;
      }
      // Recheck the cadence alone when the next line is masked by instruments.
      // The joint path can otherwise assign the tail to a later identical sound.
      if(!cue.solid&&left.length>=3&&cue.floor<t+.1){
        const prior=fit(left,rows.slice(cursor,stop).filter(r=>r.t>=prev.t-.1&&r.t<t+.65));
        const word=prior.at(-1),last=word.at(-1);
        if(word.length>=2&&word[0].offset===0&&word[0].t>t-1.25&&last.t>t-.08&&
           last.t<max&&last.offset+last.len===norm(left.at(-1)).length&&
           confidence(word,left.at(-1))>=.55&&word.filter(p=>p.score>=.48).length>=2&&
           prior.slice(0,-1).filter((h,k)=>confidence(h,left[k])>=.36).length>=2){
          cue.floor=last.t+.105;
        }
      }
      cue.t=clamp(Math.max(cue.t,cue.floor),min,max);
      if(cue.floor>t+.09)cue.solid=true;
    }
    if(isolated)repeatCues(lines,cues,env,duration);
    return lines.map((l,i)=>{
      const span=at(i+1)-l.t;
      if(fixed(l)||span<=0)return l;
      const low=i&&!lines[i-1].text?l.t-Math.min(.62,(l.t-at(i-1))*.28):l.t;
      const high=l.t+Math.min(1.45,span*.45);
      const t=clamp(cues[i].t,low,high);
      return t===l.t&&!cues[i].template?l:{...l,t,template:cues[i].template};
    });
  }
  // Correlate a repeated vocal contour in log energy. Identical lyrics alone
  // are insufficient: a different arrangement must keep its own timing.
  function repeatCues(lines,cues,env,duration){
    const groups=new Map();
    for(let i=0;i<lines.length;i++){
      const l=lines[i];
      if(!l.text||l.words||l.end!=null)continue;
      const key=split(l.text).map(norm).join(' ');
      if(key.length<8)continue;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(i);
    }
    const log=Float32Array.from(env,v=>Math.log(v+.002));
    const span=i=>(lines[i+1]?.t??duration)-lines[i].t;
    let budget=18000000;
    for(const group of groups.values()){
      if(group.length<2)continue;
      const ref=group.filter(i=>cues[i].onset);
      for(const i of group){
        if(cues[i].solid||span(i)<1.5)continue;
        const suggestions=[];
        const peers=ref.length?ref:group;
        for(const j of peers.slice(0,10)){
          if(i===j||Math.abs(span(j)-span(i))>1.3)continue;
          const size=Math.round(Math.min(4,span(i),span(j))*50);
          const x=Math.round(lines[j].t*50)-15,y=Math.round(lines[i].t*50)-15;
          if(x<0||x+size>log.length)continue;
          budget-=size*109;if(budget<0)return;
          let best=.74,offset=null;
          for(let shift=-54;shift<=54;shift++){
            const start=y+shift;
            if(start<0||start+size>log.length)continue;
            let a=0,b=0,aa=0,bb=0,ab=0;
            for(let k=0;k<size;k++){
              const p=log[x+k],q=log[start+k];
              a+=p;b+=q;aa+=p*p;bb+=q*q;ab+=p*q;
            }
            const variance=(aa-a*a/size)*(bb-b*b/size);
            if(variance<size*size*.0001)continue;
            const score=(ab-a*b/size)/Math.sqrt(variance)-.035*Math.abs(shift/54);
            if(score>best){best=score;offset=shift*.02}
          }
          if(offset!=null)suggestions.push({j,d:offset+(ref.length?cues[j].t-lines[j].t:0),score:best});
        }
        if(!suggestions.length)continue;
        const close=suggestions.map(v=>suggestions.filter(p=>Math.abs(v.d-p.d)<.22))
          .sort((a,b)=>b.length-a.length)[0];
        if(close.length<(ref.length?1:3)||close.length*2<suggestions.length)continue;
        if(close.length===1&&close[0].score<.87)continue;
        const delta=close.reduce((s,v)=>s+v.d,0)/close.length;
        if(delta>.14&&delta<1.1)cues[i].t=Math.max(cues[i].floor,lines[i].t+delta);
        const best=close.sort((a,b)=>b.score-a.score)[0];
        if(ref.length&&best.score>.84&&Math.abs(best.d-(cues[i].t-lines[i].t))<.16){
          cues[i].template={index:best.j,shift:lines[i].t+best.d-cues[best.j].t};
        }
      }
    }
  }

  function align(base,env,rows,isolated,duration){
    const plain=!base.synced;
    const lines=plain?base.text.split(/\r?\n/).map(text=>({text:text.trim()})):transitions(base.lines,rows,env,isolated,duration);
    let all=null;
    if(plain){
      const units=lines.flatMap(l=>split(l.text));
      const hits=fit(units,rows);
      let offset=0;all=[];
      for(const l of lines){
        const parts=split(l.text),h=hits.slice(offset,offset+parts.length);offset+=parts.length;
        all.push(h);
        if(!parts.length)continue;
        const reliable=h.filter((a,i)=>confidence(a,parts[i])>.38);
        if(reliable.length<Math.ceil(.55*parts.length)||!h[0].length)return null;
        const start=h[0][0].t;
        l.t=Math.max(0,voices(env,start-.42,start+.14).at(-1)?.t??start-.16);
      }
    }
    const out=lines.map((l,i)=>{
      if(!l.text||l.words)return null;
      let j=i+1;while(j<lines.length&&lines[j].t==null)j++;
      const end=lines[j]?.t??duration;
      const matched=all?.[i]||fit(split(l.text),rows.filter(x=>x.t>=l.t-.08&&x.t<end));
      return line(l,end,env,isolated,matched);
    });
    // Reuse internal attacks only from an independently recognized repeat.
    // Never propagate estimated words from one weak chorus to another.
    for(let i=0;i<lines.length;i++){
      const tpl=lines[i].template,dst=out[i],src=tpl&&out[tpl.index];
      if(dst?.kind!=='voice'||src?.kind!=='ctc'||src.words.length!==dst.words.length)continue;
      const starts=src.words.map((w,k)=>k?w.t+tpl.shift:dst.t);
      if(starts.some((s,k)=>s>=dst.end-.04||(k&&s<starts[k-1]+.04)))continue;
      dst.words=dst.words.map((w,k)=>({...w,t:starts[k],end:starts[k+1]??dst.end}));
    }
    if(plain&&lines.some((l,i)=>l.text&&!out[i]))return null;
    return out.some(Boolean)?{plain,lines:out}:null;
  }
  return {fit,align,vocab,frames,energy,voices,confidence};
})();
