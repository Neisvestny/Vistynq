function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function templateToRegExp(template: string): RegExp {
  const parts = template.split('{n}')
  const source = parts.map(escapeRegExp).join('(\\d+)')
  return new RegExp(`^${source}$`)
}

export function nextAutoTitle(existing: readonly string[], template: string): string {
  const pattern = templateToRegExp(template)
  let max = 0
  for (const title of existing) {
    const match = pattern.exec(title)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return template.split('{n}').join(String(max + 1))
}
