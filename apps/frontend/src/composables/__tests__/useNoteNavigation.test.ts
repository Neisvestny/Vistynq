import { describe, expect, it } from 'vitest'
import { useNoteNavigation } from '../useNoteNavigation'

describe('useNoteNavigation', () => {
  it('push rasshiryaet istoriyu i vkluchaet knopku «nazad»', () => {
    const nav = useNoteNavigation()
    expect(nav.canGoBack.value).toBe(false)

    nav.push('note-1')
    expect(nav.canGoBack.value).toBe(true)
    expect(nav.history.value).toEqual(['note-1'])

    nav.push('note-2')
    expect(nav.history.value).toEqual(['note-1', 'note-2'])
  })

  it('back snimaet verkhniy element i vozvrashchaet predydushchuyu zametku', () => {
    const nav = useNoteNavigation()
    nav.push('note-1')
    nav.push('note-2')

    expect(nav.back()).toBe('note-2')
    expect(nav.history.value).toEqual(['note-1'])
    expect(nav.back()).toBe('note-1')
    expect(nav.canGoBack.value).toBe(false)
    expect(nav.back()).toBeNull()
  })

  it('push ignoriruet pustoy id', () => {
    const nav = useNoteNavigation()
    nav.push('   ')
    expect(nav.history.value).toEqual([])
    expect(nav.canGoBack.value).toBe(false)
  })

  it('reset ochishchaet istoriyu (zakrytie popapa)', () => {
    const nav = useNoteNavigation()
    nav.push('note-1')
    nav.push('note-2')

    nav.reset()
    expect(nav.history.value).toEqual([])
    expect(nav.canGoBack.value).toBe(false)
    expect(nav.back()).toBeNull()
  })
})
