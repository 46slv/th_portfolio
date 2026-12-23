// Card scrollbar regression on the built /archive-rebuild/ route.
// Real Chrome + Playwright against a loopback preview; optional TH_CARD_EVIDENCE_DIR.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const url = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4282/archive-rebuild/');
assert(['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname === '/archive-rebuild/', 'private rebuild only');
const evidence = process.env.TH_CARD_EVIDENCE_DIR
  ? path.resolve(process.env.TH_CARD_EVIDENCE_DIR)
  : path.resolve('.local/card-tag-polish/cards');
assert(evidence.startsWith(path.resolve('.local') + path.sep), 'local evidence only');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9N0QAAAABJRU5ErkJggg==', 'base64');

async function boot(browser, { width, height, touch }) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: touch, hasTouch: touch,
    reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', route => {
    const target = new URL(route.request().url());
    if (target.origin === url.origin) return route.continue();
    if (target.hostname === 'img.youtube.com') return route.fulfill({ status: 200, contentType: 'image/png', body: png });
    return route.abort();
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

const measureCard = (page, selector) => page.evaluate((selector) => {
  const card = document.querySelector(selector);
  const style = getComputedStyle(card);
  const rect = card.getBoundingClientRect();
  const pseudo = getComputedStyle(card, '::-webkit-scrollbar');
  const visibleDescendants = [...card.querySelectorAll('*')].filter((node) => {
    const computed = getComputedStyle(node);
    return computed.display !== 'none' && computed.visibility !== 'hidden' && computed.opacity !== '0';
  });
  const overflowing = visibleDescendants.flatMap((node) => {
    const box = node.getBoundingClientRect();
    if (box.width <= 0 && box.height <= 0) return [];
    if (box.left >= rect.left - 0.5 && box.right <= rect.right + 0.5) return [];
    return [{ tag: node.tagName, cls: typeof node.className === 'string' ? node.className : '', id: node.id,
      left: Math.round(box.left * 100) / 100, right: Math.round(box.right * 100) / 100,
      cardLeft: Math.round(rect.left * 100) / 100, cardRight: Math.round(rect.right * 100) / 100 }];
  });
  card.scrollLeft = 40;
  const horizontalScroll = card.scrollLeft;
  card.scrollLeft = 0;
  return {
    hidden: card.hidden, rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
    scrollWidth: card.scrollWidth, clientWidth: card.clientWidth,
    scrollHeight: card.scrollHeight, clientHeight: card.clientHeight,
    overflowX: style.overflowX, overflowY: style.overflowY,
    scrollbarWidth: style.scrollbarWidth, webkitScrollbar: pseudo.display,
    horizontalScroll, overflowing,
    classes: card.className,
    title: card.querySelector('h2')?.textContent ?? '',
    tags: card.querySelector('[data-preview-tags], #trial-detail-tags')?.textContent ?? '',
    linkVisible: (() => {
      const link = card.querySelector('[data-preview-link], #trial-detail-link');
      if (!link) return null;
      const box = link.getBoundingClientRect();
      return !link.hidden && box.width > 0 && box.height > 0;
    })(),
    text: card.textContent.replace(/\s+/g, ' ').trim(),
  };
}, selector);

function assertCard(card, label, viewport) {
  assert.equal(card.hidden, false, `${label}: card is open`);
  assert.ok(card.rect.left >= -0.5 && card.rect.top >= -0.5 && card.rect.right <= viewport.width + 0.5 &&
    card.rect.bottom <= viewport.height + 0.5, `${label}: card stays inside the viewport ${JSON.stringify(card.rect)}`);
  assert.ok(card.scrollWidth <= card.clientWidth, `${label}: scrollWidth ${card.scrollWidth} <= clientWidth ${card.clientWidth}`);
  assert.ok(['hidden', 'clip'].includes(card.overflowX), `${label}: overflowX is ${card.overflowX}`);
  assert.equal(card.scrollbarWidth, 'none', `${label}: native scrollbar hidden`);
  assert.equal(card.webkitScrollbar, 'none', `${label}: webkit scrollbar display none`);
  assert.equal(card.horizontalScroll, 0, `${label}: horizontal scroll is impossible`);
  assert.deepEqual(card.overflowing, [], `${label}: no visible descendant exceeds the card width`);
}

async function focusPoint(page, id) {
  await page.evaluate(id => {
    const point = document.querySelector(`#map-target [data-work-id="${id}"] [data-point-float]`);
    const neutral = document.querySelector('[data-trial-panel="tag"]');
    // Clear the Escape suppression guard on the same Point before refocusing it.
    neutral.focus({ preventScroll: true });
    point.focus({ preventScroll: true });
  }, id);
  await page.locator('#point-preview').waitFor({ state: 'visible' });
  await page.waitForTimeout(120);
}

async function closePreview(page) {
  if (await page.evaluate(() => document.querySelector('#point-preview').hidden)) return;
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#point-preview').hidden);
}

async function closeOverlays(page) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const open = await page.evaluate(() => ({
      preview: !document.querySelector('#point-preview').hidden,
      detail: !document.querySelector('#trial-detail').hidden,
      wheel: document.querySelector('[data-wheel-toggle]')?.getAttribute('aria-expanded') === 'true',
      audio: !document.querySelector('#trial-audio').hidden,
      tag: !document.querySelector('#trial-tag').hidden,
    }));
    if (!open.preview && !open.detail && !open.wheel && !open.audio && !open.tag) return;
    if (open.wheel && !open.preview && !open.detail && !open.audio && !open.tag) {
      await page.locator('[data-wheel-toggle]').click();
    } else {
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(180);
  }
}

(async () => {
  fs.mkdirSync(evidence, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, headless: true, chromiumSandbox: true,
    args: ['--mute-audio', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
  });
  const summary = [];
  try {
    for (const [width, height, touch] of [[1440, 900, false], [1097, 887, false], [390, 844, true], [320, 570, true]]) {
      const viewport = { width, height, touch };
      const portrait = width <= 600 && height > width;
      const { context, page, errors } = await boot(browser, viewport);
      try {
        const picks = await page.evaluate(() => {
          const score = node => {
            const data = node.dataset;
            return (data.tooltipTitle || '').length * 3 + (data.tooltipTags || '').length + (data.tooltipArtist || '').length * 2;
          };
          const nodes = [...document.querySelectorAll('#map-target [data-work]:not(.is-inactive)')];
          const ranked = nodes.map(node => ({
            id: node.dataset.workId,
            title: node.dataset.tooltipTitle || '',
            artist: node.dataset.tooltipArtist || '',
            year: node.dataset.year || '',
            tags: node.dataset.tooltipTags || '',
            tagCount: (node.dataset.tags || '').split(',').filter(Boolean).length,
            href: node.querySelector('a[href]')?.href || '',
            score: score(node),
            top: node.querySelector('[data-point-float]').getBoundingClientRect().top,
            bottom: node.querySelector('[data-point-float]').getBoundingClientRect().bottom,
          }));
          ranked.sort((a, b) => b.score - a.score);
          const byTop = [...ranked].sort((a, b) => a.top - b.top);
          return {
            longest: ranked[0],
            topmost: byTop.find(item => item.top > 130) ?? byTop[0],
            bottommost: [...ranked].sort((a, b) => b.bottom - a.bottom)[0],
            allTags: [...new Set(nodes.flatMap(node => (node.dataset.tags || '').split(',').map(tag => tag.trim()).filter(Boolean)))],
          };
        });
        assert.ok(picks.longest.tagCount >= 6, `${width}: real long multi-tag work (${picks.longest.tagCount} tags)`);
        assert.ok(picks.longest.title.length >= 20, `${width}: real long title work`);
        const pick = picks.longest;
        const prefix = `card-${width}x${height}`;

        // 1. Observation card for the exact long-title/multi-tag owner case.
        await focusPoint(page, pick.id);
        let card = await measureCard(page, '#point-preview');
        assertCard(card, `${width}x${height} observation`, viewport);
        assert.ok(card.classes.includes('is-observation'), 'observation card mode');
        assert.equal(card.title, pick.title);
        assert.equal(card.tags, pick.tags);
        assert.equal(card.linkVisible, true, 'OPEN WORK link remains visible in full');
        await page.screenshot({ path: path.join(evidence, `${prefix}-observation.png`) });
        if (portrait) {
          assert.ok(card.classes.includes('is-caption'), 'portrait observation uses the caption card');
          assert.ok(card.rect.bottom <= height - 52 + 0.5 || card.classes.includes('is-portrait-above'),
            'portrait observation clears the bottom dock row');
        }

        // 2. Portrait above/below placement with long content.
        let placement = null;
        if (portrait) {
          placement = { above: null, below: null };
          const candidates = [...new Set([pick.id, picks.bottommost.id, picks.topmost.id])];
          for (const id of candidates) {
            await closePreview(page);
            await focusPoint(page, id);
            const measured = await measureCard(page, '#point-preview');
            assertCard(measured, `${width}x${height} observation placement ${id}`, viewport);
            assert.ok(measured.classes.includes('is-caption'), 'portrait observation uses the caption card');
            const anchorRect = await page.evaluate(id => {
              const r = document.querySelector(`#map-target [data-work-id="${CSS.escape(id)}"] [data-point-float]`).getBoundingClientRect();
              return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
            }, id);
            const overlap = measured.rect.left < anchorRect.right && measured.rect.right > anchorRect.left &&
              measured.rect.top < anchorRect.bottom && measured.rect.bottom > anchorRect.top;
            assert.equal(overlap, false, `${width}x${height} ${id}: portrait card does not overlap its Point anchor`);
            const gap = Math.max(anchorRect.top - measured.rect.bottom, measured.rect.top - anchorRect.bottom);
            assert.ok(gap >= 7.95, `${width}x${height} ${id}: portrait card ends >=8px clear of its Point (gap ${gap.toFixed(2)})`);
            const above = measured.classes.includes('is-portrait-above');
            if (above) assert.ok(measured.rect.top >= 0 && measured.rect.bottom <= height, 'above portrait card stays in viewport');
            else assert.ok(measured.rect.bottom <= height - 52 + 0.5, 'below portrait card clears the bottom dock');
            const key = above ? 'above' : 'below';
            if (!placement[key]) {
              placement[key] = id;
              await page.screenshot({ path: path.join(evidence, `${prefix}-observation-${key}.png`) });
            }
          }
          assert.equal(Boolean(placement.above || placement.below), true, `${width}x${height}: portrait placement exercised`);
          if (width <= 360) assert.equal(Boolean(placement.above), true, `${width}x${height}: portrait above placement exercised`);
          if (width >= 390) assert.equal(Boolean(placement.below), true, `${width}x${height}: portrait below placement exercised`);
        }
        await closePreview(page);

        // 3. Long-title / all-12-tag stress card: wrap instead of scrolling.
        await page.evaluate(({ id, allTags }) => {
          const node = document.querySelector(`#map-target [data-work-id="${id}"]`);
          node.dataset.tooltipTitle = 'A deliberately long work title that must wrap inside the card without a horizontal scrollbar (extended edition)';
          node.dataset.tooltipTags = allTags.join(' | ');
        }, { id: pick.id, allTags: picks.allTags });
        await focusPoint(page, pick.id);
        card = await measureCard(page, '#point-preview');
        assertCard(card, `${width}x${height} long stress observation`, viewport);
        assert.ok(card.text.includes('deliberately long work title'));
        assert.ok(card.text.includes(picks.allTags[picks.allTags.length - 1]));
        await page.screenshot({ path: path.join(evidence, `${prefix}-observation-stress.png`) });
        await closePreview(page);
        await page.reload();
        await page.locator('#start-overlay').click();
        await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
        await page.waitForTimeout(160);

        // 4. Detail card open (via real keyboard activation on the Point) and close.
        await focusPoint(page, pick.id);
        await page.keyboard.press('Enter');
        await page.locator('#trial-detail').waitFor({ state: 'visible' });
        await page.waitForTimeout(120);
        let detail = await measureCard(page, '#trial-detail');
        assertCard(detail, `${width}x${height} detail`, viewport);
        assert.equal(detail.title, pick.title);
        assert.equal(detail.tags, pick.tags);
        assert.equal(detail.linkVisible, true, 'detail OPEN WORK link visible');
        if (portrait) assert.ok(detail.rect.bottom <= height - 52 + 0.5, 'portrait detail clears the bottom dock');
        await page.screenshot({ path: path.join(evidence, `${prefix}-detail.png`) });
        await page.keyboard.press('Escape');
        await page.locator('#trial-detail').waitFor({ state: 'hidden' });
        await closePreview(page);
        const closedDetail = await page.evaluate(() => document.querySelector('#trial-detail').hidden);
        assert.equal(closedDetail, true, `${width}x${height}: Detail closes`);

        // 5. Wheel Card: deliberate Wheel stepping shows the shared card for the station.
        await page.locator('[data-wheel-toggle]').click();
        await page.waitForFunction(() => document.querySelector('[data-wheel-toggle]').getAttribute('aria-expanded') === 'true');
        await page.waitForTimeout(320);
        const step = page.locator('[data-wheel-step="1"]');
        const stepBack = page.locator('[data-wheel-step="-1"]');
        const forwardAvailable = await step.isVisible() && !(await step.getAttribute('aria-disabled') === 'true');
        if (forwardAvailable) await step.click(); else await stepBack.click();
        await page.locator('#point-preview.is-wheel-card').waitFor({ state: 'visible' });
        await page.waitForTimeout(150);
        const wheelCard = await measureCard(page, '#point-preview');
        assertCard(wheelCard, `${width}x${height} wheel card`, viewport);
        assert.ok(wheelCard.classes.includes('is-wheel-card'), 'Wheel Card mode');
        assert.ok(wheelCard.title.length > 0 && wheelCard.tags.length > 0, 'Wheel Card carries title and tags');
        assert.equal(wheelCard.linkVisible, true, 'Wheel Card OPEN WORK link visible');
        await page.screenshot({ path: path.join(evidence, `${prefix}-wheel-card.png`) });

        // Portrait wheel dock/rail card and the selected dock station.
        if (portrait) {
          const dock = await page.evaluate(() => {
            const rail = document.querySelector('#archive-wheel .archive-wheel__rail');
            const item = document.querySelector('#archive-wheel .archive-wheel__item.is-selected');
            const read = el => {
              const style = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              el.scrollLeft = 30;
              const scrollLeft = el.scrollLeft;
              el.scrollLeft = 0;
              return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: style.overflowX,
                scrollbarWidth: style.scrollbarWidth, webkitScrollbar: getComputedStyle(el, '::-webkit-scrollbar').display,
                scrollLeft, rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } };
            };
            return { rail: read(rail), item: read(item) };
          });
          for (const [name, dockCard] of Object.entries(dock)) {
            assert.ok(dockCard.scrollWidth <= dockCard.clientWidth, `${width}: dock ${name} has no horizontal overflow`);
            assert.ok(['hidden', 'clip'].includes(dockCard.overflowX), `${width}: dock ${name} overflowX ${dockCard.overflowX}`);
            assert.equal(dockCard.scrollbarWidth, 'none', `${width}: dock ${name} native scrollbar hidden`);
            assert.equal(dockCard.webkitScrollbar, 'none', `${width}: dock ${name} webkit scrollbar hidden`);
            assert.equal(dockCard.scrollLeft, 0, `${width}: dock ${name} cannot scroll horizontally`);
          }
          assert.ok(dock.item.rect.bottom <= height + 0.5 && dock.item.rect.top >= 0, 'dock card stays inside viewport');
        }
        await closeOverlays(page);

        // 6. Audio drawer cards also never show native horizontal scrollbars.
        await page.locator('[data-trial-panel="audio"]').click();
        await page.locator('#trial-audio').waitFor({ state: 'visible' });
        await page.waitForTimeout(160);
        const audio = await page.evaluate(() => {
          const el = document.querySelector('#trial-audio');
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const overflowing = [...el.querySelectorAll('*')].filter(node => {
            const computed = getComputedStyle(node);
            if (computed.display === 'none' || computed.visibility === 'hidden') return false;
            const box = node.getBoundingClientRect();
            return box.width > 0 && (box.left < rect.left - 0.5 || box.right > rect.right + 0.5);
          }).map(node => `${node.tagName}.${node.className}`);
          el.scrollLeft = 40;
          const scrollLeft = el.scrollLeft;
          el.scrollLeft = 0;
          return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: style.overflowX,
            scrollbarWidth: style.scrollbarWidth, webkitScrollbar: getComputedStyle(el, '::-webkit-scrollbar').display,
            scrollLeft, overflowing, rect: rect.toJSON() };
        });
        assert.ok(audio.scrollWidth <= audio.clientWidth, `${width}: audio drawer no horizontal overflow (${audio.scrollWidth}/${audio.clientWidth})`);
        assert.ok(['hidden', 'clip'].includes(audio.overflowX), `${width}: audio drawer overflowX ${audio.overflowX}`);
        assert.equal(audio.scrollbarWidth, 'none', `${width}: audio drawer native scrollbar hidden`);
        assert.equal(audio.webkitScrollbar, 'none', `${width}: audio drawer webkit scrollbar hidden`);
        assert.equal(audio.scrollLeft, 0, `${width}: audio drawer cannot scroll horizontally`);
        assert.deepEqual(audio.overflowing, [], `${width}: audio drawer children fit card width`);
        await page.screenshot({ path: path.join(evidence, `${prefix}-audio.png`) });
        await page.locator('.trial-audio-close').click();
        await page.locator('#trial-audio').waitFor({ state: 'hidden' });

        assert.deepEqual(errors, [], `${width}x${height}: no page errors`);
        summary.push({ width, height, portrait, pick: { id: pick.id, title: pick.title, tagCount: pick.tagCount },
          observation: 'ok', stress: 'ok', detail: 'ok', wheelCard: 'ok', audio: 'ok', placement });
        console.log(`PASS ${width}x${height}: observation/stress/detail/wheel-card/audio have no horizontal scrollbar or overflow${portrait ? `; above=${placement.above} below=${placement.below}` : ''}`);
      } finally {
        await context.close();
      }
    }
    fs.writeFileSync(path.join(evidence, 'card-summary.json'), JSON.stringify({ url: url.href, results: summary }, null, 2) + '\n');
    const placements = summary.filter(result => result.portrait).map(result => result.placement);
    assert.ok(placements.some(placement => placement?.above), 'portrait above placement was exercised');
    assert.ok(placements.some(placement => placement?.below), 'portrait below placement was exercised');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
