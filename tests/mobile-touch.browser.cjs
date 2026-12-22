// Dedicated mobile/no-hover touch regression on the built /archive-rebuild/.
// Real Chrome touch (Playwright tap + CDP touch), mouse, keyboard and hybrid.
// TH_PREVIEW_URL, PLAYWRIGHT_CORE, CHROME_PATH; optional TH_MOBILE_EVIDENCE_DIR.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const url = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4282/archive-rebuild/');
assert(['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname === '/archive-rebuild/', 'private rebuild only');
const evidence = process.env.TH_MOBILE_EVIDENCE_DIR
  ? path.resolve(process.env.TH_MOBILE_EVIDENCE_DIR)
  : path.resolve('.local/mobile-pass/evidence');
assert(evidence.startsWith(path.resolve('.local') + path.sep), 'local evidence only');
fs.mkdirSync(evidence, { recursive: true });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N0QAAAABJRU5ErkJggg==', 'base64');
const pointSelector = '#map-target [data-point-float]';

async function boot(browser, {
  width, height, touch = true, mobile = true, motion = 'reduce', audio = false, init,
}) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: mobile && touch, hasTouch: touch,
    reducedMotion: motion, serviceWorkers: 'block',
  });
  const errors = [], consoleErrors = [];
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', async route => {
    const req = route.request();
    const target = new URL(req.url());
    if (target.origin === url.origin) return route.continue();
    if (target.hostname === 'img.youtube.com') {
      return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'cache-control': 'no-store' }, body: png });
    }
    if (req.resourceType() === 'document') {
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>local external target</title>' });
    }
    return route.abort();
  });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  const response = await page.goto(url.href);
  assert.equal(response.status(), 200);
  if (touch) await page.locator('#start-overlay').tap(); else await page.locator('#start-overlay').click();
  await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
  if (audio) await page.waitForFunction(() => document.body.dataset.archiveAudio === 'playing', null, { timeout: 15000 });
  await page.waitForTimeout(180);
  return { context, page, errors, consoleErrors, width, height, touch };
}

async function shot(run, name) {
  await run.page.screenshot({ path: path.join(evidence, name), type: 'png' });
}

async function state(page) {
  return page.evaluate(() => {
    const card = document.querySelector('#point-preview');
    const detail = document.querySelector('#trial-detail');
    const details = document.querySelector('#point-preview [data-preview-details]');
    const mapSelected = [...document.querySelectorAll('#map-target [data-work].is-selected')].map(n => n.dataset.workId);
    const provisional = [...document.querySelectorAll('#map-target [data-work].is-provisional')].map(n => n.dataset.workId);
    const wheelSelected = document.querySelector('[data-wheel-work].is-selected')?.dataset.workId ?? null;
    const selection = document.querySelector('#hud-selection');
    return {
      cardHidden: card.hidden, cardClasses: card.className,
      title: document.querySelector('#point-preview-title').textContent,
      tags: document.querySelector('[data-preview-tags]').textContent,
      meta: document.querySelector('[data-preview-meta]').textContent,
      coord: document.querySelector('[data-preview-coord]')?.textContent ?? '',
      detailsHidden: details?.hidden ?? true,
      linkHref: document.querySelector('[data-preview-link]')?.getAttribute('href') ?? null,
      linkTarget: document.querySelector('[data-preview-link]')?.getAttribute('target') ?? null,
      detailHidden: detail.hidden, detailId: detail.dataset.workId ?? null,
      detailTitle: document.querySelector('#trial-detail-title').textContent,
      detailHref: document.querySelector('#trial-detail-link')?.getAttribute('href') ?? null,
      mapSelected, provisional, wheelSelected,
      hudSource: selection?.dataset.source ?? null, hudWorkId: selection?.dataset.workId ?? '',
    };
  });
}

async function pointTable(page) {
  return page.evaluate(() => {
    const round = value => Math.round(value * 100) / 100;
    const mapRect = document.querySelector('#map-target').getBoundingClientRect();
    const live = [...document.querySelectorAll('#map-target [data-work]')].filter(work =>
      !work.classList.contains('is-inactive') && !work.classList.contains('is-hidden') &&
      !work.closest('[inert]') && work.getAttribute('aria-hidden') !== 'true');
    const points = live.map((work, index) => {
      const anchor = work.querySelector('[data-point-float]');
      const r = anchor.getBoundingClientRect();
      return {
        id: work.dataset.workId, title: work.dataset.tooltipTitle, href: anchor.href,
        x: round(r.x + r.width / 2), y: round(r.y + r.height / 2), z: Number(work.style.zIndex) || 0, index,
        width: r.width, height: r.height,
      };
    }).filter(point => point.width > 0 && point.height > 0 && point.x >= mapRect.left && point.x <= mapRect.right &&
      point.y >= mapRect.top && point.y <= mapRect.bottom);
    const uniqueAt = (x, y) => {
      const tx = Math.round(x), ty = Math.round(y);
      const sorted = points.map(point => ({ id: point.id, distance: Math.hypot(point.x - tx, point.y - ty) }))
        .sort((a, b) => a.distance - b.distance);
      const first = sorted[0], second = sorted[1];
      return {
        tx, ty,
        unique: Boolean(first) && (!second || first.distance <= 21.99 && second.distance - first.distance > 0.35),
        id: first?.id ?? null,
      };
    };
    const candidates = points.map(point => {
      const rounded = uniqueAt(point.x, point.y);
      const target = document.elementFromPoint(rounded.tx, rounded.ty);
      const topPoint = target?.closest('[data-point-float]');
      return {
        ...point,
        unique: rounded.unique && rounded.id === point.id,
        shadowed: Boolean(target) && topPoint !== null && topPoint !== undefined &&
          topPoint.closest('[data-work]')?.dataset.workId !== point.id,
        hitTarget: target?.closest('[data-point-float]') ? 'point' : target?.closest('#map-target') ? 'map' : 'other',
        targetText: target?.tagName ?? null,
        inCard: Boolean(target?.closest('#point-preview')),
      };
    });
    const clusters = [];
    for (const point of candidates) {
      if (!point.unique || point.inCard) continue;
      const neighbor = points.map(other => ({ id: other.id, d: Math.hypot(other.x - point.x, other.y - point.y) }))
        .filter(other => other.id !== point.id).sort((a, b) => a.d - b.d)[0];
      if (neighbor && neighbor.d > 1.2 && neighbor.d < 22) clusters.push({ ...point, neighbor: neighbor.id, distance: neighbor.d });
    }
    return {
      map: { left: mapRect.left, top: mapRect.top, right: mapRect.right, bottom: mapRect.bottom, width: mapRect.width, height: mapRect.height },
      points, candidates, clusters,
    };
  });
}

async function choosePoint(page, exclude = []) {
  const table = await pointTable(page);
  const pool = table.candidates.filter(point => point.unique && !point.inCard && !exclude.includes(point.id) &&
    point.href.startsWith('https://'));
  pool.sort((a, b) => {
    const da = Math.hypot(a.x - (table.map.left + table.map.width / 2), a.y - (table.map.top + table.map.height / 2));
    const db = Math.hypot(b.x - (table.map.left + table.map.width / 2), b.y - (table.map.top + table.map.height / 2));
    return da - db;
  });
  assert.ok(pool.length, 'a centrally reachable Point with a real external link');
  const point = pool[0];
  return { ...point, map: table.map, table };
}

async function findHitOffset(page, distance) {
  const hit = await page.evaluate((distance) => {
    const outside = distance > 22;
    const map = document.querySelector('#map-target').getBoundingClientRect();
    const card = document.querySelector('#point-preview');
    const cardRect = card.hidden ? null : card.getBoundingClientRect();
    const points = [...document.querySelectorAll('#map-target [data-work]')].filter(work =>
      !work.classList.contains('is-inactive') && !work.classList.contains('is-hidden') && !work.closest('[inert]'))
      .map(work => {
        const a = work.querySelector('[data-point-float]'); const r = a.getBoundingClientRect();
        return { id: work.dataset.workId, title: work.dataset.tooltipTitle, href: a.href, x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
    const forbidden = '#point-preview,[data-archive-stop],.contact-bar,button,input,#archive-wheel,#archive-trial-controls,.trial-drawer,#site-shell>header,#site-shell>footer';
    for (const point of points) for (let angle = 0; angle < 360; angle += 5) {
      const rad = angle * Math.PI / 180;
      const tx = Math.round(point.x + Math.cos(rad) * distance), ty = Math.round(point.y + Math.sin(rad) * distance);
      if (tx < map.left + 6 || tx > map.right - 6 || ty < map.top + 6 || ty > map.bottom - 6) continue;
      const nearest = points.map(item => ({ id: item.id, distance: Math.hypot(item.x - tx, item.y - ty) })).sort((a, b) => a.distance - b.distance);
      if (outside) {
        if (nearest[0].distance <= 22.2) continue;
      } else if (nearest[0].id !== point.id || nearest[0].distance > 21.8 ||
        nearest[1].distance - nearest[0].distance <= 0.5) continue;
      if (cardRect && tx >= cardRect.left - 2 && tx <= cardRect.right + 2 && ty >= cardRect.top - 2 && ty <= cardRect.bottom + 2) continue;
      const target = document.elementFromPoint(tx, ty);
      if (!target || target.closest(forbidden)) continue;
      return { x: tx, y: ty, id: point.id, title: point.title, href: point.href };
    }
    return null;
  }, distance);
  return hit;
}

async function backgroundPoint(page) {
  const blank = await page.evaluate(() => {
    const points = [...document.querySelectorAll('#map-target [data-work]')].filter(work =>
      !work.classList.contains('is-inactive') && !work.classList.contains('is-hidden') && !work.closest('[inert]'))
      .map(work => { const r = work.querySelector('[data-point-float]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const forbidden = '[data-work],#point-preview,#archive-wheel,button,a,input,textarea,select,summary,label,.contact-bar,[data-archive-stop],#archive-trial-controls,#site-shell>header,#site-shell>footer,.trial-drawer';
    for (let y = 6; y < innerHeight - 6; y += 8) for (let x = 6; x < innerWidth - 6; x += 8) {
      const tx = Math.round(x), ty = Math.round(y);
      if (points.some(point => Math.hypot(point.x - tx, point.y - ty) <= 26)) continue;
      const target = document.elementFromPoint(tx, ty);
      if (!target || target.closest(forbidden)) continue;
      if (target === document.body || target === document.documentElement || target.closest('#archive-scene,#site-shell,.main-layout,#trial-ambient')) {
        return { x: tx, y: ty };
      }
    }
    return null;
  });
  assert.ok(blank, 'an empty map background point exists');
  return blank;
}

async function tapBackground(page) {
  const blank = await backgroundPoint(page);
  await page.touchscreen.tap(blank.x, blank.y);
  await page.locator('#point-preview').waitFor({ state: 'hidden' });
}

async function measureCard(page, selector) {
  return page.evaluate(selector => {
    const card = document.querySelector(selector);
    const style = getComputedStyle(card);
    const rect = card.getBoundingClientRect();
    const overflowing = [...card.querySelectorAll('*')].filter(node => {
      const s = getComputedStyle(node);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
      const box = node.getBoundingClientRect();
      return box.width > 0 && (box.left < rect.left - 0.6 || box.right > rect.right + 0.6);
    }).map(node => `${node.tagName}.${typeof node.className === 'string' ? node.className : ''}`);
    card.scrollLeft = 40;
    const scrollLeft = card.scrollLeft;
    card.scrollLeft = 0;
    return {
      hidden: card.hidden,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      scrollWidth: card.scrollWidth, clientWidth: card.clientWidth,
      scrollbarWidth: style.scrollbarWidth, webkitScrollbar: getComputedStyle(card, '::-webkit-scrollbar').display,
      overflowX: style.overflowX, scrollLeft, overflowing,
      linkBox: (() => { const el = card.querySelector('[data-preview-link], #trial-detail-link'); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; })(),
      detailsBox: (() => { const el = card.querySelector('[data-preview-details]'); if (!el || el.hidden) return null; const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; })(),
    };
  }, selector);
}

function assertCardClean(card, label, viewport) {
  assert.equal(card.hidden, false, `${label}: card is open`);
  assert.ok(card.rect.left >= -0.5 && card.rect.top >= -0.5 && card.rect.right <= viewport.width + 0.5 && card.rect.bottom <= viewport.height + 0.5,
    `${label}: card stays inside viewport ${JSON.stringify(card.rect)} in ${viewport.width}x${viewport.height}`);
  assert.ok(card.scrollWidth <= card.clientWidth, `${label}: no horizontal overflow ${card.scrollWidth} <= ${card.clientWidth}`);
  assert.ok(['hidden', 'clip'].includes(card.overflowX), `${label}: overflowX ${card.overflowX}`);
  assert.equal(card.scrollbarWidth, 'none', `${label}: native scrollbar hidden`);
  assert.equal(card.webkitScrollbar, 'none', `${label}: webkit scrollbar hidden`);
  assert.equal(card.scrollLeft, 0, `${label}: horizontal scroll is impossible`);
  assert.deepEqual(card.overflowing, [], `${label}: no visible descendant exceeds card width`);
}

function overlapArea(a, b) {
  if (!a || !b) return 0;
  return Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
}

async function visibleRect(page, selector) {
  return page.evaluate(selector => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || el.closest('[hidden]') || el.closest('[inert]')) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null;
  }, selector);
}

async function assertNoOverlap(page, selector, others, label) {
  const panel = await visibleRect(page, selector);
  assert.ok(panel, `${label}: ${selector} visible`);
  for (const other of others) {
    const rect = await visibleRect(page, other);
    if (!rect) continue;
    // Elements nested inside the measured panel are not overlaps.
    const nested = await page.evaluate(([a, b]) => Boolean(document.querySelector(a)?.contains(document.querySelector(b))),
      [selector, other]);
    if (nested) continue;
    assert.ok(overlapArea(panel, rect) <= 1, `${label}: ${selector} overlaps ${other} (${overlapArea(panel, rect).toFixed(1)}px²)`);
  }
}

async function suiteCore(browser, viewport) {
  const { width, height } = viewport;
  const run = await boot(browser, { width, height, touch: true, motion: 'reduce' });
  const { page, errors, consoleErrors } = run;
  try {
    const before = await state(page);
    const A = await choosePoint(page);
    // Tap 1: observe only.
    await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const observedA = await state(page);
    assert.equal(observedA.title, A.title);
    assert.equal(observedA.detailHidden, true, `${width}: first tap never opens Detail`);
    assert.ok(observedA.cardClasses.includes('is-observation') && !observedA.cardClasses.includes('is-wheel-card'));
    assert.equal(observedA.detailsHidden, false, `${width}: touch observation exposes DETAILS`);
    assert.equal(observedA.linkHref, A.href, `${width}: OPEN WORK links the real work`);
    assert.equal(observedA.linkTarget, '_blank');
    assert.deepEqual(observedA.provisional, [A.id], `${width}: immediate provisional highlight on the tapped Point`);
    assert.deepEqual(observedA.mapSelected, before.mapSelected, `${width}: observation does not commit selection`);
    assert.equal(observedA.wheelSelected, before.wheelSelected, `${width}: observation does not move the Wheel station`);
    await page.waitForFunction(id => document.querySelector('#hud-selection').dataset.source === 'observation' &&
      document.querySelector('#hud-selection').dataset.workId === id, A.id);
    assert.ok(observedA.tags.length > 0 && observedA.meta.length > 0 && /^X [+-]\d/.test(observedA.coord), `${width}: real metadata shown`);
    const cardA = await measureCard(page, '#point-preview');
    assertCardClean(cardA, `${width} tap1 observation`, viewport);
    assert.ok(cardA.detailsBox && cardA.detailsBox.width >= 44 && cardA.detailsBox.height >= 44, `${width}: DETAILS >= 44px (${JSON.stringify(cardA.detailsBox)})`);
    assert.ok(cardA.linkBox && cardA.linkBox.width >= 44 && cardA.linkBox.height >= 44, `${width}: OPEN WORK >= 44px (${JSON.stringify(cardA.linkBox)})`);
    assert.equal(await page.locator('#point-preview [data-preview-thumbnail] img').evaluate(img => img.naturalWidth > 0), true, `${width}: real thumbnail slot decodes`);
    await shot(run, `${width}x${height}-tap1-observation.png`);

    // Tap a different Point: observation switches, no Detail, station unchanged.
    const B = await page.evaluate(id => {
      const map = document.querySelector('#map-target').getBoundingClientRect();
      const card = document.querySelector('#point-preview').getBoundingClientRect();
      const points = [...document.querySelectorAll('#map-target [data-work]')].filter(work =>
        !work.classList.contains('is-inactive') && !work.classList.contains('is-hidden') && !work.closest('[inert]'))
        .map(work => { const a = work.querySelector('[data-point-float]'); const r = a.getBoundingClientRect(); return { id: work.dataset.workId, title: work.dataset.tooltipTitle, href: a.href, x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      const ok = points.filter(point => {
        if (point.id === id) return false;
        const tx = Math.round(point.x), ty = Math.round(point.y);
        if (tx < map.left + 6 || tx > map.right - 6 || ty < map.top + 6 || ty > map.bottom - 6) return false;
        if (tx >= card.left - 4 && tx <= card.right + 4 && ty >= card.top - 4 && ty <= card.bottom + 4) return false;
        const target = document.elementFromPoint(tx, ty);
        if (!target || !target.closest('#map-target') || target.closest('#point-preview,#archive-wheel,button,a:not([data-point-float])')) return false;
        const sorted = points.map(item => ({ id: item.id, d: Math.hypot(item.x - tx, item.y - ty) })).sort((a, b) => a.d - b.d);
        return sorted[0].id === point.id && sorted[0].d <= 21.99 && sorted[1].d - sorted[0].d > 0.35;
      });
      return ok[0] ? { ...ok[0], tx: Math.round(ok[0].x), ty: Math.round(ok[0].y) } : null;
    }, A.id);
    assert.ok(B, `${width}: another reachable Point while observing`);
    await page.touchscreen.tap(B.tx, B.ty);
    await page.waitForFunction(title => document.querySelector('#point-preview-title').textContent === title, B.title);
    const observedB = await state(page);
    assert.equal(observedB.detailHidden, true, `${width}: tapping another Point does not open Detail`);
    assert.deepEqual(observedB.provisional, [B.id], `${width}: provisional highlight moves to the new Point`);
    assert.equal(observedB.wheelSelected, before.wheelSelected, `${width}: observation switch keeps Wheel station`);
    assert.equal(observedB.title, B.title);

    // Second tap on the same Point opens Detail.
    await page.touchscreen.tap(B.tx, B.ty);
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    const detailB = await state(page);
    assert.equal(detailB.cardHidden, true, `${width}: Detail replaces the observation card`);
    assert.equal(detailB.detailId, B.id);
    assert.equal(detailB.detailTitle, B.title);
    assert.equal(detailB.detailHref, B.href);
    assert.deepEqual(detailB.provisional, [], `${width}: no stale provisional state after Detail opens`);
    assert.deepEqual(detailB.mapSelected, [B.id], `${width}: explicit activation commits the Point selection`);
    await page.waitForFunction(id => document.querySelector('#hud-selection').dataset.source === 'selected' &&
      document.querySelector('#hud-selection').dataset.workId === id, B.id);
    const cardDetail = await measureCard(page, '#trial-detail');
    assertCardClean(cardDetail, `${width} second-tap Detail`, viewport);
    assert.ok(cardDetail.linkBox && cardDetail.linkBox.height >= 44, `${width}: detail OPEN WORK >= 44px`);
    await shot(run, `${width}x${height}-tap2-detail.png`);
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(120);
    const afterB = await state(page);
    assert.equal(afterB.cardHidden, true, `${width}: no stale observation after closing Detail`);
    assert.deepEqual(afterB.provisional, []);
    assert.deepEqual(afterB.mapSelected, [B.id], `${width}: closing Detail preserves the committed selection`);

    // Fresh observation + DETAILS action opens Detail; Wheel station untouched by tap 1.
    const beforeA2 = await state(page);
    await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const freshA = await state(page);
    assert.equal(freshA.detailHidden, true, `${width}: fresh touch tap only observes after a previous Detail`);
    assert.equal(freshA.wheelSelected, beforeA2.wheelSelected, `${width}: fresh observation leaves the Wheel station`);
    assert.deepEqual(freshA.mapSelected, [B.id], `${width}: fresh observation keeps the persistent selection`);
    await page.locator('#point-preview [data-preview-details]').tap();
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    const detailA = await state(page);
    assert.equal(detailA.detailId, A.id);
    assert.equal(detailA.detailHref, A.href);
    assert.equal(detailA.cardHidden, true);
    assert.deepEqual(detailA.provisional, []);
    await shot(run, `${width}x${height}-details-detail.png`);
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(120);

    // OPEN WORK is the external link, separate from DETAILS.
    await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const popupPromise = page.waitForEvent('popup');
    await page.locator('#point-preview [data-preview-link]').tap();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(popup.url(), A.href, `${width}: OPEN WORK opens the external work URL`);
    await popup.close();
    await page.bringToFront();
    const afterOpenWork = await state(page);
    assert.equal(afterOpenWork.detailHidden, true, `${width}: OPEN WORK does not open Detail`);
    assert.equal(afterOpenWork.cardHidden, false, `${width}: observation card stays after OPEN WORK`);

    // Empty map/background tap closes the observation and clears provisional state.
    await tapBackground(page);
    await page.waitForTimeout(80);
    const afterBackground = await state(page);
    assert.equal(afterBackground.cardHidden, true, `${width}: background tap closes observation`);
    assert.deepEqual(afterBackground.provisional, [], `${width}: background tap clears provisional highlight`);
    assert.equal(afterBackground.detailHidden, true, `${width}: background tap opens no Detail`);
    await shot(run, `${width}x${height}-background-dismiss.png`);

    // Drag / swipe from a Point never opens observation or Detail.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(A.x), y: Math.round(A.y), id: 1 }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: Math.round(A.x) + 4 * i, y: Math.round(A.y) + 2 * i, id: 1 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(260);
    const afterDrag = await state(page);
    assert.equal(afterDrag.cardHidden, true, `${width}: drag never opens observation`);
    assert.equal(afterDrag.detailHidden, true, `${width}: drag never opens Detail`);
    assert.deepEqual(afterDrag.provisional, []);

    // Multi-touch / pinch gesture is suppressed; a normal tap still works afterwards.
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: Math.round(A.x), y: Math.round(A.y), id: 1 }, { x: Math.round(A.x) + 36, y: Math.round(A.y) + 8, id: 2 }],
    });
    for (let i = 1; i <= 6; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: Math.round(A.x) - 3 * i, y: Math.round(A.y), id: 1 }, { x: Math.round(A.x) + 36 + 3 * i, y: Math.round(A.y) + 8, id: 2 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.waitForTimeout(260);
    const afterPinch = await state(page);
    assert.equal(afterPinch.cardHidden, true, `${width}: pinch never opens observation`);
    assert.equal(afterPinch.detailHidden, true, `${width}: pinch never opens Detail`);
    await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    assert.equal((await state(page)).detailHidden, true);
    await tapBackground(page);

    // 44px-equivalent Point touch hit area without altering the 16px visible marker.
    const P = await choosePoint(page, (await state(page)).mapSelected);
    const marker = await page.evaluate(id => {
      const a = document.querySelector(`#map-target [data-work-id="${CSS.escape(id)}"] [data-point-float]`);
      const r = a.getBoundingClientRect();
      return { width: r.width, height: r.height };
    }, P.id);
    assert.ok(Math.abs(marker.width - 16) < 0.6 && Math.abs(marker.height - 16) < 0.6,
      `${width}: visible marker stays 16px (${marker.width}x${marker.height})`);
    const insideHit = await findHitOffset(page, 18);
    assert.ok(insideHit, `${width}: isolated direction for the 44px-equivalent hit area`);
    await page.touchscreen.tap(insideHit.x, insideHit.y);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const offsetState = await state(page);
    assert.equal(offsetState.title, insideHit.title, `${width}: tap 18px from the Point hits its 44px-equivalent area`);
    assert.equal(offsetState.detailHidden, true);
    await tapBackground(page);
    const outsideHit = await findHitOffset(page, 24);
    if (outsideHit) {
      await page.touchscreen.tap(outsideHit.x, outsideHit.y);
      await page.waitForTimeout(120);
      const outsideState = await state(page);
      assert.equal(outsideState.cardHidden, true, `${width}: tap 24px outside the Point does not observe`);
      assert.equal(outsideState.detailHidden, true);
    }

    // Dense clusters: every distinct centre is reachable at its own centre even
    // if a later DOM sibling sits on top, and the nearest centre wins.
    const table = await pointTable(page);
    const picks = [];
    const shadowed = table.clusters.find(item => item.shadowed);
    if (shadowed) picks.push(shadowed);
    for (const item of table.clusters) {
      if (picks.length >= 3) break;
      if (picks.some(existing => existing.id === item.id)) continue;
      if (Math.hypot(item.x - (picks[0]?.x ?? -999), item.y - (picks[0]?.y ?? -999)) < 24) continue;
      picks.push(item);
    }
    assert.ok(picks.length >= (table.clusters.length ? 1 : 0), `${width}: cluster candidates available`);
    if (picks.length) {
      for (const item of picks) {
        await page.touchscreen.tap(Math.round(item.x), Math.round(item.y));
        await page.locator('#point-preview').waitFor({ state: 'visible' });
        const observed = await state(page);
        assert.equal(observed.title, item.title, `${width}: cluster Point ${item.id} reachable at its centre (neighbor ${item.neighbor} at ${item.distance}px)`);
        assert.equal(observed.detailHidden, true, `${width}: cluster selection stays observation-only`);
        await tapBackground(page);
      }
      if (shadowed) assert.ok(shadowed.shadowed, `${width}: shadowed cluster Point resolved to its own centre, not the later sibling`);
    }
    assert.deepEqual(errors, [], `${width}: no page errors`);
    assert.deepEqual(consoleErrors, [], `${width}: no console errors`);
    console.log(`PASS mobile touch core ${width}x${height}: tap1 observe, switch Point, tap2 Detail, DETAILS action, OPEN WORK, background dismiss, drag/pinch suppression, 44px hit area, ${picks.length} cluster Points reachable`);
  } finally {
    await run.context.close();
  }
}

async function suiteLayoutsTargets(browser, viewport) {
  const { width, height } = viewport;
  const touch = true;
  const run = await boot(browser, { width, height, touch, motion: 'reduce' });
  const { page, errors, consoleErrors } = run;
  try {
    // Main triggers / tap targets.
    const mainTargets = await page.evaluate(() => ['[data-trial-panel="audio"]', '[data-trial-panel="tag"]', '[data-trial-panel="year"]', '[data-wheel-toggle]', '[data-archive-stop]']
      .map(selector => {
        const el = document.querySelector(selector); const r = el.getBoundingClientRect();
        return { selector, width: r.width, height: r.height };
      }));
    for (const target of mainTargets) {
      assert.ok(target.width >= 44 && target.height >= 44, `${width}x${height}: ${target.selector} target ${target.width.toFixed(1)}x${target.height.toFixed(1)} >= 44`);
    }
    // Page never scrolls horizontally; canvases and graph stay inside the viewport.
    const layout = await page.evaluate(() => {
      const gal = document.querySelector('#archive-galaxy').getBoundingClientRect();
      const map = document.querySelector('#map-target').getBoundingClientRect();
      const meta = document.querySelector('meta[name="viewport"]').content;
      return {
        scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, scrollX: window.scrollX,
        galaxy: { width: gal.width, height: gal.height }, map: { x: map.x, y: map.y, width: map.width, height: map.height },
        meta, safeTop: getComputedStyle(document.body).getPropertyValue('--th-safe-top').trim(),
        dvh: CSS.supports('height', '100dvh'),
      };
    });
    assert.ok(layout.scrollWidth <= layout.clientWidth, `${width}x${height}: page has no horizontal overflow`);
    assert.equal(layout.scrollX, 0);
    assert.ok(layout.galaxy.width > 0 && layout.galaxy.height > 0, `${width}x${height}: 1392-particle galaxy canvas keeps its layout box`);
    assert.match(layout.meta, /viewport-fit=cover/, `${width}x${height}: safe-area viewport meta`);
    assert.equal(layout.dvh, true, `${width}x${height}: dvh supported`);
    assert.ok(layout.safeTop.length > 0, `${width}x${height}: safe-area tokens resolve (${layout.safeTop})`);
    assert.ok(layout.map.x >= 0 && layout.map.y >= 0 && layout.map.x + layout.map.width <= width + 0.5 && layout.map.y + layout.map.height <= height + 0.5,
      `${width}x${height}: Graph stays inside viewport`);

    const A = await choosePoint(page);
    await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const observation = await measureCard(page, '#point-preview');
    assertCardClean(observation, `${width}x${height} observation`, viewport);
    assert.ok(observation.detailsBox && observation.detailsBox.width >= 44 && observation.detailsBox.height >= 44, `${width}x${height}: DETAILS target`);
    assert.ok(observation.linkBox && observation.linkBox.width >= 44 && observation.linkBox.height >= 44, `${width}x${height}: OPEN WORK target`);
    const hudBlocks = ['#hud-corpus', '#hud-mode', '#hud-filter', '#hud-signal', '[data-archive-stop]', '.contact-bar', '#archive-wheel'];
    await assertNoOverlap(page, '#point-preview', hudBlocks, `${width}x${height} observation`);
    await shot(run, `${width}x${height}-observation-clean.png`);

    // Orientation change while observation is open keeps the card bounded.
    if (width === 390 && height === 844) {
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForTimeout(420);
      const rotated = await measureCard(page, '#point-preview');
      if (!rotated.hidden) {
        assertCardClean(rotated, '390x844 -> 844x390 rotated observation', { width: 844, height: 390 });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(420);
      const restored = await measureCard(page, '#point-preview');
      if (restored.hidden) {
        await page.locator(`${pointSelector}`).first().evaluate(el => el.blur());
      } else assertCardClean(restored, '844x390 -> 390x844 restored observation', { width: 390, height: 844 });
      if (await page.locator('#point-preview').isHidden()) {
        await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
        await page.locator('#point-preview').waitFor({ state: 'visible' });
      }
    }

    // Detail: bounded, no native scrollbar/overflow, 44px OPEN WORK.
    await page.locator('#point-preview [data-preview-details]').tap();
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    await page.waitForTimeout(120);
    const detail = await measureCard(page, '#trial-detail');
    assertCardClean(detail, `${width}x${height} Detail`, viewport);
    assert.ok(detail.linkBox && detail.linkBox.height >= 44, `${width}x${height}: detail OPEN WORK target`);
    await assertNoOverlap(page, '#trial-detail', hudBlocks, `${width}x${height} Detail`);
    await shot(run, `${width}x${height}-detail-clean.png`);
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(120);

    // Tag horizontal rotary wheel on touch.
    await page.locator('[data-trial-panel="tag"]').tap();
    await page.locator('#trial-tag').waitFor({ state: 'visible' });
    await page.waitForTimeout(120);
    const tagGeometry = await page.evaluate(() => {
      const panel = document.querySelector('#trial-tag');
      const wheel = document.querySelector('[data-tag-wheel]');
      const viewport = document.querySelector('[data-tag-wheel-viewport]');
      const rect = el => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const stations = [...document.querySelectorAll('#trial-tag [data-tag-wheel-station]')].map(station => {
        const r = station.getBoundingClientRect();
        const s = getComputedStyle(station);
        const matrix = new DOMMatrix(s.transform);
        const scale = Math.hypot(matrix.a, matrix.b);
        const pseudo = getComputedStyle(station, '::before');
        const hitWidth = parseFloat(pseudo.width || '0') * scale;
        const hitHeight = parseFloat(pseudo.height || '0') * scale;
        return { tag: station.dataset.filterTag, pressed: station.getAttribute('aria-pressed'),
          width: r.width, height: r.height, hitWidth, hitHeight, visible: s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 };
      });
      const pageStyle = getComputedStyle(document.documentElement);
      const style = el => { const s = getComputedStyle(el); return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: s.overflowX, scrollbarWidth: s.scrollbarWidth, webkit: getComputedStyle(el, '::-webkit-scrollbar').display }; };
      return {
        panel: rect(panel), panelStyle: style(panel), wheelStyle: style(wheel), viewportStyle: style(viewport),
        pageScrollWidth: document.documentElement.scrollWidth, pageClientWidth: document.documentElement.clientWidth,
        all: (() => { const el = document.querySelector('#trial-tag [data-filter-tag="__all__"]'); const r = el.getBoundingClientRect(); return { width: r.width, height: r.height, pressed: el.getAttribute('aria-pressed') }; })(),
        close: (() => { const el = document.querySelector('#trial-tag .trial-filter-close'); const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; })(),
        stations, center: document.querySelector('#trial-tag .tag-wheel__station.is-center')?.dataset.filterTag,
      };
    });
    assert.ok(tagGeometry.panel.left >= -0.5 && tagGeometry.panel.right <= width + 0.5 && tagGeometry.panel.top >= -0.5 && tagGeometry.panel.bottom <= height + 0.5,
      `${width}x${height}: tag panel inside viewport ${JSON.stringify(tagGeometry.panel)}`);
    assert.ok(tagGeometry.panelStyle.scrollWidth <= tagGeometry.panelStyle.clientWidth, `${width}x${height}: tag panel no horizontal overflow`);
    assert.ok(tagGeometry.wheelStyle.scrollWidth <= tagGeometry.wheelStyle.clientWidth, `${width}x${height}: tag wheel no horizontal overflow`);
    assert.ok(tagGeometry.viewportStyle.scrollWidth <= tagGeometry.viewportStyle.clientWidth, `${width}x${height}: tag viewport no horizontal overflow`);
    assert.ok(!['auto', 'scroll'].includes(tagGeometry.panelStyle.overflowX), `${width}x${height}: tag panel overflowX ${tagGeometry.panelStyle.overflowX}`);
    assert.equal(tagGeometry.panelStyle.scrollbarWidth, 'none');
    assert.ok(tagGeometry.pageScrollWidth <= tagGeometry.pageClientWidth, `${width}x${height}: page no horizontal overflow with tag panel open`);
    assert.ok(tagGeometry.all.width >= 44 && tagGeometry.all.height >= 44, `${width}x${height}: ALL TAGS >= 44px`);
    assert.ok(tagGeometry.close.width >= 44 && tagGeometry.close.height >= 44, `${width}x${height}: tag Close >= 44px`);
    const visibleStations = tagGeometry.stations.filter(station => station.visible);
    assert.ok(visibleStations.length >= 2, `${width}x${height}: visible tag stations`);
    for (const station of visibleStations) {
      assert.ok(station.hitWidth >= 43.5 && station.hitHeight >= 43.5,
        `${width}x${height}: tag station ${station.tag} effective hit area ${station.hitWidth.toFixed(1)}x${station.hitHeight.toFixed(1)} >= 44`);
    }
    const centerBefore = tagGeometry.center;
    // Drag/swipe rotates the wheel with snap and toggles nothing.
    const spacing = Math.max(84, Math.min(118, Math.round(tagGeometry.viewportStyle.clientWidth * 0.32)));
    const view = await page.locator('[data-tag-wheel-viewport]').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const startX = view.x + view.width / 2, startY = view.y + view.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: startX, y: startY, id: 1 }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: startX - (spacing * 2 * i) / 8, y: startY, id: 1 }] });
    }
    await page.waitForTimeout(120);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.waitForFunction(previous => document.querySelector('#trial-tag .tag-wheel__station.is-center')?.dataset.filterTag !== previous, centerBefore, { timeout: 3000 });
    const dragged = await page.evaluate(() => ({
      center: document.querySelector('#trial-tag .tag-wheel__station.is-center')?.dataset.filterTag,
      offset: document.querySelector('#trial-tag .tag-wheel__station.is-center')?.dataset.wheelOffset,
      pressed: [...document.querySelectorAll('#trial-tag [data-tag-wheel-station][aria-pressed="true"]')].map(el => el.dataset.filterTag),
      panelOpen: !document.querySelector('#trial-tag').hidden,
    }));
    assert.equal(dragged.pressed.length, 0, `${width}x${height}: rotating the wheel toggles no tag`);
    assert.ok(Math.abs(Number(dragged.offset)) < 0.03, `${width}x${height}: touch swipe snaps to a station (${dragged.offset})`);
    assert.equal(dragged.panelOpen, true);
    await shot(run, `${width}x${height}-tag-wheel-dragged.png`);
    // Tap the visible centred station toggles OR and keeps the panel open.
    const centerBox = await page.locator('#trial-tag .tag-wheel__station.is-center').boundingBox();
    await page.touchscreen.tap(centerBox.x + centerBox.width / 2, centerBox.y + centerBox.height / 2);
    await page.waitForFunction(tag => document.querySelector(`#trial-tag [data-filter-tag="${CSS.escape(tag)}"]`)?.getAttribute('aria-pressed') === 'true', dragged.center);
    const selected = await page.evaluate(tag => {
      const button = document.querySelector(`#trial-tag [data-filter-tag="${CSS.escape(tag)}"]`);
      const mark = button.querySelector('.tag-wheel__mark');
      const word = button.querySelector('.line-action__word');
      return {
        pressed: button.getAttribute('aria-pressed'), panelOpen: !document.querySelector('#trial-tag').hidden,
        markOpacity: Number(getComputedStyle(mark).opacity),
        underline: getComputedStyle(word).textDecorationLine,
        color: getComputedStyle(button).color,
        check: document.querySelectorAll('#trial-tag [data-tag-wheel-station][aria-pressed="true"]').length,
        matched: document.querySelector('#hud-filter').dataset.matched,
      };
    }, dragged.center);
    assert.equal(selected.pressed, 'true');
    assert.equal(selected.panelOpen, true, `${width}x${height}: tapping a station keeps Tag panel open`);
    assert.ok(selected.markOpacity > 0.5, `${width}x${height}: selected tag marker readable (${selected.markOpacity})`);
    assert.match(selected.underline, /underline/, `${width}x${height}: selected tag has underline`);
    assert.equal(selected.check, 1);
    await shot(run, `${width}x${height}-tag-wheel-selected.png`);
    // ALL TAGS resets and the Year panel remains reachable.
    await page.locator('#trial-tag [data-filter-tag="__all__"]').tap();
    await page.waitForFunction(() => document.querySelectorAll('#trial-tag [data-tag-wheel-station][aria-pressed="true"]').length === 0);
    await page.locator('#trial-tag .trial-filter-close').tap();
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
    await page.locator('[data-trial-panel="year"]').tap();
    await page.locator('#trial-year').waitFor({ state: 'visible' });
    const year = await page.evaluate(() => {
      const panel = document.querySelector('#trial-year').getBoundingClientRect();
      const buttons = [...document.querySelectorAll('#trial-year [data-filter-year]')].map(button => {
        const r = button.getBoundingClientRect(); return { w: r.width, h: r.height, visible: r.width > 0 && r.height > 0 };
      });
      return { panel: { left: panel.left, top: panel.top, right: panel.right, bottom: panel.bottom }, buttons,
        pageScrollWidth: document.documentElement.scrollWidth, pageClientWidth: document.documentElement.clientWidth };
    });
    assert.ok(year.panel.left >= -0.5 && year.panel.right <= width + 0.5 && year.panel.top >= -0.5 && year.panel.bottom <= height + 0.5,
      `${width}x${height}: Year panel inside viewport`);
    assert.ok(year.pageScrollWidth <= year.pageClientWidth);
    for (const button of year.buttons.filter(item => item.visible)) {
      assert.ok(button.w >= 44 && button.h >= 44, `${width}x${height}: Year option ${button.w.toFixed(1)}x${button.h.toFixed(1)} >= 44`);
    }
    await page.locator('#trial-year .trial-filter-close').tap();
    await page.locator('#trial-year').waitFor({ state: 'hidden' });

    // Wheel: portrait bottom dock / landscape short-phone half-arc stays usable.
    const toggle = page.locator('[data-wheel-toggle]');
    const beforeWheel = await state(page);
    await toggle.tap();
    await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'true');
    await page.waitForTimeout(420);
    const wheel = await page.evaluate(() => {
      const targets = ['[data-wheel-toggle]', '[data-wheel-step="-1"]', '[data-wheel-step="1"]'].map(selector => {
        const el = document.querySelector(selector);
        if (!el) return { selector, missing: true };
        const s = getComputedStyle(el); const r = el.getBoundingClientRect();
        return { selector, visible: s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0,
          width: r.width, height: r.height };
      });
      const visible = [...document.querySelectorAll('[data-wheel-work]')].filter(el => {
        const s = getComputedStyle(el); const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > .05 && r.width > 0 && r.height > 0;
      }).map(el => { const r = el.getBoundingClientRect(); return { id: el.dataset.workId, left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
      const step = document.querySelector('[data-wheel-step="1"]')?.getBoundingClientRect();
      return { visible, targets, step: step ? { width: step.width, height: step.height } : null,
        archived: !document.querySelector('#archive-wheel').classList.contains('is-collapsed'),
        pageScrollWidth: document.documentElement.scrollWidth, pageClientWidth: document.documentElement.clientWidth };
    });
    assert.equal(wheel.archived, true);
    for (const target of wheel.targets.filter(item => item.visible)) {
      assert.ok(target.width >= 44 && target.height >= 44, `${width}x${height}: Wheel ${target.selector} target ${target.width.toFixed(1)}x${target.height.toFixed(1)} >= 44`);
    }
    assert.ok(wheel.visible.length >= 1, `${width}x${height}: open Wheel shows at least one usable work label`);
    assert.ok(wheel.visible.every(item => item.left >= -1 && item.right <= width + 1 && item.top >= -1 && item.bottom <= height + 1),
      `${width}x${height}: open Wheel labels stay inside viewport`);
    assert.ok(wheel.step && wheel.step.width >= 44 && wheel.step.height >= 44, `${width}x${height}: Wheel step >= 44px`);
    assert.ok(wheel.pageScrollWidth <= wheel.pageClientWidth);
    if (width > height) {
      const selectedBefore = await page.locator('[data-wheel-work].is-selected').getAttribute('data-work-id');
      const step = page.locator('[data-wheel-step="1"]');
      if (await step.getAttribute('aria-disabled') !== 'true') {
        await step.tap();
        await page.waitForFunction(id => document.querySelector('[data-wheel-work].is-selected')?.dataset.workId !== id, selectedBefore);
      } else {
        await page.locator('[data-wheel-step="-1"]').tap();
        await page.waitForFunction(id => document.querySelector('[data-wheel-work].is-selected')?.dataset.workId !== id, selectedBefore);
      }
      assert.equal(await page.locator('[data-wheel-work].is-selected').count(), 1);
      assert.equal(await page.locator('#hud-signal').isVisible(), true);
    }
    await toggle.tap();
    await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'false');
    await page.waitForTimeout(320);

    // Setting / audio controls stay >=44px on touch, including short landscape faders.
    await page.locator('[data-trial-panel="audio"]').tap();
    await page.locator('#trial-audio').waitFor({ state: 'visible' });
    await page.waitForTimeout(120);
    const audio = await page.evaluate(() => {
      const targets = [];
      const add = (selector, label = selector) => {
        const el = document.querySelector(selector);
        if (!el) return;
        const s = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (s.display === 'none' || s.visibility === 'hidden' || r.width <= 0 || r.height <= 0) return;
        targets.push({ selector: label, width: r.width, height: r.height });
      };
      add('#trial-audio .trial-audio-close', 'audio Close');
      add('#play-pause-btn', 'Play/Pause');
      for (const el of document.querySelectorAll('#trial-audio input[type="range"]')) {
        const s = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0) targets.push({ selector: `fader ${el.id}`, width: r.width, height: r.height });
      }
      const panel = document.querySelector('#trial-audio'); const ps = getComputedStyle(panel); const pr = panel.getBoundingClientRect();
      return { targets, panel: { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom },
        scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth, overflowX: ps.overflowX,
        scrollbarWidth: ps.scrollbarWidth, webkit: getComputedStyle(panel, '::-webkit-scrollbar').display };
    });
    assert.ok(audio.targets.length >= 3, `${width}x${height}: audio controls measured`);
    for (const target of audio.targets) {
      assert.ok(target.width >= 44 && target.height >= 44, `${width}x${height}: ${target.selector} target ${target.width.toFixed(1)}x${target.height.toFixed(1)} >= 44`);
    }
    assert.ok(audio.panel.left >= -0.5 && audio.panel.right <= width + 0.5 && audio.panel.top >= -0.5 && audio.panel.bottom <= height + 0.5,
      `${width}x${height}: audio drawer inside viewport ${JSON.stringify(audio.panel)}`);
    assert.ok(audio.scrollWidth <= audio.clientWidth, `${width}x${height}: audio drawer no horizontal overflow`);
    assert.ok(!['auto', 'scroll'].includes(audio.overflowX), `${width}x${height}: audio drawer overflowX ${audio.overflowX}`);
    assert.equal(audio.scrollbarWidth, 'none', `${width}x${height}: audio drawer hides native scrollbar`);
    await page.locator('#trial-audio .trial-audio-close').tap();
    await page.locator('#trial-audio').waitFor({ state: 'hidden' });

    assert.deepEqual(errors, [], `${width}x${height}: no page errors`);
    assert.deepEqual(consoleErrors, [], `${width}x${height}: no console errors`);
    console.log(`PASS mobile layout/targets ${width}x${height}: 44px controls/actions/tag stations, clean observation/Detail/Year, touch-swipe+snap+OR+ALL TAGS, usable Wheel, no overflow`);
  } finally {
    await run.context.close();
  }
}

async function suiteFreezeTouch(browser) {
  const run = await boot(browser, {
    width: 390, height: 844, touch: true, motion: 'reduce', audio: true,
    init: () => {
      const Native = window.AudioContext;
      window.__mobileAudio = null;
      if (Native) window.AudioContext = new Proxy(Native, { construct(Target, args) { const context = new Target(...args); window.__mobileAudio = context; return context; } });
    },
  });
  const { page, errors, consoleErrors } = run;
  try {
    await page.locator('[data-trial-panel="audio"]').tap();
    await page.locator('#trial-audio').waitFor({ state: 'visible' });
    await page.locator('[data-archive-stop]').tap();
    await page.waitForFunction(() => {
      const button = document.querySelector('#play-pause-btn');
      return document.body.hasAttribute('data-archive-stopped') &&
        document.body.dataset.archiveAudio === 'stopped' &&
        document.querySelector('[data-hud-audio-state]').textContent === 'STOPPED' &&
        document.querySelector('[data-filter-tag]').getAttribute('aria-disabled') === 'true' &&
        document.querySelector('[data-archive-stop]').getAttribute('aria-label') === 'Resume archive' &&
        button.textContent.trim() === 'Resume' && !button.disabled &&
        window.__mobileAudio && window.__mobileAudio.state === 'suspended';
    }, null, { timeout: 8000 });
    await page.locator('#play-pause-btn').tap();
    await page.waitForFunction(() => !document.body.hasAttribute('data-archive-stopped') &&
      document.body.dataset.archiveAudio === 'playing' &&
      document.querySelector('[data-hud-audio-state]').textContent === 'LIVE' &&
      document.querySelector('#play-pause-btn').textContent.trim() === 'Pause' &&
      document.querySelector('[data-archive-stop]').getAttribute('aria-label') === 'Stop archive' &&
      window.__mobileAudio.state === 'running', null, { timeout: 8000 });
    await page.locator('#play-pause-btn').tap();
    await page.waitForFunction(() => document.body.hasAttribute('data-archive-stopped') &&
      document.querySelector('#play-pause-btn').textContent.trim() === 'Resume' &&
      window.__mobileAudio.state === 'suspended', null, { timeout: 8000 });
    await page.locator('[data-archive-stop]').tap();
    await page.waitForFunction(() => !document.body.hasAttribute('data-archive-stopped') &&
      document.body.dataset.archiveAudio === 'playing' &&
      document.querySelector('#play-pause-btn').textContent.trim() === 'Pause' &&
      window.__mobileAudio.state === 'running', null, { timeout: 8000 });
    await page.locator('.trial-audio-close').tap();
    await page.locator('#trial-audio').waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    assert.deepEqual(consoleErrors, []);
    console.log('PASS mobile touch freeze parity: boot -> audio LIVE -> bottom Stop/Setting Resume cross controls -> running, one suspended context');
  } finally {
    await run.context.close();
  }
}

async function suiteDesktopAndHybrid(browser) {
  // Desktop mouse/keyboard keep immediate observation + click/Enter Detail.
  {
    const run = await boot(browser, { width: 1440, height: 900, touch: false, mobile: false, motion: 'reduce' });
    const { page, errors, consoleErrors } = run;
    try {
      const A = await page.evaluate(() => {
        for (const work of document.querySelectorAll('#map-target [data-work]:not(.is-inactive)')) {
          const a = work.querySelector('[data-point-float]'); const r = a.getBoundingClientRect();
          const x = r.x + r.width / 2, y = r.y + r.height / 2;
          if (a.href.startsWith('https://') && a.contains(document.elementFromPoint(x, y)) && x > 220 && x < 900 && y > 220 && y < 680)
            return { id: work.dataset.workId, title: work.dataset.tooltipTitle, href: a.href, x, y };
        }
        return null;
      });
      assert.ok(A, 'desktop usable Point');
      await page.mouse.move(A.x, A.y, { steps: 6 });
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      const hover = await state(page);
      assert.equal(hover.detailHidden, true, 'desktop hover only observes');
      assert.equal(hover.detailsHidden, true, 'desktop observation hides the touch-only DETAILS action');
      assert.equal(hover.title, A.title);
      await page.mouse.click(A.x, A.y);
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      const clicked = await state(page);
      assert.equal(clicked.detailId, A.id, 'desktop mouse click opens Detail directly');
      assert.equal(clicked.cardHidden, true);
      await page.keyboard.press('Escape');
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      await page.mouse.move(8, 8, { steps: 4 });
      await page.waitForTimeout(260);
      // Keyboard focus observes; Enter opens Detail directly.
      const point = page.locator(`#map-target [data-work-id=${JSON.stringify(A.id)}] [data-point-float]`);
      await page.locator('[data-trial-panel="tag"]').focus();
      await point.focus();
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      assert.equal((await state(page)).detailHidden, true, 'keyboard focus only observes');
      await page.keyboard.press('Enter');
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      assert.equal((await state(page)).detailId, A.id, 'keyboard Enter opens Detail directly');
      await page.keyboard.press('Escape');
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      assert.deepEqual(errors, []);
      assert.deepEqual(consoleErrors, []);
      console.log('PASS desktop: mouse hover observes (DETAILS hidden), mouse click/Enter open Detail');
    } finally { await run.context.close(); }
  }
  // Hybrid tablet/laptop: mouse hover+click keeps desktop semantics, touch uses two-step.
  {
    const run = await boot(browser, { width: 1097, height: 887, touch: true, mobile: false, motion: 'reduce' });
    const { page, errors, consoleErrors } = run;
    try {
      const points = await page.evaluate(() => {
        const list = [];
        for (const work of document.querySelectorAll('#map-target [data-work]:not(.is-inactive)')) {
          const a = work.querySelector('[data-point-float]'); const r = a.getBoundingClientRect();
          const x = r.x + r.width / 2, y = r.y + r.height / 2;
          if (a.href.startsWith('https://') && a.contains(document.elementFromPoint(x, y)) && x > 240 && x < 760 && y > 220 && y < 660)
            list.push({ id: work.dataset.workId, title: work.dataset.tooltipTitle, href: a.href, x, y });
        }
        return list;
      });
      assert.ok(points.length >= 2, 'hybrid usable Points');
      const [A, B] = points.sort((a, b) => Math.abs(a.x - 550) - Math.abs(b.x - 550));
      await page.mouse.move(A.x, A.y, { steps: 6 });
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      const hover = await state(page);
      assert.equal(hover.detailHidden, true, 'hybrid mouse hover observes without Detail');
      assert.equal(hover.detailsHidden, true, 'hybrid mouse hover keeps the desktop card clean');
      await page.mouse.click(A.x, A.y);
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      assert.equal((await state(page)).detailId, A.id, 'hybrid mouse click opens Detail directly');
      await page.locator('#trial-detail-close').click();
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      await page.mouse.move(8, 8);
      await page.waitForTimeout(260);
      // Touch on the hybrid uses two-step observation.
      await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      const touch1 = await state(page);
      assert.equal(touch1.detailHidden, true, 'hybrid touch first tap observes without Detail');
      assert.equal(touch1.detailsHidden, false, 'hybrid touch observation shows DETAILS');
      await page.touchscreen.tap(Math.round(A.x), Math.round(A.y));
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      assert.equal((await state(page)).detailId, A.id, 'hybrid second touch tap opens Detail');
      await page.locator('#trial-detail-close').tap();
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      // Mouse works again after touch (modality follows actual pointer type).
      await page.mouse.move(8, 8);
      await page.waitForTimeout(200);
      await page.mouse.move(B.x, B.y, { steps: 6 });
      await page.locator('#point-preview').waitFor({ state: 'visible' });
      const hoverAgain = await state(page);
      assert.equal(hoverAgain.title, B.title, 'hybrid mouse hover still observes after touch input');
      assert.equal(hoverAgain.detailHidden, true);
      assert.equal(hoverAgain.detailsHidden, true, 'hybrid mouse hover after touch hides DETAILS again');
      await page.mouse.click(B.x, B.y);
      await page.locator('#trial-detail').waitFor({ state: 'visible' });
      assert.equal((await state(page)).detailId, B.id, 'hybrid mouse click still opens Detail after touch input');
      await page.keyboard.press('Escape');
      await page.locator('#trial-detail').waitFor({ state: 'hidden' });
      assert.deepEqual(errors, []);
      assert.deepEqual(consoleErrors, []);
      console.log('PASS hybrid: mouse hover/click + touch two-step coexist by pointer type');
    } finally { await run.context.close(); }
  }
}

async function suiteWheelTouchInterplay(browser, { width, height }) {
  const run = await boot(browser, { width, height, touch: true, motion: 'reduce' });
  const { page, errors, consoleErrors } = run;
  try {
    const toggle = page.locator('[data-wheel-toggle]');
    await toggle.tap();
    await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'true');
    await page.waitForTimeout(420);
    const before = await state(page);
    assert.ok(before.wheelSelected, 'open Wheel selects a station');
    // Choose a live Point not covered by the Wheel or observation card.
    const point = await page.evaluate(() => {
      const map = document.querySelector('#map-target').getBoundingClientRect();
      const points = [...document.querySelectorAll('#map-target [data-work]')].filter(work =>
        !work.classList.contains('is-inactive') && !work.classList.contains('is-hidden') && !work.closest('[inert]'))
        .map(work => {
          const a = work.querySelector('[data-point-float]'); const r = a.getBoundingClientRect();
          return { id: work.dataset.workId, title: work.dataset.tooltipTitle, href: a.href, x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
      for (const item of points) {
        const tx = Math.round(item.x), ty = Math.round(item.y);
        if (tx < map.left + 8 || tx > map.right - 8 || ty < map.top + 8 || ty > map.bottom - 8) continue;
        const target = document.elementFromPoint(tx, ty);
        if (!target || target.closest('#archive-wheel,button,input,#archive-trial-controls,.trial-drawer,.contact-bar,#site-shell>header,#site-shell>footer')) continue;
        const sorted = points.map(other => ({ id: other.id, d: Math.hypot(other.x - tx, other.y - ty) })).sort((a, b) => a.d - b.d);
        if (sorted[0].id === item.id && sorted[0].d <= 21.99 && sorted[1].d - sorted[0].d > 0.35) return { ...item, tx, ty };
      }
      return null;
    });
    assert.ok(point, `${width}x${height}: reachable Point with Wheel open`);
    // First touch tap observes only; Wheel station does not move.
    await page.touchscreen.tap(point.tx, point.ty);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    const observed = await state(page);
    assert.equal(observed.detailHidden, true);
    assert.equal(observed.cardHidden, false);
    assert.ok(observed.cardClasses.includes('is-observation') && !observed.cardClasses.includes('is-wheel-card'));
    assert.equal(observed.wheelSelected, before.wheelSelected, `${width}x${height}: Point observation does not move the Wheel station`);
    assert.deepEqual(observed.provisional, [point.id]);
    // Empty background closes the observation and the Wheel (no stale card).
    await tapBackground(page);
    await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'false', null, { timeout: 3000 });
    await page.waitForTimeout(120);
    const afterBackground = await state(page);
    assert.equal(afterBackground.cardHidden, true, `${width}x${height}: background tap closes observation with no stale card`);
    assert.equal(afterBackground.detailHidden, true);
    assert.deepEqual(afterBackground.provisional, []);
    // Re-open, observe, then DETAILS opens Detail while the Wheel stays open.
    await toggle.tap();
    await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'true');
    await page.waitForTimeout(420);
    await page.touchscreen.tap(point.tx, point.ty);
    await page.locator('#point-preview').waitFor({ state: 'visible' });
    assert.equal((await state(page)).detailHidden, true, `${width}x${height}: fresh observation with Wheel open`);
    await page.locator('#point-preview [data-preview-details]').tap();
    await page.locator('#trial-detail').waitFor({ state: 'visible' });
    const detail = await state(page);
    assert.equal(detail.detailId, point.id);
    assert.equal(detail.cardHidden, true, `${width}x${height}: Detail replaces observation`);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', `${width}x${height}: opening Detail keeps the Wheel open`);
    await page.locator('#trial-detail-close').tap();
    await page.locator('#trial-detail').waitFor({ state: 'hidden' });
    await page.waitForTimeout(150);
    const closed = await state(page);
    assert.equal(closed.cardHidden, true, `${width}x${height}: closing Detail leaves no stale observation card`);
    assert.equal(closed.detailHidden, true);
    assert.deepEqual(closed.provisional, []);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', `${width}x${height}: closing Detail keeps the Wheel open`);
    await toggle.tap();
    await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'false');
    await page.waitForTimeout(300);
    assert.equal((await state(page)).cardHidden, true, `${width}x${height}: collapsing the Wheel leaves no stale card`);
    assert.deepEqual(errors, []);
    assert.deepEqual(consoleErrors, []);
    console.log(`PASS Wheel+touch interplay ${width}x${height}: observation keeps station, background closes both with no stale card, DETAILS opens Detail over open Wheel, clean close`);
  } finally {
    await run.context.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined, headless: true, chromiumSandbox: true,
    args: ['--mute-audio', '--disable-background-networking'],
  });
  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 570 }, { width: 844, height: 390 }]) {
      await suiteCore(browser, viewport);
    }
    for (const viewport of [
      { width: 390, height: 844 }, { width: 320, height: 570 }, { width: 360, height: 800 },
      { width: 844, height: 390 }, { width: 667, height: 375 },
    ]) {
      await suiteLayoutsTargets(browser, viewport);
    }
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await suiteWheelTouchInterplay(browser, viewport);
    }
    await suiteFreezeTouch(browser);
    await suiteDesktopAndHybrid(browser);
    console.log('PASS mobile-touch: all touch/layout/target/hybrid/freeze checks');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
