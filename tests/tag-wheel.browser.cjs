// Horizontal rotary Tag selector regression on built /archive-rebuild/.
// Real Chrome input (mouse, CDP touch, trusted wheel, native keyboard) only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { activateTag, rotateToTag } = require('./tag-wheel-helpers.cjs');

const url = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4282/archive-rebuild/');
assert(['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname === '/archive-rebuild/', 'private rebuild only');
const evidence = process.env.TH_TAG_EVIDENCE_DIR
  ? path.resolve(process.env.TH_TAG_EVIDENCE_DIR)
  : path.resolve('.local/card-tag-polish/tag-wheel');
assert(evidence.startsWith(path.resolve('.local') + path.sep), 'local evidence only');
const results = [];

async function settleWheel(page) {
  await page.waitForFunction(() => {
    const active = document.activeElement;
    const target = active?.dataset?.tagWheelStation
      ? active
      : document.querySelector('.tag-wheel__station.is-center');
    if (!target || !target.classList.contains('is-center')) return false;
    return Math.abs(Number(target.dataset.wheelOffset || '1')) < 0.02;
  }, null, { timeout: 4000 });
}

async function boot(browser, { width, height, touch, motion }) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: touch, hasTouch: touch,
    reducedMotion: motion, serviceWorkers: 'block',
  });
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', route => {
    const target = new URL(route.request().url());
    return target.origin === url.origin ? route.continue() : route.abort();
  });
  await context.addInitScript(() => {
    window.__tagWheelEvents = [];
    document.addEventListener('wheel', event => {
      const record = {
        trusted: event.isTrusted,
        inWheel: Boolean(event.target.closest?.('[data-tag-wheel]')),
        deltaX: event.deltaX, deltaY: event.deltaY, prevented: false,
      };
      window.__tagWheelEvents.push(record);
      setTimeout(() => { record.prevented = event.defaultPrevented; }, 0);
    }, true);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const response = await page.goto(url.href);
  assert.equal(response.status(), 200);
  await page.locator('#start-overlay').click();
  await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
  await page.waitForTimeout(180);
  return { context, page, errors };
}

const panelVisible = page => page.locator('#trial-tag').waitFor({ state: 'visible' });

async function openTagPanel(page, touch) {
  const trigger = page.locator('[data-trial-panel="tag"]');
  if (await trigger.getAttribute('aria-expanded') !== 'true') {
    if (touch) await trigger.tap(); else await trigger.click();
  }
  await panelVisible(page);
  await page.waitForFunction(() => {
    const panel = document.querySelector('#trial-tag');
    return panel.getAnimations().every(animation => animation.playState === 'finished');
  }).catch(() => {});
  await page.waitForTimeout(40);
}

async function resetAllTags(page, touch) {
  const reset = page.locator('#trial-tag [data-filter-tag="__all__"]');
  if (touch) await reset.tap(); else await reset.click();
}

async function chooseYear(page, year, touch) {
  const trigger = page.locator('[data-trial-panel="year"]');
  if (await trigger.getAttribute('aria-expanded') !== 'true') {
    if (touch) await trigger.tap(); else await trigger.click();
  }
  await page.locator('#trial-year').waitFor({ state: 'visible' });
  const option = page.locator(`[data-filter-year="${year}"]`);
  if (touch) await option.tap(); else await option.click();
  await page.waitForTimeout(80);
}

const intersects = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;

async function readGeometry(page, width) {
  return page.evaluate((width) => {
    const rect = el => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const panel = document.querySelector('#trial-tag');
    const wheel = document.querySelector('[data-tag-wheel]');
    const viewport = document.querySelector('[data-tag-wheel-viewport]');
    const center = document.querySelector('.tag-wheel__station.is-center');
    const stations = [...document.querySelectorAll('[data-tag-wheel-station]')];
    const centerRect = center.getBoundingClientRect();
    const next = stations[Number(center.dataset.tagWheelStation) + 1];
    const spacing = next && parseFloat(center.dataset.wheelOffset) < 0.5
      ? ((next.getBoundingClientRect().left + next.getBoundingClientRect().right) / 2) -
        ((centerRect.left + centerRect.right) / 2)
      : null;
    const style = el => {
      const s = getComputedStyle(el);
      return { display: s.display, overflowX: s.overflowX, scrollbarWidth: s.scrollbarWidth,
        webkitScrollbar: getComputedStyle(el, '::-webkit-scrollbar').display,
        borderTopWidth: s.borderTopWidth, borderRadius: s.borderTopLeftRadius, boxShadow: s.boxShadow,
        backgroundColor: s.backgroundColor, color: s.color };
    };
    return {
      panel: rect(panel), panelStyle: style(panel), panelScroll: [panel.scrollWidth, panel.clientWidth],
      wheel: rect(wheel), wheelStyle: style(wheel), wheelScroll: [wheel.scrollWidth, wheel.clientWidth],
      viewport: rect(viewport), viewportStyle: style(viewport), viewportScroll: [viewport.scrollWidth, viewport.clientWidth],
      center: { tag: center.dataset.filterTag, index: Number(center.dataset.tagWheelStation),
        offset: Number(center.dataset.wheelOffset), rect: rect(center), style: style(center) },
      caret: (() => {
        const caret = document.querySelector('.tag-wheel__caret');
        const r = caret.getBoundingClientRect();
        return { width: r.width, height: r.height, cx: r.left + r.width / 2,
          color: getComputedStyle(caret).backgroundColor };
      })(),
      triggerRect: rect(document.querySelector('[data-trial-panel="year"]')),
      tagTriggerRect: rect(document.querySelector('[data-trial-panel="tag"]')),
      spacing,
      pageScroll: [document.documentElement.scrollWidth, document.documentElement.clientWidth, window.scrollX],
      stations: stations.map(station => {
        const r = station.getBoundingClientRect();
        const s = getComputedStyle(station);
        const matrix = new DOMMatrix(s.transform);
        return { tag: station.dataset.filterTag, index: Number(station.dataset.tagWheelStation),
          pressed: station.getAttribute('aria-pressed'), tabIndex: station.tabIndex,
          dx: ((r.left + r.right) / 2) - ((centerRect.left + centerRect.right) / 2),
          dy: ((r.top + r.bottom) / 2) - ((centerRect.top + centerRect.bottom) / 2),
          scale: Math.hypot(matrix.a, matrix.b), opacity: Number(s.opacity), color: s.color,
          border: s.borderTopWidth, radius: s.borderTopLeftRadius, background: s.backgroundColor, shadow: s.boxShadow,
          upright: Math.abs(matrix.b) < 0.001 && Math.abs(matrix.c) < 0.001,
          wordDecoration: getComputedStyle(station.querySelector('.line-action__word')).textDecorationLine,
          markOpacity: Number(getComputedStyle(station.querySelector('.tag-wheel__mark')).opacity),
          classes: station.className };
      }),
      all: (() => {
        const all = document.querySelector('#trial-tag [data-filter-tag="__all__"]');
        const r = all.getBoundingClientRect();
        return { tag: all.dataset.filterTag, pressed: all.getAttribute('aria-pressed'), tabIndex: all.tabIndex,
          width: r.width, height: r.height, color: getComputedStyle(all).color,
          wordDecoration: getComputedStyle(all.querySelector('.line-action__word')).textDecorationLine,
          markOpacity: Number(getComputedStyle(all.querySelector('.tag-wheel__mark')).opacity) };
      })(),
    };
  }, width);
}

function assertPanelAndWheel(geo, label, width, height) {
  assert.equal(geo.panelScroll[0] <= geo.panelScroll[1], true, `${label}: panel has no horizontal overflow`);
  assert.ok(!['auto', 'scroll'].includes(geo.panelStyle.overflowX), `${label}: panel overflowX ${geo.panelStyle.overflowX}`);
  assert.equal(geo.panelStyle.scrollbarWidth, 'none', `${label}: panel hides native scrollbar`);
  assert.equal(geo.wheelScroll[0] <= geo.wheelScroll[1], true, `${label}: wheel has no horizontal overflow`);
  assert.equal(geo.viewportScroll[0] <= geo.viewportScroll[1], true, `${label}: wheel viewport has no horizontal overflow`);
  assert.ok(['clip', 'hidden'].includes(geo.viewportStyle.overflowX), `${label}: viewport overflowX ${geo.viewportStyle.overflowX}`);
  assert.equal(geo.viewportStyle.scrollbarWidth, 'none', `${label}: viewport hides native scrollbar`);
  assert.equal(geo.viewportStyle.webkitScrollbar, 'none', `${label}: viewport webkit scrollbar hidden`);
  assert.ok(geo.pageScroll[0] <= geo.pageScroll[1], `${label}: page never scrolls horizontally`);
  assert.equal(geo.pageScroll[2], 0, `${label}: page scrollX stays 0`);
  assert.ok(geo.panel.left >= 0 && geo.panel.right <= width + 0.5 && geo.panel.top >= 0 && geo.panel.bottom <= height + 0.5,
    `${label}: panel stays inside the viewport ${JSON.stringify(geo.panel)}`);
  assert.equal(intersects(geo.panel, geo.triggerRect), false, `${label}: tag panel never covers the Year trigger`);
  assert.equal(intersects(geo.panel, geo.tagTriggerRect), false, `${label}: tag panel never covers its own trigger`);
  // No box/pill/boundary enclosing the wheel.
  for (const [name, style] of [['wheel', geo.wheelStyle], ['center', geo.center.style]]) {
    assert.equal(style.borderTopWidth, '0px', `${label}: ${name} has no boundary border`);
    assert.equal(style.borderRadius, '0px', `${label}: ${name} has no rounded box`);
    assert.equal(style.boxShadow, 'none', `${label}: ${name} has no box shadow`);
    assert.equal(style.backgroundColor, 'rgba(0, 0, 0, 0)', `${label}: ${name} has no card fill`);
  }
  assert.equal(geo.caret.width <= 3 && geo.caret.height >= 3 && geo.caret.height <= 8, true, `${label}: caret is a small tick`);
  assert.ok(Math.abs(geo.caret.cx - (geo.viewport.left + geo.viewport.width / 2)) < 3, `${label}: caret marks the centre`);
  if (width <= 600 && height > width) {
    assert.equal(geo.triggerRect.bottom <= geo.panel.top + 0.5 && geo.tagTriggerRect.bottom <= geo.panel.top + 0.5, true,
      `${label}: Year and Tag triggers stay above the portrait tag panel`);
  }
}

async function dragWheel(page, touch, dx, { steps = 8, hold = 160 } = {}) {
  const box = await page.locator('[data-tag-wheel-viewport]').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      for (let index = 1; index <= steps; index++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: x + (dx * index) / steps, y, id: 1 }],
        });
      }
      await page.waitForTimeout(hold);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let index = 1; index <= steps; index++) await page.mouse.move(x + (dx * index) / steps, y);
    await page.waitForTimeout(hold);
    await page.mouse.up();
  }
}

async function wheelOver(page, deltaX, deltaY) {
  const box = await page.locator('[data-tag-wheel-viewport]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(deltaX, deltaY);
}

async function readData(page) {
  return page.evaluate(() => {
    const works = [...document.querySelectorAll('#map-target [data-work]')].map(node => ({
      id: node.dataset.workId,
      tags: (node.dataset.tags || '').split(',').map(tag => tag.trim()).filter(Boolean),
      year: node.dataset.year || '',
    }));
    const stations = [...document.querySelectorAll('[data-tag-wheel-station]')].map(node => node.dataset.filterTag);
    const years = [...document.querySelectorAll('[data-filter-year]')].map(node => node.dataset.filterYear).filter(value => value !== '__all__');
    const hud = document.querySelector('#hud-filter');
    return {
      works, stations, years,
      activeWorks: [...document.querySelectorAll('#map-target [data-work]:not(.is-inactive)')].map(node => node.dataset.workId).sort(),
      ghostWorks: [...document.querySelectorAll('#map-target [data-work].is-inactive')].map(node => ({
        id: node.dataset.workId, ghost: node.dataset.ghost, inert: node.inert,
      })),
      wheelWorks: [...document.querySelectorAll('[data-wheel-work]:not(.is-hidden)')].map(node => node.dataset.workId).sort(),
      pressedTags: [...document.querySelectorAll('[data-filter-tag][aria-pressed="true"]')].map(node => node.dataset.filterTag),
      pressedYears: [...document.querySelectorAll('[data-filter-year][aria-pressed="true"]')].map(node => node.dataset.filterYear),
      hud: { matched: hud.dataset.matched, tags: hud.dataset.tags, year: hud.dataset.year,
        tagText: document.querySelector('[data-hud-tags]')?.textContent,
        text: hud.textContent.replace(/\s+/g, ' ').trim() },
      mapEmptyVisible: !document.querySelector('#map-empty').hidden,
      mapEmptyText: document.querySelector('#map-empty').textContent.replace(/\s+/g, ' ').trim(),
      hudEmptyVisible: !document.querySelector('#hud-empty').hidden,
    };
  });
}

async function interactions(browser, config) {
  const { width, height, touch, motion } = config;
  const prefix = `tag-${width}x${height}-${motion === 'reduce' ? 'reduce' : 'motion'}`;
  const { context, page, errors } = await boot(browser, config);
  try {
    await openTagPanel(page, touch);
    let geo = await readGeometry(page, width);
    assert.equal(geo.stations.length, 12, 'all 12 tags are real stations');
    assert.equal(geo.all.tag, '__all__');
    const accessibility = await page.evaluate(() => {
      const wheel = document.querySelector('[data-tag-wheel]');
      const instructions = document.getElementById(wheel.getAttribute('aria-describedby'));
      return {
        role: wheel.getAttribute('role'),
        label: wheel.getAttribute('aria-label'),
        roleDescription: wheel.getAttribute('aria-roledescription'),
        instructions: instructions?.textContent || '',
        allRealButton: document.querySelector('#trial-tag [data-filter-tag="__all__"]').tagName,
        stationButtons: [...document.querySelectorAll('[data-tag-wheel-station]')].map(node => node.tagName),
      };
    });
    assert.equal(accessibility.role, 'group');
    assert.equal(accessibility.label, 'Tags, horizontal rotary selector');
    assert.match(accessibility.roleDescription, /rotary/i);
    assert.match(accessibility.instructions, /arrow|left|right/i);
    assert.match(accessibility.instructions, /enter|space/i);
    assert.equal(accessibility.allRealButton, 'BUTTON');
    assert.equal(accessibility.stationButtons.every(tag => tag === 'BUTTON'), true, 'every station is a real button');
    assert.equal(geo.stations.filter(station => station.pressed === 'true').length, 0);
    assert.equal(geo.all.pressed, 'true');
    assert.ok(geo.panel.width >= 280 && geo.panel.height >= 44, 'tag panel fits the filter lane');
    assertPanelAndWheel(geo, `${prefix} open`, width, height);
    assert.equal((await page.locator('#trial-tag .trial-filter-cap').innerText()).trim(), 'MULTI · OR');
    assert.equal(await page.locator('#trial-tag .trial-filter-close').isVisible(), true);
    // Initial centre: first tag, largest/brightest, neighbours recede, text upright.
    assert.equal(geo.center.tag, geo.stations[0].tag);
    const centerStation = geo.stations.find(station => station.index === geo.center.index);
    const rightNeighbour = geo.stations.find(station => station.index === geo.center.index + 1);
    assert.ok(rightNeighbour && rightNeighbour.dx > 50, 'right neighbour sits further along the drum');
    assert.ok(rightNeighbour.scale < centerStation.scale && rightNeighbour.scale >= 0.75,
      `neighbour scales down but stays readable (${rightNeighbour.scale})`);
    assert.ok(rightNeighbour.opacity < centerStation.opacity && rightNeighbour.opacity > 0.5,
      `neighbour recedes in brightness (${rightNeighbour.opacity})`);
    assert.ok(rightNeighbour.dy >= centerStation.dy && rightNeighbour.upright, 'neighbour follows the shallow arc and stays upright');
    assert.equal(geo.stations.every(station => station.upright), true, 'all station text stays upright');
    assert.equal(geo.stations.every(station => station.pressed === 'false'), true);
    assert.equal(geo.all.markOpacity > 0.5 && /underline/.test(geo.all.wordDecoration), true,
      'ALL TAGS carries the active cyan marker');
    assert.equal(geo.stations.every(station => station.markOpacity === 0), true, 'no tag shows a selected marker yet');
    const stableSize = { width: geo.panel.width, height: geo.panel.height };
    await page.screenshot({ path: path.join(evidence, `${prefix}-open.png`) });

    // Native Tab order: trigger -> ALL TAGS -> single roving centre station -> Close.
    await page.locator('[data-trial-panel="tag"]').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.filterTag), '__all__', 'Tab reaches ALL TAGS first');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.filterTag), geo.stations[0].tag, 'Tab reaches only the centered station');
    await page.keyboard.press('ArrowRight');
    await settleWheel(page);
    let state = await page.evaluate(() => ({
      focus: document.activeElement?.dataset?.filterTag,
      center: document.querySelector('.tag-wheel__station.is-center')?.dataset.filterTag,
      stops: [...document.querySelectorAll('[data-tag-wheel-station]')].filter(node => node.tabIndex === 0).map(node => node.dataset.filterTag),
      outline: getComputedStyle(document.querySelector('.tag-wheel__station.is-center')).outlineStyle,
    }));
    assert.deepEqual(state, { focus: geo.stations[1].tag, center: geo.stations[1].tag, stops: [geo.stations[1].tag], outline: 'solid' });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('trial-filter-close')), true, 'Tab leaves the wheel to Close');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.filterTag), geo.stations[1].tag, 'Shift+Tab returns to the centered station');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.filterTag), '__all__', 'Shift+Tab moves to ALL TAGS');

    // Keyboard Home/End/ArrowLeft/ArrowRight and reduced-motion immediacy.
    await page.locator('.tag-wheel__station.is-center').focus();
    await page.keyboard.press('Home');
    if (motion === 'reduce') {
      assert.equal(await page.evaluate(() => document.querySelector('.tag-wheel__station.is-center')?.dataset.filterTag), geo.stations[0].tag,
        'Reduced Motion snaps Home immediately');
    } else await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[0].tag);
    await page.keyboard.press('End');
    if (motion === 'reduce') {
      assert.equal(await page.evaluate(() => document.querySelector('.tag-wheel__station.is-center')?.dataset.filterTag), geo.stations.at(-1).tag,
        'Reduced Motion snaps End immediately');
    } else await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations.at(-1).tag);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset?.filterTag), geo.stations.at(-1).tag);
    await page.keyboard.press('ArrowLeft');
    if (motion === 'reduce') {
      assert.equal(await page.evaluate(() => document.querySelector('.tag-wheel__station.is-center')?.dataset.filterTag), geo.stations.at(-2).tag,
        'Reduced Motion snaps ArrowLeft immediately');
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('[data-tag-wheel-station]')]
        .every(node => node.getAnimations().length === 0 && getComputedStyle(node).transitionDuration === '0s')), true,
        'Reduced Motion leaves no station animation or transition');
    }
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations.at(-2).tag);
    await page.keyboard.press('ArrowRight');
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations.at(-1).tag);
    await page.keyboard.press('ArrowRight');
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations.at(-1).tag, 'ArrowRight clamps at the last station');
    geo = await readGeometry(page, width);
    assertPanelAndWheel(geo, `${prefix} rotated end`, width, height);
    assert.ok(Math.abs(geo.panel.width - stableSize.width) < 0.5 && Math.abs(geo.panel.height - stableSize.height) < 0.5,
      'panel dimensions do not jump while rotating');
    assert.equal(geo.center.tag, geo.stations.at(-1).tag);
    await page.screenshot({ path: path.join(evidence, `${prefix}-end.png`) });
    await page.keyboard.press('Home');
    await settleWheel(page);
    await page.screenshot({ path: path.join(evidence, `${prefix}-vr-converters.png`) });

    // Pointer drag / touch swipe rotates with snap and never toggles a tag.
    const activeBeforeDrag = await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag');
    geo = await readGeometry(page, width);
    const spacing = geo.spacing;
    assert.ok(spacing && spacing >= 80, `wheel spacing ${spacing}`);
    await dragWheel(page, touch, -spacing * 2);
    if (motion === 'reduce') {
      assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[2].tag,
        'Reduced Motion drag snaps immediately without inertia');
    }
    await settleWheel(page);
    const dragState = await readGeometry(page, width);
    assert.equal(dragState.stations.every(station => station.pressed === 'false'), true, 'drag rotation does not toggle a tag');
    assert.equal(dragState.center.tag, geo.stations[2].tag, `drag left snapped exactly two stations (from ${activeBeforeDrag})`);
    assert.equal(await page.evaluate(() => window.scrollX), 0, 'drag never scrolls the page horizontally');
    await dragWheel(page, touch, spacing * 2);
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[0].tag,
      'drag right snaps back two stations without toggling');

    // Mouse wheel / trackpad rotates over the wheel and consumes the scroll.
    await page.keyboard.press('Home');
    await settleWheel(page);
    await wheelOver(page, 0, 100);
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[1].tag,
      'vertical wheel rotates to the next station');
    await wheelOver(page, 100, 0);
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[2].tag,
      'horizontal wheel/trackpad rotates to the next station');
    const wheelEvents = await page.evaluate(() => window.__tagWheelEvents);
    assert.ok(wheelEvents.length >= 2);
    assert.equal(wheelEvents.every(event => event.trusted && event.inWheel && event.prevented), true,
      'trusted wheel events over the tag wheel are consumed (never page scroll)');
    assert.equal(await page.evaluate(() => document.documentElement.scrollLeft), 0);

    // Click/tap a visible neighbour toggles it, centers it, and keeps the panel open.
    await page.keyboard.press('Home');
    await settleWheel(page);
    const neighbour = page.locator(`[data-tag-wheel-station][data-filter-tag="${geo.stations[1].tag}"]`);
    if (touch) await neighbour.tap(); else await neighbour.click();
    await settleWheel(page);
    let pressed = await page.evaluate(() => [...document.querySelectorAll('[data-filter-tag][aria-pressed="true"]')].map(node => node.dataset.filterTag));
    assert.deepEqual(pressed, [geo.stations[1].tag], 'clicking a visible neighbour toggles it');
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[1].tag, 'clicking a visible tag centers it');
    assert.equal(await page.locator('#trial-tag').isVisible(), true, 'tag selection keeps the panel open');
    const centerButton = page.locator('.tag-wheel__station.is-center');
    if (touch) await centerButton.tap(); else await centerButton.click();
    await settleWheel(page);
    pressed = await page.evaluate(() => [...document.querySelectorAll('[data-filter-tag][aria-pressed="true"]')].map(node => node.dataset.filterTag));
    assert.deepEqual(pressed, ['__all__'], 'toggling the only selected tag off returns to ALL TAGS');
    await resetAllTags(page, touch);
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[0].tag, 'ALL TAGS resets the wheel to the first station');

    // Keyboard Space/Enter toggle the centered tag with selected markers.
    await page.locator('.tag-wheel__station.is-center').focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(tag => document.querySelector(`[data-filter-tag="${tag}"]`)?.getAttribute('aria-pressed') === 'true', geo.stations[0].tag);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), geo.stations[0].tag, 'Space toggles without moving the centered station');
    await page.keyboard.press('ArrowRight');
    await settleWheel(page);
    await page.keyboard.press('Enter');
    await page.waitForFunction(tag => document.querySelector(`[data-filter-tag="${tag}"]`)?.getAttribute('aria-pressed') === 'true', geo.stations[1].tag);
    let markerGeometry = await readGeometry(page, width);
    let selectedOne = markerGeometry.stations.find(station => station.tag === geo.stations[0].tag);
    let selectedTwo = markerGeometry.stations.find(station => station.tag === geo.stations[1].tag);
    assert.equal(markerGeometry.all.pressed, 'false');
    assert.ok(selectedOne.markOpacity > 0.5 && /underline/.test(selectedOne.wordDecoration),
      'selected neighbour keeps a cyan marker and underline off-center');
    assert.ok(selectedOne.opacity >= 0.55 && selectedOne.color === 'rgb(132, 217, 229)', 'off-center selected stays distinguishable in cyan');
    assert.ok(selectedTwo.markOpacity > 0.5 && /underline/.test(selectedTwo.wordDecoration), 'centered selected carries marker and underline');
    await page.keyboard.press('Space');
    await page.waitForFunction(tag => document.querySelector(`[data-filter-tag="${tag}"]`)?.getAttribute('aria-pressed') === 'false', geo.stations[1].tag);
    await resetAllTags(page, touch);
    await settleWheel(page);
    await page.keyboard.press('Escape');
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.querySelector('[data-trial-panel="tag"]') === document.activeElement), true, 'Escape closes and restores the Tag trigger focus');

    // Multi-select OR + Year AND + ghosts + empty + reset, with real works data.
    const data = await readData(page);
    const total = data.works.length;
    const tagSet = tag => new Set(data.works.filter(work => work.tags.includes(tag)).map(work => work.id));
    const union = tags => new Set(data.works.filter(work => tags.some(tag => work.tags.includes(tag))).map(work => work.id));
    const tagA = data.stations.find(tag => tagSet(tag).size > 2 && tagSet(tag).size < total);
    const tagB = data.stations.find(tag => tag !== tagA && tagSet(tag).size > 0 && data.works.some(work => work.tags.includes(tag) && !work.tags.includes(tagA)));
    assert.ok(tagA && tagB, 'real distinct tag stations for OR');
    let zero = null;
    for (const tag of data.stations) for (const year of data.years) {
      if (!data.works.some(work => work.tags.includes(tag) && work.year === year)) { zero = { tag, year }; break; }
    }
    assert.ok(zero, 'real zero-result Tag × Year pair');
    await openTagPanel(page, touch);
    await activateTag(page, tagA, touch);
    await settleWheel(page);
    let expected = tagSet(tagA);
    let snapshot = await readData(page);
    assert.deepEqual(snapshot.pressedTags, [tagA], 'one tag is pressed');
    assert.deepEqual(snapshot.activeWorks, [...expected].sort());
    assert.deepEqual(snapshot.wheelWorks, [...expected].sort());
    assert.equal(snapshot.ghostWorks.length, total - expected.size);
    assert.equal(snapshot.ghostWorks.every(ghost => ghost.ghost === 'true' && ghost.inert === true), true, 'non-matching works stay inert ghosts');
    assert.equal(snapshot.hud.matched, String(expected.size));
    assert.equal(snapshot.hud.tags, tagA);
    assert.equal(snapshot.hud.tagText, tagA);
    assert.match(snapshot.hud.text, new RegExp(`${expected.size} / ${total}`));
    const geoSelected = await readGeometry(page, width);
    const selectedStation = geoSelected.stations.find(station => station.tag === tagA);
    assert.ok(selectedStation.markOpacity > 0.5 && /underline/.test(selectedStation.wordDecoration), 'selected tag shows persistent marker');
    const selectedPanel = await page.locator('#trial-tag').boundingBox();
    assert.ok(Math.abs(selectedPanel.width - stableSize.width) < 0.5 && Math.abs(selectedPanel.height - stableSize.height) < 0.5,
      'selecting a tag does not jump the panel size');
    await page.screenshot({ path: path.join(evidence, `${prefix}-selected-one.png`) });

    await activateTag(page, tagB, touch);
    await settleWheel(page);
    expected = union([tagA, tagB]);
    snapshot = await readData(page);
    assert.deepEqual([...snapshot.pressedTags].sort(), [tagA, tagB].sort(), 'multi-select keeps both tags pressed');
    assert.deepEqual(snapshot.activeWorks, [...expected].sort(), 'multi-tag filter is OR');
    assert.deepEqual(snapshot.wheelWorks, [...expected].sort());
    assert.equal(snapshot.ghostWorks.length, total - expected.size);
    assert.equal(snapshot.hud.tags, `${tagA},${tagB}`);
    assert.equal(snapshot.hud.tagText, `${tagA} + ${tagB}`);
    assert.equal(snapshot.hud.matched, String(expected.size));
    await rotateToTag(page, data.stations[0] === tagB ? data.stations[1] : data.stations[0]);
    const multiGeo = await readGeometry(page, width);
    const offCenterSelected = multiGeo.stations.filter(station => station.pressed === 'true' && station.index !== multiGeo.center.index);
    assert.ok(offCenterSelected.length >= 1, 'at least one selected tag is off-center after rotating');
    for (const station of multiGeo.stations.filter(item => item.pressed === 'true')) {
      assert.ok(station.markOpacity > 0.5 && /underline/.test(station.wordDecoration),
        `selected station ${station.tag} keeps its marker while off-center`);
    }
    await page.screenshot({ path: path.join(evidence, `${prefix}-selected-multi.png`) });

    const year = data.works.filter(work => expected.has(work.id)).map(work => work.year)
      .find(candidate => data.works.some(work => work.tags.includes(tagA) && work.year === candidate) &&
        data.works.some(work => work.tags.includes(tagB) && work.year === candidate));
    const narrowedYear = year ?? data.works.filter(work => expected.has(work.id)).map(work => work.year)
      .find(candidate => data.works.some(work => (work.tags.includes(tagA) || work.tags.includes(tagB)) && work.year === candidate));
    assert.ok(narrowedYear, 'real Year that combines with tags');
    await chooseYear(page, narrowedYear, touch);
    expected = new Set(data.works.filter(work => (work.tags.includes(tagA) || work.tags.includes(tagB)) && work.year === narrowedYear).map(work => work.id));
    snapshot = await readData(page);
    assert.deepEqual(snapshot.activeWorks, [...expected].sort(), 'Year AND narrows the Tag OR union');
    assert.deepEqual(snapshot.wheelWorks, [...expected].sort());
    assert.deepEqual([...snapshot.pressedTags].sort(), [tagA, tagB].sort());
    assert.deepEqual(snapshot.pressedYears, [narrowedYear]);
    assert.equal(snapshot.hud.year, narrowedYear);
    assert.equal(snapshot.hud.matched, String(expected.size));
    assert.equal(snapshot.ghostWorks.length, total - expected.size);

    // Real zero-result Tag × Year empty state.
    await chooseYear(page, '__all__', touch);
    await openTagPanel(page, touch);
    await resetAllTags(page, touch);
    await settleWheel(page);
    snapshot = await readData(page);
    assert.equal(snapshot.ghostWorks.length, 0, 'ALL TAGS clears ghosts');
    await activateTag(page, zero.tag, touch);
    await settleWheel(page);
    await chooseYear(page, zero.year, touch);
    await page.waitForTimeout(220);
    await openTagPanel(page, touch);
    snapshot = await readData(page);
    assert.equal(snapshot.hud.matched, '0');
    assert.deepEqual(snapshot.activeWorks, []);
    assert.equal(snapshot.ghostWorks.length, total, 'zero result leaves every work as a ghost');
    assert.equal(snapshot.mapEmptyVisible, true);
    assert.match(snapshot.mapEmptyText, /NO WORKS MATCH/);
    assert.equal(snapshot.hudEmptyVisible, true);
    assert.match(snapshot.hud.text, /NO MATCHING WORKS/);
    assert.equal(await page.locator('.tag-wheel__station.is-center').isVisible(), true, 'empty result keeps the tag wheel usable');
    await page.screenshot({ path: path.join(evidence, `${prefix}-empty.png`) });

    // Reopen centers the first selected tag; ALL TAGS clears and resets to the first tag.
    await resetAllTags(page, touch);
    await settleWheel(page);
    await page.locator('.tag-wheel__station.is-center').focus();
    await page.keyboard.press('Home');
    await settleWheel(page);
    await activateTag(page, tagA, touch);
    await settleWheel(page);
    await page.keyboard.press('Escape');
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
    await chooseYear(page, '__all__', touch);
    await page.keyboard.press('Escape');
    await page.locator('#trial-year').waitFor({ state: 'hidden' });
    await openTagPanel(page, touch);
    await settleWheel(page);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), tagA,
      'reopening centers the first selected tag');
    await page.locator('.tag-wheel__station.is-center').focus();
    await resetAllTags(page, touch);
    await settleWheel(page);
    snapshot = await readData(page);
    assert.equal(snapshot.ghostWorks.length, 0);
    assert.equal(snapshot.activeWorks.length, total);
    assert.deepEqual(snapshot.pressedTags, ['__all__']);
    assert.equal(await page.locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), data.stations[0], 'ALL TAGS returns to the first station');
    // Close button restores focus to the trigger.
    const close = page.locator('#trial-tag .trial-filter-close');
    if (touch) await close.tap(); else await close.click();
    await page.locator('#trial-tag').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.querySelector('[data-trial-panel="tag"]') === document.activeElement), true, 'Close restores Tag trigger focus');
    assert.deepEqual(errors, [], `${prefix}: no page errors`);
    results.push({ ...config, prefix, pass: true });
    console.log(`PASS tag wheel ${prefix}: drag/swipe, wheel, arrows, Home/End, Enter/Space, click/tap, ALL TAGS, OR+Year AND, ghosts, empty, markers, no overflow`);
  } finally {
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(evidence, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, headless: true, chromiumSandbox: true,
    args: ['--mute-audio', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
  });
  try {
    for (const config of [
      { width: 1440, height: 900, touch: false, motion: 'reduce' },
      { width: 1097, height: 887, touch: false, motion: 'reduce' },
      { width: 390, height: 844, touch: true, motion: 'reduce' },
      { width: 320, height: 570, touch: true, motion: 'reduce' },
      { width: 1440, height: 900, touch: false, motion: 'no-preference' },
    ]) {
      try {
        await interactions(browser, config);
      } catch (error) {
        results.push({ ...config, pass: false, error: error.message });
        console.error(`FAIL tag wheel ${config.width}x${config.height} ${config.motion}:`, error);
        process.exitCode = 1;
      }
    }
    fs.writeFileSync(path.join(evidence, 'tag-wheel-summary.json'), JSON.stringify({ url: url.href, results }, null, 2) + '\n');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
