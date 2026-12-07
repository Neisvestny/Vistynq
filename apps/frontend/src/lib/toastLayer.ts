/**
 * Тосты лежат вне слоя модального диалога, но клик/фокус по ним не должен
 * закрывать диалог: reka-ui трактует pointerdown/focus вне контента как
 * «dismiss». Проверяем, не пришлось ли событие на вьюпорт уведомлений.
 */
export function isEventOnToast(event: { detail?: { originalEvent?: Event } | undefined }): boolean {
  const target = event.detail?.originalEvent?.target
  return target instanceof Element && target.closest('.ui-toast__viewport') !== null
}
