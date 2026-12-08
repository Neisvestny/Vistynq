const ESCAPED_WIKI_LINK_RE = /\\\[\\\[([^[\]\n]+)\\\]\\\]/g

export interface WikiLinkToken {
  token: string
  link: string
}

export interface PreparedMarkdown {
  markdown: string
  wikiLinks: WikiLinkToken[]
}

export function normalizeMarkdown(value: string): string {
  const lf = value.replace(/\r\n?/g, '\n')
  if (lf === '' || lf.endsWith('\n')) return lf
  return `${lf}\n`
}

export function prepareMarkdownForEditor(value: string): PreparedMarkdown {
  return { markdown: normalizeMarkdown(value), wikiLinks: [] }
}

export function restoreWikiLinks(value: string, wikiLinks: WikiLinkToken[] = []): string {
  let result = value
  for (const { token, link } of wikiLinks) {
    result = result.split(token).join(link)
  }

  return result.replace(ESCAPED_WIKI_LINK_RE, (_match, body: string) => `[[${body}]]`)
}

export function toStoredMarkdown(value: string, wikiLinks: WikiLinkToken[] = []): string {
  return normalizeMarkdown(restoreWikiLinks(value, wikiLinks))
}
