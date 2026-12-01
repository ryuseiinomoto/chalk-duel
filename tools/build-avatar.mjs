// キャラクター（VRM）のプログラムを1つのファイルにまとめる:  npm run build:avatar
// avatar-src/avatar.js + three-vrm + GLTFLoader  ->  www/vendor/avatar.bundle.js
// three.js 本体はゲームが読み込んでいるもの（window.THREE）をそのまま使う。
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const useGlobalThree = {
  name: 'global-three',
  setup(b) {
    b.onResolve({filter: /^three$/}, () => ({path: 'three', namespace: 'global-three'}));
    b.onLoad({filter: /.*/, namespace: 'global-three'}, () => ({contents: 'module.exports = window.THREE;', loader: 'js'}));
  },
};
const out = path.join(root, 'www/vendor/avatar.bundle.js');
await build({
  entryPoints: [path.join(root, 'avatar-src/avatar.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['safari14', 'chrome90'],
  legalComments: 'none',
  banner: {js: '/* チョーク決闘のキャラクター。元: avatar-src/ 。@pixiv/three-vrm (MIT), three.js examples (MIT) を含む */'},
  plugins: [useGlobalThree],
  outfile: out,
});
console.log('wrote', path.relative(root, out));
