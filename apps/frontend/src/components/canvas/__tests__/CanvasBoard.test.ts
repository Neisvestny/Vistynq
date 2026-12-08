// @vitest-environment jsdom
/**
 * Регресс Backspace: у CanvasBoard отключён встроенный delete-key-code
 * Vue Flow (см. комментарий в CanvasBoard.vue). Хоткей удалял выделенные
 * ноды из ЛОКАЛЬНОГО стора — без правок и сервера; нода исчезала с канваса
 * до перезагрузки страницы. Удаление только через контекст-меню и Delete.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { useVueFlow, type Node, type NodeChange } from '@vue-flow/core'
import { createTestI18n } from '@/test/i18n'
import type { NoteNodeData } from '@/components/canvas/NoteNode.vue'
import CanvasBoard from '../CanvasBoard.vue'

/** jsdom не реализует ResizeObserver/DOMMatrix — vue-flow создаёт их при монтировании. */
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
  // vue-flow читает их и как window.X, и как глобальные имена.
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
/** Стор canvas'а: создаётся в setup probe-родителя и прокидывается в VueFlow через provide. */
let flow: Flow | null = null
/** Все nodes-change, дошедшие от CanvasBoard (ловим remove мимо контекст-меню/Delete). */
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
    // В приложении нода выделена кликом (CanvasViewPage передаёт selectable: true).
    selected: true,
    data: { title: 'Заметка', importance: 3, tags: [], tagColors: {} },
  }
}

/** Родитель вызывает useVueFlow() первым — так и делает CanvasBoard в проде. */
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
    // Стор действительно тот, что рендерит граф (иначе проверка ниже пустая).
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

    // Нода осталась и в сторе, и в DOM — сразу и после перезагрузки.
    expect(flow?.nodes.value.map((node) => node.id)).toContain('n1')
    expect(board.findAll('.vue-flow__node')).toHaveLength(1)

    // И никакого локального remove мимо контекст-меню/хоткея Delete.
    expect(changes.some((change) => change.type === 'remove')).toBe(false)
  })
})
