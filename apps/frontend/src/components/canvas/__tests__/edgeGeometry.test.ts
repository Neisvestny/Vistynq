import { describe, expect, it } from 'vitest'
import { rectEntryPoint, rectExitPoint } from '../edges/edgeGeometry'

/** Прямоугольник карточки-цели: левый верхний угол (60, 20), размер 40×60. */
const rect = { x: 60, y: 20, width: 40, height: 60 }

describe('rectEntryPoint: вход отрезка в карточку цели', () => {
  it('горизонтальный отрезок входит в левый край', () => {
    expect(rectEntryPoint({ x: 0, y: 50 }, { x: 100, y: 50 }, rect)).toEqual({ x: 60, y: 50 })
  })

  it('отрезок справа налево входит в правый край', () => {
    expect(rectEntryPoint({ x: 200, y: 50 }, { x: 80, y: 50 }, rect)).toEqual({ x: 100, y: 50 })
  })

  it('диагональный отрезок входит в угол', () => {
    const entry = rectEntryPoint(
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      { x: 50, y: 50, width: 100, height: 100 }
    )
    expect(entry).toEqual({ x: 50, y: 50 })
  })

  it('цель целиком внутри отрезка: вход — точка пересечения с ближайшим краем', () => {
    const entry = rectEntryPoint(
      { x: 0, y: 0 },
      { x: 80, y: 80 },
      { x: 50, y: 50, width: 60, height: 60 }
    )
    expect(entry).toEqual({ x: 50, y: 50 })
  })
})

describe('rectEntryPoint: фолбэки (null → рисуем полный отрезок до центра)', () => {
  it('размеры ещё не измерены (rect вырожден)', () => {
    expect(
      rectEntryPoint({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 0, width: 0, height: 0 })
    ).toBeNull()
  })

  it('отрезок не пересекает карточку', () => {
    expect(
      rectEntryPoint({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 100, y: 100, width: 10, height: 10 })
    ).toBeNull()
  })

  it('оба центра внутри карточки (заметки перекрываются)', () => {
    expect(rectEntryPoint({ x: 70, y: 40 }, { x: 80, y: 60 }, rect)).toBeNull()
  })

  it('отрезок параллелен ребру и проходит мимо карточки', () => {
    expect(
      rectEntryPoint({ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 50, y: 0, width: 10, height: 10 })
    ).toBeNull()
  })
})

describe('rectExitPoint: выход отрезка из карточки-источника', () => {
  /** Карточка-источник слева: левый верхний угол (0, 20), размер 40×60, центр (20, 50). */
  const sourceRect = { x: 0, y: 20, width: 40, height: 60 }

  it('горизонтальный отрезок из центра выходит в правый край', () => {
    expect(rectExitPoint({ x: 20, y: 50 }, { x: 100, y: 50 }, sourceRect)).toEqual({
      x: 40,
      y: 50,
    })
  })

  it('диагональный отрезок из центра выходит в угол', () => {
    const exit = rectExitPoint(
      { x: 50, y: 50 },
      { x: 200, y: 200 },
      { x: 0, y: 0, width: 100, height: 100 }
    )
    expect(exit).toEqual({ x: 100, y: 100 })
  })

  it('отрезок проходит карточку насквозь: выход — дальний край', () => {
    expect(rectExitPoint({ x: 0, y: 50 }, { x: 200, y: 50 }, rect)).toEqual({ x: 100, y: 50 })
  })

  it('цель внутри исходной карточки (заметки перекрываются): null → начинаем с центра', () => {
    expect(rectExitPoint({ x: 70, y: 40 }, { x: 80, y: 60 }, rect)).toBeNull()
  })

  it('размеры ещё не измерены (rect вырожден): null → начинаем с центра', () => {
    expect(
      rectExitPoint({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 0, width: 0, height: 0 })
    ).toBeNull()
  })
})
