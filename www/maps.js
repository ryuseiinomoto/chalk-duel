// マップ（対戦ステージ）の定義と、建物の当たり判定・見た目づくり。
// 配置の数字（DEFS）はゲームのルールそのものなので、Unity など別の作りに移すときもこの表をそのまま使える（docs/city-map-design.md に説明あり）。
// 単位はメートル。x は左右（スポーンが並ぶ向き）、z は奥行き、y は高さ。原点はマップの真ん中の地面。
(() => {
'use strict';
const STEP = 0.35;        // これより低い段差は、ぶつからずに上に乗れる
const BODY = 0.5;         // キャラの太さ（半径）。建物にはこの分だけ手前で止まる
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 街マップの建物・障害物。point:true のものは、真ん中をはさんだ反対側（-x, -z）にも同じものを置く（どっちのスポーンも同じ条件にするため）
const CITY_SRC = [
  { kind: 'tower',   x: -9,  z: -10,   w: 8,   d: 7,   h: 12,  point: true },  // ビル（登れない）
  { kind: 'tower',   x: -12, z: 9,     w: 6,   d: 6,   h: 16,  point: true },  // 高いビル（登れない）
  { kind: 'kiosk',   x: 0,   z: 0,     w: 3,   d: 3,   h: 5 },                 // 真ん中の時計台（スポーン同士の視線を切る。大ジャンプで乗れる）
  { kind: 'van',     x: -4,  z: 4.5,   w: 5,   d: 2.2, h: 2.0, point: true },  // 止まってる車（ジャンプで乗れる）
  { kind: 'barrier', x: -19, z: -3,    w: 1,   d: 4,   h: 1.2, point: true },  // スポーン前の低い壁（ジャンプで越えられる）
  { kind: 'vending', x: -1,  z: -15,   w: 3.6, d: 0.9, h: 1.9, point: true },  // 自販機の列（ジャンプで乗れる）
  { kind: 'shop',    x: 16,  z: -17.5, w: 6,   d: 5,   h: 3.2, point: true },  // 低い店（大ジャンプで屋根に乗れる）
];
const cityBoxes = [];
for (const b of CITY_SRC) { cityBoxes.push({ ...b }); if (b.point) cityBoxes.push({ ...b, x: -b.x, z: -b.z, mirrored: true }); }

const DEFS = {
  board: { id: 'board', name: '黒板', circle: 15, edge: 0.6, boxes: [], spawn: 8, ext: 15, titleCam: [18, 8],
    bg: 0x14261d, fog: [0x14261d, 30, 70], hemi: [0xffffff, 0x2a4a3a, 0.75], sun: [0xffffff, 0.7, 8, 20, 6] },
  city: { id: 'city', name: '夜の街', hx: 26, hz: 20, edge: 0.6, boxes: cityBoxes, spawn: 16, ext: 26, titleCam: [17, 24],
    bg: 0x0a0c1e, fog: [0x16142c, 28, 120], hemi: [0xa9b4ff, 0x4a3458, 0.95], sun: [0xffd6ea, 0.5, -10, 20, 8],
    lamps: [[-8, -5], [8, 5], [-22, -16], [22, 16], [-22, 12], [22, -12]] },
};

// ---------- 当たり判定（見た目とは別。数字だけで決まる） ----------
// キャラを戦場の中と建物の外に押し戻す。p は {x,y,z}
function confine(def, p) {
  if (def.circle) { const r = Math.hypot(p.x, p.z), lim = def.circle - def.edge; if (r > lim) { p.x *= lim / r; p.z *= lim / r; } }
  else { p.x = clamp(p.x, -def.hx + def.edge, def.hx - def.edge); p.z = clamp(p.z, -def.hz + def.edge, def.hz - def.edge); }
  for (const b of def.boxes) {
    if (p.y >= b.h - STEP) continue;  // 屋根より上にいる（乗ってる／飛び越えてる）
    const dx = p.x - b.x, dz = p.z - b.z, ex = b.w / 2 + BODY, ez = b.d / 2 + BODY;
    if (Math.abs(dx) < ex && Math.abs(dz) < ez) { if (ex - Math.abs(dx) < ez - Math.abs(dz)) p.x = b.x + (dx < 0 ? -ex : ex); else p.z = b.z + (dz < 0 ? -ez : ez); }
  }
}
// 足もとの高さ（地面は0。建物の屋根に乗ってたらその高さ）
function groundY(def, x, z, y) {
  let g = 0;
  for (const b of def.boxes) if (b.h > g && b.h <= y + STEP && Math.abs(x - b.x) <= b.w / 2 + 0.15 && Math.abs(z - b.z) <= b.d / 2 + 0.15) g = b.h;
  return g;
}
// 弾が壁に当たったか（建物の中、または戦場の外）
function solid(def, x, y, z) {
  if (def.circle) { if (Math.hypot(x, z) > def.circle + 2) return 'out'; }
  else if (Math.abs(x) > def.hx || Math.abs(z) > def.hz) return 'out';
  for (const b of def.boxes) if (y < b.h && Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) return 'wall';
  return null;
}
// 線分 a→b が四角（m だけ広げた）を横切るか。横切るなら入る位置（0〜1）、横切らないなら -1
function segBox(ax, az, bx, bz, b, m) {
  let t0 = 0, t1 = 1;
  for (const [o, d, c, e] of [[ax, bx - ax, b.x, b.w / 2 + m], [az, bz - az, b.z, b.d / 2 + m]]) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(o - c) >= e) return -1; continue; }
    let u0 = (c - e - o) / d, u1 = (c + e - o) / d; if (u0 > u1) { const s = u0; u0 = u1; u1 = s; }
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 >= t1) return -1;
  }
  return t0;
}
// a から b が見えるか（間に建物があったら、いちばん手前の建物を返す。見えるなら null）
function blocker(def, ax, az, bx, bz) {
  let best = null, bt = 2;
  for (const b of def.boxes) { const t = segBox(ax, az, bx, bz, b, 0.45); if (t >= 0 && t < bt) { bt = t; best = b; } }
  return best;
}
// (x,z) から向き (dx,dz)（長さ1）へ一気に移るとき、戦場の端や建物の手前で止まる長さを返す（瞬閃など）。y は足の高さ
function reach(def, x, z, dx, dz, len, y) {
  if (def.circle) { const lim = def.circle - def.edge, b = x * dx + z * dz, c = x * x + z * z - lim * lim; len = Math.min(len, -b + Math.sqrt(Math.max(0, b * b - c))); }
  else {
    const mx = def.hx - def.edge, mz = def.hz - def.edge;
    if (dx > 1e-9) len = Math.min(len, (mx - x) / dx); else if (dx < -1e-9) len = Math.min(len, (-mx - x) / dx);
    if (dz > 1e-9) len = Math.min(len, (mz - z) / dz); else if (dz < -1e-9) len = Math.min(len, (-mz - z) / dz);
  }
  len = Math.max(0, len);
  for (const b of def.boxes) { if (y >= b.h - STEP) continue; const t = segBox(x, z, x + dx * len, z + dz * len, b, BODY); if (t >= 0) len = Math.max(0, t * len - 0.02); }
  return len;
}
// CPU 用：相手との間に建物があるとき、回り込むために向かう方向（長さ1）を返す。見えてるなら null
function steer(def, ax, az, bx, bz) {
  const b = blocker(def, ax, az, bx, bz); if (!b) return null;
  const lim = (v, h) => clamp(v, -h + 1, h - 1), hx = def.hx || def.circle, hz = def.hz || def.circle;
  const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => ({ x: lim(b.x + sx * (b.w / 2 + 1.2), hx), z: lim(b.z + sz * (b.d / 2 + 1.2), hz) }));
  const clear = (px, pz, qx, qz) => segBox(px, pz, qx, qz, b, 0.45) < 0, len = (px, pz, qx, qz) => Math.hypot(qx - px, qz - pz);
  let best = null, bc = 1e9;
  for (const c of cs) {
    if (len(ax, az, c.x, c.z) < 0.6 || !clear(ax, az, c.x, c.z)) continue;
    let rest = clear(c.x, c.z, bx, bz) ? len(c.x, c.z, bx, bz) : 1e9;
    if (rest >= 1e9) for (const c2 of cs) if (c2 !== c && clear(c.x, c.z, c2.x, c2.z) && clear(c2.x, c2.z, bx, bz)) rest = Math.min(rest, len(c.x, c.z, c2.x, c2.z) + len(c2.x, c2.z, bx, bz));
    const cost = len(ax, az, c.x, c.z) + rest; if (cost < bc) { bc = cost; best = c; }
  }
  if (!best) return null;
  const l = len(ax, az, best.x, best.z); return { x: (best.x - ax) / l, z: (best.z - az) / l };
}
// カメラ：注視点 t からカメラ c までの間に壁があったら、どこまで寄せるか（0〜1）を返す
function camFrac(def, tx, ty, tz, cx, cy, cz) {
  const dx = cx - tx, dy = cy - ty, dz = cz - tz; let f = 1;
  const slab = (o, d, lo, hi, r) => { if (Math.abs(d) < 1e-9) return o > lo && o < hi; let u0 = (lo - o) / d, u1 = (hi - o) / d; if (u0 > u1) { const s = u0; u0 = u1; u1 = s; } r[0] = Math.max(r[0], u0); r[1] = Math.min(r[1], u1); return r[0] < r[1]; };
  for (const b of def.boxes) {
    const r = [0, 1], m = 0.3;
    if (slab(tx, dx, b.x - b.w / 2 - m, b.x + b.w / 2 + m, r) && slab(tz, dz, b.z - b.d / 2 - m, b.z + b.d / 2 + m, r) && slab(ty, dy, -1, b.h + m, r) && r[0] < f) f = r[0];
  }
  if (!def.circle) {  // まわりのビルの壁
    const mx = def.hx - 0.4, mz = def.hz - 0.4;
    if (cx > mx && dx > 0) f = Math.min(f, (mx - tx) / dx); if (cx < -mx && dx < 0) f = Math.min(f, (-mx - tx) / dx);
    if (cz > mz && dz > 0) f = Math.min(f, (mz - tz) / dz); if (cz < -mz && dz < 0) f = Math.min(f, (-mz - tz) / dz);
  }
  return clamp(f, 0.08, 1);
}

// ---------- 見た目：夜の街（描く回数は全部で7回。動くものは無いので毎フレームの計算もゼロ） ----------
function buildCity(THREE, def) {
  const G = new THREE.Group(), HX = def.hx, HZ = def.hz;
  let seed = 20261202; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, rr = (a, b) => a + rnd() * (b - a);  // いつも同じ街になるように、決まった乱数を使う
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  // いくつもの形を1つにまとめる（まとめると1回で描ける）
  function merge(list) {
    const pos = [], nor = [], uv = [], col = [];
    for (const { g, color } of list) {
      const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color === undefined ? 0xffffff : color), cnt = n.attributes.position.count;
      pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); uv.push(...n.attributes.uv.array);
      for (let i = 0; i < cnt; i++) col.push(c.r, c.g, c.b);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return out;
  }
  const box = (x, y, z, w, h, d) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };

  // --- 地面：ぬれたアスファルト（ネオンの映り込みは絵で描いておく） ---
  const GS = 64, GP = 2048, k = GP / GS, gc = canvas(GP, GP), g2 = gc.getContext('2d');
  const X = x => (x + GS / 2) * k, Z = z => (z + GS / 2) * k;
  g2.fillStyle = '#23252e'; g2.fillRect(0, 0, GP, GP);
  // 歩道のタイル
  g2.strokeStyle = 'rgba(0,0,0,0.28)'; g2.lineWidth = 2;
  for (let i = 0; i <= GS; i += 1.5) { g2.beginPath(); g2.moveTo(X(i - GS / 2), 0); g2.lineTo(X(i - GS / 2), GP); g2.moveTo(0, Z(i - GS / 2)); g2.lineTo(GP, Z(i - GS / 2)); g2.stroke(); }
  // 車道（左右に走る大通り）
  g2.fillStyle = '#15161c'; g2.fillRect(0, Z(-5), GP, 10 * k);
  g2.fillStyle = 'rgba(210,214,225,0.75)'; g2.fillRect(0, Z(-5) - 3, GP, 6); g2.fillRect(0, Z(5) - 3, GP, 6);
  g2.fillStyle = 'rgba(255,214,120,0.8)'; for (let x = -31; x < 32; x += 4) g2.fillRect(X(x), Z(0) - 4, 2 * k, 8);
  for (const cx of [-11, 11]) { g2.fillStyle = 'rgba(225,228,236,0.82)'; for (let z = -4.4; z < 4.4; z += 1.1) g2.fillRect(X(cx - 1.5), Z(z), 3 * k, 0.6 * k); }  // 横断歩道
  // 真ん中の広場
  g2.fillStyle = '#2b2d38'; g2.beginPath(); g2.arc(X(0), Z(0), 5.2 * k, 0, 7); g2.fill();
  g2.strokeStyle = 'rgba(255,214,120,0.55)'; g2.lineWidth = 5; g2.beginPath(); g2.arc(X(0), Z(0), 5.2 * k, 0, 7); g2.stroke();
  g2.strokeStyle = 'rgba(0,0,0,0.3)'; g2.lineWidth = 2; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; g2.beginPath(); g2.moveTo(X(Math.cos(a) * 2.2), Z(Math.sin(a) * 2.2)); g2.lineTo(X(Math.cos(a) * 5.2), Z(Math.sin(a) * 5.2)); g2.stroke(); }
  // ざらつきと水たまり
  for (let i = 0; i < 9000; i++) { g2.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${rr(0.02, 0.07)})`; g2.fillRect(rnd() * GP, rnd() * GP, rr(2, 7), rr(2, 7)); }
  for (let i = 0; i < 26; i++) { const x = rnd() * GP, y = rnd() * GP, r = rr(40, 150), gr = g2.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(0,0,8,0.4)'); gr.addColorStop(1, 'rgba(0,0,8,0)'); g2.fillStyle = gr; g2.fillRect(x - r, y - r, r * 2, r * 2); }
  // 建物の足もとの影
  for (const b of def.boxes) { g2.fillStyle = 'rgba(0,0,0,0.35)'; g2.fillRect(X(b.x - b.w / 2 - 0.5), Z(b.z - b.d / 2 - 0.5), (b.w + 1) * k, (b.d + 1) * k); }
  // 光の映り込み（ネオンと街灯）
  const glow = (x, z, r, c) => { const gr = g2.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), r * k); gr.addColorStop(0, c); gr.addColorStop(1, 'rgba(0,0,0,0)'); g2.fillStyle = gr; g2.fillRect(X(x - r), Z(z - r), r * 2 * k, r * 2 * k); };
  g2.globalCompositeOperation = 'lighter';
  for (const [x, z] of def.lamps) glow(x, z, 6.5, 'rgba(255,196,120,0.34)');
  const NEON = ['255,61,154', '61,240,255', '255,150,60', '150,110,255', '120,255,160'];
  const pools = [[-4.5, -10, 0], [4.5, 10, 1], [-8.5, 9, 3], [8.5, -9, 2], [-1, -13.6, 1], [1, 13.6, 0], [16, -14, 4], [-16, 14, 2], [0, 0, 1], [-14, -18, 0], [14, 18, 3], [-24, 3, 1], [24, -3, 0], [3, -18, 2], [-3, 18, 4]];
  for (const [x, z, c] of pools) glow(x, z, 5, `rgba(${NEON[c]},0.3)`);
  g2.globalCompositeOperation = 'source-over';
  const gTex = new THREE.CanvasTexture(gc); gTex.anisotropy = 4;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GS, GS), new THREE.MeshLambertMaterial({ map: gTex, emissive: 0xffffff, emissiveMap: gTex, emissiveIntensity: 0.55 }));
  ground.rotation.x = -Math.PI / 2; G.add(ground);

  // --- ビルの壁（窓あかりは光って見える） ---
  const FC = 512, CELL = 64, wc = canvas(FC, FC), w2 = wc.getContext('2d'), ec = canvas(FC, FC), e2 = ec.getContext('2d');
  w2.fillStyle = '#3a3d4c'; w2.fillRect(0, 0, FC, FC); e2.fillStyle = '#000'; e2.fillRect(0, 0, FC, FC);
  for (let i = 0; i < 1500; i++) { w2.fillStyle = `rgba(0,0,0,${rr(0.03, 0.12)})`; w2.fillRect(rnd() * FC, rnd() * FC, rr(3, 30), rr(2, 6)); }
  for (let cy = 0; cy < 8; cy++) for (let cx = 0; cx < 8; cx++) {
    const x = cx * CELL + 12, y = cy * CELL + 12, lit = rnd() < 0.3;
    w2.fillStyle = '#12141c'; w2.fillRect(x - 3, y - 3, 46, 44); w2.fillStyle = '#1b2233'; w2.fillRect(x, y, 40, 38);
    w2.fillStyle = 'rgba(0,0,0,0.3)'; w2.fillRect(cx * CELL, cy * CELL + 58, CELL, 6);
    if (lit) { const c = ['#ffd58a', '#ffe9b8', '#ffc56e', '#a8d4ff', '#ffe9b8', '#ff9ec8'][Math.floor(rnd() * 6)];
      for (const q of [w2, e2]) { q.fillStyle = c; q.fillRect(x, y, 40, 38); q.fillStyle = 'rgba(0,0,0,0.35)'; q.fillRect(x + 19, y, 2, 38); if (rnd() < 0.5) q.fillRect(x, y + rr(8, 24), 40, rr(6, 14)); } }
  }
  const wTex = new THREE.CanvasTexture(wc), eTex = new THREE.CanvasTexture(ec);
  for (const t of [wTex, eTex]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  function facade(b) {  // 窓の並びが切れないように、壁ごとに窓の数を整数にする
    const g = new THREE.BoxGeometry(b.w, b.h, b.d).toNonIndexed(), uv = g.attributes.uv, ox = Math.floor(rnd() * 8) / 8, oy = Math.floor(rnd() * 8) / 8;
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 6);  // 0,1: ±x の面　2,3: 屋根と底　4,5: ±z の面
      if (face === 2 || face === 3) { uv.setXY(i, 0.012, 0.99); continue; }
      const len = face < 2 ? b.d : b.w;
      uv.setXY(i, ox + uv.getX(i) * Math.max(1, Math.round(len / 2)) / 8, oy + uv.getY(i) * Math.max(1, Math.round(b.h / 3)) / 8);
    }
    g.translate(b.x, b.h / 2, b.z); return g;
  }
  const TINT = [0xffffff, 0xd8dcff, 0xffe2d0, 0xcfe6e0, 0xe6d6ff, 0xbfc4d6];
  const bl = [];
  for (const b of def.boxes) if (b.kind === 'tower') bl.push({ g: facade(b), color: TINT[bl.length % TINT.length] });
  // まわりを囲むビル（ここが戦場の端。中には入られへん）
  const north = [[-30, 16, 18], [-16, 12, 27], [-3, 14, 14], [10, 12, 31], [27, 22, 20]], west = [[-11, 18, 23], [8, 20, 15]], border = [];
  for (const [x, w, h] of north) { border.push({ x, z: -HZ - 6, w, d: 12, h }); border.push({ x: -x, z: HZ + 6, w, d: 12, h }); }
  for (const [z, d, h] of west) { border.push({ x: -HX - 6, z, w: 12, d, h }); border.push({ x: HX + 6, z: -z, w: 12, d, h }); }
  for (const b of border) bl.push({ g: facade(b), color: TINT[bl.length % TINT.length] });
  G.add(new THREE.Mesh(merge(bl), new THREE.MeshLambertMaterial({ map: wTex, vertexColors: true, emissive: 0xffffff, emissiveMap: eTex })));

  // --- 小物（車・壁・自販機・店・時計台・街灯の柱）。色だけで塗る ---
  const pr = [], add = (g, color) => pr.push({ g, color });
  for (const b of def.boxes) {
    const s = b.mirrored ? -1 : 1;
    if (b.kind === 'van') {
      add(box(b.x, 1.15, b.z, b.w, 1.7, b.d), b.mirrored ? 0x2f5a96 : 0xa9aeb8); add(box(b.x - s * 1.7, 1.45, b.z, 1.3, 0.75, b.d + 0.04), 0x10131c);  // 車体と窓
      for (const wx of [-1.6, 1.6]) add(box(b.x + wx, 0.35, b.z, 0.8, 0.7, b.d + 0.06), 0x0c0d12);
      add(box(b.x - s * 2.5, 0.75, b.z, 0.06, 0.22, 1.7), 0xfff2c0);
    } else if (b.kind === 'barrier') { add(box(b.x, b.h / 2, b.z, b.w, b.h, b.d), 0x5d6170); add(box(b.x, b.h - 0.12, b.z, b.w + 0.04, 0.16, b.d + 0.04), 0xffb020); }
    else if (b.kind === 'vending') { for (let i = 0; i < 3; i++) add(box(b.x + (i - 1) * 1.2, b.h / 2, b.z, 1.14, b.h, b.d), [0xc8323c, 0xe8ecf2, 0x2f66c8][i]); }
    else if (b.kind === 'shop') { add(box(b.x, b.h / 2, b.z, b.w, b.h, b.d), 0x2c5f66); add(box(b.x, b.h + 0.1, b.z, b.w + 0.5, 0.2, b.d + 0.5), 0x1c2430); }
    else if (b.kind === 'kiosk') { add(box(b.x, 0.3, b.z, b.w + 0.8, 0.6, b.d + 0.8), 0x565a6a); add(box(b.x, b.h / 2, b.z, b.w, b.h, b.d), 0x2a2e3e); add(box(b.x, b.h + 0.1, b.z, b.w + 0.4, 0.2, b.d + 0.4), 0x8c7440); }
  }
  for (const [x, z] of def.lamps) { const dir = x < 0 ? 1 : -1; add(box(x, 2.6, z, 0.16, 5.2, 0.16), 0x2a2d38); add(box(x + dir * 0.6, 5.2, z, 1.3, 0.12, 0.12), 0x2a2d38); add(box(x + dir * 1.15, 5.08, z, 0.5, 0.12, 0.28), 0xfff0c8); }
  const propMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x1a1a24 });
  G.add(new THREE.Mesh(merge(pr), propMat));

  // --- ネオン看板（1枚の絵にまとめて、板に切り貼りする） ---
  const AT = 1024, ac = canvas(AT, AT), a2 = ac.getContext('2d'); a2.fillStyle = '#000'; a2.fillRect(0, 0, AT, AT);
  const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Noto Sans JP",sans-serif';
  function panel(x, y, w, h, text, rgb, vertical) {
    a2.fillStyle = '#0b0c14'; a2.fillRect(x, y, w, h);
    a2.fillStyle = `rgba(${rgb},0.16)`; a2.fillRect(x, y, w, h);
    a2.strokeStyle = `rgb(${rgb})`; a2.lineWidth = 8; a2.shadowColor = `rgb(${rgb})`; a2.shadowBlur = 18; a2.strokeRect(x + 12, y + 12, w - 24, h - 24);
    a2.fillStyle = '#fff'; a2.textAlign = 'center'; a2.textBaseline = 'middle';
    const ch = [...text];
    if (vertical) { const s = Math.min(w * 0.62, (h - 50) / ch.length * 0.86); a2.font = `900 ${s}px ${FONT}`; ch.forEach((c, i) => a2.fillText(c, x + w / 2, y + 25 + (h - 50) * (i + 0.5) / ch.length)); }
    else { let s = h * 0.56; a2.font = `900 ${s}px ${FONT}`; const tw = a2.measureText(text).width; if (tw > w - 56) { s *= (w - 56) / tw; a2.font = `900 ${s}px ${FONT}`; } a2.fillText(text, x + w / 2, y + h / 2 + 2); }
    a2.shadowBlur = 0; return [x, y, w, h];
  }
  const V = [['ラーメン', 0], ['カラオケ', 1], ['居酒屋', 2], ['ゲーム', 3], ['ホテル', 4], ['喫茶', 0], ['薬', 4], ['寿司', 2]].map(([t, c], i) => panel(i * 128, 0, 128, 384, t, NEON[c], true));
  const H = [['BAR', 1], ['24H', 4], ['CAFE', 2], ['LIVE', 0], ['焼肉', 2], ['SHOP', 3]].map(([t, c], i) => panel((i % 2) * 384, 384 + Math.floor(i / 2) * 128, 384, 128, t, NEON[c], false));
  // 自販機の前面
  const vend = [0, 1].map(n => { const x = 768, y = 384 + n * 192, w = 256, h = 192; a2.fillStyle = '#e8f4ff'; a2.fillRect(x, y, w, h);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) { a2.fillStyle = ['#e33', '#2a6', '#fb0', '#36c', '#f70', '#a3c'][Math.floor(rnd() * 6)]; a2.fillRect(x + 14 + c * 29, y + 14 + r * 56, 20, 40); }
    return [x, y, w, h]; });
  // 時計台の文字盤
  const clock = (() => { const x = 0, y = 768, s = 256; a2.fillStyle = '#fff4d0'; a2.fillRect(x, y, s, s); a2.strokeStyle = '#2a2418'; a2.lineWidth = 10; a2.beginPath(); a2.arc(x + s / 2, y + s / 2, 104, 0, 7); a2.stroke();
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; a2.beginPath(); a2.moveTo(x + s / 2 + Math.cos(a) * 84, y + s / 2 + Math.sin(a) * 84); a2.lineTo(x + s / 2 + Math.cos(a) * 98, y + s / 2 + Math.sin(a) * 98); a2.stroke(); }
    a2.lineWidth = 12; a2.beginPath(); a2.moveTo(x + s / 2, y + s / 2); a2.lineTo(x + s / 2 + 50, y + s / 2 - 28); a2.moveTo(x + s / 2, y + s / 2); a2.lineTo(x + s / 2 - 8, y + s / 2 - 82); a2.stroke(); return [x, y, s, s]; })();
  // 大きな広告
  const bill = (() => { const x = 256, y = 768, w = 512, h = 256, gr = a2.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, '#ff3d9a'); gr.addColorStop(0.5, '#7a4dff'); gr.addColorStop(1, '#3df0ff'); a2.fillStyle = gr; a2.fillRect(x, y, w, h);
    a2.fillStyle = '#fff'; a2.textAlign = 'center'; a2.textBaseline = 'middle'; a2.font = `900 120px ${FONT}`; a2.fillText('DUEL', x + w / 2, y + h / 2 - 20); a2.font = `900 44px ${FONT}`; a2.fillText('今夜、決着。', x + w / 2, y + h - 48); return [x, y, w, h]; })();
  const sg = [], halo = [];
  // 板を置く。ry は板の向き（0 で +z を向く）
  function sign(rect, x, y, z, w, h, ry, glowC) {
    const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv, [rx, ryy, rw, rh] = rect;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (rx + 4 + uv.getX(i) * (rw - 8)) / AT, 1 - (ryy + 4 + (1 - uv.getY(i)) * (rh - 8)) / AT);
    g.rotateY(ry); g.translate(x, y, z); sg.push({ g });
    if (glowC !== undefined) halo.push([x, y, z, glowC, Math.max(w, h) * 2.4]);
  }
  const hexOf = i => [0xff3d9a, 0x3df0ff, 0xff963c, 0x966eff, 0x78ffa0][i];
  // ビルから突き出たたて看板（道から両面が見える）
  const vs = [[-4.4, 6.5, -8, 0, 0], [4.4, 6.5, 8, 1, 1], [-8.4, 8, 7, 3, 3], [8.4, 8, -7, 2, 2], [-13.6, 6, -8.5, 4, 4], [13.6, 6, 8.5, 5, 0], [-15.6, 9, 10, 6, 4], [15.6, 9, -10, 7, 2]];
  for (const [x, y, z, i, c] of vs) sign(V[i], x, y, z, 1.5, 4.5, 0, hexOf(c));
  // 壁に貼った横長の看板
  sign(H[0], -9, 3.4, -6.42, 5, 1.6, 0, 0x3df0ff); sign(H[1], 9, 3.4, 6.42, 5, 1.6, Math.PI, 0x78ffa0);
  sign(H[2], -12, 3.6, 5.92, 4.4, 1.5, Math.PI, 0xff963c); sign(H[3], 12, 3.6, -5.92, 4.4, 1.5, 0, 0xff3d9a);
  sign(H[4], 16, 2.3, -14.92, 4.6, 1.3, 0, 0xff963c); sign(H[5], -16, 2.3, 14.92, 4.6, 1.3, Math.PI, 0x966eff);
  // まわりのビルの看板と広告
  sign(bill, -3, 9, -HZ + 0.1, 11, 5.5, 0, 0xc060ff); sign(bill, 3, 9, HZ - 0.1, 11, 5.5, Math.PI, 0xc060ff);
  sign(H[3], -18, 5, -HZ + 0.1, 7, 2.2, 0, 0xff3d9a); sign(H[0], 18, 5, HZ - 0.1, 7, 2.2, Math.PI, 0x3df0ff);
  sign(H[2], 20, 8, -HZ + 0.1, 7, 2.2, 0); sign(H[4], -20, 8, HZ - 0.1, 7, 2.2, Math.PI);
  sign(H[1], -HX + 0.1, 6, -8, 7, 2.2, Math.PI / 2, 0x78ffa0); sign(H[5], HX - 0.1, 6, 8, 7, 2.2, -Math.PI / 2, 0x966eff);
  sign(V[2], -HX + 0.1, 8, 9, 2, 6, Math.PI / 2, 0xff963c); sign(V[0], HX - 0.1, 8, -9, 2, 6, -Math.PI / 2, 0xff3d9a);
  // 自販機の前面と時計台の文字盤
  for (const b of def.boxes) {
    if (b.kind === 'vending') { const s = b.mirrored ? -1 : 1; for (let i = 0; i < 3; i++) sign(vend[i % 2], b.x + (i - 1) * 1.2, 1.25, b.z + s * (b.d / 2 + 0.02), 0.95, 1.05, s > 0 ? 0 : Math.PI, i === 1 ? 0xbfe4ff : undefined); }
    if (b.kind === 'kiosk') for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; sign(clock, b.x + Math.sin(a) * (b.w / 2 + 0.02), b.h - 1.3, b.z + Math.cos(a) * (b.d / 2 + 0.02), 2, 2, a, i % 2 ? undefined : 0xfff0c0); }
  }
  const aTex = new THREE.CanvasTexture(ac); aTex.anisotropy = 4;
  G.add(new THREE.Mesh(merge(sg), new THREE.MeshBasicMaterial({ map: aTex, side: THREE.DoubleSide })));

  // --- 光のにじみ（街灯とネオン）。点をまとめて1回で描く ---
  const dc = canvas(64, 64), d2 = dc.getContext('2d'), dg = d2.createRadialGradient(32, 32, 0, 32, 32, 32);
  dg.addColorStop(0, 'rgba(255,255,255,1)'); dg.addColorStop(0.25, 'rgba(255,255,255,0.35)'); dg.addColorStop(1, 'rgba(255,255,255,0)'); d2.fillStyle = dg; d2.fillRect(0, 0, 64, 64);
  for (const [x, z] of def.lamps) halo.push([x + (x < 0 ? 1.15 : -1.15), 4.95, z, 0xffd9a0, 9]);
  const hp = [], hc = [], tc = new THREE.Color();
  for (const [x, y, z, c] of halo) { hp.push(x, y, z); tc.set(c); hc.push(tc.r, tc.g, tc.b); }
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3));
  const haloPts = new THREE.Points(hg, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dc), size: 7, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  haloPts.frustumCulled = false; G.add(haloPts);

  // --- 遠くの街なみと夜空 ---
  const sc = canvas(2048, 512), s2 = sc.getContext('2d'), sgr = s2.createLinearGradient(0, 0, 0, 512);
  sgr.addColorStop(0, '#0a0c1e'); sgr.addColorStop(0.45, '#161436'); sgr.addColorStop(0.8, '#3a2452'); sgr.addColorStop(0.93, '#6a3550'); sgr.addColorStop(1, '#16142c');
  s2.fillStyle = sgr; s2.fillRect(0, 0, 2048, 512);
  for (let i = 0; i < 260; i++) { s2.fillStyle = `rgba(255,255,255,${rr(0.2, 0.8)})`; const r = rr(0.6, 1.6); s2.fillRect(rnd() * 2048, rnd() * 300, r, r); }
  for (const [col, lo, hi, n] of [['#231a3c', 90, 240, 46], ['#120f24', 50, 170, 60]]) {
    for (let i = 0; i < n; i++) { const w = rr(26, 70), h = rr(lo, hi), x = i / n * 2048 + rr(-10, 10), y = 512 - h; s2.fillStyle = col; s2.fillRect(x, y, w, h);
      for (let j = 0; j < h * w / 420; j++) { s2.fillStyle = `rgba(${['255,214,140', '168,212,255', '255,150,200'][Math.floor(rnd() * 3)]},${rr(0.35, 0.9)})`; s2.fillRect(x + 3 + Math.floor(rnd() * ((w - 8) / 5)) * 5, y + 4 + Math.floor(rnd() * ((h - 8) / 7)) * 7, 2.4, 3); }
      if (rnd() < 0.25) { s2.fillStyle = '#ff4060'; s2.fillRect(x + w / 2, y - 5, 2.5, 2.5); } }
  }
  const sTex = new THREE.CanvasTexture(sc); sTex.wrapS = THREE.RepeatWrapping;
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(105, 105, 80, 40, 1, true), new THREE.MeshBasicMaterial({ map: sTex, side: THREE.BackSide, fog: false }));
  sky.position.y = 38; G.add(sky);
  return G;
}

window.ChalkMaps = { DEFS, STEP, confine, groundY, solid, blocker, steer, reach, camFrac, buildCity };
})();
