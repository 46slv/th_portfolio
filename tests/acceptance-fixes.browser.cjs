// Task acceptance regression for the 2026-12 DSH review fixes on /archive-rebuild/.
// Real Chrome input only. TH_PREVIEW_URL, CHROME_PATH, PLAYWRIGHT_CORE optional.
const assert = require('node:assert/strict');
const { activateTag } = require('./tag-wheel-helpers.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const url = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4281/archive-rebuild/');
assert(['127.0.0.1', 'localhost'].includes(url.hostname), 'local preview only');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N0QAAAABJRU5ErkJggg==', 'base64');
const pointSelector = '#map-target [data-point-float]';

async function open(browser, width, height, { touch = false, reduce = false, entry = 'click' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: touch, hasTouch: touch,
    reducedMotion: reduce ? 'reduce' : 'no-preference', serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const target = new URL(route.request().url());
    if (target.origin === url.origin) return route.continue();
    if (target.hostname === 'img.youtube.com') return route.fulfill({ status: 200, contentType: 'image/png', body: png });
    if (route.request().resourceType() === 'document')
      return route.fulfill({ status: 200, contentType: 'text/html', body: 'local popup' });
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url.href);
  const overlay = page.locator('#start-overlay');
  if (entry === 'enter') { await overlay.focus(); await page.keyboard.press('Enter'); }
  else if (entry === 'space') { await overlay.focus(); await page.keyboard.press('Space'); }
  else if (touch) await overlay.tap();
  else await overlay.click();
  await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
  await page.waitForFunction(() => ['playing', 'retry'].includes(document.body.dataset.archiveAudio), null, { timeout: 15000 });
  return { context, page, errors };
}

const press = (locator, touch) => touch ? locator.tap() : locator.click();

async function state(page) {
  return page.evaluate(() => {
    const wheel = document.querySelector('#archive-wheel');
    const selected = wheel.querySelector('[data-wheel-work].is-selected');
    return {
      expanded: document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded'),
      selected: selected?.dataset.workId ?? null,
      selectedIndex: selected ? Number(selected.dataset.wheelIndex) : null,
      offset: Number(wheel.dataset.wheelOffset),
      card: !document.querySelector('#point-preview').hidden,
      detail: !document.querySelector('#trial-detail').hidden,
      detailId: document.querySelector('#trial-detail').dataset.workId ?? null,
      mapSelected: document.querySelector('#map-target [data-work].is-selected')?.dataset.workId ?? null,
      wheelIds: [...wheel.querySelectorAll('[data-wheel-work]:not(.is-hidden)')].map(n => n.dataset.workId),
      mapIds: [...document.querySelectorAll('#map-target [data-work]:not(.is-inactive)')].map(n => n.dataset.workId),
      coords: [...document.querySelectorAll('#map-target [data-work]')].map(n => [n.dataset.workId, n.style.left, n.style.bottom]),
    };
  });
}

async function blurState(page, label) {
  const result = await page.evaluate(() => {
    const blurred = [];
    for (const element of document.querySelectorAll('*')) {
      const style = getComputedStyle(element);
      if ((style.filter && style.filter.includes('blur')) || style.backdropFilter !== 'none')
        blurred.push([element.id || element.className || element.tagName, style.filter, style.backdropFilter]);
    }
    const wheelBefore = getComputedStyle(document.querySelector('#archive-wheel'), '::before');
    const filter = selector => getComputedStyle(document.querySelector(selector)).filter;
    return { blurred: [...new Set(blurred.map(value => JSON.stringify(value)))],
      map: filter('#map-target'), ambient: filter('#trial-ambient'), lissajous: filter('#map-lissajous'),
      wheelBefore: { display: wheelBefore.display, backdrop: wheelBefore.backdropFilter } };
  });
  assert.deepEqual(result.blurred, [], `${label}: no blur/backdrop-filter anywhere`);
  assert.ok(result.wheelBefore.display === 'none' || result.wheelBefore.backdrop === 'none', `${label}: wheel material is not blurred`);
  return result;
}

async function waveformNonFlat(page) {
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#waveform-scope');
    const { width, height } = canvas;
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    let off = 0;
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i + 3] > 80 && Math.abs(Math.floor(i / 4 / width) - height / 2) > 3) off++;
    return off > 10;
  }, null, { timeout: 8000 });
}

async function visiblePoint(page) {
  const id = await page.locator(pointSelector).evaluateAll(nodes => nodes.find(node => {
    const box = node.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    return node.href.startsWith('https://') && node.contains(document.elementFromPoint(x, y)) &&
      x > innerWidth * .2 && x < innerWidth * .8 && y > innerHeight * .25 && y < innerHeight * .75;
  })?.closest('[data-work]').dataset.workId);
  assert(id, 'unobstructed real Point');
  return id;
}

async function chooseFilter(page, touch, kind, value) {
  const trigger = page.locator(`[data-trial-panel="${kind}"]`);
  if (await trigger.getAttribute('aria-expanded') === 'false') await press(trigger, touch);
  if (kind === 'tag') await activateTag(page, value, touch);
  else await press(page.locator(`[data-filter-${kind}=${JSON.stringify(value)}]`), touch);
  await page.waitForTimeout(120);
}

async function exercise(browser, width, height, options = {}) {
  const { touch = false, reduce = false, entry = 'click', label } = options;
  const { context, page, errors } = await open(browser, width, height, { touch, reduce, entry });
  try {
    assert.equal(await page.locator('body').getAttribute('data-archive-audio'), 'playing', `${label}: entrance starts audio`);
    const toggle = page.locator('[data-wheel-toggle]');

    // Audio drawer: waveform, actual meter, real controls and blur-off dim-only.
    await press(page.locator('[data-trial-panel="audio"]'), touch);
    const audio = page.locator('#trial-audio');
    await audio.waitFor({ state: 'visible' });
    await waveformNonFlat(page);
    await page.waitForFunction(() => {
      const value = Number((document.querySelector('#v-bar').style.transform || '').match(/scaleX\(([^)]+)\)/)?.[1] ?? 0);
      return value > 0;
    }, null, { timeout: 8000 });
    for (const id of ['#play-pause-btn', '#vol-fader', '#speed-fader', '#dist-fader', '#delay-fader', '#reverb-fader', '#doppler-status'])
      assert(await audio.locator(id).isVisible(), `${label}: audio control ${id} visible`);
    assert.equal(await audio.locator('#play-pause-btn').textContent().then(text => text.trim()), 'Pause');
    await page.waitForTimeout(260); // allow the lissajous dim transition to settle
    let appearance = await blurState(page, `${label} audio`);
    assert.equal(appearance.map, 'brightness(0.72)');
    assert.equal(appearance.ambient, 'brightness(0.65)');
    assert.equal(appearance.lissajous, 'brightness(0.62)');
    await press(page.locator('.trial-audio-close'), touch);
    await audio.waitFor({ state: 'hidden' });

    // Tag and Year drawers use the same dim-only backdrop.
    for (const kind of ['tag', 'year']) {
      await press(page.locator(`[data-trial-panel="${kind}"]`), touch);
      await page.locator(`#trial-${kind}`).waitFor({ state: 'visible' });
      await page.waitForTimeout(260);
      appearance = await blurState(page, `${label} ${kind}`);
      assert.equal(appearance.map, 'brightness(0.72)');
      await page.keyboard.press('Escape');
      await page.locator(`#trial-${kind}`).waitFor({ state: 'hidden' });
    }

    // Standalone Wheel: neither dim nor blur, no card or detail.
    await press(toggle, touch);
    await page.waitForTimeout(420);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    appearance = await blurState(page, `${label} wheel`);
    assert.equal(appearance.map, 'none');
    assert.equal(appearance.ambient, 'none');
    assert.equal(appearance.lissajous, 'none');
    const pointTitle = async id => page.locator(`#map-target [data-work-id="${id}"]`).getAttribute('data-tooltip-title');
    let before = await state(page);
    assert.equal(before.card, false, 'Wheel open alone shows no card');
    assert.equal(before.detail, false, 'Wheel open alone opens no detail');

    // Previous/Next keep the Wheel open, move position/selection/Point and
    // update the contextual card, without opening Work detail.
    await press(page.locator('[data-wheel-step="1"]'), touch);
    await page.waitForTimeout(160);
    let after = await state(page);
    assert.equal(after.expanded, 'true', `${label}: Next keeps the Wheel open`);
    assert.notEqual(after.selected, before.selected, `${label}: Next advances the station`);
    assert.equal(after.offset, after.selectedIndex, `${label}: Next keeps the Wheel offset at the station`);
    assert.equal(after.mapSelected, after.selected, `${label}: Next highlights the matching Point`);
    assert.equal(after.card, true, `${label}: Next updates the contextual card`);
    assert.equal(await page.locator('#point-preview-title').textContent(), await pointTitle(after.selected));
    assert.equal(after.detail, false, `${label}: Next opens no detail`);
    await press(page.locator('[data-wheel-step="-1"]'), touch);
    await page.waitForTimeout(160);
    after = await state(page);
    assert.equal(after.expanded, 'true', `${label}: Previous keeps the Wheel open`);
    assert.equal(after.selected, before.selected, `${label}: Previous returns to the prior station`);
    assert.equal(after.offset, before.offset);
    assert.equal(after.card, true, `${label}: Previous updates the contextual card`);
    assert.equal(await page.locator('#point-preview-title').textContent(), await pointTitle(after.selected));
    assert.equal(after.detail, false);

    // Keyboard and (on non-touch mouse) wheel browsing also keep the station,
    // Point and contextual card synchronized without opening detail.
    await page.locator('#archive-wheel').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(160);
    after = await state(page);
    assert.notEqual(after.selected, before.selected);
    assert.equal(after.expanded, 'true');
    assert.equal(after.card, true, `${label}: keyboard browsing updates the card`);
    assert.equal(await page.locator('#point-preview-title').textContent(), await pointTitle(after.selected));
    assert.equal(after.detail, false);
    assert.equal(after.mapSelected, after.selected);
    if (!touch) {
      const beforeWheel = after.selected;
      const box = await page.locator('[data-wheel-work].is-selected').boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 110);
      await page.waitForTimeout(360);
      after = await state(page);
      assert.notEqual(after.selected, beforeWheel, `${label}: mouse wheel advances one station`);
      assert.equal(after.expanded, 'true');
      assert.equal(after.card, true, `${label}: mouse wheel updates the card`);
      assert.equal(await page.locator('#point-preview-title').textContent(), await pointTitle(after.selected));
      assert.equal(after.detail, false);
    }

    // Explicit title activation opens Detail; Escape dismisses Detail first, then the Wheel.
    const selectedId = (await state(page)).selected;
    await press(page.locator('[data-wheel-work].is-selected'), touch);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    let current = await state(page);
    assert.equal(current.detailId, selectedId);
    assert.equal(current.card, false, 'explicit Wheel activation opens Detail, not the card');
    await page.keyboard.press('Escape');
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(120);
    current = await state(page);
    assert.equal(current.expanded, 'true', 'first Escape dismisses Detail and keeps Wheel open');
    assert.equal(current.selected, selectedId, 'Detail dismissal keeps Wheel selection');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    current = await state(page);
    assert.equal(current.expanded, 'false', 'second Escape collapses Wheel');
    assert.equal(await toggle.evaluate(el => document.activeElement === el), true, 'Wheel collapse returns focus to trigger');

    // Repeat trigger and background click both close the Wheel.
    await press(toggle, touch);
    await page.waitForTimeout(300);
    await press(toggle, touch);
    await page.waitForTimeout(300);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'repeat trigger closes Wheel');
    await press(toggle, touch);
    await page.waitForTimeout(300);
    const blank = await page.evaluate(() => {
      for (let y = 24; y < innerHeight - 24; y += 20) for (let x = 24; x < innerWidth - 24; x += 20) {
        const element = document.elementFromPoint(x, y);
        if (element && !element.closest('#archive-wheel,[data-work],[data-archive-stop],.trial-drawer,#archive-trial-controls,#point-preview,#site-shell>header,.contact-bar,button,a,input'))
          return { x, y };
      }
    });
    assert(blank, `${label}: background dismiss surface available`);
    if (touch) await page.touchscreen.tap(blank.x, blank.y);
    else await page.mouse.click(blank.x, blank.y);
    await page.waitForTimeout(250);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'background click closes Wheel');

    // Tag + Year filtering keeps Map/Wheel sets and coordinates in sync, then clears.
    const initial = await state(page);
    await chooseFilter(page, touch, 'tag', 'arranged');
    await chooseFilter(page, touch, 'year', '2022');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    if (await toggle.getAttribute('aria-expanded') === 'false') {
      await press(toggle, touch);
      await page.waitForTimeout(250);
    }
    let filtered = await state(page);
    assert(filtered.mapIds.length > 0 && filtered.mapIds.length < initial.mapIds.length, `${label}: real filtered subset`);
    assert.deepEqual([...filtered.wheelIds].sort(), [...filtered.mapIds].sort(), `${label}: Map and Wheel share filtered works`);
    assert.deepEqual(filtered.coords, initial.coords, `${label}: filtering preserves coordinates`);
    assert.equal(filtered.card, false);
    if (filtered.selected) assert.equal(filtered.mapSelected, filtered.selected, `${label}: filtered station matches Point highlight`);
    else assert.equal(filtered.mapSelected, null, `${label}: excluded selection is cleared`);

    await chooseFilter(page, touch, 'tag', '__all__');
    await chooseFilter(page, touch, 'year', '__all__');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    if (await toggle.getAttribute('aria-expanded') === 'false') {
      await press(toggle, touch);
      await page.waitForTimeout(250);
    }
    const restored = await state(page);
    assert.deepEqual([...restored.wheelIds].sort(), [...initial.wheelIds].sort(), `${label}: clearing restores Wheel set`);
    assert.deepEqual([...restored.mapIds].sort(), [...initial.mapIds].sort(), `${label}: clearing restores Map set`);
    assert.deepEqual(restored.coords, initial.coords, `${label}: clearing preserves coordinates`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);

    // Real Point activation opens the matching Detail at every width. Read the
    // floating marker's current hit position instead of waiting for it to stop.
    const pointId = await visiblePoint(page);
    const pointLocator = page.locator(`#map-target [data-work-id="${pointId}"] [data-point-float]`);
    const pointData = await pointLocator.evaluate(point => ({
      href: point.href, title: point.closest('[data-work]').dataset.tooltipTitle,
      x: point.getBoundingClientRect().x + point.getBoundingClientRect().width / 2,
      y: point.getBoundingClientRect().y + point.getBoundingClientRect().height / 2 }));
    if (touch) {
      await page.touchscreen.tap(pointData.x, pointData.y);
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#point-preview-title').textContent(), pointData.title);
      assert.equal(await page.locator('#trial-detail').isVisible(), false, `${label}: first touch tap observes without Detail`);
      await page.locator('#point-preview [data-preview-details]').tap();
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
    } else {
      await page.mouse.click(pointData.x, pointData.y);
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
    }
    assert.equal(await page.locator('#trial-detail').getAttribute('data-work-id'), pointId);
    assert.equal(await page.locator('#trial-detail-title').textContent(), pointData.title);
    assert.equal(await page.locator('#trial-detail-link').getAttribute('href'), pointData.href);
    await press(page.locator('#trial-detail-close'), touch);
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(150);

    // Desktop mouse: Point -> gap -> card slow diagonal keeps the interactive card.
    if (!touch) {
      const id = await page.locator(pointSelector).evaluateAll((nodes, previousId) => nodes.findIndex(node => {
        const box = node.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2;
        const work = node.closest('[data-work]');
        return work.dataset.workId !== previousId && work.dataset.tooltipThumbnail && node.href.startsWith('https://') &&
          node.contains(document.elementFromPoint(x, y)) && x > innerWidth * .2 && x < innerWidth * .58 &&
          y > innerHeight * .3 && y < innerHeight * .7;
      }), pointId);
      assert(id >= 0, `${label}: real thumbnail Point available`);
      const target = page.locator(pointSelector).nth(id);
      const href = await target.getAttribute('href');
      const box = await target.boundingBox();
      const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.mouse.move(start.x, start.y);
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      await page.locator('#point-preview [data-preview-thumbnail] a').waitFor();
      assert.equal(await page.locator('#point-preview [data-preview-thumbnail] a').getAttribute('href'), href);
      assert.equal(await page.locator('#point-preview img').evaluate(image => image.naturalWidth > 0), true);
      await page.waitForTimeout(250);
      const card = await page.locator('#point-preview').boundingBox();
      const fromRight = card.x > start.x;
      const edge = {
        x: fromRight ? card.x + 4 : card.x + card.width - 4,
        y: Math.min(Math.max(start.y, card.y + 6), card.y + card.height - 6),
      };
      await page.mouse.move((start.x + edge.x) / 2, (start.y + edge.y) / 2, { steps: 12 });
      await page.waitForTimeout(650);
      assert.equal(await page.locator('#point-preview').isVisible(), true, `${label}: slow diagonal keeps card`);
      await page.mouse.move(edge.x, edge.y, { steps: 10 });
      await page.waitForTimeout(200);
      assert.deepEqual(await page.locator('#point-preview').boundingBox(), card, `${label}: card stays stationary`);
      await page.keyboard.press('Escape');
      await page.locator('#point-preview').waitFor({ state: 'hidden' });
    }

    assert.deepEqual(errors, [], `${label}: no page errors`);
    console.log(`PASS ${label}: entry(${entry}), audio/waveform/meter, dim-only, Wheel Prev/Next/keyboard card sync, Escape/backdrop, Tag+Year sync, Point tap${touch ? '' : ', slow Point->card'}`);
  } finally { await context.close(); }
}

async function lowHeightAudio(browser) {
  const width = 887, height = 547;
  const { context, page, errors } = await open(browser, width, height, { reduce: true });
  try {
    await page.locator('[data-trial-panel="audio"]').click();
    await page.locator('#trial-audio').waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    const geometry = await page.evaluate(() => {
      const box = selector => { const r = document.querySelector(selector).getBoundingClientRect();
        return { x:r.x, y:r.y, width:r.width, height:r.height, right:r.right, bottom:r.bottom }; };
      const overlap = (a, b) => a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;
      const heading = box('.trial-audio-heading h2'), identity = box('#site-shell > header h1'),
        subtitle = box('#site-shell > header p'), panel = box('#trial-audio'),
        wheel = box('#archive-wheel'), trigger = box('[data-trial-panel="audio"]');
      return { heading, identity, subtitle, panel, wheel, trigger,
        headingOverlapsIdentity: overlap(heading, identity),
        headingOverlapsSubtitle: overlap(heading, subtitle),
        panelOverlapsTrigger: overlap(panel, trigger) };
    });
    assert.equal(geometry.headingOverlapsIdentity, false, '887x547: audio heading clears identity title');
    assert.equal(geometry.headingOverlapsSubtitle, false, '887x547: audio heading clears identity subtitle');
    assert.ok(geometry.panel.y >= geometry.subtitle.bottom + 7.5, '887x547: audio panel starts below the identity header');
    assert.equal(geometry.panelOverlapsTrigger, false, '887x547: Setting trigger stays separate and clickable');
    assert.ok(geometry.panel.right < geometry.wheel.x, '887x547: audio panel leaves the Wheel lane clear');
    await page.locator('.trial-audio-close').scrollIntoViewIfNeeded();
    const close = await page.locator('.trial-audio-close').boundingBox();
    assert(close.y >= 0 && close.y + close.height <= height, '887x547: audio close reachable by native scroll');
    await page.locator('.trial-audio-close').click();
    await page.locator('#trial-audio').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, [], '887x547: no page errors');
    console.log('PASS 887x547 low-height: Audio heading clears identity header, Setting trigger and Wheel lane separate, close reachable');
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: ['--mute-audio'] });
  try {
    await exercise(browser, 1440, 900, { entry: 'enter', label: '1440 mouse' });
    await exercise(browser, 390, 844, { touch: true, entry: 'space', label: '390 touch' });
    await exercise(browser, 320, 570, { touch: true, entry: 'click', label: '320 touch' });
    await exercise(browser, 390, 844, { touch: true, reduce: true, entry: 'enter', label: '390 touch reduce' });
    await lowHeightAudio(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
