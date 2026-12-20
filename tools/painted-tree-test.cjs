const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
global.window=global;
global.THREE=require(process.env.THREE_JS || 'three');
global.document={getElementById:()=>null};
global.ASSET_REGISTRY={}; global.instancePools={};
for(const name of ['painted-tree-profiles','painted-trees','prop-collision','arcade-wind-sway','physics']) require('../'+name+'.js');
const html=fs.readFileSync('arcade.html','utf8');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim()&&!m[0].includes('type="module"'))new vm.Script(m[1]);
vm.runInThisContext(html.slice(html.indexOf('    const PROP_VAR_NONE'),html.indexOf("    // A prop's canopy")));
PaintedTrees.install(ASSET_REGISTRY,paintedTreeProfiles);
assert.equal(Object.keys(ASSET_REGISTRY).length,6);
const log=console.log;console.log=()=>{};
let trials=0,shots=0,shaders=0,crowns=0;
const wind={x:.8,z:-.6,start:1.75};
for(const [type,def] of Object.entries(ASSET_REGISTRY)){
  const p=def.physics;
  assert.ok(fs.statSync(def.thumbnail).size>500);
  instancePools[type]={meshes:Array.from({length:type.includes('ek')?3:2},()=>({material:new THREE.MeshStandardMaterial()}))};
  for(const rot of [0,.83,Math.PI,4.71])for(const scale of [.6,1,1.8])for(const t of [0,1.35,5]){
    const obj={type,rot,scale,x:5,z:-8,y:4.7,yOffset:.12,rollZ:.04,tiltX:-.03};
    const v=paintedTreeVariation(obj),sh=scale*v.h,sw=scale*v.w;
    const m=new THREE.Matrix4().compose(new THREE.Vector3(obj.x,obj.y+obj.yOffset,obj.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(obj.tiltX+v.tiltX,rot,obj.rollZ+v.rollZ,'YXZ')),new THREE.Vector3(sw,sh,sw));
    function probe(x,y,z){
      const q=new THREE.Vector3(x,y,z).applyMatrix4(m);
      const shift=PaintedTrees.bend(def.paintedSpecies,obj,y/p.height,sh,wind.start+t);
      return propHitAt(obj,q.x+wind.x*shift,q.z+wind.z*shift,-99,wind,t,q.y);
    }
    for(const i of [1,12,p.stem.length-2]){
      const [x,z,r]=p.stem[i],y=(i+.5)/8;
      const hit=probe(x+.92*r,y,z);
      assert.equal(hit?.part,'TRUNK',type+' '+i);
      assert.ok(hit.safePos.every(Number.isFinite));
      assert.notEqual(probe(x+1.10*r,y,z)?.part,'TRUNK');
    }
    const sl=p.slices[26],y=(sl.y0+sl.y1)*.5;
    assert.equal(probe(sl.cx+sl.r-.03,y,sl.cz)?.part,'CANOPY');
    assert.equal(probe(sl.cx+sl.r+.03,y,sl.cz),null);
    assert.equal(probe(0,p.height+.05,0),null);
    assert.equal(probe(p.reach+1,1,0),null);
    trials++;
  }
  // Fire a low shot through a trunk, then clear the same tree on the outside.
  global.propVariationOff=true;
  for(const miss of [false,true]){
    const [cx,cz]=p.stem[12],obj={type,scale:1,x:-cx+(miss?p.reach+4:0),z:-12-cz};
    let impact=false;
    const result=GolfPhysics.simulateFlight({ballSpeedMph:80,launchAngleDeg:8,totalSpinRpm:2500,azimDeg:0,startPos:[0,0,0]},{
      wind:[0,0,0],getTerrainAt:()=>({type:'FAIRWAY',z:0,normal:[0,0,1]}),
      checkCollisionCallback(x,y,h,t){
        const hit=propHitAt(obj,x,-y,h,{x:0,z:0,start:0},t);
        if(hit?.part==='TRUNK'){assert.ok(t>.2);impact=true;}
        return hit?.part==='TRUNK'?hit:null;
      }});
    assert.equal(impact,!miss,type+' shot');
    assert.ok(result.path.every(a=>Number.isFinite(a.x+a.y+a.z)));
    assert.equal(result.path.some(a=>a.vy<-.1),!miss);
    shots++;
  }
  // A controlled random draw exercises the actual airborne canopy response.
  // Terrain is elevated so the test would fail if physics compared world altitude to tree height.
  const obj={type,scale:1,x:0,z:-14,y:35};
  const calm={start:0,x:0,z:0};
  const cfg={ballSpeedMph:110,launchAngleDeg:8,startPos:[0,0,35+p.height*.62],totalSpinRpm:2500};
  const random=Math.random;
  let entered=false;
  try {
    Math.random=()=>0;
    const flight=GolfPhysics.simulateFlight(cfg,{wind:[0,0,0],
      getTerrainAt:()=>({type:'FAIRWAY',z:35,normal:[0,0,1]}),
      checkCollisionCallback(x,y,h,t){
        const hit=propHitAt(obj,x,-y,h-35,calm,t,h);
        if(hit?.part==='CANOPY'){entered=true;return hit;}
        return null;
      }});
    assert.ok(entered && flight.path.some(a=>a.z>40 && a.vy<6 && a.vz<0),type+' canopy');
    crowns++;
  } finally { Math.random=random; }
  global.propVariationOff=false;
}
WindSway.init({});
for(const mph of [0,15,35]){
  global.currentWindMph=mph;global.currentWindDir=90;
  const w=PaintedTrees.snapshot();PaintedTrees.frame(w,2);
  assert.ok(Math.abs(w.x-(mph/35)**2)<1e-8);
  for(const [type,pool] of Object.entries(instancePools))for(const {material} of pool.meshes){
    const s={uniforms:{},vertexShader:'#include <common>\nvoid main(){\n#include <begin_vertex>\n}'};
    material.onBeforeCompile(s);
    assert.equal(s.uniforms.uPaintedWind.value.x,w.x);
    assert.ok(s.vertexShader.includes('ptOffset'));
    if(process.env.SHADER_DIR) fs.writeFileSync(process.env.SHADER_DIR+'/'+type+'.vert',s.vertexShader);
    shaders++;
  }
}
WindSway.setEnabled(false);assert.equal(PaintedTrees.snapshot().x,0);
PaintedTrees.installChoices(ASSET_REGISTRY);
const library=fs.readFileSync('arcade-library.js','utf8');
vm.runInThisContext(library.slice(library.indexOf('    window.placeBrightnessOf ='),library.indexOf('    window.loadPolyAsset =')));
global.propsVarianceEnabled=true;
const ratios={};
for(const [kind,primary,second,share] of [
  ['oak','ek_ah','ek_ag',.65],['spruce','gran_c','gran_d',.60],['pine','tall_a','tall_b',.60]
]){
  const choice='painted_auto_'+kind;
  let count=0;
  for(let i=0;i<10000;i++){
    const x=i%100-50,z=Math.floor(i/100)-50;
    const a=getPlacementParams(choice,x,z);
    assert.deepEqual(a,getPlacementParams(choice,x,z));
    assert.ok(a.type==='painted_'+primary||a.type==='painted_'+second);
    if(a.type==='painted_'+primary)count++;
    assert.equal(getPlacementParams('painted_'+second,x,z).type,'painted_'+second);
    const tree={...a,x,z},v=paintedTreeVariation(tree);
    assert.deepEqual(v,paintedTreeVariation(JSON.parse(JSON.stringify(tree))));
    assert.ok(v.h>=.85&&v.h<=1.15&&v.w>=.90&&v.w<=1.10);
    assert.ok(Math.hypot(v.tiltX,v.rollZ)<=Math.PI/60);
    assert.ok(v.tone.toArray().every(n=>n>=.95&&n<=1.05));
    assert.ok(a.rot>=0&&a.rot<2*Math.PI&&a.scale===1);
  }
  ratios[kind]=count/10000;
  assert.ok(Math.abs(ratios[kind]-share)<.015);
}
log({trials,shots,crowns,shaders,ratios});
