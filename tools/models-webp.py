#!/usr/bin/env python3
"""The pictures inside the game's models as WebP (EXT_texture_webp): a tree's leaf picture goes from about 430 kB to about 90.

    python3 tools/models-webp.py                 every model in trees/, mountains/, rocks/, animals/ and props/ that still holds a PNG
    python3 tools/models-webp.py trees/x.glb     only these
    python3 tools/models-webp.py --check         changes nothing; fails when a model still holds a large PNG
    python3 tools/models-webp.py --proof DIR     changes nothing; writes each picture before and after, side by side at double size

Run it after building a model (tools/trees, tools/mountains, tools/rocks, tools/animals write PNG). Needs Pillow with WebP.
- The colour under the transparent parts is kept (exact): it bleeds into the edges of the leaves when the picture is made smaller.
- Pictures of colour are lossy (quality 90, 95 for the small palettes), anything else (normals, roughness) stays lossless. JPEG is left alone.
- The shapes are not touched: every other byte of the model is the same.
- The PNG originals: in git, commit c8f16e8 (git show c8f16e8:trees/toon-lush.glb > lush.glb).
"""
import glob, io, json, os, struct, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

EXT = 'EXT_texture_webp'
DIRS = ('trees', 'mountains', 'rocks', 'animals', 'props')
LARGE = 20000   # bytes: --check minds a PNG above this


def read(path):
    b = open(path, 'rb').read()
    assert b[:4] == b'glTF', path
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    return j, b[28 + n:] if len(b) > 20 + n else b''


def view(j, data, i):
    v = j['bufferViews'][i]
    o = v.get('byteOffset', 0)
    return data[o:o + v['byteLength']]


def pngs(j):
    return [i for i, im in enumerate(j.get('images', [])) if im.get('mimeType') == 'image/png' and 'bufferView' in im]


def colour_only(j, image):
    """is the picture used for colour alone?"""
    tex = [t for t, x in enumerate(j.get('textures', [])) if x.get('source') == image]
    for m in j.get('materials', []):
        other = [m.get('normalTexture'), m.get('occlusionTexture'), m.get('pbrMetallicRoughness', {}).get('metallicRoughnessTexture')]
        if any(o and o.get('index') in tex for o in other):
            return False
    return True


def encode(raw, colour):
    im = Image.open(io.BytesIO(raw))
    im = im.convert('RGBA' if 'A' in im.getbands() or 'transparency' in im.info else 'RGB')
    out = io.BytesIO()
    if colour:
        im.save(out, 'WEBP', quality=95 if len(raw) < 120000 else 90, alpha_quality=100, method=6, exact=True)
    else:
        im.save(out, 'WEBP', lossless=True, method=6, exact=True)
    return out.getvalue()


def convert(path, write=True):
    j, data = read(path)
    new, pairs = {}, []
    for i in pngs(j):
        raw = view(j, data, j['images'][i]['bufferView'])
        w = encode(raw, colour_only(j, i))
        if len(w) > len(raw) * 0.9 or len(raw) - len(w) < 2000:
            continue   # nothing to win: a tiny palette
        new[j['images'][i]['bufferView']] = w
        j['images'][i]['mimeType'] = 'image/webp'
        for t in j.get('textures', []):
            if t.get('source') == i:
                del t['source']
                t.setdefault('extensions', {})[EXT] = {'source': i}
        pairs.append((raw, w))
    if not new:
        return path, os.path.getsize(path), os.path.getsize(path), pairs
    out = bytearray()
    for k, v in enumerate(j['bufferViews']):
        part = new.get(k, view(j, data, k))
        out += b'\0' * (-len(out) % 4)
        v['byteOffset'], v['byteLength'] = len(out), len(part)
        out += part
    out += b'\0' * (-len(out) % 4)
    j['buffers'][0]['byteLength'] = len(out)
    for key in ('extensionsUsed', 'extensionsRequired'):
        j[key] = sorted(set(j.get(key, []) + [EXT]))
    text = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode()
    text += b' ' * (-len(text) % 4)
    glb = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(text) + len(out), len(text), b'JSON') + text + struct.pack('<I4s', len(out), b'BIN\0') + bytes(out)
    before = os.path.getsize(path)
    if write:
        open(path, 'wb').write(glb)
    return path, before, len(glb), pairs


def main(args):
    files = [a for a in args if a.endswith('.glb')] or sorted(f for d in DIRS for f in glob.glob(d + '/*.glb'))
    if '--check' in args:
        bad = []
        for f in files:
            j, data = read(f)
            bad += ['%s: %s (%d kB PNG)' % (f, j['images'][i].get('name', i), len(view(j, data, j['images'][i]['bufferView'])) // 1000)
                    for i in pngs(j) if len(view(j, data, j['images'][i]['bufferView'])) > LARGE]
        print('\n'.join(bad) or 'no large PNG in %d models' % len(files))
        return 1 if bad else 0
    proof = args[args.index('--proof') + 1] if '--proof' in args else None
    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(lambda f: convert(f, not proof), files))
    for f, a, b, pairs in res:
        if a != b:
            print('%-40s %5d -> %5d kB' % (f, a // 1000, b // 1000))
        if proof:
            for k, (x, y) in enumerate(pairs):
                p, q = (Image.open(io.BytesIO(z)).convert('RGBA') for z in (x, y))
                sheet = Image.new('RGBA', (p.width * 2 + 8, p.height), (120, 160, 200, 255))
                sheet.alpha_composite(p); sheet.alpha_composite(q, (p.width + 8, 0))
                sheet.save(os.path.join(proof, os.path.basename(f)[:-4] + '_%d.png' % k))
    print('%d models: %.1f -> %.1f MB' % (len(res), sum(r[1] for r in res) / 1e6, sum(r[2] for r in res) / 1e6))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
