/**
 * Авто-имя заметки при создании: «Заметка 1», «Заметка 2»… / «Note 1»…
 * (docs/ui-ux.md §2).
 *
 * Номер = максимальный суффикс среди существующих заголовков + 1: дубликатов
 * не будет даже после удалений. Шаблон берётся из локали как сообщение с
 * плейсхолдером {n} (например, t('note.autoTitle', { n: '{n}' }) → «Заметка {n}»).
 */

/** Экранирует метасимволы RegExp в литеральной части шаблона. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** «Заметка {n}» → /^Заметка (\d+)$/. */
function templateToRegExp(template: string): RegExp {
  const parts = template.split('{n}')
  const source = parts.map(escapeRegExp).join('(\\d+)')
  return new RegExp(`^${source}$`)
}

/**
 * @param existing Заголовки уже существующих заметок канваса.
 * @param template Локализованный шаблон с плейсхолдером {n}.
 * @return Локализованное имя со следующим номером (от 1).
 */
export function nextAutoTitle(existing: readonly string[], template: string): string {
  const pattern = templateToRegExp(template)
  let max = 0
  for (const title of existing) {
    const match = pattern.exec(title)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return template.split('{n}').join(String(max + 1))
}
