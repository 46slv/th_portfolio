// Browser edge for Point touch input on /archive-rebuild/. Owns only DOM
// pointer tracking and coordinate lookup; decisions live in pointTouch.ts.
import {
  POINT_TOUCH_RADIUS,
  createGestureState,
  gesturePointerDown,
  gesturePointerMove,
  gesturePointerUp,
  isPointClickSuppressed,
  nearestPoint,
  pointActivationMode,
  type GestureState,
  type PointActivationMode,
  type PointCandidate,
} from './pointTouch';

interface LastPointer {
  type: string;
  x: number;
  y: number;
  at: number;
}

let gesture: GestureState = createGestureState();
let lastPointer: LastPointer = { type: '', x: 0, y: 0, at: -Infinity };
let penHoverSeen = false;
let hoverPointerSeen = false;
let installed = false;

function setTouchInput(active: boolean) {
  if (typeof document === 'undefined' || !document.body) return;
  document.body.classList.toggle('is-touch-input', active);
}

export function bindPointTouchInput() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('pointerdown', (event) => {
    const e = event as PointerEvent;
    gesture = gesturePointerDown(gesture, { id: e.pointerId, pointerType: e.pointerType, x: e.clientX, y: e.clientY });
    lastPointer = { type: e.pointerType, x: e.clientX, y: e.clientY, at: performance.now() };
    if (e.pointerType === 'mouse') setTouchInput(false);
    else if (e.pointerType === 'touch' || (e.pointerType === 'pen' && !penHoverSeen)) setTouchInput(true);
    else if (e.pointerType === 'pen' && penHoverSeen) setTouchInput(false);
  }, true);
  document.addEventListener('pointermove', (event) => {
    const e = event as PointerEvent;
    if (e.pointerType === 'pen' && e.buttons === 0) {
      penHoverSeen = true;
      hoverPointerSeen = true;
      setTouchInput(false);
    }
    if (e.pointerType === 'mouse') {
      hoverPointerSeen = true;
      setTouchInput(false);
    }
    gesture = gesturePointerMove(gesture, { id: e.pointerId, x: e.clientX, y: e.clientY });
  }, true);
  document.addEventListener('pointerup', (event) => {
    const e = event as PointerEvent;
    gesture = gesturePointerUp(gesture, { id: e.pointerId, time: performance.now() });
  }, true);
  document.addEventListener('pointercancel', (event) => {
    const e = event as PointerEvent;
    gesture = gesturePointerUp(gesture, { id: e.pointerId, time: performance.now() }, true);
  }, true);
}

export function isTouchInputActive(): boolean {
  return typeof document !== 'undefined' && Boolean(document.body?.classList.contains('is-touch-input'));
}

// Touch/coarse observations (and keyboard observation on a no-hover device)
// show the DETAILS action; mouse/pen-hover observations on hover-capable
// desktops keep the observation card uncluttered.
export function shouldShowDetailsAction(fromTouch: boolean): boolean {
  if (fromTouch || isTouchInputActive()) return true;
  const anyHover = typeof matchMedia === 'function' && matchMedia('(any-hover: hover)').matches;
  return !anyHover && !hoverPointerSeen;
}

export function isTouchLikePointerEvent(event: { pointerType?: string }): boolean {
  if (event.pointerType === 'touch') return true;
  return event.pointerType === 'pen' && !penHoverSeen;
}

export function isPointTapSuppressed(now = performance.now()): boolean {
  return isPointClickSuppressed(gesture, now);
}

export function pointClickMode(event: MouseEvent): PointActivationMode {
  if (event.detail === 0) return 'keyboard';
  const now = performance.now();
  const recent = now - lastPointer.at < 1500 &&
    Math.hypot(event.clientX - lastPointer.x, event.clientY - lastPointer.y) <= 24;
  const pointerType = recent && lastPointer.type
    ? lastPointer.type
    : (event as PointerEvent).pointerType || '';
  return pointActivationMode({ detail: event.detail, pointerType, penHover: penHoverSeen });
}

export interface LivePointHit {
  anchor: HTMLAnchorElement;
  workId: string;
  distance: number;
}

function isLivePoint(anchor: HTMLAnchorElement, work: HTMLElement | null): work is HTMLElement {
  if (!work) return false;
  if (work.classList.contains('is-inactive') || work.classList.contains('is-hidden')) return false;
  if (work.closest('[inert]') || work.getAttribute('aria-hidden') === 'true') return false;
  if (anchor.tabIndex === -1) return false;
  const rect = anchor.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

// Resolve live Points using the same 44px-equivalent diameter as the touch
// hit model. Dense clusters remain individually reachable because the nearest
// centre wins rather than whichever later sibling sits on top in the DOM.
export function resolveNearestLivePoint(
  x: number,
  y: number,
  options: { radius?: number; preferredId?: string | null; preferredAnchor?: HTMLElement | null } = {},
): LivePointHit | null {
  if (typeof document === 'undefined') return null;
  const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('#map-target [data-point-float]'));
  const candidates: Array<PointCandidate & { anchor: HTMLAnchorElement; workId: string }> = [];
  anchors.forEach((anchor, order) => {
    const work = anchor.closest<HTMLElement>('[data-work]');
    if (!isLivePoint(anchor, work)) return;
    const id = work.dataset.workId;
    if (!id) return;
    const rect = anchor.getBoundingClientRect();
    candidates.push({
      id,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      z: Number(work.style.zIndex) || 0,
      order,
      anchor,
      workId: id,
    });
  });
  let preferredId = options.preferredId ?? null;
  if (!preferredId && options.preferredAnchor) {
    preferredId = options.preferredAnchor.closest<HTMLElement>('[data-work]')?.dataset.workId ?? null;
  }
  const best = nearestPoint(candidates, x, y, options.radius ?? POINT_TOUCH_RADIUS, preferredId);
  if (!best) return null;
  return {
    anchor: best.anchor,
    workId: best.workId,
    distance: Math.hypot(best.x - x, best.y - y),
  };
}
