// プレイログの要点を表示する
// 使い方: node tools/log-report.mjs            … いちばん新しいセッション
//         node tools/log-report.mjs <フォルダ>  … logs/ の中の指定セッション、または F9 で落とした .jsonl
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOGS = path.join(ROOT, 'logs');
let target = process.argv[2];
if (!target) {
  const dirs = fs.existsSync(LOGS) ? fs.readdirSync(LOGS).filter(d => fs.existsSync(path.join(LOGS, d, 'events.jsonl'))).sort() : [];
  if (!dirs.length) { console.log('ログがまだありません。npm run play:log で遊んでください。'); process.exit(0); }
  target = path.join(LOGS, dirs[dirs.length - 1]);
}
const file = fs.statSync(target).isDirectory() ? path.join(target, 'events.jsonl') : target;
const ev = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const of = t => ev.filter(e => e.type === t);
const pct = (a, b) => b ? `${Math.round(a / b * 100)}%` : '-';
const count = (arr, key) => arr.reduce((m, e) => (m[e[key]] = (m[e[key]] || 0) + 1, m), {});

console.log(`■ ${path.relative(ROOT, file)}（${ev.length}件）`);
const ss = of('session_start')[0];
if (ss) console.log(`  版 ${ss.version}／保存 ${ss.mode}／GPU ${ss.env?.gpu}／窓 ${ss.env?.win?.w}x${ss.env?.win?.h} dpr${ss.env?.dpr}`);
const lastT = ev.length ? ev[ev.length - 1].t : 0;
console.log(`  記録した時間 ${(lastT / 1000).toFixed(1)}秒`);
console.log('  種類ごとの件数:', Object.entries(count(ev, 'type')).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' '));

console.log('\n■ 試合');
// v0.14d：ルール（v14／classic）。古いログには入っていない
for (const m of of('match_start')) console.log(`  ${m.matchId}: ルール ${m.rules || '（記録なし）'}${m.online ? '（ネット対戦）' : ''}／${m.difficulty}`);
for (const m of of('match_end')) console.log(`  ${m.mid}: ${m.result === 'win' ? 'かち' : 'まけ'} ${m.score.join(' - ')}（${m.sec}秒）`);
for (const r of of('round_end')) console.log(`  R${r.r} ${r.winner === 'player' ? 'あなた' : 'CPU'}の勝ち ${r.sec}秒 KO=${r.koBy} 残りHP ${r.hpLeft.join('/')}`);
if (of('left_midway').length) console.log(`  途中でやめた: ${of('left_midway').length}回`);

console.log('\n■ あなたの攻撃');
const atk = of('attack').filter(e => e.who === 'player');
// オンラインでは当たりは相手側が決める（attack.hit は null）ので、相手から届いた知らせ（hit_confirmed）で数える
const atkOnline = atk.filter(e => e.hit === null).length, slashConfirmed = of('hit_confirmed').filter(e => e.kind === 'slash').length;
const atkHits = atk.filter(e => e.hit).length + (atkOnline ? slashConfirmed : 0);
console.log(`  近接 ${atk.length}回 届いた ${pct(atk.filter(e => e.inReach).length, atk.length)} 当たった ${pct(atkHits, atk.length)}`);
// v0.14c：近い間合いのじゃんけん（オフラインの斬るは attack ではなく act で記録される）
const acts = of('act'), rps = of('rps');
if (acts.length || rps.length) {
  console.log('\n■ 近い間合いのじゃんけん');
  for (const side of ['player', 'cpu']) {
    const a = acts.filter(e => e.who === side), starts = count(a.filter(e => e.ph === 'start'), 'k');
    const sl = a.filter(e => e.k === 'slash'), er = a.filter(e => e.k === 'erase' && e.ph !== 'start' && e.ph !== 'cancel');
    console.log(`  ${side === 'player' ? 'あなた' : 'CPU'}: 出した手 ${JSON.stringify(starts)} 斬るが当たった ${pct(sl.filter(e => e.ph === 'hit').length, sl.filter(e => e.ph === 'start').length)} 消すの結果 ${JSON.stringify(count(er, 'res'))} 取り消し ${a.filter(e => e.ph === 'cancel').length}回 受けが割れた ${a.filter(e => e.ph === 'break').length}回`);
  }
  const won = rps.filter(e => e.win === 'player'), lost = rps.filter(e => e.lose === 'player');
  console.log(`  読み勝ち ${won.length}回 ${JSON.stringify(count(won, 'rule'))}／読み負け ${lost.length}回 ${JSON.stringify(count(lost, 'rule'))}／カキン ${rps.filter(e => e.rule === 'clash').length}回`);
  const fin = acts.filter(e => e.k === 'finisher' && e.ph === 'start'), ch = acts.filter(e => e.k === 'chase' && e.ph === 'start');
  console.log(`  読み勝ちの後：追い斬り ${ch.length}回 決め ${fin.length}回（あなた ${fin.filter(e => e.who === 'player').length}回）`);
}
const dmg = of('damage');
for (const side of ['player', 'cpu', 'opponent']) {
  const d = dmg.filter(e => e.from === side), byKind = {};
  if (!d.length && (side !== 'player' || atkOnline)) continue;
  d.forEach(e => byKind[e.kind] = (byKind[e.kind] || 0) + e.dmg);
  const label = { player: 'あなた→相手', cpu: 'CPU→あなた', opponent: '対戦相手→あなた' }[side];
  console.log(`  ${label} 合計 ${d.reduce((a, e) => a + e.dmg, 0)}ダメージ`, JSON.stringify(byKind));
}
const hc = of('hit_confirmed');
if (hc.length) console.log(`  オンラインで相手に当たった（相手から届いた知らせ）: ${hc.length}回 合計 ${hc.reduce((a, e) => a + e.dmg, 0)}ダメージ`);
const blk = of('damage_blocked');
if (blk.length) console.log('  ふせいだ攻撃:', JSON.stringify(count(blk.map(e => ({ k: `${e.to}:${e.reason}` })), 'k')));

console.log('\n■ 線を描く技');
const st = of('stroke');
console.log(`  ${st.length}本:`, JSON.stringify(count(st, 'outcome')), '認識:', JSON.stringify(count(st, 'result')));
const fails = st.filter(e => e.outcome === 'fail');
if (fails.length) console.log('  失敗した線の特徴（まっすぐ度/閉じ具合/角の数）:', fails.slice(0, 8).map(e => `${e.m?.straight}/${e.m?.closeRatio}/${e.m?.corners}`).join('  '));
console.log('  技を出した回数:', JSON.stringify(count(of('cast').map(e => ({ k: `${e.who}:${e.skill}` })), 'k')));

console.log('\n■ 操作');
const keys = of('key').filter(e => e.a === 'down');
console.log('  よく押したキー:', Object.entries(count(keys, 'code')).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}=${v}`).join(' '));
const snaps = of('snap');
const mouseMv = snaps.reduce((a, s) => a + Math.abs(s.input.mouse[0]) + Math.abs(s.input.mouse[1]), 0);
const wheelMv = snaps.reduce((a, s) => a + Math.abs(s.input.wheel[0]) + Math.abs(s.input.wheel[1]), 0);
console.log(`  視界の操作量: マウス ${Math.round(mouseMv)}px／二本指 ${Math.round(wheelMv)}px（ピンチ ${snaps.reduce((a, s) => a + s.input.wheel[3], 0)}回）`);
console.log(`  CPUが画面に映っていた割合: ${pct(snaps.filter(s => s.cpuOnScreen).length, snaps.length)}`);
console.log(`  ふたりの平均距離: ${snaps.length ? (snaps.reduce((a, s) => a + s.dist, 0) / snaps.length).toFixed(1) : '-'}`);

const pings = of('ping'), nets = of('net');
if (pings.length || nets.length) {
  console.log('\n■ ネット対戦');
  if (pings.length) { const r = pings.map(p => p.rttMs).sort((a, b) => a - b); console.log(`  往復の遅れ: 平均 ${Math.round(r.reduce((a, b) => a + b, 0) / r.length)}ms 中央 ${r[r.length >> 1]}ms 最大 ${r[r.length - 1]}ms（${r.length}回）`); }
  console.log('  できごと:', Object.entries(count(nets, 'ev')).map(([k, v]) => `${k}=${v}`).join(' '));
}

console.log('\n■ CPUの行動');
console.log(' ', Object.entries(count(of('ai'), 'tag')).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' '));

console.log('\n■ 重さ');
const perf = of('perf');
if (perf.length) {
  const h = perf.reduce((a, p) => { for (const k in p.frameHist) a[k] = (a[k] || 0) + p.frameHist[k]; return a; }, {});
  const tot = Object.values(h).reduce((a, b) => a + b, 0);
  console.log('  フレーム時間の分布:', Object.entries(h).map(([k, v]) => `${k}=${pct(v, tot)}`).join(' '));
  console.log(`  描画コール 最大 ${Math.max(...perf.map(p => p.drawCalls))}／JSメモリ 最大 ${Math.max(...perf.map(p => p.heapMB || 0))}MB`);
}
const errs = of('error');
console.log(`\n■ エラー ${errs.length}件`); errs.slice(0, 10).forEach(e => console.log('  ', e.msg, e.src || '', e.line || ''));
