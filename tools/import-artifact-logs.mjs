// claude.ai の Artifact の db に保存されたプレイログを、logs/ の形（events.jsonl）に戻す
// 1) Claude に「Artifact の playlog_sessions を out_dir に書き出して」と頼む（ArtifactData の list + out_dir）
//    → <dir>/playlog_sessions/<sid>/chunks/<n>.json ができる
// 2) node tools/import-artifact-logs.mjs <dir>
//    → logs/artifact_<sid>/events.jsonl（npm run log:report で読める）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2];
if (!src) { console.log('使い方: node tools/import-artifact-logs.mjs <書き出したフォルダ>'); process.exit(1); }
const base = path.join(src, 'playlog_sessions');
if (!fs.existsSync(base)) { console.log(`${base} がありません`); process.exit(1); }

for (const sid of fs.readdirSync(base)) {
  const dir = path.join(base, sid, 'chunks');
  if (!/^[a-z0-9]{4,40}$/.test(sid) || !fs.existsSync(dir)) continue;
  const chunks = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .map(o => o.data || o).sort((a, b) => a.seq - b.seq);
  const text = chunks.map(c => c.jsonl || '').join('');
  const out = path.join(ROOT, 'logs', `artifact_${sid}`);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'events.jsonl'), text);
  console.log(`${sid}: ${chunks.length}塊 ${text.split('\n').filter(Boolean).length}行 → ${path.relative(ROOT, out)}/events.jsonl`);
}
