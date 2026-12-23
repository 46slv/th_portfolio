// Public root `/` renders the HUD A page (same shared page as the
// /archive-rebuild/ alias). Focused check at 1440x900 desktop mouse and
// 390x844 touch: Boot, audio LIVE, Wheel A, rotary Tag wheel, Point
// observation/Detail, unified freeze, no errors/404s. `/archive-rebuild/`
// stays an identical alias. TH_PREVIEW_URL may point at `/archive-rebuild/`
// or at `<base>/archive-rebuild/` to exercise a subpath deployment.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { rotateToTag } = require('./tag-wheel-helpers.cjs');

const preview = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4282/archive-rebuild/');
assert(['127.0.0.1', 'localhost'].includes(preview.hostname), 'private loopback only');
assert(/\/archive-rebuild\/$/.test(preview.pathname), 'TH_PREVIEW_URL must end in /archive-rebuild/');
const origin = preview.origin;
const base = preview.pathname.replace(/\/archive-rebuild\/$/, '');
const rootRoute = `${base}/`;
const aliasRoute = `${base}/archive-rebuild/`;
const evidence = process.env.TH_ROOT_HUD_EVIDENCE_DIR
  ? path.resolve(process.env.TH_ROOT_HUD_EVIDENCE_DIR)
  : path.resolve('.local/root-hud/evidence');
assert(evidence.startsWith(path.resolve('.local') + path.sep), 'local evidence only');
fs.mkdirSync(evidence, { recursive: true });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N0QAAAABJRU5ErkJggg==', 'base64');

function instrument() {
  const Native = window.AudioContext;
  window.__rootHudAudio = null;
  if (Native) {
    window.AudioContext = new Proxy(Native, {
      construct(Target, args) {
        const context = new Target(...args);
        window.__rootHudAudio = context;
        return context;
      },
    });
  }
}

async function open(browser, route, { width, height, touch }) {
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
  await context.addInitScript(instrument);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [], consoleErrors = [], badResponses = [], failed = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('response', response => { if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`); });
  page.on('requestfailed', request => {
    if (new URL(request.url()).origin === origin) failed.push(`${request.failure()?.errorText} ${request.url()}`);
  });
  const response = await page.goto(origin + route);
  assert.equal(response.status(), 200, `${route}: HTTP 200`);
  assert.equal(response.request().redirectedFrom(), null, `${route}: no URL redirect`);
  assert.equal(new URL(page.url()).pathname, route, `${route}: stays on the clean URL`);
  return { context, page, errors, consoleErrors, badResponses, failed, response };
}

const press = (page, locator, touch) => touch ? locator.tap() : locator.click();
const shot = (page, name) => page.screenshot({ path: path.join(evidence, name), type: 'png' });

async function pageFacts(page) {
  return page.evaluate(() => ({
    blurred: document.body.classList.contains('is-blurred'),
    classes: document.body.className.split(/\s+/).filter(Boolean),
    contentInert: document.getElementById('archive-content')?.inert ?? null,
    overlayVisible: (() => {
      const overlay = document.getElementById('start-overlay');
      if (!overlay) return null;
      const style = getComputedStyle(overlay);
      return style.display !== 'none' && style.visibility !== 'hidden' && overlay.getBoundingClientRect().width > 0;
    })(),
    overlayHidden: document.getElementById('start-overlay')?.classList.contains('hidden') ?? null,
    overlayText: document.getElementById('start-overlay')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    audioContexts: window.__rootHudAudio ? 1 : 0,
    htmlCount: document.querySelectorAll('html').length,
    hudCount: document.querySelectorAll('#archive-hud').length,
    hudTotal: document.querySelector('[data-hud-total]')?.textContent.trim() ?? '',
    hudRange: document.querySelector('[data-hud-year-range]')?.textContent.trim() ?? '',
    hudTagCount: document.querySelector('[data-hud-tag-count]')?.textContent.trim() ?? '',
    hudFilter: document.querySelector('#hud-filter')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    hudSelection: document.querySelector('#hud-selection')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
    hudAudioState: document.querySelector('[data-hud-audio-state]')?.textContent.trim() ?? '',
    hudMode: document.querySelector('[data-hud-mode]')?.textContent.trim() ?? '',
    hudPosition: document.querySelector('[data-hud-position]')?.textContent.trim() ?? '',
    worksCount: document.querySelectorAll('#map-target [data-work]').length,
    wheelCount: document.querySelectorAll('[data-wheel-work]').length,
    tagStations: document.querySelectorAll('[data-tag-wheel-station]').length,
    tagTrigger: Boolean(document.querySelector('[data-trial-panel="tag"]')),
    tagDrawer: Boolean(document.getElementById('trial-tag')),
    tagWheel: Boolean(document.querySelector('[data-tag-wheel]')),
    archiveStop: Boolean(document.querySelector('[data-archive-stop]')),
    signal: Boolean(document.getElementById('hud-signal')),
    rejected: document.querySelectorAll('[class*="arc-rim"], [class*="orbit-ring"], .archive-wheel__orbit, [data-wheel-shape="orbit"]').length,
    archiveAudio: document.body.dataset.archiveAudio ?? null,
    stopped: document.body.hasAttribute('data-archive-stopped'),
    bottomAria: document.querySelector('[data-archive-stop]')?.getAttribute('aria-label') ?? null,
    settingText: document.querySelector('#play-pause-btn')?.textContent.trim() ?? null,
    contextState: window.__rootHudAudio?.state ?? null,
    contextTime: window.__rootHudAudio ? Number(window.__rootHudAudio.currentTime) : null,
    elapsed: Number(document.querySelector('#hud-signal')?.dataset.elapsed ?? NaN),
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
}

async function assertHudSurface(page, label) {
  const facts = await pageFacts(page);
  assert.equal(facts.htmlCount, 1, `${label}: one html element`);
  assert.equal(facts.hudCount, 1, `${label}: one HUD readout column`);
  assert.ok(facts.classes.includes('archive-rebuild') && facts.classes.includes('archive-trial'), `${label}: HUD A body classes`);
  assert.ok(facts.tagTrigger && facts.tagDrawer && facts.tagWheel, `${label}: rotary Tag drawer present`);
  assert.ok(facts.archiveStop && facts.signal, `${label}: unified Stop + signal readout present`);
  assert.equal(facts.rejected, 0, `${label}: no rejected B orbit or arc-rim markup`);
  assert.equal(facts.tagStations, 12, `${label}: all real Tag stations rendered`);
  assert.ok(Number(facts.hudTotal) === facts.worksCount && facts.worksCount > 0, `${label}: HUD corpus matches rendered works`);
  assert.ok(facts.hudRange.length > 0 && facts.hudTagCount.length > 0, `${label}: HUD corpus metadata populated`);
  assert.equal(facts.wheelCount, facts.worksCount, `${label}: Wheel holds every work`);
  assert.ok(facts.scrollWidth <= facts.clientWidth, `${label}: no horizontal page overflow`);
  return facts;
}

async function boot(page, label, touch) {
  const before = await pageFacts(page);
  assert.equal(before.blurred, true, `${label}: boot starts blurred`);
  assert.equal(before.contentInert, true, `${label}: archive content inert before boot`);
  assert.equal(before.overlayVisible, true, `${label}: boot overlay visible`);
  assert.ok(before.overlayText.includes('TH ARCHIVE // BOOT SEQUENCE'), `${label}: HUD A boot caption`);
  assert.ok(/WORKS/.test(before.overlayText) && before.overlayText.includes('SIGNAL STANDBY'), `${label}: boot meta shows corpus/signal`);
  assert.equal(before.audioContexts, 0, `${label}: no audio context before explicit boot`);
  assert.equal(before.hudAudioState, 'STANDBY', `${label}: signal STANDBY before boot`);
  await press(page, page.locator('#start-overlay'), touch);
  await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
  await page.waitForFunction(() => document.body.dataset.archiveAudio === 'playing', null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]')?.textContent.trim() === 'LIVE', null, { timeout: 8000 });
  await page.waitForFunction(() => Number(document.querySelector('#hud-signal')?.dataset.elapsed) > 0.4, null, { timeout: 12000 });
  const after = await pageFacts(page);
  assert.equal(after.overlayHidden, true, `${label}: boot overlay dismissed`);
  assert.equal(after.contentInert, false, `${label}: archive content interactive after boot`);
  assert.equal(after.audioContexts, 1, `${label}: one AudioContext started by the boot gesture`);
  assert.equal(await contextState(page), 'running', `${label}: AudioContext running after boot`);
  assert.equal(after.archiveAudio, 'playing', `${label}: archive audio playing`);
  assert.equal(after.hudAudioState, 'LIVE', `${label}: signal readout LIVE`);
  assert.equal(after.hudMode, 'EXPLORE', `${label}: mode readout starts EXPLORE`);
  assert.equal(after.bottomAria, 'Stop archive', `${label}: unified bottom Stop armed`);
  assert.equal(after.settingText, 'Pause', `${label}: Setting shows unified Pause`);
  return after;
}

// pageFacts returns the raw context state; keep the assertion local.
async function contextState(page) {
  return page.evaluate(() => window.__rootHudAudio?.state ?? null);
}

async function wheelOpenClose(page, label, touch) {
  const toggle = page.locator('[data-wheel-toggle]');
  await press(page, toggle, touch);
  await page.waitForFunction(() => document.getElementById('archive-wheel')?.classList.contains('is-collapsed') === false);
  const open = await pageFacts(page);
  assert.equal(open.hudMode, 'WHEEL', `${label}: Wheel open moves HUD mode to WHEEL`);
  assert.match(open.hudPosition, /^WHEEL \d\d \/ \d\d$/, `${label}: Wheel position readout`);
  assert.equal(await page.locator('#archive-wheel .archive-wheel__arc-rim').count(), 0, `${label}: no arc rim`);
  await press(page, toggle, touch);
  await page.waitForFunction(() => document.getElementById('archive-wheel')?.classList.contains('is-collapsed') === true);
}

async function tagWheelFlow(page, label, touch) {
  const trigger = page.locator('[data-trial-panel="tag"]');
  await press(page, trigger, touch);
  await page.locator('#trial-tag').waitFor({ state: 'visible' });
  const geometry = await page.evaluate(() => {
    const panel = document.getElementById('trial-tag');
    const wheel = panel.querySelector('[data-tag-wheel]');
    const viewport = panel.querySelector('[data-tag-wheel-viewport]');
    const all = panel.querySelector('[data-filter-tag="__all__"]');
    const stations = [...panel.querySelectorAll('[data-tag-wheel-station]')];
    const rect = el => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; };
    return {
      stations: stations.length,
      all: rect(all),
      wheelOverflow: wheel.scrollWidth <= wheel.clientWidth,
      viewportOverflow: viewport.scrollWidth <= viewport.clientWidth,
      center: panel.querySelector('.tag-wheel__station.is-center')?.dataset.filterTag ?? null,
      first: stations[0]?.dataset.filterTag ?? null,
      pageOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    };
  });
  assert.equal(geometry.stations, 12, `${label}: 12 real Tag stations`);
  assert.ok(geometry.all.width >= 44 && geometry.all.height >= 44, `${label}: ALL TAGS >= 44px`);
  assert.ok(geometry.wheelOverflow && geometry.viewportOverflow && geometry.pageOverflow, `${label}: Tag wheel never overflows horizontally`);
  assert.equal(geometry.center, geometry.first, `${label}: first station centred when opened with no selection`);
  assert.equal((await pageFacts(page)).hudMode, 'FILTER', `${label}: Tag open moves HUD mode to FILTER`);

  const tag = await page.evaluate(() => {
    const works = [...document.querySelectorAll('#map-target [data-work]')];
    const total = works.length;
    return [...document.querySelectorAll('#trial-tag [data-tag-wheel-station]')].map(station => station.dataset.filterTag)
      .find(name => {
        const matched = works.filter(work => (work.dataset.tags || '').split(',').map(tag => tag.trim()).filter(Boolean).includes(name)).length;
        return matched > 0 && matched < total;
      }) ?? null;
  });
  assert.ok(tag, `${label}: a real tag filtering part of the corpus exists`);
  await rotateToTag(page, tag);
  const rotated = await page.evaluate(() => {
    const center = document.querySelector('.tag-wheel__station.is-center');
    return { tag: center?.dataset.filterTag ?? null, offset: Number(center?.dataset.wheelOffset ?? '1') };
  });
  assert.equal(rotated.tag, tag, `${label}: rotating centres the chosen station`);
  assert.ok(Math.abs(rotated.offset) < 0.02, `${label}: rotation snaps to the station`);
  const center = page.locator('#trial-tag .tag-wheel__station.is-center');
  if (touch) {
    const box = await center.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  } else {
    await center.click();
  }
  await page.waitForFunction(wanted => document.querySelector(`[data-tag-wheel-station][data-filter-tag="${CSS.escape(wanted)}"]`)?.getAttribute('aria-pressed') === 'true', tag);
  await page.waitForFunction(wanted => document.querySelector('[data-hud-tags]')?.textContent.trim() === wanted && document.querySelector('#hud-filter')?.dataset.matched !== document.querySelector('#hud-filter')?.dataset.total, tag);
  const selected = await pageFacts(page);
  assert.equal(selected.hudMode, 'FILTER', `${label}: selecting a tag keeps the panel open`);
  assert.ok(await page.locator('#trial-tag').isVisible(), `${label}: Tag panel stays visible after selection`);
  assert.equal(await page.locator('[data-tag-wheel-station][aria-pressed="true"]').count(), 1, `${label}: one tag selected`);
  assert.equal(selected.stopped, false, `${label}: tag filtering does not freeze archive`);

  const reset = page.locator('#trial-tag [data-filter-tag="__all__"]');
  await press(page, reset, touch);
  await page.waitForFunction(() => document.querySelectorAll('[data-tag-wheel-station][aria-pressed="true"]').length === 0
    && document.querySelector('[data-hud-tags]')?.textContent.trim() === 'ALL');
  await page.locator('#trial-tag .trial-filter-close').waitFor({ state: 'visible' });
  const close = page.locator('#trial-tag .trial-filter-close');
  await press(page, close, touch);
  await page.locator('#trial-tag').waitFor({ state: 'hidden' });
}

async function findPoint(page) {
  const hit = await page.evaluate(() => {
    const map = document.querySelector('#map-target').getBoundingClientRect();
    const points = [...document.querySelectorAll('#map-target [data-work]')].filter(work =>
      !work.classList.contains('is-inactive') && !work.classList.contains('is-hidden') && !work.closest('[inert]'))
      .map(work => {
        const anchor = work.querySelector('[data-point-float]');
        const r = anchor.getBoundingClientRect();
        return {
          id: work.dataset.workId, title: work.dataset.tooltipTitle, href: anchor.href,
          x: r.x + r.width / 2, y: r.y + r.height / 2,
        };
      })
      .filter(point => point.x >= map.left + 8 && point.x <= map.right - 8 && point.y >= map.top + 8 && point.y <= map.bottom - 8)
      .map(point => ({ ...point, d: Math.hypot(point.x - (map.left + map.width / 2), point.y - (map.top + map.height / 2)) }))
      .sort((a, b) => a.d - b.d);
    for (const point of points) {
      const tx = Math.round(point.x), ty = Math.round(point.y);
      const target = document.elementFromPoint(tx, ty);
      const anchor = target?.closest?.('[data-point-float]');
      if (!anchor) continue;
      const work = anchor.closest('[data-work]');
      if (work?.dataset.workId !== point.id) continue;
      const sorted = points.map(item => ({ id: item.id, d: Math.hypot(item.x - tx, item.y - ty) })).sort((a, b) => a.d - b.d);
      if (sorted[1] && sorted[0].d <= 21.99 && sorted[1].d - sorted[0].d <= 0.35) continue;
      return { id: point.id, title: point.title, href: point.href, x: tx, y: ty };
    }
    return null;
  });
  assert.ok(hit, 'a reachable Point exists for the observation/Detail check');
  return hit;
}

async function pointFlow(page, label, touch) {
  const point = await findPoint(page);
  if (touch) {
    await page.touchscreen.tap(point.x, point.y);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const observed = await page.evaluate(id => ({
      detailHidden: document.getElementById('trial-detail').hidden,
      title: document.getElementById('point-preview-title').textContent,
      detailsVisible: !document.querySelector('[data-preview-details]').hidden,
      selectionSource: document.getElementById('hud-selection').dataset.source,
      selectionWork: document.getElementById('hud-selection').dataset.workId,
      provisional: [...document.querySelectorAll('#map-target [data-work].is-provisional')].map(node => node.dataset.workId),
    }), point.id);
    assert.equal(observed.detailHidden, true, `${label}: first touch tap only observes (Detail closed)`);
    assert.equal(observed.title, point.title, `${label}: observation shows the real work title`);
    assert.equal(observed.detailsVisible, true, `${label}: touch observation exposes DETAILS`);
    assert.equal(observed.selectionSource, 'observation', `${label}: HUD selection mirrors observation`);
    assert.equal(observed.selectionWork, point.id, `${label}: HUD observation work id`);
    assert.deepEqual(observed.provisional, [point.id], `${label}: tapped Point is provisionally highlighted`);
    await shot(page, `${label}-touch-observation.png`);

    // Second tap on the same Point opens Detail.
    const stillHit = await page.evaluate(([x, y, id]) => {
      const anchor = document.elementFromPoint(x, y)?.closest?.('[data-point-float]');
      return anchor?.closest('[data-work]')?.dataset.workId === id;
    }, [point.x, point.y, point.id]);
    assert.equal(stillHit, true, `${label}: observation card does not cover the tapped Point`);
    await page.touchscreen.tap(point.x, point.y);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    const detail = await page.evaluate(() => ({
      id: document.getElementById('trial-detail').dataset.workId,
      title: document.getElementById('trial-detail-title').textContent,
      href: document.getElementById('trial-detail-link').getAttribute('href'),
      cardHidden: document.getElementById('point-preview').hidden,
      source: document.getElementById('hud-selection').dataset.source,
    }));
    assert.equal(detail.id, point.id, `${label}: second tap opens Detail for the same work`);
    assert.equal(detail.title, point.title, `${label}: Detail title matches`);
    assert.equal(detail.href, point.href, `${label}: Detail links the real work`);
    assert.equal(detail.cardHidden, true, `${label}: Detail replaces the observation card`);
    assert.equal(detail.source, 'selected', `${label}: Detail commits the selection`);
    await shot(page, `${label}-touch-detail.png`);
    const close = page.locator('#trial-detail-close');
    await close.tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
  } else {
    await page.mouse.move(point.x, point.y);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const observed = await page.evaluate(() => ({
      detailHidden: document.getElementById('trial-detail').hidden,
      kind: document.querySelector('[data-preview-kind]')?.textContent.trim(),
      title: document.getElementById('point-preview-title').textContent,
    }));
    assert.equal(observed.detailHidden, true, `${label}: hover only observes`);
    assert.equal(observed.kind, 'OBSERVATION', `${label}: hover opens the observation window`);
    assert.equal(observed.title, point.title, `${label}: hover observation shows the real work`);
    await shot(page, `${label}-hover-observation.png`);
    await page.mouse.click(point.x, point.y);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    const detail = await page.evaluate(() => ({
      id: document.getElementById('trial-detail').dataset.workId,
      title: document.getElementById('trial-detail-title').textContent,
      href: document.getElementById('trial-detail-link').getAttribute('href'),
    }));
    assert.equal(detail.id, point.id, `${label}: click opens Detail for the work`);
    assert.equal(detail.title, point.title, `${label}: Detail title matches`);
    assert.equal(detail.href, point.href, `${label}: Detail links the real work`);
    await shot(page, `${label}-click-detail.png`);
    await page.locator('#trial-detail-close').click();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
  }
  await page.waitForFunction(() => document.querySelector('[data-trial-panel="tag"]') && document.getElementById('trial-detail').hidden);
}

async function freezeUnify(page, label, touch) {
  const waitFrozen = () => page.waitForFunction(() => {
    const button = document.querySelector('#play-pause-btn');
    return document.body.hasAttribute('data-archive-stopped')
      && document.body.dataset.archiveAudio === 'stopped'
      && document.querySelector('[data-hud-audio-state]')?.textContent.trim() === 'STOPPED'
      && document.querySelector('#hud-signal')?.dataset.state === 'STOPPED'
      && document.querySelector('[data-archive-stop]')?.getAttribute('aria-label') === 'Resume archive'
      && button?.textContent.trim() === 'Resume'
      && window.__rootHudAudio?.state === 'suspended';
  }, null, { timeout: 8000 });
  const waitPlaying = () => page.waitForFunction(() => {
    const button = document.querySelector('#play-pause-btn');
    return !document.body.hasAttribute('data-archive-stopped')
      && document.body.dataset.archiveAudio === 'playing'
      && document.querySelector('[data-hud-audio-state]')?.textContent.trim() === 'LIVE'
      && document.querySelector('#hud-signal')?.dataset.state === 'LIVE'
      && document.querySelector('[data-archive-stop]')?.getAttribute('aria-label') === 'Stop archive'
      && button?.textContent.trim() === 'Pause'
      && window.__rootHudAudio?.state === 'running';
  }, null, { timeout: 8000 });

  // Bottom Stop square freezes the whole archive.
  await press(page, page.locator('[data-archive-stop]'), touch);
  await waitFrozen();
  const frozen = await pageFacts(page);
  await page.waitForTimeout(350);
  const held = await pageFacts(page);
  assert.equal(held.contextState, 'suspended', `${label}: freeze holds AudioContext suspended`);
  assert.ok(Math.abs(held.elapsed - frozen.elapsed) < 0.001, `${label}: elapsed readout holds while frozen`);
  assert.ok(Math.abs(held.contextTime - frozen.contextTime) < 0.001, `${label}: AudioContext clock holds while frozen`);
  await shot(page, `${label}-frozen.png`);

  // The same bottom control resumes from the frozen position.
  await press(page, page.locator('[data-archive-stop]'), touch);
  await waitPlaying();
  const resumed = await pageFacts(page);
  assert.ok(resumed.contextTime >= frozen.contextTime - 0.001, `${label}: resume continues the audio clock`);
  assert.ok(resumed.elapsed >= frozen.elapsed - 0.05, `${label}: resume continues elapsed time`);

  // Setting Pause invokes the same unified freeze and resumes.
  const audioTrigger = page.locator('[data-trial-panel="audio"]');
  await press(page, audioTrigger, touch);
  await page.locator('#trial-audio').waitFor({ state: 'visible' });
  await press(page, page.locator('#play-pause-btn'), touch);
  await waitFrozen();
  const settingFrozen = await pageFacts(page);
  assert.equal(settingFrozen.contextState, 'suspended', `${label}: Setting Pause suspends the same context`);
  assert.equal(settingFrozen.bottomAria, 'Resume archive', `${label}: bottom Stop mirrors Setting freeze`);
  await press(page, page.locator('#play-pause-btn'), touch);
  await waitPlaying();
  const audioClose = page.locator('#trial-audio .trial-audio-close');
  await press(page, audioClose, touch);
  await page.locator('#trial-audio').waitFor({ state: 'hidden' });
}

async function aliasSmoke(browser, viewport) {
  const { width, height, touch } = viewport;
  const label = `alias-${width}`;
  const run = await open(browser, aliasRoute, viewport);
  try {
    const facts = await assertHudSurface(run.page, label);
    assert.equal(facts.blurred, true, `${label}: alias starts at HUD A boot`);
    await boot(run.page, label, touch);
    await wheelOpenClose(run.page, label, touch);
    await tagWheelFlow(run.page, label, touch);
    assert.deepEqual(run.errors, [], `${label}: no page errors`);
    assert.deepEqual(run.consoleErrors, [], `${label}: no console errors`);
    assert.deepEqual(run.badResponses, [], `${label}: no 4xx/5xx responses`);
    assert.deepEqual(run.failed, [], `${label}: no failed same-origin requests`);
    console.log(`PASS root-hud alias ${aliasRoute} ${width}x${height}: boot, Wheel A, Tag wheel, HUD readouts`);
  } finally {
    await run.context.close();
  }
}

(async () => {
  const rootResponse = await fetch(origin + rootRoute);
  const aliasResponse = await fetch(origin + aliasRoute);
  assert.equal(rootResponse.status, 200, `${rootRoute}: HTTP 200`);
  assert.equal(aliasResponse.status, 200, `${aliasRoute}: HTTP 200`);
  const rootHtml = await rootResponse.text();
  const aliasHtml = await aliasResponse.text();
  assert.equal(rootHtml, aliasHtml, `${rootRoute} and ${aliasRoute} serve the same HUD A HTML`);
  assert.equal((rootHtml.match(/<html\b/gi) || []).length, 1, 'root HTML has exactly one <html>');
  assert.equal((rootHtml.match(/<head\b/gi) || []).length, 1, 'root HTML has exactly one <head>');
  assert.equal((rootHtml.match(/<body\b/gi) || []).length, 1, 'root HTML has exactly one <body>');
  assert.doesNotMatch(rootHtml, /<meta[^>]+http-equiv=["']?refresh/i, 'root HTML is not a meta refresh redirect');
  const scripts = [...rootHtml.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(match => match[1]);
  assert.ok(scripts.length > 0, 'root HTML loads its scripts');
  assert.equal(new Set(scripts).size, scripts.length, 'root HTML has no duplicate script tags');
  for (const marker of ['archive-hud', 'hud-signal', 'tag-wheel']) assert.ok(rootHtml.includes(marker), `root HTML contains ${marker}`);
  for (const rejected of ['arc-rim', 'wheel-orbit', 'orbitStationPose']) assert.ok(!rootHtml.includes(rejected), `root HTML has no ${rejected}`);
  const assets = [
    ...[...rootHtml.matchAll(/<link[^>]*\shref="([^"]+\.css)"/g)].map(match => match[1]),
    ...scripts,
  ];
  assert.ok(assets.some(asset => asset.endsWith('.css')), 'root HTML loads its stylesheet');
  for (const asset of assets) {
    const assetUrl = new URL(asset, origin + rootRoute);
    assert.equal(assetUrl.origin, origin, `asset stays on the preview origin: ${asset}`);
    const assetResponse = await fetch(assetUrl);
    assert.equal(assetResponse.status, 200, `${asset}: HTTP 200`);
    const text = await assetResponse.text();
    assert.doesNotMatch(text, /arc-rim|wheel-orbit|orbit-ring|orbitStationPose/, `${asset}: no rejected B/rim markers`);
  }

  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined, headless: true, chromiumSandbox: true,
    args: ['--mute-audio', '--disable-background-networking'],
  });
  const results = [];
  try {
    for (const viewport of [{ width: 1440, height: 900, touch: false }, { width: 390, height: 844, touch: true }]) {
      const { width, height, touch } = viewport;
      const label = `root-${width}`;
      const run = await open(browser, rootRoute, viewport);
      try {
        const surface = await assertHudSurface(run.page, label);
        assert.equal(surface.blurred, true, `${label}: root starts at HUD A boot`);
        assert.equal(surface.overlayVisible, true, `${label}: boot overlay visible`);
        assert.equal(surface.audioContexts, 0, `${label}: no audio before boot`);
        await shot(run.page, `${label}-boot.png`);

        const afterBoot = await boot(run.page, label, touch);
        assert.equal(await contextState(run.page), 'running', `${label}: AudioContext running after boot`);
        assert.ok(afterBoot.elapsed > 0.4, `${label}: audio clock advances`);
        await shot(run.page, `${label}-booted.png`);

        await wheelOpenClose(run.page, label, touch);
        await shot(run.page, `${label}-after-wheel.png`);
        await tagWheelFlow(run.page, label, touch);
        await shot(run.page, `${label}-after-tag.png`);
        await pointFlow(run.page, label, touch);
        await freezeUnify(run.page, label, touch);
        const finalFacts = await pageFacts(run.page);
        assert.equal(finalFacts.archiveAudio, 'playing', `${label}: archive ends playing`);
        assert.equal(finalFacts.hudAudioState, 'LIVE', `${label}: signal readout ends LIVE`);

        assert.deepEqual(run.errors, [], `${label}: no page errors`);
        assert.deepEqual(run.consoleErrors, [], `${label}: no console errors`);
        assert.deepEqual(run.badResponses, [], `${label}: no 4xx/5xx responses`);
        assert.deepEqual(run.failed, [], `${label}: no failed same-origin requests`);
        results.push({
          route: rootRoute, viewport: `${width}x${height}`, touch,
          works: finalFacts.worksCount, hudTotal: afterBoot.hudTotal, elapsed: finalFacts.elapsed,
        });
        console.log(`PASS root-hud ${rootRoute} ${width}x${height}: HUD A boot, audio LIVE, Wheel A, rotary Tag wheel, observation/Detail (${touch ? 'two-step touch' : 'hover/click'}), unified freeze`);
      } finally {
        await run.context.close();
      }
      await aliasSmoke(browser, viewport);
    }
    fs.writeFileSync(path.join(evidence, 'summary.json'), JSON.stringify({
      chrome: browser.version(), origin, base, rootRoute, aliasRoute,
      htmlBytes: Buffer.byteLength(rootHtml), identicalAlias: rootHtml === aliasHtml, results,
    }, null, 2));
    console.log('PASS root-hud: public root / renders HUD A; /archive-rebuild/ is an identical alias');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
