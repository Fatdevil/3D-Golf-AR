// Instanced tree motion and ball collision share the same shot clock and world-space offset.
(function(root) {
  'use strict';
  // peak metres at nominal scale, angular speed
  const tuning={oak:[0.78,1.08],spruce:[1.18,1.43],pine:[0.94,1.24]};
  const clock={value:0}, wind={value:{x:0,y:0}};
  function snapshot() {
    const dir=(root.currentWindDir||0)*Math.PI/180;
    const strength=root.WindSway && root.WindSway.isEnabled() ? Math.min(1,Math.abs(root.currentWindMph||0)/35)**2 : 0;
    return {start:performance.now()/1000,x:Math.sin(dir)*strength,z:-Math.cos(dir)*strength};
  }
  function frame(w,t){
    clock.value=w.start+t;
    wind.value.x=w.x; wind.value.y=w.z;
  }
  // Only the catalogue choices are virtual. Save the selected model ID and rotation.
  const pairs={
    oak:['Ek','painted_ek_ah','painted_ek_ag',.65],
    spruce:['Gran','painted_gran_c','painted_gran_d',.60],
    pine:['Tall','painted_tall_a','painted_tall_b',.60]
  };
  // Integer hash with centimetre resolution, independent of placement order.
  function sample(x,z,seed){
    let h=Math.imul(Math.round(x*100),0x1f123bb5)^Math.imul(Math.round(z*100),0x5f356495)^Math.imul(seed,0x9e3779b9);
    h=Math.imul(h^(h>>>16),0x7feb352d);
    h=Math.imul(h^(h>>>15),0x846ca68b);
    return ((h^(h>>>16))>>>0)/4294967296;
  }
  function placement(def,x,z){
    const pair=def.paintedPair;
    if(!pair) return null;
    return sample(x,z,11)<pair[3]?pair[1]:pair[2];
  }
  function variation(t){
    const offset=k=>sample(t.x,t.z,k)-.5;
    const lean=(offset(3)+.5)*Math.PI/60, dir=offset(4)*2*Math.PI;
    const L=1+offset(5)*.064, tint=offset(6)*.036;
    return {h:1+.30*offset(1),w:1+.20*offset(2),tiltX:lean*Math.cos(dir),
      rollZ:lean*Math.sin(dir),tone:new THREE.Color(L+tint,L,L-tint)};
  }
  function install(reg,entries){
    for(const {name,file,height,species,mb,profile} of entries){
      const id='painted_'+name.toLowerCase().replace('-','_');
      reg[id]={icon:species==='oak'?'🌳':'🌲',name:name.replace('-',' ')+' (målad)',cat:'nature',subcat:'TREES',
        file,thumbnail:file.replace('.glb','.webp'),targetHeight:height,yOffset:0,brightness:.15,
        biomes:['GLOBAL'],fileSizeMB:mb,autoVeg:false,style:'toon',evergreen:species!=='oak',
        crownShade:species!=='spruce',faceCards:species!=='spruce',cardSpin:species!=='spruce',
        paintedSpecies:species,physics:profile};
    }
  }
  function installChoices(reg){
    for(const [species,pair] of Object.entries(pairs)){
      reg['painted_auto_'+species]={...reg[pair[1]],name:pair[0]+' (automatisk variation)',paintedPair:pair};
    }
  }
  function uniforms(shader){
    shader.uniforms.uPaintedTime=clock;
    shader.uniforms.uPaintedWind=wind;
  }
  const pars='uniform float uPaintedTime;\nuniform vec2 uPaintedWind;\n';
  function glsl(def,base,y,scale) {
    const [amp,speed]=tuning[def.paintedSpecies];
    return `
      float ptPhase=dot((${base}).xz,vec2(0.137,0.193));
      float ptTime=uPaintedTime*${speed};
      float ptBend=smoothstep(0.18,1.0,(${y})/${def.targetHeight.toFixed(1)});
      vec2 ptOffset=uPaintedWind*(${amp}*(${scale})*ptBend*
        (0.76*sin(ptTime+ptPhase)+0.24*sin(2.31*ptTime+1.7*ptPhase)));
    `;
  }
  function patch(mat,def){
    const orig=mat.onBeforeCompile,prior=mat.customProgramCacheKey?.();
    mat.customProgramCacheKey=()=>String(prior)+'-painted-'+def.paintedSpecies;
    mat.onBeforeCompile=function(shader){
      if(orig) orig.call(this,shader);
      uniforms(shader);
      // Each column holds a rotated axis multiplied by its own scale.
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\n'+pars)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING
        ${glsl(def,'instanceMatrix[3]','position.y','length(instanceMatrix[1].xyz)')}
        mat3 ptM=mat3(instanceMatrix);
        transformed+=(vec3(ptOffset.x,0.0,ptOffset.y)*ptM)/
          max(vec3(dot(ptM[0],ptM[0]),dot(ptM[1],ptM[1]),dot(ptM[2],ptM[2])),vec3(1e-8));
        #endif
        `);
    };
    mat.needsUpdate=true;
  }
  function bend(kind,obj,h,sh,time){
    const [amp,speed]=tuning[kind], phase=obj.x*.137+obj.z*.193, t=time*speed;
    const f=Math.max(0,Math.min(1,(h-.18)/.82));
    return amp*sh*f*f*(3-2*f)*(.76*Math.sin(t+phase)+.24*Math.sin(2.31*t+1.7*phase));
  }
  function hit(def,obj,x,z,y,w,t=0){
    const p=def.physics,dx=x-obj.x,dz=z-obj.z,scale=obj.scale||1;
    // Reject distant props before looking up tilts or doing matrix work.
    const bound=1.2*scale*(p.height+p.reach+1.3);
    if(dx*dx+dz*dz>bound*bound) return null;
    const pv=root.paintedTreeVariation(obj), sw=scale*pv.w, sh=scale*pv.h;
    const dy=y-(obj.yOffset||0);
    const rx=(obj.tiltX||0)+pv.tiltX, rz=(obj.rollZ||0)+pv.rollZ;
    const reach=sw*p.reach+sh*(1.2+p.height*(Math.abs(rx)+Math.abs(rz)));
    if(dx*dx+dz*dz>reach*reach) return null;
    const rot=new THREE.Euler(rx,obj.rot||0,rz,'YXZ');
    const q=new THREE.Quaternion().setFromEuler(rot);
    const inv=q.clone().conjugate();
    const local=new THREE.Vector3(dx,dy,dz).applyQuaternion(inv);
    // Invert the horizontal bend at the point's unbent height (tilted trees).
    let sx=0,sz=0;
    if(w && (w.x||w.z)) for(let k=0;k<3;k++){
      const move=bend(def.paintedSpecies,obj,local.y/(sh*p.height),sh,w.start+t);
      sx=move*w.x; sz=move*w.z;
      local.set(dx-sx,dy,dz-sz).applyQuaternion(inv);
    }
    const h=local.y/sh;
    if(h<0 || h>p.height) return null;
    const lx=local.x/sw,lz=local.z/sw, stem=p.stem[Math.floor(h*8)];
    if(stem){
      const ax=lx-stem[0],az=lz-stem[1],d=Math.hypot(ax,az);
      if(d<stem[2]){
        const v=new THREE.Vector3(d>1e-7?ax/d:1,0,d>1e-7?az/d:0).applyQuaternion(q);
        const len=Math.hypot(v.x,v.z)||1, push=((stem[2]-d)*sw+.05)/len;
        return {type:obj.type,part:'TRUNK',height:p.height*sh,n:[v.x/len,-v.z/len,0],
          safePos:[x+v.x/len*push,-z-v.z/len*push]};
      }
    }
    if(h<p.crownY) return null;
    const sl=p.slices[Math.min(p.slices.length-1,Math.floor(h*p.slices.length/p.height))];
    if(Math.hypot(lx-sl.cx,lz-sl.cz)<sl.r)
      return {type:obj.type,part:'CANOPY',height:p.height*sh,localCrown:true};
    return null;
  }
  root.PaintedTrees={install,installChoices,variation,sample,placement,patch,pars,uniforms,glsl,frame,snapshot,bend,hit};
})(window);
