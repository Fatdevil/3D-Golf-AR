// The pictures inside the game's own models are WebP (tools/models-webp.py, EXT_texture_webp): a tree's leaf picture was about 430 kB as PNG.
// A model built anew holds PNG again until the tool has been run.
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
let failed = 0;
function check(name, ok, detail) { if (!ok) failed++; console.log((ok ? '  ✅ ' : '  ❌ ') + name + (detail ? '  ' + detail : '')); }
const large = [], broken = []; let n = 0, webp = 0, bytes = 0;
['trees', 'mountains', 'rocks', 'animals', 'props'].forEach(function (d) {
  fs.readdirSync(path.join(root, d)).filter(function (f) { return f.endsWith('.glb'); }).forEach(function (f) {
    const b = fs.readFileSync(path.join(root, d, f)), len = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + len).toString()), bin = 28 + len; n++;
    if (b.readUInt32LE(8) !== b.length || b.readUInt32LE(20 + len) !== j.buffers[0].byteLength) broken.push(f + ' lengths');
    (j.images || []).forEach(function (im, i) {
      const v = j.bufferViews[im.bufferView], at = bin + (v.byteOffset || 0), head = b.slice(at, at + 12).toString('latin1');
      if (im.mimeType === 'image/png' && v.byteLength > 20000) large.push(d + '/' + f + ' ' + Math.round(v.byteLength / 1000) + ' kB');
      if (im.mimeType !== 'image/webp') return;
      webp++; bytes += v.byteLength;
      if (head.slice(0, 4) !== 'RIFF' || head.slice(8) !== 'WEBP') broken.push(f + ' image ' + i + ' is not WebP');
      if (!j.textures.some(function (t) { return t.source === undefined && t.extensions && t.extensions.EXT_texture_webp.source === i; })) broken.push(f + ' image ' + i + ' has no texture');
      if ((j.extensionsRequired || []).indexOf('EXT_texture_webp') < 0) broken.push(f + ' does not say it needs WebP');
    });
    (j.accessors || []).forEach(function (a, i) { const v = j.bufferViews[a.bufferView], size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[a.componentType]; if (v && ((v.byteOffset || 0) + (a.byteOffset || 0)) % size) broken.push(f + ' accessor ' + i + ' is not aligned'); });
  });
});
check('no large PNG in the ' + n + ' models (python3 tools/models-webp.py)', !large.length, large.join(', '));
check(webp + ' WebP pictures, whole and used by their textures', webp > 40 && !broken.length, broken.slice(0, 5).join(', '));
check('at most 110 kB a picture on average (the library grows: a course loads only the models it has)', bytes / webp < 110e3, Math.round(bytes / webp / 1000) + ' kB');
if (failed) { console.log('\n' + failed + ' failed'); process.exit(1); }
console.log('\nModel pictures: all checks passed');
