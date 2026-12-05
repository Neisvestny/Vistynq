export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Диапазон параметров `t` отрезка `from` → `to` (P(t) = from + t * (to - from)),
 * лежащих внутри `rect`, — метод плиток Liang-Barsky.
 * `tmin` — параметр входа, `tmax` — параметра выхода.
 *
 * `null`: размеры ещё не измерены (rect вырожден) либо отрезок rect
 * не пересекает (заметки перекрываются/выровнены).
 */
function segmentRectT(from: Point, to: Point, rect: Rect): { tmin: number; tmax: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null

  const dx = to.x - from.x
  const dy = to.y - from.y

  // Параметризация отрезка: t ∈ [0, 1].
  let tmin = 0
  let tmax = 1

  // Ось X.
  if (dx === 0) {
    if (from.x < rect.x || from.x > rect.x + rect.width) return null
  } else {
    const t1 = (rect.x - from.x) / dx
    const t2 = (rect.x + rect.width - from.x) / dx
    const enter = Math.min(t1, t2)
    const exit = Math.max(t1, t2)
    if (enter > tmin) tmin = enter
    if (exit < tmax) tmax = exit
  }

  // Ось Y.
  if (dy === 0) {
    if (from.y < rect.y || from.y > rect.y + rect.height) return null
  } else {
    const t1 = (rect.y - from.y) / dy
    const t2 = (rect.y + rect.height - from.y) / dy
    const enter = Math.min(t1, t2)
    const exit = Math.max(t1, t2)
    if (enter > tmin) tmin = enter
    if (exit < tmax) tmax = exit
  }

  if (tmin > tmax) return null
  return { tmin, tmax }
}

function pointAt(from: Point, to: Point, t: number): Point {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

/**
 * Точка, в которой отрезок `from` → `to` входит в `rect` (ближайшая к `from`).
 *
 * `null`, если входа нет вовсе: оба конца внутри rect (заметки перекрываются)
 * либо отрезок rect не пересекает / размеры не измерены. Вызывающая сторона в
 * этом случае рисует полный отрезок до центра цели.
 */
export function rectEntryPoint(from: Point, to: Point, rect: Rect): Point | null {
  const range = segmentRectT(from, to, rect)
  if (!range || range.tmin <= 0 || range.tmin >= 1) return null
  return pointAt(from, to, range.tmin)
}

/**
 * Точка, в которой отрезок `from` → `to` покидает `rect` (ближайшая к `to`).
 *
 * `null`, если отрезок rect не покидает: оба конца внутри rect (заметки
 * перекрываются) либо отрезок rect не пересекает / размеры не измерены.
 * Вызывающая сторона в этом случае начинает линию с центра исходной заметки.
 */
export function rectExitPoint(from: Point, to: Point, rect: Rect): Point | null {
  const range = segmentRectT(from, to, rect)
  if (!range || range.tmax >= 1) return null
  return pointAt(from, to, range.tmax)
}
