// HUD direction A (right-edge half-arc Wheel) final regression on the built /archive-rebuild/ route.
// Rejected Wheel B (full-circle orbit dial) must not exist; ?wheel=orbit must render the same A.
// Real Chrome input against an ephemeral loopback server only.
// Run after `npm run build` with PLAYWRIGHT_CORE and CHROME_PATH set.
const assert = require('node:assert/strict');
const { activateTag } = require('./tag-wheel-helpers.cjs');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root = path.resolve(process.env.TH_DIST || 'dist');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N0QAAAABJRU5ErkJggg==', 'base64');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.png': 'image/png' };

function startServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.join(root, pathname.endsWith('/') ? pathname + 'index.html' : pathname);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const box = async (page, selector) => page.locator(selector).first().boundingBox();
const round = n => Math.round(n * 100) / 100;
function linkKind(value) {
  const url = String(value || '');
  if (!/^https?:/i.test(url)) return 'NONE';
  const host = new URL(url).hostname;
  if (/youtube\.com|youtu\.be/i.test(host)) return 'YOUTUBE';
  if (/booth\.pm/i.test(host)) return 'BOOTH';
  if (/soundcloud\.com/i.test(host)) return 'SOUNDCLOUD';
  return host.replace(/^www\./i, '').toUpperCase();
}
const near = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected} ±${tolerance}`);
const zeroTranslate = value => value === 'none' || /^0(?:px)?(?:\s+0(?:px)?)?$/.test(String(value).trim());
const selectShown = `[data-wheel-work].is-selected`;

async function bootPage(browser, origin, { width = 1440, height = 900, touch = false, reduce = false, query = '', failAudio = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: touch, hasTouch: touch, reducedMotion: reduce ? 'reduce' : 'no-preference',
    serviceWorkers: 'block',
  });
  const audioRequests = [];
  const errors = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (url.pathname.endsWith('/SITE_th.mp3')) {
        audioRequests.push(url.pathname);
        if (failAudio) return route.fulfill({ status: 503, body: 'scoped audio failure' });
      }
      return route.continue();
    }
    if (url.hostname === 'img.youtube.com') return route.fulfill({ status: 200, contentType: 'image/png', body: png });
    if (route.request().resourceType() === 'document') return route.fulfill({ status: 200, contentType: 'text/html', body: 'local popup' });
    return route.abort();
  });
  await context.addInitScript(() => {
    window.__wheelLog = [];
    document.addEventListener('wheel', event => {
      window.__wheelLog.push({ trusted: event.isTrusted, prevented: false, x: event.clientX, y: event.clientY,
        target: event.target.closest?.('#archive-wheel') ? 'wheel' : 'outside' });
      const entry = window.__wheelLog.at(-1);
      setTimeout(() => { entry.prevented = event.defaultPrevented; entry.checked = true; }, 0);
    }, true);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  const response = await page.goto(origin + '/archive-rebuild/' + query);
  assert.equal(response.status(), 200);
  return { context, page, errors, audioRequests };
}

async function enter(page, touch, entry = 'click') {
  const overlay = page.locator('#start-overlay');
  if (entry === 'enter') { await overlay.focus(); await page.keyboard.press('Enter'); }
  else if (entry === 'space') { await overlay.focus(); await page.keyboard.press('Space'); }
  else if (touch) await overlay.tap();
  else await overlay.click();
  await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
  await page.waitForFunction(() => ['playing', 'retry'].includes(document.body.dataset.archiveAudio), null, { timeout: 15000 });
}

async function worksFromDom(page) {
  return page.evaluate(() => [...document.querySelectorAll('#map-target [data-work][data-work-id]')].map(node => {
    const anchor = node.querySelector('a[href]');
    return {
      id: node.dataset.workId, title: node.dataset.tooltipTitle || 'Untitled', year: node.dataset.year,
      tags: (node.dataset.tags || '').split(',').map(v => v.trim()).filter(Boolean),
      x: Number(node.dataset.x), y: Number(node.dataset.y),
      coord: [node.style.left, node.style.bottom], href: anchor?.href || '',
      active: !node.classList.contains('is-inactive'),
      text: node.textContent,
    };
  }));
}

async function activate(page, selector, touch) {
  const tag = selector.match(/^\[data-filter-tag=(?:"([^"]+)"|'([^']+)')\]$/);
  if (tag) {
    await activateTag(page, tag[1] ?? tag[2], touch);
    return;
  }
  const locator = page.locator(selector).first();
  if (touch) await locator.tap(); else await locator.click();
}

async function chooseFilter(page, touch, kind, value) {
  const trigger = page.locator(`[data-trial-panel="${kind}"]`);
  if (await trigger.getAttribute('aria-expanded') === 'false') await activate(page, `[data-trial-panel="${kind}"]`, touch);
  await activate(page, `[data-filter-${kind}=${JSON.stringify(value)}]`, touch);
  await page.waitForTimeout(120);
}

async function suiteBootAndReadouts(browser, origin) {
  const { context, page, errors, audioRequests } = await bootPage(browser, origin);
  try {
    assert.equal(audioRequests.length, 0, 'no autoplay audio request before explicit boot');
    assert.equal(await page.evaluate(() => window.nativeAudioStart ?? 0), 0);
    const boot = await page.evaluate(() => {
      const overlay = document.querySelector('#start-overlay');
      return { command: overlay.querySelector('.start-overlay__command')?.innerText.replace(/\s+/g, ''),
        hint: overlay.querySelector('.start-overlay__hint')?.textContent,
        caption: overlay.querySelector('.start-overlay__caption')?.textContent,
        meta: overlay.querySelector('.start-overlay__meta')?.textContent,
        glyph: Boolean(overlay.querySelector('.start-overlay__glyph')) };
    });
    assert.deepEqual(boot, { command: 'boot', hint: 'CLICK / ENTER / SPACE', caption: 'TH ARCHIVE // BOOT SEQUENCE',
      meta: boot.meta, glyph: true });
    assert.match(boot.meta, /99 WORKS · 2021–2026 · SIGNAL STANDBY/);
    await enter(page, false, 'enter');
    assert.equal(audioRequests.length, 1, 'explicit boot starts the real audio source');

    const works = await worksFromDom(page);
    const total = works.length;
    assert.ok(total > 50);
    const tagCount = new Set(works.flatMap(w => w.tags)).size;
    const yearCounts = new Map();
    for (const work of works) yearCounts.set(work.year, (yearCounts.get(work.year) || 0) + 1);
    const numericYears = works.map(w => Number(w.year)).filter(y => Number.isInteger(y) && y > 1900);
    const yearRange = `${Math.min(...numericYears)}\u2013${Math.max(...numericYears)}`;

    // 1. Corpus readout is derived from the rendered real works.
    const corpus = await page.evaluate(() => {
      const el = document.querySelector('#hud-corpus');
      return { text: el.textContent.replace(/\s+/g, ' ').trim(), ...el.dataset };
    });
    assert.equal(corpus.total, String(total));
    assert.equal(corpus.tagCount, String(tagCount));
    assert.equal(corpus.yearRange, yearRange);
    const expectedYearCounts = [...yearCounts.entries()]
      .sort((a, b) => (/^\d+$/.test(b[0]) - /^\d+$/.test(a[0])) || Number(b[0]) - Number(a[0]))
      .map(([year, count]) => `${year}:${count}`).join(' ');
    assert.equal(corpus.yearCounts, expectedYearCounts);
    assert.match(corpus.text, new RegExp(`WORKS\\s*${total}`));
    assert.equal(await page.locator('[data-hud-total]').textContent(), String(total));

    // 2. Active filter readout starts ALL / ALL and reports real totals.
    assert.equal(await page.locator('[data-hud-tags]').textContent(), 'ALL');
    assert.equal(await page.locator('[data-hud-year]').textContent(), 'ALL');
    assert.equal(await page.locator('#hud-filter').getAttribute('data-matched'), String(total));
    assert.match((await page.locator('#hud-filter').textContent()).replace(/\s+/g, ' '), new RegExp(`${total} / ${total}`));

    // 3. Selection readout starts without a selection.
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'none');
    assert.equal(await page.locator('[data-hud-sel-title]').textContent(), 'NO SIGNAL');

    // 4. Audio readout: LIVE, real buffer duration and advancing elapsed time.
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]')?.textContent === 'LIVE');
    const audio1 = await page.evaluate(() => {
      const signal = document.querySelector('#hud-signal');
      return { state: signal.dataset.state, elapsed: Number(signal.dataset.elapsed), duration: Number(signal.dataset.duration),
        time: document.querySelector('[data-hud-audio-time]').textContent,
        meter: document.querySelector('[data-hud-meter]').style.transform };
    });
    assert.equal(audio1.state, 'LIVE');
    assert.ok(audio1.duration > 60, 'decoded audio duration is real');
    assert.match(audio1.time, /^\d\d:\d\d \/ \d\d:\d\d$/);
    await page.waitForTimeout(650);
    const audio2 = await page.evaluate(() => ({
      elapsed: Number(document.querySelector('#hud-signal').dataset.elapsed),
      meter: document.querySelector('[data-hud-meter]').style.transform,
    }));
    assert.ok(audio2.elapsed > audio1.elapsed, `elapsed advances with the real audio clock (${audio1.elapsed} -> ${audio2.elapsed})`);
    await page.waitForFunction(() => {
      const match = /scaleX\(([^)]+)\)/.exec(document.querySelector('[data-hud-meter]').style.transform);
      return Number(match?.[1] ?? 0) > 0;
    }, null, { timeout: 8000 });

    // 5. Mode readout and keyboard hint.
    assert.equal(await page.locator('[data-hud-mode]').textContent(), 'EXPLORE');
    const firstPoint = page.locator('#map-target [data-work]:not(.is-inactive) [data-point-float]').first();
    await firstPoint.focus();
    await page.waitForFunction(() => document.querySelector('#hud-mode').dataset.focusIndex !== '0');
    assert.equal(await page.locator('#hud-mode').getAttribute('data-mode'), 'EXPLORE');
    assert.match(await page.locator('[data-hud-position]').textContent(), /^FOCUS 0\d \/ \d+$/);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('#hud-hint').isVisible(), true, 'keyboard hint appears while operating');
    assert.match(await page.locator('#hud-hint').textContent(), /TAB FOCUS/);
    await page.mouse.click(700, 60);
    assert.equal(await page.locator('#hud-hint').isHidden(), true, 'pointer input dismisses the keyboard hint');
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.mouse.move(700, 60);

    // Mode transitions across filter / wheel / detail, with real Wheel position.
    await activate(page, '[data-trial-panel="tag"]', false);
    await page.waitForFunction(() => document.querySelector('#hud-mode').dataset.mode === 'FILTER');
    assert.equal(await page.locator('[data-hud-mode]').textContent(), 'FILTER');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#hud-mode').dataset.mode === 'EXPLORE');
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.click();
    await page.waitForFunction(() => document.querySelector('#hud-mode').dataset.mode === 'WHEEL');
    const visibleWheel = await page.locator('[data-wheel-work]:not(.is-hidden)').count();
    assert.equal(await page.locator('[data-hud-mode]').textContent(), 'WHEEL');
    assert.equal(await page.locator('[data-hud-position]').textContent(), `WHEEL 01 / ${String(visibleWheel).padStart(2, '0')}`);
    await page.locator('[data-wheel-step="1"]').click();
    await page.waitForFunction(() => /^WHEEL 02 \//.test(document.querySelector('[data-hud-position]').textContent));
    const secondSelected = await page.locator(selectShown).getAttribute('data-work-id');
    // Selection readout follows committed Wheel selection.
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'selected');
    assert.equal(await page.locator('#hud-selection').getAttribute('data-work-id'), secondSelected);
    assert.equal(await page.locator('[data-hud-sel-title]').textContent(),
      await page.locator('[data-work-id="' + secondSelected + '"]').first().getAttribute('data-tooltip-title'));
    assert.match(await page.locator('[data-hud-sel-coord]').textContent(), /^X [+-]\d+\.\d \/ Y [+-]\d+\.\d$/);
    const secondHref = await page.locator(`#map-target [data-work-id="${secondSelected}"] a`).getAttribute('href');
    assert.equal(await page.locator('[data-hud-sel-link]').textContent(), linkKind(secondHref));
    await page.locator(selectShown).click();
    await page.waitForFunction(() => document.querySelector('#hud-mode').dataset.mode === 'DETAIL');
    assert.equal(await page.locator('[data-hud-mode]').textContent(), 'DETAIL');
    await page.keyboard.press('Escape');
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelector('#hud-mode').dataset.mode === 'WHEEL');
    await toggle.click();
    await page.waitForFunction(() => document.querySelector('#hud-mode').dataset.mode === 'EXPLORE');

    // Audio states: unified STOPPED (Setting or bottom), MUTED, STOPPED with frozen clock, then LIVE again.
    await activate(page, '[data-trial-panel="audio"]', false);
    const audioPanel = page.locator('#trial-audio');
    await audioPanel.waitFor({ state: 'visible' });
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(() => document.body.dataset.archiveAudio === 'stopped');
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'STOPPED');
    assert.equal(await page.locator('[data-archive-stop]').getAttribute('aria-label'), 'Resume archive');
    assert.equal(await page.locator('#play-pause-btn').textContent().then(text => text.trim()), 'Resume');
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(() => document.body.dataset.archiveAudio === 'playing');
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'LIVE');
    assert.equal(await page.locator('#play-pause-btn').textContent().then(text => text.trim()), 'Pause');
    await page.locator('#vol-fader').focus();
    await page.keyboard.press('Home');
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'MUTED');
    assert.equal(await page.locator('#hud-signal').getAttribute('data-state'), 'MUTED');
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'LIVE');
    await page.locator('[data-archive-stop]').click();
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'STOPPED');
    await page.waitForTimeout(120);
    const frozen1 = await page.locator('#hud-signal').getAttribute('data-elapsed');
    await page.waitForTimeout(420);
    assert.equal(await page.locator('#hud-signal').getAttribute('data-elapsed'), frozen1, 'STOPPED freezes the real clock readout');
    await page.locator('[data-archive-stop]').click();
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'LIVE');
    await page.keyboard.press('Escape');
    await audioPanel.waitFor({ state: 'hidden' });

    assert.deepEqual(errors, []);
    console.log('PASS boot + 5 HUD readout systems (real data, selection, audio states, mode/hint)');
  } finally { await context.close(); }

  // UNAVAILABLE audio readout on a real failed fetch.
  const failure = await bootPage(browser, origin, { failAudio: true });
  try {
    await enter(failure.page, false, 'click');
    await failure.page.waitForFunction(() => document.body.dataset.archiveAudio === 'retry');
    await failure.page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'UNAVAILABLE');
    assert.equal(await failure.page.locator('[data-hud-audio-time]').textContent(), '00:00 / 00:00');
    assert.equal(await failure.page.locator('[data-hud-meter]').evaluate(el => el.style.transform), 'scaleX(0)');
    assert.match(await failure.page.locator('#hud-corpus').textContent(), /WORKS/);
    assert.deepEqual(failure.errors, []);
    console.log('PASS UNAVAILABLE audio readout on failed decode/fetch');
  } finally { await failure.context.close(); }
}

async function suiteFiltersGhosts(browser, origin) {
  const { context, page, errors } = await bootPage(browser, origin);
  try {
    await enter(page, false);
    const works = await worksFromDom(page);
    const total = works.length;
    const coords = Object.fromEntries(works.map(w => [w.id, w.coord.join('|')]));
    const tags = [...new Set(works.flatMap(w => w.tags))].sort();
    const tagSet = tag => new Set(works.filter(w => w.tags.includes(tag)).map(w => w.id));
    let pair = null;
    for (let i = 0; i < tags.length && !pair; i++) for (let j = i + 1; j < tags.length && !pair; j++) {
      const union = new Set([...tagSet(tags[i]), ...tagSet(tags[j])]);
      if (union.size > tagSet(tags[i]).size && union.size > tagSet(tags[j]).size && union.size < total - 1) pair = [tags[i], tags[j]];
    }
    assert(pair, 'real tags with an overlapping OR subset');
    const [tagA, tagB] = pair;
    const expectedTags = (...list) => new Set(works.filter(w => list.some(tag => w.tags.includes(tag))).map(w => w.id));

    const snapshot = async () => {
      await page.waitForTimeout(300); // allow the real 0.22s ghost fade transition to settle
      return page.evaluate(() => ({
      map: [...document.querySelectorAll('#map-target [data-work]:not(.is-inactive)')].map(n => n.dataset.workId).sort(),
      wheel: [...document.querySelectorAll('[data-wheel-work]:not(.is-hidden)')].map(n => n.dataset.workId).sort(),
      ghosts: [...document.querySelectorAll('#map-target [data-work].is-inactive')].map(n => ({
        id: n.dataset.workId, ghostAttr: n.dataset.ghost, inert: n.inert, opacity: +getComputedStyle(n).opacity,
        dot: (() => { const d = n.querySelector('a > div:nth-child(3)'); const s = getComputedStyle(d); return { width: s.width, cross: getComputedStyle(n.querySelector('a > div:nth-child(1)')).display }; })(),
        pointer: getComputedStyle(n).pointerEvents,
      })),
      coords: Object.fromEntries([...document.querySelectorAll('#map-target [data-work]')].map(n => [n.dataset.workId, `${n.style.left}|${n.style.bottom}`])),
      hud: { matched: document.querySelector('#hud-filter').dataset.matched, tags: document.querySelector('#hud-filter').dataset.tags,
        year: document.querySelector('#hud-filter').dataset.year, tagText: document.querySelector('[data-hud-tags]').textContent,
        yearText: document.querySelector('[data-hud-year]').textContent, text: document.querySelector('#hud-filter').textContent.replace(/\s+/g, ' ').trim(),
        empty: !document.querySelector('#hud-empty').hidden, mapEmpty: !document.querySelector('#map-empty').hidden,
        isEmpty: document.querySelector('#hud-filter').classList.contains('is-empty') },
      pressedTags: [...document.querySelectorAll('[data-filter-tag]')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.filterTag),
      pressedYears: [...document.querySelectorAll('[data-filter-year]')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.filterYear),
    }));
    };

    // A single tag lens.
    await activate(page, '[data-trial-panel="tag"]', false);
    await activate(page, `[data-filter-tag="${tagA}"]`, false);
    let state = await snapshot();
    let expected = tagSet(tagA);
    assert.equal(state.hud.matched, String(expected.size));
    assert.equal(state.hud.tags, tagA);
    assert.equal(state.hud.tagText, tagA);
    assert.match(state.hud.text, new RegExp(`${expected.size} / ${total}`));
    assert.deepEqual(state.map, [...expected].sort());
    assert.deepEqual(state.wheel, [...expected].sort());
    assert.equal(state.ghosts.length, total - expected.size, 'non-matching works remain as ghosts, not removed');
    for (const ghost of state.ghosts) {
      assert.equal(ghost.ghostAttr, 'true');
      assert.equal(ghost.inert, true, 'ghost work is inert');
      assert.ok(ghost.opacity > 0.05 && ghost.opacity <= 0.2, `ghost is very faint: ${ghost.opacity}`);
      assert.equal(ghost.dot.width, '2px', 'ghost collapses to a tiny particle dot');
      assert.equal(ghost.dot.cross, 'none', 'ghost crosshair bars are removed');
      assert.equal(ghost.pointer, 'none');
    }
    assert.deepEqual(state.coords, coords, 'ghost filtering never moves real coordinates');

    // Multi-select OR: activate a second tag; both remain pressed and the union is shown.
    await activate(page, `[data-filter-tag="${tagB}"]`, false);
    state = await snapshot();
    expected = expectedTags(tagA, tagB);
    assert.deepEqual(state.pressedTags.sort(), [tagA, tagB].sort(), 'both tags stay pressed');
    assert.deepEqual(state.pressedYears, ['__all__'], 'Year stays at ALL while only tags are chosen');
    assert.equal(state.hud.tags, `${tagA},${tagB}`);
    assert.equal(state.hud.tagText, `${tagA} + ${tagB}`);
    assert.equal(state.hud.matched, String(expected.size));
    assert.deepEqual(state.map, [...expected].sort(), 'Tag union is OR');
    assert.deepEqual(state.wheel, [...expected].sort());
    assert.ok(expected.size > Math.max(tagSet(tagA).size, tagSet(tagB).size));
    assert.equal(await page.locator('[data-trial-panel="tag"]').getAttribute('aria-label'), `Tag: ${tagA} + ${tagB}`);
    assert.equal(await page.locator('[data-trial-panel="tag"] [data-trial-filter-value]').textContent(), `${tagA} + ${tagB}`);

    // Toggling the first tag off returns to the second tag alone.
    await activate(page, `[data-filter-tag="${tagA}"]`, false);
    state = await snapshot();
    expected = tagSet(tagB);
    assert.deepEqual(state.pressedTags, [tagB]);
    assert.deepEqual(state.pressedYears, ['__all__']);
    assert.equal(state.hud.tagText, tagB);
    assert.deepEqual(state.map, [...expected].sort());
    assert.equal(await page.locator(`[data-filter-tag="${tagA}"]`).getAttribute('aria-pressed'), 'false');

    // Year is single-select and combines with the tag set as AND.
    const yearForB = works.filter(w => expected.has(w.id)).map(w => w.year)
      .find(year => {
        const and = new Set(works.filter(w => w.tags.includes(tagB) && w.year === year).map(w => w.id));
        return and.size > 0 && (and.size < expected.size || works.some(w => w.year === year && !w.tags.includes(tagB)));
      });
    assert.ok(yearForB, 'real Year that narrows the tag subset');
    await activate(page, '[data-trial-panel="year"]', false);
    await activate(page, `[data-filter-year="${yearForB}"]`, false);
    state = await snapshot();
    expected = new Set(works.filter(w => w.tags.includes(tagB) && w.year === yearForB).map(w => w.id));
    assert.deepEqual(state.pressedTags, [tagB]);
    assert.deepEqual(state.pressedYears, [yearForB]);
    assert.equal(state.hud.tags, tagB);
    assert.equal(state.hud.year, yearForB);
    assert.equal(state.hud.yearText, yearForB);
    assert.equal(state.hud.matched, String(expected.size));
    assert.deepEqual(state.map, [...expected].sort(), 'Year AND narrows the Tag OR union');
    assert.deepEqual(state.wheel, [...expected].sort());
    assert.equal(await page.locator('[data-trial-panel="year"]').getAttribute('aria-label'), `Year: ${yearForB}`);
    assert.equal(await page.locator('#hud-mode').getAttribute('data-mode'), 'FILTER');
    assert.equal(state.hud.empty, false);
    // Single year: choosing another year replaces the previous selection.
    const anotherYear = [...new Set(works.map(w => w.year))].find(year => year !== yearForB);
    await activate(page, `[data-filter-year="${anotherYear}"]`, false);
    state = await snapshot();
    assert.equal(await page.locator(`[data-filter-year="${yearForB}"]`).getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator(`[data-filter-year="${anotherYear}"]`).getAttribute('aria-pressed'), 'true');
    assert.equal(state.hud.year, anotherYear);

    // Find and exercise a real zero-result Tag+Year combination.
    let zero = null;
    for (const tag of tags) for (const year of new Set(works.map(w => w.year))) {
      if (!works.some(w => w.tags.includes(tag) && w.year === year)) { zero = { tag, year }; break; }
    }
    assert(zero, 'real empty Tag+Year pair');
    await activate(page, '[data-trial-panel="tag"]', false);
    await activate(page, '[data-filter-tag="__all__"]', false);
    await activate(page, `[data-filter-tag="${zero.tag}"]`, false);
    await activate(page, '[data-trial-panel="year"]', false);
    await activate(page, `[data-filter-year="${zero.year}"]`, false);
    state = await snapshot();
    assert.equal(state.hud.matched, '0');
    assert.equal(state.map.length, 0);
    assert.equal(state.wheel.length, 0);
    assert.equal(state.ghosts.length, total, 'all works remain as faint ghost particles at 0 results');
    assert.equal(state.hud.empty, true);
    assert.equal(state.hud.mapEmpty, true);
    assert.equal(state.hud.isEmpty, true);
    assert.match(await page.locator('#hud-empty').textContent(), /NO MATCHING WORKS/);
    assert.match(await page.locator('#hud-empty').textContent(), /CLEAR TAG OR YEAR/);
    assert.equal(await page.locator('#map-empty').isVisible(), true);
    assert.match(await page.locator('#map-empty').textContent(), /NO WORKS MATCH/);
    assert.match(await page.locator('#map-empty').textContent(), /CLEAR TAG OR YEAR/);
    assert.deepEqual(state.coords, coords);

    // Ghosts cannot open anything, even by pointer or controlled focus.
    const ghostId = state.ghosts[0].id;
    const ghostPoint = page.locator(`#map-target [data-work-id="${ghostId}"] [data-point-float]`);
    const gb = await ghostPoint.boundingBox();
    await page.mouse.click(gb.x + gb.width / 2, gb.y + gb.height / 2);
    await page.waitForTimeout(160);
    assert.equal(await page.locator('#trial-detail').isVisible(), false, 'ghost click never opens Detail');
    assert.equal(await page.locator('#point-preview').isVisible(), false, 'ghost hover/click shows no observation window');
    await page.evaluate(id => {
      const point = document.querySelector(`#map-target [data-work-id="${id}"] [data-point-float]`);
      point.focus();
    }, ghostId);
    assert.notEqual(await page.evaluate(id => document.activeElement === document.querySelector(`#map-target [data-work-id="${id}"] [data-point-float]`), ghostId),
      true, 'ghost Point cannot acquire focus');
    await activate(page, '[data-trial-panel="tag"]', false);
    const tabbedPoints = [];
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const id = await page.evaluate(() => document.activeElement?.closest?.('[data-work]')?.dataset.workId ?? null);
      if (id) tabbedPoints.push(id);
    }
    assert.deepEqual(tabbedPoints, [], 'filtered Points are gone from the real Tab order');
    await activate(page, '[data-trial-panel="tag"]', false);

    // Wheel with 0 results shows its quiet empty state and does not crash or select.
    await page.mouse.click(600, 120);
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.click();
    await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'true');
    await page.locator('[data-wheel-empty]').waitFor({ state: 'visible' });
    assert.match(await page.locator('[data-wheel-empty]').textContent(), /No works match these filters/);
    assert.match(await page.locator('[data-wheel-empty]').textContent(), /Clear Tag or Year/);
    assert.equal(await page.locator('[data-wheel-work].is-selected').count(), 0);
    await page.locator('#archive-wheel').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#trial-detail').isVisible(), false);
    assert.equal(await page.locator('#hud-mode').getAttribute('data-mode'), 'WHEEL');
    assert.equal(await page.locator('[data-hud-position]').textContent(), 'WHEEL 00 / 00');
    await toggle.click();
    await page.waitForTimeout(120);

    // Clearing restores every work and removes ghost state.
    await activate(page, '[data-trial-panel="tag"]', false);
    await activate(page, '[data-filter-tag="__all__"]', false);
    await activate(page, '[data-trial-panel="year"]', false);
    await activate(page, '[data-filter-year="__all__"]', false);
    state = await snapshot();
    assert.equal(state.hud.matched, String(total));
    assert.equal(state.hud.tagText, 'ALL');
    assert.equal(state.hud.yearText, 'ALL');
    assert.equal(state.hud.empty, false);
    assert.equal(state.hud.mapEmpty, false);
    assert.equal(state.ghosts.length, 0);
    assert.equal(state.map.length, total);
    assert.equal(state.wheel.length, total);
    assert.equal(await page.locator('#map-empty').isHidden(), true);
    assert.deepEqual(state.coords, coords);
    await page.keyboard.press('Escape');
    const restored = page.locator('#map-target [data-point-float]').first();
    await restored.focus();
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    assert.deepEqual(errors, []);
    console.log(`PASS multi-tag OR (${tagA}+${tagB}) x Year AND, ghost particles, 0-result quiet empty, clear restore`);
  } finally { await context.close(); }
}

async function usablePoint(page) {
  const index = await page.locator('#map-target [data-point-float]').evaluateAll(nodes => nodes.findIndex(node => {
    const b = node.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    return node.href.startsWith('https://') && node.tabIndex >= 0 && node.contains(document.elementFromPoint(x, y)) &&
      x > innerWidth * .2 && x < innerWidth * .6 && y > innerHeight * .25 && y < innerHeight * .75;
  }));
  assert(index >= 0, 'an unobstructed real Point');
  return page.locator('#map-target [data-point-float]').nth(index);
}

async function suiteObservation(browser, origin) {
  const { context, page, errors } = await bootPage(browser, origin);
  try {
    await enter(page, false);
    const point = await usablePoint(page);
    const data = await point.evaluate(node => ({
      id: node.closest('[data-work]').dataset.workId,
      title: node.closest('[data-work]').dataset.tooltipTitle,
      tags: node.closest('[data-work]').dataset.tooltipTags,
      year: node.closest('[data-work]').dataset.year,
      x: Number(node.closest('[data-work]').dataset.x), y: Number(node.closest('[data-work]').dataset.y),
      href: node.href,
    }));
    const wheelBefore = await page.evaluate(() => ({
      selected: document.querySelector('[data-wheel-work].is-selected')?.dataset.workId ?? null,
      offset: document.querySelector('#archive-wheel').dataset.wheelOffset ?? null,
      mapSelected: document.querySelector('#map-target [data-work].is-selected')?.dataset.workId ?? null,
    }));
    const start = await point.boundingBox();
    const cx = start.x + start.width / 2, cy = start.y + start.height / 2;

    // Hover: synchronous provisional highlight + observation window, no delay timer.
    await page.mouse.move(cx, cy);
    const immediate = await page.evaluate(() => {
      const card = document.querySelector('#point-preview');
      return { hidden: card.hidden, classes: card.className, provisional: !!document.querySelector('[data-work].is-provisional'),
        leaderHidden: document.querySelector('#point-preview-leader').hidden };
    });
    assert.equal(immediate.hidden, false, 'observation window shows in the same pointer task (no wait timer)');
    assert.ok(immediate.classes.includes('is-observation'));
    assert.equal(immediate.provisional, true, 'hovered Point gets an immediate provisional highlight');
    assert.equal(immediate.leaderHidden, false, 'thin leader line appears');

    const card = page.locator('#point-preview');
    await card.waitFor({ state: 'visible' });
    await card.locator('[data-preview-thumbnail] a').waitFor();
    assert.equal(await card.locator('[data-preview-thumbnail] img').evaluate(img => img.naturalWidth > 0), true, 'real thumbnail loads');
    assert.equal(await card.locator('[data-preview-thumbnail] a').getAttribute('href'), data.href);
    assert.equal(await page.locator('#point-preview-title').textContent(), data.title);
    assert.equal(await page.locator('[data-preview-tags]').textContent(), data.tags);
    assert.match(await page.locator('[data-preview-meta]').textContent(), new RegExp(data.year));
    assert.equal(await page.locator('[data-preview-kind]').textContent(), 'OBSERVATION');
    assert.match(await page.locator('[data-preview-coord]').textContent(), /^X [+-]\d+\.\d · Y [+-]\d+\.\d$/);
    assert.equal((await page.locator('[data-preview-link]').innerText()).trim(), 'OPEN WORK');
    assert.equal(await page.locator('[data-preview-link]').getAttribute('href'), data.href);
    const look = await card.evaluate(el => {
      const s = getComputedStyle(el);
      return { borderTop: s.borderTopWidth, radius: s.borderTopLeftRadius, shadow: s.boxShadow, bg: s.backgroundImage, animation: s.animationName };
    });
    assert.equal(look.borderTop, '0px');
    assert.equal(look.radius, '0px');
    assert.equal(look.shadow, 'none');
    assert.match(look.bg, /radial-gradient/, 'thin feathered instrument field, not a boxed card');
    assert.equal(look.animation, 'none');
    const leader = await page.locator('#point-preview-leader').evaluate(el => ({ width: parseFloat(getComputedStyle(el).width), visible: !el.hidden }));
    assert.ok(leader.visible && leader.width > 8, 'leader line reaches the observation window');

    // Hover never commits selection nor moves the Wheel/Point.
    const wheelAfter = await page.evaluate(() => ({
      selected: document.querySelector('[data-wheel-work].is-selected')?.dataset.workId ?? null,
      offset: document.querySelector('#archive-wheel').dataset.wheelOffset ?? null,
      mapSelected: document.querySelector('#map-target [data-work].is-selected')?.dataset.workId ?? null,
    }));
    assert.deepEqual(wheelAfter, wheelBefore, 'hover does not change committed selection or Wheel position');
    assert.equal(await page.locator('[data-work].is-provisional').evaluate(el => el.classList.contains('is-selected')), false,
      'provisional is distinct from committed selection');
    const selection = await page.evaluate(() => {
      const el = document.querySelector('#hud-selection');
      return { source: el.dataset.source, workId: el.dataset.workId, title: document.querySelector('[data-hud-sel-title]').textContent,
        coord: document.querySelector('[data-hud-sel-coord]').textContent, link: document.querySelector('[data-hud-sel-link]').textContent };
    });
    assert.equal(selection.source, 'observation');
    assert.equal(selection.workId, data.id);
    assert.equal(selection.title, data.title);
    assert.match(selection.coord, /^X [+-]\d+\.\d \/ Y [+-]\d+\.\d$/);
    assert.equal(selection.link, /youtu/.test(data.href) ? 'YOUTUBE' : selection.link);

    // Diagonal travel through the gap to the observation window and its link.
    const box1 = await card.boundingBox();
    const right = box1.x > cx;
    const edge = { x: right ? box1.x + 4 : box1.x + box1.width - 4, y: Math.min(Math.max(cy, box1.y + 8), box1.y + box1.height - 8) };
    const mid = { x: (cx + edge.x) / 2 + 14, y: (cy + edge.y) / 2 + 9 };
    await page.mouse.move(mid.x, mid.y, { steps: 10 });
    await page.waitForTimeout(320);
    assert.equal(await card.isVisible(), true, 'diagonal gap crossing retains the observation window');
    await page.mouse.move(edge.x, edge.y, { steps: 8 });
    await page.waitForTimeout(120);
    assert.deepEqual(await card.boundingBox(), box1, 'observation window stays stationary');
    const linkBox = await page.locator('[data-preview-link]').boundingBox();
    await page.mouse.move(linkBox.x + linkBox.width / 2, linkBox.y + linkBox.height / 2, { steps: 8 });
    await page.waitForTimeout(100);
    assert.equal(await card.isVisible(), true);
    const popupPromise = page.waitForEvent('popup');
    await page.mouse.click(linkBox.x + linkBox.width / 2, linkBox.y + linkBox.height / 2);
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(popup.url(), data.href, 'observation CTA opens the real work URL');
    await popup.close();
    await page.bringToFront();
    assert.equal(await page.locator('#trial-detail').isVisible(), false, 'following the link never opens Detail');

    // Leaving hides the window and clears the provisional highlight/readout.
    // (The clicked link held focus; pointer-leave dismissal applies once focus is released.)
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.mouse.move(8, 8, { steps: 12 });
    await card.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#map-target [data-work].is-provisional').count(), 0);
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'none');
    await page.waitForTimeout(120);

    // Keyboard focus shows the same observation window; Tab reaches the CTA, Escape restores Point focus.
    await point.focus();
    await card.waitFor({ state: 'visible' });
    assert.equal(await card.evaluate(el => el.classList.contains('is-observation')), true);
    assert.equal(await page.locator('#map-target [data-work].is-provisional').count(), 1);
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'observation');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('[data-preview-link]').evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await point.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    await card.waitFor({ state: 'hidden' });
    assert.equal(await point.evaluate(el => el === document.activeElement), true, 'Escape returns focus to the Point');
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'none');
    await point.evaluate(el => el.blur());
    await page.mouse.move(8, 8);

    // Clicking the Point opens Detail and commits the real selection.
    await page.mouse.move(cx, cy);
    await card.waitFor({ state: 'visible' });
    await page.mouse.click(cx, cy);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#trial-detail').getAttribute('data-work-id'), data.id);
    assert.equal(await card.isHidden(), true, 'Detail replaces the observation window');
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'selected');
    assert.equal(await page.locator('#hud-mode').getAttribute('data-mode'), 'DETAIL');
    assert.equal(await page.locator('#map-target [data-work-id="' + data.id + '"]').evaluate(el => el.classList.contains('is-selected')), true);
    await page.keyboard.press('Escape');
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(100);

    // Wheel browsing keeps its own contextual card, separate from Point observation.
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.click();
    await page.waitForTimeout(380);
    await page.locator('#archive-wheel').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(450);
    await card.waitFor({ state: 'visible' });
    const wheelCard = await card.evaluate(el => ({ classes: el.className, kind: document.querySelector('[data-preview-kind]').textContent }));
    assert.ok(wheelCard.classes.includes('is-wheel-card') && !wheelCard.classes.includes('is-observation'), 'Wheel card is separate from observation');
    assert.equal(wheelCard.kind, 'WHEEL CARD');
    assert.equal(await page.locator('#map-target [data-work].is-provisional').count(), 0);
    assert.equal(await page.locator('#trial-detail').isVisible(), false, 'Wheel browsing still never opens Detail');
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'selected');
    await toggle.click();
    await page.waitForTimeout(250);
    assert.equal(await card.isVisible(), true, 'desktop Wheel collapse keeps its contextual card');
    assert.deepEqual(errors, []);
    console.log('PASS immediate hover observation window, diagonal CTA, keyboard parity, commit on click, Wheel card separation');
  } finally { await context.close(); }

  // Touch: first tap observes without Detail; second tap on the same Point opens Detail.
  const mobile = await bootPage(browser, origin, { width: 390, height: 844, touch: true });
  try {
    const { page } = mobile;
    await enter(page, true);
    const point = await usablePoint(page);
    const data = await point.evaluate(node => ({ id: node.closest('[data-work]').dataset.workId, href: node.href, title: node.closest('[data-work]').dataset.tooltipTitle }));
    const b = await point.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.touchscreen.tap(x, y);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#point-preview-title').textContent(), data.title);
    assert.equal(await page.locator('#point-preview [data-preview-details]').isVisible(), true, 'touch observation shows DETAILS');
    assert.equal(await page.locator('#trial-detail').isVisible(), false, 'first touch tap opens observation without Detail');
    await page.touchscreen.tap(x, y);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#trial-detail').getAttribute('data-work-id'), data.id);
    assert.equal(await page.locator('#trial-detail-link').getAttribute('href'), data.href);
    assert.equal(await page.locator('#point-preview').isVisible(), false, 'second touch tap replaces observation with Detail');
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    assert.deepEqual(mobile.errors, []);
    console.log('PASS touch: first tap observes (no Detail), second tap on the same Point opens Detail');
  } finally { await mobile.context.close(); }
}

function wheelInfo(page) {
  return page.evaluate(() => {
    const wheel = document.querySelector('#archive-wheel');
    const arc = document.querySelector('.archive-wheel__trial-arc');
    const box = el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    const style = el => getComputedStyle(el);
    const flatten = rules => [...rules].flatMap(rule => rule.cssRules ? flatten(rule.cssRules) : [rule]);
    const allRules = [...document.styleSheets].flatMap(sheet => { try { return flatten(sheet.cssRules); } catch { return []; } });
    const paintedPath = node => {
      const s = style(node);
      const m = s.stroke.match(/^rgba?\([^)]*,\s*([\d.]+)\)$/);
      return s.display !== 'none' && s.visibility !== 'hidden' && s.stroke !== 'none' && s.strokeOpacity !== '0' && (!m || +m[1] > 0);
    };
    return {
      arcBox: box(arc), arcDisplay: style(arc).display,
      arcRimCount: document.querySelectorAll('.archive-wheel__arc-rim').length,
      arcRimRules: allRules.filter(rule => /archive-wheel__arc-rim/.test(rule.selectorText || rule.cssText || '')).length,
      paintedArcs: [...arc.querySelectorAll('path')].filter(paintedPath).length,
      trialTracks: arc.querySelectorAll('[data-trial-track]').length,
      tickCount: [...arc.querySelectorAll('line')].filter(line => style(line).display !== 'none').length,
      map: box(document.querySelector('#map-target')), ambient: box(document.querySelector('#trial-ambient')),
      galaxy: box(document.querySelector('#archive-galaxy')),
      mapFilter: style(document.querySelector('#map-target')).filter, ambientFilter: style(document.querySelector('#trial-ambient')).filter,
      mapScale: style(document.querySelector('#map-target')).scale, mapTranslate: style(document.querySelector('#map-target')).translate,
      ambientScale: style(document.querySelector('#trial-ambient')).scale, ambientTranslate: style(document.querySelector('#trial-ambient')).translate,
      bodyExpanded: document.body.classList.contains('wheel-expanded'),
      toggleExpanded: document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded'),
      // Rejected Wheel B (orbit dial) must leave no DOM node, class, dataset or CSS rule.
      orbitNodes: document.querySelectorAll('.archive-wheel__orbit-ring,.archive-wheel__orbit-rim,.archive-wheel__orbit-guide,.archive-wheel__orbit-track,[data-orbit-track]').length,
      orbitClass: document.documentElement.classList.contains('wheel-orbit'),
      wheelShape: document.documentElement.dataset.wheelShape ?? null,
      orbitRules: allRules.filter(rule => /orbit/i.test(rule.selectorText || rule.cssText || '')).length,
      hud: {
        corpus: document.querySelector('#hud-corpus')?.textContent.replace(/\s+/g, ' ').trim(),
        filter: document.querySelector('#hud-filter')?.textContent.replace(/\s+/g, ' ').trim(),
      },
    };
  });
}

async function suiteWheelA(browser, origin) {
  const a = await bootPage(browser, origin);
  let aInfo;
  try {
    await enter(a.page, false);
    const aIdle = await wheelInfo(a.page);
    assert.equal(aIdle.orbitNodes, 0, 'no rejected orbit-dial SVG or track exists in the DOM');
    assert.equal(aIdle.orbitClass, false, 'no wheel-orbit class');
    assert.equal(aIdle.wheelShape, null, 'no data-wheel-shape mode switch');
    assert.equal(aIdle.orbitRules, 0, 'no orbit-dial CSS rule ships');
    assert.notEqual(aIdle.arcDisplay, 'none');
    assert.equal(aIdle.arcRimCount, 0, 'no arc-rim SVG path ships');
    assert.equal(aIdle.arcRimRules, 0, 'no arc-rim CSS rule ships');
    assert.equal(aIdle.paintedArcs, 0, 'idle arc paints no enclosing rim path');
    assert.equal(aIdle.trialTracks, 1, 'invisible drag/wheel trial track remains');
    assert.ok(aIdle.tickCount > 0, 'idle arc has fine ticks');
    await a.page.locator('[data-wheel-toggle]').click();
    await a.page.waitForTimeout(520);
    const aOpen = await wheelInfo(a.page);
    assert.equal(aOpen.toggleExpanded, 'true');
    assert.equal(aOpen.bodyExpanded, true);
    assert.ok(aOpen.arcBox[2] > 0 && aOpen.arcBox[2] < 400, 'A keeps the right-edge half-arc radius');
    assert.equal(aOpen.arcRimCount, 0, 'open wheel has no arc-rim SVG path');
    assert.equal(aOpen.arcRimRules, 0, 'open wheel has no arc-rim CSS rule');
    assert.equal(aOpen.paintedArcs, 0, 'open half-arc has no painted enclosing boundary line');
    assert.equal(aOpen.trialTracks, 1, 'invisible drag/wheel trial track remains');
    assert.equal(aOpen.tickCount, 0, 'open arc has no individual ticks');
    assert.equal(aOpen.mapFilter, 'none', 'Wheel never dims or blurs the map');
    assert.equal(aOpen.ambientFilter, 'none');
    // Pure overlay: the world never moves or zooms.
    near(aOpen.map[2], aIdle.map[2], .5, 'A overlay keeps the map scale at 1');
    near(aOpen.map[0], aIdle.map[0], .5, 'A overlay keeps map x fixed');
    near(aOpen.ambient[2], aIdle.ambient[2], .5, 'A overlay keeps the backdrop scale at 1');
    near(aOpen.ambient[0], aIdle.ambient[0], .5, 'A overlay keeps backdrop x fixed');
    near(aOpen.galaxy[2], aIdle.galaxy[2], .5, 'A overlay keeps the galaxy canvas size');
    assert.ok(parseFloat(aOpen.mapScale) === 1 && parseFloat(aOpen.ambientScale) === 1, 'A keeps map/backdrop scale 1');
    assert.ok(zeroTranslate(aOpen.mapTranslate) && zeroTranslate(aOpen.ambientTranslate), 'A keeps translate 0');
    near(aOpen.map[0] + aOpen.map[2] / 2, 720, .5, 'A open map stays centered');
    near(aOpen.ambient[0] + aOpen.ambient[2] / 2, 720, .5, 'A open backdrop stays centered');

    // Radial labels fan along the half-arc; selected station is upright.
    const labels = await a.page.evaluate(() => [...document.querySelectorAll('[data-wheel-work]')]
      .filter(el => el.style.visibility === 'visible' && +getComputedStyle(el).opacity > .05)
      .map(el => {
        const s = getComputedStyle(el), m = new DOMMatrix(s.transform), r = el.getBoundingClientRect();
        return { id: el.dataset.workId, selected: el.classList.contains('is-selected'),
          rotation: Math.atan2(m.b, m.a) * 180 / Math.PI, box: [r.x, r.y, r.width, r.height],
          pointer: s.pointerEvents };
      }));
    assert.ok(labels.length >= 3, 'open A shows a radial fan of work labels');
    const selected = labels.find(l => l.selected);
    assert.ok(selected, 'A selects a station');
    near(selected.rotation, 0, .2, 'selected A label is horizontal');
    assert.ok(Math.max(...labels.map(l => l.rotation)) - Math.min(...labels.map(l => l.rotation)) > 40,
      'A labels rotate radially along the half-arc');
    assert.ok(labels.every(l => l.box[0] >= -1 && l.box[0] + l.box[2] <= 1441 && l.box[1] >= -1 && l.box[1] + l.box[3] <= 901),
      'A labels stay inside the viewport');
    assert.equal(a.page.url().includes('wheel='), false);
    await a.page.locator('[data-wheel-toggle]').click();
    await a.page.waitForTimeout(420);
    const aClosed = await wheelInfo(a.page);
    near(aClosed.map[2], aIdle.map[2], .5, 'A close restores the same map box');
    assert.equal(aClosed.tickCount, aIdle.tickCount, 'closing restores idle ticks');
    assert.deepEqual(a.errors, []);
    aInfo = { idle: aIdle, open: aOpen, labels };
    console.log('PASS A half-arc Wheel: labels floating with no enclosing rim, radial labels, static map/backdrop, no orbit DOM/CSS');
  } finally { await a.context.close(); }

  // ?wheel=orbit is ignored: the rejected B switch must render exactly A.
  const b = await bootPage(browser, origin, { query: '?wheel=orbit' });
  try {
    const { page, errors } = b;
    await enter(page, false);
    const idle = await wheelInfo(page);
    assert.equal(idle.orbitNodes, 0, '?wheel=orbit creates no orbit dial');
    assert.equal(idle.orbitClass, false, '?wheel=orbit adds no wheel-orbit class');
    assert.equal(idle.wheelShape, null, '?wheel=orbit sets no wheel-shape dataset');
    assert.equal(idle.orbitRules, 0, 'no orbit CSS rule is reachable');
    assert.notEqual(idle.arcDisplay, 'none', '?wheel=orbit still renders the A half-arc');
    assert.equal(idle.tickCount, aInfo.idle.tickCount, '?wheel=orbit idle arc matches A');
    assert.equal(idle.arcRimCount, 0, '?wheel=orbit paints no arc-rim path');
    assert.equal(idle.arcRimRules, 0, '?wheel=orbit ships no arc-rim CSS rule');
    assert.equal(idle.paintedArcs, 0, '?wheel=orbit paints no enclosing rim');
    assert.equal(idle.hud.corpus, aInfo.idle.hud.corpus, '?wheel=orbit shares the A corpus readout');
    assert.equal(idle.hud.filter, aInfo.idle.hud.filter, '?wheel=orbit shares the A filter readout');
    near(idle.map[0], aInfo.idle.map[0], .5, '?wheel=orbit shares the A map box');
    near(idle.map[2], aInfo.idle.map[2], .5, '?wheel=orbit shares the A map size');

    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.click();
    await page.waitForTimeout(520);
    const open = await wheelInfo(page);
    assert.equal(open.orbitNodes, 0);
    assert.equal(open.orbitClass, false);
    assert.equal(open.wheelShape, null);
    assert.equal(open.orbitRules, 0);
    assert.notEqual(open.arcDisplay, 'none', '?wheel=orbit opens the A half-arc');
    assert.equal(open.arcRimCount, 0, '?wheel=orbit open arc has no arc-rim path');
    assert.equal(open.paintedArcs, 0, '?wheel=orbit open arc paints no enclosing rim');
    assert.equal(open.tickCount, 0, '?wheel=orbit open arc matches A ticks');
    near(open.arcBox[0], aInfo.open.arcBox[0], .5, '?wheel=orbit arc x matches A');
    near(open.arcBox[1], aInfo.open.arcBox[1], .5, '?wheel=orbit arc y matches A');
    near(open.arcBox[2], aInfo.open.arcBox[2], .5, '?wheel=orbit arc radius matches A');
    near(open.map[2], idle.map[2], .5, '?wheel=orbit keeps map scale 1');
    near(open.map[0], idle.map[0], .5, '?wheel=orbit keeps map x fixed');
    near(open.ambient[2], idle.ambient[2], .5, '?wheel=orbit keeps backdrop scale 1');
    near(open.ambient[0], idle.ambient[0], .5, '?wheel=orbit keeps backdrop x fixed');
    assert.ok(parseFloat(open.mapScale) === 1 && parseFloat(open.ambientScale) === 1);
    assert.ok(zeroTranslate(open.mapTranslate) && zeroTranslate(open.ambientTranslate));
    const labels = await page.evaluate(() => [...document.querySelectorAll('[data-wheel-work]')]
      .filter(el => el.style.visibility === 'visible' && +getComputedStyle(el).opacity > .05)
      .map(el => { const r = el.getBoundingClientRect(); return [el.dataset.workId, el.classList.contains('is-selected'), r.x, r.y, r.width, r.height]; }));
    assert.equal(labels.length, aInfo.labels.length, '?wheel=orbit renders the same label fan as A');
    labels.forEach((label, i) => {
      const a = aInfo.labels[i];
      assert.equal(label[0], a.id, `label ${i} id matches A`);
      assert.equal(label[1], a.selected, `label ${i} selection matches A`);
      for (let k = 0; k < 4; k++) near(label[2 + k], a.box[k], .5, `label ${i} box[${k}] matches A`);
    });
    await toggle.click();
    await page.waitForTimeout(420);
    const closed = await wheelInfo(page);
    near(closed.map[2], idle.map[2], .5, '?wheel=orbit closes back to the same map');
    assert.deepEqual(errors, []);
    console.log('PASS ?wheel=orbit is ignored and renders the same A half-arc Wheel (no hidden B mode)');
  } finally { await b.context.close(); }

  // ?wheel=orbit on the portrait phone keeps the existing A dock, no orbit remnants.
  const mobile = await bootPage(browser, origin, { width: 390, height: 844, touch: true, query: '?wheel=orbit' });
  try {
    const { page } = mobile;
    await enter(page, true);
    const dock = await page.evaluate(() => {
      const toggle = document.querySelector('[data-wheel-toggle]');
      const b = toggle.getBoundingClientRect();
      const flatten = rules => [...rules].flatMap(rule => rule.cssRules ? flatten(rule.cssRules) : [rule]);
      const allRules = [...document.styleSheets].flatMap(sheet => { try { return flatten(sheet.cssRules); } catch { return []; } });
      return {
        orbitClass: document.documentElement.classList.contains('wheel-orbit'),
        wheelShape: document.documentElement.dataset.wheelShape ?? null,
        orbitNodes: document.querySelectorAll('.archive-wheel__orbit-ring,.archive-wheel__orbit-rim,.archive-wheel__orbit-guide,.archive-wheel__orbit-track,[data-orbit-track]').length,
        orbitRules: allRules.filter(rule => /orbit/i.test(rule.selectorText || rule.cssText || '')).length,
        arc: getComputedStyle(document.querySelector('.archive-wheel__trial-arc')).display,
        word: toggle.querySelector('.line-action__word:not([style*="none"])')?.innerText || toggle.innerText,
        toggle: [b.width, b.height],
      };
    });
    assert.equal(dock.orbitClass, false);
    assert.equal(dock.wheelShape, null);
    assert.equal(dock.orbitNodes, 0);
    assert.equal(dock.orbitRules, 0);
    assert.equal(dock.arc, 'none', 'portrait dock hides the desktop half-arc as A does');
    assert.ok(dock.toggle[0] >= 44 && dock.toggle[1] >= 44);
    assert.match(dock.word, /BROWSE WORKS/i);
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.tap();
    await page.waitForTimeout(450);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'portrait ?wheel=orbit opens the A dock');
    const selectedItem = page.locator('[data-wheel-work].is-selected');
    await selectedItem.waitFor({ state: 'visible' });
    assert.ok(await selectedItem.evaluate(el => el.getBoundingClientRect().width > 0));
    assert.deepEqual(mobile.errors, []);
    console.log('PASS portrait ?wheel=orbit: same A dock, no orbit remnants');
  } finally { await mobile.context.close(); }
}

async function suiteResponsive(browser, origin) {
  // 1097x887 mouse: HUD stays inside the viewport, tap targets hold, observation stays reachable.
  const mid = await bootPage(browser, origin, { width: 1097, height: 887 });
  try {
    const { page, errors } = mid;
    await enter(page, false);
    const layout = await page.evaluate(() => {
      const box = el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
      const hudOverflow = [...document.querySelectorAll('#archive-hud *')].filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < -.5 || r.right > innerWidth + .5 || r.top < -.5 || r.bottom > innerHeight + .5);
      }).length;
      const targets = ['[data-trial-panel="audio"]', '[data-trial-panel="tag"]', '[data-trial-panel="year"]', '[data-wheel-toggle]', '[data-archive-stop]']
        .map(selector => { const b = box(document.querySelector(selector)); return { selector, width: b[2], height: b[3] }; });
      return { hudOverflow, targets, sections: ['corpus', 'filter', 'selection', 'signal', 'mode'].map(name => Boolean(document.querySelector(`[data-hud="${name}"]`))) };
    });
    assert.equal(layout.hudOverflow, 0, '1097 HUD never clips outside the viewport');
    assert.deepEqual(layout.sections, [true, true, true, true, true]);
    for (const target of layout.targets) {
      assert.ok(target.width >= 44 && target.height >= 44, `${target.selector} keeps a 44px tap target at 1097`);
    }
    const point = await usablePoint(page);
    const pb = await point.boundingBox();
    await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    await page.waitForTimeout(320);
    const card = await page.locator('#point-preview').boundingBox();
    assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= 1097 && card.y + card.height <= 887, 'observation window stays inside 1097 viewport');
    const box1 = await page.locator('#point-preview').boundingBox();
    const right = box1.x > pb.x + pb.width / 2;
    const edge = { x: right ? box1.x + 4 : box1.x + box1.width - 4, y: Math.min(Math.max(pb.y + pb.height / 2, box1.y + 8), box1.y + box1.height - 8) };
    const midPoint = { x: ((pb.x + pb.width / 2) + edge.x) / 2 + 14, y: ((pb.y + pb.height / 2) + edge.y) / 2 + 9 };
    await page.mouse.move(midPoint.x, midPoint.y, { steps: 10 });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#point-preview').isVisible(), true, '1097 diagonal travel keeps the observation window');
    await page.mouse.move(5, 5, { steps: 8 });
    await page.locator('#point-preview').waitFor({ state: 'hidden' });
    await page.locator('[data-wheel-toggle]').click();
    await page.waitForTimeout(480);
    const wheelLabels = await page.evaluate(() => [...document.querySelectorAll('[data-wheel-work]')]
      .filter(el => el.style.visibility === 'visible' && +getComputedStyle(el).opacity > .05)
      .map(el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }));
    assert.ok(wheelLabels.length >= 3, '1097 open Wheel shows radial labels');
    assert.ok(wheelLabels.every(([x, y, w, h]) => x >= -1 && x + w <= 1098 && y >= -1 && y + h <= 888), '1097 Wheel labels stay inside the viewport');
    await page.locator('[data-wheel-toggle]').click();
    assert.deepEqual(errors, []);
    console.log('PASS 1097 responsive HUD: no overflow, 44px targets, observation diagonal, labels in viewport');
  } finally { await mid.context.close(); }

  // 390x844 touch: bottom cards replace the duplicate selection strip; Wheel dock keeps it above the map.
  const phone = await bootPage(browser, origin, { width: 390, height: 844, touch: true });
  try {
    const { page, errors } = phone;
    await enter(page, true);
    const hud = await page.evaluate(() => ({
      overflow: [...document.querySelectorAll('#archive-hud *')].filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < -.5 || r.right > innerWidth + .5 || r.top < -.5 || r.bottom > innerHeight + .5);
      }).length,
      targets: ['[data-trial-panel="audio"]', '[data-trial-panel="tag"]', '[data-trial-panel="year"]', '[data-wheel-toggle]', '[data-archive-stop]']
        .map(selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [selector, r.width, r.height]; }),
    }));
    assert.equal(hud.overflow, 0, '390 HUD never clips outside the viewport');
    for (const [selector, width, height] of hud.targets) assert.ok(width >= 44 && height >= 44, `${selector} keeps a 44px tap target at 390`);
    const point = await usablePoint(page);
    const pb = await point.boundingBox();
    await point.focus();
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    const card = await page.locator('#point-preview').boundingBox();
    assert.ok(card.x >= 0 && card.y >= 0 && card.x + card.width <= 390.5 && card.y + card.height <= 844.5, '390 observation caption stays inside the viewport');
    assert.equal(await page.locator('#hud-selection').evaluate(el => getComputedStyle(el).display), 'none',
      '390 observation card replaces the duplicate HUD selection strip');
    await page.keyboard.press('Escape');
    await page.locator('#point-preview').waitFor({ state: 'hidden' });
    await point.evaluate(el => el.blur());
    await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#trial-detail').isVisible(), false, '390 first touch tap observes without Detail');
    await page.locator('#point-preview [data-preview-details]').tap();
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#hud-selection').evaluate(el => getComputedStyle(el).display), 'none',
      '390 Detail card replaces the duplicate HUD selection strip');
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(200);
    const selection = await page.locator('#hud-selection').evaluate(el => {
      const r = el.getBoundingClientRect();
      return { display: getComputedStyle(el).display, source: el.dataset.source, bottom: r.bottom };
    });
    assert.equal(selection.display, 'block', '390 selection strip returns after closing Detail');
    assert.equal(selection.source, 'selected');
    assert.ok(selection.bottom <= 844 - 52, '390 selection strip stays above the bottom dock row');
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.tap();
    await page.waitForTimeout(500);
    const wheelSelection = await page.evaluate(() => {
      const selection = document.querySelector('#hud-selection'), map = document.querySelector('#map-target');
      const s = selection.getBoundingClientRect(), m = map.getBoundingClientRect();
      return { display: getComputedStyle(selection).display, top: s.top, mapBottom: m.bottom };
    });
    assert.equal(wheelSelection.display, 'block', '390 open dock keeps the selection readout above it');
    assert.ok(wheelSelection.top >= wheelSelection.mapBottom - .5, '390 dock selection readout never covers the map bottom');
    await toggle.tap();
    assert.deepEqual(errors, []);
    console.log('PASS 390 portrait HUD: no overflow, 44px targets, card/selection rules, dock clearance');
  } finally { await phone.context.close(); }

  // 320x570 touch: empty copy wraps inside the viewport, panels clear the dock, short phone hides duplicate selection.
  const small = await bootPage(browser, origin, { width: 320, height: 570, touch: true });
  try {
    const { page, errors } = small;
    await enter(page, true);
    const hud = await page.evaluate(() => ({
      overflow: [...document.querySelectorAll('#archive-hud *')].filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.left < -.5 || r.right > innerWidth + .5 || r.top < -.5 || r.bottom > innerHeight + .5);
      }).length,
      targets: ['[data-trial-panel="audio"]', '[data-trial-panel="tag"]', '[data-trial-panel="year"]', '[data-wheel-toggle]', '[data-archive-stop]']
        .map(selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [selector, r.width, r.height]; }),
    }));
    assert.equal(hud.overflow, 0, '320 HUD never clips outside the viewport');
    for (const [selector, width, height] of hud.targets) assert.ok(width >= 44 && height >= 44, `${selector} keeps a 44px tap target at 320`);
    const point = await usablePoint(page);
    const pb = await point.boundingBox();
    await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#trial-detail').isVisible(), false, '320 first touch tap observes without Detail');
    await page.locator('#point-preview [data-preview-details]').tap();
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    await page.waitForTimeout(200);
    assert.equal(await page.locator('#hud-selection').evaluate(el => getComputedStyle(el).display), 'none', '320 Detail replaces the duplicate selection strip');
    const detailBox = await page.locator('#trial-detail').boundingBox();
    assert.ok(detailBox.y + detailBox.height <= 570 - 52, '320 Detail stops above the bottom dock row');
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(200);
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.tap();
    await page.waitForTimeout(450);
    assert.equal(await page.locator('#hud-selection').evaluate(el => getComputedStyle(el).display), 'none', '320 open dock hides the duplicate selection strip');
    await toggle.tap();
    await page.waitForTimeout(300);
    // Audio panel stops above the dock row at 320.
    await page.locator('[data-trial-panel="audio"]').tap();
    await page.locator('#trial-audio').waitFor({ state: 'visible' });
    const audioBox = await page.locator('#trial-audio').boundingBox();
    assert.ok(audioBox.y + audioBox.height <= 570 - 52 + .5, '320 audio drawer clears the bottom dock row');
    await page.locator('.trial-audio-close').tap();
    await page.locator('#trial-audio').waitFor({ state: 'hidden' });
    // Multi-tag strip keeps the first active tag visible.
    const works = await worksFromDom(page);
    const tags = [...new Set(works.flatMap(w => w.tags))].sort();
    const tagA = tags.find(tag => works.filter(w => w.tags.includes(tag)).length > 2 && works.filter(w => w.tags.includes(tag)).length < works.length);
    const tagB = tags.find(tag => tag !== tagA && works.some(w => w.tags.includes(tag) && !w.tags.includes(tagA)));
    assert.ok(tagA && tagB);
    await page.locator('[data-trial-panel="tag"]').tap();
    await activate(page, `[data-filter-tag="${tagA}"]`, true);
    await activate(page, `[data-filter-tag="${tagB}"]`, true);
    await page.waitForTimeout(250);
    const strip = await page.evaluate(tag => {
      const wheel = document.querySelector('[data-tag-wheel-viewport]');
      const pressed = document.querySelector(`#trial-tag [data-filter-tag="${tag}"]`);
      const o = wheel.getBoundingClientRect(), p = pressed.getBoundingClientRect();
      return { visible: p.left >= o.left - 1 && p.right <= o.right + 1, pressed: pressed.getAttribute('aria-pressed'),
        center: document.querySelector('.tag-wheel__station.is-center')?.dataset.filterTag,
        overflow: wheel.scrollWidth <= wheel.clientWidth };
    }, tagA);
    assert.equal(strip.pressed, 'true');
    assert.equal(strip.center, tagB);
    assert.equal(strip.overflow, true, '320 tag wheel has no horizontal overflow');
    assert.equal(strip.visible, true, '320 tag wheel keeps the selected tag visible next to the centered station');
    await page.locator('[data-filter-tag="__all__"]').tap();
    await page.keyboard.press('Escape');
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
    // Zero-result empty state wraps inside 320 without horizontal clipping.
    const tagZero = tags.find(tag => works.some(w => w.year === '2021' && !w.tags.includes(tag)));
    assert.ok(tagZero);
    await page.locator('[data-trial-panel="tag"]').tap();
    await activate(page, `[data-filter-tag="${tagZero}"]`, true);
    await page.locator('[data-trial-panel="year"]').tap();
    await page.locator('[data-filter-year="2021"]').tap();
    await page.waitForTimeout(350);
    const empty = await page.evaluate(() => {
      const el = document.querySelector('#map-empty'), r = el.getBoundingClientRect();
      return { text: el.textContent, hidden: el.hidden, left: r.left, right: r.right, width: r.width, height: r.height,
        hud: document.querySelector('#hud-empty')?.textContent, wheel: document.querySelector('[data-wheel-empty]')?.textContent };
    });
    assert.equal(empty.hidden, false);
    assert.ok(empty.left >= 0 && empty.right <= 320.5, '320 empty message stays inside the viewport');
    assert.ok(empty.height > 24, '320 empty message wraps instead of clipping');
    assert.match(empty.text, /NO WORKS MATCH/);
    assert.match(empty.text, /CLEAR TAG OR YEAR/);
    assert.match(empty.hud, /NO MATCHING WORKS/);
    assert.match(empty.wheel, /No works match these filters/);
    assert.match(empty.wheel, /Clear Tag or Year/);
    assert.deepEqual(errors, []);
    console.log('PASS 320 portrait HUD: no overflow, 44px targets, card clearance, active tag visible, wrapped empty copy');
  } finally { await small.context.close(); }
}

async function suitePortraitOverlap(browser, origin) {
  for (const [width, height] of [[390, 844], [320, 570]]) {
    const { context, page, errors } = await bootPage(browser, origin, { width, height, touch: true });
    try {
      await enter(page, true);
      const snapshot = () => page.evaluate(() => {
        const rect = el => {
          if (!el) return null;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
        };
        const box = selector => {
          const el = document.querySelector(selector);
          const r = rect(el);
          return r ? { name: selector, ...r } : null;
        };
        const hud = ['#hud-corpus', '#hud-filter', '#hud-signal', '#hud-mode', '#hud-selection'].map(box).filter(Boolean);
        const ambient = hud.filter(item => item.name !== '#hud-selection');
        const selection = hud.find(item => item.name === '#hud-selection') || null;
        const axis = [...document.querySelectorAll('#map-target > .text-zinc-700')].map(rect).filter(Boolean);
        const dock = [box('#archive-wheel'), box('.contact-bar'), box('[data-archive-stop]')].filter(Boolean);
        const panels = ['#point-preview', '#trial-detail', '#trial-audio', '#trial-tag', '#trial-year'].map(box).filter(Boolean);
        const controls = [...document.querySelectorAll('[data-trial-panel]')].map(el => {
          const r = rect(el);
          return r ? { name: el.dataset.trialPanel || 'control', ...r } : null;
        }).filter(Boolean);
        const mapEmpty = box('#map-empty');
        const header = box('#site-shell > header');
        return { hud, ambient, selection, axis, dock, panels, controls, mapEmpty, header };
      });
      const overlaps = (a, b) => a && b && a.l < b.r - .5 && a.r > b.l + .5 && a.t < b.b - .5 && a.b > b.t + .5;
      const assertClean = (label, state, { wheelOpen = false } = {}) => {
        for (let i = 0; i < state.hud.length; i++) for (let j = i + 1; j < state.hud.length; j++) {
          assert.equal(overlaps(state.hud[i], state.hud[j]), false,
            `${width} ${label}: HUD ${state.hud[i].name} overlaps ${state.hud[j].name}`);
        }
        for (const item of state.hud) {
          for (const axisLabel of state.axis) assert.equal(overlaps(item, axisLabel), false, `${width} ${label}: HUD ${item.name} overlaps a map axis label`);
          for (const dockPart of state.dock) assert.equal(overlaps(item, dockPart), false, `${width} ${label}: HUD ${item.name} overlaps ${dockPart.name}`);
          for (const control of state.controls) assert.equal(overlaps(item, control), false, `${width} ${label}: HUD ${item.name} overlaps ${control.name}`);
          assert.equal(overlaps(item, state.header), false, `${width} ${label}: HUD ${item.name} overlaps the header`);
        }
        if (state.selection) {
          for (const panel of state.panels) assert.equal(overlaps(state.selection, panel), false, `${width} ${label}: HUD selection overlaps ${panel.name}`);
        }
        for (const panel of state.panels) {
          for (const item of state.ambient) assert.equal(overlaps(panel, item), false, `${width} ${label}: ${panel.name} overlaps HUD ${item.name}`);
          for (const dockPart of state.dock) assert.equal(overlaps(panel, dockPart), false, `${width} ${label}: ${panel.name} overlaps ${dockPart.name}`);
        }
        if (wheelOpen) {
          const dock = state.dock.find(item => item.name === '#archive-wheel');
          assert.ok(dock, `${width} ${label}: open Wheel dock is measured`);
          for (const axisLabel of state.axis) assert.equal(overlaps(dock, axisLabel), false, `${width} ${label}: open Wheel dock overlaps a map axis label`);
          for (const item of state.ambient) assert.equal(overlaps(dock, item), false, `${width} ${label}: open Wheel dock overlaps HUD ${item.name}`);
        }
        if (state.mapEmpty) {
          for (const item of state.hud) assert.equal(overlaps(state.mapEmpty, item), false, `${width} ${label}: empty map message overlaps HUD ${item.name}`);
          for (const dockPart of state.dock) assert.equal(overlaps(state.mapEmpty, dockPart), false, `${width} ${label}: empty map message overlaps ${dockPart.name}`);
        }
      };
      const selectionDisplay = () => page.locator('#hud-selection').evaluate(el => getComputedStyle(el).display);

      assertClean('normal', await snapshot());
      const point = await usablePoint(page);
      const pb = await point.boundingBox();

      // Observation window: duplicate selection strip yields; HUD ambient, dock and card stay separate.
      await point.focus();
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      await page.waitForTimeout(200);
      assert.equal(await selectionDisplay(), 'none', `${width}: observation hides the duplicate selection strip`);
      assertClean('hover-observation', await snapshot());
      await page.keyboard.press('Escape');
      await page.locator('#point-preview').waitFor({ state: 'hidden' });
      await point.evaluate(el => el.blur());
      await page.waitForTimeout(100);

      // Detail card: duplicate selection strip yields; detail clears HUD and dock.
      await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#trial-detail').isVisible(), false, `${width}: first touch tap observes without Detail`);
      await page.locator('#point-preview [data-preview-details]').tap();
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      await page.waitForTimeout(200);
      assert.equal(await selectionDisplay(), 'none', `${width}: Detail hides the duplicate selection strip`);
      assertClean('detail', await snapshot());
      await page.locator('#trial-detail-close').tap();
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      await page.waitForTimeout(200);

      // The persistent selection strip returns after Detail and clears every HUD/axis/dock pair.
      const afterDetail = await snapshot();
      assert.ok(afterDetail.selection, `${width}: selection strip is present after closing Detail`);
      assertClean('selection', afterDetail);

      // Wheel open: 390 keeps the selection strip above the dock; 320 hides the duplicate strip.
      const toggle = page.locator('[data-wheel-toggle]');
      await toggle.tap();
      await page.waitForTimeout(450);
      const wheelState = await snapshot();
      if (width <= 360) assert.equal(wheelState.selection, null, `${width}: short portrait hides the duplicate selection strip while the dock is open`);
      else assert.ok(wheelState.selection, `${width}: tall portrait keeps the selection strip above the dock`);
      assertClean('wheel-open', wheelState, { wheelOpen: true });
      await toggle.tap();
      await page.waitForTimeout(300);

      // Empty state: quiet copy stays inside the viewport and clear of HUD, axis and dock.
      const works = await worksFromDom(page);
      const tags = [...new Set(works.flatMap(work => work.tags))].sort();
      let zero = null;
      for (const tag of tags) for (const year of new Set(works.map(work => work.year))) {
        if (!works.some(work => work.tags.includes(tag) && work.year === year)) { zero = { tag, year }; break; }
      }
      assert.ok(zero, `${width}: real empty filter pair`);
      await page.locator('[data-trial-panel="tag"]').tap();
      await activate(page, `[data-filter-tag="${zero.tag}"]`, true);
      await page.locator('[data-trial-panel="year"]').tap();
      await page.locator(`[data-filter-year="${zero.year}"]`).tap();
      await page.waitForTimeout(350);
      const emptyState = await snapshot();
      assert.ok(emptyState.mapEmpty, `${width}: empty message is visible`);
      assert.ok(emptyState.mapEmpty.l >= 0 && emptyState.mapEmpty.r <= width + .5, `${width}: empty message stays inside the viewport`);
      assertClean('empty', emptyState);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      await page.locator('[data-trial-panel="tag"]').tap();
      await page.locator('[data-filter-tag="__all__"]').tap();
      await page.locator('[data-trial-panel="year"]').tap();
      await page.locator('[data-filter-year="__all__"]').tap();
      await page.keyboard.press('Escape');
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}x${height} HUD overlap: normal/observation/detail/selection/wheel/empty all clear (HUD blocks, axis, dock, cards)`);
    } finally { await context.close(); }
  }
}

async function suiteThumbnailPlaceholder(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N0QAAAABJRU5ErkJggg==', 'base64');
  let mode = 'delay';
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.hostname === 'img.youtube.com') {
        if (mode === 'delay') { await gate; return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'cache-control': 'no-store' }, body: png }); }
        if (mode === 'error') return route.fulfill({ status: 404, body: '' });
      }
      if (route.request().resourceType() === 'document') return route.fulfill({ status: 200, contentType: 'text/html', body: 'local popup' });
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/archive-rebuild/');
    await page.locator('#start-overlay').click();
    await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
    await page.waitForTimeout(400);
    const indices = await page.locator('#map-target [data-point-float]').evaluateAll(nodes => nodes.map((node, index) => {
      const url = node.closest('[data-work]')?.dataset.tooltipThumbnail || '';
      const b = node.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      return /^https:\/\/img\.youtube\.com\/vi\/[A-Za-z0-9_-]+\/mqdefault\.jpg$/.test(url) && node.href.startsWith('https://') &&
        node.tabIndex >= 0 && node.contains(document.elementFromPoint(x, y)) &&
        x > innerWidth * .2 && x < innerWidth * .6 && y > innerHeight * .25 && y < innerHeight * .75 ? index : -1;
    }).filter(index => index >= 0));
    assert.ok(indices.length >= 2, 'two real thumbnail works are available for load and error paths');
    const point = page.locator('#map-target [data-point-float]').nth(indices[0]);
    const errorPoint = page.locator('#map-target [data-point-float]').nth(indices[1]);
    const pb = await point.boundingBox();
    await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
    const card = page.locator('#point-preview');
    await card.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#point-preview [data-preview-thumbnail]')?.dataset.thumbState === 'loading');
    const loading = await page.evaluate(() => {
      const slot = document.querySelector('#point-preview [data-preview-thumbnail]');
      const img = slot.querySelector('img');
      const r = slot.getBoundingClientRect();
      const cs = getComputedStyle(slot);
      return {
        state: slot.dataset.thumbState, hidden: slot.hidden, width: r.width, height: r.height,
        background: cs.backgroundColor, imageHidden: img ? img.hidden : true,
        after: getComputedStyle(slot, '::after').content,
      };
    });
    assert.equal(loading.hidden, false, 'thumbnail slot reserves its final box while loading');
    assert.ok(loading.width > 0 && loading.height > 0, 'loading placeholder has real dimensions');
    assert.equal(loading.background, 'rgb(10, 18, 22)', 'loading placeholder is the dark instrument field, never white');
    assert.equal(loading.imageHidden, true, 'undecoded image stays hidden while loading');
    release();
    await page.waitForFunction(() => {
      const slot = document.querySelector('#point-preview [data-preview-thumbnail]');
      const img = slot?.querySelector('img');
      return slot?.dataset.thumbState === 'loaded' && img && img.complete && img.naturalWidth > 0;
    });
    await page.waitForTimeout(220);
    const loaded = await page.evaluate(() => {
      const slot = document.querySelector('#point-preview [data-preview-thumbnail]');
      const img = slot.querySelector('img');
      const cs = getComputedStyle(slot);
      const r = slot.getBoundingClientRect();
      return {
        state: slot.dataset.thumbState, background: cs.backgroundColor,
        imageHidden: img.hidden, naturalWidth: img.naturalWidth,
        animation: getComputedStyle(img).animationName, height: r.height,
      };
    });
    assert.equal(loaded.state, 'loaded');
    assert.equal(loaded.imageHidden, false);
    assert.ok(loaded.naturalWidth > 0);
    assert.equal(loaded.background, 'rgb(10, 18, 22)');
    assert.match(loaded.animation, /work-thumb-in/);
    await page.mouse.move(5, 5, { steps: 8 });
    await card.waitFor({ state: 'hidden' });

    // Error fallback keeps the dark placeholder and the work link, never a white box.
    // Use a different real work URL so the browser cannot serve the earlier decoded image from cache.
    mode = 'error';
    const eb = await errorPoint.boundingBox();
    await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2);
    await card.waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.querySelector('#point-preview [data-preview-thumbnail]')?.dataset.thumbState === 'error');
    await page.waitForTimeout(180);
    const failed = await page.evaluate(() => {
      const slot = document.querySelector('#point-preview [data-preview-thumbnail]');
      const r = slot.getBoundingClientRect();
      const cs = getComputedStyle(slot);
      return {
        state: slot.dataset.thumbState, hidden: slot.hidden, width: r.width, height: r.height,
        background: cs.backgroundColor, imageCount: slot.querySelectorAll('img').length,
        linkCount: slot.querySelectorAll('a').length, after: getComputedStyle(slot, '::after').content,
        cardLinkVisible: !document.querySelector('[data-preview-link]').hidden,
      };
    });
    assert.equal(failed.hidden, false, 'failed thumbnail keeps its reserved placeholder');
    assert.ok(failed.width > 0 && failed.height > 0);
    assert.equal(failed.background, 'rgb(10, 18, 22)', 'error fallback is dark, never white');
    assert.equal(failed.imageCount, 0);
    assert.equal(failed.linkCount, 0, 'failed image is not a link');
    assert.match(failed.after, /NO IMAGE/);
    assert.equal(failed.cardLinkVisible, true, 'work action remains available after image failure');
    assert.ok(Math.abs(failed.height - loaded.height) < .5, 'error fallback keeps the thumbnail slot height stable');
    assert.deepEqual(errors, []);
    console.log('PASS thumbnail placeholder: dark loading field, decoded fade-in, dark NO IMAGE error fallback, stable card');
  } finally { await context.close(); }
}

function hashCanvas(page, selector) {
  return page.evaluate(selector => {
    const canvas = document.querySelector(selector);
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 0;
    for (let i = 3; i < data.length; i += 4) hash = (Math.imul(hash, 31) + data[i]) | 0;
    return hash;
  }, selector);
}

async function suiteParticlesAndA11y(browser, origin) {
  const normal = await bootPage(browser, origin);
  try {
    const { page, errors } = normal;
    await enter(page, false);
    const particles = await page.evaluate(() => {
      const c = document.querySelector('#archive-galaxy');
      return { ...c.dataset };
    });
    assert.equal(particles.particles, '1392');
    assert.equal(particles.fieldParticles, '420');
    assert.equal(particles.armParticles, '900');
    assert.equal(particles.reactiveParticles, '72');
    assert.ok(Number(particles.particles) >= 540 * 2, 'star field population is at least 2x');
    assert.ok(Number(particles.fieldParticles) >= 122 * 2, 'background dust layer is at least 2x');

    // Icons: original single-stroke thin SVGs with uniform 16px box; captions accompany ambiguous controls.
    const icons = await page.evaluate(() => [...document.querySelectorAll('.hud-icon')].map(icon => {
      const s = getComputedStyle(icon);
      return { viewBox: icon.getAttribute('viewBox'), fill: icon.getAttribute('fill'), stroke: icon.getAttribute('stroke'),
        width: icon.getAttribute('width'), height: icon.getAttribute('height'), cssFill: s.fill, cssStroke: s.stroke, strokeWidth: s.strokeWidth };
    }));
    assert.ok(icons.length >= 6);
    assert.ok(icons.every(icon => icon.viewBox === '0 0 16 16' && icon.fill === 'none' && icon.stroke === 'currentColor'));
    assert.ok(icons.every(icon => icon.cssFill === 'none'), 'all HUD icons are single-stroke, never filled');
    assert.equal(new Set(icons.map(icon => `${icon.width}x${icon.height}`)).size, 1, 'every HUD icon shares one exact dimension');
    assert.ok(icons.every(icon => icon.cssStroke !== 'none' && parseFloat(icon.strokeWidth) === 1), 'uniform single thin stroke');
    for (const id of ['tag', 'year', 'audio']) {
      const trigger = page.locator(`[data-trial-panel="${id}"]`);
      assert.equal(await trigger.locator('.hud-icon').count(), 1, `${id} trigger carries an icon`);
      assert.ok((await trigger.locator('.line-action__word').innerText()).trim().length >= 3, `${id} trigger carries a micro caption`);
      assert.ok((await trigger.boundingBox()).width >= 44 && (await trigger.boundingBox()).height >= 44);
      const frame = await trigger.evaluate(el => { const s = getComputedStyle(el); return { bw: s.borderTopWidth, radius: s.borderTopLeftRadius, shadow: s.boxShadow }; });
      assert.deepEqual(frame, { bw: '0px', radius: '0px', shadow: 'none' }, `${id} trigger is not a boxed button`);
      assert.ok(parseFloat(await trigger.evaluate(el => getComputedStyle(el).fontSize)) <= 12, `${id} caption stays micro`);
    }
    const toggle = page.locator('[data-wheel-toggle]');
    assert.equal(await toggle.locator('.hud-icon').count(), 1);
    assert.match(await toggle.locator('.line-action__word:visible').innerText(), /^WHEEL$/);

    // Overlay chrome: hairline instrument fields, no boxy borders, small captions.
    await activate(page, '[data-trial-panel="tag"]', false);
    await page.locator('#trial-tag').waitFor({ state: 'visible' });
    assert.equal((await page.locator('#trial-tag .trial-filter-cap').innerText()).trim(), 'MULTI · OR');
    assert.equal(await page.locator('[data-filter-tag]').first().evaluate(el => { const b = el.getBoundingClientRect(); return b.width >= 44 && b.height >= 44; }), true);
    await page.keyboard.press('Escape');
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
    await activate(page, '[data-trial-panel="year"]', false);
    await page.locator('#trial-year').waitFor({ state: 'visible' });
    assert.equal((await page.locator('#trial-year .trial-filter-cap').innerText()).trim(), 'SINGLE · AND');
    await page.keyboard.press('Escape');
    await page.locator('#trial-year').waitFor({ state: 'hidden' });
    await activate(page, '[data-trial-panel="audio"]', false);
    await page.locator('#trial-audio').waitFor({ state: 'visible' });
    const audioChrome = await page.evaluate(() => {
      const panel = document.querySelector('#trial-audio'), s = getComputedStyle(panel);
      const close = document.querySelector('.trial-audio-close').getBoundingClientRect();
      const h2 = getComputedStyle(document.querySelector('.trial-audio-heading h2'));
      return { border: s.borderTopWidth, radius: s.borderTopLeftRadius, bg: s.backgroundImage,
        close: [close.width, close.height], h2Font: parseFloat(h2.fontSize), h2Weight: h2.fontWeight,
        closeIcon: Boolean(document.querySelector('.trial-audio-close .hud-icon')) };
    });
    assert.equal(audioChrome.border, '0px');
    assert.equal(audioChrome.radius, '0px');
    assert.match(audioChrome.bg, /radial-gradient/);
    assert.ok(audioChrome.close[0] >= 44 && audioChrome.close[1] >= 44);
    assert.ok(audioChrome.h2Font <= 12 && Number(audioChrome.h2Weight) <= 400, 'Setting heading is a micro caption, not a bold headline');
    assert.equal(audioChrome.closeIcon, true);
    for (const id of ['#play-pause-btn', '#vol-fader', '#speed-fader', '#dist-fader', '#delay-fader', '#reverb-fader', '#doppler-status']) {
      const b = await page.locator(`#trial-audio ${id}`).boundingBox();
      assert.ok(b && b.width > 0 && b.height > 0, `${id} visible`);
    }
    assert.ok((await page.locator('#trial-audio #vol-fader').boundingBox()).height >= 28);
    const closeAudio = page.locator('.trial-audio-close');
    assert.ok((await closeAudio.boundingBox()).height >= 44);
    await closeAudio.click();
    await page.locator('#trial-audio').waitFor({ state: 'hidden' });

    // On-demand readouts stay small and never intercept pointer input.
    const hud = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('#archive-hud'));
      const fontSizes = [...document.querySelectorAll('#archive-hud span')].map(el => parseFloat(getComputedStyle(el).fontSize));
      return { pointer: style.pointerEvents, maxFont: Math.max(...fontSizes), minFont: Math.min(...fontSizes),
        sections: ['corpus', 'filter', 'selection', 'signal', 'mode'].map(name => Boolean(document.querySelector(`[data-hud="${name}"]`))) };
    });
    assert.equal(hud.pointer, 'none');
    assert.ok(hud.maxFont <= 10 && hud.minFont >= 7, `HUD micro typography: ${hud.minFont}-${hud.maxFont}px`);
    assert.deepEqual(hud.sections, [true, true, true, true, true]);

    // Focus visibility for triggers and controls via native keyboard navigation.
    for (const selector of ['[data-trial-panel="tag"]', '[data-trial-panel="year"]', '[data-trial-panel="audio"]']) {
      await page.locator(selector).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      assert.notEqual(await page.locator(selector).evaluate(el => getComputedStyle(el).outlineStyle), 'none', `${selector} focus-visible outline`);
    }
    const wheelToggle = page.locator('[data-wheel-toggle]');
    await wheelToggle.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    assert.match(await wheelToggle.locator('.line-action__word:visible').evaluate(el => getComputedStyle(el).textDecorationLine), /underline/,
      'Wheel trigger marks its word on keyboard focus instead of framing the button');
    assert.deepEqual(errors, []);
    console.log('PASS particle density dataset, thin-stroke icons/captions, overlay hairlines, micro HUD type, focus');
  } finally { await normal.context.close(); }

  // Reduced Motion keeps the denser galaxy static.
  const reduced = await bootPage(browser, origin, { reduce: true });
  try {
    const { page, errors } = reduced;
    await enter(page, false);
    await page.waitForFunction(() => document.body.dataset.archiveAudio === 'playing');
    await page.waitForTimeout(300);
    const first = await hashCanvas(page, '#archive-galaxy');
    await page.waitForTimeout(520);
    const second = await hashCanvas(page, '#archive-galaxy');
    assert.equal(second, first, 'Reduced Motion freezes the dense star field');
    assert.equal(await page.evaluate(() => document.querySelector('#archive-galaxy').dataset.particles), '1392');
    assert.deepEqual(errors, []);
    console.log('PASS Reduce Motion: dense star field stays static');
  } finally { await reduced.context.close(); }
}

async function suiteTagReadoutOverlap(browser, origin) {
  const viewports = [[320, 570, true], [390, 844, true], [1097, 887, false], [1440, 900, false]];
  for (const [width, height, touch] of viewports) {
    const { context, page, errors } = await bootPage(browser, origin, { width, height, touch });
    try {
      await enter(page, touch);
      const works = await worksFromDom(page);
      const tags = [...new Set(works.flatMap(w => w.tags))].sort();
      assert.ok(tags.length >= 12, `real corpus exposes at least 12 tags for the stress (${tags.length})`);
      const layout = () => page.evaluate(() => {
        const round = n => Math.round(n * 100) / 100;
        const rect = el => {
          if (!el) return null;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? { name: el.id || el.dataset.trialPanel || el.className, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null;
        };
        const hud = ['#hud-corpus', '#hud-filter', '#hud-selection', '#hud-signal', '#hud-mode'].map(s => rect(document.querySelector(s))).filter(Boolean);
        const controls = [...document.querySelectorAll('[data-trial-panel]')].map(rect).filter(Boolean)
          .map(c => ({ name: c.name, l: c.l, t: c.t, r: c.r, b: c.b }));
        const overflow = [...document.querySelectorAll('#archive-hud *')].filter(el => {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.bottom > innerHeight + 0.5);
        }).map(el => ({ tag: el.tagName, cls: el.className, text: (el.textContent || '').slice(0, 40) }));
        const tagEl = document.querySelector('[data-hud-tags]');
        const tb = rect(tagEl), fb = rect(document.querySelector('#hud-filter')), sb = rect(document.querySelector('#hud-selection'));
        return {
          hud, controls, overflow,
          tag: { text: tagEl.textContent, box: tb, sw: tagEl.scrollWidth, cw: tagEl.clientWidth, sh: tagEl.scrollHeight, ch: tagEl.clientHeight },
          filter: fb, selection: sb, mapEmpty: rect(document.querySelector('#map-empty')),
          hudEmptyVisible: !document.querySelector('#hud-empty').hidden,
          vw: innerWidth, vh: innerHeight,
        };
      });
      const overlaps = (a, b) => a && b && Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      const assertClean = (label, state) => {
        for (let i = 0; i < state.hud.length; i++) for (let j = i + 1; j < state.hud.length; j++) {
          assert.ok(overlaps(state.hud[i], state.hud[j]) <= 1,
            `${width}x${height} ${label}: ${state.hud[i].name} overlaps ${state.hud[j].name} (${round(overlaps(state.hud[i], state.hud[j]))}px²)`);
        }
        for (const item of state.hud) for (const control of state.controls) {
          assert.ok(overlaps(item, control) <= 1, `${width}x${height} ${label}: ${item.name} overlaps control ${control.name}`);
        }
        assert.equal(state.overflow.length, 0, `${width}x${height} ${label}: no HUD element clips outside the viewport (${JSON.stringify(state.overflow)})`);
        assert.ok(state.tag.box, `${label}: tag readout box is visible`);
        assert.ok(state.tag.box.l >= state.filter.l - .5 && state.tag.box.r <= state.filter.r + .5,
          `${width}x${height} ${label}: tag readout stays inside the filter box`);
        assert.ok(state.tag.sw <= state.tag.cw + 1, `${width}x${height} ${label}: tag text not horizontally clipped (${state.tag.sw}/${state.tag.cw})`);
        assert.ok(state.tag.sh <= state.tag.ch + 1, `${width}x${height} ${label}: tag text not vertically clipped (${state.tag.sh}/${state.tag.ch})`);
        assert.ok(state.filter.l >= 0 && state.filter.r <= state.vw + .5, `${width}x${height} ${label}: filter box stays inside the viewport`);
        if (width > 600 && state.selection) {
          assert.ok(state.selection.b <= state.filter.t - 1,
            `${width}x${height} ${label}: selection sits above the filter readout (gap ${round(state.filter.t - state.selection.b)})`);
        }
        if (state.mapEmpty) {
          assert.ok(state.mapEmpty.l >= 0 && state.mapEmpty.r <= state.vw + .5, `${width}x${height} ${label}: empty map message stays inside the viewport`);
          for (const item of state.hud) assert.ok(overlaps(item, state.mapEmpty) <= 1, `${width}x${height} ${label}: empty map message overlaps ${item.name}`);
        }
      };
      for (const target of [3, 6, 12]) {
        const trigger = page.locator('[data-trial-panel="tag"]');
        if (await trigger.getAttribute('aria-expanded') !== 'true') {
          await activate(page, '[data-trial-panel="tag"]', touch);
          await page.locator('#trial-tag').waitFor({ state: 'visible' });
          await page.waitForTimeout(240);
        }
        const pressed = await page.locator('[data-filter-tag][aria-pressed="true"]').evaluateAll(nodes =>
          nodes.filter(n => n.dataset.filterTag !== '__all__').map(n => n.dataset.filterTag));
        const next = tags.filter(t => !pressed.includes(t)).slice(0, target - pressed.length);
        assert.equal(next.length, target - pressed.length, `${width}: enough unpressed tags for ${target}`);
        let expected = pressed.length;
        for (const tag of next) {
          await activate(page, `[data-filter-tag="${tag}"]`, touch);
          expected += 1;
          await page.waitForFunction(count => document.querySelectorAll('[data-filter-tag][aria-pressed="true"]:not([data-filter-tag="__all__"])').length === count,
            expected, { timeout: 3000 });
          await page.waitForTimeout(90);
        }
        await page.keyboard.press('Escape');
        await page.locator('#trial-tag').waitFor({ state: 'hidden' });
        await page.waitForTimeout(300);
        const applied = (await page.locator('#hud-filter').getAttribute('data-tags') || '').split(',').filter(Boolean).length;
        assert.equal(applied, target, `${width}: ${target} tags applied`);
        assertClean(`tags-${target}`, await layout());
      }
      let zero = null;
      for (const tag of tags) for (const year of new Set(works.map(w => w.year))) {
        if (!works.some(w => w.tags.includes(tag) && w.year === year) && !zero) zero = { tag, year };
      }
      assert.ok(zero, 'a real zero-result Tag × Year pair');
      await activate(page, '[data-trial-panel="tag"]', touch);
      await page.locator('#trial-tag').waitFor({ state: 'visible' });
      await page.waitForTimeout(220);
      await activate(page, '[data-filter-tag="__all__"]', touch);
      await page.waitForFunction(() => document.querySelector('[data-filter-tag="__all__"]')?.getAttribute('aria-pressed') === 'true' &&
        document.querySelectorAll('[data-filter-tag][aria-pressed="true"]:not([data-filter-tag="__all__"])').length === 0);
      await activate(page, `[data-filter-tag="${zero.tag}"]`, touch);
      await page.waitForFunction(tag => document.querySelector(`[data-filter-tag="${tag}"]`)?.getAttribute('aria-pressed') === 'true', zero.tag);
      await page.keyboard.press('Escape');
      await page.locator('#trial-tag').waitFor({ state: 'hidden' });
      await activate(page, '[data-trial-panel="year"]', touch);
      await page.locator('#trial-year').waitFor({ state: 'visible' });
      await page.waitForTimeout(220);
      await activate(page, `[data-filter-year="${zero.year}"]`, touch);
      await page.waitForFunction(year => document.querySelector(`[data-filter-year="${year}"]`)?.getAttribute('aria-pressed') === 'true', zero.year);
      await page.keyboard.press('Escape');
      await page.locator('#trial-year').waitFor({ state: 'hidden' });
      await page.waitForTimeout(320);
      const emptyState = await layout();
      assert.equal(await page.locator('#hud-filter').getAttribute('data-matched'), '0');
      assertClean('empty', emptyState);
      assert.ok(emptyState.mapEmpty, 'empty map message is visible');
      if (width > 600) assert.equal(emptyState.hudEmptyVisible, true, 'desktop empty warning stays inside the filter readout');
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}x${height} B-1: 3/6/12 tags + empty stay bounded, unclipped, and clear of HUD/controls with selection above filter`);
    } finally { await context.close(); }
  }
}

async function suiteDesktopFixes(browser, origin) {
  // S-5 contract + S-1 action-row clearance at short desktop heights.
  const desktop = await bootPage(browser, origin, { width: 1440, height: 900 });
  try {
    const { page, errors } = desktop;
    await enter(page, false);
    const before = await page.evaluate(() => {
      const box = el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
      return {
        selectionSource: document.querySelector('#hud-selection').dataset.source,
        cardHidden: document.querySelector('#point-preview').hidden,
        detailHidden: document.querySelector('#trial-detail').hidden,
        map: box(document.querySelector('#map-target')), ambient: box(document.querySelector('#trial-ambient')),
        points: Object.fromEntries([...document.querySelectorAll('#map-target [data-work][data-work-id]')]
          .map(n => [n.dataset.workId, box(n)])),
      };
    });
    assert.equal(before.selectionSource, 'none');
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.click();
    await page.waitForTimeout(520);
    const opened = await page.evaluate(() => {
      const box = el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
      const wheelId = document.querySelector('[data-wheel-work].is-selected')?.dataset.workId ?? null;
      const mapNode = wheelId ? document.querySelector(`#map-target [data-work-id="${CSS.escape(wheelId)}"]`) : null;
      const map = document.querySelector('#map-target'), ambient = document.querySelector('#trial-ambient');
      return {
        wheelId, selectionSource: document.querySelector('#hud-selection').dataset.source,
        selectionWorkId: document.querySelector('#hud-selection').dataset.workId,
        cardHidden: document.querySelector('#point-preview').hidden, detailHidden: document.querySelector('#trial-detail').hidden,
        mapSelected: mapNode?.classList.contains('is-selected') ?? false,
        point: mapNode ? box(mapNode) : null,
        map: box(map), ambient: box(ambient),
        mapTranslate: getComputedStyle(map).translate, mapScale: getComputedStyle(map).scale,
      };
    });
    assert.ok(opened.wheelId, 'opening the Wheel commits the nearest visible station');
    assert.equal(opened.selectionSource, 'selected', 'opening the Wheel alone selects the nearest station in the HUD readout');
    assert.equal(opened.selectionWorkId, opened.wheelId);
    assert.equal(opened.cardHidden, true, 'opening the Wheel alone does not open the contextual Wheel Card');
    assert.equal(opened.detailHidden, true, 'opening the Wheel alone does not open Detail');
    assert.equal(opened.mapSelected, true, 'the selected Point receives selection emphasis');
    for (let i = 0; i < 4; i++) {
      near(opened.map[i], before.map[i], .6, `S-5 map box[${i}] unchanged by opening the Wheel`);
      near(opened.ambient[i], before.ambient[i], .6, `S-5 ambient box[${i}] unchanged by opening the Wheel`);
    }
    assert.ok(zeroTranslate(opened.mapTranslate) && Math.abs(parseFloat(opened.mapScale) - 1) < .001, 'map stays translate 0 / scale 1 on Wheel open');
    const beforePoint = before.points[opened.wheelId];
    assert.ok(beforePoint && opened.point, 'selected Point box is measured before/after opening');
    near(opened.point[0] + opened.point[2] / 2, beforePoint[0] + beforePoint[2] / 2, .6, 'selected Point centre x stays fixed');
    near(opened.point[1] + opened.point[3] / 2, beforePoint[1] + beforePoint[3] / 2, .6, 'selected Point centre y stays fixed');
    assert.ok(opened.point[2] > beforePoint[2] + .5 && opened.point[3] > beforePoint[3] + .5, 'selected Point emphasis scales 1.12 around its fixed centre (§10.2 nuance)');

    for (const [width, height] of [[1097, 887], [1366, 768], [1280, 720], [1440, 800], [1536, 864], [1200, 600]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(320);
      const info = await page.evaluate(() => {
        const box = sel => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          const r = el.getBoundingClientRect();
          return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
        };
        return {
          corpus: box('#hud-corpus'), toggle: box('[data-wheel-toggle]'),
          prev: box('[data-wheel-step="-1"]'), next: box('[data-wheel-step="1"]'),
          mode: box('#hud-mode'), signal: box('#hud-signal'), filter: box('#hud-filter'), selection: box('#hud-selection'),
        };
      });
      assert.ok(info.corpus && info.toggle && info.prev && info.next, `${width}x${height}: Wheel actions and corpus are visible`);
      for (const [name, btn] of [['toggle', info.toggle], ['prev', info.prev], ['next', info.next]]) {
        assert.ok(btn.t >= info.corpus.b + 8,
          `${width}x${height}: ${name} top ${round(btn.t)} stays below corpus bottom ${round(info.corpus.b)} (+8)`);
        for (const [hudName, hudBox] of [['corpus', info.corpus], ['mode', info.mode], ['signal', info.signal], ['filter', info.filter], ['selection', info.selection]]) {
          if (!hudBox) continue;
          const area = Math.max(0, Math.min(btn.r, hudBox.r) - Math.max(btn.l, hudBox.l)) * Math.max(0, Math.min(btn.b, hudBox.b) - Math.max(btn.t, hudBox.t));
          assert.ok(area <= 1, `${width}x${height}: ${name} overlaps HUD ${hudName} (${round(area)}px²)`);
        }
        assert.ok(btn.l >= -0.5 && btn.r <= width + 0.5 && btn.t >= -0.5 && btn.b <= height + 0.5, `${width}x${height}: ${name} stays inside the viewport`);
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS S-1/S-5: Wheel action row clears HUD corpus at 6 desktop heights; open commits station without card; selected Point scales around fixed centre');
  } finally { await desktop.context.close(); }

  // S-3: desktop selected work + audio/detail overlays yield the selection readout and never overlap HUD blocks.
  for (const [width, height] of [[1440, 900], [1097, 887]]) {
    const run = await bootPage(browser, origin, { width, height });
    try {
      const { page, errors } = run;
      await enter(page, false);
      const pick = await page.evaluate(() => {
        const scored = [...document.querySelectorAll('#map-target [data-work][data-work-id]')]
          .map(n => ({ id: n.dataset.workId, tags: (n.dataset.tags || '').length, point: n.querySelector('[data-point-float]') }))
          .filter(x => x.point && x.point.href.startsWith('https://') && x.point.tabIndex >= 0)
          .sort((a, b) => b.tags - a.tags);
        for (const x of scored) {
          const b = x.point.getBoundingClientRect(), px = b.x + b.width / 2, py = b.y + b.height / 2;
          if (px > innerWidth * .12 && px < innerWidth * .75 && py > innerHeight * .2 && py < innerHeight * .8 &&
              x.point.contains(document.elementFromPoint(px, py))) return { id: x.id, x: px, y: py };
        }
        return null;
      });
      assert.ok(pick, `${width}: a selectable real Point with a long tag list`);
      await page.mouse.click(pick.x, pick.y);
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      await page.locator('#trial-detail-close').click();
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      await page.waitForTimeout(240);
      const selected = await page.evaluate(() => ({
        source: document.querySelector('#hud-selection').dataset.source,
        workId: document.querySelector('#hud-selection').dataset.workId,
        display: getComputedStyle(document.querySelector('#hud-selection')).display,
      }));
      assert.equal(selected.source, 'selected');
      assert.equal(selected.workId, pick.id);
      assert.notEqual(selected.display, 'none', `${width}: selection readout is visible after closing Detail`);
      const panels = () => page.evaluate(() => {
        const rect = el => {
          if (!el) return null;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? { name: el.id, l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
        };
        return {
          hud: ['#hud-corpus', '#hud-filter', '#hud-selection', '#hud-signal', '#hud-mode'].map(s => rect(document.querySelector(s))).filter(Boolean),
          panels: ['#trial-audio', '#trial-detail'].map(s => rect(document.querySelector(s))).filter(Boolean),
          selectionDisplay: getComputedStyle(document.querySelector('#hud-selection')).display,
        };
      });
      const assertPanelClear = (label, snapshot) => {
        assert.equal(snapshot.panels.length, 1, `${width} ${label}: exactly one overlay is open`);
        assert.equal(snapshot.selectionDisplay, 'none', `${width} ${label}: active selection readout yields to the overlay`);
        const p = snapshot.panels[0];
        for (const item of snapshot.hud) {
          if (item.name === '#hud-selection') continue;
          const area = Math.max(0, Math.min(p.r, item.r) - Math.max(p.l, item.l)) * Math.max(0, Math.min(p.b, item.b) - Math.max(p.t, item.t));
          assert.ok(area <= 1, `${width} ${label}: ${p.name} overlaps HUD ${item.name} (${round(area)}px²)`);
        }
      };
      await page.locator('[data-trial-panel="audio"]').click();
      await page.locator('#trial-audio').waitFor({ state: 'visible' });
      await page.waitForTimeout(260);
      assertPanelClear('selected+audio', await panels());
      await page.locator('.trial-audio-close').click();
      await page.locator('#trial-audio').waitFor({ state: 'hidden' });
      await page.waitForTimeout(220);
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector('#hud-selection')).display), 'none', `${width}: selection readout returns after closing audio`);
      const pb = await page.locator(`#map-target [data-work-id="${pick.id}"] [data-point-float]`).evaluate(el => {
        const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      });
      await page.mouse.click(pb.x, pb.y);
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      await page.waitForTimeout(260);
      assertPanelClear('selected+detail', await panels());
      await page.locator('#trial-detail-close').click();
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      await page.waitForTimeout(220);
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector('#hud-selection')).display), 'none', `${width}: selection readout returns after closing Detail`);
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}x${height} S-3: desktop selection yields to audio/detail overlay with no HUD overlap and returns on close`);
    } finally { await run.context.close(); }
  }
}

async function suitePortraitKeyboardFixes(browser, origin) {
  const run = await bootPage(browser, origin, { width: 320, height: 570, touch: true });
  try {
    const { page, errors } = run;
    await enter(page, true);
    const works = await worksFromDom(page);
    const tags = [...new Set(works.flatMap(w => w.tags))].sort();
    // Prefer the two longest tag names (widest wrapped readout) with a year that still leaves a live Point.
    const longest = [...tags].sort((a, b) => b.length - a.length).slice(0, 2);
    const activeLong = works.filter(w => w.tags.includes(longest[0]) || w.tags.includes(longest[1]));
    const yearLong = activeLong.map(w => w.year).find(y => activeLong.some(w => w.year === y));
    assert.ok(yearLong, 'two active tags + year leave at least one live Point');
    const combo = { tags: longest, year: yearLong };
    await activate(page, '[data-trial-panel="tag"]', true);
    for (const tag of combo.tags) await activate(page, `[data-filter-tag="${tag}"]`, true);
    await page.keyboard.press('Escape');
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
    await activate(page, '[data-trial-panel="year"]', true);
    await activate(page, `[data-filter-year="${combo.year}"]`, true);
    await page.keyboard.press('Escape');
    await page.locator('#trial-year').waitFor({ state: 'hidden' });
    await page.waitForTimeout(280);
    let focusedPoint = false;
    for (let i = 0; i < 40 && !focusedPoint; i++) {
      await page.keyboard.press('Tab');
      focusedPoint = await page.evaluate(() => Boolean(document.activeElement?.closest?.('#map-target [data-work]')));
      if (!focusedPoint) await page.waitForTimeout(25);
    }
    assert.equal(focusedPoint, true, 'real Tab keydown reaches a live filtered Point');
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    await page.waitForTimeout(220);
    const read = () => page.evaluate(() => {
      const rect = el => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { name: el.id, l: r.left, t: r.top, r: r.right, b: r.bottom } : null;
      };
      const hud = ['#hud-corpus', '#hud-filter', '#hud-signal', '#hud-mode'].map(s => rect(document.querySelector(s))).filter(Boolean);
      const hint = document.querySelector('#hud-hint');
      return {
        hud, card: rect(document.querySelector('#point-preview')), detail: rect(document.querySelector('#trial-detail')),
        audio: rect(document.querySelector('#trial-audio')), hintVisible: !hint.hidden, hintText: hint.textContent || '',
        hudBottom: Math.max(...hud.map(h => h.b)),
        selectionDisplay: getComputedStyle(document.querySelector('#hud-selection')).display,
        bodyVar: document.body.style.getPropertyValue('--th-hud-bottom'), vw: innerWidth, vh: innerHeight,
      };
    });
    const overlaps = (a, b) => a && b ? Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t)) : 0;
    const assertOverlayClear = (label, state, overlay, hintPattern) => {
      assert.ok(overlay, `${label}: overlay is visible`);
      assert.equal(state.hintVisible, true, `${label}: the real keyboard hint is visible`);
      assert.match(state.hintText, hintPattern, `${label}: the keydown hint text is current`);
      assert.ok(overlay.t >= state.hudBottom + 7,
        `${label}: overlay top ${round(overlay.t)} clears the measured HUD bottom ${round(state.hudBottom)} (+8)`);
      for (const h of state.hud) assert.ok(overlaps(overlay, h) <= 1, `${label}: overlay overlaps HUD ${h.name} (${round(overlaps(overlay, h))}px²)`);
      assert.ok(overlay.l >= -0.5 && overlay.r <= state.vw + 0.5 && overlay.t >= -0.5 && overlay.b <= state.vh + 0.5, `${label}: overlay stays inside the viewport`);
    };
    const obs = await read();
    assert.equal(obs.selectionDisplay, 'none', 'portrait observation hides the duplicate selection strip');
    assertOverlayClear('observation+hint+active filters', obs, obs.card, /TAB FOCUS/);
    await page.keyboard.press('Enter');
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    await page.waitForTimeout(240);
    const det = await read();
    assert.equal(det.selectionDisplay, 'none', 'portrait Detail hides the duplicate selection strip');
    assertOverlayClear('Detail+hint+active filters', det, det.detail, /ENTER OPEN/);
    assert.ok(det.detail.b <= 570 - 52 + .5, `Detail stays above the bottom dock (${round(det.detail.b)} <= 518.5)`);
    await page.keyboard.press('Escape');
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.mouse.move(5, 5);
    await page.waitForTimeout(260);
    await page.locator('[data-trial-panel="audio"]').tap();
    await page.locator('#trial-audio').waitFor({ state: 'visible' });
    await page.waitForTimeout(280);
    const aud = await read();
    assert.ok(aud.audio, 'portrait audio drawer is visible with active filters');
    assert.ok(aud.audio.t >= aud.hudBottom + 7, `portrait audio top ${round(aud.audio.t)} clears measured HUD bottom ${round(aud.hudBottom)} (+8)`);
    for (const h of aud.hud) assert.ok(overlaps(aud.audio, h) <= 1, `portrait audio overlaps HUD ${h.name}`);
    assert.ok(aud.audio.b <= 570 - 52 + .5, `portrait audio stays above the bottom dock (${round(aud.audio.b)} <= 518.5)`);
    await page.locator('.trial-audio-close').tap();
    await page.locator('#trial-audio').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('PASS 320x570 S-2: real Tab/Enter keydown hints + active tags/year clear measured HUD for observation, Detail and audio');
  } finally { await run.context.close(); }
}

async function suiteWheelCardHover(browser, origin) {
  for (const [width, height] of [[1440, 900], [1097, 887]]) {
    const run = await bootPage(browser, origin, { width, height });
    try {
      const { page, errors } = run;
      await enter(page, false);
      const toggle = page.locator('[data-wheel-toggle]');
      await toggle.click();
      await page.waitForTimeout(480);
      await page.locator('#archive-wheel').focus();
      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(() => document.querySelector('#point-preview')?.classList.contains('is-wheel-card'));
      await page.waitForTimeout(450);
      const card = page.locator('#point-preview');
      await card.waitFor({ state: 'visible' });
      const state = () => page.evaluate(() => ({
        hidden: document.querySelector('#point-preview').hidden,
        classes: document.querySelector('#point-preview').className,
        kind: document.querySelector('[data-preview-kind]').textContent,
        title: document.querySelector('#point-preview-title').textContent,
        selectionId: document.querySelector('#hud-selection').dataset.workId,
        selectionSource: document.querySelector('#hud-selection').dataset.source,
        wheelStation: document.querySelector('[data-wheel-work].is-selected')?.dataset.workId ?? null,
        provisional: document.querySelectorAll('#map-target [data-work].is-provisional').length,
        detailHidden: document.querySelector('#trial-detail').hidden,
      }));
      const before = await state();
      assert.ok(before.classes.includes('is-wheel-card') && !before.classes.includes('is-observation'), 'Wheel browsing shows the Wheel Card');
      assert.equal(before.kind, 'WHEEL CARD');
      assert.ok(before.wheelStation, 'Wheel station is selected');
      const hoverIndex = await page.locator('#map-target [data-point-float]').evaluateAll((nodes, exclude) => nodes.findIndex(node => {
        const work = node.closest('[data-work]');
        if (!work || work.dataset.workId === exclude || work.classList.contains('is-inactive')) return false;
        if (!node.href.startsWith('https://') || node.tabIndex < 0) return false;
        const b = node.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
        return x > innerWidth * .15 && x < innerWidth * .65 && y > innerHeight * .2 && y < innerHeight * .8 && node.contains(document.elementFromPoint(x, y));
      }), before.wheelStation);
      assert.ok(hoverIndex >= 0, `${width}: a different unobstructed Point is available`);
      const hoverPoint = page.locator('#map-target [data-point-float]').nth(hoverIndex);
      const hb = await hoverPoint.boundingBox();
      const hovered = await hoverPoint.evaluate(node => ({ id: node.closest('[data-work]').dataset.workId, title: node.closest('[data-work]').dataset.tooltipTitle }));
      const hoverId = hovered.id;
      assert.notEqual(hoverId, before.wheelStation);
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2, { steps: 6 });
      await page.waitForTimeout(340);
      const during = await state();
      assert.equal(during.hidden, false, 'hovering a Point while the Wheel is open shows its observation window');
      assert.ok(during.classes.includes('is-observation') && !during.classes.includes('is-wheel-card'), 'Point hover shows observation while browsing');
      assert.equal(during.kind, 'OBSERVATION');
      assert.equal(during.title, hovered.title, 'observation shows the hovered work');
      assert.equal(during.wheelStation, before.wheelStation, 'Wheel station unchanged by Point hover');
      assert.equal(during.provisional, 1, 'hovered Point gets the transient provisional mark');
      await page.mouse.move(8, 8, { steps: 5 });
      await page.waitForTimeout(460);
      const after = await state();
      assert.equal(after.hidden, false, 'leaving the Point restores the Wheel Card while the Wheel stays open');
      assert.ok(after.classes.includes('is-wheel-card') && !after.classes.includes('is-observation'), 'restored card is the Wheel Card');
      assert.equal(after.kind, 'WHEEL CARD');
      assert.equal(after.title, before.title, 'restored Wheel Card shows the current Wheel station work again');
      assert.equal(after.wheelStation, before.wheelStation, 'Wheel station still unchanged');
      assert.equal(after.provisional, 0, 'provisional mark clears when the observation hides');
      await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#trial-detail').getAttribute('data-work-id'), hoverId, 'Point click during the Wheel opens that work Detail');
      await page.keyboard.press('Escape');
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      await page.waitForTimeout(180);
      if (await toggle.getAttribute('aria-expanded') === 'true') { await toggle.click(); await page.waitForTimeout(420); }
      const obsIndex = await page.locator('#map-target [data-point-float]').evaluateAll(nodes => nodes.findIndex(node => {
        const work = node.closest('[data-work]');
        if (!work || work.classList.contains('is-inactive')) return false;
        if (!node.href.startsWith('https://') || node.tabIndex < 0) return false;
        const b = node.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2;
        return x > innerWidth * .15 && x < innerWidth * .65 && y > innerHeight * .2 && y < innerHeight * .8 && node.contains(document.elementFromPoint(x, y));
      }));
      assert.ok(obsIndex >= 0, `${width}: a usable Point is available with the Wheel closed`);
      const ob = await page.locator('#map-target [data-point-float]').nth(obsIndex).boundingBox();
      await page.mouse.move(ob.x + ob.width / 2, ob.y + ob.height / 2, { steps: 6 });
      await card.waitFor({ state: 'visible' });
      const closedHover = await state();
      assert.ok(closedHover.classes.includes('is-observation') && !closedHover.classes.includes('is-wheel-card'), 'Wheel-closed Point hover shows the observation window');
      assert.equal(closedHover.kind, 'OBSERVATION');
      await page.mouse.move(8, 8, { steps: 5 });
      await card.waitFor({ state: 'hidden' });
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}x${height} S-4: Wheel Card restored after Point hover/leave, Point click opens Detail, Wheel-closed hover still observes`);
    } finally { await run.context.close(); }
  }
}

async function suiteAudioSpeedReadout(browser, origin) {
  const run = await bootPage(browser, origin, { width: 1440, height: 900 });
  try {
    const { page, errors } = run;
    await enter(page, false);
    await page.waitForFunction(() => Number(document.querySelector('#hud-signal').dataset.elapsed) > 3.1, null, { timeout: 15000 });
    const read = () => page.evaluate(() => ({
      elapsed: Number(document.querySelector('#hud-signal').dataset.elapsed),
      time: document.querySelector('[data-hud-audio-time]').textContent,
      speed: Number(document.querySelector('#speed-fader').value),
    }));
    await page.locator('[data-trial-panel="audio"]').click();
    await page.locator('#trial-audio').waitFor({ state: 'visible' });
    await page.locator('#speed-fader').focus();
    const base = await read();
    assert.equal(base.speed, 1);
    assert.match(base.time, /^00:0[3-9] \/ \d\d:\d\d$/);
    const t0 = Date.now();
    await page.keyboard.press('End');
    await page.waitForTimeout(270);
    const at2 = await read();
    const dt2 = (Date.now() - t0) / 1000;
    assert.equal(at2.speed, 2, 'End sets Speed to 2');
    assert.ok(at2.elapsed - base.elapsed <= dt2 * 2 + .55,
      `Speed 1->2 never retroactively jumps elapsed (${base.elapsed} -> ${at2.elapsed} over ${round(dt2)}s)`);
    assert.ok(at2.elapsed >= base.elapsed, 'elapsed is monotonic across a Speed change');
    await page.waitForTimeout(900);
    const at2b = await read();
    const rate2 = (at2b.elapsed - at2.elapsed) / ((Date.now() - t0) / 1000 - dt2);
    assert.ok(rate2 > 1.1 && rate2 < 2.9, `Speed 2 advances near 2x (measured ${round(rate2)}x)`);
    await page.keyboard.press('Home');
    await page.waitForTimeout(320);
    const at0 = await read();
    assert.equal(at0.speed, 0, 'Home sets Speed to 0');
    assert.ok(at0.elapsed > 3, `Speed 0 keeps mid-track elapsed instead of resetting (${at0.elapsed})`);
    assert.ok(at0.elapsed >= at2b.elapsed - .25, `Speed 0 freezes around the previous position (${at2b.elapsed} -> ${at0.elapsed})`);
    assert.doesNotMatch(at0.time, /^00:00 /, 'Speed 0 never shows 00:00 while mid-track');
    await page.waitForTimeout(850);
    const at0b = await read();
    assert.ok(Math.abs(at0b.elapsed - at0.elapsed) <= .08, `Speed 0 freezes elapsed (${at0.elapsed} -> ${at0b.elapsed})`);
    await page.keyboard.press('End');
    await page.waitForTimeout(300);
    const resume = await read();
    assert.equal(resume.speed, 2);
    assert.ok(resume.elapsed >= at0b.elapsed - .15 && resume.elapsed <= at0b.elapsed + 1.2,
      `resuming from Speed 0 continues from the frozen position (${at0b.elapsed} -> ${resume.elapsed})`);
    await page.waitForTimeout(750);
    const resume2 = await read();
    assert.ok(resume2.elapsed - resume.elapsed > .6 && resume2.elapsed - resume.elapsed < 2.6,
      `resumed playback advances near 2x (${resume.elapsed} -> ${resume2.elapsed})`);
    assert.match(resume2.time, /^\d\d:\d\d \/ \d\d:\d\d$/);
    assert.deepEqual(errors, []);
    console.log('PASS B-2: Signal elapsed integrates across Speed 1->2, freezes at Speed 0 without 00:00 reset, resumes from frozen position');
  } finally { await run.context.close(); }
}

(async () => {
  const server = await startServer();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, headless: true, chromiumSandbox: true,
    args: ['--no-proxy-server', '--mute-audio', '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  try {
    await suiteBootAndReadouts(browser, origin);
    await suiteFiltersGhosts(browser, origin);
    await suiteObservation(browser, origin);
    await suiteWheelA(browser, origin);
    await suiteResponsive(browser, origin);
    await suitePortraitOverlap(browser, origin);
    await suiteThumbnailPlaceholder(browser, origin);
    await suiteParticlesAndA11y(browser, origin);
    await suiteTagReadoutOverlap(browser, origin);
    await suiteDesktopFixes(browser, origin);
    await suitePortraitKeyboardFixes(browser, origin);
    await suiteWheelCardHover(browser, origin);
    await suiteAudioSpeedReadout(browser, origin);
    console.log('HUD direction A final regression: all suites PASS');
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
