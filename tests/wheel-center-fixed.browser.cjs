// Real-Chrome regression for the Wheel camera centre and restored radial labels.
// Covers Wheel closed -> open -> browsed -> closed without horizontal Graph/backdrop drift,
// and verifies the clean Wheel labels follow the radius with per-station rotation.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const live = process.env.TH_PREVIEW_URL;
const url = new URL(live || 'http://candidate.test/archive-rebuild/');
const dist = path.resolve(__dirname, '../dist');
const round = n => Math.round(n * 100) / 100;
const near = (actual, expected, tolerance, message) => {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `${message}: expected ${expected} ±${tolerance}, got ${actual}`);
};

async function measure(page) {
  return page.evaluate(() => {
    const box = el => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    };
    const cx = b => b[0] + b[2] / 2;
    const map = document.querySelector('#map-target');
    const wheel = document.querySelector('#archive-wheel');
    const arc = document.querySelector('.archive-wheel__trial-arc');
    const ambient = document.querySelector('#trial-ambient');
    const mapStyle = getComputedStyle(map);
    const ambientStyle = getComputedStyle(ambient);
    const controls = ['.trial-audio-launcher', '[data-trial-panel="tag"]', '[data-trial-panel="year"]',
      '[data-archive-stop]', '#site-shell > header', '.contact-bar', '#site-shell > footer'];
    const labels = [...document.querySelectorAll('[data-wheel-work]')].filter(el => {
      const cs = getComputedStyle(el);
      return el.style.visibility === 'visible' && +cs.opacity > .05;
    }).map(el => {
      const cs = getComputedStyle(el);
      const m = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform);
      return {
        index: Number(el.dataset.wheelIndex),
        id: el.dataset.workId,
        selected: el.classList.contains('is-selected'),
        rotationDeg: Math.atan2(m.b, m.a) * 180 / Math.PI,
        scale: Math.hypot(m.a, m.b),
        matrixE: m.e,
        matrixF: m.f,
        offsetHeight: el.offsetHeight,
        opacity: +cs.opacity,
        pointerEvents: cs.pointerEvents,
        transform: el.style.transform,
        box: box(el),
      };
    }).sort((a, b) => a.index - b.index);
    return {
      map: box(map), axis: box(document.querySelector('[data-axis-lines]')),
      plane: box(document.querySelector('.work-coordinate-plane')),
      galaxy: box(document.querySelector('#archive-galaxy')),
      ambient: box(ambient),
      mapTranslate: mapStyle.translate, mapScale: mapStyle.scale, mapFilter: mapStyle.filter,
      ambientTranslate: ambientStyle.translate, ambientScale: ambientStyle.scale,
      arc: box(arc), wheelOpen: !wheel.classList.contains('is-collapsed'),
      wheelOffset: Number(wheel.dataset.wheelOffset),
      ui: controls.map(selector => {
        const el = document.querySelector(selector);
        return el ? box(el) : null;
      }),
      labels,
      portraitDock: matchMedia('(max-width: 600px) and (orientation: portrait)').matches,
      pointerCoarse: matchMedia('(pointer: coarse)').matches,
      hoverNone: matchMedia('(hover: none)').matches,
    };
  }).then(s => ({
    ...s,
    cx: b => b[0] + b[2] / 2,
  }));
}

function zeroTranslate(value) {
  return value === 'none' || /^0(?:px)?(?:\s+0(?:px)?)?$/.test(value.trim());
}
function scaleValue(value) {
  if (!value || value === 'none') return 1;
  return parseFloat(value);
}
function deltaBox(a, b) {
  if (a === null || b === null) return a === b ? 0 : Infinity;
  return Math.max(...a.map((v, i) => Math.abs(v - b[i])));
}
function checkCentered(state, width, label) {
  near(state.cx(state.map), width / 2, .5, `${label}: Point Map center x`);
  near(state.cx(state.axis), width / 2, .5, `${label}: axis intersection x`);
  near(state.cx(state.plane), width / 2, .5, `${label}: coordinate plane center x`);
  near(state.cx(state.galaxy), width / 2, .5, `${label}: galaxy backdrop center x`);
  near(state.cx(state.ambient), width / 2, .5, `${label}: ambient backdrop center x`);
}
function checkRadial(labels, arc, wheelOffset, width, message) {
  const compact = width <= 760;
  const step = compact ? .90 : .30;
  const radius = arc[2];
  const stationRadius = radius - 6;
  let rotated = 0;
  let maxRotError = 0, maxXError = 0, maxYError = 0;
  const anchors = [];
  for (const l of labels) {
    const distance = l.index - wheelOffset;
    const angle = distance * step;
    const expectedRotation = -angle * 180 / Math.PI;
    const expectedX = -stationRadius * Math.cos(angle);
    const expectedY = stationRadius * Math.sin(angle) - l.offsetHeight / 2;
    const rotError = Math.abs(l.rotationDeg - expectedRotation);
    maxRotError = Math.max(maxRotError, rotError);
    maxXError = Math.max(maxXError, Math.abs(l.matrixE - expectedX));
    maxYError = Math.max(maxYError, Math.abs(l.matrixF - expectedY));
    assert.ok(rotError < .15,
      `${message}: label ${l.index} rotation ${l.rotationDeg.toFixed(2)}deg expected ${expectedRotation.toFixed(2)}deg`);
    assert.ok(Math.abs(l.matrixE - expectedX) < .3,
      `${message}: label ${l.index} radial x ${l.matrixE.toFixed(2)} expected ${expectedX.toFixed(2)}`);
    assert.ok(Math.abs(l.matrixF - expectedY) < .3,
      `${message}: label ${l.index} radial y ${l.matrixF.toFixed(2)} expected ${expectedY.toFixed(2)}`);
    if (Math.abs(expectedRotation) > 1) rotated++;
    anchors.push(arc[0] + arc[2] + l.matrixE);
  }
  assert.ok(rotated >= 2, `${message}: radial fan rotates neighbouring labels`);
  assert.ok(Math.max(...anchors) - Math.min(...anchors) > 20,
    `${message}: radial labels fan across the arc instead of one vertical column`);
  return {rotated, maxRotError: round(maxRotError), maxXError: round(maxXError), maxYError: round(maxYError),
    anchorSpread: round(Math.max(...anchors) - Math.min(...anchors))};
}

async function exercise(browser, { width, height, touch, reducedMotion }) {
  const name = `${width}x${height}-${touch ? 'touch' : 'mouse'}-${reducedMotion}`;
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: touch, hasTouch: touch, reducedMotion, serviceWorkers: 'block',
  });
  try {
    await context.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.origin !== url.origin) return r.abort();
      if (live) return r.continue();
      const f = path.resolve(dist, '.' + decodeURIComponent(u.pathname) + (u.pathname.endsWith('/') ? 'index.html' : ''));
      return f.startsWith(dist + path.sep) && fs.existsSync(f) ? r.fulfill({ path: f }) : r.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const resp = await page.goto(url.href);
    if (!live) assert.equal(resp.status(), 200);
    const overlay = page.locator('#start-overlay');
    if (touch) await overlay.tap(); else await overlay.click();
    await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
    await page.waitForTimeout(300);
    const toggle = page.locator('[data-wheel-toggle]');
    const act = async locator => touch ? locator.tap() : locator.click();

    const idle = await measure(page);
    const portraitDock = idle.portraitDock;
    if (touch) assert.ok(idle.pointerCoarse, `${name}: touch context exposes coarse pointer`);
    checkCentered(idle, width, `${name} closed`);
    assert.ok(zeroTranslate(idle.mapTranslate), `${name}: closed map translate ${idle.mapTranslate}`);
    assert.ok(zeroTranslate(idle.ambientTranslate), `${name}: closed ambient translate ${idle.ambientTranslate}`);
    near(scaleValue(idle.mapScale), 1, .001, `${name}: closed map scale`);
    near(scaleValue(idle.ambientScale), 1, .001, `${name}: closed ambient scale`);
    assert.equal(idle.mapFilter, 'none', `${name}: Wheel standalone never dims the Graph`);

    await act(toggle);
    const openedFrames = [];
    for (let i = 0; i < 10; i++) {
      await page.waitForTimeout(40);
      openedFrames.push(await measure(page));
    }
    await page.waitForTimeout(520);
    const open = await measure(page);
    assert.equal(open.wheelOpen, true, `${name}: Wheel opens`);
    assert.equal(open.mapFilter, 'none', `${name}: Wheel standalone never blurs/dims`);
    for (const [i, state] of [...openedFrames, open].entries()) {
      checkCentered(state, width, `${name} open frame ${i}`);
      assert.ok(zeroTranslate(state.mapTranslate), `${name}: open map translate ${state.mapTranslate}`);
      assert.ok(zeroTranslate(state.ambientTranslate), `${name}: open ambient translate ${state.ambientTranslate}`);
      assert.ok(deltaBox(state.map, idle.map) < .5, `${name}: Wheel is an overlay, map never moves or zooms at open frame ${i}`);
      assert.ok(deltaBox(state.galaxy, idle.galaxy) < .5, `${name}: backdrop never moves or zooms at open frame ${i}`);
    }
    // Latest owner rule: Wheel open/close never moves or scales the Map/Graph/backdrop.
    const expectedScale = 1;
    near(scaleValue(open.mapScale), expectedScale, .001, `${name}: open map scale stays 1`);
    near(scaleValue(open.ambientScale), expectedScale, .001, `${name}: open ambient scale stays 1`);
    if (reducedMotion === 'reduce' && !portraitDock) {
      assert.ok(deltaBox(openedFrames[0].map, open.map) < .5, `${name}: Reduce finishes camera instantly`);
      assert.ok(deltaBox(openedFrames[0].galaxy, open.galaxy) < .5, `${name}: Reduce finishes backdrop instantly`);
    }
    // Fixed controls never move while the Wheel opens or closes.
    const fixedControls = portraitDock ? idle.ui.slice(0, 5) : idle.ui;
    for (const [i, state] of [...openedFrames, open].entries()) {
      state.ui.forEach((rest, index) => {
        if (portraitDock && index >= 5) return;
        assert.ok(deltaBox(rest, fixedControls[index]) < .5,
          `${name}: UI control ${index} drifted at open frame ${i}`);
      });
    }
    let browse = null;
    if (portraitDock) {
      assert.ok(deltaBox(idle.map, open.map) < .5 && deltaBox(idle.galaxy, open.galaxy) < .5,
        `${name}: portrait Browse dock leaves the Graph and backdrop unchanged`);
      assert.ok(open.labels.length >= 1, `${name}: portrait dock shows the selected label`);
      const selected = open.labels.find(l => l.selected);
      assert.ok(selected, `${name}: portrait dock label is selected`);
      assert.ok(selected.transform === '' || selected.transform === 'none', `${name}: portrait dock label is untransformed`);
      assert.ok(selected.box[0] >= 0 && selected.box[0] + selected.box[2] <= width + .5,
        `${name}: portrait dock label stays inside the viewport`);
      near(selected.rotationDeg, 0, .01, `${name}: portrait dock label rotation`);
    } else {
      assert.ok(deltaBox(open.map, idle.map) < .5, `${name}: open Wheel leaves the Graph completely unmoved and unscaled`);
      assert.ok(deltaBox(open.galaxy, idle.galaxy) < .5, `${name}: open Wheel leaves the backdrop completely unmoved and unscaled`);
      assert.ok(open.labels.length >= 3, `${name}: open Wheel shows multiple work labels`);
      const radial = checkRadial(open.labels, open.arc, open.wheelOffset, width, `${name} open`);
      const selected = open.labels.find(l => l.selected);
      assert.ok(selected, `${name}: open Wheel marks the selected station`);
      near(selected.matrixE, -(open.arc[2] - 6), .3, `${name}: selected label keeps the station anchor`);
      // Real browsing through Next updates the station and keeps radial geometry.
      const firstIndex = selected.index;
      await act(page.locator('[data-wheel-step="1"]'));
      await page.waitForFunction(previous => {
        const el = document.querySelector('[data-wheel-work].is-selected');
        return el && el.dataset.wheelIndex !== String(previous);
      }, firstIndex);
      await page.waitForTimeout(750);
      const afterStep = await measure(page);
      assert.equal(afterStep.wheelOpen, true, `${name}: step keeps Wheel open`);
      checkCentered(afterStep, width, `${name} after browsing`);
      near(afterStep.wheelOffset, firstIndex + 1, .05, `${name}: station commits after step`);
      const browsed = checkRadial(afterStep.labels, afterStep.arc, afterStep.wheelOffset, width, `${name} browsed`);
      const browsedSelected = afterStep.labels.find(l => l.selected);
      assert.ok(browsedSelected && Math.abs(browsedSelected.rotationDeg) < .15,
        `${name}: newly selected station sits upright at rotation 0`);
      browse = {firstIndex, newIndex:browsedSelected.index, offset:round(afterStep.wheelOffset), radial, browsed};
    }

    await act(toggle);
    await page.waitForTimeout(560);
    const closed = await measure(page);
    assert.equal(closed.wheelOpen, false, `${name}: Wheel closes`);
    checkCentered(closed, width, `${name} re-closed`);
    assert.ok(zeroTranslate(closed.mapTranslate), `${name}: re-closed map translate ${closed.mapTranslate}`);
    assert.ok(zeroTranslate(closed.ambientTranslate), `${name}: re-closed ambient translate ${closed.ambientTranslate}`);
    near(scaleValue(closed.mapScale), 1, .001, `${name}: re-closed map scale`);
    near(scaleValue(closed.ambientScale), 1, .001, `${name}: re-closed ambient scale`);
    assert.ok(deltaBox(closed.map, idle.map) < .5, `${name}: Graph bounds restored on close`);
    assert.ok(deltaBox(closed.galaxy, idle.galaxy) < .5, `${name}: backdrop bounds restored on close`);
    for (let index = 0; index < idle.ui.length; index++) {
      if (portraitDock && index >= 5) continue;
      assert.ok(deltaBox(closed.ui[index], idle.ui[index]) < .5, `${name}: UI control ${index} restored on close`);
    }
    assert.equal(closed.mapFilter, 'none', `${name}: closed Wheel has no dim`);
    assert.deepEqual(errors, [], `${name}: no page errors`);
    const summary = {
      name, width, height, touch, reducedMotion, pointerCoarse:idle.pointerCoarse, hoverNone:idle.hoverNone,
      portraitDock,
      closedMapCenter:round(idle.cx(idle.map)), openMapCenter:round(open.cx(open.map)),
      reclosedMapCenter:round(closed.cx(closed.map)),
      maxFrameMapCenterShift:round(Math.max(...[...openedFrames, open].map(s => Math.abs(s.cx(s.map) - width / 2)))),
      maxFrameGalaxyCenterShift:round(Math.max(...[...openedFrames, open].map(s => Math.abs(s.cx(s.galaxy) - width / 2)))),
      idleMapWidth:round(idle.map[2]), openMapWidth:round(open.map[2]), closedMapWidth:round(closed.map[2]),
      idleGalaxyWidth:round(idle.galaxy[2]), openGalaxyWidth:round(open.galaxy[2]),
      openMapTranslate:open.mapTranslate, openAmbientTranslate:open.ambientTranslate,
      openMapScale:open.mapScale, openAmbientScale:open.ambientScale,
      openLabelCount:open.labels.length, browse,
    };
    console.log(`PASS ${name}: map cx ${summary.closedMapCenter} -> ${summary.openMapCenter} -> ${summary.reclosedMapCenter}, frame drift ${summary.maxFrameMapCenterShift}px, backdrop drift ${summary.maxFrameGalaxyCenterShift}px, map scale ${round(open.map[2] / idle.map[2])}x (fixed 1x)${browse ? `, radial labels ${open.labels.length} (rotated ${browse.radial.rotated}, anchor spread ${browse.radial.anchorSpread}px), browsed ${browse.firstIndex}->${browse.newIndex}` : `, portrait dock label ${open.labels.length}`}`);
    return summary;
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, headless: true,
    args: ['--no-proxy-server', '--mute-audio', '--disable-background-networking'],
  });
  try {
    const results = [];
    for (const args of [
      { width: 1440, height: 900, touch: false, reducedMotion: 'no-preference' },
      { width: 1097, height: 887, touch: false, reducedMotion: 'no-preference' },
      { width: 1097, height: 887, touch: true, reducedMotion: 'no-preference' },
      { width: 390, height: 844, touch: true, reducedMotion: 'no-preference' },
      { width: 320, height: 570, touch: true, reducedMotion: 'no-preference' },
      { width: 1440, height: 900, touch: false, reducedMotion: 'reduce' },
    ]) results.push(await exercise(browser, args));
    const digest = live ? 'live-preview' : createHash('sha256').update(fs.readFileSync(path.join(dist, 'archive-rebuild/index.html'))).digest('hex');
    console.log(`Wheel centre fixed + radial labels: ${results.length} cases PASS (${digest})`);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
