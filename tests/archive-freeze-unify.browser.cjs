// Unified archive freeze regression on the built /archive-rebuild/ route.
// Bottom [data-archive-stop] and Setting #play-pause-btn must invoke one full
// archive freeze. Real Chrome input + real Web Audio; optional evidence dir.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const url = new URL(process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4282/archive-rebuild/');
assert(['localhost', '127.0.0.1'].includes(url.hostname) && url.pathname === '/archive-rebuild/', 'private rebuild only');
const evidence = process.env.TH_FREEZE_EVIDENCE_DIR;

function instrument() {
  const Native = window.AudioContext;
  window.__freezeProbe = { contexts: [] };
  if (Native) {
    window.AudioContext = new Proxy(Native, {
      construct(Target, args) {
        const context = new Target(...args);
        window.__freezeProbe.contexts.push(context);
        return context;
      },
    });
  }
  const hash = selector => {
    const canvas = document.querySelector(selector);
    if (!canvas) return null;
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let value = 0;
    for (let index = 3; index < data.length; index += 4) value = Math.imul(value, 31) + data[index] | 0;
    return value;
  };
  window.__freezeSample = () => {
    const context = window.__freezeProbe.contexts[0];
    const ambient = document.querySelector('#trial-ambient');
    const button = document.querySelector('#play-pause-btn');
    const word = button?.querySelector('.line-action__word') ?? button;
    const signal = document.querySelector('#hud-signal');
    const state = document.querySelector('[data-hud-audio-state]');
    return {
      stopped: document.body.hasAttribute('data-archive-stopped'),
      archiveAudio: document.body.dataset.archiveAudio ?? null,
      hudState: state?.textContent?.trim() ?? null,
      hudSignalState: signal?.dataset.state ?? null,
      elapsed: Number(signal?.dataset.elapsed),
      bottomAria: document.querySelector('[data-archive-stop]')?.getAttribute('aria-label') ?? null,
      bottomResumeVisible: document.querySelector('[data-resume-icon]')
        ? getComputedStyle(document.querySelector('[data-resume-icon]')).display !== 'none' : null,
      settingText: word?.textContent?.trim() ?? null,
      settingDisabled: button?.disabled ?? null,
      settingAriaDisabled: button?.getAttribute('aria-disabled') ?? null,
      settingAriaBusy: button?.getAttribute('aria-busy') ?? null,
      contextState: context?.state ?? null,
      contextTime: context ? Number(context.currentTime.toFixed(3)) : null,
      meter: document.querySelector('[data-hud-meter]')?.style.transform ?? null,
      vBar: document.querySelector('#v-bar')?.style.transform ?? null,
      sceneFilter: getComputedStyle(document.querySelector('#archive-scene')).filter,
      ambientFilter: getComputedStyle(ambient).filter,
      lissajousFilter: getComputedStyle(document.querySelector('#map-lissajous')).filter,
      filtersDisabled: [...document.querySelectorAll('#trial-audio input[type="range"]')].every(input => input.disabled),
      speedDisabled: document.querySelector('#speed-fader')?.disabled ?? null,
      filterAriaDisabled: document.querySelector('[data-filter-tag]')?.getAttribute('aria-disabled') ?? null,
      pointTransform: getComputedStyle(document.querySelector('[data-point-float]')).transform,
      yearAnimations: (ambient?.getAnimations() ?? []).map(effect => [effect.playState, effect.currentTime]),
      galaxy: hash('#archive-galaxy'),
      lissajous: hash('#map-lissajous'),
      waveform: hash('#waveform-scope'),
      drawerVisible: !document.querySelector('#trial-audio')?.hidden,
    };
  };
}

const FROZEN_KEYS = [
  'stopped', 'archiveAudio', 'hudState', 'hudSignalState', 'bottomAria', 'bottomResumeVisible',
  'settingText', 'settingDisabled', 'settingAriaDisabled', 'settingAriaBusy', 'contextState',
  'elapsed', 'contextTime', 'meter', 'vBar', 'sceneFilter', 'ambientFilter', 'lissajousFilter',
  'filtersDisabled', 'speedDisabled', 'filterAriaDisabled', 'pointTransform', 'yearAnimations',
  'galaxy', 'lissajous', 'waveform', 'drawerVisible',
];
const CONTRACT_KEYS = [
  'stopped', 'archiveAudio', 'hudState', 'hudSignalState', 'bottomAria', 'bottomResumeVisible',
  'settingText', 'settingDisabled', 'settingAriaDisabled', 'meter', 'vBar', 'sceneFilter',
  'ambientFilter', 'lissajousFilter', 'filtersDisabled', 'speedDisabled', 'filterAriaDisabled',
  'contextState', 'drawerVisible',
];
const pick = (sample, keys) => Object.fromEntries(keys.map(key => [key, sample[key]]));

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
    args: ['--mute-audio', '--disable-background-networking'],
  });
  const results = [];
  try {
    for (const { width, height, touch, label } of [
      { width: 1440, height: 900, touch: false, label: '1440x900' },
      { width: 390, height: 844, touch: true, label: '390x844' },
    ]) {
      const context = await browser.newContext({
        viewport: { width, height }, isMobile: touch, hasTouch: touch,
        reducedMotion: 'no-preference', serviceWorkers: 'block',
      });
      try {
        await context.route('**/*', route => {
          const target = new URL(route.request().url());
          return target.origin === url.origin ? route.continue() : route.abort();
        });
        await context.addInitScript(instrument);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(url.href);
        assert.equal(await page.evaluate(() => window.__freezeProbe.contexts.length), 0, `${label}: no audio before gesture`);
        const press = locator => touch ? locator.tap() : locator.click();
        const sample = () => page.evaluate(() => window.__freezeSample());
        const run = { viewport: label, errors };
        results.push(run);

        const waitFrozen = async () => {
          await page.waitForFunction(() => {
            const context = window.__freezeProbe.contexts[0];
            const button = document.querySelector('#play-pause-btn');
            return document.body.hasAttribute('data-archive-stopped')
              && document.body.dataset.archiveAudio === 'stopped'
              && document.querySelector('[data-hud-audio-state]').textContent === 'STOPPED'
              && document.querySelector('#hud-signal').dataset.state === 'STOPPED'
              && document.querySelector('[data-archive-stop]').getAttribute('aria-label') === 'Resume archive'
              && button.textContent.trim() === 'Resume' && !button.disabled
              && button.getAttribute('aria-disabled') === null
              && context && context.state === 'suspended'
              && document.querySelector('[data-point-float]').getAnimations()
                .every(effect => effect.playState === 'paused' && !effect.pending && effect.startTime === null)
              && document.querySelector('[data-hud-meter]').style.transform === 'scaleX(0)'
              && document.querySelector('#v-bar').style.transform === 'scaleX(0)';
          }, null, { timeout: 8000 });
          await page.waitForTimeout(260);
        };
        const waitResumed = async () => {
          await page.waitForFunction(() => {
            const context = window.__freezeProbe.contexts[0];
            return !document.body.hasAttribute('data-archive-stopped')
              && document.body.dataset.archiveAudio === 'playing'
              && document.querySelector('[data-hud-audio-state]').textContent === 'LIVE'
              && document.querySelector('#hud-signal').dataset.state === 'LIVE'
              && document.querySelector('[data-archive-stop]').getAttribute('aria-label') === 'Stop archive'
              && document.querySelector('#play-pause-btn').textContent.trim() === 'Pause'
              && context && context.state === 'running'
              && !document.querySelector('#speed-fader').disabled;
          }, null, { timeout: 8000 });
        };
        const waitChange = async (key, from, message) => {
          await page.waitForFunction(
            ([name, value]) => window.__freezeSample()[name] !== value,
            [key, from],
            { timeout: 5000 },
          );
          const now = await sample();
          assert.notEqual(now[key], from, message);
          return now;
        };

        await press(page.locator('#start-overlay'));
        await page.waitForFunction(() => !document.body.classList.contains('is-blurred'));
        await page.waitForFunction(() => document.body.dataset.archiveAudio === 'playing', null, { timeout: 15000 });
        await page.waitForFunction(() => document.querySelector('[data-hud-audio-state]').textContent === 'LIVE', null, { timeout: 6000 });
        await page.waitForFunction(() => Number(document.querySelector('#hud-signal').dataset.elapsed) > 0.4, null, { timeout: 12000 });
        await press(page.locator('[data-trial-panel="audio"]'));
        await page.locator('#trial-audio').waitFor({ state: 'visible' });
        await page.waitForFunction(() => document.querySelector('[data-preview-audio-status]').textContent === '');

        // Wait for real motion and audio-reactive drawing before freezing.
        const initial = await sample();
        assert.equal(initial.stopped, false);
        assert.equal(initial.archiveAudio, 'playing');
        assert.equal(initial.hudState, 'LIVE');
        assert.equal(initial.bottomAria, 'Stop archive');
        assert.equal(initial.settingText, 'Pause');
        assert.equal(initial.settingDisabled, false);
        assert.equal(initial.settingAriaDisabled, null);
        assert.equal(initial.contextState, 'running');
        assert.equal(initial.filtersDisabled, false);
        await waitChange('galaxy', initial.galaxy, 'ambient galaxy moves while playing');
        const moving = await sample();
        await waitChange('lissajous', moving.lissajous, 'Lissajous redraws while playing');
        await waitChange('waveform', moving.waveform, 'waveform redraws while playing');
        await page.waitForFunction(() => {
          const match = /scaleX\(([^)]+)\)/.exec(document.querySelector('#v-bar').style.transform || '');
          return match && Number(match[1]) > 0;
        }, null, { timeout: 6000 });
        if (evidence) await page.screenshot({ path: path.join(evidence, `${label}-playing.png`) });

        // 1. Setting Pause from playing: same full-archive freeze as bottom Stop.
        await press(page.locator('#play-pause-btn'));
        await waitFrozen();
        const settingFrozen = await sample();
        assert.deepEqual(pick(settingFrozen, CONTRACT_KEYS), {
          stopped: true, archiveAudio: 'stopped', hudState: 'STOPPED', hudSignalState: 'STOPPED',
          bottomAria: 'Resume archive', bottomResumeVisible: true,
          settingText: 'Resume', settingDisabled: false, settingAriaDisabled: null,
          meter: 'scaleX(0)', vBar: 'scaleX(0)', sceneFilter: 'grayscale(1)',
          ambientFilter: settingFrozen.ambientFilter, lissajousFilter: settingFrozen.lissajousFilter,
          filtersDisabled: true, speedDisabled: true, filterAriaDisabled: 'true',
          contextState: 'suspended', drawerVisible: true,
        }, `${label}: Setting Pause freezes the whole archive`);
        assert.match(settingFrozen.ambientFilter, /brightness/, 'backdrop brightness pose is preserved on freeze');
        assert.match(settingFrozen.lissajousFilter, /brightness/, 'Lissajous backdrop pose is preserved on freeze');
        assert.ok(settingFrozen.elapsed > 0.4, `${label}: elapsed was running before freeze`);
        if (evidence) await page.screenshot({ path: path.join(evidence, `${label}-setting-stopped.png`) });
        await page.waitForTimeout(420);
        const settingFrozenLater = await sample();
        assert.deepEqual(pick(settingFrozenLater, FROZEN_KEYS), pick(settingFrozen, FROZEN_KEYS),
          `${label}: Setting freeze holds audio clock, elapsed, meter, canvases and ambient timeline`);
        run.settingFrozen = pick(settingFrozen, FROZEN_KEYS);
        run.settingFrozenStableMs = 420;

        // 2. Same control resumes: clock continues from frozen position, never resets.
        await press(page.locator('#play-pause-btn'));
        await waitResumed();
        const resumed = await sample();
        assert.equal(resumed.stopped, false);
        assert.equal(resumed.archiveAudio, 'playing');
        assert.equal(resumed.bottomAria, 'Stop archive');
        assert.equal(resumed.bottomResumeVisible, false);
        assert.equal(resumed.settingText, 'Pause');
        assert.equal(resumed.settingDisabled, false);
        assert.equal(resumed.settingAriaDisabled, null);
        assert.equal(resumed.filtersDisabled, false);
        assert.equal(resumed.filterAriaDisabled, null);
        assert.equal(resumed.contextState, 'running');
        assert.ok(resumed.elapsed >= settingFrozen.elapsed - 0.05,
          `${label}: elapsed resumes from the frozen position (${settingFrozen.elapsed} -> ${resumed.elapsed})`);
        assert.ok(resumed.elapsed <= settingFrozen.elapsed + 1.6, `${label}: resume does not jump ahead`);
        const movedResume = await waitChange('galaxy', settingFrozen.galaxy, `${label}: ambient galaxy moves after resume`);
        await waitChange('lissajous', settingFrozen.lissajous, `${label}: Lissajous moves after resume`);
        await waitChange('waveform', settingFrozen.waveform, `${label}: waveform moves after resume`);
        await page.waitForFunction(() => {
          const match = /scaleX\(([^)]+)\)/.exec(document.querySelector('#v-bar').style.transform || '');
          return match && Number(match[1]) > 0;
        }, null, { timeout: 6000 });
        await page.waitForFunction(previous => {
          const context = window.__freezeProbe.contexts[0];
          return context && context.currentTime > previous + 0.05
            && Number(document.querySelector('#hud-signal').dataset.elapsed) > previous + 0.05;
        }, settingFrozen.elapsed, { timeout: 5000 });
        const movedAfterResume = await sample();
        assert.ok(movedAfterResume.contextTime > settingFrozen.contextTime, `${label}: AudioContext clock resumed`);
        assert.ok(movedAfterResume.elapsed > settingFrozen.elapsed, `${label}: elapsed readout advances after resume`);
        assert.ok(movedResume.elapsed >= settingFrozen.elapsed, `${label}: resumed readout stays continuous`);
        if (evidence) await page.screenshot({ path: path.join(evidence, `${label}-resumed.png`) });
        run.resumed = pick(resumed, FROZEN_KEYS);

        // 3. Bottom Stop from playing -> Setting resumes; parity with Setting Pause.
        await press(page.locator('[data-archive-stop]'));
        await waitFrozen();
        const bottomFrozen = await sample();
        assert.deepEqual(pick(bottomFrozen, CONTRACT_KEYS), pick(settingFrozen, CONTRACT_KEYS),
          `${label}: bottom Stop and Setting Pause share one observable frozen state`);
        if (evidence) await page.screenshot({ path: path.join(evidence, `${label}-bottom-stopped.png`) });
        await page.waitForTimeout(360);
        assert.deepEqual(pick(await sample(), FROZEN_KEYS), pick(bottomFrozen, FROZEN_KEYS),
          `${label}: bottom freeze holds the same audio clock, canvases and ambient timeline`);
        run.bottomFrozen = pick(bottomFrozen, FROZEN_KEYS);
        await press(page.locator('#play-pause-btn'));
        await waitResumed();
        const bottomThenSetting = await sample();
        assert.equal(bottomThenSetting.settingText, 'Pause');
        assert.equal(bottomThenSetting.bottomAria, 'Stop archive');
        assert.equal(bottomThenSetting.contextState, 'running');
        assert.ok(bottomThenSetting.elapsed >= bottomFrozen.elapsed - 0.05,
          `${label}: bottom Stop -> Setting Resume continues from the frozen position (${bottomFrozen.elapsed} -> ${bottomThenSetting.elapsed})`);
        assert.ok(bottomThenSetting.elapsed <= bottomFrozen.elapsed + 1.6,
          `${label}: bottom -> Setting resume does not jump`);
        await waitChange('galaxy', bottomFrozen.galaxy, `${label}: ambient moves after bottom->Setting resume`);
        await page.waitForFunction(([clockPrevious, elapsedPrevious]) => {
          const context = window.__freezeProbe.contexts[0];
          return context && context.currentTime > clockPrevious + 0.05
            && Number(document.querySelector('#hud-signal').dataset.elapsed) > elapsedPrevious + 0.05;
        }, [bottomFrozen.contextTime, bottomFrozen.elapsed], { timeout: 5000 });
        const afterBottomResumeMove = await sample();
        assert.ok(afterBottomResumeMove.contextTime > bottomFrozen.contextTime, `${label}: context resumed after bottom->Setting`);
        assert.ok(afterBottomResumeMove.elapsed > bottomFrozen.elapsed, `${label}: elapsed advances after bottom->Setting`);
        run.bottomThenSettingResume = pick(bottomThenSetting, FROZEN_KEYS);

        // 4. Reverse: Setting pause -> bottom resume.
        await press(page.locator('#play-pause-btn'));
        await waitFrozen();
        const reverseFrozen = await sample();
        await press(page.locator('[data-archive-stop]'));
        await waitResumed();
        const reverseResumed = await sample();
        assert.equal(reverseResumed.settingText, 'Pause');
        assert.equal(reverseResumed.bottomAria, 'Stop archive');
        assert.equal(reverseResumed.contextState, 'running');
        assert.ok(reverseResumed.elapsed >= reverseFrozen.elapsed - 0.05,
          `${label}: Setting Pause -> bottom Resume continues from the frozen position`);
        assert.ok(reverseResumed.elapsed <= reverseFrozen.elapsed + 1.6,
          `${label}: Setting Pause -> bottom Resume does not jump`);
        await waitChange('galaxy', reverseFrozen.galaxy, `${label}: ambient moves after Setting->bottom resume`);
        await page.waitForFunction(previous => {
          const context = window.__freezeProbe.contexts[0];
          return context && context.currentTime > previous + 0.05;
        }, reverseFrozen.contextTime, { timeout: 5000 });
        run.reverse = { frozen: pick(reverseFrozen, CONTRACT_KEYS), resumed: pick(reverseResumed, FROZEN_KEYS) };

        // 5. Rapid alternating controls cannot leave a stale parallel state.
        await page.evaluate(() => {
          const setting = document.querySelector('#play-pause-btn');
          const bottom = document.querySelector('[data-archive-stop]');
          setting.click(); bottom.click(); setting.click(); bottom.click();
        });
        await page.waitForFunction(() => {
          const button = document.querySelector('#play-pause-btn');
          return !document.body.hasAttribute('data-archive-stopped')
            && document.body.dataset.archiveAudio === 'playing'
            && document.querySelector('[data-archive-stop]').getAttribute('aria-label') === 'Stop archive'
            && button.textContent.trim() === 'Pause' && !button.disabled
            && button.getAttribute('aria-disabled') === null;
        }, null, { timeout: 5000 });
        await waitResumed();
        assert.equal((await sample()).contextState, 'running', `${label}: four rapid toggles settle playing`);

        await page.evaluate(() => {
          const setting = document.querySelector('#play-pause-btn');
          const bottom = document.querySelector('[data-archive-stop]');
          setting.click(); bottom.click(); setting.click();
        });
        await waitFrozen();
        const rapidFrozen = await sample();
        assert.equal(rapidFrozen.stopped, true);
        assert.equal(rapidFrozen.settingText, 'Resume');
        assert.equal(rapidFrozen.bottomAria, 'Resume archive');
        assert.equal(rapidFrozen.contextState, 'suspended');
        await page.waitForTimeout(360);
        assert.deepEqual(pick(await sample(), FROZEN_KEYS), pick(rapidFrozen, FROZEN_KEYS),
          `${label}: rapid alternating controls still hold one frozen archive`);
        await press(page.locator('[data-archive-stop]'));
        await waitResumed();
        assert.equal((await sample()).contextState, 'running', `${label}: resume after rapid odd toggles restores running state`);
        run.rapid = { frozen: pick(rapidFrozen, CONTRACT_KEYS), resumedState: 'running' };

        // 6. Setting Pause also holds an in-flight year-travel animation.
        await page.evaluate(() => {
          const years = [...document.querySelectorAll('#trial-year [data-filter-year]:not([data-filter-year="__all__"])')];
          years[0].click();
          years[1].click();
        });
        await page.waitForFunction(() => document.querySelector('#trial-ambient').getAnimations().some(effect =>
          effect.playState === 'running' && Number(effect.currentTime) > 30), null, { timeout: 3000 });
        // The filter write closes the audio drawer, so freeze through the same
        // Setting toggle without reopening it; real clicks cover it elsewhere.
        await page.evaluate(() => document.querySelector('#play-pause-btn').click());
        await waitFrozen();
        await page.waitForFunction(() => {
          const animations = document.querySelector('#trial-ambient').getAnimations();
          return animations.some(effect => effect.playState === 'paused');
        }, null, { timeout: 3000 });
        const yearHeld = await page.evaluate(() => document.querySelector('#trial-ambient')
          .getAnimations().map(effect => [effect.playState, effect.currentTime]));
        assert.ok(yearHeld.some(([state, time]) => state === 'paused' && Number(time) > 0),
          `${label}: year travel is paused mid-animation`);
        await page.waitForTimeout(320);
        assert.deepEqual(await page.evaluate(() => document.querySelector('#trial-ambient')
          .getAnimations().map(effect => [effect.playState, effect.currentTime])), yearHeld,
        `${label}: year travel stays held while Setting freeze is active`);
        run.yearTravel = yearHeld;
        await press(page.locator('[data-archive-stop]'));
        await waitResumed();
        await page.evaluate(() => {
          document.querySelector('#trial-year [data-filter-year="__all__"]')?.click();
        });

        assert.deepEqual(errors, []);
        console.log(`PASS ${label}: Setting Pause = bottom Stop full archive freeze (parity, resume, cross controls, rapid toggles)`);
      } finally {
        await context.close();
      }
    }

    // Legacy /archive-trial/ keeps its audio-only Pause (no archive freeze).
    const legacyContext = await browser.newContext({
      viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
    });
    try {
      const legacyUrl = new URL('/archive-trial/', url);
      await legacyContext.route('**/*', route => {
        const target = new URL(route.request().url());
        return target.origin === legacyUrl.origin ? route.continue() : route.abort();
      });
      await legacyContext.addInitScript(instrument);
      const legacyPage = await legacyContext.newPage();
      const legacyErrors = [];
      legacyPage.on('pageerror', error => legacyErrors.push(error.message));
      await legacyPage.goto(legacyUrl.href);
      await legacyPage.locator('#start-overlay').click();
      await legacyPage.waitForFunction(() => {
        const button = document.querySelector('#play-pause-btn');
        return button && button.textContent.trim() === 'Pause Transmission';
      }, null, { timeout: 15000 });
      await legacyPage.locator('[data-trial-panel="audio"]').click();
      await legacyPage.locator('#play-pause-btn').click();
      await legacyPage.waitForFunction(() => {
        const context = window.__freezeProbe.contexts[0];
        return document.querySelector('#play-pause-btn').textContent.trim() === 'Resume Transmission'
          && context && context.state === 'suspended';
      }, null, { timeout: 5000 });
      const legacyPaused = await legacyPage.evaluate(() => ({
        stopped: document.body.hasAttribute('data-archive-stopped'),
        archiveAudio: document.body.dataset.archiveAudio ?? null,
        button: document.querySelector('#play-pause-btn').textContent.trim(),
        contextState: window.__freezeProbe.contexts[0].state,
      }));
      assert.deepEqual(legacyPaused, {
        stopped: false, archiveAudio: null, button: 'Resume Transmission', contextState: 'suspended',
      }, '/archive-trial/ keeps audio-only Pause instead of the rebuild freeze');
      await legacyPage.locator('#play-pause-btn').click();
      await legacyPage.waitForFunction(() => {
        const context = window.__freezeProbe.contexts[0];
        return document.querySelector('#play-pause-btn').textContent.trim() === 'Pause Transmission'
          && context && context.state === 'running';
      }, null, { timeout: 5000 });
      assert.deepEqual(legacyErrors, []);
      results.push({ viewport: 'legacy-archive-trial', errors: [], legacyPaused });
      console.log('PASS legacy /archive-trial/: audio-only Pause/Resume untouched (no archive freeze)');
    } finally {
      await legacyContext.close();
    }

    if (evidence) {
      fs.mkdirSync(evidence, { recursive: true });
      fs.writeFileSync(path.join(evidence, 'summary.json'), JSON.stringify({
        chrome: browser.version(), url: url.href, results,
      }, null, 2));
    }
    console.log(JSON.stringify(results.map(result => ({ viewport: result.viewport, errors: result.errors.length })), null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
