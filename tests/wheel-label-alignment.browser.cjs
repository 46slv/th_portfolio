// Regression for the 2026-12-21 owner correction: Wheel work labels must share
// one horizontal anchor and stack vertically (no radial fan / staircase shift).
// Real Chrome input only. TH_PREVIEW_URL, CHROME_PATH, PLAYWRIGHT_CORE optional.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const url = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4282/archive-rebuild/');
assert(['127.0.0.1', 'localhost'].includes(url.hostname), 'local preview only');

function measureWheelLabels() {
  const wheel = document.querySelector('#archive-wheel');
  const wr = wheel.getBoundingClientRect();
  const dock = matchMedia('(max-width: 600px) and (orientation: portrait)').matches;
  const items = [...document.querySelectorAll('[data-wheel-work]')].filter((item) => {
    if (item.classList.contains('is-hidden')) return false;
    const style = getComputedStyle(item);
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
  });
  const labels = items.map((item) => {
    const rect = item.getBoundingClientRect();
    const style = getComputedStyle(item);
    const matrix = new DOMMatrix(style.transform === 'none' ? 'matrix(1,0,0,1,0,0)' : style.transform);
    return {
      index: Number(item.dataset.wheelIndex),
      selected: item.classList.contains('is-selected'),
      left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      anchorX: dock ? rect.left : wr.right + matrix.e,
      rotation: Math.atan2(matrix.b, matrix.a),
      titleFont: parseFloat(getComputedStyle(item.querySelector('.archive-wheel__title')).fontSize),
      yearFont: parseFloat(getComputedStyle(item.querySelector('.archive-wheel__year')).fontSize),
    };
  });
  const overlaps = [];
  for (let i = 0; i < labels.length; i += 1) for (let j = i + 1; j < labels.length; j += 1) {
    const a = labels[i], b = labels[j];
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox > 0.5 && oy > 0.5) overlaps.push([a.index, b.index, Math.round(ox * 10) / 10, Math.round(oy * 10) / 10]);
  }
  const selected = labels.find((label) => label.selected) || null;
  const neighbor = labels.find((label) => !label.selected) || null;
  return {
    dock, viewport: { width: innerWidth, height: innerHeight },
    wheel: { left: wr.left, right: wr.right, top: wr.top, bottom: wr.bottom, width: wr.width, height: wr.height },
    offset: Number(wheel.dataset.wheelOffset),
    selectedId: selected ? items.find((item) => item.classList.contains('is-selected'))?.dataset.workId ?? null : null,
    visibleCount: labels.length, labels, overlaps,
    card: !document.querySelector('#point-preview').hidden,
    detail: !document.querySelector('#trial-detail').hidden,
    filters: {
      map: getComputedStyle(document.querySelector('#map-target')).filter,
      ambient: getComputedStyle(document.querySelector('#trial-ambient')).filter,
      lissajous: getComputedStyle(document.querySelector('#map-lissajous')).filter,
    },
    fonts: { selectedTitle: selected?.titleFont ?? null, neighborTitle: neighbor?.titleFont ?? null, year: labels[0]?.yearFont ?? null },
  };
}

function assertAligned(state, label, expectedAnchor) {
  assert.ok(state.visibleCount >= (state.dock ? 1 : 2), `${label}: visible labels (${state.visibleCount})`);
  if (state.dock) {
    assert.equal(state.visibleCount, 1, `${label}: portrait dock shows the selected station only`);
  } else {
    const anchors = state.labels.map((item) => item.anchorX);
    const lefts = state.labels.map((item) => item.left);
    const anchorSpread = Math.max(...anchors) - Math.min(...anchors);
    const leftSpread = Math.max(...lefts) - Math.min(...lefts);
    assert.ok(anchorSpread <= 0.5, `${label}: common horizontal anchor spread ${anchorSpread}px`);
    assert.ok(leftSpread <= 0.5, `${label}: label left edges spread ${leftSpread}px`);
    assert.ok(state.labels.every((item) => Math.abs(item.rotation) < 0.002),
      `${label}: labels are not rotated (${state.labels.map((item) => item.rotation).join(', ')})`);
    if (expectedAnchor !== undefined) {
      assert.ok(Math.abs(anchors[0] - expectedAnchor) <= 0.5,
        `${label}: anchor ${anchors[0]} stays at ${expectedAnchor} across browsing`);
    }
    assert.equal(state.fonts.selectedTitle, 15, `${label}: selected title font stays 15px`);
    assert.equal(state.fonts.neighborTitle, 13, `${label}: neighbour title font stays 13px`);
    assert.equal(state.fonts.year, 11, `${label}: year font stays 11px`);
  }
  if (state.dock) assert.equal(state.fonts.selectedTitle, 16, `${label}: dock title font stays 16px`);
  assert.deepEqual(state.overlaps, [], `${label}: no overlapping label boxes`);
  for (const item of state.labels) {
    assert.ok(item.left >= -0.5 && item.right <= state.viewport.width + 0.5,
      `${label}: label ${item.index} horizontally inside viewport ${JSON.stringify(item)}`);
    assert.ok(item.top >= -0.5 && item.bottom <= state.viewport.height + 0.5,
      `${label}: label ${item.index} vertically inside viewport ${JSON.stringify(item)}`);
  }
  return state.labels[0] ? state.labels[0].anchorX : undefined;
}

function wheelSampler() {
  window.__wheelMeasure = window.__measureWheelLabels;
  window.__wheelAlignSamples = [];
  window.__wheelAlignSampling = true;
  const sample = () => {
    if (!window.__wheelAlignSampling) return;
    window.__wheelAlignSamples.push(window.__wheelMeasure());
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

function stopWheelSampler() {
  window.__wheelAlignSampling = false;
  return window.__wheelAlignSamples;
}

async function exercise(browser, viewport, { touch = false, label }) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: touch, hasTouch: touch, reducedMotion: 'no-preference', serviceWorkers: 'block',
  });
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    return target.origin === url.origin ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(`window.__measureWheelLabels = ${measureWheelLabels.toString()};`);
  try {
    await page.goto(url.href);
    const overlay = page.locator('#start-overlay');
    if (touch) await overlay.tap(); else await overlay.click();
    await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
    await page.waitForTimeout(300);
    const toggle = page.locator('[data-wheel-toggle]');
    if (touch) await toggle.tap(); else await toggle.click();
    await page.waitForTimeout(520);
    const measure = () => page.evaluate(() => window.__measureWheelLabels());
    const press = (locator) => touch ? locator.tap() : locator.click();
    const opened = await measure();
    assert.equal(opened.detail, false, `${label}: opening Wheel alone opens no detail`);
    assert.deepEqual(opened.filters, { map: 'none', ambient: 'none', lissajous: 'none' },
      `${label}: standalone Wheel neither dims nor blurs the Graph`);
    const anchor = assertAligned(opened, `${label} opened`);

    // Prev/Next keep the same anchor while only the station changes.
    const beforeNext = opened.selectedId;
    await press(page.locator('[data-wheel-step="1"]'));
    await page.waitForTimeout(420);
    const next = await measure();
    assert.notEqual(next.selectedId, beforeNext, `${label}: Next advances the station`);
    assertAligned(next, `${label} next`, anchor);
    assert.equal(next.detail, false, `${label}: Next opens no detail`);
    assert.equal(next.card, true, `${label}: Next updates the contextual Card`);
    await press(page.locator('[data-wheel-step="-1"]'));
    await page.waitForTimeout(420);
    const previous = await measure();
    assert.equal(previous.selectedId, beforeNext, `${label}: Previous returns to the prior station`);
    assertAligned(previous, `${label} previous`, anchor);

    // Keyboard navigation keeps labels on the same column.
    await page.locator('#archive-wheel').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(380);
    const keyboard = await measure();
    assert.notEqual(keyboard.selectedId, beforeNext, `${label}: ArrowDown moves the station`);
    assertAligned(keyboard, `${label} keyboard`, anchor);

    if (!opened.dock && !touch) {
      const box = await page.locator('[data-wheel-work].is-selected').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const beforeWheel = keyboard.selectedId;
      await page.evaluate(wheelSampler);
      await page.mouse.wheel(0, 110);
      await page.waitForFunction((id) => document.querySelector('[data-wheel-work].is-selected')?.dataset.workId !== id,
        beforeWheel, { timeout: 2500 });
      await page.waitForTimeout(760);
      const samples = await page.evaluate(stopWheelSampler);
      assert.ok(samples.length >= 4, `${label}: scroll frames sampled (${samples.length})`);
      for (const frame of samples) assertAligned(frame, `${label} scroll frame`, anchor);
      const settled = await measure();
      assert.notEqual(settled.selectedId, beforeWheel, `${label}: wheel scroll advances the station`);
      assert.equal(settled.detail, false, `${label}: wheel scroll opens no detail`);
    }

    if (!opened.dock && touch) {
      const pos = await page.evaluate(() => {
        const track = document.querySelector('[data-trial-track]');
        for (let i = 10; i < 90; i += 1) {
          const point = track.getPointAtLength(track.getTotalLength() * i / 100).matrixTransform(track.getScreenCTM());
          const x = Math.floor(point.x), y = Math.floor(point.y);
          if (document.elementFromPoint(x, y) === track) return { x, y };
        }
        return null;
      });
      assert(pos, `${label}: open arc retains a real touch hit target`);
      const beforeTouch = (await measure()).selectedId;
      await page.evaluate(wheelSampler);
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...pos, id: 1 }] });
      for (let i = 1; i <= 4; i += 1) {
        await page.waitForTimeout(26);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pos.x, y: pos.y - 76 * i / 4, id: 1 }] });
      }
      await page.waitForTimeout(190);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await page.waitForTimeout(1100);
      const samples = await page.evaluate(stopWheelSampler);
      assert.ok(samples.length >= 4, `${label}: touch scroll frames sampled (${samples.length})`);
      for (const frame of samples) assertAligned(frame, `${label} touch scroll frame`, anchor);
      const settled = await measure();
      assert.notEqual(settled.selectedId, beforeTouch, `${label}: touch drag advances the station`);
      assert.equal(settled.detail, false, `${label}: touch drag opens no detail`);
    }

    assert.deepEqual(errors, [], `${label}: no page errors`);
    console.log(`PASS ${label}: ${opened.visibleCount} visible label(s), anchor ${anchor === undefined ? 'dock' : anchor.toFixed(2)}px, offsets ${opened.offset}->${(await measure()).offset}`);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined, headless: true,
    args: ['--mute-audio', '--no-proxy-server', '--disable-background-networking'],
  });
  try {
    await exercise(browser, { width: 1097, height: 887 }, { touch: false, label: '1097x887 mouse' });
    await exercise(browser, { width: 1097, height: 887 }, { touch: true, label: '1097x887 touch/coarse' });
    await exercise(browser, { width: 1440, height: 900 }, { touch: false, label: '1440x900 mouse' });
    await exercise(browser, { width: 390, height: 844 }, { touch: true, label: '390x844 touch' });
    await exercise(browser, { width: 320, height: 570 }, { touch: true, label: '320x570 touch' });
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
