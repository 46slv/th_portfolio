# TH Portfolio — Graph-Centered UI Specification vNext

Status: **CURRENT CANONICAL UI / LAYOUT SPEC**
Updated: 2026-12-23 — public root `/` now renders the HUD A page directly (shared `src/layouts/ArchiveHudPage.astro`), `/archive-rebuild/` is an identical alias, and `/archive-trial/` remains legacy. Earlier 2026-12-22 pass: HUD direction A (right-edge half-arc Wheel with live readouts), no-hover two-step touch Point contract, 44px touch targets/hit areas, Tag horizontal rotary wheel, unified archive freeze, card scrollbar removal, Wheel rim removal; pure-overlay Wheel that never moves or zooms the Graph/backdrop; Wheel input, Point spread and line buttons.
Scope: visual hierarchy, graph geometry, overlays, Audio UI, filters, Archive Wheel, work detail, and audio visualization.

Start with the [requirements and decision history](TH_PORTFOLIO_UI_REQUIREMENTS_HISTORY.md). The current review candidate is the right-centre half-arc Wheel in §10; v8/v9 remain earlier references, not the current geometry.

## 0. Authority and legacy policy

This document is the current source of truth for the TH Portfolio **UI / layout / visual interaction model**.

Authority order:

1. Current explicit user instruction
2. This specification
3. Newer repo Decisions that do not conflict with this specification
4. Live implementation / tests for engineering facts
5. Older specs and historical implementation

If any older document conflicts with this file, the conflicting part is **LEGACY** and must not constrain the current implementation.

In particular, conflicting layout/visual instructions in these documents are legacy:

- `TH Portfolio サイト仕様書.md`
- `Archive Wheel × Works Map 連動機能 仕様書.md`
- historical screenshots / previous visual spikes
- previous left-side Archive Wheel placement
- previous opaque Wheel panels, full circles, and the earlier lower-right quarter arc for this review pass
- previous persistent right-side Audio HUD layout
- previous boxed Works Map layout
- previous near-point Card layout when it conflicts with the drawer model below

Non-conflicting technical facts may still be reused.

**Route policy (2026-12-23):** the public root `/` (served at `/th_portfolio/` under the GitHub Pages / Cloudflare base) renders the HUD A page directly with no URL redirect. `/archive-rebuild/` serves the same shared page (`src/layouts/ArchiveHudPage.astro`) as an identical alias for existing links and tests. `/archive-trial/` remains the legacy page (including its audio-only Pause/Resume). All HUD A statements in this specification that name `/archive-rebuild/` apply equally to `/`.

---

# 1. Product model

The site is centered on a single observation field.

**The central Graph is the primary visual object of the site.**

Everything else exists to control, filter, browse, or inspect that Graph. The works database itself is the constellation: visitors discover different works through the existing two axes, not through mandatory relationship edges or decorative stars alone. Keep discovery open rather than pushing every visitor toward one featured work.

### Entry and sound intent

A deliberate visitor action is the entrance **with the music** and initiates the existing audio path. Do not convert it into unrelated browsing first and an optional audio button later. Do not autoplay before the gesture. Keep playback, Pause/Mute and failure/retry behaviour separate from the entrance's visual appearance; the final fallback and Mute policy remain open (the `/archive-rebuild/` Stop/Pause freeze is defined in §4.4).

Relativistic Shift should feel like approaching light speed through sound and visuals, not merely change a number or recolour the HUD. Preserve the existing control and audio path while treating physical/artistic mapping, effected layers, and intensity as open. Do not infer fixed red/blue mapping, shader stack, or a new model parameter from this design pass.

Primary mental model:

~~~text
[Tag / Year overlay: provisional]
[Audio]       [CENTRED GRAPH]       [ARCHIVE: right-edge half-arc]
                                     [Work detail when selected]
~~~

The UI must not read as a dashboard with several equal panels.

The Graph is the dominant figure. Drawers are secondary overlays.

---

# 2. State labels

Requirements in this document use three labels.

## CONFIRMED

A product requirement fixed by current user direction. Do not change without a new user decision.

## PROVISIONAL

A current implementation candidate for the next visual pass. Keep it easy to move or remove.

## LEGACY

An older rule superseded by this document.

---

# 3. Central Graph — CONFIRMED

## 3.1 Role

The Graph is the visual and interaction center of the site.

It combines:

- existing work coordinate space
- work points
- stereo Lissajous-derived audio visualization
- selected / preview state
- minimal axis calibration

Do not treat the Graph as a background decoration.

Do not place a large rectangular panel around it.

## 3.2 Position

Desktop first-pass reference viewport:

```text
1600 × 1000
```

The Graph center must remain at the viewport center:

```css
left: 50vw;
top: 50vh;
transform: translate(-50%, -50%);
```

**The vertical center of the Graph must always equal the vertical center of the viewport.**

For the current desktop pass, the Graph is also horizontally centered.

Drawers must overlay the Graph rather than push it away from center.

## 3.3 Geometry

The Graph coordinate field must use equal X/Y visual scale.

**Width and height are always equal.**

Historical first-pass desktop rule (not a cap on the work distribution):

```css
--graph-size: min(70vh, 46vw);
width: var(--graph-size);
height: var(--graph-size);
aspect-ratio: 1 / 1;
```

At 1600×1000 this produces approximately a 700×700 coordinate field.

Do not stretch the Graph horizontally or vertically.

A unit in X and the same unit in Y must occupy the same screen distance.

## 3.4 Existing semantic axes

Preserve the current work-coordinate semantics unless explicitly changed later:

```text
           Maniac
              ↑
              │
Electro ←─────┼─────→ Acoustic
              │
              ↓
           Popular
```

Existing Work `x / y` remain the positioning source.

Filtering does not re-layout work coordinates.

Axis lines must be low contrast and must not form a visible box.

Do not add corner brackets / corner marks around the Graph. The coordinate field is defined only by the axes, labels, Work Points, and audio field.

## 3.5 Work Points

Preserve the existing `+` work marker family.

**Spread of works.** Enlarge the distribution of the 96 work centres, not the glyphs, hitboxes or background particles. Relative to the pre-spread line-button build (`a054fd9`), target at least **1.7× in each axis**, measured from min/max centres at the same viewport. Scale both axes equally about the fixed origin; preserve work IDs, source coordinates, relative positions, order and clicks. Keep the outer crosses on screen. If width makes the target impossible, use the largest safe scale and report the exception rather than cropping, distorting or claiming a pass. In the reviewed 1098×1249 viewport the distribution was 292×292 → 533×533 CSS px; at 600×900 it was only 1.51×.

- Work Point must be visually distinguishable from audio particles.
- Work Point is an interaction target.
- Audio particles are never interaction targets.
- Keep the slow ambient point float; pause the hovered/focused marker and disable continuous floating for Reduced Motion. Animate the visible marker, not the stable coordinate/interaction anchor.
- Hover/focus may temporarily stop or stabilize the local marker.
- Filtered-out points may fade/depth-recede but do not move to a new x/y. They cannot be focused or activated; if a filter excludes the active work, clear its card/selection and do not let a pending Wheel snap resurrect it.

---

# 3A. Pseudo-particle environment layer — CONFIRMED

## 3A.1 Purpose

画面全体の情報量と空間密度を高めるため、Work PointやLissajousとは別系統の**疑似パーティクル群**を常時表示する。

これは平面的な装飾ドットではなく、main interfaceの最奥に存在する環境レイヤーとして扱う。

## 3A.2 Motion model

各pseudo particleの最終移動量は、概念的に次を合算する。

```text
particle displacement
  = base random drift
  + audio-reactive displacement
```

### Base random drift

- particleごとに異なる微小な方向・速度・位相を持つ
- 完全停止せず、常に小さく漂う
- deterministic seed / low-frequency noise等、再現可能で破綻しにくい方式を優先してよい
- 画面全体を激しく流す用途ではない

### Audio-reactive displacement

- overall levelだけでなく、可能ならfrequency bandごとのenergyを使う
- low / mid / high等の帯域ごとに倍率を持たせてよい
- particleごとにband weightやdirection couplingを変え、細かい反応差を作る
- audio由来の値は主に移動量 / 揺れ量へ加算する
- 音量が大きいほど全粒子が同じ方向へ大きく飛ぶような単純反応は避ける

概念例:

```text
motion =
  randomDrift
  + lowBand  * lowWeight
  + midBand  * midWeight
  + highBand * highWeight
```

exact FFT bins / weighting / integration methodはimplementation detailであり、現時点のproduct contractではない。

## 3A.3 Visual depth

- screen-space XYの均一ドットグリッドは禁止
- particle size / opacity / blur / density差でZ-depthを感じさせる
- back layerほど小さく・暗く・ぼけてもよい
- Lissajous particleと視覚的に混同しない
- Work Pointより弱いcontrastにする
- pointer-eventsを持たせない

## 3A.4 Mock behavior

Visual mockではpseudo particlesは静止していてよい。

Mockの目的は以下の確認:

- 粒子密度
- 奥行き
- Lissajousとのレイヤー分離
- Graph / Pointの可読性

# 4. Lissajous particle field — CONFIRMED

## 4.1 Source

Use the existing real stereo analyser path.

Current engineering source:

- Left channel → X
- Right channel → Y
- Y rendered inverted for screen coordinates
- no 45° phase-scope rotation

Use live analyser values. Do not invent audio telemetry.

## 4.2 Visual representation

The central audio visualization is a **particle-based Lissajous field**.

Do not render the Lissajous as one strong continuous spaghetti line.

Preferred first-pass rendering:

- sample points are rendered as particles / dots
- particles occupy the same square coordinate system as the Graph
- low-opacity afterimage / short trail may be used
- the resulting shape should read as a coherent Lissajous distribution, not random ambient dust
- the particle field is visually weaker than active Work Points
- selected Work Points remain readable over the particle field

First-pass rendering target:

- max source points per frame: existing limit up to 512
- update cadence: reuse the existing visual update path, max approximately 24fps
- On `/archive-rebuild/`, give each stereo sample a distinct cyan core roughly 2–3 CSS px across, including on high-DPI mobile screens. It must be visible between the white work markers during normal playback.
- A dim, tightly bounded rim may surround the brighter core; do not brighten the ambient dust, the crosses or the entire canvas to achieve this. Check visible size and brightness against the previous build with the same stereo input, and check that silence clears the audio field.
- brightest particle/trail accents must remain below selected Work Point contrast
- no pointer events

These numeric values are visual-pass constants, not permanent product API.

## 4.3 Trail behavior

PROVISIONAL:

Use a short fading persistence instead of fully clearing every frame, so the Lissajous feels particulate and spatial.

The trail must not accumulate into an opaque scribble.

If the output begins to resemble a line bundle, reduce persistence or point opacity.

## 4.4 Pause / unified archive freeze / unavailable audio

On `/archive-rebuild/`, the bottom-left `[data-archive-stop]` square and the Setting `#play-pause-btn` expose the **same single archive freeze toggle** (2026-12-22 owner decision). The bottom Stop square's freeze is the reference behaviour; Setting calls the same `archiveClock` operation. There is **no separate "scene Stop vs audio-only Pause"** on this route.

Running state (audio ready):
- Bottom square `aria-label="Stop archive"`; Setting button text `Pause`; HUD SIGNAL shows the live audio state (`LIVE`, or `MUTED` at zero gain); `body.dataset.archiveAudio` is `playing` (`starting` / `retry` during boot or failure).

Frozen state (from either control):
- Both controls toggle the same `archiveClock.stopped` state and the same freeze effects; alternating/cross-control sequences stay synchronized and rapid clicks settle on the last requested state without a parallel pause state.
- The `AudioContext` is suspended at its current sample position (no reset/jump); elapsed/duration readouts freeze; the HUD meter and audio-panel meter read 0; waveform, Lissajous, reactive particles, ambient galaxy drift, year-travel animation, backdrop brightness/grayscale, VisualShift/Lissajous motion and HUD timers hold their current frame exactly as the bottom Stop does.
- Bottom square `aria-label="Resume archive"` (icon switches to resume); Setting button text `Resume` in its existing style/uppercase presentation; HUD SIGNAL shows `STOPPED` for both controls (no audio-only `PAUSED` state on this route); `body.dataset.archiveAudio` is `stopped`; `data-archive-stopped` is present; `getAudioReadout().paused` is true while the archive is frozen.
- Filter writes, filter controls and audio faders/ranges remain gated (`aria-disabled`/`disabled`). `#play-pause-btn` stays enabled and not `aria-disabled` so either control can resume. Navigation, cards, drawers and Wheel browsing remain usable while frozen.
- Resume from either control restores the running labels, context running, elapsed continuing from the frozen position, meter and animations resuming.

Boot/starting/failure keeps the existing audio lifecycle: Starting is disabled/`Starting`; a failed start requires explicit retry (`Retry`, launcher `Audio unavailable`); a freeze during startup keeps the loading context suspended, and audio finishing while frozen must not render until resume. The legacy `/archive-trial/` route retains its audio-only Pause/Resume (`togglePlayback`); the unification is scoped to `/archive-rebuild/`.

**Touch / no-hover parity (2026-12-22 DEV-29):** on touch-capable/coarse pointers both unified controls keep ≥44px targets (bottom square; Setting `#play-pause-btn` in the audio drawer) and the same freeze/resume labels as mouse. While frozen, the two-step Point observation/Detail contract (§8.1/§9), cards, Wheel dock, drawers and navigation remain usable; only audio/visuals/faders hold. Touch input never introduces a second freeze state, and `/archive-trial/` stays audio-only Pause.

When audio is paused (legacy route) or unavailable:

- Graph geometry remains
- Work Points remain
- Lissajous particles may fade to zero
- UI must not collapse
- failures show `UNAVAILABLE` with `00:00 / 00:00`

---

# 5. Layer stack / Overlay / Drawer system — CONFIRMED

The interface is explicitly layered.

**Main interface** = pseudo-particle field + Lissajous + Graph axes/labels + Work Points.  
Everything else is an overlay/drawer above that main interface.

Opening a drawer must not move, resize, or re-center the Graph.

Use fixed/absolute overlay layers with explicit z-order.

Canonical visual layer order, back to front:

```text
0   base surface
5   pseudo-particle environment field
10  Lissajous particle field
20  Graph axes / labels / center markers
30  Work Points
40  preview / selection indicators
60  drawer / overlay surfaces
70  Archive Wheel overlay
80  transient tooltip / feedback
```

The screen should be understood as a layered information interface, not a set of equally weighted permanent panels.

## 5.1 Main interface

The following belong to the persistent main interface:

- pseudo-particle environment
- Lissajous particles
- Graph cross / axis / labels
- Work Points
- minimal selected / preview marks

These remain spatially stable while drawers open.

## 5.2 Overlay behavior

Audio / Archive / Filter-Sort / work detail / other control surfaces belong above the main interface.

When a major drawer / modal-like overlay such as Audio, Work detail, or Filter-Sort is open:

- dim the main interface behind it
- keep the main field sharp in the current preview (user correction, 2026-11-24); earlier designs also applied a subtle overlay blur, now temporarily off
- preserve enough visibility that the spatial context remains recognizable
- do not make it feel like a page navigation or separate screen
- drawer content itself remains sharp

**Archive Wheel is an exception.** Archive Wheel belongs to the same spatial browsing surface as the Graph / Work Points. Opening Archive Wheel by itself must **not** dim or blur the main interface, because Work Points need to remain clearly visible while browsing the Wheel.

If Archive Wheel is open at the same time as another blur-producing drawer/overlay, the other overlay may still dim the main interface; it does not blur it in the current preview.

Dismissal contract:

- clicking an empty/background area outside the active overlay closes it
- the dimmed main interface acts as the primary dismiss surface while an overlay is open
- drawers also expose a subtle explicit close control such as a small `×`
- repeating the same trigger may also toggle the overlay closed where that interaction is already natural
- `Escape` closes the active overlay(s)
- clicks inside the overlay must not accidentally dismiss it

### Placement and reveal on `/archive-rebuild/`

| Surface | Placement | What the motion means |
|---|---|---|
| Tag / Year | Below the trigger, on its left alignment line. Leave a small gap; keep the list scrollable if available height is short. | Reveal downward from the trigger, not from the middle of the graph. |
| Setting | Immediately to the right of the left-hand trigger. Align the panel's vertical centre to the trigger when room permits; clamp its height and position to the viewport. Keep the trigger stationary and clickable and leave the Wheel lane clear. | Reveal inward from the left. The trigger is the reference point, not the viewport centre. |
| Point preview | Beside its corresponding Point, on the side with room. Keep it and its link reachable; do not follow the pointer or replay an entrance at every Wheel station. | A quiet local preview, never a trip across the screen. |
| Full work detail | One consistent reading position: inside the right edge on wide screens; a height-bounded bottom surface on compact screens. Do not cover the Wheel trigger; retain the actual originating work for focus return. | From the right or from below, respectively. Selecting a different work while open updates its content in place. |

Use a short decelerating reveal with a small displacement; keep both the graph and the initiating control stationary. On close, give up interaction immediately. Rapid switching or reopening must leave only the latest panel interactive; an earlier animation must not close it later. `Escape` returns focus to the opener. Reduced Motion uses the same geometry immediately without directional travel. Validate with real open/close, resize, rapid-switch and compact-screen inputs, not just screenshots of settled states.

The effect should communicate depth ordering, not merely decoration.

First visual-pass target may use a subtle combination such as:

```css
filter: brightness(0.55–0.8); /* Current preview: no overlay blur. */
```

Exact values are visual-tuning parameters, not fixed API.

Drawers should feel like instrument interfaces, not application sidebars.

No large permanent sidebar.

No full-height opaque column unless a future user decision explicitly approves it.

---

# 6. Audio controls — CONFIRMED

## 6.1 Placement

Audio controls belong on the **left edge at the Graph's horizontal centerline** (user correction, 2026-11-24). The compact trigger uses the same horizontal axis as the right-edge Archive Wheel.

They are stored in a left overlay drawer.

Closed state:

- compact edge trigger / HUD terminal
- does not occupy layout width
- current audio state may be hinted with a minimal indicator

Open state:

- overlay drawer extends from the left, vertically centered on desktop and height-bounded/scrollable on smaller viewports
- Graph remains centered and unchanged underneath
- drawer may partially overlap the Graph

## 6.2 Existing controls to preserve

Use the current real controls:

- Play / Pause — on `/archive-rebuild/` this Setting `#play-pause-btn` control is the unified archive freeze toggle described in §4.4 (the same operation as the bottom Stop square, showing `Pause` / `Resume`); on `/archive-trial/` it remains the legacy audio-only Pause/Resume
- Master Gain
- Relativistic Shift
- Distortion / Entropy
- Delay / Echoes
- Reverb / Space
- actual level meter
- shift state

## 6.3 Visual hierarchy

CONFIRMED hierarchy:

Primary:
- Play / Pause
- Master Gain
- Relativistic Shift

Secondary:
- Distortion
- Delay
- Reverb

Monitoring:
- actual output level
- shift state
- optional compact waveform/scope

Do not use a large high-contrast rectangular Play/Pause button as the visual center of the drawer.

Controls should use thin scales, ticks, numeric/state readouts, and compact interaction geometry.

**Touch targets (2026-12-22 DEV-29):** on touch-capable/coarse pointers every control keeps at least a 44px touch target where applicable: Setting/Tag/Year launchers, Stop/Resume square, audio Play/Pause/Retry and Close, audio faders (44px hit height even in short landscape), Year/filter options and the observation/Detail `OPEN WORK` / `DETAILS` actions. The visible instrument remains thin; hit height may exceed the drawn track/rule. The public root `/` and `/archive-rebuild/` both render the HUD A page (root keeps the clean `/` URL; `/archive-rebuild/` is an alias). Legacy `/archive-trial/` keeps its existing audio/UI behavior (audio-only Pause). All three load the shared TagFilter without page/console errors.

---

# 7. Sort / Filter — CONFIRMED behavior, PLACEMENT UNRESOLVED

## 7.1 Behavior — CONFIRMED

Filtering remains split into two independent concepts:

- Tag
- Year

Tag and Year must not be collapsed into one generic Sort control.

Tag filtering:
- ordinary work-set filtering
- no implied time motion
- **Tag selector = horizontal rotary wheel (2026-12-22 DEV-29).** The old horizontally scrolling tag strip is replaced by a HUD-A drum selector: `ALL TAGS` (`data-filter-tag="__all__"`) reset, `MULTI · OR` caption, Close control, and the 12 tag buttons as stations on a horizontal wheel. The centered station is largest/brightest; neighbours recede horizontally with scale/opacity and a shallow arc while text stays upright/readable. A small cyan centre tick/caret marks the focused station (never a surrounding ring, band, box, pill, or boundary line). Selected tags keep a persistent cyan underline + small dot marker and stay recognisable when off-center. Edges fade and clip; the wheel, viewport and panel have no native scrollbar and no horizontal overflow. On touch/coarse pointers every visible station keeps a 44px-equivalent effective hit area even when its drum scale is below 1 (the invisible hit box compensates for the station transform), and `ALL TAGS` / Close keep ≥44px targets.
- Initial centre is the first selected tag, otherwise the first tag. The station offset is remembered while the panel is open; reopening resets to that rule. `ALL TAGS` clears all tags and returns to the first station. Year remains single-select AND; `ALL YEARS` clears only Year. Non-matching works stay inert ghost particles and the HUD `TAG ... · matched/total` readout and empty copy stay unchanged.
- Wheel input: horizontal pointer drag/swipe rotates with station snap (touch friendly, page never scrolls horizontally, a drag suppresses its trailing click; touch swipe/snap works at 320x570, 360x800, 390x844, 667x375 and 844x390 without horizontal page scroll or native scrollbar); mouse wheel/trackpad over the wheel rotates it and prevents page scroll; clicking/tapping a visible station toggles that tag (multi-select OR) without closing the panel, and clicking a neighbour centers it; clicking `ALL TAGS` clears/resets. Rotating is not toggling.
- Wheel keyboard/a11y: the group is labelled as a tags horizontal rotary selector; real buttons carry `aria-pressed`; roving tabindex keeps only the centered station in the Tab order (offscreen stations never become invisible tab stops); ArrowLeft/ArrowRight rotate focus/centre, Home/End jump to the first/last station, Enter/Space toggle the focused station, Tab moves out, Escape/Close closes and restores trigger focus; visible focus is kept. Reduced Motion snaps immediately without inertia or animation; light inertia is optional otherwise.
- The Year selector wraps its options in place inside the same filter lane and also shows no native horizontal scrollbar. Neither filter panel jumps in size while rotating/selecting and neither overlaps the Year or Tag trigger.

Year filtering:
- work-set filtering
- may later retain temporal-navigation motion
- does not change work x/y

Archive Wheel must only browse works remaining after filtering.

## 7.2 Placement — UNRESOLVED

The final location is intentionally undecided.

Current candidates include:

1. upper-left / top strip
2. dedicated overlay/drawer
3. distribution around the left/right information regions

Do not promote any current mock placement to a fixed requirement.

Requirements that are fixed regardless of placement:

- Tag and Year remain separate concepts
- filtering logic is decoupled from visual placement
- moving Sort / Filter later must not require changing Graph or Wheel semantics
- avoid a large permanent multi-row button grid
- no native horizontal scrollbar or horizontal scrolling inside the tag/year filter panel; the tag selector is a horizontal rotary wheel, not a scrolling row (2026-12-22 DEV-29)

Current mock placement is reference-only.

---

# 8. Work detail / selected information — CONFIRMED drawer model

### 8.1 Interactive Work Point preview — CONFIRMED, latest correction

- Hovering a Work Point shows a compact preview card; it is a real interactive surface, not a pointer-transparent tooltip. The latest direction explicitly restores the card and supersedes any earlier instruction that only a micro-label can appear near the Point.
- Treat the Point, a small connecting gap, and its card as one hover/focus region. Moving off the plus toward the card must leave it open, including a slow or slightly diagonal move. Do not require a precision pointer route or racing a short timeout. Cancel pending close on entry to the card; leaving both surfaces eventually dismisses it.
- The card remains open and stationary while hovered or while a descendant has keyboard focus. Its work link must be tabbable and clickable; the user must be able to reach the same work with touch (no reliance on hover) and dismiss with Escape. Restore focus to the originating control when relevant.
- Use actual available title, artist, year, tags and work URL. Show the existing work thumbnail when real metadata and the image are available (user correction, 2026-11-24); otherwise the card stays text-only. No fabricated dates, previews, or external link if absent. A compact preview does not move or dim the Graph. Manual hover/focus does not alter persistent selection or move the Wheel; deliberate Wheel browsing shows this same Card (as the separate Wheel Card) for the work it selects. While the Wheel is open, hovering/focusing a Point shows its transient observation window and leaving it restores the Wheel Card for the current Wheel station (the Wheel station itself never changes). Clicking or pressing Enter on a Point still opens Detail. With the Wheel closed, Point hover/focus shows the temporary observation card as before.
- Reuse one lightweight card surface rather than one hidden card per Point. If anchored preview is unsafe or cramped on a touch viewport, use explicit tap to access equivalent content.
- **Card overflow contract (2026-12-22 DEV-29):** the observation/Wheel Card, Detail drawer, audio drawer and Wheel rail/dock cards never show a native scrollbar (no white Windows bar) and never scroll horizontally. `#point-preview`, `#trial-detail`, `#trial-audio` and the portrait dock use `overflow-x: hidden/clip`; titles, meta, tags and links wrap (`min-width:0`, `max-width:100%`, `overflow-wrap:anywhere`, flex/grid shrink) so no content exceeds the card width. Where vertical scrolling is genuinely required on very short screens it stays functional by touch/wheel/keyboard but the bar is hidden (`scrollbar-width:none`, `::-webkit-scrollbar{display:none}`). The observation card always keeps the full title, tags and `OPEN WORK`; Detail keeps its full content. On portrait phones the above/below placement branches both keep the card within the viewport without clipping or a native bar. On short landscape phones (`max-height:480px`) the observation card chooses a spot clear of the HUD readouts/triggers/dock/Wheel box and its own Point (reflowing to the existing compact caption when the full-size card has no free home, with hidden-bar vertical scroll only if even that cannot fit); Detail stays between the top and bottom HUD/dock lanes inside the Wheel-reserved lane, scrolling internally with a hidden bar rather than covering HUD/controls/Wheel.
- **Touch / no-hover Point contract (2026-12-22 DEV-29, owner-agreed two-step):** decide by actual pointer type/tap, not viewport width. Mouse hover/focus = immediate observation; mouse click or keyboard Enter = open Detail directly. Touch (and pen that has not produced hover moves) uses two steps: (1) first tap on a Point observes — immediate provisional highlight and the real observation card (thumbnail, title, year, tags, coordinates) appear, with **no Detail**, no persistent selection commit and no Wheel-station change; (2) a second tap on the same Point, or tapping a real `DETAILS` button in the observation card (HUD-thin text action, ≥44px target, shown for touch/coarse observations; desktop mouse-hover observation may stay uncluttered), opens Detail. Tapping another Point switches the observation (still no Detail). Tapping empty map/background closes the observation and clears provisional state. `OPEN WORK` remains the separate external `target=_blank` link. Keyboard Tab/Enter/focus behavior stays unchanged; when `DETAILS` is shown it is reachable in the card's Tab order. Closing Detail, background tap, filter/preselection changes and switching Points never leave a stale observation card or provisional mark.
- **Gesture suppression and touch hit area (2026-12-22 DEV-29):** drag/swipe/pan/pinch must not open observation or Detail; a 10px movement threshold, multi-touch detection and `pointercancel` suppress the trailing click (cleared on the next fresh pointerdown). On coarse/touch input a Point has a 44px-equivalent hit area without changing the visible 16px cross/dot: the browser resolves the nearest live Point centre within a 22px radius (Voronoi nearest-centre, equal-distance exact overlaps fall back to the visually topmost Point). This keeps nearby Points in dense clusters individually reachable at 390/320 and avoids a later sibling completely blocking neighbours. Wheel open + touch Point tap shows the transient observation without moving the station; when dismissed while the Wheel stays open, the Wheel Card for the current station is restored (S-4). On hybrid tablets/laptops mouse hover/click keeps desktop behavior while touch uses the two-step flow.

### 8.2 Full details — confirmed overlay model

The full detail drawer is separate from the interactive near-Point preview. Explicit work selection can open it; passive Wheel navigation does not.

CONFIRMED:

- hover/focus = temporary preview
- persistent selection remains separate
- do not flood the Graph with title/year/tag labels
- only minimal local selection marks may appear around a Work Point

PROVISIONAL current placement:

- work-detail drawer on the **right side**
- no persistent WORK launcher in the current visual pass; detail is reached through work selection
- opens over the Graph without moving it
- contains thumbnail / artist / year / title / tags / access action using existing data

The near-Point card is the lightweight interaction surface from §8.1. The complete detail surface belongs in the drawer.

This section supersedes older requirements that make a near-point Card the only required detail surface.

---

# 9. Secondary waveform / HUD information — ADOPTED direction A (2026-12-21)

HUD direction **A** was selected by the owner over B (the full-circle orbit dial). B is rejected and removed; there is no hidden B switch. `?wheel=orbit` is ignored and renders the same A view.

Direction A keeps the Graph primary and adds only thin instrument layers:

- Single-stroke SVG icons (16×16 box, 1px stroke) with micro-caps captions; no frames, tabs or bold headings on HUD controls.
- Five persistent real-data readouts: **corpus** (works / year range / tag count / per-year counts), **filter** (active tags, year, matched/total, empty warning), **selection** (title, year, tags, real map coordinates, link kind), **signal** (real audio state, real elapsed / duration, analyser meter) and **mode** (EXPLORE / FILTER / WHEEL / DETAIL, Wheel station position or focused Point index, keyboard hint).
- Boot overlay presents the real corpus count, year range and a typed `boot` command; it never requests audio before explicit boot.
- Point hover/focus shows an immediate provisional highlight and an observation window (real thumbnail, title, year, tags, real coordinates, `OPEN WORK`, plus `DETAILS` for touch/coarse observations) with a thin leader line. Mouse click / keyboard Enter commits the work and opens Detail; touch/pen-without-hover is two-step per §8.1 (first tap observes only, no Detail/selection/Wheel-station change; second tap on the same Point or tapping `DETAILS` opens Detail; `OPEN WORK` stays the external link). Hover never commits selection or moves the Wheel; leaving closes the window; a background tap closes the observation; drag/swipe/pan/pinch is suppressed. On coarse/touch input a Point resolves a 44px-equivalent nearest-centre hit area while the visible 16px cross/dot stays unchanged. The thumbnail slot reserves its final dimensions with a dark instrument placeholder while loading and fades in only decoded artwork. On failure the first open keeps a dark `NO IMAGE` placeholder (never a white box) and the work action remains available; a repeated open of the same already-failed URL renders text-only, and the portrait Detail hides its thumbnail slot when no decoded image exists. 86/99 works carry an `img.youtube.com` thumbnail URL; the remaining 13/99 (including 5 YouTube watch/live URL forms the anchor metadata regex does not match) render text-only.
- Tag is multi-select OR; Year is single-select AND; `ALL YEARS` clears only Year. Non-matching works remain as very faint, inert ghost particles and are excluded from counts, the Wheel list and interaction. A real zero-result combination shows quiet recovery copy (`CLEAR TAG OR YEAR`) on the map, in the filter readout and in the Wheel.
- Layout bounds: the filter tag readout wraps inside its HUD column/box (never clips or crosses the Year control) and the desktop selection readout sits directly above the measured filter height, so 3–12 tags and the empty warning never rise into it. The desktop selection readout yields while the audio or Detail drawer is open. The desktop Wheel action row (toggle / Prev / Next) stays below the corpus readout at short heights (top >= 96px). On portrait phones the filter/audio/Detail/filter panels and above-anchored observation derive their top edge from the measured HUD column bottom + 8px, so keyboard hints and wrapped tag readouts cannot grow into them.
- Card and Tag-selector polish (2026-12-22 DEV-29): all cards (observation/caption/Wheel Card, Detail, audio drawer, Wheel rail/dock card) remove native scrollbars and horizontal scrolling; the Tag selector is a horizontal rotary wheel whose center station, cyan centre tick, edge fade, selected cyan dot/underline and drag/wheel/arrow/Home-End/Enter-Space/ALL TAGS interactions preserve the HUD A thin-instrument language. No boxes, pills, rings or boundary lines are added. The portrait tag panel uses a two-row lane (caption + `ALL TAGS` + Close above the full-width wheel) so it stays usable at 320px without covering the Year trigger.
- Star-dust population is 1392 particles (420 field + 900 arm + 72 audio-reactive), finer than the earlier 540; Reduced Motion freezes it. Cyan remains the only accent hue; the Lissajous and audio-reactive particles keep responding to audio.
- The Signal readout shows `STOPPED` while the unified archive freeze is active, regardless of whether the bottom Stop square or Setting Pause triggered it; `body.dataset.archiveAudio=stopped` mirrors that state and the bottom square (`Resume archive`) and Setting (`Resume`) labels stay synchronized. There is no audio-only `PAUSED` HUD state on `/archive-rebuild/`.
- The HUD design tokens (palette, stroke, type scale, spacing, motion) are owned by `src/styles/archive/hud.css`; `lib/archiveHud.ts` holds pure readout calculations and `lib/hudBrowser.ts` only reflects them into the DOM.

**Audio clock constraint:** the Signal readout's elapsed time and duration come from the real decoded Web Audio `AudioBuffer.duration` and the `AudioContext` sample clock driving the single source node (`getAudioReadout()` in `lib/audio/audioEngine.ts`). They are not synthetic values. Because playback uses Web Audio rather than an `<audio>` element, the clock reflects the context/buffer timeline rather than `<audio>.currentTime`; migrating to `<audio>` is not required. Elapsed time is integrated across Speed changes: each AudioContext interval contributes `dt × the playback rate in effect for that interval`, so changing Relativistic Shift (0–2) never retroactively rewrites elapsed time or resets it. The looping source wraps elapsed modulo the decoded duration; Speed 0 contributes no distance and freezes the readout at the current mid-track position. On `/archive-rebuild/`, stopping or pausing from either the bottom Stop square or Setting `#play-pause-btn` suspends the `AudioContext` at its current sample position, so elapsed/duration freeze there and `getAudioReadout().paused` is true while the archive is frozen; resuming continues from the same position. The legacy `/archive-trial/` audio-only Pause also suspends the context. Failures show `UNAVAILABLE` with `00:00 / 00:00`.

**Known data residuals (not changed by the HUD pass):** 5/99 works store scheme-less URLs (`youtube.com/watch?...`, `linkco.re/...`, `*.vercel.app`) in the static data; on `/archive-rebuild/` they resolve relative to the serving origin, so the selection `link` readout reports that serving host and `OPEN WORK` points at a same-origin 404 until the data URLs are normalized upstream.

The right-side overlay lane remains reserved so the compact audio scope and Work detail can coexist with the Wheel without covering each other. The central Graph remains the primary audio visualization.

---

# 10. Archive Wheel — confirmed interaction, current geometry candidate

## 10.1 Placement / shape — CONFIRMED direction A

The adopted shape is the **half-arc at the middle of the right edge**: align the centre of its circle with the Graph's horizontal axis and the viewport's right edge, rendering the **left half of the circle inside the viewport** (~180°, upper to lower arc) **with no enclosing boundary line**: when open, the radial labels float with no enclosing arc/rim; when collapsed, only fine fading arc ticks are shown, with no visible rim. Do not draw a filled panel, full ring, orbit dial, or opaque sidebar. The rejected B full-circle orbit dial (`?wheel=orbit`, `wheel-orbit`, orbit SVG/CSS/geometry/input) is removed from the codebase and must not be reintroduced as a hidden mode. On portrait phones the existing Browse dock replaces the desktop half-arc. The prior lower-right quarter arc remains the v8/v9 reference and is superseded for this preview; the original lower-left placement remains legacy.

## 10.2 Closed / open — retained visual contract

- Closed: show the plain `Wheel` label and fine fading arc ticks only, with no visible rim, without a label rule, filled button or ring. The expanded semicircular scroll area is inactive.
- Open: show radial work labels floating with no enclosing boundary line and without decorative strokes: no arc/rim line, no arc ticks, title prefixes, station rules or lines beside Close / step controls. Keep the transparent scroll and drag targets, the Graph axes and the visible keyboard focus indicator. Closing restores only the quiet arc ticks, not a line beside the label. The desktop idle Graph is centred. **The Wheel is a pure overlay (2026-12-21 latest owner rule): opening or closing it must not move, pan or zoom the Point Map / Graph, its Points, the axis intersection, coordinate plane, the Lissajous scope, the galaxy backdrop or any particle layer — translate stays 0 and scale stays 1 in both idle and open states, at every frame.** No camera push-in, zoom, parallax or shift is permitted. The Point Map / Graph horizontal centre (including the axis intersection) keeps its viewport-centre position in both open and closed states. Setting, Tag, Year, Stop, site identity, Contact and the reading overlays do not move with the Wheel. The Wheel's input surface and inertia are unchanged; the Graph stays sharp and undimmed. Reduced Motion rules still apply. The portrait Browse dock retains its own composition.
- Selection emphasis nuance: a committed selection gives that one Point its `.is-selected` styling (`scale(1.12)` around its fixed centre, so only that glyph's box grows slightly); every map, ambient, axis, plane and Lissajous box stays identical. The action row stays below the corpus readout (top >= 96px) at short desktop heights.
- Unified archive freeze (2026-12-22): the bottom-left Stop square and Setting Pause share one full-archive freeze (§4.4). While frozen, Wheel browse/step/close, cards, drawers and Point navigation remain usable; only the audio/ambient clock, visual animation, backdrop and faders are held. Stop/Setting labels and HUD `STOPPED` stay synchronized whichever control toggled the freeze.
- Only the work at the current central selection station receives pointer hover emphasis. Hovering a neighbouring title or its button must not enlarge it, change selection or open details. When another work moves to the centre, hover eligibility follows it. This is a visual rule: it does not disable existing click, tap or keyboard activation of neighbouring works.
- Labels follow the radius, perpendicular to the circumference, not tangent; flip orientation on the opposite side only as needed for readable text. The radial fan and its per-station rotation are deliberate; do not replace them with a single vertical column. Focus and nearby entries read first. Keep decorative ticks out of the hit area.
- The Wheel rail and portrait dock card clip content horizontally (`overflow-x: clip`) and show no native scrollbar; their titles wrap/clamp inside the station card and never scroll sideways (2026-12-22 DEV-29).

## 10.3 Input and shared work state — CONFIRMED

- Tag and Year filter the existing work set; the Map keeps existing coordinates; the Wheel lists/selects only the filtered set.
- Preserve mouse wheel, drag, touch/swipe and keyboard browsing as supported by the current product. Restrict input capture to intended controls; browsing should not steal clicks from the empty Graph field.
- Opening the Wheel alone commits the nearest visible work as the current selection and updates the selection readout, but does **not** open the contextual Card or Detail (the selected Point receives its `.is-selected` scale(1.12) emphasis around a fixed centre). Deliberate Wheel browsing/stepping selects the work at the station, highlights the same Point and shows its contextual Wheel Card without dimming the Graph. While the Wheel stays open, hovering/focusing a Point shows the transient observation window for that Point; when the observation dismisses, the Wheel Card for the current Wheel station is restored. Mouse click or keyboard Enter on a Point opens Detail; touch/pen-without-hover uses the §8.1 two-step contract (first tap observes only without moving the station; second tap on the same Point or `DETAILS` opens Detail; touch background tap dismisses the observation and collapses the Wheel with no stale Wheel Card, while a dismissal that leaves the Wheel open restores the Wheel Card for the current station). Touch hit targets stay ≥44px (including Wheel toggle/Prev/Next/Close, tag stations and audio faders). Explicit Wheel item activation selects the same Work ID and opens its detail; ordinary Point hover/focus is transient. Closing the Wheel preserves the selected Work ID, position, filter and visible Card/Detail; Escape dismisses the active content before collapsing the Wheel. The standalone Wheel never dims the Graph.
- Don't make scroll/drag or animation essential; provide visible or keyboard equivalents and verify the Reduced Motion final state.

## 10.4 Scroll area, pickup and stopping — CONFIRMED for `/archive-rebuild/`

- When open, the scroll area is the **interior of the visible semicircle**, centred on the right viewport edge and extending left into the page. The first vertical wheel/trackpad input on empty space above, between or below titles must work without a prior title or track hit. Use the rendered radius at the current viewport; the corners of the enclosing rectangle are outside. This is an input region, not a filled visual panel.
- An unmoving pointer must keep working as labels pass beneath it. Process each packet once. Do not turn the region into a click/tap shield: Points, cards, drawers, links, controls, text entry and browser zoom keep their own interactions. Do not intercept ordinary page scrolling outside the Wheel or when it is closed. Clicking the visible title opens that exact work, including at compact widths.
- Show fractional travel from the first light input and continue on subsequent paints; no pause waiting to decide if a gesture has ended. Accumulate intentional same-direction weak or spaced packets, but do not turn isolated noise or alternating jitter into an extra selection. Do not solve this by amplifying every delta.
- Estimate velocity from distance over elapsed time. A fast burst coasts after release, slows, then settles by only the fractional distance to the work nearest the natural stopping point; a slow gesture with the same total travel need not coast as far. Interpolating to the last input target alone is not inertia. Do not double-amplify a single large input or a device-generated deceleration tail. Reverse from the rendered position immediately. At the list ends, on closing, filtering, confirmation or cancellation, do not resurrect motion/selection. Reduced Motion has no autonomous coast.
- Acceptance uses native browser inputs from rest: sample upper/middle/lower passive space, a rectangle corner beyond the arc and the same point when closed. Record input-to-first-motion, the next visible motion, packet count, selected ID and final station. Include fixed-pointer `+8px ×12`, slow forward/back inputs, jitter, fast/slow equal travel, reversals and cancellation. An integer endpoint alone is not proof of smooth pickup. Browser automation is not a physical-device comfort test.

---

# 11. Persistent identity and utilities — CONFIRMED minimal

Allowed persistent elements outside drawers:

- Talich Helfen identity
- Composer / Arranger label
- minimal Contact action
- minimal Tag/Year trigger strip during the provisional top-filter pass
- the five direction-A HUD readouts (corpus / filter / selection / signal / mode) and thin icon+caption controls

On narrow portrait phones the HUD readouts stack in one right-edge column. The selection strip yields to a bottom observation/Detail card or the open audio drawer (which already show the same work), and yields to the open Wheel dock when the viewport is short/narrow (≤360px wide or ≤620px tall) so it never overlaps the map's bottom axis label; elsewhere it stays above the dock.

These must remain visually secondary to the central Graph. Keep real contact information and existing credits; the exact Contact action is open. Retain available thumbnail and credits without inventing missing values; the missing-thumbnail appearance and touch detail layout remain open.

---

# 12. Visual language — CONFIRMED

The visual target is not a generic sci-fi dashboard.

Target character:

**quiet technical observation instrument**

Use:

- near-black neutral base
- silver / cool neutral text and lines
- restrained cyan for active/selected state
- thin strokes
- major/minor ticks
- calibrated geometry
- precise micro typography
- selective density
- large areas of visual quiet around the Graph

Avoid:

- large permanent panels
- full-height sidebars
- large button grids
- rounded dashboard cards
- thick neon borders
- excessive glow
- fake scientific values
- decorative telemetry without real meaning
- central spaghetti line visualizer
- UI elements that visually outweigh the Graph


## 12.1 Spacing / keyline discipline — CONFIRMED

**Text controls and overlays on `/archive-rebuild/`.** A label stands on its own: do not prefix or suffix Setting, Wheel, Enter, Contact, playback, navigation or work links with decorative lines. Apply the same rule to Tag / Year and each choice. Setting, Filter, Point preview and Detail have no enclosing border or hard-edged panel fill; group related content with type and spacing. A subtle backing for readability should fade to transparent before its edges. Represent state clearly (e.g. selected filter vs. keyboard focus vs. playing/frozen). Keep accessible names, hit targets, touch activation without hover, visible keyboard focus and reduced-motion support. Only the central work label gets pointer hover emphasis (§10.2). Keep lines that convey data or make a control usable: slider tracks and thumbs, meter, waveform, Graph axes and Point crosses. Thumbnails remain images, not buttons restyled as words.

All visual mocks and future implementation candidates must use a shared spacing/keyline system.

- Align outer margins and repeated UI groups to common keylines.
- When no stronger reference or component rule exists, use an **8px base grid**.
- Preferred default spacing steps: `8 / 16 / 24 / 32` px.
- Do not introduce arbitrary offsets merely to make one local element look correct.
- Optical correction is allowed when text metrics or radial geometry require it, but the parent alignment/keyline should still be traceable to the 8px system.
- For the current 1600×1000 desktop mock, use `32px` as the default outer UI margin unless the central Graph centering requirement overrides it.

## 12.2 Background spatial texture — CONFIRMED

A flat, screen-space dot grid is not part of the current visual language.

- Do not cover the entire viewport with a uniform XY dot matrix.
- Default background should remain near-black and visually quiet.
- If point texture is reintroduced, it must communicate **depth / Z-space**, not merely a flat XY grid.
- The pseudo-particle environment sits behind the Graph; perspective size/opacity may suggest depth without moving this layer in front of Points.
- Depth particles must remain visually weaker than Work Points and the central Lissajous field.
- Tune the depth field down if it harms Graph readability. A static quiet fallback is preferable to a decorative flat grid or essential motion.

---

# 13. Desktop-first reference composition — CURRENT FIRST PASS

For the next HTML pass at 1600×1000:

```text
┌───────────────────────────────────────────────────────┐
│ identity        [ TAG ]   [ YEAR ]          contact   │
│                                                       │
│          ┌─────────────────────────────┐              │
│ AUDIO ◀  │                             │   WORK /     │
│ drawer   │        CENTRAL GRAPH        │   SCOPE ▶    │
│ overlay  │        1:1 square           │   drawer     │
│          │    Lissajous particles      │   overlay    │
│          │       + Work Points         │              │
│          │                             │              │
│          └─────────────────────────────┘              │
│                                                       │
│               Archive: right-centre half-arc trial   │
└───────────────────────────────────────────────────────┘
```

The drawn rectangle above is only diagrammatic. **Do not draw an actual border around the Graph.**

Default screenshot for review should show:

- central square Graph clearly dominant
- Audio drawer closed
- Work/Scope drawer closed
- Tag/Year compact at top
- Wheel either closed or minimally visible

Additional review screenshot:

- Audio drawer open
- Wheel open right-centre half-arc candidate
- work selected / right detail drawer open

---

# 14. Legacy conflict table

The following older rules are explicitly superseded.

| Older rule | Current rule |
|---|---|
| Works Map inside a bordered square/panel | Graph has no visible container border |
| Audio HUD permanently on the right | Audio controls live in left overlay drawer |
| Archive Wheel on lower-left | Right-centre geometry is the current preview candidate; lower-right is the v8/v9 reference |
| Solid disc / opaque half-circle / side panel | thin right-centre half-arc for the current preview, without a filled panel |
| Wheel as circular panel/disc | Wheel is line/tick/label overlay only |
| Filter as multi-row button grid | Tag and Year are separate compact controls; placement provisional |
| Full detail card as the only surface, or preview suppressed entirely | clickable compact card on Point hover/focus; full detail uses an overlay drawer |
| Strong continuous Lissajous line | Lissajous is particle-based / point-cloud-like |
| Old volume meter described as random | live analyser-backed meter in current code is authoritative |
| Map hover changes persistent selection | current Decision: hover/focus is preview; persistent selection remains separate |
| Right-side layout defines Graph width | drawers overlay and never resize/recenter Graph |

---

# 15. Engineering invariants retained from current code

Unless this specification explicitly changes them, preserve:

- existing Works data source and fields
- x/y mapping semantics
- Tag / Year filtering logic
- filtered works only in Archive Wheel
- current Audio Engine
- actual analyser data path
- existing selectedWork store where appropriate
- existing wheel input quality
- point floating
- Reduced Motion final-state correctness
- no new work metadata solely for visual redesign

---

## 15.1 Product decisions deliberately left open

- Audio failure handling and final Mute behaviour (Q01/Q02); the `/archive-rebuild/` Stop/Pause unification is settled in §4.4 while legacy `/archive-trial/` keeps audio-only pause. No silent policy substitution.
- Relativistic Shift mapping and tuning (Q03–Q05); Three.js adoption is still a measured comparison, not a requirement for controls, cards, or text.
- Whether Map hover drives a transient Wheel highlight or no Wheel change, and which work, if any, is formally selected at initial entry (Q06/Q07). Hover never changes persistent selection.
- Contact action, narrow-screen card layout, and missing-thumbnail presentation (Q08/Q10/Q11). Q09 is settled: do not add work metadata merely to support this redesign; do not fabricate credits or precision dates.
- Year-as-travel/depth is a visual candidate. Filtering preserves work x/y; an actual layout change requires a separate decision and must not leave Reduced Motion in an intermediate or stale state.

# 16. First implementation pass

## Closed-state-first gate — CURRENT

Before designing any open drawer / expanded Wheel state, finish and review the **fully closed default state**.

Closed-state pass requirements:

- Audio drawer closed
- Work/detail drawer closed
- Archive Wheel closed
- central Graph fully visible and unchanged
- no Graph corner marks
- closed Audio trigger is a micro edge indicator; no persistent WORK launcher
- closed Archive terminal uses its line-and-word trigger and fading ticks, not a visible rim or large rectangular button
- no open-state composition should be treated as accepted until the closed state is approved



The next pass is primarily a **visual-structure implementation**.

Do not add unrelated product features.

Order:

1. build the centered 1:1 Graph shell with no corner brackets
2. render existing Work Points inside it
3. convert stereo Lissajous into particle rendering
4. add compact provisional Tag / Year top overlay
5. add closed left Audio drawer trigger
6. link work selection to the detail drawer; do not add a persistent WORK trigger
7. prototype the right-centre Archive trigger, aligned to the Graph axis
8. prototype the open right-centre half-arc
9. implement left Audio drawer open state
10. implement selected Work right drawer state
11. capture review screenshots

Do not proceed to production polish until the visual structure is accepted.

---

# 17. Acceptance for this visual pass

At 1600×1000:

- Graph center equals viewport center
- Graph width equals Graph height
- Graph is the strongest visual object
- Lissajous reads as particles / point field, not spaghetti line
- no persistent sidebar
- opening drawers does not move the Graph
- Audio opens from left
- Work detail opens as overlay, provisionally right
- on the current geometry trial, the Wheel centre aligns with the Graph horizontal axis at the right edge
- only the inward half-arc is shown, without a background panel or blur from the Wheel itself
- no circular Wheel panel
- Tag and Year are separate
- no multi-row filter grid
- no contradictory old layout rule is reintroduced
- mouse can move slowly Point → gap → card → work link; keyboard and touch can reach the same work without changing coordinate placement
- Opening the Wheel alone does not show a Card. Deliberate browsing moves neighboring labels together through the fixed station, and each station crossing keeps the current Work, active Point and Card in sync. Rapid input must not collapse the visible labels or leave a dead zone on reversal. With Reduced Motion, go directly to the new station. Filtered-out items cannot open a Card by pointer or keyboard.

Return screenshots of:
1. default / drawers closed
2. Audio drawer open
3. Archive Wheel open
4. selected Work / detail drawer open

This visual pass should be reviewed before any further HUD-density expansion.
