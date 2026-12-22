// Optional rendered regression: run after the offline build with PLAYWRIGHT_CORE and CHROME_PATH set.
// Only this process's loopback server and isolated browser context are used.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_CORE);
const root = path.resolve(process.env.TH_DIST || 'dist');
const entry = fs.readFileSync(path.join(root, 'archive-rebuild/index.html'));
const digest = createHash('sha256').update(entry).digest('hex');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  if (!/^\/(?:archive-rebuild\/(?:index\.html)?|_astro\/[\w.@-]+\.(?:js|css)|favicon\.(?:ico|svg)|SITE_th\.mp3)$/.test(name)) {
    res.writeHead(404).end(); return;
  }
  const file = path.join(root, name === '/archive-rebuild/' ? 'archive-rebuild/index.html' : name.slice(1));
  if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/archive-rebuild/`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, chromiumSandbox: true,
      args: ['--no-proxy-server', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    for (const [width, height] of [[1264, 1254], [1280, 1000], [1440, 900], [390, 650], [320, 570], [844, 390]]) {
      const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce' });
      await context.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
      await context.routeWebSocket('**/*', route => route.close());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const response = await page.goto(url);
      assert.equal(response.status(), 200);
      assert.equal(createHash('sha256').update(await response.body()).digest('hex'), digest);
      await page.locator('#start-overlay').click();
      await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
      const disclosure = kind => page.locator(`[data-trial-panel="${kind}"]`);
      const options = kind => page.locator(`#trial-${kind}`);
      const choose = (kind, value) => options(kind).locator(`[data-filter-${kind}=${JSON.stringify(value)}]`);
      const escape = async kind => {
        await page.keyboard.press('Escape');
        await options(kind).waitFor({ state:'hidden' });
        assert(await disclosure(kind).evaluate(el=>document.activeElement===el));
      };
      const tagBox = await disclosure('tag').boundingBox(), yearBox = await disclosure('year').boundingBox();
      assert.equal(tagBox.x, yearBox.x);
      assert(tagBox.height>=44 && yearBox.height>=44 && yearBox.y>=tagBox.y+tagBox.height);
      const tag = await options('tag').locator('[data-filter-tag]').last().getAttribute('data-filter-tag');
      const year = await options('year').locator('[data-filter-year]').nth(1).getAttribute('data-filter-year');
      await disclosure('tag').click();
      const tagWheel = await options('tag').evaluate(el => {
        const wheel = el.querySelector('[data-tag-wheel]');
        const viewport = el.querySelector('[data-tag-wheel-viewport]');
        const center = el.querySelector('.tag-wheel__station.is-center');
        return {
          wheel: Boolean(wheel), center: center?.dataset.filterTag,
          panelOverflow: el.querySelector('[data-filter-options]').scrollWidth <= el.querySelector('[data-filter-options]').clientWidth,
          wheelOverflow: wheel.scrollWidth <= wheel.clientWidth && viewport.scrollWidth <= viewport.clientWidth,
          scrollbar: getComputedStyle(viewport).overflowX,
          stations: el.querySelectorAll('[data-tag-wheel-station]').length,
          tabStops: [...el.querySelectorAll('[data-filter-tag]')].filter(b => b.tabIndex === 0).map(b => b.dataset.filterTag),
        };
      });
      const firstStation = await options('tag').locator('[data-tag-wheel-station]').first().getAttribute('data-filter-tag');
      assert.deepEqual(tagWheel, { wheel: true, center: firstStation, panelOverflow: true, wheelOverflow: true,
        scrollbar: 'clip', stations: 12, tabStops: ['__all__', firstStation] });
      await options('tag').locator('.tag-wheel__station.is-center').focus();
      await page.keyboard.press('End');
      assert.equal(await options('tag').locator('.tag-wheel__station.is-center').getAttribute('data-filter-tag'), 'strings_arr');
      assert(await options('year').isHidden());
      await choose('tag', tag).click();
      await disclosure('year').click();
      assert(await options('tag').isHidden());
      await choose('year', year).click();
      assert.equal(await choose('tag',tag).getAttribute('aria-pressed'),'true');
      assert.equal(await choose('year',year).getAttribute('aria-pressed'),'true');
      await escape('year');
      assert.equal(await disclosure('tag').getAttribute('aria-label'),`Tag: ${tag}`);
      assert.equal(await disclosure('year').getAttribute('aria-label'),`Year: ${year}`);
      await disclosure('tag').click();
      await choose('tag','__all__').click();
      await options('tag').getByRole('button',{name:'Close Tag filter'}).click();
      assert(await disclosure('tag').evaluate(el=>document.activeElement===el));
      assert.equal(await disclosure('year').getAttribute('aria-label'),`Year: ${year}`);
      await disclosure('year').click(); await choose('year','__all__').click(); await escape('year');
      assert.equal(await disclosure('year').getAttribute('aria-label'),null);

      const toggle = page.locator('[data-wheel-toggle]');
      const selected = page.locator('[data-wheel-work].is-selected:visible');
      const outline = () => toggle.evaluate(el=>getComputedStyle(el).outlineStyle);
      const wheel = page.locator('#archive-wheel'), graph = page.locator('#map-target');
      const readWorld = () => page.evaluate(() => {
        const read = sel => {
          const el = document.querySelector(sel), s = getComputedStyle(el), r = el.getBoundingClientRect();
          return {box:[r.x,r.y,r.width,r.height],translate:s.translate,scale:s.scale,transform:s.transform};
        };
        return {map:read('#map-target'),ambient:read('#trial-ambient'),lissajous:read('#map-lissajous'),galaxy:read('#archive-galaxy')};
      });
      const idleWorld = await readWorld();
      const idleGraph = await graph.boundingBox();
      await toggle.click(); assert.equal(await outline(),'none');
      const a = await wheel.boundingBox(), g = await graph.boundingBox();
      const openWorld = await readWorld();
      const unit = v => !v || v === 'none' || Math.abs(parseFloat(v) - 1) < .001;
      const zero = v => !v || v === 'none' || /^0(?:px)?(?:\s+0(?:px)?)?$/.test(v.trim());
      const boxDelta = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
      for (const key of ['map', 'ambient', 'lissajous', 'galaxy']) {
        assert.ok(boxDelta(idleWorld[key].box, openWorld[key].box) < .5,
          `open Wheel leaves ${key} completely static (no move or scale)`);
        assert.ok(zero(openWorld[key].translate), `${key} translate stays zero (${openWorld[key].translate})`);
        assert.ok(unit(openWorld[key].scale), `${key} scale stays 1 (${openWorld[key].scale})`);
      }
      assert.equal(openWorld.lissajous.transform, idleWorld.lissajous.transform, 'lissajous centre transform stays fixed');
      assert.ok(Math.abs(g.x+g.width/2-(idleGraph.x+idleGraph.width/2))<.5 && Math.abs(g.x+g.width/2-width/2)<.5,
        'open Wheel keeps the Graph centred without a sideways pan');
      const portrait = width<=600 && height>width;
      if (portrait) assert.ok(g.y+g.height<=a.y+.5, 'portrait dock and graph lanes are separate');
      const mapCount = await page.locator('#map-target [data-work]').count();
      assert.ok(mapCount > 0);
      assert.equal(await page.locator('[data-wheel-work]').count(), mapCount, 'every real work has a Wheel entry');
      const id = await selected.getAttribute('data-work-id');
      await selected.click();
      const detail = page.locator('#trial-detail'), box = await detail.boundingBox();
      assert.equal(await detail.getAttribute('data-work-id'),id);
      assert(portrait ? box.y+box.height<=a.y-.5 : box.x+box.width<=a.x-.5, 'Detail and Wheel do not overlap');
      assert(await toggle.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}));
      await page.locator('[data-archive-stop]').click();
      assert.equal(await detail.getAttribute('data-work-id'),id);
      await page.locator('[data-archive-stop]').click();
      assert.equal(await detail.getAttribute('data-work-id'),id);
      await page.locator('#trial-detail-close').click();
      await toggle.click(); assert.equal(await outline(),'none');
      await page.keyboard.press('Shift+Tab');
      // A Point reached by reverse Tab opens the interactive card; dismiss it
      // before continuing forward to the closed Wheel trigger.
      if (await page.locator('#point-preview').isVisible()) await page.keyboard.press('Escape');
      await page.keyboard.press('Tab');
      assert(await toggle.evaluate(el=>document.activeElement===el && getComputedStyle(el.querySelector('.archive-wheel__quiet-open')).textDecorationLine.includes('underline')));
      assert.equal(await outline(),'none','Keyboard marks the word, not a rectangle');
      assert.deepEqual(errors, []);
      console.log(`${width}x${height}: independent AND filters/reset/focus; Wheel/Graph/Detail/Stop hit lanes and compact focus`);
      await context.close();
    }
    console.log(`Frozen offline build SHA256 ${digest}`);
  } finally {
    try { if (browser) await browser.close(); }
    finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
