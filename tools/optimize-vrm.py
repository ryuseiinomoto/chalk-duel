#!/usr/bin/env python3
"""VRM（.vrm / .glb）をスマホ向けに軽くする。

    python3 tools/optimize-vrm.py 元.glb www/models/girl.vrm

やること:
  - 絵（テクスチャ）を小さくする（体は 1024、ほかは 512 まで）
  - でこぼこ用の絵（法線マップ）を外す
  - サムネイルを 256 にする
形・骨・表情・揺れものはそのまま。Pillow が必要（pip install pillow）。
"""
import io
import json
import struct
import sys

from PIL import Image

LIMITS = {'Body_00': 1024, 'Face_00': 1024, 'Thumbnail': 256}
DEFAULT_LIMIT = 512


def main(src, dst):
    with open(src, 'rb') as f:
        magic, version, _ = struct.unpack('<4sII', f.read(12))
        assert magic == b'glTF' and version == 2, 'glTF 2.0 のバイナリではありません'
        n, kind = struct.unpack('<I4s', f.read(8))
        assert kind == b'JSON'
        doc = json.loads(f.read(n))
        n, kind = struct.unpack('<I4s', f.read(8))
        assert kind == b'BIN\0'
        blob = f.read(n)

    views = doc['bufferViews']
    chunks = [blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in views]

    # 法線マップを外す（その絵は 4x4 にして場所だけ残す）
    normal_images = set()
    for mat in doc.get('materials', []):
        tex = mat.pop('normalTexture', None)
        if tex is not None:
            normal_images.add(doc['textures'][tex['index']]['source'])

    before = after = 0
    for i, image in enumerate(doc.get('images', [])):
        vi = image['bufferView']
        before += len(chunks[vi])
        im = Image.open(io.BytesIO(chunks[vi]))
        im.load()
        limit = 4 if i in normal_images else LIMITS.get(image.get('name'), DEFAULT_LIMIT)
        k = min(1.0, limit / max(im.size))
        if k < 1:
            im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
        out = io.BytesIO()
        im.save(out, 'PNG', optimize=True)
        chunks[vi] = out.getvalue()
        image['mimeType'] = 'image/png'
        after += len(chunks[vi])

    # バイナリを詰め直す
    packed = bytearray()
    for v, c in zip(views, chunks):
        while len(packed) % 4:
            packed.append(0)
        v['byteOffset'] = len(packed)
        v['byteLength'] = len(c)
        packed += c
    while len(packed) % 4:
        packed.append(0)
    doc['buffers'][0]['byteLength'] = len(packed)

    text = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    text += b' ' * (-len(text) % 4)
    with open(dst, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(text) + 8 + len(packed)))
        f.write(struct.pack('<I4s', len(text), b'JSON'))
        f.write(text)
        f.write(struct.pack('<I4s', len(packed), b'BIN\0'))
        f.write(packed)
    print(f'絵: {before / 1e6:.1f}MB -> {after / 1e6:.1f}MB / ファイル: {(20 + len(text) + 8 + len(packed)) / 1e6:.1f}MB')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
