const PRECISION_PX = 0.25
const HARD_MAX_FONT_PX = 640

export interface FitFontOptions {
  availH: number
  min: number
  base: number
  measure: (fontSize: number) => number
}

export function findFitFontSize({ availH, min, base, measure }: FitFontOptions): number {
  const fits = (size: number): boolean => measure(size) <= availH

  if (!fits(min)) return min

  let lo = min
  let hi = Math.max(min, base)

  if (fits(hi)) {
    while (fits(hi) && hi < HARD_MAX_FONT_PX) {
      lo = hi
      hi *= 2
    }
    hi = Math.min(hi, HARD_MAX_FONT_PX)
    if (fits(hi)) return HARD_MAX_FONT_PX
  }

  while (hi - lo > PRECISION_PX) {
    const mid = (lo + hi) / 2
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return Math.round(lo * 100) / 100
}

export function clampLineCount(availH: number, fontSize: number, lh: number): number {
  return Math.max(1, Math.floor(availH / (fontSize * lh)))
}
