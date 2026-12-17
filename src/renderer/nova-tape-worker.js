import {createTapeScene,lightingReady} from './nova-tape-scene.js';

let scene;
self.onmessage=async({data})=>{
  try{
    if(data.type==='start'){
      const prefiltered=await lightingReady;
      scene=createTapeScene(data.options);
      self.postMessage({type:'ready',prefiltered});
    }else if(data.type==='frame'){
      const ink=await scene.frame(data);
      self.postMessage({type:'drawn',ink});
    }
  }catch(error){
    self.postMessage({type:'failed',message:error?.message});
  }finally{
    for(const entry of data.faces||[])entry.image?.close();
  }
};
