import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { notesApi } from '@/api/notes'
import { useWikiLinkStatuses } from '../useWikiLinkStatuses'

vi.mock('@/api/notes', () => ({
  notesApi: { linkStatuses: vi.fn() },
}))

const linkStatuses = vi.mocked(notesApi.linkStatuses)

const UUID_A = '3f1d2a4c-1111-4222-8333-444455556666'

const VISIBLE = [{ id: UUID_A, title: 'Видимая' }]

function makeStatuses(options: { canvasId?: string | null } = {}) {
  return useWikiLinkStatuses({
    candidates: () => VISIBLE,
    canvasId: () => (options.canvasId === undefined ? 'canvas-1' : options.canvasId),
  })
}

beforeEach(() => {
  linkStatuses.mockReset()
})

describe('useWikiLinkStatuses', () => {
  it('локально видимая цель — active без сетевого запроса', () => {
    const { statusMap, sync } = makeStatuses()

    sync([UUID_A, 'Видимая'])

    expect(statusMap.value.get(UUID_A)).toBe('active')
    expect(statusMap.value.get('Видимая')).toBe('active')
    expect(linkStatuses).not.toHaveBeenCalled()
  })

  it('нерезолвящиеся цели уходят одним батчем, результат применяется к карте', async () => {
    linkStatuses.mockResolvedValue({ archived: 'archived', gone: 'unavailable' })
    const { statusMap, sync } = makeStatuses()

    sync([UUID_A, 'archived', 'gone'])
    await flushPromises()

    expect(linkStatuses).toHaveBeenCalledTimes(1)
    expect(linkStatuses).toHaveBeenCalledWith('canvas-1', ['archived', 'gone'])
    expect(statusMap.value.get(UUID_A)).toBe('active')
    expect(statusMap.value.get('archived')).toBe('archived')
    expect(statusMap.value.get('gone')).toBe('unavailable')
  })

  it('цель, которой нет в ответе сервера, — unavailable', async () => {
    linkStatuses.mockResolvedValue({})
    const { statusMap, sync } = makeStatuses()

    sync(['missing'])
    await flushPromises()

    expect(statusMap.value.get('missing')).toBe('unavailable')
  })

  it('капсула не красится в ошибку при сбое сети и не шлёт повтор на каждое нажатие', async () => {
    linkStatuses.mockRejectedValue(new Error('network down'))
    const { statusMap, sync } = makeStatuses()

    sync(['ghost'])
    await flushPromises()
    expect(statusMap.value.get('ghost')).toBe('active')

    sync(['ghost'])
    await flushPromises()
    expect(linkStatuses).toHaveBeenCalledTimes(1)
  })

  it('без canvasId статусы не запрашиваются', () => {
    const { statusMap, sync } = makeStatuses({ canvasId: null })

    sync(['ghost'])

    expect(linkStatuses).not.toHaveBeenCalled()
    expect(statusMap.value.get('ghost')).toBe('active')
  })

  it('дубли и обрамляющие пробелы целей в запрос не попадают', async () => {
    linkStatuses.mockResolvedValue({})
    const { statusMap, sync } = makeStatuses()

    sync(['ghost', ' ghost ', '', 'ghost'])
    await flushPromises()

    expect(linkStatuses).toHaveBeenCalledTimes(1)
    expect(linkStatuses.mock.calls[0][1]).toEqual(['ghost'])
    expect(statusMap.value.get('ghost')).toBe('unavailable')
  })

  it('карта не пересоздаётся без изменения статусов', async () => {
    linkStatuses.mockResolvedValue({})
    const { statusMap, sync } = makeStatuses()

    sync(['ghost'])
    const pending = statusMap.value
    await flushPromises()
    // Статус изменился (active → unavailable) — новая Map для перерисовки.
    expect(statusMap.value).not.toBe(pending)

    // Повторный sync с теми же статусами Map не трогает (лишних ререндеров нет).
    const settled = statusMap.value
    sync(['ghost'])
    expect(statusMap.value).toBe(settled)
  })
})
