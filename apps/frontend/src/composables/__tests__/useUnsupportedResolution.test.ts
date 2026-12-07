// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, type Ref } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { useUnsupportedResolution } from '../useUnsupportedResolution'

const DEFAULT_WIDTH = 1024
const DEFAULT_HEIGHT = 768

let originalWidth = DEFAULT_WIDTH
let originalHeight = DEFAULT_HEIGHT

function setViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  Object.defineProperty(window, 'innerHeight', {
    value: height,
    configurable: true,
    writable: true,
  })
}

function resizeTo(width: number, height: number): void {
  setViewport(width, height)
  window.dispatchEvent(new Event('resize'))
}

/** Хост монтирует комопозабл внутри setup — иначе onMounted не сработает. */
function mountHost(): { wrapper: VueWrapper; unsupported: Ref<boolean> } {
  let unsupported!: Ref<boolean>
  const wrapper = mount(
    defineComponent({
      setup() {
        unsupported = useUnsupportedResolution()
        return () => h('div')
      },
    })
  )
  return { wrapper, unsupported }
}

beforeEach(() => {
  originalWidth = window.innerWidth
  originalHeight = window.innerHeight
  setViewport(DEFAULT_WIDTH, DEFAULT_HEIGHT)
})

afterEach(() => {
  setViewport(originalWidth, originalHeight)
})

describe('useUnsupportedResolution', () => {
  it('поддерживаемое окно (1024×768) — false', () => {
    const { unsupported } = mountHost()
    expect(unsupported.value).toBe(false)
  })

  it('ширина меньше 236px — true, ровно 236px — false', () => {
    const { wrapper, unsupported } = mountHost()

    resizeTo(235, DEFAULT_HEIGHT)
    expect(unsupported.value).toBe(true)

    resizeTo(236, DEFAULT_HEIGHT)
    expect(unsupported.value).toBe(false)

    wrapper.unmount()
  })

  it('высота меньше 420px — true, ровно 420px — false', () => {
    const { wrapper, unsupported } = mountHost()

    resizeTo(DEFAULT_WIDTH, 419)
    expect(unsupported.value).toBe(true)

    resizeTo(DEFAULT_WIDTH, 420)
    expect(unsupported.value).toBe(false)

    wrapper.unmount()
  })

  it('компактный экран — сразу true без промежуточного значения', () => {
    setViewport(200, 400)
    const { unsupported } = mountHost()
    expect(unsupported.value).toBe(true)
  })

  it('после размонтирования resize больше не обновляет значение', () => {
    const { wrapper, unsupported } = mountHost()
    wrapper.unmount()

    resizeTo(200, 400)
    expect(unsupported.value).toBe(false)
  })
})
