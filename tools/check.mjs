#!/usr/bin/env node
// 手元でできる自動チェックをまとめて走らせ、PR にそのまま貼れる「確認表」を出す。
//
//   node tools/check.mjs                 # origin/main との差分で確認（既定）
//   node tools/check.mjs --base <ref>    # 比べる相手を変える
//   node tools/check.mjs --no-save       # logs/checks/ に保存しない
//
// 確認するもの
//   1. JS の構文        … 追跡中の .js / .mjs（vendor・*.min.js・*.bundle.js は除く）を node --check
//   2. HTML 内の script … <script>（src なし）を取り出して node --check。行番号は HTML の行に合わせる
//   3. 差分の書式       … git diff --check（衝突マーカー・行末の空白）
//   4. 版の上げ忘れ     … GAME_VERSION を持つ HTML を変えたのに版が同じなら「要確認」
//   5. 自動で見られないもの … .cs（Unity）が変わっていたら「未実施」として表に残す
//
// 結果は標準出力に Markdown で出し、logs/checks/<日時>_<ブランチ>.md にも残す（logs/ は git に入らない）。
// 1 つでも「失敗」があれば終了コード 1。

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const save = !argv.includes('--no-save');

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const gitOk = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const root = git('rev-parse', '--show-toplevel').trim();
process.chdir(root);

const branch = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
const head = git('rev-parse', '--short', 'HEAD').trim();
const dirty = git('status', '--porcelain').trim() !== '';

let base = opt('--base') ?? 'origin/main';
let mergeBase = null;
{
  const r = gitOk('merge-base', base, 'HEAD');
  if (r.status === 0) mergeBase = r.stdout.trim();
}

const results = []; // { name, how, status: 'pass'|'fail'|'warn'|'skip', detail }
const add = (name, how, status, detail = '') => results.push({ name, how, status, detail });

const isVendor = (f) =>
  /(^|\/)(vendor|node_modules|Library|Packages|Builds|dist|ios)\//.test(f) ||
  /\.min\.js$/.test(f) ||
  /\.bundle\.js$/.test(f) ||
  f.startsWith('.claude/');

// 追跡中＋まだ追跡していない新しいファイル（.gitignore で除外されたものは入れない）
const files = [
  ...git('ls-files').split('\n'),
  ...git('ls-files', '--others', '--exclude-standard').split('\n'),
].filter((f) => f && fs.existsSync(f));

// 変わったファイル（merge-base から作業ツリーまで。まだコミットしていないものも含む）
let changed = [];
if (mergeBase) {
  changed = git('diff', '--name-only', mergeBase).split('\n').filter(Boolean);
  changed.push(...git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean));
  changed = [...new Set(changed)].sort();
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chalk-check-'));

function nodeCheck(file) {
  const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  return { ok: r.status === 0, err: (r.stderr || '').trim() };
}

// 最初の数行だけ残す（表が長くならないように）
const firstLines = (s, n = 4) => s.split('\n').slice(0, n).join(' / ');

// ---- 1. JS の構文 ----
{
  const js = files.filter((f) => /\.(m?js)$/.test(f) && !isVendor(f));
  const bad = [];
  for (const f of js) {
    let { ok, err } = nodeCheck(f);
    // .js に import/export が書いてある場合はモジュールとしてもう一度見る
    if (!ok && /\.js$/.test(f) && /import|export|module/.test(err)) {
      const copy = path.join(tmp, f.replace(/[\/\\]/g, '__') + '.mjs');
      fs.copyFileSync(f, copy);
      ({ ok, err } = nodeCheck(copy));
    }
    if (!ok) bad.push(`\`${f}\`: ${firstLines(err.replaceAll(tmp, ''), 3)}`);
  }
  add(
    'JS の構文',
    '`node --check`（' + js.length + ' ファイル）',
    bad.length ? 'fail' : js.length ? 'pass' : 'skip',
    bad.length ? bad.join('<br>') : js.length ? '' : '対象なし',
  );
}

// ---- 2. HTML 内の script ----
{
  const htmls = files.filter((f) => /\.html$/.test(f) && !isVendor(f));
  const bad = [];
  let blocks = 0;
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (const f of htmls) {
    const src = fs.readFileSync(f, 'utf8');
    let m;
    while ((m = re.exec(src))) {
      const attrs = m[1];
      const body = m[2];
      if (/\bsrc\s*=/.test(attrs) || !body.trim()) continue;
      const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1]?.toLowerCase();
      const isModule = type === 'module';
      if (type && !isModule && !/javascript|ecmascript/.test(type)) continue; // importmap・シェーダーなど
      blocks++;
      // HTML の行番号とずれないよう、script の開始行まで空行を入れる
      const startLine = src.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1;
      const out = path.join(tmp, `${f.replace(/[\/\\]/g, '__')}.${blocks}.${isModule ? 'mjs' : 'js'}`);
      fs.writeFileSync(out, '\n'.repeat(startLine) + body);
      const { ok, err } = nodeCheck(out);
      if (!ok) {
        const line = (err.match(/:(\d+)\n/) || [])[1];
        const msg = (err.split('\n').find((l) => /Error/.test(l)) || err.split('\n')[0]).trim();
        bad.push(`\`${f}${line ? ':' + line : ''}\`: ${msg}`);
      }
    }
  }
  add(
    'HTML 内の script の構文',
    '`<script>` を取り出して `node --check`（' + htmls.length + ' ファイル・' + blocks + ' ブロック）',
    bad.length ? 'fail' : blocks ? 'pass' : 'skip',
    bad.length ? bad.join('<br>') : blocks ? '' : '対象なし',
  );
}

// ---- 3. 差分の書式 ----
if (mergeBase) {
  const r = gitOk('diff', '--check', mergeBase, '--', '.', ':(exclude)*.min.js', ':(exclude)*/vendor/*');
  let out = (r.stdout || '').trim();
  // git diff は追跡していない新しいファイルを見ないので、そこだけ自分で見る
  for (const f of git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)) {
    if (isVendor(f) || !fs.existsSync(f) || fs.statSync(f).size > 4 * 1024 * 1024) continue;
    const text = fs.readFileSync(f, 'utf8');
    if (text.includes('\0')) continue; // バイナリ
    text.split('\n').forEach((l, i) => {
      if (/^(<{7}|>{7}|={7})( |$)/.test(l)) out += `\n${f}:${i + 1}: leftover conflict marker.`;
      else if (/[ \t]+\r?$/.test(l)) out += `\n${f}:${i + 1}: trailing whitespace.`;
    });
  }
  out = out.trim();
  const conflict = /conflict marker/i.test(out);
  const n = out ? out.split('\n').filter((l) => /^\S+:\d+:/.test(l)).length : 0;
  add(
    '差分の書式（衝突マーカー・行末の空白）',
    '`git diff --check ' + base + '`',
    !out ? 'pass' : conflict ? 'fail' : 'warn',
    !out ? '' : `${n} か所: ` + firstLines(out.replace(/\n\+.*$/gm, ''), 4),
  );
} else {
  add('差分の書式', '`git diff --check`', 'skip', `\`${base}\` が見つからない（git fetch してから --base を指定）`);
}

// ---- 4. 版の上げ忘れ ----
if (mergeBase) {
  const verOf = (text) => (text.match(/const GAME_VERSION = '([^']+)'/) || [])[1];
  const rows = [];
  let forgot = 0;
  // 動かしたファイル（www/ → web/www/ など）は元の場所の版と比べる
  const renamedFrom = {};
  for (const l of git('diff', '-M', '--name-status', mergeBase).split('\n')) {
    const [st, from, to] = l.split('\t');
    if (st?.startsWith('R') && to) renamedFrom[to] = from;
  }
  for (const f of changed.filter((f) => /\.html$/.test(f) && fs.existsSync(f))) {
    const now = verOf(fs.readFileSync(f, 'utf8'));
    if (!now) continue;
    const prev = gitOk('show', `${mergeBase}:${renamedFrom[f] ?? f}`);
    const before = prev.status === 0 ? verOf(prev.stdout) : undefined;
    if (before === now) {
      forgot++;
      rows.push(`\`${f}\`: ${now} のまま`);
    } else rows.push(`\`${f}\`: ${before ?? '（新規）'} → ${now}`);
  }
  add(
    '版（GAME_VERSION）の上げ忘れ',
    '変わった HTML の `GAME_VERSION` を ' + base + ' と比べる',
    rows.length === 0 ? 'skip' : forgot ? 'warn' : 'pass',
    rows.length ? rows.join('<br>') : 'GAME_VERSION を持つ HTML は変わっていない',
  );
}

// ---- 5. 自動で見られないもの ----
{
  const cs = changed.filter((f) => /\.cs$/.test(f));
  if (cs.length) {
    add(
      'Unity（C#）のコンパイル',
      'このスクリプトでは見られない。Unity で開いてコンソールを見る',
      'skip',
      `${cs.length} ファイル変更あり。確かめたら手で確かめた表に書く`,
    );
  }
}

fs.rmSync(tmp, { recursive: true, force: true });

// ---- 表を組み立てる ----
const mark = { pass: '✅ 通った', fail: '❌ 失敗', warn: '⚠️ 要確認', skip: '⏭ 未実施' };
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

const lines = [];
lines.push('### 自動チェック（`node tools/check.mjs`）');
lines.push('');
lines.push(
  `- 実行: ${stamp} / ブランチ \`${branch}\` @ \`${head}\`${dirty ? '（コミットしていない変更あり）' : ''} / 比べた相手 \`${base}\`${mergeBase ? ` (\`${mergeBase.slice(0, 7)}\`)` : '（見つからない）'}`,
);
lines.push(`- Node ${process.version}`);
lines.push('');
lines.push('| 確認 | やり方 | 結果 | 詳細 |');
lines.push('| --- | --- | --- | --- |');
for (const r of results) lines.push(`| ${r.name} | ${r.how} | ${mark[r.status]} | ${r.detail.replaceAll('|', '\\|')} |`);
lines.push('');
if (mergeBase) {
  lines.push(`<details><summary>変わったファイル（${changed.length}）</summary>`);
  lines.push('');
  for (const f of changed) lines.push(`- \`${f}\``);
  lines.push('');
  lines.push('</details>');
  lines.push('');
}
lines.push('> 自動チェックが見るのは「構文が壊れていないか」まで。遊んで確かめたこと・確かめていないことは、PR の「手で確かめたこと」の表に書く。');

const report = lines.join('\n') + '\n';
process.stdout.write(report);

if (save) {
  const dir = path.join(root, 'logs', 'checks');
  fs.mkdirSync(dir, { recursive: true });
  const name = `${stamp.replace(/[-: ]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2')}_${branch.replace(/[^\w.-]+/g, '-')}.md`;
  fs.writeFileSync(path.join(dir, name), report);
  process.stderr.write(`\n保存: logs/checks/${name}\n`);
}

process.exit(results.some((r) => r.status === 'fail') ? 1 : 0);
