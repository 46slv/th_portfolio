// Pure input decisions for Work Points on /archive-rebuild/.
// Touch/pen-without-hover observes first; a second tap on the same Point, or
// the observation card's DETAILS action, opens Detail. Mouse and keyboard keep
// their desktop semantics. Hover-capable pens are distinguished from pens that
// never produced a hover move before the tap.

export const POINT_TOUCH_RADIUS = 22; // 44px diameter equivalent on coarse pointers
export const GESTURE_SLOP = 10;
export const TAP_SUPPRESS_MS = 700;

export type PointActivationMode = 'keyboard' | 'mouse' | 'touch';

export function pointActivationMode(input: {
  detail?: number;
  pointerType?: string;
  penHover?: boolean;
}): PointActivationMode {
  if (!input.detail) return 'keyboard';
  const type = (input.pointerType ?? '').toLowerCase();
  if (type === 'touch') return 'touch';
  if (type === 'pen') return input.penHover ? 'mouse' : 'touch';
  return 'mouse';
}

export interface TouchTapDecision {
  action: 'observe' | 'open';
  armedId: string | null;
}

// The first tap on a Point arms observation without committing selection or
// moving the Wheel. Tapping another Point re-observes. Tapping the armed Point
// again opens Detail (the caller immediately hides the observation).
export function decideTouchPointTap(armedId: string | null, workId: string): TouchTapDecision {
  if (armedId !== null && armedId === workId) return { action: 'open', armedId: null };
  return { action: 'observe', armedId: workId };
}

export interface PointCandidate {
  id: string;
  x: number;
  y: number;
  z?: number;
  order?: number;
}

// Voronoi-style hit resolution: the closest live Point within the 44px touch
// diameter wins, so an enlarged hit area never lets a later sibling swallow a
// neighbour. Equal-distance exact overlaps fall back to the visually topmost
// Point (inline z-index, then DOM order), matching elementFromPoint.
export function nearestPoint<T extends PointCandidate>(
  points: readonly T[],
  x: number,
  y: number,
  radius = POINT_TOUCH_RADIUS,
  preferredId: string | null = null,
): T | null {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(radius) || radius <= 0) return null;
  let best: T | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestRank = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const distance = Math.hypot(point.x - x, point.y - y);
    if (distance > radius + 1e-6) continue;
    const rank = (point.z ?? 0) * 1e6 + (point.order ?? 0);
    if (!best) {
      best = point;
      bestDistance = distance;
      bestRank = rank;
      continue;
    }
    const diff = distance - bestDistance;
    const preferred = preferredId !== null && point.id === preferredId;
    const bestPreferred = preferredId !== null && best.id === preferredId;
    let better: boolean;
    if (Math.abs(diff) <= 1e-6) {
      if (preferred !== bestPreferred) better = preferred;
      else better = rank > bestRank;
    } else better = diff < 0;
    if (better) {
      best = point;
      bestDistance = distance;
      bestRank = rank;
    }
  }
  return best;
}

export interface GesturePointer {
  pointerType: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
}

export interface GestureState {
  pointers: Record<string, GesturePointer>;
  multiTouch: boolean;
  suppressClickUntil: number;
}

export function createGestureState(): GestureState {
  return { pointers: {}, multiTouch: false, suppressClickUntil: 0 };
}

export function gesturePointerDown(
  state: GestureState,
  event: { id: number | string; pointerType?: string; x: number; y: number },
  slop = GESTURE_SLOP,
): GestureState {
  const key = String(event.id);
  const wasEmpty = Object.keys(state.pointers).length === 0;
  return {
    pointers: {
      ...state.pointers,
      [key]: { pointerType: event.pointerType ?? '', startX: event.x, startY: event.y, x: event.x, y: event.y, moved: false },
    },
    multiTouch: wasEmpty ? false : true,
    // A fresh gesture clears a previous drag's click window; compatibility
    // clicks are delivered before the next pointerdown.
    suppressClickUntil: wasEmpty ? 0 : state.suppressClickUntil,
  };
}

export function gesturePointerMove(
  state: GestureState,
  event: { id: number | string; x: number; y: number },
  slop = GESTURE_SLOP,
): GestureState {
  const key = String(event.id);
  const pointer = state.pointers[key];
  if (!pointer) return state;
  const moved = pointer.moved || Math.hypot(event.x - pointer.startX, event.y - pointer.startY) > slop;
  if (moved === pointer.moved && event.x === pointer.x && event.y === pointer.y) return state;
  return {
    ...state,
    pointers: { ...state.pointers, [key]: { ...pointer, x: event.x, y: event.y, moved } },
  };
}

export function gesturePointerUp(
  state: GestureState,
  event: { id: number | string; time: number },
  canceled = false,
): GestureState {
  const key = String(event.id);
  const pointer = state.pointers[key];
  if (!pointer) return state;
  const pointers = { ...state.pointers };
  delete pointers[key];
  const remaining = Object.keys(pointers).length;
  const captured = canceled || pointer.moved || state.multiTouch;
  return {
    pointers,
    multiTouch: remaining > 0 ? state.multiTouch : false,
    suppressClickUntil: captured && remaining === 0 ? event.time + TAP_SUPPRESS_MS : state.suppressClickUntil,
  };
}

export function isPointClickSuppressed(state: GestureState, time: number): boolean {
  return time <= state.suppressClickUntil;
}
