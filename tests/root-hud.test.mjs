import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const index = read('../src/pages/index.astro');
const alias = read('../src/pages/archive-rebuild.astro');
const legacy = read('../src/pages/archive-trial.astro');
const layout = read('../src/layouts/ArchiveHudPage.astro');

test('public root and /archive-rebuild/ both render the shared HUD A page directly', () => {
  for (const [name, source] of [['index.astro', index], ['archive-rebuild.astro', alias]]) {
    assert.match(source, /import\s+ArchiveHudPage\s+from\s+['"]\.\.\/layouts\/ArchiveHudPage\.astro['"]/, `${name} imports the shared HUD A page`);
    assert.match(source, /<ArchiveHudPage\s*\/>/, `${name} renders the shared HUD A page`);
    assert.doesNotMatch(source, /http-equiv=["']?refresh|location\.(?:replace|assign)|window\.location\s*=|Astro\.redirect/i, `${name} is not a redirect`);
    assert.doesNotMatch(source, /WorksMap\s*\/>|<StartOverlay\s*\/>/, `${name} does not render the legacy root markup`);
  }
  assert.doesNotMatch(legacy, /ArchiveHudPage/, '/archive-trial/ keeps the legacy page');
});

test('shared HUD A page carries Boot, HUD readouts, map rebuild, Wheel A and filter drawers', () => {
  for (const marker of [
    '<StartOverlay archivePreview',
    '<WorksMap externalAudioHud externalWorkPreview rebuildScope',
    '<ArchiveWheel entries={wheelEntries} centredTrial cleanTrial',
    '<HudReadouts works={works}',
    'bootArchiveNavigation()',
    'bootArchiveHud()',
    'bindArchiveStop()',
    'data-trial-panel="tag"',
    'id="trial-tag"',
    '<TagFilter tags={allTags}',
    '<YearFilter years={allYears}',
    'archive-trial archive-rebuild',
  ]) {
    assert.ok(layout.includes(marker), `shared page contains ${marker}`);
  }
  assert.doesNotMatch(layout, /http-equiv=["']?refresh|location\.(?:replace|assign)|wheel=orbit|wheel-orbit|arc-rim|orbitStationPose/i,
    'shared page has no redirect and no rejected Wheel B/arc-rim code');
});
