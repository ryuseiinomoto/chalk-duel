# チョーク決闘（CHALK DUEL）

黒板の中で戦う1対1のアクションゲーム。先に3本とった方の勝ち。

## 遊び方（3D版）
- 移動：WASD　カメラ：マウス（画面をクリックするとマウス操作モード、Escで解除）／トラックパッド二本指スワイプ（ピンチで寄る・引く）
- 攻撃：左クリック（連打で3連コンボ）。空中で押すと相手を自動で狙うチョーク弾
- ジャンプ：Space。空中でもう一回押すと大ジャンプ（気を20使う、着地でまわりにダメージ）
- ダッシュ：Shift（一瞬むてき）　ため：E 長押し（気がたまる）
- Qを押しながらマウスを動かして線を描く（右ドラッグでも可、気を半分使う）：まっすぐ＝チョーク砲、まる＝シールド（弾をはね返す）、ジグザグ＝いなずま
- キャラ選択（v0.12.6）：タイトルで「剣士（近距離）」か「弓使い（遠距離）」を選ぶ。弓使いは地上の攻撃が矢になり、近づかれると弱く、体力は少なめ。スキンとは別に選べて、ネット対戦では相手にも伝わる。くわしい数値は docs/ranged-character-spec.md（Unity で作り直すときの設計書）
- 瞬閃（v0.12.7・剣士だけ）：R（スマホは「瞬閃」ボタン）で、一瞬で相手の後ろまで移って通り道を斬る（10ダメージ）。3回までためておけて続けて出せる（間は0.18秒）、1.2秒で1回分もどる。気は使わへん。相手が9mより遠いときは、向いてる方へ6m移るだけ。残り回数は気のバーの横のひし形。CPU の剣士も使う。ネット対戦では相手の画面にも跡が出て、当たったかは受けた側が決める
- マップ選択（v0.13.0）：タイトルの「マップ」で「黒板」（今までの丸い闘技場）か「夜の街」（建物を盾にできる広い戦場。車や自販機にはジャンプで乗れる）を選ぶ。ネット対戦は部屋を作った人のマップになる。配置の数字は `www/maps.js`、説明は docs/city-map-design.md（Unity で作り直すときの設計書）
- 剣士の強化（v0.13.1）：振りはじめに前から来た矢・チョーク弾を斬り落とせる。斬りの届く距離が少し長い。ネット対戦で斬りが当たりにくかったのを直した
- エイム補助（v0.12.4）：相手が離れているとき、カメラが相手を少し追って画面に入れる（ロックオンではない）。自分でカメラを回している間は止まる。タイトルの下とメニューの「エイム補助」ボタンで ON／OFF（最初は ON）
- スマホ：左下でスティック、右下でカメラ、タップで攻撃、ボタンで攻撃・ジャンプ・ダッシュ・ため。画面の上のほう（点線より上）に指で線を描くと技が出る

## 友達とネット対戦
**試作版（v0.14ルール＋エイム補助）** は https://ryuseiinomoto.github.io/chalk-duel/proto/ で遊べる（`proto/` フォルダ。`proto/extended-prototype` ブランチの `www/` を写したもの）。
- 部屋はいつもの版とは別（部屋コードが同じでも、いつもの版の人とはつながらない）。友達にも `/proto/` のURLを開いてもらう
- 試作版を更新したら、`proto/extended-prototype` の `www/index.html`・`playlog.js`・`vendor/` を `proto/` に写し直し、部屋の名前 `chalkduel-v1-`／`BroadcastChannel('chalkduel-'` を `chalkduel-proto-` に変える

**ryuya 版（間合いを取っても攻撃できる）** は https://ryuseiinomoto.github.io/chalk-duel/ryuya/ で遊べる（`ryuya/` フォルダ。`ryuya/ranged-attack` ブランチの `www/` を写したもの）。
- 近いと斬る（届く距離 3.0m）、離れていると攻撃で「斬撃波」が飛ぶ（6ダメージ、シールドではね返せる、ダッシュでよけられる）
- 部屋はいつもの版・試作版とは別（`chalkduel-ryuya-`）。友達にも `/ryuya/` のURLを開いてもらう
- 更新したら、`ryuya/ranged-attack` の `www/index.html`・`playlog.js`・`vendor/`・`models/` を `ryuya/` に写し直す

Web版 https://ryuseiinomoto.github.io/chalk-duel/www/ を2人とも開く（一番上の公開URLは Unity版になった。下の「公開ページ」）。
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

## キャラクター（3Dモデル）

最初は全員チョーク人形です。タイトル画面の「スキン」で「ねこ耳パーカー」を選ぶと、自分のキャラが VRM の3Dモデルになります（[vrm-stage](https://github.com/ryuseiinomoto/vrm-stage) の「廃墟の街」の見た目を、対戦用に組み直したもの）。選んだスキンは覚えていて、ネット対戦では相手の画面にも出ます（2人とも選んだら、相手は色ちがい）。モデルは選んだときに初めて読み込みます。

「墨（笠の浪人）」を選んだら、浅くて前後に長い墨色の笠・墨色の羽織と袴・刀の姿になるで（帯の色は黄／ピンクのプレイヤー色）。見た目だけやから、動き・当たり・技はチョーク人形と同じや。黒板の上で見えやすいように、ふち線は白にしてる。ネット対戦では相手の画面にも出るで（相手が古い版やったら、相手の画面ではチョーク人形のまま）。

| 場所 | 内容 |
|---|---|
| `www/models/girl.vrm` | モデル本体（スマホ向けに絵を小さくしたもの） |
| `avatar-src/avatar.js` | 読み込み、色、小物、動き（立ち・走り・ジャンプ・ダッシュ・ため・斬り・のけぞり） |
| `avatar-src/outfit.js` | パーカーと厚底ぐつ（vrm-stage から持ってきたもの） |
| `www/vendor/avatar.bundle.js` | 上の2つと three-vrm を1つにまとめたもの。ゲームはこれを読み込む |

- `avatar-src/` を直したら `npm install` のあと `npm run build:avatar` でまとめ直す
- モデルを差し替えるとき: `python3 tools/optimize-vrm.py 元のファイル.vrm www/models/girl.vrm`
- モデルが読み込めなかったときは、自動でチョーク人形のまま遊べる

### クレジット

- モデル: `VRM1_Constraint_Twist_Sample` (c) 2022 pixiv Inc.、[VRM Public License 1.0](https://vrm.dev/licenses/1.0/)。配布元は [vrm-c/vrm-specification](https://github.com/vrm-c/vrm-specification/tree/master/samples/VRM1_Constraint_Twist_Sample)。髪と目の色を変え、絵を小さくして使っています。
- [@pixiv/three-vrm](https://github.com/pixiv/three-vrm)（MIT）、[three.js](https://threejs.org/)（MIT）

## 公開ページ（Unity版）

https://ryuseiinomoto.github.io/chalk-duel/ は、Unity版（[ryuseiinomoto/chalk-duel-unity](https://github.com/ryuseiinomoto/chalk-duel-unity)）をブラウザ用（WebGL）にビルドしたもの。CPU戦だけ（ネット対戦は Web版の `www/` にある）。

- 一番上の `index.html`：公開ページ。`unity/Build/` を読みこむ。スマホでページがずれへんようにピン留めし、縦持ちのあいだは「横にしてな」を出す（Android はさわると全画面・横向き）
- `unity/Build/`・`unity/StreamingAssets/`：Unity が作ったもの（手で直さない）
- 更新のしかた：chalk-duel-unity で `Unity -batchmode -nographics -quit -projectPath . -buildTarget WebGL -executeMethod ChalkDuel.EditorTools.BuildApp.WebGL`（Unity 6000.3.29f1 に WebGL モジュールがいる）→ できた `Builds/WebGL/Build/` と `StreamingAssets/` を `unity/` に写す。gzip＋Decompression Fallback で作るので、GitHub Pages のままで読める
- 今のビルド：chalk-duel-unity `da29e14`（dev `85e8132`＝オープニング入り＋ブラウザ用の直し）

## 確認のしかた（PR を出す前）

```
git fetch origin
node tools/check.mjs        # npm run check でも同じ
```

origin/main と分かれたところからの差分を見て、JS の構文・HTML 内の script の構文・差分の書式（衝突マーカー・行末の空白）・`GAME_VERSION` の上げ忘れを確かめ、PR に貼れる表を出します。結果は `logs/checks/` にも残ります（git には入りません）。

PR には、この表と「手で確かめたこと」（ブラウザ・ネット対戦・スマホ実機・Unity のどこまで見たか）を必ず書きます。決まりは [`.claude/rules/checks-and-pr.md`](.claude/rules/checks-and-pr.md)、本文の形は [`.github/pull_request_template.md`](.github/pull_request_template.md) です。
