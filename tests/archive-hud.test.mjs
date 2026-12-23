import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const load = async path => {
  const source = stripTypeScriptTypes(readFileSync(new URL(path, import.meta.url), 'utf8'));
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
};
const hud = await load('../src/lib/archiveHud.ts');
const geometry = await load('../src/components/works/wheelGeometry.ts');

test('link kind is derived from real URLs, not labels', () => {
  assert.equal(hud.linkKind('https://www.youtube.com/watch?v=abc'), 'YOUTUBE');
  assert.equal(hud.linkKind('https://youtu.be/abc'), 'YOUTUBE');
  assert.equal(hud.linkKind('https://booth.pm/ja/items/1'), 'BOOTH');
  assert.equal(hud.linkKind('https://soundcloud.com/a/b'), 'SOUNDCLOUD');
  assert.equal(hud.linkKind('https://example.com/work'), 'EXAMPLE.COM');
  assert.equal(hud.linkKind('mailto:info@corecreative.jp'), 'MAIL');
  assert.equal(hud.linkKind(''), 'NONE');
  assert.equal(hud.linkKind('not a url'), 'NONE');
  assert.equal(hud.linkKind('ftp://example.com/file'), 'NONE');
});

const works = [
  { id: 'a', title: 'A', year: '2021', tags: ['vocal', 'album'], x: 70, y: -70, url: 'https://www.youtube.com/watch?v=a' },
  { id: 'b', title: 'B', year: '2022', tags: ['album', 'arranged'], x: -12.5, y: 4, url: 'https://booth.pm/items/2' },
  { id: 'c', title: 'C', year: '2022', tags: ['commercial'], x: 0, y: 0, url: 'https://example.com/c' },
  { id: 'd', title: 'D', year: 'Unknown', tags: [], x: 1, y: 2, url: '' },
];

test('corpus summary derives totals, year range, tag count and per-year counts from data', () => {
  const summary = hud.corpusSummary(works);
  assert.equal(summary.total, 4);
  assert.equal(summary.tagCount, 4);
  assert.deepEqual(summary.tags, ['album', 'arranged', 'commercial', 'vocal']);
  assert.equal(summary.minYear, 2021);
  assert.equal(summary.maxYear, 2022);
  assert.equal(summary.yearRange, '2021\u20132022');
  assert.deepEqual(summary.years, [
    { year: '2022', count: 2 },
    { year: '2021', count: 1 },
    { year: 'Unknown', count: 1 },
  ]);
});

test('Tag selection is multi-select OR and combines with a single Year as AND', () => {
  const all = hud.filterSummary(works, [], null);
  assert.deepEqual([all.matched, all.tagLabel, all.yearLabel, all.allTags, all.allYears], [4, 'ALL', 'ALL', true, true]);
  const vocal = hud.filterSummary(works, ['vocal'], null);
  assert.deepEqual(vocal.ids, ['a']);
  const vocalOrCommercial = hud.filterSummary(works, ['vocal', 'commercial'], null);
  assert.deepEqual(vocalOrCommercial.ids, ['a', 'c']);
  assert.equal(vocalOrCommercial.tagLabel, 'vocal + commercial');
  const albumOrArranged = hud.filterSummary(works, ['album', 'arranged'], '2022');
  assert.deepEqual(albumOrArranged.ids, ['b'], 'year AND narrows the OR tag union');
  const empty = hud.filterSummary(works, ['vocal', 'commercial'], '2023');
  assert.deepEqual(empty.ids, []);
  assert.equal(empty.matched, 0);
  assert.equal(empty.allTags, false);
  assert.equal(empty.allYears, false);
  const albumYear = hud.filterSummary(works, [], '2022');
  assert.deepEqual(albumYear.ids, ['b', 'c']);
  assert.equal(albumYear.allTags, true);
  assert.equal(albumYear.allYears, false);
});

test('audio label reflects real state priority and clocks/coords format honestly', () => {
  assert.equal(hud.audioStateLabel({ stopped: true, available: true, playing: true }), 'STOPPED');
  assert.equal(hud.audioStateLabel({ available: false }), 'STANDBY');
  assert.equal(hud.audioStateLabel({ available: false, failed: true }), 'UNAVAILABLE');
  assert.equal(hud.audioStateLabel({ available: true, starting: true }), 'SYNC');
  assert.equal(hud.audioStateLabel({ available: true, playing: false }), 'PAUSED');
  assert.equal(hud.audioStateLabel({ available: true, playing: true, muted: true }), 'MUTED');
  assert.equal(hud.audioStateLabel({ available: true, playing: true }), 'LIVE');
  assert.equal(hud.formatClock(0), '00:00');
  assert.equal(hud.formatClock(61.9), '01:01');
  assert.equal(hud.formatClock(NaN), '00:00');
  assert.equal(hud.formatCoordinate(70), '+70.0');
  assert.equal(hud.formatCoordinate(-12.34), '-12.3');
  assert.equal(hud.formatCoordinate(NaN), '+0.0');
});

test('selection readout exposes title, year, tags, real map coordinates and link kind', () => {
  assert.deepEqual(hud.selectionReadout(works[0]), {
    title: 'A', year: '2021', tags: 'vocal / album', coordinate: 'X +70.0 / Y -70.0', link: 'YOUTUBE',
  });
  assert.equal(hud.selectionReadout(works[1]).link, 'BOOTH');
  assert.equal(hud.selectionReadout(works[1]).coordinate, 'X -12.5 / Y +4.0');
  assert.deepEqual(hud.selectionReadout(null), {
    title: 'NO SIGNAL', year: '—', tags: '—', coordinate: 'X — / Y —', link: 'NONE',
  });
});

test('view mode and Wheel station position derive from open panels and selected station', () => {
  assert.deepEqual(hud.modeReadout({}), { mode: 'EXPLORE', position: '' });
  assert.deepEqual(hud.modeReadout({ wheelOpen: true, wheelIndex: 3, visibleCount: 12 }),
    { mode: 'WHEEL', position: 'WHEEL 03 / 12' });
  assert.deepEqual(hud.modeReadout({ filterOpen: true, focusIndex: 5, focusCount: 99 }),
    { mode: 'FILTER', position: 'FOCUS 05 / 99' });
  assert.deepEqual(hud.modeReadout({ detailOpen: true, filterOpen: true, wheelOpen: true, wheelIndex: 1, visibleCount: 5 }),
    { mode: 'DETAIL', position: 'WHEEL 01 / 05' });
  assert.deepEqual(hud.modeReadout({ wheelOpen: true }),
    { mode: 'WHEEL', position: 'WHEEL 00 / 00' });
});

test('rejected Wheel B (orbit dial) code and styling are absent from source', () => {
  assert.equal('orbitStationPose' in geometry, false, 'wheel geometry exports no orbit dial pose');
  const sources = [
    '../src/components/works/ArchiveWheel.astro',
    '../src/components/works/wheelGeometry.ts',
    '../src/lib/archiveWheelInput.ts',
    '../src/layouts/ArchiveHudPage.astro',
    '../src/pages/archive-rebuild.astro',
    '../src/pages/index.astro',
    '../src/styles/archive/wheel-desktop.css',
    '../src/styles/archive/wheel-portrait-dock.css',
    '../src/styles/archive/hud.css',
    '../src/styles/archive-rebuild.css',
  ];
  for (const file of sources) {
    const text = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(text,
      /orbitStationPose|insideOrbitRing|wheel-orbit|wheelShape|wheel-shape|archive-wheel__orbit|data-orbit-track|wheel=orbit/i,
      `${file} must not carry rejected Wheel B code or selectors`);
  }
});

test('half-arc Wheel geometry anchors stations radially on the arc and hides the opposite side', () => {
  const radius = 280;
  const station = radius - 6;
  const selected = geometry.circularStationPose(0, radius, false, true);
  assert.equal(selected.x, -station);
  assert.equal(selected.y, 0);
  assert.ok(Math.abs(selected.rotation) < 1e-9);
  assert.deepEqual({ scale: selected.scale, opacity: selected.opacity, withinArc: selected.withinArc, selectable: selected.selectable },
    { scale: 1, opacity: 1, withinArc: true, selectable: true });
  const step = .30;
  const next = geometry.circularStationPose(1, radius, false, true);
  assert.ok(Math.abs(next.x - -station * Math.cos(step)) < 1e-9);
  assert.ok(Math.abs(next.y - station * Math.sin(step)) < 1e-9);
  assert.ok(Math.abs(next.rotation - -step) < 1e-9);
  assert.ok(next.selectable && next.withinArc);
  const opposite = geometry.circularStationPose(6, radius, false, true);
  assert.equal(opposite.withinArc, false, 'station beyond the half-arc is hidden');
  assert.equal(opposite.selectable, false);
  const far = geometry.circularStationPose(4, radius, false, true);
  assert.equal(far.selectable, false, 'outermost rendered stations stay passive');
  // Desktop fan: rendered stations stay inside the half-arc.
  const fan = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(d => geometry.circularStationPose(d, radius, false, true));
  assert(fan.every(pose => pose.withinArc && pose.opacity > 0));
  assert.ok((Math.max(...fan.map(pose => pose.rotation)) - Math.min(...fan.map(pose => pose.rotation))) * 180 / Math.PI > 100);
  // Compact narrow discs fan labels farther apart.
  const compact = geometry.circularStationPose(1, 100, true, true);
  assert.ok(Math.abs(compact.rotation - -.90) < 1e-9);
});
