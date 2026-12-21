export function stationEmphasis(absDistance: number) {
  const opacity = absDistance < 0.45 ? 1 : absDistance < 1.45 ? 0.86 : absDistance < 2.45 ? 0.68 : 0.42;
  const scale = absDistance < 0.45 ? 1 : absDistance < 1.45 ? 0.97 : absDistance < 2.45 ? 0.92 : 0.86;
  return { opacity, scale };
}

// distance is the signed, fractional station offset from centre; radius is the disc width in px.
// The result is relative to the right-hand axis, with label rotation in radians.
export function circularStationPose(distance: number, radius: number, compact: boolean, fadeEdges: boolean) {
  const abs = Math.abs(distance);
  const { opacity, scale } = stationEmphasis(abs);
  // Fan labels farther apart on smaller discs, where the spokes converge.
  const angle = distance * (compact ? .90 : .30);
  const arcLimit = 1.43;
  // Anchor titles just past the SVG's longest tick, leaving room to drag.
  const stationRadius = radius - 6;
  if (fadeEdges) {
    // Rebuild Wheel: every station shares one horizontal anchor (the left edge
    // of the old centre station) and stacks vertically with no radial rotation.
    // Keep the row pitch within the viewport's Wheel clearance so labels never
    // enter the action buttons or crowd each other as they pass the station.
    const minPitch = compact ? 60 : 48;
    const verticalRoom = Math.max(minPitch * 2, stationRadius - 20);
    const rows = Math.max(1, Math.min(4, Math.floor(verticalRoom / minPitch)));
    const pitch = Math.min(64, verticalRoom / rows);
    const x = -stationRadius;
    const y = distance * pitch;
    const rowLimit = rows * pitch;
    const rowFadeSpan = pitch * .35;
    const rowEdgeFade = Math.abs(y) <= rowLimit + 1e-9 ? 1 : Math.max(0, Math.min(1,
      (rowLimit + rowFadeSpan - Math.abs(y)) / rowFadeSpan));
    const angleEdgeFade = Math.max(0, Math.min(1, (arcLimit - Math.abs(angle)) / .19));
    const edgeFade = Math.min(angleEdgeFade, rowEdgeFade);
    const withinArc = Math.abs(angle) < arcLimit && rowEdgeFade > 0;
    const selectable = withinArc && edgeFade >= .5 && abs < 3.6;
    return { x, y, rotation: 0, scale, opacity: opacity * edgeFade, withinArc, selectable };
  }
  const x = -stationRadius * Math.cos(angle);
  const y = stationRadius * Math.sin(angle);
  const withinArc = Math.abs(angle) < arcLimit;
  const edgeFade = 1;
  const selectable = withinArc && edgeFade >= .5 && abs < 3.6;
  return { x, y, rotation: -angle, scale, opacity: opacity * edgeFade, withinArc, selectable };
}
