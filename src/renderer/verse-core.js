'use strict';
// A single media clock in seconds. No display offsets or translated strings in the cache.
globalThis.VerseCore=(()=>{
  const MIN_GAP=3;
  const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
  const split=s=>s.match(/\S+\s*/gu)||[];
  const weight=s=>.52+.48*Math.sqrt(s.trim().length)+.58*(s.match(/[аеёиоуыэюяaeiouyà-öø-ÿ]/giu)?.length||0);
  function time(s){
    if(!s)return NaN;
    if(/^\d+(?:\.\d+)?ms$/.test(s))return parseFloat(s)/1000;
    if(/^\d+(?:\.\d+)?s$/.test(s))return parseFloat(s);
    if(!/^(?:\d+:)?\d+:\d+(?:[.,]\d+)?$/.test(s))return NaN;
    return s.replace(',','.').split(':').reduce((a,v)=>a*60+Number(v),0);
  }
  function clean(line){
    line.text=line.text.trim();
    if(/^(?:[♫♬♪🎵…]+|(?:\(|\[)(?:instrumental|music|solo|проигрыш|инструментал)(?:\)|\]))$/iu.test(line.text))line.text='';
    if(!line.words?.length){delete line.words;return line;}
    const w=line.words;
    if(w.some((v,i)=>!Number.isFinite(v.t)||v.t<line.t-.4||(i&&v.t<w[i-1].t)||v.end!=null&&(!Number.isFinite(v.end)||v.end<=v.t))
      ||w.map(v=>v.text).join('').trim()!==line.text)delete line.words;
    else if(w.at(-1).end!=null)line.end=w.at(-1).end;
    return line;
  }
  function ttml(xml){
    if(!globalThis.DOMParser||/<!DOCTYPE/i.test(xml))return [];
    const doc=new DOMParser().parseFromString(xml,'application/xml');
    const lines=[];
    for(const p of doc.getElementsByTagNameNS('*','p')){
      const words=[];let text='';
      for(const node of p.childNodes){
        if(node.nodeType===3&&node.textContent.trim()===''){
          if(words.length){words.at(-1).text+=' ';text+=' '}
        }else if(node.localName==='span'&&node.hasAttribute('begin')){
          const t=time(node.getAttribute('begin')),end=time(node.getAttribute('end'));
          const part=node.textContent;
          words.push({t,end:Number.isFinite(end)?end:undefined,text:part});text+=part;
        }else text+=node.textContent;
      }
      let t=time(p.getAttribute('begin'));if(!Number.isFinite(t))t=words[0]?.t;
      const end=time(p.getAttribute('end'));
      if(Number.isFinite(t))lines.push(clean({t,text,words,end:Number.isFinite(end)?end:undefined}));
    }
    return lines;
  }
  function parse(l){
    if(typeof l?.text!=='string'||!l.text.trim())return null;
    const s=l.text.replace(/^\uFEFF/,'').trim();
    const xml=/<(?:\w+:)?tt\b/i.test(s);
    const lines=xml?ttml(s):[];
    if(!xml)for(let raw of s.split(/\r?\n/)){
      const y=raw.match(/^\s*\[(\d+),(\d+)\](.*)$/);
      if(y){
        const words=Array.from(y[3].matchAll(/\((\d+),(\d+)(?:,\d+)?\)([^()]*)/g),m=>({t:+m[1]/1000,end:(+m[1]+ +m[2])/1000,text:m[3]}));
        if(words.length)lines.push(clean({t:y[1]/1000,end:(+y[1]+ +y[2])/1000,text:words.map(x=>x.text).join(''),words}));
        continue;
      }
      const stamps=[];let m;
      while((m=raw.match(/^\s*\[(\d+:\d+(?:[.,]\d+)?)\]\s*/))){
        stamps.push(time(m[1]));raw=raw.slice(m[0].length);
      }
      const parts=raw.split(/<(\d+:\d+(?:[.,]\d+)?)>/g);
      for(const t of stamps){
        let at=t;const words=[];
        for(let i=0;i<parts.length;i+=2){
          const end=parts[i+1]?time(parts[i+1])+t-stamps[0]:undefined;
          if(parts[i]?.trim())words.push({t:at,end,text:parts[i]});
          else if(parts[i]&&words.length)words.at(-1).text+=parts[i];
          at=end;
        }
        const text=words.map(w=>w.text).join('');
        lines.push(clean({t,text,words:parts.length>1?words:undefined}));
      }
    }
    if(lines.length){
      const offset=Number(s.match(/^\s*\[offset:([+-]?\d+)\]/im)?.[1]||0)/1000;
      const result=[];
      for(const l of lines.sort((a,b)=>a.t-b.t)){
        if(offset)for(const obj of [l,...(l.words||[])]){
          obj.t=Math.max(0,obj.t-offset);if(obj.end!=null)obj.end-=offset;
        }
        const last=result.at(-1);
        if(last&&Math.abs(l.t-last.t)<.002){
          if(!last.text)result.pop();
          else{if(l.text&&last.text!==l.text){last.text+=' / '+l.text;delete last.words}continue}
        }
        result.push(l);
      }
      if(result.some(l=>l.text))return {synced:true,lines:result};
    }
    return xml?null:{synced:false,text:s.replace(/^\s*\[(?:ti|al|ar|by|offset|length):[^\]]*\]\s*/gim,'')};
  }
  function distribute(text,start,end,linear=false){
    const units=split(text),weights=linear?units.map(s=>s.length):units.map(weight),total=weights.reduce((a,b)=>a+b,0);
    let at=start;
    return units.map((text,i)=>{
      const t=at;at+=(end-start)*weights[i]/total;
      return {text,t,end:i===units.length-1?end:at};
    });
  }
  function timeline(base,duration,aligned,mode='auto'){
    if(!base?.synced&&!aligned?.plain)return base;
    const src=base.synced?base.lines:base.text.split(/\r?\n/).map((text,id)=>({text:text.trim(),t:aligned.lines[id]?.t,id})).filter(l=>l.text&&Number.isFinite(l.t));
    if(!src.length)return base;
    const usable=mode==='words'||mode==='auto';
    const out=[];
    const gap=(t,end,final=false)=>{
      if(end-t<MIN_GAP-.001)return;
      if(out.at(-1)?.gap){out.at(-1).end=end;out.at(-1).final=final;return}
      out.push({t,end,text:'',gap:true,final});
    };
    const startOf=(l,i)=>l?.text&&aligned?.lines[l.id??i]?.t!=null&&!l.words?aligned.lines[l.id??i].t:l?.t;
    const finish=Number.isFinite(duration)&&duration>0?duration:0;
    const first=src.findIndex(l=>l.text);
    if(first<0)return base;
    gap(0,startOf(src[first],first));
    for(let i=first;i<src.length;i++){
      const l=src[i];if(!l.text)continue;
      let j=i+1;while(j<src.length&&!src[j].text)j++;
      const final=j===src.length;
      const bound=final?(finish||l.t+5):startOf(src[j],j);
      // An explicit empty line ends the vocal. A following lyric instead
      // shares its corrected onset with this line, even across a bad LRC tag.
      const cutoff=i+1<j?Math.min(bound,src[i+1].t):bound;
      const t=clamp(startOf(l,i),out.at(-1)?.end||0,Math.max(0,bound-.01));
      if(bound<=t||finish&&t>=finish)continue;
      const raw=l.words, a=aligned?.lines[l.id??i];
      const estimate=clamp(.65+split(l.text).reduce((s,w)=>s+weight(w)*.245,0),1.25,8);
      let end=l.end??a?.end;
      if(!(end>t)){
        if(i+1<j)end=src[i+1].t;
        else end=bound-t>=estimate+MIN_GAP?t+estimate:bound;
        if(raw?.length){
          const last=raw.at(-1);
          end=Math.max(end,last.t+.35);
          if(bound-last.t>MIN_GAP+1.15)end=Math.min(end,last.t+clamp(weight(last.text)*.42,.5,1.8));
        }
      }
      end=clamp(end,t+.01,Math.max(t+.01,Math.min(bound,cutoff<l.t+.05?bound:cutoff)));
      let words=raw||a?.words;
      const good=words?.length&&words.every((w,k)=>w.t>=t-.01&&w.t<end&&(!k||w.t>words[k-1].t)&&w.text!=null)&&words.map(w=>w.text).join('').trim()===l.text.trim();
      if(good&&usable){
        words=words.map((w,k)=>{
          const next=words[k+1]?.t??end;
          let stop=w.end??next;
          if(next-w.t>=2.4&&w.end==null&&raw&&k+1<words.length)stop=w.t+clamp(weight(w.text)*.48,.55,2);
          return {...w,end:clamp(stop,w.t+.001,next)};
        });
      }else words=distribute(l.text,t,end,!usable);
      out.push({id:l.id??i,t,end,text:l.text,words,kind:!usable?'line':good?(raw?'source':a.kind):'estimate',dim:bound-end>=1.5});
      gap(end,bound,final);
    }
    return out.length?{synced:true,lines:out}:base;
  }
  function indexAt(lines,at){
    let lo=0,hi=lines.length;
    while(lo<hi){
      const m=(lo+hi)>>1;
      if(lines[m].t<=at+.00001)lo=m+1;else hi=m;
    }
    return lo-1;
  }
  return {parse,timeline,distribute,weight,split,indexAt,clamp};
})();
