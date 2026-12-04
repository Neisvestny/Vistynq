/**
 * Подгонка размера шрифта заголовка заметки под бокс (docs/ui-ux.md §2).
 *
 * Ищется наибольший размер, при котором текст ещё помещается по высоте:
 * без верхнего лимита (заголовок «заполняет» бокс), но не ниже min —
 * если и на min не влезает, текст не уменьшается дальше, а обрезается
 * многоточием на столько строк, сколько влезет (см. clampLineCount).
 *
 * Порог строгий (measure ≤ availH без допусков): в боксе с overflow:hidden
 * любой перерост — это либо полоса прокрутки, либо срезанный край строки.
 * Округление до целых px делает только более консервативным выбор кегля.
 *
 * Функции чистые (замер высоты передаётся колбэком) — тестируются без DOM.
 */

/** Точность бинарного поиска по кеглю. */
const PRECISION_PX = 0.25
/**
 * Потолок поиска: защита от бесконечного цикла, если measure() почему-то
 * перестаёт расти с кеглем (например, мок в тестах без реального макета).
 */
const HARD_MAX_FONT_PX = 640

export interface FitFontOptions {
  /** Доступная высота бокса, px. */
  availH: number
  /** Минимальный кегль, px (ниже — только обрезка). */
  min: number
  /** Базовый кегль, px (от него начинается рост). */
  base: number
  /** Высота блока текста при заданном кегле, px. */
  measure: (fontSize: number) => number
}

/**
 * Наибольший кегль из [min; ∞), при котором measure(size) ≤ availH.
 * Если уже min не влезает — возвращает min (вызывающий включает обрезку).
 */
export function findFitFontSize({ availH, min, base, measure }: FitFontOptions): number {
  const fits = (size: number): boolean => measure(size) <= availH

  if (!fits(min)) return min

  // Инвариант: lo — влезает, hi — ещё нет.
  let lo = min
  let hi = Math.max(min, base)

  if (fits(hi)) {
    // Экспоненциальный поиск границы: удваиваем, пока влезает.
    while (fits(hi) && hi < HARD_MAX_FONT_PX) {
      lo = hi
      hi *= 2
    }
    hi = Math.min(hi, HARD_MAX_FONT_PX)
    if (fits(hi)) return HARD_MAX_FONT_PX // упёрлись в потолок
  }
  // Иначе hi = base, который уже не влезает.

  while (hi - lo > PRECISION_PX) {
    const mid = (lo + hi) / 2
    if (fits(mid)) lo = mid
    else hi = mid
  }
  return Math.round(lo * 100) / 100
}

/**
 * Сколько строк высоты availH влезет при кегле size (line-height = lh).
 * Для line-clamp: минимум 1 строка (с многоточием), даже если строка
 * сама не помещается целиком — текст обрезается, а не исчезает.
 * Строгий floor без допуска: N строк обязаны быть не выше бокса, иначе
 * у обрезанного текста появляется скролл (overflow контента).
 */
export function clampLineCount(availH: number, fontSize: number, lh: number): number {
  return Math.max(1, Math.floor(availH / (fontSize * lh)))
}
