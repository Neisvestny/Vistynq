import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'

const EDGE_PX = 8
const GAP_PX = 6
const MIN_HEIGHT_PX = 160
const MOBILE_QUERY = '(max-width: 767px)'

export type PopoverPanelStyle = Record<string, string>

export interface UsePopoverPositionOptions {
  open: Ref<boolean>
  root: Ref<HTMLElement | null>
  trigger: Ref<HTMLElement | null>
  panel: Ref<HTMLElement | null>
  align?: 'start' | 'end'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

export function usePopoverPosition({
  open,
  root,
  trigger,
  panel,
  align = 'start',
}: UsePopoverPositionOptions) {
  const style = ref<PopoverPanelStyle>({ opacity: '0' })
  let seq = 0
  let mobileQuery: MediaQueryList | null = null
  let observer: ResizeObserver | null = null

  function isMobile(): boolean {
    if (!mobileQuery && typeof window.matchMedia === 'function') {
      mobileQuery = window.matchMedia(MOBILE_QUERY)
      mobileQuery.addEventListener('change', onViewportChange)
    }
    return mobileQuery?.matches ?? false
  }

  function ensureObserver(): void {
    if (observer || typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver(() => void update())
  }

  async function update(): Promise<void> {
    const token = ++seq
    if (!open.value) {
      style.value = { opacity: '0' }
      return
    }
    if (isMobile()) {
      style.value = {}
      return
    }

    await nextTick()
    if (token !== seq || !open.value) return

    const rootEl = root.value
    const triggerEl = trigger.value
    const panelEl = panel.value
    if (!rootEl || !triggerEl || !panelEl) return

    ensureObserver()
    observer?.observe(panelEl)

    const rootRect = rootEl.getBoundingClientRect()
    const triggerRect = triggerEl.getBoundingClientRect()
    const width = panelEl.offsetWidth
    const height = Math.max(panelEl.offsetHeight, panelEl.scrollHeight)

    const minLeft = EDGE_PX - rootRect.left
    const maxLeft = window.innerWidth - EDGE_PX - rootRect.left - width
    const desiredLeft =
      (align === 'end' ? triggerRect.right - width : triggerRect.left) - rootRect.left
    const left = clamp(desiredLeft, Math.min(minLeft, maxLeft), Math.max(minLeft, maxLeft))

    const minTop = EDGE_PX - rootRect.top
    const maxTop = window.innerHeight - EDGE_PX - rootRect.top
    const spaceBelow = window.innerHeight - EDGE_PX - triggerRect.bottom
    const spaceAbove = triggerRect.top - EDGE_PX

    let top: number
    let maxHeight: number | null = null

    if (height + GAP_PX <= spaceBelow) {
      top = triggerRect.bottom - rootRect.top + GAP_PX
    } else if (height + GAP_PX <= spaceAbove) {
      top = triggerRect.top - rootRect.top - GAP_PX - height
    } else if (spaceAbove >= spaceBelow) {
      maxHeight = Math.max(spaceAbove - GAP_PX, MIN_HEIGHT_PX)
      top = triggerRect.top - rootRect.top - GAP_PX - maxHeight
    } else {
      maxHeight = Math.max(spaceBelow - GAP_PX, MIN_HEIGHT_PX)
      top = triggerRect.bottom - rootRect.top + GAP_PX
    }

    const visibleHeight = maxHeight ?? height
    top = clamp(top, minTop, Math.max(minTop, maxTop - visibleHeight))

    const nextStyle: PopoverPanelStyle = {
      opacity: '1',
      '--panel-left': `${Math.round(left)}px`,
      '--panel-top': `${Math.round(top)}px`,
    }
    if (maxHeight !== null) nextStyle['--panel-max-h'] = `${Math.round(maxHeight)}px`
    style.value = nextStyle
  }

  function onViewportChange(): void {
    void update()
  }

  watch(
    open,
    (isOpen) => {
      if (isOpen) {
        void update()
        return
      }
      seq++
      observer?.disconnect()
      style.value = { opacity: '0' }
    },
    { immediate: true }
  )

  onMounted(() => {
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
    mobileQuery?.removeEventListener('change', onViewportChange)
    observer?.disconnect()
    observer = null
    seq++
  })

  return { panelStyle: style }
}
