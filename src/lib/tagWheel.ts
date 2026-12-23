export interface TagStationVisual {
  x: number;
  y: number;
  scale: number;
  opacity: number;
  center: boolean;
  visible: boolean;
}

// The wheel reads as a shallow drum: one station at the centre, neighbours
// stepping back in scale/brightness and dropping slightly along an arc.
export function tagWheelSpacing(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 100;
  return Math.max(84, Math.min(118, Math.round(viewportWidth * 0.32)));
}

export function clampTagIndex(index: number, count: number): number {
  if (!Number.isFinite(index) || count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(index)));
}

export function clampTagPosition(position: number, count: number): number {
  if (Number.isNaN(position) || count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, position));
}

// Light release inertia: `projection` is measured in stations (already scaled
// by the caller from velocity and elapsed time). Reduced Motion passes 0.
export function snapTagIndex(position: number, count: number, projection = 0): number {
  return clampTagIndex(clampTagPosition(position, count) + (Number.isFinite(projection) ? projection : 0), count);
}

export function tagStationVisual(offset: number, spacing: number): TagStationVisual {
  const distance = Math.abs(offset);
  const center = distance < 0.5;
  const scale = distance < 0.001 ? 1.06 : 1.06 / (1 + distance * 0.30);
  const opacity = Math.max(0, 1 - distance * 0.29);
  const y = Math.min(10, distance * distance * 2.2);
  const visible = distance <= 3.6 && opacity > 0.02;
  return { x: offset * spacing, y, scale, opacity, center, visible };
}
