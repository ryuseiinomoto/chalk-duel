# プレイログ設計書（v0.7 → v0.12）

チョーク決闘を実際に遊んだときの記録を、取れるかぎり細かく残すための設計。
目的は「どこで負けたか・何が出しにくいか・どこが重いか」を、あとからデータで確かめられるようにすること。

## 1. いまあるログ（v0.6）と、その問題

`www/index.html` の「プレイ記録（改善用データ）」が、1試合ごとのまとめを `T` に作っている。

| 中身 | 例 |
| --- | --- |
| 試合の情報 | matchId、開始時刻、難易度、画面サイズ、UA |
| ラウンドごとの集計 | 勝者、秒数、何でKOされたか、残りHP、与ダメ・被ダメ、攻撃回数・命中、ダッシュ・ジャンプ回数、技の回数と命中、ため秒数、ガード・はね返し、最低FPS、重いフレームの割合 |
| 線を描いた結果 | まっすぐ/まる/ジグザグ/失敗/気不足 の回数、失敗した線の形（最大20本） |
| 入力のくせ | マウスロック中の移動回数、ドラッグでのカメラ回数、WASD回数 |
| エラー | 最大10件 |

問題点:

1. **保存先が claude.ai の Artifact 用DB（`window.claude.use('db')`）だけ。** このPCでファイルを開いて遊ぶと `db` が無いので、**何も保存されない**。
2. 集計しか無いので「いつ・どこで・どういう流れで」が分からない（時系列が無い）。
3. CPU が何を考えて動いたかが残らない。
4. 重さは最低FPSだけで、原因（描画数・粒の数・メモリ）が分からない。

## 2. 方針

- **いまの `T`（試合まとめ）はそのまま残して拡張する。** 項目は消さない・意味を変えない。Artifact DB への保存も今まで通り続ける。
- その上に **時系列のイベントログ** と **定期的な状態の記録（スナップショット）** を足す。
- 保存は **このPCの中だけ**。小さなローカルサーバー（Node、追加インストール不要）が受け取り、`logs/` にファイルとして書く。外部には送らない。
- サーバーなしで `index.html` を直接開いた場合も、メモリに貯めておき **F9 キーで JSONL をダウンロード** できるようにする。
- ゲームの動き・重さに影響させない（1フレームの追加処理は数十マイクロ秒以内、まとめて2秒おきに送信）。

## 3. 全体の構成

```
ブラウザ（index.html）
  ├─ ゲーム本体：要所で L('種類', {...}) を呼ぶ
  └─ www/playlog.js：時刻をつけてバッファに貯め、2秒おきに POST
           │  fetch('/api/log', keepalive)／閉じるときは sendBeacon
           ▼
tools/log-server.mjs（127.0.0.1:8787）
  ├─ www/ をそのまま配信（ゲームはここから開く）
  └─ 受け取った行を logs/<日時>_<sessionId>/ に追記
           ├─ events.jsonl   … 全イベント（1行1件）
           ├─ summary-<matchId>.json … 試合まとめ（既存の T を拡張したもの）
           └─ session.json   … 環境情報と最終の集計
tools/log-report.mjs … 1セッション分を読んで要点を表示
```

## 4. 1行の形（events.jsonl）

```json
{"t":12345.6,"f":812,"sid":"mabc12","mid":"mabd34","r":2,"type":"damage", ...そのイベントの中身}
```

| キー | 意味 |
| --- | --- |
| `t` | セッション開始からのミリ秒（`performance.now()` 基準、小数1桁） |
| `f` | フレーム番号 |
| `sid` | セッションID（ページを開くたびに新しい） |
| `mid` | 試合ID（既存の `T.matchId` と同じ。試合外は null） |
| `r` | ラウンド番号（試合外は null） |
| `type` | イベントの種類（下の表） |

## 5. 取るもの

### 5.1 セッション・画面

| type | いつ | 中身 |
| --- | --- | --- |
| `session_start` | ページを開いた | ゲーム版、UA、OS、言語、タイムゾーン、画面と窓の大きさ、DPR、タッチの有無、CPUコア数、メモリ量、GPU名（WebGL）、three.js の版、保存方法（server/memory） |
| `screen` | 画面が変わった | `title` / `play` / `result` |
| `visibility` | タブを隠した・戻した | hidden |
| `focus` | 窓のフォーカス | focus / blur |
| `pointer_lock` | マウスロックの開始・解除 | locked |
| `resize` | 窓の大きさが変わった | w, h, dpr |
| `error` | JSエラー、Promise の失敗 | message, 場所 |
| `session_end` | ページを閉じる | 合計時間、送った件数 |

### 5.2 試合の流れ

| type | 中身 |
| --- | --- |
| `match_start` | 難易度、matchId |
| `round_start` | ラウンド番号、スコア |
| `round_end` | 勝者、秒数、KOの原因、残りHP |
| `match_end` | 結果、スコア、試合時間 |
| `match_summary` | 既存の `T` まるごと（ラウンド終了・試合終了・途中離脱のたび） |

### 5.3 入力（生のデータ）

| type | 中身 |
| --- | --- |
| `key` | down/up、`code`、up のときは押していた時間 |
| `pointer` | down/up/cancel、マウス/タッチ、ボタン、画面座標、ロック中か |
| `wheel` | トラックパッド二本指・ピンチ。フレームごとにまとめて dx, dy, 回数, ピンチか |
| マウス移動 | 件数が多すぎるので、スナップショットに「前回からの合計移動量」として入れる |

### 5.4 プレイヤー・CPU の行動

どちらも `who`（`player` / `cpu`）つき。

| type | 中身 |
| --- | --- |
| `jump` / `big_jump` | 位置、残りの気 |
| `land` | 大ジャンプの着地か、着地ダメージが当たったか |
| `dash` | 方向、位置 |
| `attack` | コンボ何段目、相手との距離・角度、当たったか |
| `air_shot` | 空中チョーク弾を撃った |
| `charge` | ため開始/終了、ためた秒数、増えた気 |
| `cast` | 技（line/circle/zigzag）、使う前の気 |
| `stroke` | 線を描いた結果：認識結果、点の数、長さ、描いた時間、**点の座標すべて（時刻つき）**、出たか/失敗/気不足/タップ扱い |
| `damage` | 誰から誰へ、量、種類（slash/air/land/line/zigzag）、残りHP |
| `damage_blocked` | シールド・むてき・ダッシュでふせいだ（理由つき） |
| `reflect` | シールドで弾をはね返した |
| `bullet_end` | 弾が消えた理由（hit/ground/out/expired） |
| `bolt_strike` | いなずまが落ちた、当たったか |
| `bolt_aim` | いなずまを出したときの、ねらいのずれ（`off` m）と落ちるまでの時間（`delay` 秒）。遠いほど大きい（v0.14b） |
| `wave_end` | バツ斬りが終わった。`went`（進んだ距離）、`dmg`、`end`：hit／shield／faded（消えた）／out（場外）（v0.14b） |
| `spike_step` | とげ山をふんだ。`hit`：ダメージが入ったか（v0.14b） |
| `ko` | KOされた側、原因 |

### 5.5 CPU の考え

| type | 中身 |
| --- | --- |
| `ai` | 選んだ行動の名前（`threat-shield` `threat-jump` `threat-dash` `bolt-dodge` `air-attack` `cast-line` `cast-zigzag` `charge` `approach` `close-attack` `back-off` `strafe`）、相手との距離、気 |

同じ行動が続くときは記録しない（変わったときと、技・攻撃を出したときだけ）。

### 5.5b ネット対戦（v0.12〜、main の PeerJS 対戦に合わせて追加）

| type | 中身 |
| --- | --- |
| `net` | main の `netEvent` と同じできごと（connected / lost / status / peer-error / signal-disconnected など）。main の「ログをコピー」の `netEvents` と同じ中身がここにも流れる |
| `ping` | 2秒おきの往復の遅れ（ms） |
| `hit_confirmed` | 自分の攻撃が相手に当たったと、相手側から届いた知らせ（オンラインでは当たり判定は受けた側が決めるため） |
| `ko`（`by: "remote"`） | 相手側で KO が決まった知らせ |
| `menu` | メニューを開いた・閉じた・試合をやめた |

オンラインでは相手は人なので、`who` は `cpu` ではなく `opponent` になる。`match_start` に `online` と `role`（host/guest）が入る。スナップショットには `online` `paused` `pingMs` が入る。

main 側のログ（localStorage の最新30試合・「ログをコピー」ボタン）はそのまま残している。試合まとめ `T` は main の `T.net`（遅れ・取りこぼし）とこちらの追加項目の両方を持つ。

### 5.5c スマホの二本指（v0.13〜）

| type | 中身 |
| --- | --- |
| `touch_gesture` | 二本指操作の開始・終了。`from`：`camera`（視界の指に2本目を足した）／`together`（スティック側とほぼ同時に2本置いた）。終了時は長さ（ms）、真ん中の移動量、ズームの倍率、終わったときのカメラ距離 |

スナップショットの `input` に `touches`（画面に触れている指の数）と `twoFinger`（二本指操作中か）が入る。試合まとめ `T.input` に `twoFingerCam`（回数）と `twoFingerPinch`（ピンチした回数）が入る。

### 5.5d チョークのコスト（v0.14a〜）

| type | 中身 |
| --- | --- |
| `pips` | チョークの出入り。`op`：`spend`（`what` に step/bigJump/line/circle/vee/zigzag/cross、`n` に払った量、`before`）／`cap`（10マスで満タンになった） |
| `overflow` | ラウンドの終わりに、満タンで止まっていた秒数（両者） |
| `round_phase` | `x2`（残り30秒・2倍タイム）／`x3`（残り10秒・3倍タイム）／`overtime`（延長）／`redo`（延長でも決まらずやり直し） |

`round_end` に `overtime` と `overflowSec`、`koBy` に `time`（時間切れ）や `sudden-<種類>`（延長で先に当てた）が入る。チョークは 0〜10 なので、ログの `ki` は小数2桁で残す。

### 5.5e 近い間合いのじゃんけん（v0.14c〜、ブランチ2）

| type | 中身 |
| --- | --- |
| `act` | 近い間合いの手。`k`：`slash`（斬る）／`guard`（受け）／`erase`（消す）／`chase`（追い斬り）／`finisher`（決め）。`ph`：`start`／`hit`／`whiff`（空ぶり）／`cancel`（消すの取り消し）／`release`（受けを離した。`ms` と `early`＝はじきの0.2秒以内か）／`break`（受けが割れた）。`stage`（斬るの段）、`dist`、`oppAct`（そのときの相手の手）、消すは `res`（`grab`／`break`／`breakShield`／`whiff`／`dodged-step`／`dodged-jump`） |
| `rps` | 読み勝ち・あいこ。`win`／`lose`（あいこは null）、`rule`：`parry`（はじき）／`break`・`breakShield`（くずし）／`interrupt`・`crushDraw`（つぶし）／`jump`（見切り）／`punish`（すき刺し）／`land`・`landShield`（大ジャンプのくずし）／`clash`（カキン）。`dmg`、`gain`（勝った側が得たマス。1ラウンド4マスまで）、`dist`、両者の `ki` |

- `pips` の `what` に `guardHold`（受けを押し続けて減った）・`guardChip`（受けで砲を受けて削られた）・`finisher`、`op` に `gain`（読み勝ちで+0.5）が増えた。
- `damage` の `kind` に `rps`・`chase`・`finisher`・`erase`、受けで砲を受けたときは `guarded: true`。`damage_blocked` の `reason` に `guard`。
- `ai` に `oppAct` と、`act` の `erase`・`guard`。CPU のタグに `finisher`／`chase`／`see-erase`／`punish`／`erase-guard`／`close-slash`／`close-guard`／`close-erase`。
- ラウンドの集計（`player`・`cpu`）に `guards`・`erases`・`rpsWins`・`rpsLosses`・`rpsBy`（ルールごとの回数）・`closeHits`。`snap` の各人に `act`・`lag`・`kuzure`・`chase`。
- 入力の数（`T.input`）に `guardKey`・`guardMouse`・`guardBtn`・`eraseKey`・`eraseBtn`。`stroke` の `src` から `right-drag` はなくなった（右クリックは受け）。

### 5.5f ルールの切りかえ（v0.14d〜）

タイトルで「v0.14ルール（チョーク＋じゃんけん）」と「クラシック（v0.12）」を選べる。

| type | 中身 |
| --- | --- |
| `rules` | ルールを変えた・読み込んだ。`rules`：`v14`／`classic`、`saved`（自分で選んで覚えたか。ネット対戦で相手のルールに合わせたときは false） |

- `match_start` と試合の記録（`T`）に `rules` が入る。ログを読むときは、まずこれで分ける。
- クラシックの試合は v0.12 と同じ形：`ki` は 0〜100、`charge`（ため）が出る、`stroke` の `src` に `right-drag` が戻る、`act`・`rps`・時計の `round_phase` は出ない。
- ネット対戦は部屋を作った側のルールで遊ぶ（`start` のメッセージに `rules` が入る）。

### 5.6 状態のスナップショット（`snap`、試合中のみ。ログサーバーでは0.1秒おき、それ以外は0.5秒おき）

| 中身 |
| --- |
| 両者の位置・速度・向き、HP、気、地上か、ため中か、シールド・ひるみ・むてき・ダッシュの残り時間、コンボ段 |
| 二人の距離、相手が画面に映っているか |
| カメラの向き（yaw/pitch）と距離 |
| 時間の流れ（スロー中か）、ヒットストップ |
| プレイヤーの入力：移動方向、押しているキー、線を描いている途中か、マウス移動量の合計、二本指の移動量の合計 |
| 画面上の弾・いなずま・粒の数 |
| その0.1秒のフレーム時間（平均・最大）と重いフレーム（25ms超）の数 |

### 5.7 重さ（`perf`、5秒おき）

フレーム時間の分布（〜8 / 〜17 / 〜25 / 〜33 / 〜50 / 50ms超）、描画コール数、三角形数、ジオメトリ・テクスチャ数、JSメモリ（取れるブラウザのみ）。

## 6. 既存の `T` への追加（後方互換）

| 追加する項目 | 中身 |
| --- | --- |
| `version` | `0.7-3d` に更新 |
| `sessionId` | events.jsonl と結びつけるため |
| `device.gpu`, `device.cores`, `device.mem` | 環境 |
| `input.wheelCam`, `input.pinchZoom` | 二本指での視界操作の回数 |
| `rounds[].player.maxCombo`, `rounds[].cpu.maxCombo` | そのラウンドで当てた一番長いコンボ |
| `rounds[].strokes` | そのラウンドで描いた線の結果ごとの数 |
| `durationSec` | 試合の長さ |

`T` が保存されるたび（ラウンド終了・試合終了・途中離脱）に、同じ中身を `match_summary` として events.jsonl にも流し、サーバーが `summary-<matchId>.json` に書き出す。

既存の項目は名前も意味も変えない。

## 7. 送信と保存

- バッファが 300 件か 2 秒たったら、まとめて `POST /api/log`（本文は JSONL）。
- ページを閉じる・隠すときは `navigator.sendBeacon` で残りを送る。
- サーバーにつながらないとき（`file://` で開いた等）は送らずにメモリに貯める（上限 20 万件、超えたら古いスナップショットから捨てる）。**F9** でその時点までを `chalk-duel-log-<sessionId>.jsonl` としてダウンロード。
- **claude.ai の Artifact として開いたとき**（公開URL）は、Artifact の db に保存する。
  - `playlog_sessions/<sid>`：版・環境・件数。`playlog_sessions/<sid>/chunks/<連番>`：events.jsonl と同じ行を約10秒ごと（1件 ≦ 約120KB）にまとめたもの。
  - 既存の試合まとめも今まで通り `playlogs/<matchId>` に保存される。
  - db に書けるのは持ち主と編集者（Contributor 以上）だけ。見るだけの人はプレイできるが、ログは保存されない（その場合もメモリに残り F9 で保存できる）。ログを読めるのも Contributor 以上だけ。
  - 1つの Artifact の db は最大 25,000 件。容量いっぱいになったら保存を止めてメモリに切り替える（`log_store_error` を記録）。
  - 手元で読むときは、db を書き出して `tools/import-artifact-logs.mjs` で events.jsonl に戻し、`npm run log:report <フォルダ>` で見る。
- Artifact 用のページは `node tools/build-artifact.mjs` で `www/index.html` から作る（中身は同じ）。
- サーバーは `127.0.0.1` だけで待ち受ける（同じPCからしか届かない）。1回の受け取りは 5MB まで。`sessionId` は英数字だけ通す（変なファイル名を作らせない）。
- `logs/` は `.gitignore` に入れて、Git に混ざらないようにする。

## 8. 量の見積もり

スナップショットが 1件 約0.6KB × 10回/秒 ≒ 6KB/秒。3分の試合で約1MB、イベントを足しても 1.5MB 程度。

## 9. 使い方

```bash
npm run play:log        # サーバーを起動 → http://127.0.0.1:8787 を開いて遊ぶ
npm run log:report      # いちばん新しいセッションの要点を表示
```

## 10. やらないこと

- 外部サーバーへの送信、個人を特定する情報（名前・メールなど）の記録。
- 画面の録画（ファイルが大きすぎる。必要なら別途）。
- ゲームのルールや強さの変更（ログを取るためのフックだけ入れる）。

## 追記（v0.12 のレビューで直したこと）
- スナップショットは、ローカルのログサーバー（`npm run play:log`）のときだけ0.1秒おき。Artifact の db やメモリに貯めるときは0.5秒おきに間引く
- 入力欄（部屋コードなど）に打っている間のキーは記録しない
- `?log=0` を付けて開くと、詳しいログを取らない
- オンラインでは `attack.hit` は `null`（当たりは相手側が決めるため）。当たった数は `hit_confirmed` で数える
- ふつうのマウスのホイールは `T.input.wheelZoom` に数える（視界は回さず、寄る/引くだけ）
