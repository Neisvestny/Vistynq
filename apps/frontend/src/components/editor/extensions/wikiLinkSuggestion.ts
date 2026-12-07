import { shift } from '@floating-ui/dom'
import { Extension } from '@tiptap/core'
import { VueRenderer } from '@tiptap/vue-3'
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion'
import type { Editor } from '@tiptap/core'
import WikiLinkList, { type WikiLinkItem } from '@/components/editor/WikiLinkList.vue'

export interface WikiLinkSuggestionOptions {
  /** Vozvrashchaet kandidaty zametok dlya avtodopolneniya. */
  getItems: (query: string) => WikiLinkItem[]
}

/** Отступ от краёв вьюпорта при зажатии попапа в экран. */
const POPUP_EDGE_PX = 8
/** Зазор между кареткой и попапом. */
const POPUP_GAP_PX = 4
/** Потолки списка (см. .wiki-link-list) — фолбэк, пока контейнер не отрисован. */
const POPUP_FALLBACK_WIDTH_PX = 360
const POPUP_FALLBACK_HEIGHT_PX = 240

export interface PopupAnchor {
  left: number
  top: number
  bottom: number
}

export interface PopupSize {
  width: number
  height: number
}

export interface Viewport {
  width: number
  height: number
}

function clamp(value: number, min: number, max: number): number {
  // Симметрично usePopoverPosition: если места впритык — держимся min.
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/**
 * Позиция попапа [[...]]-ссылки, зажатая в вьюпорт. По горизонтали — не ближе
 * EDGE к краю: список шириной до 360px у правого края редактора иначе вылезал
 * за экран. По вертикали — под кареткой, а если снизу не влезает, то над ней;
 * если не влезает ни там, ни там, — прижимается к верхнему краю с урезанной
 * высотой (список и так скроллится). maxWidth/maxHeight != null означает,
 * что контейнер нужно ужать под доступное место.
 */
export function computeWikiLinkPopupPosition(
  anchor: PopupAnchor,
  size: PopupSize,
  viewport: Viewport
): { left: number; top: number; maxWidth: number | null; maxHeight: number | null } {
  const width = Math.min(size.width, viewport.width - 2 * POPUP_EDGE_PX)
  const height = Math.min(size.height, viewport.height - 2 * POPUP_EDGE_PX)
  const left = clamp(anchor.left, POPUP_EDGE_PX, viewport.width - POPUP_EDGE_PX - width)

  const spaceBelow = viewport.height - POPUP_EDGE_PX - anchor.bottom
  const spaceAbove = anchor.top - POPUP_EDGE_PX
  let top: number
  if (height + POPUP_GAP_PX <= spaceBelow) {
    top = anchor.bottom + POPUP_GAP_PX
  } else if (height + POPUP_GAP_PX <= spaceAbove) {
    top = anchor.top - POPUP_GAP_PX - height
  } else {
    top = POPUP_EDGE_PX
  }

  return {
    left,
    top,
    maxWidth: width < size.width ? width : null,
    maxHeight: height < size.height ? height : null,
  }
}

type SuggestionRenderer = {
  onStart: (props: SuggestionProps<WikiLinkItem>) => void
  onUpdate: (props: SuggestionProps<WikiLinkItem>) => void
  onKeyDown: (props: { event: KeyboardEvent }) => boolean
  onExit: (props: SuggestionProps<WikiLinkItem>) => void
}

function renderSuggestion(): SuggestionRenderer {
  let component: VueRenderer | null = null
  let cleanup: (() => void) | null = null
  let container: HTMLDivElement | null = null
  let manualPositioning = false

  const updateManualPosition = (props: SuggestionProps<WikiLinkItem>) => {
    const rect = props.clientRect?.()
    if (!rect || !container) return
    const box = container.getBoundingClientRect()
    const position = computeWikiLinkPopupPosition(
      { left: rect.left, top: rect.top, bottom: rect.bottom },
      // Контейнер только что создан и ещё не отмерен — берём потолки списка.
      {
        width: box.width || POPUP_FALLBACK_WIDTH_PX,
        height: box.height || POPUP_FALLBACK_HEIGHT_PX,
      },
      { width: window.innerWidth, height: window.innerHeight }
    )
    container.style.left = `${Math.round(position.left)}px`
    container.style.top = `${Math.round(position.top)}px`
    container.style.maxWidth =
      position.maxWidth !== null ? `${Math.round(position.maxWidth)}px` : ''
    container.style.maxHeight =
      position.maxHeight !== null ? `${Math.round(position.maxHeight)}px` : ''
    container.style.overflow = position.maxHeight !== null ? 'auto' : ''
  }

  const destroy = () => {
    cleanup?.()
    cleanup = null
    component?.destroy()
    component = null
    container?.remove()
    container = null
    manualPositioning = false
  }

  return {
    onStart(props) {
      if (!props.clientRect) return

      console.debug('[wikiLinkSuggestion] onStart', {
        itemsCount: props.items?.length ?? 0,
        hasCommand: typeof props.command === 'function',
        query: props.query,
      })

      component = new VueRenderer(WikiLinkList, {
        props,
        editor: props.editor,
      })

      container = document.createElement('div')
      container.style.zIndex = '1200'
      container.appendChild(component.element as HTMLElement)

      const maybeMount = (
        props as unknown as { mount?: (el: HTMLElement, opts?: unknown) => () => void }
      ).mount

      if (typeof maybeMount === 'function') {
        // Managed positioning: mount appends and positions the element.
        cleanup = maybeMount(container)
      } else {
        manualPositioning = true
        container.style.position = 'fixed'
        container.style.left = '0'
        container.style.top = '0'
        document.body.appendChild(container)
        updateManualPosition(props)
        const onScroll = () => updateManualPosition(props)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onScroll)
        cleanup = () => {
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', onScroll)
        }
      }
    },
    onUpdate(props) {
      component?.updateProps(props)
      if (manualPositioning) updateManualPosition(props)
    },
    onKeyDown(props) {
      if (props.event.key === 'Escape') {
        destroy()
        return true
      }
      const ref = component?.ref as { onKeyDown?: (event: KeyboardEvent) => boolean } | undefined
      try {
        return ref?.onKeyDown?.(props.event) ?? false
      } catch (error) {
        console.error('[wikiLinkSuggestion] onKeyDown failed:', error)
        return false
      }
    },
    onExit() {
      destroy()
    },
  }
}

export const WikiLinkSuggestion = Extension.create<WikiLinkSuggestionOptions>({
  name: 'wikiLinkSuggestion',

  addOptions() {
    return {
      getItems: () => [],
    }
  },

  addProseMirrorPlugins() {
    const getItems = this.options.getItems

    return [
      Suggestion<WikiLinkItem>({
        editor: this.editor,
        char: '[',
        allowSpaces: true,
        startOfLine: false,
        allow: ({ state, range }) =>
          state.doc.textBetween(range.from, range.from + 2, '\n', '\0') === '[[',
        items: ({ query }) => {
          // char '[' => query posle triggera: "[foo" dlya vvoda "[[foo"
          if (!query.startsWith('[')) return []
          const search = query.slice(1).trim().toLowerCase()
          const items = getItems(search)
          if (!search) return items.slice(0, 20)
          return items
            .filter(
              (item) =>
                item.title.toLowerCase().includes(search) || item.id.toLowerCase().includes(search)
            )
            .slice(0, 20)
        },
        command: ({ editor, range, props }) => {
          insertWikiLink(editor, range, props)
        },
        // flip (включён по умолчанию) открывает список над кареткой, если снизу
        // не влезает; shift зажимает его горизонтально в экран — без него
        // список шириной до 360px у правого края редактора вылезал за край.
        floatingUi: { middleware: [shift({ padding: POPUP_EDGE_PX })] },
        render: renderSuggestion,
      }),
    ]
  },
})

function insertWikiLink(editor: Editor, range: { from: number; to: number }, item: WikiLinkItem) {
  editor
    .chain()
    .focus()
    .insertContentAt(range, {
      type: 'wikiLink',
      attrs: {
        noteId: item.id,
        label: item.title || item.id,
      },
    })
    .run()
}
