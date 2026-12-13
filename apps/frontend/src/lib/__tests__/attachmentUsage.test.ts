import { describe, expect, it } from 'vitest'
import {
  attachmentUrlPath,
  isAttachmentUsed,
  removeMarkdownLinksTo,
  replaceAttachmentUrl,
  sameAttachmentUrl,
} from '../attachmentUsage'

const URL_A = 'https://cdn.example/canvases/c1/notes/n1/aaa.png'
const URL_B = 'https://cdn.example/canvases/c1/notes/n1/bbb.png'

describe('attachmentUrlPath', () => {
  it('отрезает query и hash presigned-URL', () => {
    expect(attachmentUrlPath(`${URL_A}?X-Amz-Signature=abc#frag`)).toBe(
      '/canvases/c1/notes/n1/aaa.png'
    )
  })

  it('относительный путь остаётся путём', () => {
    expect(attachmentUrlPath('/storage/canvases/c1/notes/n1/aaa.png?sig=1')).toBe(
      '/storage/canvases/c1/notes/n1/aaa.png'
    )
  })

  it('пустой URL — пустая строка', () => {
    expect(attachmentUrlPath('')).toBe('')
    expect(attachmentUrlPath('   ')).toBe('')
  })
})

describe('sameAttachmentUrl', () => {
  it('сравнивает без query: переподписанный URL — тот же файл', () => {
    expect(sameAttachmentUrl(`${URL_A}?sig=old`, `${URL_A}?sig=new`)).toBe(true)
  })

  it('разные файлы — не равны', () => {
    expect(sameAttachmentUrl(URL_A, URL_B)).toBe(false)
  })

  it('пустой URL не равен ничему', () => {
    expect(sameAttachmentUrl('', URL_A)).toBe(false)
  })
})

describe('isAttachmentUsed', () => {
  it('истина, когда картинка вставлена в тело (даже с другим подписанным query)', () => {
    const body = `Текст\n\n![aaa.png](${URL_A}?X-Amz-Signature=old)\n\nКонец`
    expect(isAttachmentUsed({ url: `${URL_A}?X-Amz-Signature=new` }, body)).toBe(true)
  })

  it('истина для обычной markdown-ссылки на файл', () => {
    expect(isAttachmentUsed({ url: URL_A }, `[открыть](${URL_A})`)).toBe(true)
  })

  it('ложь, когда в теле только другой файл', () => {
    expect(isAttachmentUsed({ url: URL_A }, `![bbb.png](${URL_B})`)).toBe(false)
  })

  it('ложь для пустого или отсутствующего тела', () => {
    expect(isAttachmentUsed({ url: URL_A }, '')).toBe(false)
    expect(isAttachmentUsed({ url: URL_A }, null)).toBe(false)
    expect(isAttachmentUsed({ url: URL_A }, undefined)).toBe(false)
  })
})

describe('replaceAttachmentUrl', () => {
  it('подменяет destination у картинки на свежий presigned-URL', () => {
    const body = `До\n\n![aaa.png](${URL_A}?sig=old)\n\nКонец`
    const result = replaceAttachmentUrl(body, `${URL_A}?sig=old`, `${URL_A}?sig=new`)

    expect(result).toBe(`До\n\n![aaa.png](${URL_A}?sig=new)\n\nКонец`)
  })

  it('подменяет и обычную ссылку, сохраняя заголовок', () => {
    const body = `[файл](${URL_A}?sig=old "подпись")`
    const result = replaceAttachmentUrl(body, `${URL_A}?sig=old`, `${URL_A}?sig=new`)

    expect(result).toBe(`[файл](${URL_A}?sig=new "подпись")`)
  })

  it('совпадение по path: подпись в запросе может отличаться', () => {
    const body = `![aaa.png](${URL_A}?X-Amz-Signature=stale)`
    const result = replaceAttachmentUrl(body, `${URL_A}?X-Amz-Signature=other`, `${URL_A}?fresh=1`)

    expect(result).toBe(`![aaa.png](${URL_A}?fresh=1)`)
  })

  it('чужие ссылки и внешние URL не трогает', () => {
    const body = `![bbb.png](${URL_B}?sig=1)\n\n[сайт](https://example.com/page?x=1)`
    const result = replaceAttachmentUrl(body, `${URL_A}?sig=old`, `${URL_A}?sig=new`)

    expect(result).toBe(body)
  })

  it('без совпадений или с пустым URL возвращает исходный текст', () => {
    const body = `![bbb.png](${URL_B}?sig=1)`
    expect(replaceAttachmentUrl(body, '', `${URL_A}?sig=new`)).toBe(body)
    expect(replaceAttachmentUrl(body, URL_A, `${URL_A}?sig=new`)).toBe(body)
    expect(replaceAttachmentUrl('', URL_A, `${URL_A}?sig=new`)).toBe('')
  })
})

describe('removeMarkdownLinksTo', () => {
  it('убирает картинку и ссылку на файл, сохраняя остальной текст', () => {
    const body = `До\n\n![aaa.png](${URL_A}?sig=1)\n\nСсылка: [файл](${URL_A}?sig=2)\n\nДругое: [б](${URL_B})`
    const result = removeMarkdownLinksTo(body, URL_A)

    expect(result).not.toContain('aaa.png')
    expect(result).toContain('До')
    expect(result).toContain('Ссылка:')
    expect(result).toContain(`[б](${URL_B})`)
  })

  it('схлопывает пустые строки, оставшиеся после удаления', () => {
    expect(removeMarkdownLinksTo(`А\n\n![x](${URL_A})\n\nБ`, URL_A)).toBe('А\n\nБ')
  })

  it('без совпадений возвращает исходный текст без изменений', () => {
    const body = 'Просто текст\n\n\n\nс пустыми строками'
    expect(removeMarkdownLinksTo(body, URL_A)).toBe(body)
    expect(removeMarkdownLinksTo(`[б](${URL_B})`, URL_A)).toBe(`[б](${URL_B})`)
  })
})
