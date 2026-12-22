export interface LabelCandidate {
  key: string;
  /** Screen position of the pin centre, in px. */
  x: number;
  y: number;
  /** Rough rendered label width, in px. */
  width: number;
  /** Higher wins when two labels would collide. */
  priority: number;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const PIN_RADIUS = 13;
const LABEL_GAP = 6;
const LABEL_HALF_HEIGHT = 9;
const MARGIN = 2;

/** Approximate width of a 12px bold label; exact metrics aren't needed to keep labels apart. */
export function estimateLabelWidth(text: string): number {
  return Math.ceil(text.length * 6.6) + 4;
}

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Greedily keeps the labels that don't overlap a higher-priority label or any pin.
 * Labels sit to the right of their pin, as `PlaceMarker` draws them.
 */
export function placeLabels(candidates: LabelCandidate[], obstacles: { x: number; y: number; radius: number }[] = []): Set<string> {
  const pins: Box[] = [...candidates.map((c) => ({ x: c.x, y: c.y, radius: PIN_RADIUS })), ...obstacles].map((p) => ({
    left: p.x - p.radius,
    right: p.x + p.radius,
    top: p.y - p.radius,
    bottom: p.y + p.radius,
  }));
  const placed: Box[] = [];
  const shown = new Set<string>();
  for (const c of [...candidates].sort((a, b) => b.priority - a.priority)) {
    const box: Box = {
      left: c.x + PIN_RADIUS + LABEL_GAP - MARGIN,
      right: c.x + PIN_RADIUS + LABEL_GAP + c.width + MARGIN,
      top: c.y - LABEL_HALF_HEIGHT - MARGIN,
      bottom: c.y + LABEL_HALF_HEIGHT + MARGIN,
    };
    if (placed.some((p) => overlaps(p, box)) || pins.some((p) => overlaps(p, box))) continue;
    placed.push(box);
    shown.add(c.key);
  }
  return shown;
}
