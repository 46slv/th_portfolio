# Design Decisions

## 2026-11-23: pseudo-particle最奥層とlayered overlay modelを採用する

### Decision

TH Portfolioのvisual stackを以下の順で扱う。

```text
pseudo particles
→ Lissajous particles
→ Graph axes / labels
→ Work Points
→ preview / selected marks
→ overlay / drawer UI
```

pseudo particlesは常時存在する環境粒子で、将来実装では `random drift + audio-reactive displacement` を合算して動かす。audio-reactive成分はoverall levelだけでなく、可能ならfrequency band別energyへ倍率を掛けて細かい反応差を作る。

Visual mockでは静止particleでよい。

Point / Graphまでをmain interfaceとし、Audio / Archive / Filter-Sort / detail等はその上へ重なるoverlay UIとして扱う。overlay表示中はmain interfaceを少し暗く・ぼかし、前後関係を明確にする。Graph自体の位置・大きさは変えない。

Sort / Filterの最終配置は未決定のまま保持し、現在のmock位置を確定仕様へ昇格させない。

### Reason

画面全体の情報量を増やしつつ、Lissajous・Graph・Work Pointの主従を保ち、操作面を同じ空間上のレイヤーとして扱うため。

---

## 2026-11-23: 閉状態を先に確定し、Graph四隅マークを廃止する

### Decision

次のvisual passはopen drawer / expanded Wheelを設計せず、完全なclosed stateだけを先に確定する。

- Graph四隅のL字マークは使用しない
- Audio / Workは閉状態ではedge micro-terminalのみ
- Archiveは右下に置き、閉状態でも将来の90° Wheelを連想できるsmall quarter-ring + tick terminalにする
- genericな「点 + 横線」だけのWheel iconは採用しない
- closed stateがvisual acceptanceされるまでopen stateを正本化しない

### Reason

open/closed両方を同時に設計すると主役である中央Graphの余白・視覚重量が安定せず、以前のdashboard的構成へ戻りやすいため。

---

## 2026-11-23: Archive Wheelを右下90°arc + radial labelsへ訂正する

### Decision

- Archive Wheelは右下に配置する
- 表示する円は90°のquarter arcのみ
- 円中心は画面外または右下端近傍
- 画面内にはその円のupper-left quadrantだけが侵入する
- 作品ラベルのベースラインは半径方向
- したがって文字列は円周/接線に対して垂直
- 円周方向へ文字を沿わせない
- selected/focus位置を固定し、作品ラベル側がarc上を移動する

### Supersession

同日途中案の「左下Wheel」は撤回し、旧扱いとする。過去の右側大円盤/半円panelも引き続きlegacyであり、現在有効なのは右下quarter-arcだけ。

---

## 2026-11-23: Archive Wheel閉状態をtick-only quarter arcにする

### Decision

Archive Wheelの閉状態は、右下のquarter-circleに沿う**tick列だけ**で表現する。

- closed時はring / circle outlineを常設しない
- arc中央付近のtickを最も明瞭にする
- 両端へ行くほどopacityを下げ、blurを増やす
- genericな丸ボタンや単独アイコンにはしない
- open時は同じorigin / radial grammarから90° Wheelへ拡張し、別パネルの出現に見せない

### Reason

閉状態でもWheelのradial navigationを予告しつつ、画面端の情報量を抑え、referenceの「弧状のtickが浮いている」印象を保つため。

---

## 2026-11-23: Graph-centered UIを現行レイアウト正本とし、矛盾する旧仕様をlegacy化する

### Background

複数回のvisual spikeで、旧「Map + persistent side HUD + right Archive Wheel」構成と、新しい画面中心の意図が混在し、Agentがdashboard的なレイアウトへ回帰した。

### Decision

`docs/spec/TH_PORTFOLIO_GRAPH_CENTERED_UI_SPEC.md` をUI / layout / visual interactionの現行正本とする。

- 中央Graphをサイトの主役とする
- Graphはviewport中央、1:1の等方スケール
- stereo Lissajousは強い連続線ではなくparticle fieldとして描く
- Graph以外の主要UIはdrawer / overlay化し、Graphを押し動かさない
- Audio controlsは左drawer
- Archive Wheelは右下、表示は90° quarter arcのみ
- Tag / Yearは別概念として維持し、配置は当面top overlayを試すが未確定
- Work detailはoverlay drawerへ移し、near-point表示はmicro previewに限定可能

### Supersession

このDecisionおよびcanonical specと矛盾する古いUI/layout記述はlegacyとして扱う。

特に以下は旧仕様:

- boxed Works Map
- right persistent Audio HUD
- right-side Archive Wheel
- full/half circular Wheel panel
- multi-row filter button grid
- strong continuous Lissajous line as the visual center
- Map hover → persistent selectedWorkId

非矛盾なdata/audio/input technical factsは引き続き有効。

### Impact

今後のAgent handoffは古い仕様を合成せず、canonical graph-centered specを先に読む。実装はdesktop visual structureを先に成立させ、その後に追加HUD density / motionを判断する。

---


## 2026-07-16: HUD波形とWorks Mapリサージュを同じ音声解析経路から描画する

### Background

音量レベルバーがCSS scaleの競合で見えなくなっていた。また、Works Mapには音響と地図を直接結びつける視覚表示がなかった。

### Options

- 音量バーだけを復旧する。
- モノラル波形をHUDと地図の両方へ表示する。
- HUDはミックス波形、地図はステレオraw-XYリサージュとして役割を分ける。

### Decision

Gain後段のAnalyserNodeからHUD波形を取得し、ChannelSplitter後段の左右AnalyserNodeから地図リサージュを描画する。リサージュはL=X、R=Y、Canvas Y反転、回転なしとする。

### Reason

HUDでは時間変化を読みやすくし、地図では左右の位相と広がりを視覚化できる。既存の24fpsメーターループを共有すれば、追加の常時requestAnimationFrameを増やさずに済むため。

### Impact

音声開始中は2つのCanvasと音量バーが更新される。描画は最大24fps・最大512点で、地図Canvasはpointer-eventsを受け取らない。

### Rollback

不具合時はCanvas描画だけを停止し、音声グラフと音量バーを残す。raw-XYの軸定義は変更しない。

## 2026-07-16: 地図ポイントの常時浮遊を必須要件として維持する

### Background

性能改善時に、全ポイントの常時浮遊を装飾的な負荷として削除した。しかし正式仕様では、ゆっくり揺れる地図ポイントがサイトの視覚コンセプトとして定義されている。

### Options

- 常時浮遊を削除したままにする。
- 座標・選択用の外側ノード全体を従来どおり動かす。
- 外側ノードを静止させ、内側の小さなマーカーだけを動かす。

### Decision

全ポイントの常時浮遊を必須要件として復元する。外側ノードではなく16pxの内側マーカーだけを、CSS transformで約6秒周期に動かす。

### Reason

視覚要件を保ちながら、Tooltip位置、選択scale、フィルターtransformとの競合と再計算範囲を抑えられるため。

### Impact

ポイントは常時ゆっくり揺れ、ホバー・フォーカス中は停止する。`prefers-reduced-motion: reduce` の場合だけアクセシビリティを優先して停止する。

### Rollback

問題がある場合も常時浮遊自体は削除せず、移動量、周期、対象要素を調整する。

## 2026-07-16: Hover previewと永続選択を分離する

### Background

地図ホバーが `selectedWorkId` を更新し、地図とArchive Wheel双方の全項目を再計算していた。

### Options

- ホバー選択を維持し、処理だけ高速化する。
- ホバーは一時Tooltip、永続選択はArchive Wheel操作に限定する。

### Decision

ホバーは一時Tooltip表示だけにし、永続選択を変更しない。

### Reason

カーソル移動中の連続同期をなくし、WORKLOGに記録済みの操作ルールへ戻せるため。

### Impact

ホバーが軽くなり、Archive Wheelが意図せず回転しない。作品選択はWheelのクリック・キー・ドラッグ・ホイールで行う。

### Rollback

`WorksMap.astro` のpointer/focusイベントから `setSelectedWork()` を再導入する。ただし性能回帰を伴う。

## 2026-07-16: Tooltipを共有する

### Background

105作品それぞれがTooltipとサムネイルを保持し、初期DOMと画像デコードを増やしていた。

### Decision

地図内に1個の `SharedWorkTooltip` を置き、対象作品のdata属性から内容を差し替える。

### Reason

外観と情報量を保ったまま、Tooltip DOMと初期画像読み込みを大幅に減らせるため。

### Impact

サムネイルはホバー・フォーカス時に初めて読み込まれる。

### Rollback

各 `WorkNode` 内で個別Tooltipを描画する旧構造へ戻す。

## 2026-07-16: Archive Wheelは中央付近だけ更新する

### Background

入力イベントごとに全項目へblur・transform・opacityを書き込んでいた。

### Decision

中央前後4件だけ表示・更新し、blur filterを使用しない。入力更新は1フレーム1回へまとめる。

### Reason

操作感を維持しつつ、DOM書き込みとpaint範囲を作品総数から切り離せるため。

### Impact

遠方項目はvisibility hiddenとなり、中央へ近づいた時だけ表示される。

### Rollback

`renderRadius` と `layoutWheel()` の全件ループを旧方式へ戻す。

## 2026-07-16: 標準速度ではVisual Shiftを無効にする

### Background

再生速度1.0でも全画面filter文字列を毎フレーム更新していた。

### Decision

1.0ではfilterを解除する。速度変更中のみ最大15fpsで更新し、低モーション環境では静止表示にする。

### Reason

通常閲覧中の常時再合成をなくすため。

### Impact

標準速度では色が常時漂わない。速度変更時の演出は維持される。

### Rollback

常時requestAnimationFrameへ戻せるが、全画面再描画の再発を伴う。

## 2026-07-16: 色指定だけの行を空作品として扱う

### Background

Spreadsheet末尾の23行は作品情報が空でも `color=blue` のため取得結果に残っていた。

### Decision

title、artist、release、year、x、y、url、tagsのすべてが空なら描画しない。

### Reason

表示されない装飾列だけで作品項目を生成しないため。

### Impact

`Untitled / Unknown` の重複項目が消える。Spreadsheet列構造は変わらない。

### Rollback

`fetchWorks.ts` の `populatedRows` フィルターを削除する。

## 2026-12-21: Wheel開閉でPoint Map/背景を一切移動・拡大縮小しない

### Background

`db51aaf` でWheel開閉時の横パンはなくなったが、中央固定の対称ズーム1.08倍（Point Map/Graph/背景）が残っていた。オーナーは「Point Map、横ずれなくなったけど拡大されるよ」とこの拡大も不要と回答した。

### Decision

Wheelは単なるoverlayとし、開閉のどのフレームでも Point Map / Graph / 軸交点 / 点 / パーティクル / 背景レイヤーを移動も拡大縮小もしない（`translate: 0` / `scale: 1` 固定）。カメラ用の `--archive-camera-zoom` と `.wheel-expanded` のスケール変更を撤去し、Aの半円Wheel（右端の半円アーク）を静止地図の上に重ねる。不採用のB（全円オービットダイヤル、`?wheel=orbit`）は最終実装から削除した。

### Reason

Wheelは地図を見るための操作計器であり、開閉で地図の大きさや位置が変わると探索の座標感覚が失われるため。

### Impact

Wheel開閉時に対称ズームのアニメーションは行わない。検索・観測・配置の対象は静止した地図のまま。`tests/archive-wheel-camera.browser.cjs`、`tests/wheel-center-fixed.browser.cjs`、`tests/wheel-point.browser.cjs`、`tests/hud-final.browser.cjs` が各フレームで map/backdrop 不変・scale 1・translate 0 を検証する。仕様書 `docs/spec/TH_PORTFOLIO_GRAPH_CENTERED_UI_SPEC.md` §10.2 も同様に更新。

### Rollback

`archive-rebuild.css` の `.wheel-expanded` スケール規則と `--archive-camera-zoom` を戻し、対応テストを旧1.08倍期待へ戻す（ただし最新オーナー指示は不変固定）。

## 2026-12-21: HUD方向性はA（右端の半円アークWheel）を最終採用、Bは削除

### Background

HUDラフA/B（`46slv/th-portfolio-hud-20261221`）を比較し、オーナーは「A：右端の半円アークWheel（地図への被り最小）」を選択した。B（全円オービットダイヤル）は不採用となった。

### Decision

Aを最終実装として安定版 `fix/dsh-requirements-20261221` に統合する。A/B共通のHUD要素（細線単一ストロークのSVGアイコン＋極小キャプション、5系統の常設readout、即時hover/focus仮選択＋観測窓、Tag複数OR×Year単年AND、非該当作品のゴースト粒子、星屑1392粒子、シアン限定アクセント）は維持する。B専用の `?wheel=orbit` 切替、`wheel-orbit` / `data-wheel-shape="orbit"`、全円ダイヤルのSVG/CSS/描画、`orbitStationPose`、`insideOrbitRing`、orbit専用の入力分岐・テスト・ドキュメントは削除し、`?wheel=orbit` を付けてもAと同じ通常表示になる（隠しモードを残さない）。

### Reason

地図への被りが最小のAが探索の主役（Point Map）を保ち、HUDとしての目的に合うため。Bを残すと未採用の形状・分岐・テストが保守負債になるため。

### Impact

`ArchiveWheel.astro`、`wheelGeometry.ts`、`archiveWheelInput.ts`、`archive-rebuild.astro`、`wheel-desktop.css`、`wheel-portrait-dock.css`、`archive-hud.test.mjs`、`archive-wheel-input.test.mjs`、`hud-final.browser.cjs` を更新。HUDデザイントークンは `src/styles/archive/hud.css` に集約する。

### Rollback

`46slv/th-portfolio-hud-20261221` の `a7ae9d4` を参照し、B関連ファイルを復元する（履歴として保持）。

## 2026-12-22: `/archive-rebuild/` の再生停止/Pause を単一の全画面アーカイブフリーズへ統一する

### Background

同じ「再生停止」の意味を持つ2つの操作が別挙動になっていた。左下の四角い `[data-archive-stop]` は音声・アンビエント・年移動・背景・HUD メーターを止めるフリーズだったが、Setting 内の `#play-pause-btn` は `togglePlayback` による音声だけの Pause で、`PAUSED` という別状態を作り、視覚・時間は動き続け、左下の Stop とも同期しなかった。オーナー指摘（2026-12-22）: 「この再生停止、両方同じ意味なのに2つで挙動違うから直して。下の、フリーズするほうが正解だから、それをSettingにもいれて」。

### Decision

- `/archive-rebuild/`（`archive` フラグ有効）では、左下 `[data-archive-stop]` と Setting `#play-pause-btn` の両方が `src/lib/archiveClock.ts` の同じ `toggleArchiveFreeze()` → `archiveClock.setStopped()` 経路を呼ぶ。フリーズ本体は従来の左下 Stop の実装を単一の参照実装とし、Setting 用の第二実装を持たない。
- フリーズ中は `AudioContext` を現在サンプル位置で suspend（リセット/ジャンプなし）、経過時間・波形・Lissajous・アンビエント銀河・年移動・背景の明度/グレースケール・VisualShift・HUD/音声メーターを停止する。フィルター書き込みとフェーダー/レンジはゲートし、ナビゲーション/カード/描画パネル/Wheel は操作可能のまま。
- 状態表示は一箇所に同期する: 稼働時は左下 `Stop archive` / Setting `Pause` / HUD `LIVE`（または `MUTED`）/ `body.dataset.archiveAudio=playing`。フリーズ時は左下 `Resume archive`（アイコンも resume）/ Setting `Resume` / HUD `STOPPED`（両操作で同じ。このルートに音声だけの `PAUSED` 状態は作らない）/ `body.dataset.archiveAudio=stopped` / `data-archive-stopped` 付与 / `getAudioReadout().paused === true`。`#play-pause-btn` はフリーズ中も `disabled`・`aria-disabled` にせず再開操作を維持する。
- 再開はどちらの操作からでも同じ状態に戻り、経過時間はフリーズ位置から継続する。高速クリックや左右操作の交互入力は `setAudioSceneStopped()` の単一トランジションループで最終要求状態へ収束させ、`suspend()/resume()` を競合させない。起動中/失敗時の `Starting`（disabled）/`Retry`（Audio unavailable）は維持し、フリーズ中に完了した音声初期化は suspend のままにする。
- スコープは `/archive-rebuild/` のみ。legacy `/archive-trial/` は従来どおり `togglePlayback` による音声だけの Pause/Resume を維持する。

### Reason

同じ意味の操作が別状態・別表示・別時計を持つと、片方だけでは音声と視覚がずれ、どちらが正しい停止状態か利用者に判別できない。オーナーは左下のフリーズ挙動を正解と明示したため、経路・状態・ラベルを単一化する。

### Impact

- 変更: `src/lib/archiveClock.ts`、`src/components/audio/audioHudBrowser.ts`、`src/components/works/map/bootWorksMap.ts`、`src/components/effects/sceneVisuals.ts`、`src/lib/audio/audioEngine.ts`、`src/styles/archive-rebuild.css`（`play-pause-btn` の freeze 時 aria-disabled 対象から除外）。
- 回帰: `tests/archive-freeze-unify.browser.cjs`（新規: 両操作パリティ、相互再開、連打/交互、レガシー経路）、`tests/ambient-motion.browser.cjs`、`tests/archive-interactions.browser.cjs`、`tests/archive-scope-dots.browser.cjs`、`tests/archive-legibility.browser.cjs`、`tests/wheel-point.browser.cjs`、`tests/hud-final.browser.cjs` の旧・乖離前提アサーションを統一契約へ更新。`tests/archive-clock.test.mjs` と `tests/audio-startup.test.mjs` に単体回帰を追加。
- 仕様: `docs/spec/TH_PORTFOLIO_GRAPH_CENTERED_UI_SPEC.md` §4.4 / §6.2 / §9（音声時計段落を含む）/ §10 / §15.1、`docs/agent/EDITING-JA.md`、`.local/REPORT.md` を更新。
- 非変更: 左下アイコン形状、Setting ボタンの見た目、Wheel・ナビゲーション・カード操作、`/archive-trial/`、`main`、配信/Tailscale 設定。

### Rollback

`archiveHudBrowser` の archive 分岐を旧 `togglePlayback` 経路へ戻し、`bootWorksMap` の freeze 通知で `#play-pause-btn` を再び `aria-disabled` 対象に含め、`archiveClock.ts` の共有トグルを左下 Stop 専用に戻す。関連テストと仕様/Decision を旧「Stop = 全停止 / Pause = 音声のみ」へ戻す（ただしオーナー指示は統一を正とする）。

## 2026-12-22: Wheel A の半円を囲う可視の髪線リムを撤去する

### Background

オーナー指摘（2026-12-22、Wheel 展開のスクリーンショット添付）: 「この半円の、円を囲う線はいらないかな、なんか境界を意識させてくるものが嫌だ」。HUD A の再設計で意図的に追加した `.archive-wheel__arc-rim` の細い非発光の髪線リムが、半円の境界を可視化していた。

### Decision

- 半円を囲う可視の髪線リム（`.archive-wheel__arc-rim` の SVG `<path>` と CSS / forced-colors 規則）を完全に削除する。開いた状態の放射ラベルは境界線なしで浮かび、折りたたみ時は細いフェードティックのみで可視リムを持たない。
- 不可視ドラッグ/ホイール用の `[data-trial-track]` ヒットパス（`stroke="transparent"`、stroke-width 22 / モバイル 24）とティック `<line>`、半径・配置・回転/慣性・Prev/Next/Close・放射ラベル・選択強調・アクション行・静止地図・HUD A レイアウトは変更しない。
- ティック線の色トークンは `--hud-tick` として残し、リム専用で未使用になった `--hud-arc-rim` / `--hud-arc-rim-opacity` は削除する。

### Reason

境界線が半円の輪郭と境界を意識させ、浮遊する放射ラベルという意匠を損ねるため。オーナーがリムの削除を明示した。

### Impact

- 変更: `src/components/works/ArchiveWheel.astro`、`src/styles/archive/wheel-desktop.css`、`src/styles/archive/hud.css`、`tests/archive-wheel-camera.browser.cjs`、`tests/hud-final.browser.cjs`、仕様 `docs/spec/TH_PORTFOLIO_GRAPH_CENTERED_UI_SPEC.md` §10、`.local/REPORT.md`。
- 非変更: Wheel の寸法、不可視ヒットトラックの幅、放射ラベルの配置/回転、選択スタイル、アクション行、no-zoom/静止地図、portrait ドック、非cleanルート。
- 回帰: `archive-wheel-camera` と `hud-final` は `arc-rim` の要素/CSS 0・描画される囲いパス 0 を検証し、ラベル・ティック・ヒットトラック・静止地図の既存検証を維持する。

### Rollback

`a7c918a37724737bd4f03652bf6bc327d92e0856` から `.archive-wheel__arc-rim` の path/CSS と旧テスト期待を復元する（ただしオーナー指示はリム撤去を正とする）。

## 2026-12-22: DEV-29 カードのネイティブスクロールバーを廃止し、Tagセレクタを横方向ロータリー・ホイールへ再設計する

### Background

オーナー指摘（2026-12-22、スクリーンショット3枚）:
1. Point observation card の下端に出る白いネイティブ横スクロールバー（拡大図添付）: 「これでるの嫌だ。カードにはこういうのはいらない。」
2. 開いた Tag フィルターバーのネイティブ横スクロールバー: 「タグの [image] これも、もっと、いいUIにできない？横のロータリーホイール的なのとか。」

実測では `#point-preview` の flex 計器行（`OBSERVATION` と座標）が 224px カードの内容幅 189px を超えて `scrollWidth 228 > clientWidth 223` となり、`overflow:auto` と portrait の `scrollbar-width:auto` / `::-webkit-scrollbar{display:block}` が Windows ネイティブバーを出していた。Tag バーは `.trial-filter-options` の `overflow-x:auto` と 979px の max-content 行を横スクロールさせていた。

### Decision

- **カード:** `#point-preview`（observation / caption / Wheel Card）、`#trial-detail`、`#trial-audio`、portrait Wheel dock の rail / selected station を `overflow-x: hidden/clip` にし、`scrollbar-width:none` と `::-webkit-scrollbar{display:none}` でネイティブバーを隠す。タイトル・meta・tags・link は `min-width:0; max-width:100%; overflow-wrap:anywhere` と flex-wrap/grid shrink で折返し、内容がカード幅を越えないようにする。縦スクロールが必要な短い画面では touch / wheel / keyboard のスクロール機能を残す（バーは非表示）。observation card のタイトル・tags・`OPEN WORK`、Detail の全文、Wheel Card の全文をすべて維持する。portrait の above/below 配置と 320/390/1097/1440 のカード開閉を回帰化する。
- **Tag selector:** `TagFilter.astro` の横スクロール行を、`ALL TAGS` リセット＋ `MULTI · OR` キャプション＋ Close を保った **横方向ロータリー・ホイール** に置き換える。12 タグは `data-filter-tag` を保持する実ボタン station とし、中央が最大・最明、隣接 station は scale / opacity / 浅い弧で奥へ退き、文字は upright のまま。中央には小さな cyan tick のみ（囲いリング・枠・ピル・境界線なし）。選択タグは cyan underline + 小ドット marker を永続表示し、off-center でも識別可能。両端はフェード＋clip し、パネル・viewport・ページに横スクロールやネイティブバーを出さない。
- **Interaction:** pointer drag/swipe で station スナップ回転（drag 後の click を抑止、page は横スクロールしない）、ホイール/トラックパッドで回転し page scroll を preventDefault、可視 station の click/tap は既存 `filterStore` / `mapInteractions` の OR multi-select をそのまま発火してパネルを開いたままにする（隣接 station は中央へ寄る）。`ALL TAGS` は全解除して先頭 station に戻る。キーボードは roving tabindex（中央 station のみ Tab stop）で ArrowLeft/Right、Home/End、Enter/Space、Tab 離脱、Escape/Close、可視 focus を提供し、group label と aria-pressed を保持する。開いたときは選択済みの先頭タグ、なければ先頭タグを中央に置き、開いている間は offset を保持、閉じたら次回リセットする。Reduced Motion は慣性・アニメーションなしで即時スナップする。
- **Panel:** 既存のフィルター lane に収め、320/390/1097/1440 でサイズが跳ねず Year / Tag trigger に重ならない。portrait は 1行目に cap + ALL TAGS + Close、2行目に全幅ホイールの2段構成。Year は `.trial-filter-options` の横スクロールを廃止し、幅が足りないときは折返す（ネイティブバーなし）。
- **非変更:** HUD A の5 readout、Tag OR × Year AND、ghost/empty 状態、`TAG ... · matched/total`、既存イベント `work-filters-applied`、既存の Stop/Pause 統一、Wheel A、静的マップ、hover 観測、rim 撤去。

### Reason

ネイティブの白いスクロールバーは HUD A の細線計器デザインから浮き、オーナーがカードから除去を明示した。Tag 行は横スクロールのリストでは HUD 計器として弱く、オーナーが横方向ロータリー・ホイールを希望したため。既存の選択ロジック・イベント・状態を保持したまま表示と入力だけを置き換えることで、回帰範囲を最小にできる。

### Impact

- 変更: `src/components/filters/TagFilter.astro`、`src/lib/tagWheel.ts`（新規）、`src/styles/tag-wheel.css`（新規）、`src/styles/archive/hud.css`、`src/styles/archive-portrait.css`、`src/styles/archive/wheel-portrait-dock.css`、`src/components/works/PointPreview.astro`、`src/pages/archive-rebuild.astro`、`src/lib/filterStore.ts`（横スクロール追従を削除）。
- テスト: 新規 `tests/tag-wheel.browser.cjs`、`tests/card-scrollbars.browser.cjs`、`tests/tag-wheel.test.mjs`、共通実入力ヘルパー `tests/tag-wheel-helpers.cjs`。旧横スクロール前提のテスト（`archive-keyboard`、`archive-rebuild-surface`、`archive-panel-origin`、`archive-legibility`、`acceptance-fixes`、`archive-interactions`、`hud-final`、`overlap-access`、`point-spread`、`wheel-motion`、`wheel-point`）は、タグ操作をホイール回転＋中央ボタン操作へ更新し、アサーションは弱めていない。
- ドキュメント: 本仕様 §7 / §8.1 / §9 / §10.2、`docs/agent/EDITING-JA.md`、`docs/agent/TH_IMPLEMENTATION_INDEX.md`、`.local/REPORT.md` §14。
- 証拠: `.local/card-tag-polish/`（before/after カード、Tag wheel 4 viewport + motion、検証ログ）。

### Rollback

`TagFilter.astro` / `tag-wheel.css` / `tagWheel.ts` のホイール実装を旧横スクロール行へ戻し、`hud.css` の `.trial-filter-options` と `archive-portrait.css` の `scrollbar-width:auto` / webkit 表示規則、`PointPreview.astro` の `overflow:auto` を復元する（ただしオーナー指示は scrollbar 除去とロータリー・ホイールを正とする）。

## 2026-12-22: DEV-29 スマホ/タッチでは Point を二段階観測（タップ→観察、再タップ/DETAILS→Detail）とし、44px 相当のヒット領域を確保する

### Background

オーナー質問（2026-12-22、チャット合意）: 「スマホ前提だと、ホバーがないからどうしたらいいかな？」。従来は touch タップで Point が即 Detail を開き、hover 観察カードを見る手段がなかった。一方で既存テストは「touch タップ=即 Detail」を前提にしていた。また Point の見た目は 16px cross/dot で、密クラスタでは拡大ヒット領域が後続 sibling に完全に覆われる懸念があった。モバイルでは Tag station の縮小表示や landscape の audio fader 28px など 44px 未満の実効ターゲットも残っていた。

### Decision

- **入力判定は viewport 幅ではなく実 pointer type/tap で行う。** mouse hover/focus=即時観察、mouse click/Enter=Detail 直行、keyboard focus/Enter は従来どおり。touch とホバーを発生させない pen は二段階。hybrid 端末では mouse 使用時 desktop 挙動、touch 時二段階を同一ページで両立する。
- **touch 二段階契約:** 1回目の Point タップは観察のみ（即時 provisional highlight + 観察カード: 実サムネイル/タイトル/年/タグ/座標。Detail は開かず、永続選択・Wheel station を変えない）。同じ Point への2回目タップ、または観察カードの実 `DETAILS` ボタン（HUD-thin、44px、touch/coarse の観察で表示、desktop mouse hover では非表示）で Detail。別 Point タップは観察切替のみ。空の map/背景タップは観察終了・provisional 解除。`OPEN WORK` は従来どおり別の外部 `target=_blank` リンク。Wheel 開中の Point タップは station を変えず観察し、desktop の pointer-leave 等 Wheel が開いたままの観察終了では S-4 通り現在 station の Wheel Card を復元する。touch の背景タップは観察を閉じ、既存契約どおり Wheel も閉じて stale card を残さない。Detail 終了/背景/フィルタで stale card を残さない。
- **ジェスチャ抑止:** drag/swipe/pan/pinch は 10px の移動閾値、マルチタッチ、pointercancel で trailing click を抑止し、観察/Detail を開かない。新しい pointerdown で前回抑止を解除する。
- **44px 相当ヒット領域:** coarse/touch の Point は見た目 16px cross/dot を変えず、22px 半径内の最近傍 live Point centre を解決する（Voronoi、同距離は inline z-index→DOM 順の最前面）。これにより 390/320 の密クラスタでも各 Point の中心が到達可能で、後続 sibling が隣接点を完全に塞がない。`is-touch-input` class と `(pointer: coarse)/(hover: none)` でタッチ入力を識別する。
- **ターゲット/横スクロール:** Tag wheel の可視 station は鼓の scale を打ち消す不可視ヒット box で実効 44px 以上（`--tag-hit-size`）。`ALL TAGS`/Close/Year option/Wheel toggle・Prev・Next・観察カード `DETAILS`/`OPEN WORK`/Detail link は 44px 以上。coarse/touch では audio fader を 44px ヒット高にする。カード類のネイティブスクロールバー/横オーバーフローなしは維持する。portrait above/below に加え、短い landscape（max-height 480px）では観察カードを HUD/操作部/dock/Wheel/自分の Point を避ける位置へ置き（必要なら既存の compact caption へ reflow、極端時のみ hidden-bar 縦スクロール）、Detail は上下 HUD レーンと Wheel レーンを避けて内部 hidden-bar スクロールにする。667x375/844x390 等で確認する。
- **共有 TagFilter の互換:** `/`・`/archive-trial/`・`/archive-rebuild/` は同じロータリー TagFilter を使い、1440/390 で no page/console error・Tag 操作・横オーバーフローなしを確認。legacy `/archive-trial/` は音声のみの Pause/Resume を維持する。

### Reason

ホバーのないスマホでも、既存の Wheel ドックと同じ「観察してから Detail」の段階性を保ち、誤タップでいきなり Detail を開かない。desktop/hybrid の既存操作性を壊さず、密クラスタでも拡大ヒットが隣接点を奪わないようにするため。

### Impact

- 変更: `src/lib/pointTouch.ts`（新規・純粋入力判定）、`src/lib/pointTouchBrowser.ts`（新規・DOM/ジェスチャ境界）、`src/lib/archiveNavigationBrowser.ts`、`src/components/works/PointPreview.astro`、`src/styles/archive/hud.css`、`src/styles/archive-portrait.css`、`src/styles/archive-rebuild.css`、`src/styles/tag-wheel.css`、`src/components/filters/TagFilter.astro`。
- テスト: 新規 `tests/point-touch.test.mjs`、`tests/mobile-touch.browser.cjs`、`tests/legacy-tag-compat.browser.cjs`、`tests/point-helpers.cjs`。既存の即 Detail 前提テスト（`archive-interactions`、`point-preview`、`archive-audio-point`、`archive-detail-visual`、`wheel-point`、`acceptance-fixes`、`hud-final`、`archive-keyboard`）を新契約へ意図的更新（アサーション弱化なし）。
- 仕様: `docs/spec/TH_PORTFOLIO_GRAPH_CENTERED_UI_SPEC.md` §4.4/§6.3/§7.1/§8.1/§9/§10.3、`docs/agent/EDITING-JA.md`、`.local/REPORT.md`。
- 非変更: 作品データ・座標・OR/AND フィルタロジック、Wheel A 形状/リム撤去/静止マップ、Stop/Pause 統一、legacy `/archive-trial/` の音声のみ Pause、`/` の既存レイアウト、Tailscale・4279/4281/4283・main。

### Rollback

`archiveNavigationBrowser.ts` の touch click 分岐を旧「即 `navigation.openWork`」へ戻し、`PointPreview.astro` の `archive-point-tap`/`DETAILS`/22px 解決を外し、`pointTouch*.ts` を削除する。`tag-wheel.css` の `::before` ヒット拡張と `--tag-hit-size`、`hud.css` の coarse fader 規則を外す。関連テストと仕様/Decision を旧「touch=即 Detail」へ戻す（ただしオーナー合意は二段階を正とする）。

## 2026-12-23: 公開ルート `/` を HUD A ページへ切り替え、`/archive-rebuild/` はエイリアス、`/archive-trial/` はレガシーとして維持する

### Background

オーナー指摘（2026-12-23）: 「https://th-portfolio-b4y.pages.dev/ これを更新するんじゃないの？？」。Cloudflare Pages と GitHub Pages は main を自動デプロイしており、`/archive-rebuild/` は新ビルド（dist とハッシュ一致）になっていたが、公開ルート `/`（`https://th-portfolio-b4y.pages.dev/` と `https://46slv.github.io/th_portfolio/`）は旧レガシー `src/pages/index.astro` のままだった。オーナーは公開ルート URL 自体に新しい HUD A 体験を期待している。

### Decision

- `src/layouts/ArchiveHudPage.astro` に HUD A ページ全体（markup / styles / scripts / frontmatter データ計算）を単一の共有ページとして抽出し、`src/pages/index.astro`（公開ルート `/`、Pages base 配下は `/th_portfolio/`）と `src/pages/archive-rebuild.astro`（既存リンク・テスト用エイリアス）の両方がこれを直接描画する。URL リダイレクトや meta refresh は使わず、ルート URL はクリーンな `/`（または `/th_portfolio/`）のまま。`/archive-trial/` は旧レガシーページを維持する（音声のみの Pause/Resume）。
- 両ルートのビルド成果物 HTML は完全一致し、`<html>`/`<head>`/`<body>` は各1、外部 `<script src>` の重複なし、`_astro/` の CSS/JS は共有。HUD readouts、Boot、音声 LIVE、Wheel A（半円アーク、rim なし、B/orbit なし）、Tag ロータリー・ホイール、観測窓/Detail、タッチ二段階、統一アーカイブフリーズ、`base` 付き favicon/audio/asset パスは `/` と `/archive-rebuild/` で同一に動作する。
- `tests/legacy-tag-compat.browser.cjs` の旧前提（`/` は旧レガシー Tag UI）を意図的に更新し、`/` は `/archive-rebuild/` と同じ `[data-trial-panel="tag"]` / `#trial-tag` 経路で検査する。`/archive-trial/` のレガシー音声のみ Pause は維持。新規 `tests/root-hud.browser.cjs` で公開ルートの HUD A を desktop 1440 / mobile 390 の実ブラウザで、`tests/root-hud.test.mjs` で静的契約を確認する。

### Reason

公開 URL のオーナー期待と実装を一致させる必要があった。ページ本体を共有レイアウトへ寄せることで、`/` と `/archive-rebuild/` の markup/styles/scripts の二重管理と将来の乖離を防ぎ、既存の `/archive-rebuild/` テスト・リンクもそのまま維持できる。直接描画はリダイレクトより URL がクリーンで、静的ホスティング（Cloudflare Pages / GitHub Pages）の base 設定とも整合する。

### Impact

- 変更: `src/layouts/ArchiveHudPage.astro`（新規・`src/pages/archive-rebuild.astro` から抽出）、`src/pages/index.astro`（旧レガシー markup を置換）、`src/pages/archive-rebuild.astro`（薄いラッパー化）、`tests/legacy-tag-compat.browser.cjs`（`/` を HUD A 前提へ更新）、`tests/archive-hud.test.mjs`（Bコード検査対象に共有レイアウトと両ページを追加）、`tests/root-hud.browser.cjs`・`tests/root-hud.test.mjs`（新規）、`README.md`、`docs/spec/TH_PORTFOLIO_GRAPH_CENTERED_UI_SPEC.md`、`docs/agent/EDITING-JA.md`、`docs/agent/ARCHIVE_NAVIGATION.md`、`docs/agent/TH_IMPLEMENTATION_INDEX.md`、`.local/REPORT.md`。
- 非変更: `/archive-trial/` のレガシー挙動（音声のみ Pause）、HUD A の既存機能・作品データ・音声エンジン、`docs/agent` の他境界、4279/4281/4283、main、Tailscale、サーバー設定。push / PR / merge は統合担当が行う。

### Rollback

`src/pages/index.astro` を旧レガシー markup に戻し、`src/pages/archive-rebuild.astro` に `ArchiveHudPage` の中身を再展開して `src/layouts/ArchiveHudPage.astro` を削除する（`tests/legacy-tag-compat` と `tests/root-hud*` も旧前提へ戻す）。ただしオーナー期待は公開ルートが HUD A を直接表示することであるため、通常はロールバックしない。
