import { describe, expect, it } from 'vitest'
import { nextAutoTitle } from '../autoTitle'

describe('nextAutoTitle', () => {
  it('на пустом канвасе — «Заметка 1»', () => {
    expect(nextAutoTitle([], 'Заметка {n}')).toBe('Заметка 1')
  })

  it('берёт максимум среди существующих номеров + 1 (без дублей после удалений)', () => {
    expect(nextAutoTitle(['Заметка 1', 'Заметка 3', 'Другое'], 'Заметка {n}')).toBe('Заметка 4')
    expect(nextAutoTitle(['Заметка 1', 'Заметка 5'], 'Заметка {n}')).toBe('Заметка 6')
  })

  it('локализация: английский шаблон даёт «Note N»', () => {
    expect(nextAutoTitle(['Note 2', 'Note 9'], 'Note {n}')).toBe('Note 10')
  })

  it('заголовки без совпадения с шаблоном игнорируются', () => {
    expect(nextAutoTitle(['Без названия', 'My own title', 'Заметка 2'], 'Заметка {n}')).toBe(
      'Заметка 3'
    )
    expect(nextAutoTitle(['Без названия'], 'Заметка {n}')).toBe('Заметка 1')
  })

  it('шаблон с регэксп-символами не ломает парсинг', () => {
    expect(nextAutoTitle(['(заметка) 4'], '(заметка) {n}')).toBe('(заметка) 5')
  })
})
