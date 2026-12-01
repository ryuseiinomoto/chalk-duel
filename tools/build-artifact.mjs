// www/index.html を claude.ai の Artifact 用に変換する
// Artifact は <!doctype>/<html>/<head>/<body> を自分で付けるので、中身（title・style・本文）だけを出す。
// three.js と playlog.js は同じ相対パスのまま一緒に公開する（publish 時に files で渡す）。
// 使い方: node tools/build-artifact.mjs  → dist/artifact/index.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
const pick = (re, name) => { const m = src.match(re); if (!m) throw new Error(`${name} が見つかりません`); return m[1].trim(); };

const head = pick(/<head>([\s\S]*?)<\/head>/i, '<head>');
const body = pick(/<body>([\s\S]*?)<\/body>/i, '<body>');
const title = pick(/(<title>[\s\S]*?<\/title>)/i, '<title>');
const styles = [...head.matchAll(/<style>[\s\S]*?<\/style>/gi)].map(m => m[0]).join('\n');

// 3Dキャラのモデルは Artifact に置けない種類のファイルなので、文字にして .js として一緒に公開する（files で models/girl.vrm.js を渡す）
const modelPath = path.join(ROOT, 'www/models/girl.vrm');
let bodyOut = body;
if (fs.existsSync(modelPath) && body.includes('vendor/avatar.bundle.js')) {
  fs.mkdirSync(path.join(ROOT, 'dist/artifact/models'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'dist/artifact/models/girl.vrm.js'), `window.CHALK_MODEL_B64="${fs.readFileSync(modelPath).toString('base64')}";\n`);
  bodyOut = body.replace('<script src="vendor/avatar.bundle.js"></script>', '<script src="models/girl.vrm.js"></script>\n<script src="vendor/avatar.bundle.js"></script>');
}
const out = `${title}\n${styles}\n${bodyOut}\n`;
const dir = path.join(ROOT, 'dist/artifact');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'index.html'), out);
console.log(`dist/artifact/index.html (${(out.length / 1024).toFixed(1)} KB)`);
