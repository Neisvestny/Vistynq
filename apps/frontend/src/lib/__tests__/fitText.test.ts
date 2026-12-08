import { describe, expect, it } from 'vitest'
import { clampLineCount, findFitFontSize } from '../fitText'

const LH = 1.35

describe('findFitFontSize', () => {
  it('ищет наибольший кегль, при котором текст ещё влезает по высоте', () => {
    const size = findFitFontSize({
      availH: 135,
      min: 12,
      base: 14.4,
      measure: (s) => s * LH,
    })

    expect(size).toBeGreaterThanOrEqual(99.5)
    expect(size).toBeLessThanOrEqual(100)
  })

  it('если и минимум не влезает — возвращает min (вызовущий включает обрезку)', () => {
    const size = findFitFontSize({
      availH: 10,
      min: 12,
      base: 14.4,
      measure: (s) => s * LH * 2,
    })

    expect(size).toBe(12)
  })

  it('база уже не влезает — ищет между min и base', () => {
    const size = findFitFontSize({
      availH: 17,
      min: 12,
      base: 14.4,
      measure: (s) => s * LH,
    })

    expect(size).toBeGreaterThanOrEqual(12)
    expect(size).toBeLessThan(14.4)
    expect(size).toBeCloseTo(17 / LH, 0)
  })

  it('мера не растёт с кеглем — не крутится вечно, упирается в потолок', () => {
    const size = findFitFontSize({
      availH: 100,
      min: 12,
      base: 14.4,
      measure: () => 50,
    })

    expect(size).toBe(640)
  })

  it('высота растёт ступенчато (перенос) — берёт последний влезающий кегль', () => {
    const measure = (s: number): number => (s <= 40 ? s * LH : s * LH * 2)
    const size = findFitFontSize({ availH: 150, min: 12, base: 14.4, measure })

    expect(size).toBeGreaterThan(50)
    expect(size).toBeLessThan(57)
  })

  it('перерост даже на полпикселя — не «влезает» (иначе в боксе появляется скролл)', () => {
    const availH = 50
    const measure = (s: number): number => (s <= 40 ? 10 : 50.5)
    const size = findFitFontSize({ availH, min: 12, base: 14.4, measure })

    expect(size).toBeLessThan(41)
    expect(measure(size)).toBeLessThanOrEqual(availH)
  })
})

describe('clampLineCount', () => {
  it('сколько строк влезает по высоте', () => {
    expect(clampLineCount(100, 12, LH)).toBe(Math.floor(100 / 16.2))
    expect(clampLineCount(100, 12, LH)).toBe(6)
  })

  it('минимум — 1 строка, даже если она выше бокса', () => {
    expect(clampLineCount(10, 12, LH)).toBe(1)
  })

  it('строки не выходят за бокс: N × line-height ≤ availH', () => {
    for (const availH of [38.4, 60, 100.7, 200]) {
      const lines = clampLineCount(availH, 12, LH)
      expect(lines * 12 * LH).toBeLessThanOrEqual(availH)
    }
  })
})
