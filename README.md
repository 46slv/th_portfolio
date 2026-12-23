# TH Portfolio

Talich Helfenの作品を、座標マップ・フィルター・Archive Wheel・音声演出から探索するAstro製ポートフォリオサイトです。

## Environment

- Node.js 22.12以上
- Astro 6
- Tailwind CSS 4
- TypeScript
- Static output / GitHub Pages

## Setup

```powershell
npm install
npm run dev
```

本番ビルドと確認:

```powershell
npm run build
npm run preview -- --host 127.0.0.1
```

## Routes

- **公開ルート `/`**（Pages の base 配下では `/th_portfolio/`）: 現行の HUD A ページを直接表示（URL リダイレクトなし）。
- **`/archive-rebuild/`**: 同じ HUD A ページのエイリアス（既存リンク・テスト用に同一内容を配信）。
- **`/archive-trial/`**: 旧レガシー版（音声のみの Pause/Resume を維持）。

`/` と `/archive-rebuild/` は `src/layouts/ArchiveHudPage.astro` の単一ページを共有し、`src/pages/index.astro` と `src/pages/archive-rebuild.astro` はその薄いラッパーです。

## Main Features

- HUD A の常設 readout（corpus / filter / selection / signal / mode）
- Tag・Yearフィルター（Tag は横方向ロータリー・ホイール）
- 二次元座標上のWorks Map
- 共有Tooltipとホバー時サムネイル読み込み
- 作品選択と同期するArchive Wheel（右端の半円アーク A）
- BGM、音量、再生速度、Distortion、Delay、Reverb
- 実音声へ連動するHUD波形、音量メーター、Works Mapリサージュ
- 統一アーカイブフリーズ（左下 Stop と Setting Pause が同一状態）
- `prefers-reduced-motion` 対応
- マウス、タッチ（二段階観測/Detail）、キーボード操作

## Project Structure

変更を始める前に[編集担当・変更範囲・検証手順](docs/agent/EDITING-JA.md)を参照してください。地図配置・音・ホイールの形状は別の編集範囲です。

```text
src/
  components/
    audio/
    effects/
    filters/
    layout/
    startup/
    works/
  data/
  layouts/
    ArchiveHudPage.astro   # HUD A page shared by `/` and `/archive-rebuild/`
  lib/
  pages/
    index.astro            # public root: HUD A
    archive-rebuild.astro  # alias: same HUD A page
    archive-trial.astro    # legacy page
  styles/
public/
  SITE_th.mp3
```

## Data

作品データはGoogle SpreadsheetをOpenSheet経由でビルド時に取得します。
完全に空の行や、色指定しか存在しない行は描画対象から除外します。

## Performance Rules

- 地図ポイントの常時浮遊は必須の視覚要件として維持し、性能改善で削除しない。
- 浮遊は外側の座標ノードではなく内側の小さなマーカーだけへ適用する。
- 地図ホバーで永続選択を変更しない。
- Tooltipとサムネイルを作品数分生成しない。
- Archive Wheelは中央付近の項目だけを描画更新する。
- 折り畳み中のArchive Wheelを再レイアウトしない。
- 標準再生速度ではサイト全体へCSS filterを適用しない。
- 非表示タブでは継続的な描画ループを停止する。
- 音声ビジュアライザーは最大24fps・最大512点で描画し、地図操作を妨げない。
- Reverb impulseは必要になるまで生成しない。

詳細は [PERFORMANCE_FIX_PLAN.md](./PERFORMANCE_FIX_PLAN.md)、[WORKLOG.md](./WORKLOG.md)、[TEST_PLAN.md](./TEST_PLAN.md) を参照してください。

## Deployment

The Pages build step sets `ASTRO_BASE_PATH=/th_portfolio/`. Audio, generated
scripts/styles, and favicons use that base. Local development and ordinary
`npm run build` keep the root base `/`; set `ASTRO_BASE_PATH` explicitly when
building for a subpath. Under the base, the public root `/th_portfolio/`
(and `/`) renders HUD A, `/archive-rebuild/` is its alias, and
`/archive-trial/` remains legacy. Failed audio startup leaves the site usable
and changes the playback button to **Retry Transmission**. A new button
activation retries; filter changes and returning to the tab do not.

`main` へのpushで `.github/workflows/deploy.yml` がAstroをビルドし、GitHub Pagesへデプロイします。
