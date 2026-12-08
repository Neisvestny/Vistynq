// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { useVueFlow, type Node, type NodeChange } from '@vue-flow/core'
import { createTestI18n } from '@/test/i18n'
import type { NoteNodeData } from '@/components/canvas/NoteNode.vue'
import CanvasBoard from '../CanvasBoard.vue'

class NoopResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

class StubMatrix {
  a = 1
  b = 0
  c = 0
  d = 1
  e = 0
  f = 0
  m22 = 1
  isIdentity = true
}

const GLOBAL_STUBS: Record<string, unknown> = {
  ResizeObserver: NoopResizeObserver,
  DOMMatrixReadOnly: StubMatrix,
  DOMMatrix: StubMatrix,
  WebKitCSSMatrix: StubMatrix,
}

beforeAll(() => {
  for (const [name, value] of Object.entries(GLOBAL_STUBS)) {
    vi.stubGlobal(name, value)
    ;(window as unknown as Record<string, unknown>)[name] = value
  }
})

afterAll(() => {
  vi.unstubAllGlobals()
})

type Flow = ReturnType<typeof useVueFlow>

let wrapper: VueWrapper | null = null
let flow: Flow | null = null
let changes: NodeChange[] = []

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  flow = null
  changes = []
  document.body.innerHTML = ''
})

function makeNode(): Node<NoteNodeData> {
  return {
    id: 'n1',
    type: 'note',
    position: { x: 0, y: 0 },
    selected: true,
    data: { title: 'Заметка', importance: 3, tags: [], tagColors: {} },
  }
}

const Probe = defineComponent({
  setup() {
    flow = useVueFlow()
    return () =>
      h(CanvasBoard, {
        nodes: [makeNode()],
        edges: [],
        onNodesChange: (payload: NodeChange[]) => changes.push(...payload),
      })
  },
})

async function mountBoard(): Promise<VueWrapper> {
  wrapper = mount(Probe, {
    global: { plugins: [createTestI18n()] },
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

function pressBackspace(): void {
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', bubbles: true })
  )
}

describe('CanvasBoard: Backspace не удаляет ноду', () => {
  it('у Vue Flow выключен встроенный delete-key-code', async () => {
    await mountBoard()

    expect(flow).not.toBeNull()
    expect(flow?.nodes.value.map((node) => node.id)).toContain('n1')
    expect(flow?.deleteKeyCode.value).toBeNull()
  })

  it('нода выделена — путь удаления по Backspace активен', async () => {
    await mountBoard()

    expect(flow?.findNode('n1')?.selected).toBe(true)
  })

  it('Backspace при выделенной ноде не удаляет её и не шлёт remove-change', async () => {
    const board = await mountBoard()

    pressBackspace()
    await nextTick()
    await flushPromises()

    expect(flow?.nodes.value.map((node) => node.id)).toContain('n1')
    expect(board.findAll('.vue-flow__node')).toHaveLength(1)

    expect(changes.some((change) => change.type === 'remove')).toBe(false)
  })
})
