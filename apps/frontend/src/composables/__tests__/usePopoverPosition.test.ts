// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, type Ref } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { usePopoverPosition, type PopoverPanelStyle } from '../usePopoverPosition'

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

function stubGeometry(
  el: HTMLElement,
  box: DOMRect,
  offsetWidth?: number,
  offsetHeight?: number
): void {
  el.getBoundingClientRect = () => box
  if (offsetWidth !== undefined) {
    Object.defineProperty(el, 'offsetWidth', { value: offsetWidth, configurable: true })
  }
  if (offsetHeight !== undefined) {
    Object.defineProperty(el, 'offsetHeight', { value: offsetHeight, configurable: true })
  }
}

function stubMatchMedia(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn(() => ({
      matches,
      media: '(max-width: 767px)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  })
}

interface Harness {
  open: Ref<boolean>
  style: () => PopoverPanelStyle
  root: Ref<HTMLElement | null>
  trigger: Ref<HTMLElement | null>
  panel: Ref<HTMLElement | null>
}

const wrappers: VueWrapper[] = []

function mountHarness(align: 'start' | 'end' = 'end'): Harness {
  const open = ref(false)
  const root = ref<HTMLElement | null>(null)
  const trigger = ref<HTMLElement | null>(null)
  const panel = ref<HTMLElement | null>(null)
  const holder: { style: Ref<PopoverPanelStyle> } = { style: ref({}) }

  const Harness = defineComponent({
    setup() {
      const { panelStyle } = usePopoverPosition({ open, root, trigger, panel, align })
      holder.style = panelStyle
      return () =>
        h('div', { ref: root, class: 'canvas-popover' }, [
          h('button', { ref: trigger }),
          h('div', { ref: panel, class: 'canvas-popover__panel' }),
        ])
    },
  })

  wrappers.push(mount(Harness))
  return { open, style: () => holder.style.value, root, trigger, panel }
}

describe('usePopoverPosition', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true, writable: true })
    Object.defineProperty(window, 'innerHeight', {
      value: 800,
      configurable: true,
      writable: true,
    })
    stubMatchMedia(false)
  })

  afterEach(() => {
    wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
    vi.restoreAllMocks()
  })

  it('keeps the panel hidden until it is measured', () => {
    const harness = mountHarness()
    expect(harness.style()).toEqual({ opacity: '0' })
  })

  it('clamps the panel to the viewport when aligned to the trigger end', async () => {
    const harness = mountHarness('end')
    stubGeometry(harness.root.value as HTMLElement, rect(956, 10, 44, 44))
    stubGeometry(harness.trigger.value as HTMLElement, rect(956, 10, 44, 44))
    stubGeometry(harness.panel.value as HTMLElement, rect(0, 0, 0, 0), 420, 300)

    harness.open.value = true
    await flushPromises()

    const style = harness.style()
    expect(style['--panel-left']).toBe('-384px')
    expect(style['--panel-top']).toBe('50px')
    expect(style['--panel-max-h']).toBeUndefined()
    expect(style.opacity).toBe('1')
  })

  it('clamps a start-aligned panel that would overflow the right edge', async () => {
    const harness = mountHarness('start')
    stubGeometry(harness.root.value as HTMLElement, rect(600, 10, 44, 44))
    stubGeometry(harness.trigger.value as HTMLElement, rect(600, 10, 44, 44))
    stubGeometry(harness.panel.value as HTMLElement, rect(0, 0, 0, 0), 420, 300)

    harness.open.value = true
    await flushPromises()

    expect(harness.style()['--panel-left']).toBe('-28px')
  })

  it('flips the panel above the trigger when there is no room below', async () => {
    const harness = mountHarness('end')
    stubGeometry(harness.root.value as HTMLElement, rect(956, 700, 44, 44))
    stubGeometry(harness.trigger.value as HTMLElement, rect(956, 700, 44, 44))
    stubGeometry(harness.panel.value as HTMLElement, rect(0, 0, 0, 0), 420, 200)

    harness.open.value = true
    await flushPromises()

    const style = harness.style()
    expect(style['--panel-top']).toBe('-206px')
    expect(style['--panel-max-h']).toBeUndefined()
  })

  it('caps the height when the panel fits neither below nor above', async () => {
    const harness = mountHarness('end')
    stubGeometry(harness.root.value as HTMLElement, rect(956, 10, 44, 44))
    stubGeometry(harness.trigger.value as HTMLElement, rect(956, 10, 44, 44))
    stubGeometry(harness.panel.value as HTMLElement, rect(0, 0, 0, 0), 420, 900)

    harness.open.value = true
    await flushPromises()

    const style = harness.style()
    expect(style['--panel-max-h']).toBe('732px')
    expect(style['--panel-top']).toBe('50px')
  })

  it('skips the calculation on mobile — CSS owns the placement', async () => {
    stubMatchMedia(true)
    const harness = mountHarness()
    stubGeometry(harness.root.value as HTMLElement, rect(956, 700, 44, 44))
    stubGeometry(harness.trigger.value as HTMLElement, rect(956, 700, 44, 44))
    stubGeometry(harness.panel.value as HTMLElement, rect(0, 0, 0, 0), 420, 300)

    harness.open.value = true
    await flushPromises()

    expect(harness.style()).toEqual({})
  })

  it('resets the inline variables when the panel closes', async () => {
    const harness = mountHarness('end')
    stubGeometry(harness.root.value as HTMLElement, rect(956, 10, 44, 44))
    stubGeometry(harness.trigger.value as HTMLElement, rect(956, 10, 44, 44))
    stubGeometry(harness.panel.value as HTMLElement, rect(0, 0, 0, 0), 420, 300)

    harness.open.value = true
    await flushPromises()
    expect(harness.style()['--panel-left']).toBeDefined()

    harness.open.value = false
    await flushPromises()
    expect(harness.style()).toEqual({ opacity: '0' })
  })
})
