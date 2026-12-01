// チョーク決闘のキャラクター（VRM）。
// vrm-stage（https://github.com/ryuseiinomoto/vrm-stage）の「廃墟の街」の見た目を、対戦ゲーム用に組み直したもの。
// モデル: VRM1_Constraint_Twist_Sample (c) 2022 pixiv Inc.、VRM Public License 1.0
//
// ゲーム側（www/index.html）からは window.ChalkAvatar だけを使う:
//   ChalkAvatar.init({scene, renderer, camera})  ページを開いたときに1回
//   ChalkAvatar.load(id)                         先に読み込んでおく（スキンを選んだとき）
//   ChalkAvatar.setSkin(id, m, on)               makeFighterMesh() の戻り値 m を3Dキャラにする／チョーク人形に戻す
//   m.avatar.sync(f, now)                        毎フレーム。f はゲームのキャラの状態
// 読み込みに失敗したら何もしない（元のチョーク人形のまま遊べる）。
import {VRMLoaderPlugin, VRMUtils} from '@pixiv/three-vrm';
import * as THREE from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {mergeBufferGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {createOutfit} from './outfit.js';

const MODEL_URL = 'models/girl.vrm';
const WORLD_HEIGHT = 2.45; // ゲームの中での身長（元のチョーク人形とほぼ同じ）
const MOVE = 7.5; // ゲームの走る速さ（index.html の MOVE と同じ）

// 見た目。0 = 自分（vrm-stage の「廃墟の街」そのまま）、1 = 相手（同じキャラの色ちがい）
const LOOKS = [
  {hair: '#c9693a', eye: '#74b8ff', hoodieCol: '#15161b', emblemCol: '#ff8a1f', kickCol: '#15161b', led: '#35e0ff'},
  {hair: '#b79af5', eye: '#ff6fa5', hoodieCol: '#e9e6f2', emblemCol: '#ff5c9c', kickCol: '#e9e6f2', led: '#ff8fb8'},
];
// 顔つき「強気」。モデルが持っている顔の形をまぜる
const FACE = {BRW_Angry: 0.52, EYE_Angry: 0.45, MTH_Up: 0.32};

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const PART_RE = {hair: /hair/i, eye: /eyeiris|iris/i, top: /tops|onepiece|onep/i, shoes: /shoes/i};

// 絵を別の色に塗りかえる。元の明るい・暗いはそのまま、新しい色の濃淡にする
function recolor(tex, hex, dark) {
  const img = tex && tex.image;
  if (!img || !img.width) return null;
  const k = Math.min(1, 512 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k));
  const h = Math.max(1, Math.round(img.height * k));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d', {willReadFrequently: true});
  g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h);
  const p = d.data;
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] < 8) continue;
    const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    if (l < lo) lo = l;
    if (l > hi) hi = l;
  }
  const span = Math.max(110, hi - lo);
  const c = new THREE.Color(hex);
  const A = [c.r * 255, c.g * 255, c.b * 255];
  for (let i = 0; i < p.length; i += 4) {
    const l = clamp(1 - (hi - (0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2])) / span, 0, 1);
    for (let j = 0; j < 3; j++) {
      const light = A[j] + (255 - A[j]) * 0.16;
      p[i + j] = A[j] * dark + (light - A[j] * dark) * l;
    }
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.encoding = tex.encoding;
  t.flipY = tex.flipY;
  t.wrapS = tex.wrapS;
  t.wrapT = tex.wrapT;
  return t;
}

// ------------------------------------------------------------ 読み込み
let bufferPromise = null;
// Artifact 版はモデルのファイルを置けないので、文字にしたもの（window.CHALK_MODEL_B64）を先に読み込んでおく
const fromB64 = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
};
const fetchModel = () => (bufferPromise ||= window.CHALK_MODEL_B64 ? Promise.resolve(fromB64(window.CHALK_MODEL_B64)) : fetch(MODEL_URL).then((r) => {
  if (!r.ok) throw new Error('model ' + r.status);
  return r.arrayBuffer();
}));
const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));
const parse = (buffer) => new Promise((res, rej) => loader.parse(buffer, '', res, rej));

// 動かす骨。指は最初に1回だけ形を決める
const BONES = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftShoulder', 'rightShoulder', 'leftUpperArm', 'rightUpperArm',
  'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot'];
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'];

function build(gltf, id) {
  const vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('not a VRM file');
  const S = LOOKS[id] || LOOKS[0];
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  const H = vrm.humanoid;
  const root = vrm.scene;

  // ---- 色 ----
  const mats = new Set();
  const faceMeshes = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    if (o.morphTargetDictionary) {
      const idx = {};
      for (const [name, i] of Object.entries(o.morphTargetDictionary)) {
        const m = name.match(/Fcl_([A-Za-z0-9_]+)$/);
        if (m) idx[m[1]] = i;
      }
      faceMeshes.push({mesh: o, idx});
    }
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) mats.add(m);
  });
  const hide = [];
  for (const m of mats) {
    // 輪郭線は描かない（描く量がほぼ半分になる。ゲームの距離ではほとんど見えない）
    if (m.isOutline) {
      m.visible = false;
      continue;
    }
    if (PART_RE.top.test(m.name) || PART_RE.shoes.test(m.name)) hide.push(m);
    if (/outline/i.test(m.name) || !m.map) continue;
    const part = /brow/i.test(m.name) ? 'brow' : PART_RE.hair.test(m.name) ? 'hair' : PART_RE.eye.test(m.name) ? 'eye' : null;
    if (!part) continue;
    const hex = part === 'brow' ? '#' + new THREE.Color(S.hair).multiplyScalar(0.62).getHexString() : S[part];
    const made = recolor(m.map, hex, part === 'eye' ? 0.22 : part === 'hair' ? 0.56 : 0.7);
    if (!made) continue;
    m.map.dispose();
    m.map = made;
    if ('shadeMultiplyTexture' in m) m.shadeMultiplyTexture = made;
    m.color && m.color.set('#ffffff');
    if (part !== 'brow' && m.shadeColorFactor) m.shadeColorFactor.set('#b4b9d2');
    m.needsUpdate = true;
  }
  for (const {mesh, idx} of faceMeshes) for (const k in FACE) if (k in idx) mesh.morphTargetInfluences[idx[k]] = FACE[k];

  root.updateMatrixWorld(true);
  const headBone = H.getNormalizedBoneNode('head');
  const height = headBone ? headBone.getWorldPosition(new THREE.Vector3()).y + 0.16 : 1.5;
  const u = height / 1.55;

  // ---- 眼帯とねこ耳（vrm-stage の小物） ----
  const toon = (c) => new THREE.MeshToonMaterial({color: c});
  const extraMats = [];
  if (headBone) {
    const patchMat = toon('#15161b');
    const ledMat = new THREE.MeshBasicMaterial({color: S.led});
    const furMat = toon(S.hair);
    const innerMat = toon('#ffc2d6');
    extraMats.push(patchMat, furMat, innerMat);
    const mesh = (geo, mat, f) => {
      const m = new THREE.Mesh(geo, mat);
      f && f(m);
      return m;
    };
    // 左目のひとみの位置（頭の骨から見た場所）
    const headAt = root.worldToLocal(headBone.getWorldPosition(new THREE.Vector3()));
    const sum = new THREE.Vector3();
    const v = new THREE.Vector3();
    let n = 0;
    let front = -Infinity;
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry.index) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      const pos = o.geometry.attributes.position;
      const idx = o.geometry.index;
      const groups = o.geometry.groups.length ? o.geometry.groups : [{start: 0, count: idx.count, materialIndex: 0}];
      for (const g of groups) {
        if (!PART_RE.eye.test((ms[g.materialIndex] && ms[g.materialIndex].name) || '')) continue;
        for (let i = g.start; i < g.start + g.count; i++) {
          root.worldToLocal(v.fromBufferAttribute(pos, idx.getX(i)).applyMatrix4(o.matrixWorld));
          if (v.x <= headAt.x) continue;
          sum.add(v);
          n++;
          if (v.z > front) front = v.z;
        }
      }
    });
    const e = n ? sum.divideScalar(n).setZ(front).sub(headAt).divideScalar(u) : new THREE.Vector3(0.032, 0.066, 0.078);

    const head = new THREE.Group();
    const pad = new THREE.Group();
    pad.add(mesh(new THREE.CylinderGeometry(1, 1, 1, 24), patchMat, (m) => {
      m.scale.set(0.029, 0.005, 0.023);
      m.rotation.x = Math.PI / 2;
    }));
    pad.add(mesh(new THREE.BoxGeometry(0.026, 0.0022, 0.002), ledMat, (m) => m.position.set(0, -0.0135, 0.003)));
    pad.rotation.y = 0.3;
    pad.position.set(e.x + 0.002, e.y, e.z + 0.011);
    const strap = mesh(new THREE.TorusGeometry(0.1, 0.0026, 5, 40), patchMat);
    const r = Math.hypot(e.x, e.z + 0.011) + 0.001;
    const holder = new THREE.Group();
    strap.rotation.x = Math.PI / 2;
    holder.add(strap);
    holder.rotation.z = -0.6;
    holder.scale.setScalar(r / 0.1);
    holder.position.set(0, e.y + Math.tan(0.6) * (e.x + 0.002), 0);
    head.add(pad, holder);
    for (const sgn of [-1, 1]) {
      const ear = new THREE.Group();
      ear.add(mesh(new THREE.ConeGeometry(0.04, 0.085, 4), furMat, (m) => m.scale.set(1, 1, 0.55)));
      ear.add(mesh(new THREE.ConeGeometry(0.024, 0.055, 4), innerMat, (m) => {
        m.scale.set(1, 1, 0.5);
        m.position.set(0, -0.008, 0.014);
      }));
      ear.position.set(sgn * 0.066, 0.2, 0);
      ear.rotation.z = -sgn * 0.38;
      ear.rotation.y = Math.PI / 4;
      head.add(ear);
    }
    head.scale.setScalar(u);
    headBone.add(head);
  }

  // ---- パーカーと厚底ぐつ（vrm-stage の outfit.js） ----
  const outfit = createOutfit();
  outfit.build(vrm, height);
  outfit.apply({hoodie: true, kicks: true, hoodieCol: S.hoodieCol, emblemCol: S.emblemCol, kickCol: S.kickCol});
  if (outfit.parts.hoodie.length) for (const m of hide) if (PART_RE.top.test(m.name)) m.visible = false;
  if (outfit.parts.kicks.length) for (const m of hide) if (PART_RE.shoes.test(m.name)) m.visible = false;
  // 同じ骨・同じ色の部品を1つにまとめて、描く回数を減らす
  const groups = new Map();
  for (const m of [...outfit.parts.hoodie, ...outfit.parts.kicks]) {
    const key = m.parent.uuid + '|' + m.material.uuid;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
    extraMats.includes(m.material) || extraMats.push(m.material);
  }
  for (const list of groups.values()) {
    const parent = list[0].parent;
    const geos = list.map((m) => {
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrix);
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
      m.removeFromParent();
      m.geometry.dispose();
      return g;
    });
    const merged = new THREE.Mesh(geos.length > 1 ? mergeBufferGeometries(geos) : geos[0], list[0].material);
    merged.frustumCulled = false;
    parent.add(merged);
  }
  // ふともも少し太め（vrm-stage と同じ）
  for (const side of ['left', 'right']) {
    const a = H.getRawBoneNode(side + 'UpperLeg');
    const b = H.getRawBoneNode(side + 'LowerLeg');
    a && a.scale.set(1.12, 1, 1.12);
    b && b.scale.set(1 / 1.12, 1, 1 / 1.12);
  }

  // ---- 骨 ----
  const bones = {};
  for (const k of BONES) bones[k] = H.getNormalizedBoneNode(k);
  const curl = (side, amt) => {
    const sgn = side === 'left' ? -1 : 1;
    FINGERS.forEach((f, i) => {
      const c = amt * (0.75 + 0.13 * i);
      const set = (part, k) => {
        const b = H.getNormalizedBoneNode(side + f + part);
        if (b) b.rotation.z = sgn * c * k;
      };
      set('Proximal', 1);
      set('Intermediate', 1.1);
      set('Distal', 0.7);
    });
    const t = H.getNormalizedBoneNode(side + 'ThumbProximal');
    if (t) t.rotation.y = sgn * 0.22 * amt;
  };
  curl('left', 0.45);
  curl('right', 1.25); // チョークをにぎる
  const at = (n) => {
    const b = bones[n];
    return b ? b.getWorldPosition(new THREE.Vector3()) : null;
  };
  const hipsRest = bones.hips ? bones.hips.position.clone() : new THREE.Vector3();
  const pUL = at('leftUpperLeg');
  const pLL = at('leftLowerLeg');
  const pF = at('leftFoot');
  const L1 = pUL && pLL ? pUL.distanceTo(pLL) : 0.4;
  const L2 = pLL && pF ? pLL.distanceTo(pF) : 0.4;

  const scale = WORLD_HEIGHT / height;
  const group = new THREE.Group();
  group.scale.setScalar(scale);
  group.add(root);

  // チョーク（武器）をにぎる場所
  const grip = new THREE.Group();
  if (bones.rightHand) {
    grip.position.set(-0.075 * u, -0.012 * u, 0.012 * u);
    grip.scale.setScalar(1 / scale);
    bones.rightHand.add(grip);
  }

  const flashMats = [];
  for (const m of [...mats, ...extraMats]) if (m.emissive) flashMats.push({m, base: m.emissive.getHex(), k: 'emissiveIntensity' in m ? m.emissiveIntensity : 1});

  const P = {};
  const cur = {};
  for (const k of BONES) {
    P[k] = [0, 0, 0];
    cur[k] = [0, 0, 0];
  }
  const st = {last: 0, t: Math.random() * 10, hipY: 0, hipZ: 0, blink: 2 + Math.random() * 3, flash: false, x: 0, z: 0, first: true, face: {angry: 0, surprised: 0, blink: 0}};
  const ex = vrm.expressionManager;

  // f: ゲームのキャラの状態（pos, vel, onGround, swing, combo, charging, ko, stun, dashT, flash, walk, shield）
  function sync(f, now) {
    const dt = clamp((now - st.last) / 1000, 0, 0.05);
    st.last = now;
    st.t += dt;
    const t = st.t;
    for (const k of BONES) {
      const a = P[k];
      a[0] = a[1] = a[2] = 0;
    }
    const set = (k, x, y, z) => {
      const a = P[k];
      a[0] = x;
      a[1] = y;
      a[2] = z;
    };
    const speed = Math.hypot(f.vel.x, f.vel.z);
    const b = Math.sin(t * 1.6) * 0.016; // 息
    let rate = 16;
    let hipDrop = 0; // 地面に足をつけるぶんとは別に、腰を下げる量
    let ground = true;

    // 立ち（かまえ）
    set('hips', 0.04, 0, 0);
    set('spine', b + 0.03, -0.06, 0);
    set('chest', b * 1.5 + 0.03, -0.08, 0);
    set('neck', 0.02, 0.04, 0);
    set('head', -0.04, 0.1, 0);
    set('leftShoulder', 0, 0, -0.03 - b * 0.6);
    set('rightShoulder', 0, 0, 0.03 + b * 0.6);
    set('leftUpperArm', 0.1, -0.1, -1.12 - b * 0.5);
    set('leftLowerArm', 0, -0.75, 0);
    set('leftHand', 0, 0, -0.1);
    set('rightUpperArm', -0.3, 0.2, 1.05 + b * 0.5);
    set('rightLowerArm', 0, 1.0, 0);
    set('rightHand', -1.1, 0, 0);
    set('leftUpperLeg', -0.34, 0.3, 0.08);
    set('leftLowerLeg', 0.46, 0, 0);
    set('leftFoot', -0.12, 0, 0);
    set('rightUpperLeg', 0.16, 0.18, -0.08);
    set('rightLowerLeg', 0.3, 0, 0);
    set('rightFoot', -0.4, 0, 0);

    if (f.ko) {
      // たおれる（ゲーム側が体ごと後ろにたおす）
      set('hips', 0, 0, 0);
      set('spine', -0.1, 0, 0);
      set('chest', -0.1, 0, 0);
      set('head', -0.25, 0.3, 0);
      set('leftUpperArm', 0, 0, -0.35);
      set('leftLowerArm', 0, -0.3, 0);
      set('rightUpperArm', 0, 0, 0.5);
      set('rightLowerArm', 0, 0.4, 0);
      set('rightHand', 0, 0, 0);
      set('leftUpperLeg', -0.1, 0, 0.12);
      set('leftLowerLeg', 0.3, 0, 0);
      set('rightUpperLeg', 0, 0, -0.1);
      set('rightLowerLeg', 0.1, 0, 0);
      set('leftFoot', 0.4, 0, 0);
      set('rightFoot', 0.4, 0, 0);
      ground = false;
      rate = 9;
    } else if (!f.onGround) {
      // ジャンプ：上がるときはひざを引き上げ、落ちるときは足を下ろす
      const up = clamp(f.vel.y / 10, -1, 1);
      set('hips', 0.1 - 0.12 * up, 0, 0);
      set('spine', 0.05, 0, 0);
      set('chest', 0.05, 0, 0);
      set('head', -0.1 + 0.15 * up, 0, 0);
      set('leftUpperLeg', -1.0 - 0.25 * up, 0, 0.05);
      set('leftLowerLeg', 1.45 + 0.2 * up, 0, 0);
      set('leftFoot', 0.5, 0, 0);
      set('rightUpperLeg', 0.1 - 0.35 * up, 0, -0.05);
      set('rightLowerLeg', 0.75 - 0.3 * up, 0, 0);
      set('rightFoot', 0.6, 0, 0);
      set('leftUpperArm', 0.2, -0.2, -0.55 + 0.35 * up);
      set('leftLowerArm', 0, -0.5, 0);
      set('rightUpperArm', -0.5, 0.5, 0.75);
      set('rightLowerArm', 0, 1.1, 0);
      ground = false;
      rate = 14;
    } else if (f.dashT > 0 || speed > 15) {
      // ダッシュ：深く前のめり、腕は後ろへ流す
      set('hips', 0.75, 0, 0);
      set('spine', 0.1, 0, 0);
      set('chest', 0.05, 0, 0);
      set('neck', -0.3, 0, 0);
      set('head', -0.35, 0, 0);
      set('leftUpperArm', 1.25, 0, -1.1);
      set('leftLowerArm', 0, -0.15, 0);
      set('rightUpperArm', 1.2, 0, 1.1);
      set('rightLowerArm', 0, 0.15, 0);
      set('rightHand', 0, 0, 0);
      set('leftUpperLeg', -1.7, 0, 0);
      set('leftLowerLeg', 1.3, 0, 0);
      set('leftFoot', -0.3, 0, 0);
      set('rightUpperLeg', -0.1, 0, 0);
      set('rightLowerLeg', 0.5, 0, 0);
      set('rightFoot', 0.4, 0, 0);
      rate = 30;
    } else if (f.charging) {
      // ため：腰を落として、チョークを両手で前にかまえる
      const w = Math.sin(t * 22) * 0.012;
      set('hips', 0.22, 0, 0);
      set('spine', 0.08 + w, 0, 0);
      set('chest', 0.06, 0, 0);
      set('head', -0.3, 0, 0);
      set('leftUpperLeg', -0.95, 0.35, 0.22);
      set('leftLowerLeg', 1.35, 0, 0);
      set('leftFoot', -0.6, 0, 0);
      set('rightUpperLeg', -0.95, -0.35, -0.22);
      set('rightLowerLeg', 1.35, 0, 0);
      set('rightFoot', -0.6, 0, 0);
      set('leftUpperArm', -0.25, -1.05, -0.5 + w);
      set('leftLowerArm', 0, -1.15, 0);
      set('rightUpperArm', -0.25, 1.05, 0.5 - w);
      set('rightLowerArm', 0, 1.15, 0);
      set('rightHand', 0.9, 0, 0);
    } else if (speed > 0.6) {
      // 走る
      const r = clamp(speed / MOVE, 0, 1);
      const p = f.walk;
      const s = Math.sin(p);
      const c = Math.cos(p);
      set('hips', 0.06 + 0.24 * r, 0.1 * r * s, 0);
      set('spine', 0.04, -0.08 * r * s, 0);
      set('chest', 0.04, -0.14 * r * s, 0);
      set('neck', -0.08 * r, 0, 0);
      set('head', -0.12 * r, 0, 0);
      set('leftUpperLeg', -0.25 * r - 0.95 * r * s, 0, 0);
      set('leftLowerLeg', r * (0.35 + 1.25 * Math.max(0, c)), 0, 0);
      set('leftFoot', -0.1 + 0.35 * r * Math.max(0, c), 0, 0);
      set('rightUpperLeg', -0.25 * r + 0.95 * r * s, 0, 0);
      set('rightLowerLeg', r * (0.35 + 1.25 * Math.max(0, -c)), 0, 0);
      set('rightFoot', -0.1 + 0.35 * r * Math.max(0, -c), 0, 0);
      set('leftUpperArm', 0.15 + 0.85 * r * s, 0, -1.2);
      set('leftLowerArm', 0, -0.4 - 0.9 * r, 0);
      set('rightUpperArm', -0.25 - 0.4 * r * s, 0.15, 1.1);
      set('rightLowerArm', 0, 1.0, 0);
      rate = 22;
    }

    if (!f.ko && f.stun > 0) {
      // のけぞる
      const k = clamp(f.stun / 0.25, 0, 1);
      P.hips[0] -= 0.3 * k;
      P.chest[0] -= 0.25 * k;
      P.head[0] -= 0.3 * k;
      set('leftUpperArm', 0.3, 0.3, -0.5);
      set('rightUpperArm', 0.3, -0.3, 0.6);
      rate = 26;
    }
    if (!f.ko && f.swing > 0) {
      // チョークを振る。1・2発目は横なぎ（右→左、左→右）、3発目は上から振りおろす
      const k = 1 - f.swing / 0.2;
      const e = k * k * (3 - 2 * k);
      if (f.combo === 2) {
        set('chest', -0.3 + 0.8 * e, 0, 0);
        set('rightUpperArm', -0.7 + 2.3 * e, 0.2, -1.25);
        set('rightLowerArm', 0, 0.9 - 0.8 * e, 0);
        set('rightHand', -0.3 + 0.9 * e, 0, 0);
        set('leftUpperArm', 0.4, 0, -1.0);
      } else {
        const d = f.combo === 1 ? 1 - e : e;
        set('spine', 0.05, -0.3 + 0.6 * d, 0);
        set('chest', 0.08, -0.45 + 0.9 * d, 0);
        set('rightUpperArm', 0, -0.25 + 2.0 * d, 0.2);
        set('rightLowerArm', 0, 0.25, 0);
        set('rightHand', 0, 0.2, 0);
        set('leftUpperArm', 0.5 - 0.6 * d, 0, -1.1);
      }
      rate = 60;
    }

    // 足が地面につくように腰の高さを決める（ひざを曲げたぶんだけ腰が下がる）
    if (ground) {
      const hx = P.hips[0];
      const reach = (side) => {
        const ux = hx + P[side + 'UpperLeg'][0];
        return L1 * Math.cos(ux) * Math.cos(P[side + 'UpperLeg'][2]) + L2 * Math.cos(ux + P[side + 'LowerLeg'][0]);
      };
      hipDrop = L1 + L2 - Math.max(reach('left'), reach('right'));
    }
    const a = 1 - Math.exp(-rate * dt);
    for (const k of BONES) {
      const bone = bones[k];
      if (!bone) continue;
      const c = cur[k];
      const p = P[k];
      c[0] += (p[0] - c[0]) * a;
      c[1] += (p[1] - c[1]) * a;
      c[2] += (p[2] - c[2]) * a;
      bone.rotation.set(c[0], c[1], c[2]);
    }
    st.hipY += (-hipDrop - st.hipY) * a;
    if (bones.hips) bones.hips.position.set(hipsRest.x, hipsRest.y + st.hipY, hipsRest.z);

    // 顔
    if (ex) {
      st.blink -= dt;
      if (st.blink < -0.12) st.blink = 2 + Math.random() * 3.5;
      const want = {angry: f.swing > 0 || f.charging ? 0.6 : 0, surprised: f.stun > 0 && !f.ko ? 0.8 : 0, blink: f.ko || st.blink < 0 ? 1 : 0};
      const fa = 1 - Math.exp(-20 * dt);
      for (const k in want) {
        st.face[k] += (want[k] - st.face[k]) * fa;
        ex.setValue(k, st.face[k]);
      }
    }
    // 当たったときに白く光る
    const flash = f.flash > 0;
    if (flash !== st.flash) {
      st.flash = flash;
      for (const h of flashMats) {
        h.m.emissive.setHex(flash ? 0x8a8a8a : h.base);
        if ('emissiveIntensity' in h.m) h.m.emissiveIntensity = flash ? 1 : h.k;
      }
    }
    // 場所が飛んだとき（ラウンドの始まりなど）は、髪の揺れをやり直す
    const jump = Math.hypot(f.pos.x - st.x, f.pos.z - st.z) > 3;
    st.x = f.pos.x;
    st.z = f.pos.z;
    if (jump || st.first) {
      st.first = false;
      group.updateWorldMatrix(true, true);
      vrm.update(0);
      vrm.springBoneManager && vrm.springBoneManager.reset();
    }
    vrm.update(dt);
  }

  return {group, grip, sync, vrm};
}

// ------------------------------------------------------------ ゲームとの接続
// スキンは選ばれたときに初めて読み込む（最初は全員チョーク人形なので、選ばない人には何も読み込ませない）
const ready = [null, null];
let env = null;

function init(e) {
  env = e;
}

function load(id) {
  return (ready[id] ||= fetchModel()
    .then(parse)
    .then((gltf) => {
      const av = build(gltf, id);
      // 画面の外に置いて1回描かせる（絵と描き方の準備を、試合が始まる前にすませる）
      av.group.position.set(0, -200, 0);
      env.scene.add(av.group);
      return av;
    })
    .catch((err) => {
      console.warn('[ChalkAvatar] 読み込めませんでした。チョーク人形のまま続けます。', err);
      ready[id] = null;
      return null;
    }));
}

// m（makeFighterMesh の戻り値）の見た目を切りかえる。on = true で3Dキャラ、false でチョーク人形
function setSkin(id, m, on) {
  m.wantAvatar = !!on;
  if (!on) {
    const av = m.avatar;
    if (!av) return;
    m.avatar = null;
    for (const o of m.fig || []) o.visible = true;
    if (av.stick) {
      av.stick.position.copy(av.stickPos);
      av.stick.scale.copy(av.stickScale);
      m.pivot.add(av.stick);
      av.stick = null;
    }
    av.group.position.set(0, -200, 0);
    env.scene.add(av.group);
    return;
  }
  if (m.avatar) return;
  load(id).then((av) => {
    if (!av || !m.wantAvatar || m.avatar) return;
    for (const o of m.fig || []) o.visible = false;
    av.group.position.set(0, 0, 0);
    m.g.add(av.group);
    // 大きなチョークを手に持たせる
    const stick = m.pivot && m.pivot.children[0];
    if (stick) {
      av.stick = stick;
      av.stickPos = stick.position.clone();
      av.stickScale = stick.scale.clone();
      stick.position.set(0, 0, 0.5);
      stick.scale.set(0.6, 0.85, 0.6);
      av.grip.add(stick);
    }
    m.avatar = av;
  });
}

window.ChalkAvatar = {init, load, setSkin, ready: () => Promise.all(ready)};
