import { describe, expect, it } from 'vitest'
import { clampLineCount, findFitFontSize } from '../fitText'

const LH = 1.35

describe('findFitFontSize', () => {
  it('ищет наибольший кегль, при котором текст ещё влезает по высоте', () => {
    // Высота линейна: s * 1.35 ≤ 135 + допуск 1px → предел 136/1.35 ≈ 100.7
    const size = findFitFontSize({
      availH: 135,
      min: 12,
      base: 14.4,
      measure: (s) => s * LH,
    })

    expect(size).toBeGreaterThanOrEqual(100)
    expect(size).toBeLessThanOrEqual(100.75)
  })

  it('если и минимум не влезает — возвращает min (вызовущий включает обрезку)', () => {
    const size = findFitFontSize({
      availH: 10,
      min: 12,
      base: 14.4,
      measure: (s) => s * LH * 2, // 2 строки даже в минимуме
    })

    expect(size).toBe(12)
  })

  it('база уже не влезает — ищет между min и base', () => {
    // fits(12)=16.2 ≤ 17+1 ✓, fits(14.4)=19.44 > 18 ✗ → предел 18/1.35 ≈ 13.3
    const size = findFitFontSize({
      availH: 17,
      min: 12,
      base: 14.4,
      measure: (s) => s * LH,
    })

    expect(size).toBeGreaterThanOrEqual(12)
    expect(size).toBeLessThan(14.4)
    expect(size).toBeCloseTo(18 / LH, 0)
  })

  it('мера не растёт с кеглем — не крутится вечно, упирается в потолок', () => {
    const size = findFitFontSize({
      availH: 100,
      min: 12,
      base: 14.4,
      measure: () => 50, // мок без реального макета
    })

    expect(size).toBe(640)
  })

  it('высота растёт ступенчато (перенос) — берёт последний влезающий кегль', () => {
    // До 40px — одна строка, дальше перенос в 2 строки.
    const measure = (s: number): number => (s <= 40 ? s * LH : s * LH * 2)
    const size = findFitFontSize({ availH: 150, min: 12, base: 14.4, measure })

    // 2 строки: 151/2/1.35 ≈ 55.9 → максимум в районе 55.
    expect(size).toBeGreaterThan(50)
    expect(size).toBeLessThan(57)
  })
})

describe('clampLineCount', () => {
  it('сколько строк влезает по высоте', () => {
    expect(clampLineCount(100, 12, LH)).toBe(Math.floor(101 / 16.2))
    expect(clampLineCount(100, 12, LH)).toBe(6)
  })

  it('минимум — 1 строка, даже если она выше бокса', () => {
    expect(clampLineCount(10, 12, LH)).toBe(1)
  })
})
