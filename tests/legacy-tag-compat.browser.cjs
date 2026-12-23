// Compatibility smoke for routes sharing TagFilter / rotary Tag wheel:
// /, /archive-trial/ and /archive-rebuild/ at 1440x900 desktop and 390x844 touch.
// The public root / now renders the HUD A page (same Tag drawer as
// /archive-rebuild/); legacy /archive-trial/ keeps its filter drawer and
// audio-only Pause/Resume.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const baseUrl = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4282/archive-rebuild/');
assert(['127.0.0.1', 'localhost'].includes(baseUrl.hostname), 'private loopback only');
const origin = baseUrl.origin;
const evidence = process.env.TH_MOBILE_EVIDENCE_DIR
  ? path.resolve(process.env.TH_MOBILE_EVIDENCE_DIR)
  : path.resolve('.local/mobile-pass/evidence');
assert(evidence.startsWith(path.resolve('.local') + path.sep), 'local evidence only');
fs.mkdirSync(evidence, { recursive: true });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N0QAAAABJRU5ErkJggg==', 'base64');

async function openRoute(browser, route, { width, height, touch }) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: touch, hasTouch: touch,
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', routeRequest => {
    const target = new URL(routeRequest.request().url());
    if (target.origin === origin) return routeRequest.continue();
    if (target.hostname === 'img.youtube.com') {
      return routeRequest.fulfill({ status: 200, contentType: 'image/png', headers: { 'cache-control': 'no-store' }, body: png });
    }
    if (routeRequest.request().resourceType() === 'document') {
      return routeRequest.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>local external target</title>' });
    }
    return routeRequest.abort();
  });
  await context.addInitScript(() => {
    const Native = window.AudioContext;
    window.__legacyAudio = null;
    if (Native) window.AudioContext = new Proxy(Native, { construct(Target, args) { const ctx = new Target(...args); window.__legacyAudio = ctx; return ctx; } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [], consoleErrors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  const response = await page.goto(origin + route);
  assert.equal(response.status(), 200, `${route}: HTTP 200`);
  if (touch) await page.locator('#start-overlay').tap(); else await page.locator('#start-overlay').click();
  await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
  await page.waitForTimeout(160);
  return { context, page, errors, consoleErrors };
}

async function openTagSurface(page, route, touch) {
  if (route === '/archive-trial/') {
    const trigger = page.locator('[data-trial-panel="filter"]');
    if (await trigger.getAttribute('aria-expanded') !== 'true') {
      if (touch) await trigger.tap(); else await trigger.click();
    }
    await page.locator('#trial-filter').waitFor({ state: 'visible' });
  } else {
    // Root `/` and `/archive-rebuild/` both render the HUD A page: the rotary
    // Tag selector lives in the `trial-tag` drawer.
    const trigger = page.locator('[data-trial-panel="tag"]');
    if (await trigger.getAttribute('aria-expanded') !== 'true') {
      if (touch) await trigger.tap(); else await trigger.click();
    }
    await page.locator('#trial-tag').waitFor({ state: 'visible' });
  }
  await page.waitForTimeout(120);
}

async function tagWheelSmoke(page, route, touch, width) {
  const geometry = await page.evaluate(() => {
    const wheel = document.querySelector('[data-tag-wheel]');
    const viewport = document.querySelector('[data-tag-wheel-viewport]');
    const all = document.querySelector('[data-filter-tag="__all__"]');
    const stations = [...document.querySelectorAll('[data-tag-wheel-station]')];
    const rect = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
    const center = document.querySelector('.tag-wheel__station.is-center');
    const style = el => { const s = getComputedStyle(el); return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollbarWidth: s.scrollbarWidth, webkit: getComputedStyle(el, '::-webkit-scrollbar').display }; };
    return {
      wheel: rect(wheel), viewport: rect(viewport), all: rect(all), center: center?.dataset.filterTag ?? null,
      stationCount: stations.length,
      pressed: stations.filter(station => station.getAttribute('aria-pressed') === 'true').map(station => station.dataset.filterTag),
      wheelStyle: style(wheel), viewportStyle: style(viewport),
      pageScrollWidth: document.documentElement.scrollWidth, pageClientWidth: document.documentElement.clientWidth, scrollX: window.scrollX,
    };
  });
  assert.equal(geometry.stationCount, 12, `${route} ${width}: all 12 real tag buttons remain`);
  assert.ok(geometry.all.width >= 44 && geometry.all.height >= 44, `${route} ${width}: ALL TAGS remains a 44px target`);
  assert.ok(geometry.wheelStyle.scrollWidth <= geometry.wheelStyle.clientWidth, `${route} ${width}: Tag wheel has no horizontal overflow`);
  assert.ok(geometry.viewportStyle.scrollWidth <= geometry.viewportStyle.clientWidth, `${route} ${width}: Tag viewport has no horizontal overflow`);
  assert.equal(geometry.wheelStyle.scrollbarWidth, 'none', `${route} ${width}: Tag wheel hides native scrollbar`);
  assert.equal(geometry.viewportStyle.webkit, 'none', `${route} ${width}: Tag viewport hides webkit scrollbar`);
  assert.ok(geometry.pageScrollWidth <= geometry.pageClientWidth && geometry.scrollX === 0, `${route} ${width}: page never overflows horizontally`);
  assert.ok(geometry.center, `${route} ${width}: a centred station exists`);

  // Activate the current centre station through real input; the shared
  // filterStore/mapInteractions path must toggle it and keep the surface open.
  const center = page.locator('[data-tag-wheel-station].is-center');
  const centerTag = await center.getAttribute('data-filter-tag');
  if (touch) {
    const box = await center.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  } else await center.click();
  await page.waitForFunction(tag => document.querySelector(`[data-filter-tag="${CSS.escape(tag)}"]`)?.getAttribute('aria-pressed') === 'true', centerTag);
  if (route === '/archive-trial/') assert.equal(await page.locator('#trial-filter').isVisible(), true, `${route} ${width}: filter drawer stays open`);
  else assert.equal(await page.locator('#trial-tag').isVisible(), true, `${route} ${width}: tag panel stays open`);
  const mark = await page.evaluate(tag => {
    const button = document.querySelector(`[data-filter-tag="${CSS.escape(tag)}"]`);
    return { mark: Number(getComputedStyle(button.querySelector('.tag-wheel__mark')).opacity),
      underline: getComputedStyle(button.querySelector('.line-action__word')).textDecorationLine };
  }, centerTag);
  assert.ok(mark.mark > 0.5 && /underline/.test(mark.underline), `${route} ${width}: selected tag marker/underline readable`);

  const reset = page.locator('[data-filter-tag="__all__"]:visible').first();
  if (touch) await reset.tap(); else await reset.click();
  await page.waitForFunction(() => document.querySelectorAll('[data-tag-wheel-station][aria-pressed="true"]').length === 0);
  const after = await page.evaluate(() => ({
    pressed: [...document.querySelectorAll('[data-tag-wheel-station][aria-pressed="true"]')].length,
    allPressed: document.querySelector('[data-filter-tag="__all__"]')?.getAttribute('aria-pressed'),
    center: document.querySelector('.tag-wheel__station.is-center')?.dataset.filterTag,
  }));
  assert.equal(after.pressed, 0, `${route} ${width}: ALL TAGS clears selected tags`);
  assert.equal(after.allPressed, 'true', `${route} ${width}: ALL TAGS reflects pressed state`);
  assert.equal(after.center, 'V/R Converters', `${route} ${width}: ALL TAGS returns to the first station`);
}

async function closeTagSurface(page, route, touch) {
  if (route === '/archive-trial/') {
    await page.keyboard.press('Escape');
    await page.locator('#trial-filter').waitFor({ state: 'hidden' });
  } else {
    const close = page.locator('#trial-tag .trial-filter-close');
    if (touch) await close.tap(); else await close.click();
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
  }
}

async function legacyAudioOnlyPause(page, errors) {
  await page.locator('[data-trial-panel="audio"]').click();
  await page.locator('#trial-audio').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('#play-pause-btn')?.textContent.trim() === 'Pause Transmission', null, { timeout: 15000 });
  await page.locator('#play-pause-btn').click();
  await page.waitForFunction(() => {
    const button = document.querySelector('#play-pause-btn');
    return button.textContent.trim() === 'Resume Transmission' && window.__legacyAudio?.state === 'suspended';
  }, null, { timeout: 6000 });
  const paused = await page.evaluate(() => ({
    stopped: document.body.hasAttribute('data-archive-stopped'),
    archiveAudio: document.body.dataset.archiveAudio ?? null,
    text: document.querySelector('#play-pause-btn').textContent.trim(),
    context: window.__legacyAudio.state,
  }));
  assert.deepEqual(paused, { stopped: false, archiveAudio: null, text: 'Resume Transmission', context: 'suspended' },
    '/archive-trial/: audio-only Pause (no unified archive freeze)');
  await page.locator('#play-pause-btn').click();
  await page.waitForFunction(() => {
    const button = document.querySelector('#play-pause-btn');
    return button.textContent.trim() === 'Pause Transmission' && window.__legacyAudio?.state === 'running';
  }, null, { timeout: 6000 });
  assert.deepEqual(errors, [], '/archive-trial/: no page errors during audio-only Pause');
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined, headless: true, chromiumSandbox: true,
    args: ['--mute-audio', '--disable-background-networking'],
  });
  try {
    for (const { width, height, touch } of [{ width: 1440, height: 900, touch: false }, { width: 390, height: 844, touch: true }]) {
      for (const route of ['/', '/archive-trial/', '/archive-rebuild/']) {
        const run = await openRoute(browser, route, { width, height, touch });
        try {
          await openTagSurface(run.page, route, touch);
          await tagWheelSmoke(run.page, route, touch, width);
          await closeTagSurface(run.page, route, touch);
          await run.page.screenshot({ path: path.join(evidence, `legacy-${route === '/' ? 'root' : route.replace(/\//g, '')}-${width}.png`), type: 'png' });
          if (route === '/archive-trial/' && width === 1440) await legacyAudioOnlyPause(run.page, run.errors);
          assert.deepEqual(run.errors, [], `${route} ${width}: no page errors`);
          assert.deepEqual(run.consoleErrors, [], `${route} ${width}: no console errors`);
          console.log(`PASS legacy tag compat ${route} ${width}x${height} ${touch ? 'touch' : 'mouse'}: Tag wheel usable, no page errors`);
        } finally {
          await run.context.close();
        }
      }
    }
    console.log('PASS legacy-tag-compat: /, /archive-trial/ and /archive-rebuild/ shared TagFilter + legacy audio-only Pause');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
