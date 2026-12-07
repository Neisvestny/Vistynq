import { describe, expect, it } from 'vitest'
import {
  collectWikiLinkTargets,
  resolveWikiLinkTarget,
  wikiLinkOpenTarget,
} from '../wikiLinkTarget'

const UUID_A = '3f1d2a4c-1111-4222-8333-444455556666'
const UUID_B = 'aabbccdd-7777-4888-9999-000011112222'

const NODES = [
  { id: UUID_A, title: 'Заметка A' },
  { id: UUID_B, title: 'Заметка B' },
]

describe('resolveWikiLinkTarget', () => {
  it('rezolvit tselyu po uuid bez ucheta registra', () => {
    expect(resolveWikiLinkTarget(NODES, UUID_A.toUpperCase())).toBe(UUID_A)
    expect(resolveWikiLinkTarget(NODES, `  ${UUID_B}  `)).toBe(UUID_B)
  })

  it('rezolvit tselyu po zagolovku bez ucheta registra', () => {
    expect(resolveWikiLinkTarget(NODES, 'заметка a')).toBe(UUID_A)
    expect(resolveWikiLinkTarget(NODES, '  ЗАМЕТКА B  ')).toBe(UUID_B)
  })

  it('uuid-tselyu ne ishchet po zagolovku (kak na backend)', () => {
    expect(resolveWikiLinkTarget(NODES, '00000000-0000-4000-8000-000000000000')).toBeNull()
  })

  it('vozvrashchaet null dlya neizvestnoy ili pustoy tseli', () => {
    expect(resolveWikiLinkTarget(NODES, 'Несуществующая')).toBeNull()
    expect(resolveWikiLinkTarget(NODES, '')).toBeNull()
    expect(resolveWikiLinkTarget(NODES, '   ')).toBeNull()
    expect(resolveWikiLinkTarget([], 'Заметка A')).toBeNull()
  })
})

describe('collectWikiLinkTargets', () => {
  /** Фейковый doc: descendants просто обходит узлы по порядку. */
  function docOf(
    ...nodes: Array<{ type?: { name?: string } | null; attrs?: Record<string, unknown> | null }>
  ) {
    return {
      descendants(callback: (node: (typeof nodes)[number]) => boolean | void) {
        for (const node of nodes) callback(node)
      },
    }
  }

  it('sobiraet unikalnye tseli v poryadke poyavleniya', () => {
    const doc = docOf(
      { type: { name: 'text' }, attrs: { text: 'до' } },
      { type: { name: 'wikiLink' }, attrs: { noteId: UUID_A, label: 'A' } },
      { type: { name: 'text' }, attrs: { text: 'между' } },
      { type: { name: 'wikiLink' }, attrs: { noteId: ` ${UUID_B} `, label: 'B' } },
      { type: { name: 'wikiLink' }, attrs: { noteId: UUID_A, label: 'A снова' } }
    )

    expect(collectWikiLinkTargets(doc)).toEqual([UUID_A, UUID_B])
  })

  it('ignoriruet pustye i ne-wikiLink tseli', () => {
    const doc = docOf(
      { type: { name: 'wikiLink' }, attrs: { noteId: '   ', label: 'пусто' } },
      { type: { name: 'wikiLink' }, attrs: { label: 'без noteId' } },
      { type: { name: 'paragraph' }, attrs: null },
      { type: { name: 'text' }, attrs: { text: 'просто текст' } }
    )

    expect(collectWikiLinkTargets(doc)).toEqual([])
  })
})

describe('wikiLinkOpenTarget', () => {
  const chip = { type: { name: 'wikiLink' }, attrs: { noteId: UUID_A, label: 'A' } }
  const text = { type: { name: 'text' }, attrs: { text: 'abc' } }

  it('v rezhime redaktirovaniya trebuet Ctrl/Cmd+klik', () => {
    expect(wikiLinkOpenTarget(chip, { ctrlKey: false, metaKey: false }, true)).toBeNull()
    expect(wikiLinkOpenTarget(chip, { ctrlKey: true, metaKey: false }, true)).toBe(UUID_A)
    expect(wikiLinkOpenTarget(chip, { ctrlKey: false, metaKey: true }, true)).toBe(UUID_A)
  })

  it('v read-only otkryvaet obychnym klikom', () => {
    expect(wikiLinkOpenTarget(chip, { ctrlKey: false, metaKey: false }, false)).toBe(UUID_A)
    expect(wikiLinkOpenTarget(chip, { ctrlKey: true, metaKey: false }, false)).toBe(UUID_A)
  })

  it('ignoriruet ne-wikiLink uzy i pustoy noteId', () => {
    expect(wikiLinkOpenTarget(text, { ctrlKey: true, metaKey: false }, true)).toBeNull()
    expect(wikiLinkOpenTarget(null, { ctrlKey: true, metaKey: false }, true)).toBeNull()
    expect(wikiLinkOpenTarget(undefined, { ctrlKey: true, metaKey: false }, false)).toBeNull()
    expect(
      wikiLinkOpenTarget(
        { type: { name: 'wikiLink' }, attrs: { noteId: '  ' } },
        { ctrlKey: true, metaKey: false },
        true
      )
    ).toBeNull()
  })
})
