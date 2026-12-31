/** A bounded inline fit: use the measured wing, never resize the board itself. */
import { permanentTapOvershoot } from "./tapGeometry.ts";

export const COMPACT_SUPPORT_SCALE = 0.42;
const MAX_SPARSE_SUPPORT_SCALE = 0.68;
const GAP_PX = 8;
const EDGE_PX = 2;

/** Inputs are CSS pixels from a stable cell and an unscaled card-size probe.
 * Reserve the entire tap sweep in both axes, including for currently untapped
 * cards, so changing tapped state can't change the size. */
export function sparseSupportScale(
  width: number, height: number, faceWidth: number, faceHeight: number,
  groups: number, tapAngle: number, fullCard: boolean,
): number {
  if (![width,height,faceWidth,faceHeight].every(v => Number.isFinite(v) && v > 0)
      || groups < 1 || groups > 3) return COMPACT_SUPPORT_SCALE;
  const sweep = Math.min(Math.PI / 2, (tapAngle + permanentTapOvershoot(tapAngle)) * Math.PI / 180);
  const maxProjection = (a: number, b: number) => {
    const angle = Math.min(sweep, Math.atan2(b, a));
    return a * Math.cos(angle) + b * Math.sin(angle);
  };
  // Full-face wrappers include a fixed line-box gap. Keep fixed decoration
  // and edge slack outside the scale; these pixels do not shrink with art.
  const widthRoom = width - EDGE_PX * 2 - GAP_PX * (groups - 1);
  const heightRoom = height - EDGE_PX * 2 - (fullCard ? 5 : 0);
  const cap = Math.min(MAX_SPARSE_SUPPORT_SCALE,
    widthRoom / (groups * maxProjection(faceWidth, faceHeight)),
    heightRoom / maxProjection(faceHeight, faceWidth));
  // Rounding down protects fractional pixel bounds on mobile. Existing
  // compact scroll behavior owns any case too small for the baseline.
  return Math.max(COMPACT_SUPPORT_SCALE, Math.floor(cap * 100) / 100);
}
