// Shared real-input helpers for the rotary Tag selector in browser suites.
// Rotation uses native keyboard events on the wheel's visible roving station;
// activation still clicks/taps the centered real button (or the fixed All Tags reset).
const assert = require('node:assert/strict');

async function rotateToTag(page, tag) {
  const info = await page.locator('[data-tag-wheel-station]').evaluateAll((nodes, wanted) => {
    const index = nodes.findIndex(node => node.dataset.filterTag === wanted);
    return { index, count: nodes.length };
  }, tag);
  assert.ok(info.index >= 0, `tag station "${tag}" exists on the wheel`);
  const inside = await page.evaluate(() => Boolean(document.activeElement?.closest?.('[data-tag-wheel]')));
  if (!inside) await page.locator('[data-tag-wheel-station][tabindex="0"]').focus();
  await page.keyboard.press('Home');
  for (let index = 0; index < info.index; index++) await page.keyboard.press('ArrowRight');
  await page.waitForFunction((wanted) => {
    const center = document.querySelector('.tag-wheel__station.is-center');
    const active = document.activeElement;
    const offset = Number(center?.dataset.wheelOffset ?? '1');
    return center?.dataset.filterTag === wanted && active?.dataset?.filterTag === wanted && Math.abs(offset) < 0.02;
  }, tag, { timeout: 4000 });
}

async function activateTag(page, tag, touch = false) {
  if (tag === '__all__') {
    const reset = page.locator('[data-filter-tag="__all__"]').first();
    if (touch) await reset.tap();
    else await reset.click();
    return;
  }
  await rotateToTag(page, tag);
  const center = page.locator('.tag-wheel__station.is-center');
  if (touch) await center.tap();
  else await center.click();
}

module.exports = { activateTag, rotateToTag };
