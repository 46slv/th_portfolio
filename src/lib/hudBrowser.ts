import { getTags, getYear } from './filterStore';
import { getSelectedWork, subscribe } from './workSelectionStore';
import {
  audioStateLabel,
  corpusSummary,
  filterSummary,
  formatClock,
  modeReadout,
  selectionReadout,
  type HudWork,
} from './archiveHud';
import { getAudioReadout, getMeterLevel } from './audio/audioEngine';
import { archiveClock } from './archiveClock';
import { syncPortraitHudBottom } from './archivePortrait';

// Page-scoped HUD adapter. All readout values are derived from rendered work
// metadata, the real selection store, the Wheel DOM and the audio engine.
export function bootArchiveHud() {
  const root = document.getElementById('archive-hud');
  if (!root) return;
  const text = (selector: string) => root.querySelector<HTMLElement>(selector);
  const corpusEl = text('#hud-corpus');
  const filterEl = text('#hud-filter');
  const selectionEl = text('#hud-selection');
  const signalEl = text('#hud-signal');
  const modeEl = text('#hud-mode');
  const hintEl = text('#hud-hint');
  const totalEl = text('[data-hud-total]');
  const rangeEl = text('[data-hud-year-range]');
  const tagCountEl = text('[data-hud-tag-count]');
  const yearsEl = text('[data-hud-years]');
  const tagsEl = text('[data-hud-tags]');
  const yearEl = text('[data-hud-year]');
  const matchesEl = text('[data-hud-matches]');
  const filterTotalEl = text('[data-hud-filter-total]');
  const emptyEl = text('#hud-empty');
  const mapEmpty = document.getElementById('map-empty');
  const selTitle = text('[data-hud-sel-title]');
  const selMeta = text('[data-hud-sel-meta]');
  const selCoord = text('[data-hud-sel-coord]');
  const selLink = text('[data-hud-sel-link]');
  const audioStateEl = text('[data-hud-audio-state]');
  const audioTimeEl = text('[data-hud-audio-time]');
  const mobileAudioStateEl = document.querySelector<HTMLElement>('[data-mobile-archive-audio-state]');
  const mobileAudioTimeEl = document.querySelector<HTMLElement>('[data-mobile-archive-audio-time]');
  const meterEl = text('[data-hud-meter]');
  const modeLabelEl = text('[data-hud-mode]');
  const positionEl = text('[data-hud-position]');

  const wheel = document.getElementById('archive-wheel');
  const detail = document.getElementById('trial-detail');
  const tagPanel = document.getElementById('trial-tag');
  const yearPanel = document.getElementById('trial-year');
  const scene = document.getElementById('archive-scene');

  function collectWorks(): HudWork[] {
    return Array.from(document.querySelectorAll<HTMLElement>('#map-target [data-work][data-work-id]')).map(node => ({
      id: node.dataset.workId,
      title: node.dataset.tooltipTitle,
      artist: node.dataset.tooltipArtist,
      year: node.dataset.year,
      tags: (node.dataset.tags || '').split(',').map(tag => tag.trim()).filter(Boolean),
      x: Number(node.dataset.x),
      y: Number(node.dataset.y),
      url: node.querySelector<HTMLAnchorElement>('a[href]')?.href ?? '',
    }));
  }

  let allWorks = collectWorks();
  const setText = (el: HTMLElement | null, value: string) => {
    if (el && el.textContent !== value) el.textContent = value;
  };

  function updateCorpus() {
    const summary = corpusSummary(allWorks);
    setText(totalEl, String(summary.total));
    setText(rangeEl, summary.yearRange);
    setText(tagCountEl, String(summary.tagCount));
    setText(yearsEl, summary.years.map(item => `${item.year}:${item.count}`).join(' '));
    if (corpusEl) {
      corpusEl.dataset.total = String(summary.total);
      corpusEl.dataset.yearRange = summary.yearRange;
      corpusEl.dataset.tagCount = String(summary.tagCount);
      corpusEl.dataset.yearCounts = summary.years.map(item => `${item.year}:${item.count}`).join(' ');
    }
  }

  function syncFilterClearance() {
    if (!filterEl) return;
    const height = filterEl.getBoundingClientRect().height;
    if (height > 0) {
      const value = `${Math.round(height * 100) / 100}px`;
      root.style.setProperty('--hud-filter-height', value);
      // Short-landscape drawers sit above the bottom filter/footer lane; share
      // the measured readout height so a wrapped filter keeps that lane clear.
      document.body.style.setProperty('--hud-filter-height', value);
    }
  }

  const portraitMedia = window.matchMedia('(max-width: 600px) and (orientation: portrait)');
  // The portrait panels and above-placement observation derive their top edge
  // from the measured HUD column bottom so a wrapped filter or keyboard hint
  // can never grow into them.
  function refreshHudBottom() {
    if (portraitMedia.matches) syncPortraitHudBottom();
    else document.body.style.removeProperty('--th-hud-bottom');
  }

  function updateFilter() {
    const tags = getTags();
    const year = getYear();
    const summary = filterSummary(allWorks, tags, year);
    setText(tagsEl, summary.tagLabel);
    if (tagsEl) tagsEl.title = summary.tagLabel;
    setText(yearEl, summary.yearLabel);
    setText(matchesEl, String(summary.matched));
    setText(filterTotalEl, String(summary.total));
    const empty = summary.matched === 0;
    if (emptyEl) emptyEl.hidden = !empty;
    if (mapEmpty) mapEmpty.hidden = !empty;
    if (filterEl) {
      filterEl.classList.toggle('is-empty', empty);
      filterEl.dataset.tags = tags.join(',');
      filterEl.dataset.year = year ?? '';
      filterEl.dataset.matched = String(summary.matched);
      filterEl.dataset.total = String(summary.total);
      filterEl.classList.toggle('is-all', summary.allTags && summary.allYears);
    }
    // Bounds the desktop selection readout above the wrapped filter height.
    syncFilterClearance();
    refreshHudBottom();
  }

  let observationId: string | null = null;
  function updateSelection() {
    const selected = getSelectedWork();
    const id = observationId ?? selected;
    const work = id ? allWorks.find(item => item.id === id) : null;
    const readout = selectionReadout(work ?? null);
    setText(selTitle, readout.title);
    setText(selMeta, `YEAR ${readout.year} · TAGS ${readout.tags}`);
    setText(selCoord, readout.coordinate);
    setText(selLink, readout.link);
    if (selectionEl) {
      selectionEl.dataset.workId = work?.id ?? '';
      selectionEl.dataset.source = observationId ? 'observation' : work ? 'selected' : 'none';
      selectionEl.dataset.linkKind = readout.link;
      selectionEl.dataset.coordinate = readout.coordinate;
      selectionEl.classList.toggle('is-active', Boolean(work));
    }
  }

  function updateMode() {
    const wheelOpen = Boolean(wheel && !wheel.classList.contains('is-collapsed'));
    const detailOpen = Boolean(detail && !detail.hidden);
    const filterOpen = [tagPanel, yearPanel].some(panel => Boolean(panel && !panel.hidden));
    const wheelItems = wheel
      ? Array.from(wheel.querySelectorAll<HTMLElement>('[data-wheel-work]')).filter(item => !item.classList.contains('is-hidden'))
      : [];
    const selectedWheel = wheelItems.findIndex(item => item.classList.contains('is-selected'));
    const available = Array.from(document.querySelectorAll<HTMLElement>('#map-target [data-work][data-work-id]'))
      .filter(node => !node.classList.contains('is-inactive') && !node.classList.contains('is-hidden'));
    const active = document.activeElement instanceof Element
      ? document.activeElement.closest<HTMLElement>('#map-target [data-work]')
      : null;
    const focusIndex = active ? available.indexOf(active) + 1 : 0;
    const readout = modeReadout({
      detailOpen,
      filterOpen,
      wheelOpen,
      wheelIndex: selectedWheel >= 0 ? selectedWheel + 1 : 0,
      visibleCount: wheelItems.length,
      focusIndex,
      focusCount: available.length,
    });
    setText(modeLabelEl, readout.mode);
    setText(positionEl, readout.position);
    if (modeEl) {
      modeEl.dataset.mode = readout.mode;
      modeEl.dataset.wheelOpen = String(wheelOpen);
      modeEl.dataset.wheelIndex = String(selectedWheel >= 0 ? selectedWheel + 1 : 0);
      modeEl.dataset.wheelCount = String(wheelItems.length);
      modeEl.dataset.focusIndex = String(focusIndex);
      modeEl.dataset.focusCount = String(available.length);
    }
  }

  // Audio readout: real state, real buffer clock and real analyser level.
  let meterFrame = 0;
  let lastMeterAt = 0;
  function setMeter(value: number) {
    if (!meterEl) return;
    const scale = Math.round(Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100) / 100;
    meterEl.style.transform = `scaleX(${scale})`;
  }
  function meterTick(timestamp: number) {
    meterFrame = 0;
    if (document.hidden) return;
    const readout = getAudioReadout();
    if (!readout.playing || archiveClock.stopped) { setMeter(0); return; }
    if (timestamp - lastMeterAt >= 40) {
      lastMeterAt = timestamp;
      setMeter(getMeterLevel());
    }
    meterFrame = requestAnimationFrame(meterTick);
  }
  function updateAudio() {
    if (document.hidden) return;
    const readout = getAudioReadout();
    const status = document.body.dataset.archiveAudio ?? '';
    const label = audioStateLabel({
      stopped: archiveClock.stopped,
      available: readout.available,
      playing: readout.playing,
      muted: readout.muted,
      starting: status === 'starting',
      failed: status === 'retry',
    });
    setText(audioStateEl, label);
    setText(mobileAudioStateEl, label);
    if (audioStateEl) audioStateEl.dataset.state = label;
    if (signalEl) {
      signalEl.dataset.state = label;
      signalEl.dataset.elapsed = readout.elapsed.toFixed(2);
      signalEl.dataset.duration = readout.duration.toFixed(2);
    }
    setText(audioTimeEl, `${formatClock(readout.elapsed)} / ${formatClock(readout.duration)}`);
    setText(mobileAudioTimeEl, audioTimeEl?.textContent ?? '00:00 / 00:00');
    if (readout.playing && !archiveClock.stopped) {
      if (!meterFrame && !document.hidden) meterFrame = requestAnimationFrame(meterTick);
    } else {
      if (meterFrame) { cancelAnimationFrame(meterFrame); meterFrame = 0; }
      setMeter(0);
    }
  }

  // Coalesce DOM-observation bursts (Wheel browsing, filter updates) to one rAF.
  let syncFrame = 0;
  function scheduleSync() {
    if (syncFrame) return;
    syncFrame = requestAnimationFrame(() => {
      syncFrame = 0;
      updateSelection();
      updateMode();
    });
  }

  // Keyboard hints appear only while the visitor is operating by keyboard.
  let hintTimer = 0;
  const hints: Record<string, string> = {
    Tab: 'TAB FOCUS · ENTER OPEN · ESC CLOSE',
    ArrowUp: 'ARROWS STEP', ArrowDown: 'ARROWS STEP', ArrowLeft: 'ARROWS STEP', ArrowRight: 'ARROWS STEP',
    Enter: 'ENTER OPEN', Escape: 'ESC CLOSE',
  };
  document.addEventListener('keydown', event => {
    if (!hintEl || document.body.classList.contains('is-blurred')) return;
    const message = hints[event.key];
    if (!message) return;
    hintEl.textContent = message;
    hintEl.hidden = false;
    refreshHudBottom();
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => { hintEl.hidden = true; }, 2200);
  });
  document.addEventListener('pointerdown', () => { if (hintEl) hintEl.hidden = true; }, true);

  window.addEventListener('work-filters-applied', () => {
    allWorks = collectWorks();
    updateCorpus();
    updateFilter();
    scheduleSync();
  });
  window.addEventListener('archive-hud-work', event => {
    const detailValue = (event as CustomEvent<{ workId?: string | null; active?: boolean }>).detail;
    if (detailValue?.active) observationId = detailValue.workId ?? null;
    else observationId = null;
    // Keep the observation readout in the same task as the card show/hide so
    // leaving a Point never exposes a stale source for a frame.
    updateSelection();
    updateMode();
  });
  subscribe(() => scheduleSync());
  if (scene) {
    new MutationObserver(scheduleSync).observe(scene, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'hidden'],
    });
  }
  document.addEventListener('focusin', scheduleSync);
  document.addEventListener('focusout', scheduleSync);

  updateCorpus();
  updateFilter();
  updateSelection();
  updateMode();
  updateAudio();
  queueMicrotask(() => { syncFilterClearance(); refreshHudBottom(); });
  if (typeof ResizeObserver === 'function') {
    const clearanceObserver = new ResizeObserver(() => { syncFilterClearance(); refreshHudBottom(); });
    if (filterEl) clearanceObserver.observe(filterEl);
    for (const block of ['#hud-corpus', '#hud-mode', '#hud-filter', '#hud-signal']) {
      const el = root.querySelector<HTMLElement>(block);
      if (el) clearanceObserver.observe(el);
    }
    if (hintEl) clearanceObserver.observe(hintEl);
  }
  new MutationObserver(refreshHudBottom).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
  window.addEventListener('resize', () => { syncFilterClearance(); refreshHudBottom(); });
  portraitMedia.addEventListener('change', refreshHudBottom);
  window.setInterval(updateAudio, 200);
  document.addEventListener('visibilitychange', updateAudio);
}
