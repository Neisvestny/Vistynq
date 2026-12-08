import { describe, expect, it } from 'vitest'
import { computeWikiLinkPopupPosition } from '../wikiLinkSuggestion'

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

    expect(position.maxHeight).toBe(284)
    expect(position.top).toBe(8)
  })
})
