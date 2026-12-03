#!/usr/bin/env node
// 手元でできる自動チェックをまとめて走らせ、PR にそのまま貼れる「確認表」を出す。
//
//   git fetch origin                     # 先に origin/main を新しくしておく
//   node tools/check.mjs                 # origin/main との差分で確認（既定）
//   node tools/check.mjs --base <ref>    # 比べる相手を変える
//   node tools/check.mjs --no-save       # logs/checks/ に保存しない
//
// 確認するもの
//   1. JS の構文        … 追跡中の .js / .mjs（vendor・*.min.js・*.bundle.js は除く）
//                          .js はまずブラウザの普通の script として読み、import/export があればモジュールとして読む
//   2. HTML 内の script … <script>（src なし）を、ブラウザと同じく普通の script／モジュールとして読む。行番号は HTML の行
//   3. 差分の書式       … git diff --check（衝突マーカー・行末の空白）と、まだ追跡していない新しいファイル
//   4. 版の上げ忘れ     … GAME_VERSION を持つ HTML を変えたのに版が同じなら「要確認」
//   5. 自動で見られないもの … .cs（Unity）が変わっていたら「未実施」として表に残す
//
// 1・2 は全ファイルを見る。この差分で変えていないファイルだけが壊れているとき（main にもとからある問題）は
// 「失敗」ではなく「要確認」にして、どのファイルかを書く。
//
// 結果は標準出力に Markdown で出し、logs/checks/<日時>_<ブランチ>.md にも残す（logs/ は git に入らない）。
// 1 つでも「失敗」があれば終了コード 1。

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
};
const save = !argv.includes('--no-save');

const MAXBUF = 64 * 1024 * 1024;
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: MAXBUF });
const gitTry = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: MAXBUF });
const lines = (s) => s.split('\n').filter(Boolean);

const root = git('rev-parse', '--show-toplevel').trim();
process.chdir(root);

const branch = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
const head = git('rev-parse', '--short', 'HEAD').trim();
const dirty = git('status', '--porcelain').trim() !== '';

const base = opt('--base') ?? 'origin/main';
let baseSha = null;
let baseDate = null;
let mergeBase = null;
{
  const r = gitTry('rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  if (r.status === 0) {
    baseSha = r.stdout.trim();
    baseDate = git('log', '-1', '--format=%cd', '--date=format:%Y-%m-%d %H:%M', baseSha).trim();
    const m = gitTry('merge-base', baseSha, 'HEAD');
    if (m.status === 0) mergeBase = m.stdout.trim();
  }
}

const results = []; // { name, how, status: 'pass'|'fail'|'warn'|'skip', detail }
const add = (name, how, status, detail = '') => results.push({ name, how, status, detail });

const isVendor = (f) =>
  /(^|\/)(vendor|node_modules|Library|Packages|Builds|dist|ios)\//.test(f) ||
  /\.min\.js$/.test(f) ||
  /\.bundle\.js$/.test(f) ||
  f.startsWith('.claude/worktrees/');

const untracked = lines(git('ls-files', '--others', '--exclude-standard')).filter((f) => fs.existsSync(f));
// 追跡中＋まだ追跡していない新しいファイル（.gitignore で除外されたものは入れない）
const files = [...lines(git('ls-files')), ...untracked].filter((f) => fs.existsSync(f) && fs.statSync(f).isFile());

// 変わったファイル（merge-base から作業ツリーまで。まだコミットしていないもの・新しいファイルも含む）
const changes = []; // { st, file, from }
if (mergeBase) {
  for (const l of lines(git('diff', '-M', '--name-status', mergeBase))) {
    const [st, a, b] = l.split('\t');
    if (st.startsWith('R')) changes.push({ st: 'R', file: b, from: a });
    else changes.push({ st: st[0], file: a });
  }
  for (const f of untracked) if (!changes.some((c) => c.file === f)) changes.push({ st: 'A', file: f });
  changes.sort((x, y) => x.file.localeCompare(y.file));
}
const changedSet = new Set(changes.filter((c) => c.st !== 'D').map((c) => c.file));

// 失敗の行を「この差分で変えたファイル」と「変えていないファイル」に分けて、結果を決める
function judge(name, how, count, bad, emptyNote) {
  if (count === 0) return add(name, how, 'skip', emptyNote);
  if (!bad.length) return add(name, how, 'pass');
  const mine = bad.filter((b) => !mergeBase || changedSet.has(b.file));
  const old = bad.filter((b) => mergeBase && !changedSet.has(b.file));
  const detail = [
    ...mine.map((b) => `\`${b.where}\`: ${b.msg}`),
    ...old.map((b) => `\`${b.where}\`: ${b.msg}（この差分では変えていないファイル）`),
  ].join('<br>');
  add(name, how, mine.length ? 'fail' : 'warn', detail);
}

// 構文エラーの位置を「ファイル:行」で返す
const syntaxMsg = (e) => `${e.name}: ${e.message}`;
const lineOf = (e, file) => {
  const m = String(e.stack).match(new RegExp(file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':(\\d+)'));
  return m ? m[1] : null;
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chalk-check-'));
let tmpCount = 0;

// ブラウザの普通の <script> と同じ読み方（CommonJS の包みも、モジュールの自動判定もない）
function checkClassic(code, file) {
  try {
    new vm.Script(code, { filename: file });
    return null;
  } catch (e) {
    return { line: lineOf(e, file), msg: syntaxMsg(e) };
  }
}

// モジュールとして読む（node --check に .mjs で渡す）
function checkModule(code, file) {
  const out = path.join(tmp, `${++tmpCount}.mjs`);
  fs.writeFileSync(out, code);
  const r = spawnSync(process.execPath, ['--check', out], { encoding: 'utf8' });
  if (r.status === 0) return null;
  const err = r.stderr || '';
  const line = (err.match(/\.mjs:(\d+)/) || [])[1] ?? null;
  const msg = (lines(err).find((l) => /Error/.test(l)) || lines(err)[0] || '読めない').trim();
  return { line, msg };
}

const usesModuleSyntax = (code) => /^\s*(import\s*[\w{*'"]|export\s)/m.test(code);

try {
  // ---- 1. JS の構文 ----
  {
    const js = files.filter((f) => /\.(m?js)$/.test(f) && !isVendor(f));
    const bad = [];
    for (const f of js) {
      const code = fs.readFileSync(f, 'utf8').replace(/^#!.*/, '');
      const err = /\.mjs$/.test(f) || usesModuleSyntax(code) ? checkModule(code, f) : checkClassic(code, f);
      if (err) bad.push({ file: f, where: f + (err.line ? ':' + err.line : ''), msg: err.msg });
    }
    judge('JS の構文', '`.js` は普通の script、`.mjs`・import/export 付きはモジュールとして読む（' + js.length + ' ファイル）', js.length, bad, '対象なし');
  }

  // ---- 2. HTML 内の script ----
  {
    const htmls = files.filter((f) => /\.html$/.test(f) && !isVendor(f));
    const bad = [];
    let blocks = 0;
    for (const f of htmls) {
      const src = fs.readFileSync(f, 'utf8');
      const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
      let m;
      while ((m = re.exec(src))) {
        const attrs = m[1];
        const body = m[2];
        if (/\bsrc\s*=/i.test(attrs) || !body.trim()) continue;
        const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1]?.toLowerCase();
        const isModule = type === 'module';
        if (type && !isModule && !/javascript|ecmascript/.test(type)) continue; // importmap・JSON・シェーダーなど
        blocks++;
        // HTML の行番号とずれないよう、script の開始行まで空行を入れる
        const startLine = src.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1;
        const code = '\n'.repeat(startLine) + body;
        const err = isModule ? checkModule(code, f) : checkClassic(code, f);
        if (err) bad.push({ file: f, where: f + (err.line ? ':' + err.line : ''), msg: err.msg });
      }
    }
    judge(
      'HTML 内の script の構文',
      '`<script>`（src なし）を取り出して読む（' + htmls.length + ' ファイル・' + blocks + ' ブロック）',
      blocks,
      bad,
      '対象なし',
    );
  }

  // ---- 3. 差分の書式 ----
  if (mergeBase) {
    const found = []; // { file, line, kind: 'conflict'|'conflict-mid'|'space', text }
    const r = gitTry('diff', '--check', mergeBase, '--', '.', ':(exclude)*.min.js', ':(exclude)*/vendor/*');
    // 出力は「ファイル:行: 内容」。行末の空白のときだけ次に「+その行」が付く（衝突マーカーには付かない）
    const fileLines = {};
    const lineText = (f, n) => {
      if (!(f in fileLines)) fileLines[f] = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n') : [];
      return fileLines[f][n - 1] ?? '';
    };
    for (const l of lines(r.stdout || '')) {
      const h = l.match(/^(.+?):(\d+): (.+)$/);
      if (!h || l.startsWith('+')) continue;
      const kind = /conflict marker/i.test(h[3]) ? (/^={7}/.test(lineText(h[1], +h[2])) ? 'conflict-mid' : 'conflict') : 'space';
      found.push({ file: h[1], line: h[2], kind });
    }
    // git diff は追跡していない新しいファイルを見ないので、そこだけ自分で見る
    for (const f of untracked) {
      if (isVendor(f) || fs.statSync(f).size > 4 * 1024 * 1024) continue;
      const text = fs.readFileSync(f, 'utf8');
      if (text.includes('\0')) continue; // バイナリ
      text.split('\n').forEach((l, i) => {
        if (/^(<{7}|>{7})( |\r?$)/.test(l)) found.push({ file: f, line: i + 1, kind: 'conflict' });
        else if (/^={7}\r?$/.test(l)) found.push({ file: f, line: i + 1, kind: 'conflict-mid' });
        else if (/[ \t]+\r?$/.test(l)) found.push({ file: f, line: i + 1, kind: 'space' });
      });
    }
    // 「=======」だけの行は Markdown の見出しの下線でも使うので、同じファイルに <<<<<<< か >>>>>>> があるときだけ衝突とみなす
    const realConflict = new Set(found.filter((x) => x.kind === 'conflict').map((x) => x.file));
    const label = (x) =>
      x.kind === 'space' ? '行末の空白' : x.kind === 'conflict' || realConflict.has(x.file) ? '衝突マーカー' : '「=======」の行（見出しの下線なら問題なし）';
    const conflict = found.some((x) => x.kind === 'conflict');
    const shown = found.slice(0, 8).map((x) => `\`${x.file}:${x.line}\` ${label(x)}`);
    if (found.length > 8) shown.push(`ほか ${found.length - 8} か所`);
    add(
      '差分の書式（衝突マーカー・行末の空白）',
      '`git diff --check`＋追跡していない新しいファイル',
      !found.length ? 'pass' : conflict ? 'fail' : 'warn',
      found.length ? `${found.length} か所: ` + shown.join('<br>') : '',
    );
  } else {
    add('差分の書式（衝突マーカー・行末の空白）', '`git diff --check`', 'skip', `\`${base}\` との分かれ目が見つからない（\`git fetch\` してから \`--base\` を指定）`);
  }

  // ---- 4. 版の上げ忘れ ----
  if (mergeBase) {
    const verOf = (text) => (text.match(/const GAME_VERSION = '([^']+)'/) || [])[1];
    const rows = [];
    let forgot = 0;
    for (const c of changes.filter((c) => c.st !== 'D' && /\.html$/.test(c.file) && fs.existsSync(c.file))) {
      const now = verOf(fs.readFileSync(c.file, 'utf8'));
      if (!now) continue;
      // 動かしたファイル（www/ → web/www/ など）は元の場所の版と比べる
      const prev = gitTry('show', `${mergeBase}:${c.from ?? c.file}`);
      const before = prev.status === 0 ? verOf(prev.stdout) : undefined;
      if (before === now) {
        forgot++;
        rows.push(`\`${c.file}\`: ${now} のまま`);
      } else rows.push(`\`${c.file}\`: ${before ?? '（新規）'} → ${now}`);
    }
    add(
      '版（GAME_VERSION）の上げ忘れ',
      '変わった HTML の `GAME_VERSION` を分かれ目と比べる',
      rows.length === 0 ? 'skip' : forgot ? 'warn' : 'pass',
      rows.length ? rows.join('<br>') : 'GAME_VERSION を持つ HTML は変わっていない',
    );
  } else {
    add('版（GAME_VERSION）の上げ忘れ', '変わった HTML の `GAME_VERSION` を比べる', 'skip', `\`${base}\` との分かれ目が見つからない`);
  }

  // ---- 5. 自動で見られないもの ----
  {
    const cs = changes.filter((c) => c.st !== 'D' && /\.cs$/.test(c.file));
    if (cs.length) {
      add(
        'Unity（C#）のコンパイル',
        'このスクリプトでは見られない。Unity で開いてコンソールを見る',
        'skip',
        `${cs.length} ファイル変更あり。確かめたら「手で確かめたこと」に書く`,
      );
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---- 表を組み立てる ----
const mark = { pass: '✅ 通った', fail: '❌ 失敗', warn: '⚠️ 要確認', skip: '⏭ 未実施' };
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const hms = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
const stLabel = { A: '追加', M: '変更', D: '削除', R: '移動', C: '複製', T: '種類変更' };
const cell = (s) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');

const outLines = [];
outLines.push('### 自動チェック（`node tools/check.mjs`）');
outLines.push('');
outLines.push(`- 実行: ${ymd} ${hms} / ブランチ \`${branch}\` @ \`${head}\`${dirty ? '（コミットしていない変更あり）' : ''} / Node ${process.version}`);
outLines.push(
  baseSha
    ? `- 比べた相手: \`${base}\` = \`${baseSha.slice(0, 7)}\`（${baseDate}）、分かれ目 \`${mergeBase ? mergeBase.slice(0, 7) : 'なし'}\``
    : `- 比べた相手: \`${base}\` が見つからない`,
);
outLines.push('');
outLines.push('| 確認 | やり方 | 結果 | 詳細 |');
outLines.push('| --- | --- | --- | --- |');
for (const r of results) outLines.push(`| ${r.name} | ${r.how} | ${mark[r.status]} | ${cell(r.detail)} |`);
outLines.push('');
if (mergeBase) {
  outLines.push(`<details><summary>変わったファイル（${changes.length}）</summary>`);
  outLines.push('');
  for (const c of changes) outLines.push(`- ${stLabel[c.st] ?? c.st}: \`${c.file}\`${c.from ? `（← \`${c.from}\`）` : ''}`);
  outLines.push('');
  outLines.push('</details>');
  outLines.push('');
}
outLines.push('> 自動チェックが見るのは「構文が壊れていないか」まで。遊んで確かめたこと・確かめていないことは、PR の「手で確かめたこと」の表に書く。');

const report = outLines.join('\n') + '\n';
process.stdout.write(report);

if (save) {
  const dir = path.join(root, 'logs', 'checks');
  fs.mkdirSync(dir, { recursive: true });
  const name = `${ymd.replaceAll('-', '')}-${hms.replaceAll(':', '')}_${branch.replace(/[^\w.-]+/g, '-')}.md`;
  fs.writeFileSync(path.join(dir, name), report);
  process.stderr.write(`\n保存: logs/checks/${name}\n`);
}

process.exit(results.some((r) => r.status === 'fail') ? 1 : 0);
