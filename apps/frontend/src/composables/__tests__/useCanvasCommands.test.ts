import { describe, expect, it, vi } from 'vitest'
import type { GraphNode, Tag } from '@/api/types'
import { buildCanvasNodeMenu, buildCanvasPaneMenu } from '@/composables/useCanvasCommands'

const node: GraphNode = {
  id: 'n-1',
  title: 'A',
  importance: 3,
  isRelevant: true,
  visibility: 'public',
  x: 0,
  y: 0,
  width: 220,
  deletedAt: null,
  tags: ['alpha'],
  authorId: 'u-1',
}

const tags: Tag[] = [{ id: 't-1', name: 'alpha', color: '#000' }]

describe('useCanvasCommands', () => {
  it('viewer node menu only offers open', () => {
    const openEditor = vi.fn()
    const items = buildCanvasNodeMenu(node, {
      canEditCanvas: false,
      canManageVisibility: false,
      tags,
      t: (key) => key,
      openEditor,
      toggleNodeTag: vi.fn(),
      createAndAssignTag: vi.fn(),
      setImportance: vi.fn(),
      toggleVisibility: vi.fn(),
      archiveNode: vi.fn(),
      deleteNode: vi.fn(),
    })
    expect(items).toHaveLength(1)
    expect(items[0]?.id).toBe('open')
    items[0]?.onSelect?.()
    expect(openEditor).toHaveBeenCalledWith('n-1')
  })

  it('editor node menu includes tags, importance, archive and delete', () => {
    const items = buildCanvasNodeMenu(node, {
      canEditCanvas: true,
      canManageVisibility: true,
      tags,
      t: (key) => key,
      openEditor: vi.fn(),
      toggleNodeTag: vi.fn(),
      createAndAssignTag: vi.fn(),
      setImportance: vi.fn(),
      toggleVisibility: vi.fn(),
      archiveNode: vi.fn(),
      deleteNode: vi.fn(),
    })
    expect(items.map((item) => item.id)).toEqual([
      'open',
      'tags',
      'importance',
      'visibility',
      'archive',
      'delete',
    ])
  })

  it('new tag item uses inline input instead of prompt', () => {
    const createAndAssignTag = vi.fn()
    const items = buildCanvasNodeMenu(node, {
      canEditCanvas: true,
      canManageVisibility: false,
      tags,
      t: (key) => key,
      openEditor: vi.fn(),
      toggleNodeTag: vi.fn(),
      createAndAssignTag,
      setImportance: vi.fn(),
      toggleVisibility: vi.fn(),
      archiveNode: vi.fn(),
      deleteNode: vi.fn(),
    })
    const newTag = items
      .find((item) => item.id === 'tags')
      ?.children?.find((child) => child.id === 'tag-new')
    expect(newTag?.onSelect).toBeUndefined()
    expect(newTag?.input?.placeholder).toBe('canvas.newTagPrompt')
    newTag?.input?.onSubmit('  beta  ')
    expect(createAndAssignTag).toHaveBeenCalledWith(node, '  beta  ')
  })

  it('pane menu adds create/import only when editable', () => {
    const createNoteAt = vi.fn()
    const editable = buildCanvasPaneMenu(
      { x: 10, y: 20 },
      {
        canEditCanvas: true,
        t: (key) => key,
        createNoteAt,
        triggerImportAt: vi.fn(),
        fitAll: vi.fn(),
      }
    )
    expect(editable.map((item) => item.id)).toEqual(['create', 'import', 'zoom-center'])
    editable[0]?.onSelect?.()
    expect(createNoteAt).toHaveBeenCalledWith({ x: 10, y: 20 })

    const readonly = buildCanvasPaneMenu(
      { x: 0, y: 0 },
      {
        canEditCanvas: false,
        t: (key) => key,
        createNoteAt: vi.fn(),
        triggerImportAt: vi.fn(),
        fitAll: vi.fn(),
      }
    )
    expect(readonly.map((item) => item.id)).toEqual(['zoom-center'])
  })
})
