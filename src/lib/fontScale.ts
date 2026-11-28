/** Mirrors `DEFAULT_FONT_SCALE` in `src-tauri/src/domain.rs`: 0.95 is the new 100%. */
export const BASE_FONT_SCALE = 0.95;
export const FONT_SCALE_MIN_PERCENT = 90;
export const FONT_SCALE_MAX_PERCENT = 115;
export const FONT_SCALE_STEP_PERCENT = 5;

/** Converts the stored absolute scale into a percentage relative to the new base. */
export function scaleToPercent(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 100;
  const percent = Math.round((scale / BASE_FONT_SCALE) * 100);
  return Math.min(FONT_SCALE_MAX_PERCENT, Math.max(FONT_SCALE_MIN_PERCENT, percent));
}

/** Converts a UI percentage relative to the new base into the stored scale. */
export function percentToScale(percent: number): number {
  if (!Number.isFinite(percent)) return BASE_FONT_SCALE;
  const clamped = Math.min(FONT_SCALE_MAX_PERCENT, Math.max(FONT_SCALE_MIN_PERCENT, percent));
  return Number(((clamped / 100) * BASE_FONT_SCALE).toFixed(4));
}
