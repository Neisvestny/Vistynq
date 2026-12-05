import { nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'

/** Отступ от краёв экрана, когда панель зажимается в вьюпорт. */
const EDGE_PX = 8
/** Зазор между триггером и панелью. */
const GAP_PX = 6
/** Потолок панели, если она не влезает ни снизу, ни сверху. */
const MIN_HEIGHT_PX = 160
/** Брейкпоинт мобильной раскладки: там панель привязывает CSS (screens.css). */
const MOBILE_QUERY = '(max-width: 767px)'

/**
 * Стили панели. Отдаются только CSS-переменные (`--panel-*`), а не сами
 * свойства `left/top` — иначе инлайн-стиль перебил бы мобильный media query
 * в screens.css и пришлось бы чистить его вручную на брейкпоинте.
 */
export type PopoverPanelStyle = Record<string, string>

export interface UsePopoverPositionOptions {
  /** Открыта ли панель (на ней же держится `v-if`). */
  open: Ref<boolean>
  /** Корень `.canvas-popover` — позиционирующий предок панели. */
  root: Ref<HTMLElement | null>
  /** Кнопка-триггер, к которой панель привязывается. */
  trigger: Ref<HTMLElement | null>
  /** Сама панель (null, пока не открыта). */
  panel: Ref<HTMLElement | null>
  /** Каким краем панель встаёт к триггеру: `end` — правым (кнопки в правой части шапки). */
  align?: 'start' | 'end'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Держит выпадающую панель внутри экрана: зажимает её по горизонтали к краям
 * вьюпорта, переворачивает над триггером, если снизу не хватает места, иначе
 * ограничивает высоту (список внутри и так скроллится).
 *
 * На экранах <768px расчёт пропускается: панель целиком расставляет CSS
 * (встаёт над нижним рядом кнопок).
 */
export function usePopoverPosition({
  open,
  root,
  trigger,
  panel,
  align = 'start',
}: UsePopoverPositionOptions) {
  // Скрыт (opacity, а не visibility: скрытый через visibility элемент не
  // принимает фокус), пока не измерен: иначе на кадр мелькнет панель без зажима.
  const style = ref<PopoverPanelStyle>({ opacity: '0' })
  /** Токен против гонки: отменяет update, начатый до закрытия/нового ресайза. */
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
    // Рост панели (созданный тег, открытый редактор) — тоже повод пересчитать.
    observer = new ResizeObserver(() => void update())
  }

  async function update(): Promise<void> {
    const token = ++seq
    if (!open.value) {
      style.value = { opacity: '0' }
      return
    }
    if (isMobile()) {
      // На телефоне местоположение целиком задаёт screens.css.
      style.value = {}
      return
    }

    // Дождаться рендера панели с геометрией по умолчанию.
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
    // Естественная высота без потолка: max-height не растягивает бокс, а
    // scrollHeight отдаёт полную высоту контента — так измерение не мутирует
    // DOM и не будит ResizeObserver собственным изменением размера.
    const height = Math.max(panelEl.offsetHeight, panelEl.scrollHeight)

    // Горизонталь: панель стоит к триггеру своим краем и зажимается в экран.
    const minLeft = EDGE_PX - rootRect.left
    const maxLeft = window.innerWidth - EDGE_PX - rootRect.left - width
    const desiredLeft =
      (align === 'end' ? triggerRect.right - width : triggerRect.left) - rootRect.left
    const left = clamp(desiredLeft, Math.min(minLeft, maxLeft), Math.max(minLeft, maxLeft))

    // Вертикаль: сначала под триггером, иначе — над ним, иначе потолок высоты.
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
      // Панель размонтируется: обнулить переменные, чтобы при следующем
      // открытии она не показалась на старых координатах.
      seq++
      observer?.disconnect()
      style.value = { opacity: '0' }
    },
    { immediate: true }
  )

  onMounted(() => {
    window.addEventListener('resize', onViewportChange)
    // Скролл со capture: панель живёт в шапке, но скроллить может предок.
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
