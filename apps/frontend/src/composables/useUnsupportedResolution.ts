import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** Минимальная ширина окна канваса, px (включительно). */
export const MIN_CANVAS_WIDTH_PX = 236

/** Минимальная высота окна канваса, px (включительно). */
export const MIN_CANVAS_HEIGHT_PX = 420

/**
 * Экран «неподдерживаемое разрешение»: true, пока окно браузера уже
 * 236px или ниже 420px. Значение считается сразу при создании (без
 * мигания контента) и обновляется на resize.
 */
export function useUnsupportedResolution(): Ref<boolean> {
  const compute = (): boolean =>
    typeof window !== 'undefined' &&
    (window.innerWidth < MIN_CANVAS_WIDTH_PX || window.innerHeight < MIN_CANVAS_HEIGHT_PX)

  const unsupported = ref(compute())

  const sync = () => {
    unsupported.value = compute()
  }

  onMounted(() => window.addEventListener('resize', sync))
  onBeforeUnmount(() => window.removeEventListener('resize', sync))

  return unsupported
}
