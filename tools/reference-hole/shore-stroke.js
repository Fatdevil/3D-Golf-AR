// Exercise the same canvas pointer handlers as a pen or mouse in Builder.
module.exports = async function (page) {
  const result = await page.evaluate(() => {
    const canvas = renderer.domElement, rect = canvas.getBoundingClientRect();
    const before = window.placedTrees.length;
    const heights = planeGeo.attributes.position.array.slice(), water = window.waterData.slice();
    const objects = () => window.placedTrees.filter(t => window.ShoreBrush.owns(t.type));
    const click = id => document.getElementById(id).click();
    click('tool-water');
    click('bank-paint');
    if (!window.ShoreBrush.active || window.ShorePlants.getLevel() !== 'off') throw Error('Wrong shore mode');
    camera.position.set(22, 38, 113);
    controls.target.set(22, 0, 110);
    controls.update();
    camera.updateMatrixWorld(true);
    function fire(name, x, z) {
      const pt = new THREE.Vector3(x, Math.max(-0.55, window.getTerrainSurfaceHeight(x,z)), z).project(camera);
      canvas.dispatchEvent(new PointerEvent(name, { bubbles: true, pointerId: 81, pointerType: 'pen',
        isPrimary: true, button: 0, buttons: name === 'pointerup' ? 0 : 1,
        clientX: rect.left + (pt.x+1)*rect.width/2, clientY: rect.top + (1-pt.y)*rect.height/2 }));
    }
    function drag(kind,x,z,x2,z2) {
      document.getElementById('bank-kind').value = kind;
      fire('pointerdown',x,z);
      fire('pointermove',x2,z2);
      fire('pointerup',x2,z2);
    }
    drag('mix',20,121,23,109);
    const n = objects().length;
    if (!n) throw Error('Stroke did not place props');
    window.performUndo();
    if (objects().length || window.placedTrees.length !== before) throw Error('Undo did not remove exactly one stroke');
    window.performRedo();
    if (objects().length !== n) throw Error('Redo failed');
    click('bank-erase');
    drag('mix',20,121,23,109);
    if (objects().length >= n || window.placedTrees.length - objects().length !== before) throw Error('Erase failed');
    window.performUndo();
    if (objects().length !== n) throw Error('Undo eraser failed');
    click('bank-add');
    drag('lily',14,114,15,111);
    drag('reed',21,101,20,98);
    drag('stone',24,106,24,107);
    if (!objects().some(o => o.type === 'bank_lily' && Math.abs(o.y + 0.54) < 0.01)) throw Error('Lily did not float');
    if (heights.some((a,i)=>a!==planeGeo.attributes.position.array[i]) || water.some((a,i)=>a!==window.waterData[i])) throw Error('Brush changed pond');
    click('tool-inspect');
    if (window.ShoreBrush.active) throw Error('Brush still active');
    return objects().reduce((m,t)=>{m[t.type]=(m[t.type]||0)+1;return m;},{});
  });
  await page.waitForFunction(types => types.every(t => window.customModels[t] && window.customModels[t] !== 'LOADING'),
    Object.keys(result), {timeout: 150000});
  return result;
};
