// HUD rough direction A/B regression on the built /archive-rebuild/ route.
// Real Chrome input against an ephemeral loopback server only.
// Run after `npm run build` with PLAYWRIGHT_CORE and CHROME_PATH set.
const assert = require('node:assert/strict');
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

    // Audio states: PAUSED, MUTED, STOPPED with frozen clock, then LIVE again.
    await activate(page, '[data-trial-panel="audio"]', false);
    const audioPanel = page.locator('#trial-audio');
    await audioPanel.waitFor({ state: 'visible' });
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(() => document.body.dataset.archiveAudio === 'paused');
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'PAUSED');
    await page.locator('#play-pause-btn').click();
    await page.waitForFunction(() => document.body.dataset.archiveAudio === 'playing');
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'LIVE');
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
    assert.equal(await page.locator('#map-empty').isVisible(), true);
    assert.match(await page.locator('#map-empty').textContent(), /NO WORKS MATCH/);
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

  // Touch: no hover window; tap goes straight to Detail.
  const mobile = await bootPage(browser, origin, { width: 390, height: 844, touch: true });
  try {
    const { page } = mobile;
    await enter(page, true);
    const point = await usablePoint(page);
    const data = await point.evaluate(node => ({ id: node.closest('[data-work]').dataset.workId, href: node.href }));
    const b = await point.boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#trial-detail').getAttribute('data-work-id'), data.id);
    assert.equal(await page.locator('#trial-detail-link').getAttribute('href'), data.href);
    assert.equal(await page.locator('#point-preview').isVisible(), false, 'touch opens Detail without a hover window');
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    assert.deepEqual(mobile.errors, []);
    console.log('PASS touch: tap opens Detail directly, no hover observation window');
  } finally { await mobile.context.close(); }
}

function rimInfo(page) {
  return page.evaluate(() => {
    const wheel = document.querySelector('#archive-wheel');
    const ring = document.querySelector('.archive-wheel__orbit-ring');
    const arc = document.querySelector('.archive-wheel__trial-arc');
    const box = el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    const style = el => getComputedStyle(el);
    return {
      htmlOrbit: document.documentElement.classList.contains('wheel-orbit'),
      shape: document.documentElement.dataset.wheelShape,
      ringBox: box(ring), ringDisplay: style(ring).display,
      arcBox: box(arc), arcDisplay: style(arc).display,
      rimWidth: style(document.querySelector('.archive-wheel__arc-rim')).strokeWidth,
      orbitRimWidth: style(document.querySelector('.archive-wheel__orbit-rim')).strokeWidth,
      orbitTicks: [...ring.querySelectorAll('line')].filter(line => style(line).display !== 'none' && style(line).stroke !== 'none').length,
      tickCount: [...arc.querySelectorAll('line')].filter(line => style(line).display !== 'none').length,
      scale: new DOMMatrix(style(ring).transform === 'none' ? undefined : style(ring).transform).a,
      wheelBg: style(wheel).backgroundColor, wheelBgImage: style(wheel).backgroundImage,
      ringFills: [...ring.querySelectorAll('circle')].map(circle => style(circle).fill), ringBg: style(ring).backgroundColor,
      map: box(document.querySelector('#map-target')), ambient: box(document.querySelector('#trial-ambient')),
      mapFilter: style(document.querySelector('#map-target')).filter, ambientFilter: style(document.querySelector('#trial-ambient')).filter,
      mapScale: style(document.querySelector('#map-target')).scale, mapTranslate: style(document.querySelector('#map-target')).translate,
      ambientScale: style(document.querySelector('#trial-ambient')).scale, ambientTranslate: style(document.querySelector('#trial-ambient')).translate,
      bodyExpanded: document.body.classList.contains('wheel-expanded'),
      toggleExpanded: document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded'),
    };
  });
}

async function suiteOrbit(browser, origin) {
  // A baseline shape at 1440x900.
  const a = await bootPage(browser, origin);
  let aInfo;
  try {
    await enter(a.page, false);
    aInfo = await rimInfo(a.page);
    assert.equal(aInfo.htmlOrbit, false);
    assert.equal(aInfo.shape, 'arc');
    assert.notEqual(aInfo.arcDisplay, 'none');
    assert.equal(aInfo.ringDisplay, 'none');
    assert.ok(aInfo.tickCount > 0, 'idle arc has fine ticks');
    const aIdleHud = await a.page.evaluate(() => ({
      corpus: document.querySelector('#hud-corpus').textContent.replace(/\s+/g, ' ').trim(),
      filter: document.querySelector('#hud-filter').textContent.replace(/\s+/g, ' ').trim(),
      map: document.querySelector('#map-target').getBoundingClientRect().toJSON(),
    }));
    await a.page.locator('[data-wheel-toggle]').click();
    await a.page.waitForTimeout(500);
    const aOpen = await rimInfo(a.page);
    assert.ok(aOpen.arcBox[2] > 0);
    assert.equal(aOpen.rimWidth, '1px');
    assert.equal(aOpen.tickCount, 0, 'open arc has no individual ticks');
    // Latest owner rule: opening the Wheel is a pure overlay; the map/sky never zoom or move.
    near(aOpen.map[2], aInfo.map[2], .5, 'A overlay keeps the map scale at 1');
    near(aOpen.map[0], aInfo.map[0], .5, 'A overlay keeps map x fixed');
    near(aOpen.ambient[2], aInfo.ambient[2], .5, 'A overlay keeps the backdrop scale at 1');
    near(aOpen.ambient[0], aInfo.ambient[0], .5, 'A overlay keeps backdrop x fixed');
    assert.ok(parseFloat(aOpen.mapScale) === 1 && parseFloat(aOpen.ambientScale) === 1, 'A keeps map/backdrop scale 1');
    assert.ok(zeroTranslate(aOpen.mapTranslate) && zeroTranslate(aOpen.ambientTranslate), 'A keeps translate 0');
    near(aOpen.map[0] + aOpen.map[2] / 2, 720, .5, 'A open map stays centered');
    await a.page.locator('[data-wheel-toggle]').click();
    await a.page.waitForTimeout(420);
    const aClosed = await rimInfo(a.page);
    near(aClosed.map[2], aInfo.map[2], .5, 'A close restores map scale');
    assert.deepEqual(a.errors, []);
    aInfo = { ...aInfo, hud: aIdleHud };
  } finally { await a.context.close(); }

  const b = await bootPage(browser, origin, { query: '?wheel=orbit' });
  try {
    const { page, errors } = b;
    await enter(page, false);
    const idle = await rimInfo(page);
    assert.equal(idle.htmlOrbit, true, '?wheel=orbit selects shape B before paint');
    assert.equal(idle.shape, 'orbit');
    assert.equal(idle.arcDisplay, 'none', 'B hides the half-circle arc');
    assert.notEqual(idle.ringDisplay, 'none');
    assert.equal(idle.orbitTicks, 60, 'full orbit ring exposes fine radial ticks');
    assert.ok(Math.abs(idle.ringBox[2] - idle.ringBox[3]) < .5, 'orbit dial is a true circle box');
    assert.ok(Math.abs(idle.scale - .22) < .02, 'collapsed B is a small ring');
    assert.equal(idle.orbitRimWidth, '1px');
    assert.ok(Math.abs(idle.map[0] - aInfo.map[0]) < .5 && Math.abs(idle.map[2] - aInfo.map[2]) < .5, 'A and B share the same map layout');
    const hudIdle = await page.evaluate(() => ({
      corpus: document.querySelector('#hud-corpus').textContent.replace(/\s+/g, ' ').trim(),
      filter: document.querySelector('#hud-filter').textContent.replace(/\s+/g, ' ').trim(),
    }));
    assert.equal(hudIdle.corpus, aInfo.hud.corpus, 'A/B share the same corpus readout');
    assert.equal(hudIdle.filter, aInfo.hud.filter, 'A/B share the same filter readout');

    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.click();
    await page.waitForTimeout(520);
    const open = await rimInfo(page);
    assert.equal(open.toggleExpanded, 'true');
    assert.equal(open.bodyExpanded, true);
    assert.equal(open.arcDisplay, 'none');
    assert.ok(Math.abs(open.scale - 1) < .01, 'open orbit ring is full size');
    const size = open.ringBox[2];
    assert.ok(size > 400 && size <= 600, `orbit diameter is tuned for the map (${size}px)`);
    assert.ok(Math.abs(open.ringBox[0] + size - 1440) <= 12, 'orbit hugs the right edge');
    assert.ok(open.ringBox[0] > 700, 'dial does not cover the left/center map');

    // Hollow surface: transparent container/ring/labels, no map dim or blur.
    assert.equal(open.wheelBg, 'rgba(0, 0, 0, 0)');
    assert.equal(open.wheelBgImage, 'none');
    assert.ok(open.ringFills.length >= 3 && open.ringFills.every(fill => fill === 'none'), 'every orbit circle is an unfilled outline');
    assert.equal(open.ringBg, 'rgba(0, 0, 0, 0)');
    assert.equal(open.mapFilter, 'none');
    assert.equal(open.ambientFilter, 'none');
    const blur = await page.evaluate(() => {
      const found = [];
      for (const el of document.querySelectorAll('*')) {
        const s = getComputedStyle(el);
        if ((s.filter && s.filter.includes('blur')) || s.backdropFilter !== 'none') found.push(el.id || el.className || el.tagName);
      }
      return found;
    });
    assert.deepEqual(blur, [], 'B uses no blur or backdrop-filter anywhere');
    const labelSurface = await page.locator(selectShown).evaluate(el => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, img: s.backgroundImage, border: s.borderLeftWidth, shadow: s.boxShadow };
    });
    assert.equal(labelSurface.bg, 'rgba(0, 0, 0, 0)');
    assert.equal(labelSurface.img, 'none');
    assert.equal(labelSurface.border, '0px');
    assert.equal(labelSurface.shadow, 'none');

    // Opening the Wheel never moves or zooms the map/backdrop (both A and B).
    near(open.map[2], idle.map[2], .5, 'B keeps map scale at 1');
    near(open.map[0], idle.map[0], .5, 'B keeps map x fixed');
    near(open.ambient[2], idle.ambient[2], .5, 'B keeps backdrop scale at 1');
    near(open.ambient[0], idle.ambient[0], .5, 'B keeps backdrop x fixed');
    assert.ok(parseFloat(open.mapScale) === 1 && parseFloat(open.ambientScale) === 1, 'B keeps map/backdrop scale 1');
    assert.ok(zeroTranslate(open.mapTranslate) && zeroTranslate(open.ambientTranslate), 'B keeps translate 0');
    near(open.map[0] + open.map[2] / 2, 720, .5, 'B map center x fixed');
    near(open.ambient[0] + open.ambient[2] / 2, 720, .5, 'B backdrop center x fixed');

    // Radial labels fan around the full ring (selected at the left anchor, multiple angles).
    const labels = await page.evaluate(() => {
      const ring = document.querySelector('.archive-wheel__orbit-ring').getBoundingClientRect();
      const cx = ring.x + ring.width / 2, cy = ring.y + ring.height / 2, R = ring.width / 2;
      return [...document.querySelectorAll('[data-wheel-work]')].filter(el => el.style.visibility === 'visible' && +getComputedStyle(el).opacity > .05).map(el => {
        const s = getComputedStyle(el), m = new DOMMatrix(s.transform);
        return { id: el.dataset.workId, selected: el.classList.contains('is-selected'),
          rotation: Math.atan2(m.b, m.a) * 180 / Math.PI, e: m.e, f: m.f,
          anchorX: cx + m.e, anchorY: cy + m.f + el.offsetHeight / 2, height: el.offsetHeight,
          pointer: s.pointerEvents, bx: el.getBoundingClientRect().toJSON() };
      });
    });
    assert.ok(labels.length >= 5, 'orbit open shows a radial fan of labels');
    const selected = labels.find(label => label.selected);
    assert.ok(selected, 'orbit selects a station');
    near(selected.rotation, 0, .2, 'selected orbit label is horizontal');
    near(selected.anchorX, open.ringBox[0] + size / 2 - (size / 2 - 6), .5, 'selected label anchors on the left ring point');
    near(selected.anchorY, open.ringBox[1] + size / 2, .5, 'selected label anchors at ring center y');
    const rotations = labels.map(l => l.rotation);
    assert.ok(Math.max(...rotations) - Math.min(...rotations) > 60, 'labels rotate radially around the ring');
    assert.ok(labels.some(l => !l.selected && Math.abs(l.rotation) > 20), 'neighbor labels fan at radial angles');
    assert.ok(labels.every(label => label.pointer === 'auto' || !label.selected), 'outermost labels remain passive');

    const ringBox = open.ringBox;
    const center = { x: ringBox[0] + ringBox[2] / 2, y: ringBox[1] + ringBox[3] / 2 };
    const radius = ringBox[2] / 2;

    // Hollow interior: pointer events pass through the transparent centre and inner disc.
    const hollow = await page.evaluate(({ cx, cy, r }) => {
      const inside = [];
      for (const [dx, dy] of [[0, 0], [r * .2, 0], [-r * .2, 0], [0, -r * .2], [0, r * .2], [r * .12, -r * .14]]) {
        const el = document.elementFromPoint(Math.floor(cx + dx), Math.floor(cy + dy));
        inside.push({ el: el?.id || el?.className || el?.tagName, wheel: Boolean(el?.closest?.('#archive-wheel')) });
      }
      return inside;
    }, { cx: center.x, cy: center.y, r: radius });
    assert.ok(hollow.every(hit => hit.wheel === false), 'orbit interior passes pointer events through: ' + JSON.stringify(hollow));

    // Wheel input only on the ring: centre scroll is not consumed; ring scroll is.
    const offsetBefore = await page.evaluate(() => Number(document.querySelector('#archive-wheel').dataset.wheelOffset));
    await page.mouse.move(Math.floor(center.x), Math.floor(center.y));
    await page.mouse.wheel(0, 110);
    await page.waitForTimeout(220);
    let log = await page.evaluate(() => window.__wheelLog.at(-1));
    assert.equal(log.trusted, true);
    assert.equal(log.prevented, false, 'wheel over the hollow center is never captured');
    assert.equal(await page.evaluate(() => Number(document.querySelector('#archive-wheel').dataset.wheelOffset)), offsetBefore);

    // Find an exposed circumference point (rightmost at the initial station has no label).
    const ringPoint = await page.evaluate(({ cx, cy, r }) => {
      for (const angle of [0, .5, 1, Math.PI, Math.PI * .75, -Math.PI * .75, Math.PI * .25, -Math.PI * .25]) {
        for (const radiusOffset of [0, -2, 2, -4, 4]) {
          const x = Math.floor(cx + (r + radiusOffset) * Math.cos(angle));
          const y = Math.floor(cy + (r + radiusOffset) * Math.sin(angle));
          const el = document.elementFromPoint(x, y);
          if (el?.hasAttribute?.('data-orbit-track')) return { x, y };
        }
      }
      return null;
    }, { cx: center.x, cy: center.y, r: radius });
    assert.ok(ringPoint, 'orbit circumference has an exposed interactive track');
    await page.mouse.move(ringPoint.x, ringPoint.y);
    const logCount = await page.evaluate(() => window.__wheelLog.length);
    await page.mouse.wheel(0, 110);
    await page.waitForFunction(count => window.__wheelLog.length > count && window.__wheelLog.at(-1).checked, logCount);
    log = await page.evaluate(() => window.__wheelLog.at(-1));
    assert.equal(log.trusted, true);
    assert.equal(log.prevented, true, 'wheel on the orbit ring is consumed');
    assert.equal(log.target, 'wheel');
    await page.waitForTimeout(700);
    const afterRing = await page.evaluate(() => ({
      offset: Number(document.querySelector('#archive-wheel').dataset.wheelOffset),
      selected: document.querySelector('[data-wheel-work].is-selected')?.dataset.wheelIndex,
      pos: document.querySelector('[data-hud-position]').textContent,
      total: document.querySelector('[data-wheel-filter-total]')?.textContent ?? document.querySelectorAll('[data-wheel-work]:not(.is-hidden)').length,
    }));
    assert.ok(afterRing.offset > offsetBefore + .5, 'ring wheel advances the station');
    assert.equal(afterRing.pos, `WHEEL ${String(Number(afterRing.selected) + 1).padStart(2, '0')} / ${String(afterRing.total).padStart(2, '0')}`);

    // Map operations inside the hollow dial remain reachable: click a real Point inside.
    const innerPoint = await page.evaluate(({ cx, cy, r }) => {
      for (const node of document.querySelectorAll('#map-target [data-point-float]')) {
        const b = node.getBoundingClientRect(), x = Math.floor(b.x + b.width / 2), y = Math.floor(b.y + b.height / 2);
        const dist = Math.hypot(x - cx, y - cy);
        if (dist > r * .95 || dist < r * .16) continue;
        const hit = document.elementFromPoint(x, y);
        if (hit && !hit.closest('#archive-wheel') && hit.closest('[data-work]')) {
          return { x, y, id: hit.closest('[data-work]').dataset.workId, title: hit.closest('[data-work]').dataset.tooltipTitle };
        }
      }
      return null;
    }, { cx: center.x, cy: center.y, r: radius });
    assert.ok(innerPoint, 'a real Point centre sits inside the clear hollow interior of the orbit dial');
    await page.mouse.click(innerPoint.x, innerPoint.y);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#trial-detail').getAttribute('data-work-id'), innerPoint.id, 'a Point under the hollow dial opens Detail');
    assert.equal(await page.locator('#trial-detail-title').textContent(), innerPoint.title);
    await page.keyboard.press('Escape');
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(100);

    // Ring drag rotates the dial; the click action on a selected label opens Detail.
    const dragPoint = await page.evaluate(({ cx, cy, r }) => {
      for (const angle of [0, Math.PI, 1, -1, 2, -2, .5, -.5]) {
        for (const dr of [0, -3, 3]) {
          const x = Math.floor(cx + (r + dr) * Math.cos(angle)), y = Math.floor(cy + (r + dr) * Math.sin(angle));
          if (document.elementFromPoint(x, y)?.hasAttribute?.('data-orbit-track')) return { x, y };
        }
      }
      return null;
    }, { cx: center.x, cy: center.y, r: radius });
    assert.ok(dragPoint, 'exposed orbit track accepts drag');
    const beforeDrag = await page.locator(selectShown).getAttribute('data-work-id');
    await page.mouse.move(dragPoint.x, dragPoint.y);
    await page.mouse.down();
    await page.mouse.move(dragPoint.x, dragPoint.y - 76, { steps: 8 });
    await page.waitForTimeout(160);
    await page.mouse.up();
    await page.waitForTimeout(650);
    const afterDrag = await page.locator(selectShown).getAttribute('data-work-id');
    assert.notEqual(afterDrag, beforeDrag, 'real drag on the orbit ring advances the station');
    const label = page.locator(selectShown);
    await label.click();
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#trial-detail').getAttribute('data-work-id'), afterDrag);
    assert.equal(await page.locator('#point-preview').isVisible(), false, 'explicit label activation opens Detail instead of the observation card');
    await page.keyboard.press('Escape');
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(120);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'first Escape only dismisses Detail');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(420);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false', 'second Escape collapses the orbit dial');
    const collapsed = await rimInfo(page);
    assert.ok(Math.abs(collapsed.scale - .22) < .03, 'collapsed orbit shrinks to the quiet ring');
    near(collapsed.map[2], idle.map[2], .5, 'closing B restores the same map box');
    await page.locator('[data-wheel-toggle]').focus();
    assert.ok(await page.evaluate(() => getComputedStyle(document.querySelector('[data-wheel-toggle]')).outlineStyle !== 'none' ||
      getComputedStyle(document.activeElement).outlineStyle === 'solid' || document.activeElement === document.querySelector('[data-wheel-toggle]')));

    // Step controls and Next/Prev keep the orbit open and the map fixed.
    await toggle.click();
    await page.waitForTimeout(420);
    const stepBefore = await page.locator(selectShown).getAttribute('data-work-id');
    await page.locator('[data-wheel-step="1"]').click();
    await page.waitForTimeout(650);
    assert.notEqual(await page.locator(selectShown).getAttribute('data-work-id'), stepBefore);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    const openAgain = await rimInfo(page);
    near(openAgain.map[0], idle.map[0], .5, 'B map never shifts while browsing');
    near(openAgain.map[2], idle.map[2], .5, 'B map never zooms while browsing');
    await toggle.click();
    await page.waitForTimeout(320);

    // Same HUD features in B: multi-tag OR readout + Point observation window.
    const works = await worksFromDom(page);
    const tags = [...new Set(works.flatMap(w => w.tags))].sort();
    const aTag = tags.find(tag => works.filter(w => w.tags.includes(tag)).length > 1 && works.filter(w => w.tags.includes(tag)).length < works.length);
    const bTag = tags.find(tag => tag !== aTag && works.some(w => w.tags.includes(tag) && !w.tags.includes(aTag)) && works.some(w => w.tags.includes(aTag) && !w.tags.includes(tag)));
    assert.ok(aTag && bTag, 'real tags in B');
    await activate(page, '[data-trial-panel="tag"]', false);
    await activate(page, `[data-filter-tag="${aTag}"]`, false);
    await activate(page, `[data-filter-tag="${bTag}"]`, false);
    const expectedB = new Set(works.filter(w => w.tags.includes(aTag) || w.tags.includes(bTag)).map(w => w.id));
    assert.equal(await page.locator('#hud-filter').getAttribute('data-matched'), String(expectedB.size));
    assert.equal(await page.locator('[data-hud-tags]').textContent(), `${aTag} + ${bTag}`);
    assert.deepEqual(await page.locator('#map-target [data-work]:not(.is-inactive)').evaluateAll(nodes => nodes.map(n => n.dataset.workId).sort()),
      [...expectedB].sort(), 'B uses the same OR filter');
    await activate(page, `[data-filter-tag="${aTag}"]`, false);
    await activate(page, `[data-filter-tag="${bTag}"]`, false);
    await activate(page, '[data-filter-tag="__all__"]', false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);

    // Observation window in B.
    await page.waitForTimeout(250);
    const point = await usablePoint(page);
    const pb = await point.boundingBox();
    await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#point-preview').evaluate(el => el.classList.contains('is-observation')), true);
    assert.equal(await page.locator('#hud-selection').getAttribute('data-source'), 'observation');
    await page.mouse.move(5, 5);
    await page.locator('#point-preview').waitFor({ state: 'hidden' });

    // A/B same functional HUD: audio readout is live in B too.
    await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'LIVE');
    assert.deepEqual(errors, []);
    console.log(`PASS B ?wheel=orbit: hollow full-circle dial (${round(size)}px), transparent inner pass-through, ring-only wheel/drag/click, map fixed, shared HUD/filters/observation`);
  } finally { await b.context.close(); }

  // B on portrait phone keeps the existing dock.
  const mobile = await bootPage(browser, origin, { width: 390, height: 844, touch: true, query: '?wheel=orbit' });
  try {
    const { page } = mobile;
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('wheel-orbit')), true);
    await enter(page, true);
    const dock = await page.evaluate(() => {
      const ring = document.querySelector('.archive-wheel__orbit-ring'), arc = document.querySelector('.archive-wheel__trial-arc');
      const toggle = document.querySelector('[data-wheel-toggle]');
      const b = toggle.getBoundingClientRect();
      return { ring: getComputedStyle(ring).display, arc: getComputedStyle(arc).display,
        word: toggle.querySelector('.line-action__word:not([style*="none"])')?.innerText || toggle.innerText,
        toggle: [b.width, b.height], map: document.querySelector('#map-target').getBoundingClientRect().toJSON() };
    });
    assert.equal(dock.ring, 'none', 'portrait dock hides the desktop orbit ring');
    assert.equal(dock.arc, 'none');
    assert.ok(dock.toggle[0] >= 44 && dock.toggle[1] >= 44);
    assert.match(dock.word, /BROWSE WORKS/i);
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.tap();
    await page.waitForTimeout(450);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'portrait B still opens its dock');
    assert.equal(await page.locator('[data-page-open]').count(), 0);
    const selectedItem = page.locator('[data-wheel-work].is-selected');
    await selectedItem.waitFor({ state: 'visible' });
    assert.ok(await selectedItem.evaluate(el => el.getBoundingClientRect().width > 0));
    await selectedItem.tap();
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    assert.deepEqual(mobile.errors, []);
    console.log('PASS B portrait: existing mobile dock retained for ?wheel=orbit');
  } finally { await mobile.context.close(); }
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
    await suiteOrbit(browser, origin);
    await suiteParticlesAndA11y(browser, origin);
    console.log('HUD rough A/B regression: all suites PASS');
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
