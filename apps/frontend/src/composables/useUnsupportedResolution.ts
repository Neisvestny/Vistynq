import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

export const MIN_CANVAS_WIDTH_PX = 236

export const MIN_CANVAS_HEIGHT_PX = 420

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
