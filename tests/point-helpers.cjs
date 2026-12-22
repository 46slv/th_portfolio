// Shared real-input helpers for the two-step touch Point contract.
// A touch/pen-without-hover tap observes first; the same Point's second tap or
// the observation card's DETAILS action opens Detail.
const assert = require('node:assert/strict');

async function centerOf(point) {
  const box = await point.boundingBox();
  assert.ok(box, 'Point has a bounding box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function observeByTap(page, point) {
  const coords = await centerOf(point);
  await page.touchscreen.tap(coords.x, coords.y);
  await page.locator('#point-preview').waitFor({ state: 'visible' });
  return coords;
}

async function openDetailByDetailsAction(page) {
  const details = page.locator('#point-preview [data-preview-details]');
  await details.waitFor({ state: 'visible' });
  assert.equal(await details.isVisible(), true, 'touch observation exposes the DETAILS action');
  await details.tap();
  await page.locator('#trial-detail').waitFor({ state: 'visible' });
}

async function openDetailBySecondTap(page, coords) {
  await page.touchscreen.tap(coords.x, coords.y);
  await page.locator('#trial-detail').waitFor({ state: 'visible' });
}

async function tapPointToDetail(page, point, { viaDetails = false } = {}) {
  const coords = await observeByTap(page, point);
  if (viaDetails) await openDetailByDetailsAction(page);
  else await openDetailBySecondTap(page, coords);
}

module.exports = { centerOf, observeByTap, openDetailByDetailsAction, openDetailBySecondTap, tapPointToDetail };
