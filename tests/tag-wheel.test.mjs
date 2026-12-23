import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles, metafile } = await build({
  entryPoints: ['src/lib/tagWheel.ts'], bundle: true, platform: 'neutral', format: 'esm',
  write: false, metafile: true,
});
const { clampTagIndex, clampTagPosition, snapTagIndex, tagStationVisual, tagWheelSpacing } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`
);

test('tag wheel math bundles without browser or component dependencies', () => {
  assert.deepEqual(Object.keys(metafile.inputs), ['src/lib/tagWheel.ts']);
});

test('wheel spacing stays readable and bounded across phone and desktop widths', () => {
  assert.equal(tagWheelSpacing(0), 100);
  assert.equal(tagWheelSpacing(-10), 100);
  assert.equal(tagWheelSpacing(282), 90);
  assert.equal(tagWheelSpacing(352), 113);
  assert.equal(tagWheelSpacing(1200), 118);
  for (const width of [240, 320, 390, 760, 1440]) {
    const spacing = tagWheelSpacing(width);
    assert.ok(spacing >= 84 && spacing <= 118, `${width}: ${spacing}`);
  }
});

test('station index and drag position clamp at both ends without wrapping', () => {
  for (const count of [1, 3, 12]) {
    assert.equal(clampTagIndex(-4, count), 0);
    assert.equal(clampTagIndex(count + 9, count), count - 1);
    assert.equal(clampTagPosition(-0.7, count), 0);
    assert.equal(clampTagPosition(count + 2.4, count), count - 1);
  }
  assert.equal(clampTagIndex(Number.NaN, 12), 0);
  assert.equal(clampTagPosition(Number.POSITIVE_INFINITY, 12), 11);
  assert.equal(clampTagIndex(3, 0), 0);
});

test('release snap uses light projection, remains bounded, and reduced motion passes none', () => {
  assert.equal(snapTagIndex(2.2, 12), 2);
  assert.equal(snapTagIndex(2.6, 12), 3);
  assert.equal(snapTagIndex(2.2, 12, 0.55), 3, 'a light forward projection advances one station');
  assert.equal(snapTagIndex(2.2, 12, -0.55), 2, 'a light backward projection holds the lower station');
  assert.equal(snapTagIndex(11.6, 12, 4), 11, 'projection never runs past the last station');
  assert.equal(snapTagIndex(0.4, 12, -4), 0, 'projection never runs before the first station');
  assert.equal(snapTagIndex(5, 12, Number.NaN), 5);
});

test('centre is largest and brightest; neighbours recede monotonically and fade past the drum', () => {
  const spacing = 110;
  const centre = tagStationVisual(0, spacing);
  assert.deepEqual(centre, { x: 0, y: 0, scale: 1.06, opacity: 1, center: true, visible: true });
  const right = tagStationVisual(1, spacing);
  const left = tagStationVisual(-1, spacing);
  assert.equal(right.x, spacing);
  assert.equal(left.x, -spacing);
  assert.equal(right.y, left.y);
  assert.ok(right.scale < centre.scale && right.scale >= 0.8, 'neighbour remains upright/readable');
  assert.ok(right.opacity < centre.opacity && right.opacity > 0.6);
  const second = tagStationVisual(2, spacing);
  assert.ok(second.scale < right.scale && second.opacity < right.opacity);
  assert.ok(second.y >= right.y, 'arc drops gently away from the centre');
  const far = tagStationVisual(4, spacing);
  assert.equal(far.visible, false);
  assert.equal(far.opacity, 0);
  assert.equal(tagStationVisual(0.49, spacing).center, true);
  assert.equal(tagStationVisual(-0.49, spacing).center, true);
  assert.equal(tagStationVisual(0.5, spacing).center, false);
});
