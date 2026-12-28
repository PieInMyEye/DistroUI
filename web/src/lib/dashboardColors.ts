/**
 * Status -> chart colour for the dashboard donut.
 *
 * Known workflow statuses keep their semantic colour; anything else gets a
 * palette colour. The palette scan is bounded: the old `while (used.has(...))`
 * loop in DashboardView had no exit once every palette colour was taken (4
 * are seeded by the known statuses), so a workbook with a handful of new
 * statuses froze the whole tab. After one full pass the colour repeats
 * instead, which is a cosmetic duplicate rather than a hang.
 */

export const STATUS_COLORS: Record<string, string> = {
  complete: '#34c759',
  pending: '#ff9f0a',
  distribute: '#0066cc',
  processing: '#5856d6',
};

/* Apple's system chart hues: one blue anchor, then warm/cool neighbours. */
export const STATUS_PALETTE = [
  '#0066cc',
  '#ff9f0a',
  '#34c759',
  '#5856d6',
  '#30b0c7',
  '#ff375f',
  '#2997ff',
  '#8e8e93',
];

export function buildStatusColors(statuses: readonly string[]): Map<string, string> {
  const colors = new Map<string, string>();
  const used = new Set(Object.values(STATUS_COLORS));
  let paletteIndex = 0;
  for (const status of statuses) {
    const known = STATUS_COLORS[status.toLowerCase()];
    if (known) {
      colors.set(status, known);
      continue;
    }
    // Try each palette colour at most once, then accept the repeat.
    let attempts = 0;
    while (
      used.has(STATUS_PALETTE[paletteIndex % STATUS_PALETTE.length]) &&
      attempts < STATUS_PALETTE.length
    ) {
      paletteIndex += 1;
      attempts += 1;
    }
    const color = STATUS_PALETTE[paletteIndex % STATUS_PALETTE.length];
    paletteIndex += 1;
    used.add(color);
    colors.set(status, color);
  }
  return colors;
}
