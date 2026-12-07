import { describe, expect, it } from 'vitest'
import { computeWikiLinkPopupPosition } from '../wikiLinkSuggestion'

/**
 * Попап [[...]]-ссылок живёт в fixed-контейнере у каретки и раньше копировал
 * её координаты как есть: у правого края редактора список (до 360px) вылезал
 * за экран, снизу — тоже. Функция зажимает его в вьюпорт; сам рантайм-путь
 * держит то же гарантирует shift() из @floating-ui/dom (см. wikiLinkSuggestion).
 */
describe('computeWikiLinkPopupPosition', () => {
  const viewport = { width: 1024, height: 768 }

  it('places the popup below the caret when there is room', () => {
    const position = computeWikiLinkPopupPosition(
      { left: 100, top: 200, bottom: 224 },
      { width: 360, height: 240 },
      viewport
    )

    expect(position).toEqual({
      left: 100,
      top: 228,
      maxWidth: null,
      maxHeight: null,
    })
  })

  it('clamps to the right edge instead of overflowing the screen', () => {
    const position = computeWikiLinkPopupPosition(
      { left: 900, top: 200, bottom: 224 },
      { width: 360, height: 240 },
      viewport
    )

    // 1024 − 8 (EDGE) − 360 = 656: правый край списка ровно в 8px от края.
    expect(position.left).toBe(656)
    expect(position.top).toBe(228)
  })

  it('opens above the caret when there is no room below', () => {
    const position = computeWikiLinkPopupPosition(
      { left: 100, top: 700, bottom: 724 },
      { width: 360, height: 240 },
      viewport
    )

    expect(position.top).toBe(456)
  })

  it('narrows a popup wider than the screen and keeps it in the viewport', () => {
    const position = computeWikiLinkPopupPosition(
      { left: 10, top: 100, bottom: 124 },
      { width: 360, height: 240 },
      { width: 300, height: 768 }
    )

    expect(position.maxWidth).toBe(284)
    expect(position.left).toBe(8)
  })

  it('falls back to the top edge with a capped height when nothing fits', () => {
    const position = computeWikiLinkPopupPosition(
      { left: 100, top: 200, bottom: 224 },
      { width: 360, height: 400 },
      { width: 1024, height: 300 }
    )

    // Ни снизу (284 + 4 > 68), ни сверху (192 < 288) не влезает — прижимаемся
    // к верхнему краю, высота режется до 300 − 16 = 284 (внутри скролл).
    expect(position.maxHeight).toBe(284)
    expect(position.top).toBe(8)
  })
})
