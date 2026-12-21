// Keep in sync with the archive-portrait.css media query. Shared components
// opt in only on the rebuild route, not on the legacy archive.
export function archivePortraitMedia() {
  return window.matchMedia('(max-width: 600px) and (orientation: portrait)');
}

// Bottom edge of the actual stacked HUD column content on portrait phones.
// #archive-hud itself is inset:0, and #hud-selection is dock-anchored, so the
// top readout blocks are measured instead.
export function portraitHudBottom() {
  const root = document.getElementById('archive-hud');
  if (!root) return 0;
  let bottom = 0;
  for (const id of ['hud-corpus', 'hud-mode', 'hud-filter', 'hud-signal']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.position === 'fixed') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom;
}

// Publish the measured clearance as a CSS variable so portrait panels
// (filter/audio/detail/observation) start below the HUD rather than at a
// fixed top that a keyboard hint or wrapped tag readout can grow into.
export function syncPortraitHudBottom() {
  const bottom = portraitHudBottom();
  if (bottom > 0 && document.body) {
    const value = `${Math.round(bottom * 100) / 100}px`;
    if (document.body.style.getPropertyValue('--th-hud-bottom') !== value) {
      document.body.style.setProperty('--th-hud-bottom', value);
      // Let an already-open observation card grow its clearance if the HUD
      // becomes taller after placement (e.g. the FOCUS readout or a hint).
      window.dispatchEvent(new CustomEvent('archive-hud-bottom', { detail: { bottom } }));
    }
  }
  return bottom;
}
