export function isEventOnToast(event: { detail?: { originalEvent?: Event } | undefined }): boolean {
  const target = event.detail?.originalEvent?.target
  return target instanceof Element && target.closest('.ui-toast__viewport') !== null
}
