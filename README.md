# チョーク決闘（CHALK DUEL）

黒板の中で戦う1対1のアクションゲーム。先に3本とった方の勝ち。

## 遊び方（3D版）
- 移動：WASD　カメラ：マウス（画面をクリックするとマウス操作モード、Escで解除）／トラックパッド二本指スワイプ（ピンチで寄る・引く）
- 攻撃：左クリック（連打で3連コンボ）。空中で押すと相手を自動で狙うチョーク弾
- ジャンプ：Space。空中でもう一回押すと大ジャンプ（チョーク1、着地でまわりにダメージ）
- ステップ：Shift（チョーク1、一瞬むてき。方向を入れていないと相手から真後ろに下がる）
- チョーク（v0.14b）：10マスまで、2.8秒で1マスたまる。チョーク砲・シールド・とげ山 2／いなずま 3／バツ斬り 4。自分のチョークは画面の下に出る。相手のチョークは見えない
- 1ラウンド60秒、残り30秒は2倍、残り10秒と延長は3倍でたまる。時間切れはHPの多い方、同じなら15秒の延長（先に当てた方の勝ち）。2本先取
- Qを押しながらマウスを動かして線を描く（右ドラッグでも可、気を半分使う）：まっすぐ＝チョーク砲、まる＝シールド（弾をはね返す）、V＝とげ山（地面のわな）、ジグザグ＝いなずま、一筆でバツ＝バツ斬り（いなずまとバツ斬りは近いほど当たりやすい）
- スマホ：左でスティック、右でカメラ（二本指でも回る・ピンチで寄る・引く）、タップで攻撃、ボタンでジャンプ・ダッシュ・ため・描く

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
- `www/legacy-2d.html`：最初に作った2D版（参考用）

## プレイログを取りながら遊ぶ
```
npm run play:log     # http://127.0.0.1:8787 を開いて遊ぶ（Ctrl+C で止める）
npm run log:report   # いちばん新しいセッションの要点を表示
```
ログは `logs/<日時>_<セッションID>/` に保存される（Git には入らない）。
`index.html` を直接開いたときは F9 でログをダウンロードできる。
何を取っているかは [docs/logging-design.md](docs/logging-design.md)。

公開版（claude.ai の Artifact）: https://claude.ai/artifact/J4tcsnrX3i2dSaTvNivCeL
ここで遊んだログは Artifact の db に保存される（持ち主・編集者のみ）。ページは `node tools/build-artifact.mjs` で作る。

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
