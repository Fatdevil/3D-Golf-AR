const assert = require('node:assert/strict');
const B = require('../arcade-shore-brush.js');
const S = require('../arcade-shore.js');
const fs = require('node:fs');
const path = require('node:path');
assert.equal(S.getLevel(), 'off');
const html = fs.readFileSync(path.join(__dirname, '../arcade.html'), 'utf8');
assert.ok(html.includes("window.ShorePlants.setLevel('off', true)"));
const make = (kind = 'mix', opt = {}, ground = 'ROUGH') => {
    const list = [];
    const env = {
        list, ocean: false,
        at: (x,z) => x < 0 ? {type: 'WATER', depth: -x / 3} : {type:ground, depth:0},
        add: o => list.push(o), remove: i => list.splice(i, 1)
    };
    const settings = { kind, radius: 3, density: 1, size: 1, ...opt };
    return { env, settings, list, draw: () => B.start(env, settings) };
};
function drag(scene, steps = 1) {
    const b = scene.draw();
    for (let k=0;k<=steps;k++) b.move({x:0,z:30*k/steps});
    assert.equal(b.move({x:0,z:30}),false);
    return scene.list;
}
const scene = make();
const plants = drag(scene);
assert.ok(plants.length > 30);
assert.ok(plants.every(o=>o.x >= -1.35 && o.x < 1.86 && B.owns(o.type)));
assert.ok(plants.some(o=>o.type === 'bank_reed'));
assert.ok(plants.some(o=>o.type === 'bank_cattail'));
assert.ok(plants.some(o=>o.type === 'bank_grass' && o.x >= 0));
const count = plants.length;
drag(scene);
assert.equal(plants.length,count,'same stroke cannot stack duplicates');
assert.ok(drag(make('reed',{density:2})).length > drag(make('reed',{density:0})).length);
const large = drag(make('cattail',{size:1.5}));
assert.ok(large.every(o=>o.scale>1 && o.type === 'bank_cattail'));
for (const ground of ['FAIRWAY','SAND','TEE','FOREGREEN','GREEN','OB']) {
    assert.equal(drag(make('reed',{},ground)).length,0,ground);
}
assert.equal(drag(make('cattail',{},'WASTE')).length,0);
const stones = drag(make('stone',{},'WASTE'));
assert.ok(stones.length && stones.every(o=>o.type.startsWith('bank_stone')));
const lake = make('lily');
assert.ok(drag(lake).length && lake.list.every(o=>o.x < 0));
const ocean = make('lily');
ocean.env.ocean = true;
assert.equal(drag(ocean).length,0);
const deep = make('reed');
deep.env.at = x => x<0 ? { type:'WATER', depth:2 } : { type:'ROUGH',depth:0 };
assert.ok(drag(deep).every(o=>o.x>=0));
const manual = ['toon_reed', 'toon_lily', 'toon_stone', 'toon_oak','shore_reed'].map(type=>({type,x:0,z:0}));
scene.list.push(...manual);
const erase = B.start(scene.env,{...scene.settings, erase:true});
erase.move({x:0,z:0});
assert.ok(erase.count>0 && erase.count<count);
assert.ok(manual.every(o=>scene.list.includes(o)));
assert.ok(scene.list.filter(o=>B.owns(o.type)).every(o=>o.x**2+o.z**2>9));
const gap = make('grass');
const stroke = gap.draw();
stroke.move({x:0,z:0});
stroke.gap();
stroke.move({x:0,z:20});
assert.ok(gap.list.every(o=>o.z<4 || o.z>16));

// Painted reeds, cattails, bank grass and lily pads are no obstacle; the stones keep the rock's hitbox.
const { propHitAt } = require('../prop-collision.js');
const reg = {
    toon_reed: { name: 'Vass', physics: { type: 'profile', trunk: { radius: 0.05, height: 0.65 } }, variants: ['x'] },
    toon_lily: { name: 'Näckros', physics: { type: 'cylinder', radius: 0.4, height: 0.05 } },
    toon_stone: { name: 'Sten', physics: { type: 'cylinder', radius: 0.5, height: 0.4, solid: true } },
    toon_stone_b: { name: 'Sten B', physics: { type: 'cylinder', radius: 0.5, height: 0.4, solid: true } },
    toon_stone_c: { name: 'Sten C', physics: { type: 'cylinder', radius: 0.5, height: 0.4, solid: true } }
};
B.register(reg);
for (const t of ['bank_reed', 'bank_cattail', 'bank_grass', 'bank_lily']) {
    assert.deepEqual(reg[t].physics, {}, t + ' has no hitbox');
    assert.equal(propHitAt({ type: t, x: 0, z: 0, scale: 1 }, reg[t], 0, 0, 0.02), null, t + ' lets the ball through');
}
for (const t of Object.keys(reg).filter(t => t.startsWith('bank_stone'))) assert.ok(reg[t].physics.solid, t + ' stays solid');
assert.ok(reg.toon_reed.physics.type === 'profile', 'the catalogue reed keeps its own hitbox');

// At most MAX_OBJECTS brushed objects on a course: the stroke stops and says so; erasing makes room again.
const big = make('mix', { radius: 8, density: 2 });
const full = big.draw();
for (let k = 0; k <= 400; k++) full.move({ x: 0, z: k * 2 });
assert.equal(big.list.filter(o => B.owns(o.type)).length, B.MAX_OBJECTS);
assert.ok(full.full);
const more = big.draw();
assert.equal(more.move({ x: 0, z: 900 }), false, 'a new stroke on a full course adds nothing');
assert.ok(more.full);
const rub = B.start(big.env, { ...big.settings, erase: true });
rub.move({ x: 0, z: 10 });
const room = rub.count;
assert.ok(room > 0);
const again = big.draw();
for (let k = 0; k <= 60; k++) again.move({ x: 0, z: 1000 + k * 2 });
assert.equal(big.list.filter(o => B.owns(o.type)).length, B.MAX_OBJECTS, 'the erased room is painted again, no further');
assert.ok(!scene.draw().full, 'a course far under the cap is not full');
console.log('Shore brush hitboxes, the per-course cap, placement, density, depth, protected areas, repeats and selective erasing passed.');
