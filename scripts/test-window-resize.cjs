const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const source=fs.readFileSync(require.resolve('../src/renderer/bridge.js'),'utf8');

test('only visible geometry and DPI changes trigger temporary low-cost rendering',()=>{
  let frame,finish;
  const events={}, changes=[];
  const window={__TAURI__:{core:{},event:{}},
    addEventListener(name,fn){events[name]=fn},
    dispatchEvent(ev){changes.push(ev.detail.active)}
  };
  const ctx={window,document:{addEventListener(){},hidden:false},innerWidth:1360,innerHeight:880,devicePixelRatio:1,
    CustomEvent,requestAnimationFrame(fn){frame=fn;return 1},cancelAnimationFrame(){frame=null},
    setTimeout(fn){finish=fn;return 1},clearTimeout(){finish=null}};
  vm.runInNewContext(source,ctx);
  const resize=patch=>{Object.assign(ctx,patch);events.resize();frame()};
  resize({});
  resize({innerWidth:0});
  resize({innerWidth:1360});
  assert.deepEqual(changes,[]);
  ctx.document.hidden=true;
  resize({innerWidth:980});
  ctx.document.hidden=false;
  resize({innerWidth:1360});
  assert.deepEqual(changes,[]);
  const classes=new Set(['win-hidden']);
  ctx.document.body={classList:{contains:x=>classes.has(x),toggle(){}}};
  resize({innerWidth:216,innerHeight:27});
  classes.clear();
  resize({innerWidth:1360,innerHeight:880});
  classes.add('win-restoring');
  resize({innerWidth:1680,innerHeight:1050});
  classes.clear();
  resize({});
  assert.deepEqual(changes,[]);
  resize({devicePixelRatio:1.5});
  resize({innerWidth:1200});
  assert.deepEqual(changes,[true]);
  finish();
  assert.deepEqual(changes,[true,false]);
  resize({innerHeight:765});
  events.blur();
  assert.deepEqual(changes,[true,false,true,false]);
  assert.equal(window.ZgResize.active,false);
});
