# チョーク決闘（CHALK DUEL）

黒板の中で戦う1対1のアクションゲーム。先に3本とった方の勝ち。

## 遊び方
- タップ / クリック：チョーク斬り（連打で3連コンボ）
- 線を描く（気を半分使う）：まっすぐ＝チョーク弾、まる＝シールド（弾をはね返す）、ジグザグ＝いなずま
- 移動：WASD・矢印キー、または画面左下をドラッグ（スマホはスワイプ）
- ダッシュ：K / Shift / 画面の「ダッシュ」ボタン（一瞬むてき）
- ため：L 長押し / 画面の「ため」ボタン長押し（気がたまる）

## PCで遊ぶ
`www/index.html` をブラウザで開くだけ。

## iPhoneアプリにする（Mac + Xcode が必要）
```
npm install
npx cap add ios
npx cap sync ios
npx cap open ios   # Xcodeが開くので、実機かシミュレータで実行
```
App Store 提出には Apple Developer Program（年 12,980円前後）への登録と、
`capacitor.config.json` の `appId` を自分のもの（例: com.あなたの名前.chalkduel）に変えることが必要。
