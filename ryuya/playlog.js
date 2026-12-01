// チョーク決闘 プレイログ（設計: docs/logging-design.md）
// ゲーム本体から PlayLog.ev('種類', {...}) で記録する。
// ローカルのログサーバー（tools/log-server.mjs）から開いたときはそこへ送り、
// ファイルを直接開いたときはメモリに貯めて F9 でダウンロードできる。
(() => {
  'use strict';
  // ?log=0 を付けて開くと、詳しいログを取らない（ゲーム本体は PlayLog が無くても動く）
  try { if (new URLSearchParams(location.search).get('log') === '0') return; } catch (_) {}
  const T0 = performance.now();
  const sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const MAX_KEEP = 200000, BATCH = 300, FLUSH_MS = 2000;
  let ctx = () => ({});
  let queue = [], kept = [], sent = 0, dropped = 0, mode = 'memory', flushing = false;

  const round1 = v => Math.round(v * 10) / 10;
  function ev(type, data) {
    let c = {}; try { c = ctx() || {}; } catch (_) {}
    const line = JSON.stringify(Object.assign({ t: round1(performance.now() - T0), f: c.f ?? null, sid, mid: c.mid ?? null, r: c.r ?? null, type }, data));
    kept.push(line);
    if (kept.length > MAX_KEEP) {  // あふれたら古いスナップショットから捨てる
      const i = kept.findIndex(l => l.includes('"type":"snap"'));
      kept.splice(i >= 0 ? i : 0, 1); dropped++;
    }
    if (mode === 'server') { queue.push(line); if (queue.length >= BATCH) flush(); }
    else if (mode === 'artifact-db') dbPush(line);
  }

  async function flush() {
    if (mode !== 'server' || flushing || !queue.length) return;
    flushing = true; const body = queue.join('\n') + '\n', n = queue.length; queue = [];
    try {
      const r = await fetch('/api/log?sid=' + sid, { method: 'POST', body, headers: { 'Content-Type': 'application/x-ndjson' }, keepalive: body.length < 60000 });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      sent += n;
    } catch (e) { queue = body.trimEnd().split('\n').concat(queue); }  // 失敗したら次回まとめて送り直す
    flushing = false;
  }
  function flushNow() {  // ページを閉じるとき
    if (mode !== 'server' || !queue.length) return;
    const body = queue.join('\n') + '\n';
    if (navigator.sendBeacon && navigator.sendBeacon('/api/log?sid=' + sid, new Blob([body], { type: 'application/x-ndjson' }))) { sent += queue.length; queue = []; }
  }
  setInterval(flush, FLUSH_MS);

  // ---- claude.ai の Artifact として開いたとき：Artifact の db に保存する ----
  // playlog_sessions/<sid>            … セッションの情報（版・環境・件数）
  // playlog_sessions/<sid>/chunks/<n> … events.jsonl と同じ行を約10秒ごとにまとめた塊（1件 ≦ 約120KB）
  const DB_FLUSH_MS = 10000, DB_CHUNK_BYTES = 120000;  // 1件 256KiB の上限に余裕を持たせる
  let db = null, dbQ = [], dbBytes = 0, dbSeq = 0, dbChain = Promise.resolve(), dbMeta = null;
  function dbPush(line) { dbQ.push(line); dbBytes += line.length; if (dbBytes >= DB_CHUNK_BYTES) dbFlush(); }
  function dbFlush() {
    if (mode !== 'artifact-db' || !dbQ.length) return dbChain;
    const lines = dbQ, n = lines.length, seq = dbSeq++; dbQ = []; dbBytes = 0;
    const first = JSON.parse(lines[0]).t, last = JSON.parse(lines[n - 1]).t;
    dbChain = dbChain.then(async () => {
      const write = () => db.doc(`playlog_sessions/${sid}/chunks/${String(seq).padStart(5, '0')}`).set({ sid, seq, n, t0: first, t1: last, jsonl: lines.join('\n') + '\n' });
      try { await write(); } catch (e) {
        if (e && e.code === 'unavailable') { await new Promise(r => setTimeout(r, 500 + Math.random() * 1000)); await write(); } else throw e;
      }
      sent += n;
      dbMeta.chunks = dbSeq; dbMeta.lines = sent; dbMeta.updatedAt = new Date().toISOString();
      await db.doc(`playlog_sessions/${sid}`).set(dbMeta);
    }).catch(e => {
      // 容量いっぱい等：これ以上は送らず、メモリに残す（F9 で保存できる）
      console.warn('[playlog] db への保存を止めました:', e && (e.code || e.message));
      mode = 'memory'; ev('log_store_error', { code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    });
    return dbChain;
  }
  setInterval(dbFlush, DB_FLUSH_MS);

  async function download() {
    const text = kept.join('\n') + '\n', name = `chalk-duel-log-${sid}.txt`;
    try {
      const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if (dl) { await dl.save({ filename: name, data: text }); return; }
    } catch (e) { if (e && e.code === 'declined') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function gpuName() {
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : null);
    } catch (_) { return null; }
  }
  const env = () => ({
    ua: navigator.userAgent, platform: navigator.userAgentData?.platform || navigator.platform, lang: navigator.language,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, screen: { w: screen.width, h: screen.height },
    win: { w: innerWidth, h: innerHeight }, dpr: devicePixelRatio || 1,
    touch: !!(window.matchMedia && matchMedia('(pointer: coarse)').matches), maxTouch: navigator.maxTouchPoints || 0,
    cores: navigator.hardwareConcurrency || null, mem: navigator.deviceMemory || null, gpu: gpuName(),
    three: window.THREE ? THREE.REVISION : null, url: location.protocol,
  });

  // ---- 画面・環境まわりはここでまとめて取る ----
  addEventListener('error', e => ev('error', { msg: String(e.message).slice(0, 300), src: (e.filename || '').split('/').pop(), line: e.lineno, col: e.colno }));
  addEventListener('unhandledrejection', e => ev('error', { msg: 'unhandledrejection: ' + String(e.reason && (e.reason.message || e.reason)).slice(0, 300) }));
  document.addEventListener('visibilitychange', () => { ev('visibility', { hidden: document.hidden }); if (document.hidden) { flushNow(); dbFlush(); } });
  addEventListener('focus', () => ev('focus', { focus: true }));
  addEventListener('blur', () => ev('focus', { focus: false }));
  document.addEventListener('pointerlockchange', () => ev('pointer_lock', { locked: !!document.pointerLockElement }));
  let rzT = 0; addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(() => ev('resize', { w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 }), 250); });
  addEventListener('pagehide', () => { ev('session_end', { sec: round1((performance.now() - T0) / 1000), lines: kept.length, sent, dropped }); flushNow(); dbFlush(); });
  addEventListener('keydown', e => { if (e.code === 'F9' && !e.repeat) { e.preventDefault(); ev('log_download', { lines: kept.length }); download(); } });

  // ---- 生の入力 ----
  const downAt = {};
  // 入力欄（部屋コードなど）に打っている間のキーは記録しない
  const typing = e => { const t = e.target; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
  addEventListener('keydown', e => { if (e.repeat || typing(e)) return; downAt[e.code] = performance.now(); ev('key', { a: 'down', code: e.code }); }, true);
  addEventListener('keyup', e => { if (typing(e)) return; const t = downAt[e.code]; delete downAt[e.code]; ev('key', { a: 'up', code: e.code, heldMs: t ? Math.round(performance.now() - t) : null }); }, true);
  const ptr = a => e => ev('pointer', { a, kind: e.pointerType, btn: e.button, id: e.pointerId, x: Math.round(e.clientX), y: Math.round(e.clientY),
    locked: !!document.pointerLockElement, target: e.target && (e.target.id || e.target.tagName) });
  addEventListener('pointerdown', ptr('down'), true); addEventListener('pointerup', ptr('up'), true); addEventListener('pointercancel', ptr('cancel'), true);
  addEventListener('click', e => { if (e.target && e.target.tagName === 'BUTTON') ev('button', { label: e.target.textContent.trim(), id: e.target.id || null }); }, true);
  // マウス移動・二本指は件数が多いので合計だけ取る（wheel はフレームごと、両方スナップショットにも入る）
  let mAcc = { dx: 0, dy: 0, n: 0 }, wAcc = { dx: 0, dy: 0, n: 0, pinch: 0 }, wFrame = null;
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mAcc.dx += e.movementX || 0; mAcc.dy += e.movementY || 0; mAcc.n++; } }, true);
  addEventListener('wheel', e => {
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    if (!wFrame) wFrame = { dx: 0, dy: 0, n: 0, pinch: false };
    wFrame.dx += e.deltaX * k; wFrame.dy += e.deltaY * k; wFrame.n++; if (e.ctrlKey) wFrame.pinch = true;
    wAcc.dx += e.deltaX * k; wAcc.dy += e.deltaY * k; wAcc.n++; if (e.ctrlKey) wAcc.pinch++;
  }, { capture: true, passive: true });
  function tick() { if (wFrame) { ev('wheel', { dx: round1(wFrame.dx), dy: round1(wFrame.dy), n: wFrame.n, pinch: wFrame.pinch }); wFrame = null; } }
  function takeInput() {
    const r = { mouse: [Math.round(mAcc.dx), Math.round(mAcc.dy), mAcc.n], wheel: [round1(wAcc.dx), round1(wAcc.dy), wAcc.n, wAcc.pinch], held: Object.keys(downAt) };
    mAcc = { dx: 0, dy: 0, n: 0 }; wAcc = { dx: 0, dy: 0, n: 0, pinch: 0 }; return r;
  }

  async function start(version) {
    if (location.protocol.startsWith('http')) {
      try { const r = await fetch('/api/ping', { cache: 'no-store' }); if (r.ok && (await r.json()).playlog) mode = 'server'; } catch (_) {}
    }
    if (mode === 'memory' && window.claude && window.claude.use) {  // claude.ai の Artifact の中
      try {
        const d = await window.claude.use('db');
        if (d) {
          const e0 = env();
          dbMeta = { sid, version, startedAt: new Date().toISOString(), env: e0, chunks: 0, lines: 0 };
          await d.doc(`playlog_sessions/${sid}`).set(dbMeta);  // 書けるか確かめる（見るだけの人は書けない）
          db = d; mode = 'artifact-db';
        }
      } catch (e) { console.warn('[playlog] db に書けないのでメモリに残します（F9 で保存）:', e && (e.code || e.message)); }
    }
    ev('session_start', { version, mode, env: env() });
    if (mode === 'server') { queue = kept.slice(); flush(); }  // つながる前に貯めた分も送る
    if (mode === 'artifact-db') { dbQ = kept.slice(); dbBytes = dbQ.reduce((a, l) => a + l.length, 0); dbFlush(); }
  }

  window.PlayLog = {
    sid, ev, flush, dbFlush, download, start, tick, takeInput,
    setContext(fn) { ctx = fn; },
    get mode() { return mode; }, get stats() { return { lines: kept.length, sent, queued: queue.length, dropped }; },
  };
})();
