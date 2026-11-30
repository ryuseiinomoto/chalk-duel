# チョーク決闘（CHALK DUEL）

黒板の中で戦う1対1のアクションゲーム。先に3本とった方の勝ち。

## 遊び方（3D版）
- 移動：WASD　カメラ：マウス（画面をクリックするとマウス操作モード、Escで解除）
- 攻撃：左クリック（連打で3連コンボ）。空中で押すと相手を自動で狙うチョーク弾
- ジャンプ：Space。空中でもう一回押すと大ジャンプ（気を20使う、着地でまわりにダメージ）
- ダッシュ：Shift（一瞬むてき）　ため：E 長押し（気がたまる）
- Qを押しながらマウスを動かして線を描く（右ドラッグでも可、気を半分使う）：まっすぐ＝チョーク砲、まる＝シールド（弾をはね返す）、ジグザグ＝いなずま
- スマホ：左でスティック、右でカメラ、タップで攻撃、ボタンでジャンプ・ダッシュ・ため・描く

## 友達とネット対戦
公開URL https://ryuseiinomoto.github.io/chalk-duel/ を2人とも開く。
1. 1人が「友達と対戦：部屋を作る」を押す → 4けたの部屋コードが出る
2. もう1人がそのコードを入れて「部屋に入る」
- 通信は PeerJS（WebRTC）で直接つなぐ方式。学校や会社のネットなど、環境によってはつながらないことがある
- 当たり判定は「受けた側」が決める（`www/index.html` の「ネット対戦」の部分）
- 途中でやめる：画面上の「≡ メニュー」か Pキー

## ファイル
- `www/index.html`：ゲーム本体（3D版、three.js 使用）
- `www/vendor/three.min.js`：three.js 0.149.0
- `www/vendor/peerjs.min.js`：PeerJS 1.5.4（ネット対戦用）
- `www/look-test.html`：見た目の試作（ゲーム本体とは別ページ。新しいキャラとエフェクトを試して、コマ数を測る。three.js 0.187.0 = `www/vendor/three.module.min.js`）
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
