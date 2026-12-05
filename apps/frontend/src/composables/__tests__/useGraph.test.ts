import { describe, expect, it, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'
import type { Canvas, GraphEdge, GraphNode, Tag } from '@/api/types'
import { useGraph } from '../useGraph'

function canvas(): Canvas {
  return {
    id: 'c-1',
    title: 'Test',
    ownerId: 'u-1',
    access: { level: 'private', myRole: 'owner', publicSlug: null },
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function node(partial: Partial<GraphNode> & { id: string }): GraphNode {
  return {
    id: partial.id,
    title: partial.title ?? 'Zametka',
    importance: partial.importance ?? 1,
    isRelevant: partial.isRelevant ?? true,
    visibility: partial.visibility,
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    width: partial.width ?? 220,
    height: partial.height ?? null,
    deletedAt: partial.deletedAt ?? null,
    tags: partial.tags ?? [],
    authorId: partial.authorId ?? 'u-1',
  }
}

function edge(partial: Partial<GraphEdge> & { id: string; from: string }): GraphEdge {
  return {
    id: partial.id,
    type: partial.type ?? 'indirect',
    from: partial.from,
    to: partial.to === undefined ? null : partial.to,
    state: partial.state ?? 'ok',
    label: partial.label ?? null,
  }
}

describe('useGraph', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('mappit vidimye nody i ok-ryobra; removed edge ne risuyetsya vovse', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    const tags: Tag[] = [{ id: 't1', name: 'vazhnoe', color: '#f00' }]

    c.canvas = canvas()
    c.tags = tags
    c.edges = [
      edge({ id: 'e-ok', from: 'n1', to: 'n2', state: 'ok', type: 'indirect' }),
      edge({ id: 'e-ind', from: 'n1', to: 'n2', state: 'ok', type: 'indirect' }),
      edge({
        id: 'e-removed',
        from: 'n1',
        to: null,
        state: 'removed',
        type: 'indirect',
        label: '[[deleted]]',
      }),
      edge({ id: 'e-hidden', from: 'n1', to: 'n3', state: 'ok' }),
    ]
    n.setNodes([
      node({ id: 'n1', title: 'A', importance: 3, tags: ['vazhnoe'] }),
      node({ id: 'n2', title: 'B' }),
      node({ id: 'n3', title: 'C', isRelevant: false }),
    ])

    const g = useGraph()

    expect(g.flowNodes.value.map((x) => x.id)).toEqual(['n1', 'n2'])
    expect(g.flowNodes.value[0]?.draggable).toBe(false)
    expect(g.flowNodes.value[0]?.data).toMatchObject({ tagColors: { vazhnoe: '#f00' } })
    // Удалённая/битая связь не рисуется вовсе — ни линии, ни узла-заглушки.
    expect(g.flowEdges.value.map((x) => x.id).sort()).toEqual(['e-ind', 'e-ok'])
    const indirect = g.flowEdges.value.find((x) => x.id === 'e-ind')
    expect(indirect?.class).toContain('canvas-edge--indirect')
    // Стрелка сплошная: пунктир больше не задаётся.
    expect(indirect?.style ?? undefined).toBeUndefined()
    expect(g.flowEdges.value.find((x) => x.id === 'e-removed')).toBeUndefined()
  })

  it('galochka taga: zametki bez vsekh otmechennykh tagov poluprozrachny (AND)', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.tags = []
    c.edges = []
    n.setNodes([
      node({ id: 'n1', tags: ['red', 'blue'] }),
      node({ id: 'n2', tags: ['red'] }),
      node({ id: 'n3', tags: [] }),
    ])

    // Фильтр пуст — никто не гаснет.
    let g = useGraph()
    expect(g.flowNodes.value.every((x) => !x.class?.includes('note-flow-node--dimmed'))).toBe(true)

    // Один отмеченный тег: без него — гаснет.
    n.toggleHighlightTag('red')
    g = useGraph()
    expect(g.flowNodes.value.find((x) => x.id === 'n1')?.class ?? '').not.toContain(
      'note-flow-node--dimmed'
    )
    expect(g.flowNodes.value.find((x) => x.id === 'n2')?.class ?? '').not.toContain(
      'note-flow-node--dimmed'
    )
    expect(g.flowNodes.value.find((x) => x.id === 'n3')?.class ?? '').toContain(
      'note-flow-node--dimmed'
    )

    // AND: два отмеченных тега — n2 (только red) тоже гаснет.
    n.toggleHighlightTag('blue')
    g = useGraph()
    expect(g.flowNodes.value.find((x) => x.id === 'n1')?.class ?? '').not.toContain(
      'note-flow-node--dimmed'
    )
    expect(g.flowNodes.value.find((x) => x.id === 'n2')?.class ?? '').toContain(
      'note-flow-node--dimmed'
    )
  })

  it('snimaet klass priglusheniya, kogda filtry sbrasivayutsya', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.tags = []
    c.edges = []
    n.setNodes([node({ id: 'n1', tags: ['red'] }), node({ id: 'n2', tags: [] })])

    // Фильтр пуст — ключ class всё равно присутствует (пустая строка).
    let g = useGraph()
    expect(g.flowNodes.value.every((x) => 'class' in x)).toBe(true)

    // Галочка тега гасит n2.
    n.toggleHighlightTag('red')
    g = useGraph()
    expect(g.flowNodes.value.find((x) => x.id === 'n2')?.class ?? '').toContain(
      'note-flow-node--dimmed'
    )

    // Сброс фильтра: ключ class обязателен и пуст — иначе Vue Flow мержит
    // ноду через Object.assign и класс приглушения «залипает» навсегда.
    n.resetFilters()
    g = useGraph()
    const cleared = g.flowNodes.value.find((x) => x.id === 'n2')
    expect(cleared).toHaveProperty('class')
    expect(cleared?.class ?? '').not.toContain('note-flow-node--dimmed')
    expect(g.flowNodes.value.every((x) => 'class' in x)).toBe(true)
  })

  it('rebro ot priglushennoy zametki poluchaet canvas-edge--dimmed', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.tags = []
    c.edges = [
      edge({ id: 'e-1', from: 'n1', to: 'n2', state: 'ok', type: 'indirect', label: null }),
      edge({ id: 'e-2', from: 'n2', to: 'n3', state: 'ok', type: 'indirect', label: null }),
    ]
    n.setNodes([
      node({ id: 'n1', tags: [] }),
      node({ id: 'n2', tags: ['red'] }),
      node({ id: 'n3', tags: ['red'] }),
    ])

    // Фильтр пуст — ни одно ребро не гаснет.
    let g = useGraph()
    expect(g.flowEdges.value.every((x) => !x.class?.includes('canvas-edge--dimmed'))).toBe(true)

    // n1 без отмеченного тега гаснет → e-1 (источник n1) гаснет,
    // e-2 (источник n2 с тегом) — нет.
    n.toggleHighlightTag('red')
    g = useGraph()
    expect(g.flowEdges.value.find((x) => x.id === 'e-1')?.class ?? '').toContain(
      'canvas-edge--dimmed'
    )
    expect(g.flowEdges.value.find((x) => x.id === 'e-2')?.class ?? '').not.toContain(
      'canvas-edge--dimmed'
    )
  })

  it('vazhnost bez vybrannogo urovnya priglushaet zametku (ne pryachet)', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.tags = []
    c.edges = [
      edge({ id: 'e-1', from: 'n1', to: 'n2', state: 'ok', type: 'indirect', label: null }),
    ]
    n.setNodes([node({ id: 'n1', importance: 1 }), node({ id: 'n2', importance: 3 })])

    // Все уровни включены — никто не гаснет.
    let g = useGraph()
    expect(g.flowNodes.value.map((x) => x.id)).toEqual(['n1', 'n2'])
    expect(g.flowNodes.value.every((x) => !x.class?.includes('note-flow-node--dimmed'))).toBe(true)

    // Уровень 1 выключен: n1 гаснет, но остаётся видимой; ребро от неё тоже.
    n.setImportanceEnabled(1, false)
    g = useGraph()
    expect(g.flowNodes.value.map((x) => x.id)).toEqual(['n1', 'n2'])
    expect(g.flowNodes.value.find((x) => x.id === 'n1')?.class ?? '').toContain(
      'note-flow-node--dimmed'
    )
    expect(g.flowNodes.value.find((x) => x.id === 'n2')?.class ?? '').not.toContain(
      'note-flow-node--dimmed'
    )
    expect(g.flowEdges.value.find((x) => x.id === 'e-1')?.class ?? '').toContain(
      'canvas-edge--dimmed'
    )
  })

  it('priglushenie po tagam i vazhnosti dayot odin klass (ne stakayetsya)', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.tags = []
    c.edges = []
    // n1: важность выключена И тега нет — оба условия гасят сразу.
    n.setNodes([
      node({ id: 'n1', importance: 1, tags: [] }),
      node({ id: 'n2', importance: 3, tags: ['red'] }),
    ])
    n.setImportanceEnabled(1, false)
    n.toggleHighlightTag('red')

    const g = useGraph()

    const n1 = g.flowNodes.value.find((x) => x.id === 'n1')
    // Ровно один класс гашения — opacity не стакается (0.35, а не 0.1225).
    expect(n1?.class ?? '').toContain('note-flow-node--dimmed')
    expect(n1?.class?.match(/note-flow-node--dimmed/g)).toHaveLength(1)
    // n2: важность 3 включена и тег red отмечен — не гаснет.
    expect(g.flowNodes.value.find((x) => x.id === 'n2')?.class ?? '').not.toContain(
      'note-flow-node--dimmed'
    )
  })

  it('peredaet vysotu nody: fixirovannaya — height + fixedHeight, avto — bez height', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.tags = []
    c.edges = []
    n.setNodes([node({ id: 'n1', height: 160 }), node({ id: 'n2' })])

    const g = useGraph()

    const fixed = g.flowNodes.value.find((x) => x.id === 'n1')
    expect(fixed?.height).toBe(160)
    expect(fixed?.data).toMatchObject({ fixedHeight: true })

    const auto = g.flowNodes.value.find((x) => x.id === 'n2')
    expect(auto?.height).toBeUndefined()
    expect(auto?.data).toMatchObject({ fixedHeight: false })
  })

  it('udalennye ryobra (state=removed) ne sozdayut ni ghost-nody, ni ryober', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.tags = []
    c.edges = [
      edge({
        id: 'e-ghost',
        from: 'n1',
        to: 'n-deleted',
        state: 'removed',
        type: 'indirect',
        label: null,
      }),
      edge({
        id: 'e-dangling',
        from: 'n1',
        to: null,
        state: 'removed',
        type: 'indirect',
        label: '[[gone]]',
      }),
    ]
    n.setNodes([node({ id: 'n1', title: 'A', x: 10, y: 20, width: 220 })])

    const g = useGraph()

    expect(g.flowNodes.value.map((x) => x.id)).toEqual(['n1'])
    expect(g.flowEdges.value).toHaveLength(0)
  })

  it('v rezhime editableLayout delaet nody peretaskivaemymi po pravam (owner kanvasa)', () => {
    const c = useCanvasStore()
    const n = useNotesStore()
    c.canvas = canvas()
    c.edges = []
    c.tags = []
    n.setNodes([node({ id: 'n1', authorId: 'u-2' }), node({ id: 'n2', authorId: 'u-1' })])

    const g = useGraph({ editableLayout: true })

    expect(g.flowNodes.value.every((x) => x.draggable)).toBe(true)
    expect(g.flowNodes.value.every((x) => x.selectable)).toBe(true)
  })
})
