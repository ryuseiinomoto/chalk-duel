# チョーク決闘（CHALK DUEL）

黒板の中で戦う1対1のアクションゲーム。先に3本とった方の勝ち。

## 遊び方（3D版）
- 移動：WASD　カメラ：マウス（画面をクリックするとマウス操作モード、Escで解除）
- 攻撃：左クリック（連打で3連コンボ）。空中で押すと相手を自動で狙うチョーク弾
- ジャンプ：Space。空中でもう一回押すと大ジャンプ（気を20使う、着地でまわりにダメージ）
- ダッシュ：Shift（一瞬むてき）　ため：E 長押し（気がたまる）
- Qを押しながらマウスを動かして線を描く（右ドラッグでも可、気を半分使う）：まっすぐ＝チョーク砲、まる＝シールド（弾をはね返す）、ジグザグ＝いなずま
- スマホ：左でスティック、右でカメラ、タップで攻撃、ボタンでジャンプ・ダッシュ・ため・描く

## ファイル
- `www/index.html`：ゲーム本体（3D版、three.js 使用）
- `www/vendor/three.min.js`：three.js 0.149.0
- `www/legacy-2d.html`：最初に作った2D版（参考用）

## PCで遊ぶ
`www/index.html` をブラウザで開くだけ。うまく動かないときは `npm start` でローカルサーバーを立てて開く。

## iPhoneアプリにする（Mac + Xcode が必要）
```
npm install
npx cap add ios
npx cap sync ios
npx cap open ios   # Xcodeが開くので、実機かシミュレータで実行
```
App Store 提出には Apple Developer Program（年 12,980円前後）への登録と、
`capacitor.config.json` の `appId` を自分のもの（例: com.あなたの名前.chalkduel）に変えることが必要。
