import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Bundle the production pure module, not a copied decision table.
const { outputFiles, metafile } = await build({
  entryPoints: ['src/lib/pointTouch.ts'], bundle: true, platform: 'neutral', format: 'esm',
  write: false, metafile: true,
});
const {
  POINT_TOUCH_RADIUS, GESTURE_SLOP, TAP_SUPPRESS_MS,
  pointActivationMode, decideTouchPointTap, nearestPoint,
  createGestureState, gesturePointerDown, gesturePointerMove, gesturePointerUp, isPointClickSuppressed,
} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('point touch decisions bundle without browser, component or audio dependencies', () => {
  assert.deepEqual(Object.keys(metafile.inputs), ['src/lib/pointTouch.ts']);
  assert.equal(POINT_TOUCH_RADIUS, 22);
  assert.equal(GESTURE_SLOP, 10);
  assert.equal(TAP_SUPPRESS_MS, 700);
});

test('hover-capable mouse/pen and keyboard keep desktop activation; touch and non-hover pen are two-step', () => {
  assert.equal(pointActivationMode({ detail: 0, pointerType: 'touch' }), 'keyboard', 'keyboard Enter activates directly');
  assert.equal(pointActivationMode({ detail: 1, pointerType: 'mouse' }), 'mouse');
  assert.equal(pointActivationMode({ detail: 1, pointerType: 'touch' }), 'touch');
  assert.equal(pointActivationMode({ detail: 1, pointerType: 'pen', penHover: true }), 'mouse');
  assert.equal(pointActivationMode({ detail: 1, pointerType: 'pen', penHover: false }), 'touch');
  assert.equal(pointActivationMode({ detail: 1, pointerType: '' }), 'mouse', 'unknown pointer falls back to desktop');
});

test('first tap observes and arms only that Point; same Point opens; another switches observation', () => {
  assert.deepEqual(decideTouchPointTap(null, 'a'), { action: 'observe', armedId: 'a' });
  assert.deepEqual(decideTouchPointTap('a', 'a'), { action: 'open', armedId: null });
  assert.deepEqual(decideTouchPointTap('a', 'b'), { action: 'observe', armedId: 'b' });
  // After hide() clears the armed id the same Point observes again.
  assert.deepEqual(decideTouchPointTap(null, 'b'), { action: 'observe', armedId: 'b' });
});

test('44px-equivalent nearest-Point hit resolution keeps neighbours reachable in dense clusters', () => {
  const isolated = [{ id: 'a', x: 100, y: 100 }];
  assert.equal(nearestPoint(isolated, 100 + 21.9, 100)?.id, 'a');
  assert.equal(nearestPoint(isolated, 100 + 22.1, 100), null);
  assert.equal(nearestPoint(isolated, 100, 100 - 22)?.id, 'a');

  const cluster = [
    { id: 'later', x: 100, y: 100, z: 20, order: 2 },
    { id: 'earlier', x: 106, y: 100, z: 10, order: 1 },
    { id: 'far', x: 122, y: 100, z: 30, order: 3 },
  ];
  assert.equal(nearestPoint(cluster, 104, 100)?.id, 'earlier', 'nearest centre wins even with a topmost later sibling');
  assert.equal(nearestPoint(cluster, 121, 100)?.id, 'far');
  assert.equal(nearestPoint(cluster, 150, 100), null);
  // Coincident centres fall back to the visually topmost Point, then DOM order.
  const coincident = [
    { id: 'low', x: 50, y: 50, z: 5, order: 1 },
    { id: 'high', x: 50, y: 50, z: 9, order: 0 },
  ];
  assert.equal(nearestPoint(coincident, 50, 50)?.id, 'high');
  assert.equal(nearestPoint([
    { id: 'first', x: 50, y: 50, z: 7, order: 1 },
    { id: 'second', x: 50, y: 50, z: 7, order: 2 },
  ], 50, 50)?.id, 'second');
  assert.equal(nearestPoint([{ id: 'bad', x: Number.NaN, y: 0 }], 0, 0), null);
  assert.equal(nearestPoint(isolated, 100, 100, 0), null);
});

test('a stationary tap is not suppressed; drag, multi-touch and cancel suppress their click', () => {
  let state = createGestureState();
  state = gesturePointerDown(state, { id: 1, pointerType: 'touch', x: 100, y: 100 });
  state = gesturePointerMove(state, { id: 1, x: 105, y: 104 }); // <= 10px slop
  state = gesturePointerUp(state, { id: 1, time: 1000 });
  assert.equal(isPointClickSuppressed(state, 1000), false, 'sub-slop movement is still a tap');

  state = gesturePointerDown(state, { id: 1, pointerType: 'touch', x: 200, y: 200 });
  assert.equal(isPointClickSuppressed(state, 50), false, 'new gesture clears stale suppression');
  state = gesturePointerMove(state, { id: 1, x: 211, y: 200 });
  state = gesturePointerUp(state, { id: 1, time: 2000 });
  assert.equal(isPointClickSuppressed(state, 2000), true, 'drag suppresses its compatibility click');
  assert.equal(isPointClickSuppressed(state, 2000 + TAP_SUPPRESS_MS), true);
  assert.equal(isPointClickSuppressed(state, 2001 + TAP_SUPPRESS_MS), false);

  state = createGestureState();
  state = gesturePointerDown(state, { id: 1, pointerType: 'mouse', x: 10, y: 10 });
  state = gesturePointerMove(state, { id: 1, x: 40, y: 10 });
  state = gesturePointerUp(state, { id: 1, time: 3000 });
  assert.equal(isPointClickSuppressed(state, 3000), true, 'mouse drag is also not a click activation');

  state = createGestureState();
  state = gesturePointerDown(state, { id: 1, pointerType: 'touch', x: 10, y: 10 });
  state = gesturePointerDown(state, { id: 2, pointerType: 'touch', x: 40, y: 10 });
  assert.equal(state.multiTouch, true);
  state = gesturePointerUp(state, { id: 1, time: 4000 });
  assert.equal(state.multiTouch, true, 'two-finger gesture stays multi-touch until all lift');
  state = gesturePointerUp(state, { id: 2, time: 4010 });
  assert.equal(isPointClickSuppressed(state, 4010), true, 'pinch multi-touch suppresses taps');

  state = createGestureState();
  state = gesturePointerDown(state, { id: 1, pointerType: 'touch', x: 10, y: 10 });
  state = gesturePointerUp(state, { id: 1, time: 5000 }, true);
  assert.equal(isPointClickSuppressed(state, 5000), true, 'pointercancel suppresses the tap');
});
