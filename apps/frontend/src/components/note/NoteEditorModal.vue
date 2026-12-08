<script setup lang="ts">
/**
 * Note editor (R28): load NoteDetail, manifest/body draft,
 * Tiptap, save PATCH -> PUT body -> PUT visibility,
 * read-only mode (R32).
 *
 * The editor lives in a centered modal dialog. Business logic (draft diff,
 * validation, requests, unsaved guard, attachments) is unchanged; only the
 * presentation and the real save-status indicator are new.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Editor } from '@tiptap/vue-3'
import type { Fragment } from '@tiptap/pm/model'
import { AlertCircle, Check, Loader2 } from '@lucide/vue'
import { accessApi } from '@/api/access'
import { attachmentsApi } from '@/api/attachments'
import { ApiError } from '@/api/http'
import { notify } from '@/api/notify'
import { notesApi } from '@/api/notes'
import { tagsApi } from '@/api/tags'
import type { Attachment, NoteDetail, Tag } from '@/api/types'
import MarkdownEditor from '@/components/editor/MarkdownEditor.vue'
import ManifestForm from '@/components/note/ManifestForm.vue'
import NoteEditorDialog from '@/components/note/NoteEditorDialog.vue'
import NoteFilesSection, { type PendingUpload } from '@/components/note/NoteFilesSection.vue'
import NoteSummary from '@/components/note/NoteSummary.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import {
  buildSavePlan,
  draftFromDetail,
  isDraftDirty,
  validateManifest,
  type NoteDraft,
  type SavePlan,
} from '@/composables/useNoteDraft'
import { useAccessGuard } from '@/composables/useAccessGuard'
import { useNoteNavigation } from '@/composables/useNoteNavigation'
import { useCanvasStore } from '@/stores/canvas'
import { useNotesStore } from '@/stores/notes'
import { attachmentUrlPath, isAttachmentUsed, removeMarkdownLinksTo } from '@/lib/attachmentUsage'
import { matchesImageMime } from '@/lib/fileType'
import { resolveWikiLinkTarget } from '@/lib/wikiLinkTarget'

const props = defineProps<{
  open: boolean
  noteId: string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  /** Переход по ссылке/«назад»: родитель подменяет заметку, watch перегружает её. */
  'update:noteId': [value: string]
  saved: [detail: NoteDetail, plan: SavePlan]
}>()

const canvasStore = useCanvasStore()
const notesStore = useNotesStore()
const { t } = useI18n()

/** История переходов по [[wikilink]]; сбрасывается при закрытии попапа. */
const navigation = useNoteNavigation()
const canGoBack = navigation.canGoBack

const detail = ref<NoteDetail | null>(null)
const draft = ref<NoteDraft>(emptyDraft())
const baseline = ref<NoteDraft>(emptyDraft())
const loading = ref(false)
const saving = ref(false)
const loadError = ref<ApiError | null>(null)
const saveError = ref(false)
const attachments = ref<Attachment[]>([])
const pendingUploads = ref<PendingUpload[]>([])
const editorRef = ref<Editor | null>(null)
const titleInputRef = ref<HTMLInputElement | null>(null)
const imageInputRef = ref<HTMLInputElement | null>(null)
let requestSeq = 0
const discardOpen = ref(false)
let pendingAfterClose: (() => void) | null = null

/** Направление перехода: вперёд по ссылке или назад по истории. */
type NavDirection = 'forward' | 'back'
/** Переход, отложенный из-за несохранённого черновика (ждёт решения в диалоге). */
const pendingNav = ref<{ targetId: string; direction: NavDirection } | null>(null)
/**
 * Смена noteId изнутри (по ссылке/«назад») сохраняет историю; внешняя
 * (другая нода на канвасе при открытом попапе) сбрасывает её — попап в
 * этом случае визуально не закрывается, watch по `!open` не срабатывает.
 */
let internalNoteChange = false

const IMAGE_MAX_BYTES = 5 * 1024 * 1024
const TEXT_IMPORT_MAX_BYTES = 1024 * 1024
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp']
const TEXT_EXTS = ['md', 'txt']

type SaveStatus = 'loading' | 'load-error' | 'saving' | 'save-error' | 'dirty' | 'saved'

const guard = useAccessGuard(
  computed(() =>
    detail.value ? { authorId: detail.value.authorId, myRole: detail.value.myRole } : null
  )
)
const canEdit = computed(() => guard.canEditNote(detail.value))
const canManageVisibility = computed(() => guard.canManageNoteVisibility(detail.value))
const readOnly = computed(() => !canEdit.value || Boolean(detail.value?.deletedAt))
/**
 * В read-only правки невозможны в принципе — черновик не может быть грязным
 * (защита от фантомных «изменений» — например от selection-транзакций Tiptap).
 */
const dirty = computed(() => !readOnly.value && isDraftDirty(baseline.value, draft.value))

/** Архивная заметка: бейдж в шапке; правка разрешена до восстановления. */
const inArchive = computed(() => detail.value?.isRelevant === false)
const canCreateTags = computed(() => guard.canEditCanvas.value)
const graphTags = computed<Tag[]>(() => canvasStore.tags)
const noteCandidates = computed(() =>
  notesStore.nodes.map((node) => ({ id: node.id, title: node.title }))
)

const headerTitle = computed(() => draft.value.manifest.title.trim() || t('note.untitled'))

const titleError = computed(() => {
  const error = validateManifest(draft.value.manifest).find(
    (message) => message === t('note.titleRequired') || message === t('note.titleTooLong')
  )
  return error ?? null
})

/** Какая кнопка запустила сохранение — спиннер и «Сохранение…» на ней. */
const savingAction = ref<'save' | 'save-close' | null>(null)

const saveStatus = computed<SaveStatus>(() => {
  if (loading.value) return 'loading'
  if (loadError.value) return 'load-error'
  if (saving.value) return 'saving'
  if (saveError.value) return 'save-error'
  if (dirty.value) return 'dirty'
  return 'saved'
})

const statusLabel = computed(() => {
  switch (saveStatus.value) {
    case 'loading':
      return t('note.statusLoading')
    case 'load-error':
      return t('note.statusLoadError')
    case 'saving':
      return t('note.statusSaving')
    case 'save-error':
      return t('note.statusSaveError')
    case 'dirty':
      return t('note.statusUnsaved')
    default:
      return t('note.statusSaved')
  }
})

function emptyDraft(): NoteDraft {
  return {
    manifest: {
      title: '',
      importance: 3,
      tagIds: [],
      visibility: 'public',
    },
    bodyMd: '',
  }
}

function cloneDraft(value: NoteDraft): NoteDraft {
  return JSON.parse(JSON.stringify(value)) as NoteDraft
}

function applyDetail(next: NoteDetail): void {
  detail.value = next
  attachments.value = [...(next.attachments ?? [])]
  const initialized = draftFromDetail(next)
  baseline.value = initialized
  draft.value = cloneDraft(initialized)
}

async function loadNote(noteId: string): Promise<void> {
  const current = ++requestSeq
  loading.value = true
  loadError.value = null
  saveError.value = false
  try {
    const loaded = await notesApi.get(noteId)
    if (current !== requestSeq) return
    applyDetail(loaded)
  } catch (error) {
    if (current !== requestSeq) return
    loadError.value = error instanceof ApiError ? error : ApiError.network()
  } finally {
    if (current === requestSeq) loading.value = false
  }

  if (current === requestSeq && detail.value && !readOnly.value) {
    await nextTick()
    titleInputRef.value?.focus({ preventScroll: true })
  }
}

watch(
  [() => props.open, () => props.noteId],
  ([open, noteId]) => {
    if (!open || !noteId) {
      // Keep detail/attachments through the leave animation; the dialog is
      // hidden immediately and the next open resets them before loading.
      cleanupUnusedAttachments()
      requestSeq++
      loading.value = false
      pendingUploads.value = []
      editorRef.value = null
      // Закрыли попап — последовательность переходов по ссылкам сбрасывается.
      navigation.reset()
      pendingNav.value = null
      internalNoteChange = false
      return
    }
    // Внешняя подмена заметки (не по ссылке) начинает историю заново.
    if (!internalNoteChange) navigation.reset()
    internalNoteChange = false
    // Выход из текущей заметки: неиспользуемые вложения уходят из импорта.
    cleanupUnusedAttachments()
    detail.value = null
    draft.value = emptyDraft()
    baseline.value = emptyDraft()
    attachments.value = []
    pendingUploads.value = []
    loadError.value = null
    saveError.value = false
    editorRef.value = null
    void loadNote(noteId)
  },
  { immediate: true }
)

watch(
  draft,
  () => {
    if (!saving.value && saveError.value) saveError.value = false
  },
  { deep: true }
)

function onTitleInput(event: Event): void {
  draft.value.manifest = {
    ...draft.value.manifest,
    title: (event.target as HTMLInputElement).value,
  }
}

async function createTag(name: string): Promise<void> {
  const canvasId = canvasStore.canvas?.id
  if (!canvasId || !canCreateTags.value) return
  try {
    const tag = await tagsApi.create(canvasId, { name })
    canvasStore.tags = [...canvasStore.tags, tag].sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    draft.value.manifest = {
      ...draft.value.manifest,
      tagIds: [...draft.value.manifest.tagIds, tag.id],
    }
  } catch (error) {
    notify({
      title: t('note.tagCreateFailed'),
      description: error instanceof ApiError ? error.message : undefined,
      status: 'error',
    })
  }
}

/**
 * Сохраняет черновик и возвращает успех. Попап не закрывает — нужно для
 * перехода «Сохранить и перейти». Кнопка «Сохранить» закрывает его сама.
 */
async function performSave(): Promise<boolean> {
  const note = detail.value
  if (!note || saving.value || !dirty.value || readOnly.value) return false

  const errors = validateManifest(draft.value.manifest)
  if (errors.length > 0) {
    notify({ title: errors[0] ?? t('note.checkFields'), status: 'error' })
    return false
  }

  const plan = buildSavePlan(baseline.value, draft.value)
  saving.value = true
  saveError.value = false
  try {
    let last: NoteDetail | undefined
    if (plan.manifestPatch) {
      last = await notesApi.updateManifest(note.id, plan.manifestPatch)
    }
    if (plan.bodyMd !== undefined) {
      last = await notesApi.updateBody(note.id, { bodyMd: plan.bodyMd })
    }
    if (plan.visibility !== undefined) {
      const result = await accessApi.setNoteVisibility(note.id, plan.visibility)
      if (last) last = { ...last, visibility: result.visibility }
    }

    const saved = last ?? (await notesApi.get(note.id))
    applyDetail(saved)
    emit('saved', saved, plan)
    return true
  } catch (error) {
    saveError.value = true
    notify({
      title: t('note.saveFailed'),
      description: error instanceof ApiError ? error.message : undefined,
      status: 'error',
    })
    return false
  } finally {
    saving.value = false
  }
}

/**
 * Кнопка «Сохранить»: сохраняет черновик, попап остаётся открытым.
 * `savingAction` подсвечивает спиннером именно нажатую кнопку.
 */
async function saveOnly(): Promise<void> {
  savingAction.value = 'save'
  try {
    await performSave()
  } finally {
    savingAction.value = null
  }
}

/** Кнопка «Сохранить и закрыть»: сохраняет и закрывает попап. */
async function saveAndClose(): Promise<void> {
  savingAction.value = 'save-close'
  try {
    if (await performSave()) requestClose()
  } finally {
    savingAction.value = null
  }
}

/**
 * Closes immediately when the draft is clean and runs `after`.
 * A dirty draft opens a confirm dialog and runs `after` only if the user discards.
 * Returns true when the editor was closed in this call.
 */
function requestClose(after?: () => void): boolean {
  if (saving.value) return false
  if (!dirty.value) {
    emit('update:open', false)
    after?.()
    return true
  }
  pendingAfterClose = after ?? null
  discardOpen.value = true
  return false
}

function confirmDiscard(): void {
  const after = pendingAfterClose
  pendingAfterClose = null
  discardOpen.value = false
  emit('update:open', false)
  after?.()
}

function cancelDiscard(): void {
  discardOpen.value = false
  pendingAfterClose = null
}

watch(discardOpen, (open) => {
  if (!open) pendingAfterClose = null
})

defineExpose({ requestClose })

function onDialogOpenChange(value: boolean): void {
  if (value) {
    emit('update:open', true)
    return
  }
  requestClose()
}

/* --- Переходы по [[wikilink]] --------------------------------------- */

/** Пока сервер резолвит цель — повторные Ctrl+клик игнорируем. */
let resolvingLink = false

function notifyLinkTargetNotFound(rawTarget: string): void {
  notify({
    title: t('note.linkTargetNotFound'),
    description: rawTarget,
    status: 'error',
  })
}

/**
 * Клик по ссылке в тексте заметки: резолвим цель и переходим (через диалог,
 * если есть правки). Локально (в графе канваса) — без запроса; цель вне
 * графа (например, заметка в архиве) резолвится сервером через
 * POST /notes/link-status: там есть и архивные заметки.
 */
async function onOpenLink(payload: { noteId: string }): Promise<void> {
  if (resolvingLink) return
  const currentId = detail.value?.id ?? props.noteId
  const rawTarget = payload.noteId

  let target = resolveWikiLinkTarget(notesStore.nodes, rawTarget)

  if (target === null) {
    const canvasId = canvasStore.canvas?.id ?? null
    if (canvasId === null) {
      notifyLinkTargetNotFound(rawTarget)
      return
    }
    resolvingLink = true
    try {
      const { ids } = await notesApi.resolveLinkTargets(canvasId, [rawTarget])
      target = ids[rawTarget.trim()] ?? null
    } catch (error) {
      notify({
        title: t('note.statusLoadError'),
        description: error instanceof ApiError ? error.message : undefined,
        status: 'error',
      })
      return
    } finally {
      resolvingLink = false
    }
  }

  if (target === null) {
    notifyLinkTargetNotFound(rawTarget)
    return
  }
  if (!currentId || target === currentId) return
  requestNavigation(target, 'forward')
}

function requestNavigation(targetId: string, direction: NavDirection): void {
  if (saving.value) return
  if (!dirty.value) {
    commitNavigation(targetId, direction)
    return
  }
  // Есть несохранённые правки — решение за диалогом.
  pendingNav.value = { targetId, direction }
}

/**
 * Меняем заметку: вперёд кладём текущую в историю, назад — снимаем.
 * Родитель подменяет noteId, существующий watch сбрасывает состояние и грузит цель.
 */
function commitNavigation(targetId: string, direction: NavDirection): void {
  if (direction === 'forward') {
    const currentId = props.noteId
    if (currentId) navigation.push(currentId)
  } else {
    navigation.back()
  }
  if (props.noteId !== targetId) internalNoteChange = true
  emit('update:noteId', targetId)
}

function goBack(): void {
  const history = navigation.history.value
  const target = history[history.length - 1]
  if (!target) return
  requestNavigation(target, 'back')
}

/** «Сохранить и перейти»: при ошибке сохранения переход не происходит. */
async function confirmPendingNav(): Promise<void> {
  const pending = pendingNav.value
  if (!pending) return
  const ok = dirty.value ? await performSave() : true
  pendingNav.value = null
  if (ok) commitNavigation(pending.targetId, pending.direction)
}

/** «Перейти без сохранения»: черновик отбрасывается при переключении заметки. */
function discardPendingNav(): void {
  const pending = pendingNav.value
  pendingNav.value = null
  if (pending) commitNavigation(pending.targetId, pending.direction)
}

function onNavDialogOpenChange(value: boolean): void {
  if (!value) pendingNav.value = null
}

function onEditorReady(editor: Editor): void {
  editorRef.value = editor
}

function extOf(name: string): string {
  const idx = name.lastIndexOf('.')
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : ''
}

function fileKind(file: File): 'image' | 'text' | 'unsupported' {
  const ext = extOf(file.name)
  const type = file.type.toLowerCase()
  const imageMimes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
  const textMimes = ['text/plain', 'text/markdown', 'text/x-markdown']

  if (IMAGE_EXTS.includes(ext) || imageMimes.includes(type)) return 'image'
  if (TEXT_EXTS.includes(ext) || textMimes.includes(type)) return 'text'
  return 'unsupported'
}

function validateUploadFile(file: File): string | null {
  if (file.size > IMAGE_MAX_BYTES) return t('note.imageTooLarge')
  return null
}

function clampedPos(pos: number | null): number | null {
  if (typeof pos !== 'number') return null
  const editor = editorRef.value
  if (!editor) return null
  const max = editor.state.doc.content.size
  return Math.max(0, Math.min(pos, max))
}

function insertImageAt(pos: number | null, src: string, alt: string): void {
  const editor = editorRef.value
  if (!editor) return
  const chain = editor.chain().focus()
  const safePos = clampedPos(pos)
  const content = { type: 'image', attrs: { src, alt } }
  if (safePos !== null) chain.insertContentAt(safePos, content).run()
  else chain.insertContent(content).run()
}

function insertTextAt(pos: number | null, text: string): void {
  const editor = editorRef.value
  if (!editor) return
  const chain = editor.chain().focus()
  const safePos = clampedPos(pos)
  if (safePos !== null) chain.insertContentAt(safePos, text).run()
  else chain.insertContent(text).run()
}

async function uploadAttachmentFile(file: File, pos: number | null): Promise<void> {
  const noteId = detail.value?.id
  if (!noteId || readOnly.value) return

  const validationError = validateUploadFile(file)
  if (!validationError && !(await matchesImageMime(file, file.type))) {
    notify({
      title: t('note.fileNotUploaded'),
      description: t('note.imageInvalidType'),
      status: 'error',
    })
    return
  }
  if (validationError) {
    notify({ title: t('note.fileNotUploaded'), description: validationError, status: 'error' })
    return
  }

  const uploadId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  // Вызывается только для изображений (см. handleEditorFilesDrop/onImageInputChange).
  const pending: PendingUpload = { id: uploadId, file, kind: 'image', progress: 0, error: null }
  pendingUploads.value = [...pendingUploads.value, pending]

  try {
    const attachment = await attachmentsApi.upload(noteId, file, (p) => {
      pendingUploads.value = pendingUploads.value.map((u) =>
        u.id === uploadId ? { ...u, progress: p.percent } : u
      )
    })
    attachments.value = [...attachments.value, attachment]
    pendingUploads.value = pendingUploads.value.filter((u) => u.id !== uploadId)

    // Пока файл грузился, заметку закрыли или переключили: вставка некуда —
    // вложение сразу уходит из импорта (оно нигде не используется).
    if (!props.open || props.noteId !== noteId) {
      attachments.value = attachments.value.filter((a) => a.id !== attachment.id)
      void attachmentsApi.remove(attachment.id).catch(() => {})
      return
    }

    insertImageAt(pos, attachment.url, attachment.filename)
  } catch (error) {
    const message = error instanceof ApiError ? error.message : t('note.fileUploadFailed')
    pendingUploads.value = pendingUploads.value.map((u) =>
      u.id === uploadId ? { ...u, error: message, progress: 0 } : u
    )
    notify({ title: t('note.fileNotUploaded'), description: message, status: 'error' })
  }
}

async function handleEditorFilesDrop(payload: {
  files: File[]
  pos: number | null
}): Promise<void> {
  if (readOnly.value || !detail.value) return

  for (const file of payload.files) {
    const kind = fileKind(file)
    if (kind === 'image') {
      await uploadAttachmentFile(file, payload.pos)
    } else if (kind === 'text') {
      if (file.size > TEXT_IMPORT_MAX_BYTES) {
        notify({
          title: t('note.fileTooLarge'),
          description: t('note.textFileTooLarge'),
          status: 'error',
        })
        continue
      }
      try {
        const text = await file.text()
        insertTextAt(payload.pos, text)
      } catch {
        notify({ title: t('note.fileReadFailed'), status: 'error' })
      }
    } else {
      notify({
        title: t('note.unsupportedFile'),
        description: t('note.unsupportedEditorFile'),
        status: 'error',
      })
    }
  }
}

function onPickImage(): void {
  if (readOnly.value) return
  imageInputRef.value?.click()
}

async function onImageInputChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement | null
  const files = Array.from(input?.files ?? [])
  if (input) input.value = ''
  for (const file of files) {
    const kind = fileKind(file)
    if (kind === 'image') {
      await uploadAttachmentFile(file, null)
    } else {
      notify({ title: t('note.selectImageOnly'), status: 'error' })
    }
  }
}

async function onDeleteAttachment(id: string): Promise<void> {
  const previous = attachments.value
  const attachment = previous.find((a) => a.id === id) ?? null
  attachments.value = previous.filter((a) => a.id !== id)
  try {
    await attachmentsApi.remove(id)
  } catch (error) {
    attachments.value = previous
    notify({
      title: t('note.fileDeleteFailed'),
      description: error instanceof ApiError ? error.message : undefined,
      status: 'error',
    })
    return
  }
  // Файл убран из импорта — убираем его и из тела заметки, иначе у других
  // читателей останется битая картинка. Черновик становится грязным:
  // правку тела нужно сохранить (статус-пилюля это покажет).
  if (attachment) removeAttachmentFromNoteBody(attachment)
}

/** Удаляет из тела заметки все упоминания файла: узел image — целиком,
 *  ссылку — раскрывая в её текст (слова автора сохраняем). */
function removeAttachmentFromNoteBody(attachment: Attachment): void {
  const editor = editorRef.value
  const target = attachmentUrlPath(attachment.url)
  if (editor && target.length > 0) {
    const hits: Array<{ pos: number; size: number; content: Fragment | null }> = []
    editor.state.doc.descendants((node, pos) => {
      const name = node.type.name
      if (name === 'image' && attachmentUrlPath(String(node.attrs.src ?? '')) === target) {
        hits.push({ pos, size: node.nodeSize, content: null })
      } else if (name === 'link' && attachmentUrlPath(String(node.attrs.href ?? '')) === target) {
        hits.push({ pos, size: node.nodeSize, content: node.content })
      }
    })
    if (hits.length > 0) {
      editor
        .chain()
        .command(({ tr }) => {
          // Сзади наперёд: удаление не сдвигает позиции более ранних узлов.
          for (let i = hits.length - 1; i >= 0; i--) {
            const hit = hits[i]
            if (!hit) continue
            if (hit.content) tr.replaceWith(hit.pos, hit.pos + hit.size, hit.content)
            else tr.delete(hit.pos, hit.pos + hit.size)
          }
          return true
        })
        .run()
      return
    }
  }
  // Редактор недоступен — правим markdown напрямую (no-op, если ссылок нет).
  draft.value.bodyMd = removeMarkdownLinksTo(draft.value.bodyMd, attachment.url)
}

/**
 * Выход из заметки: вложения, которых нет в сохранённом теле (например,
 * загруженные, но не вставленные или не сохранённые), удаляются из импорта.
 * Эталон — `detail.bodyMd` (последнее сохранённое тело): отброшенный
 * черновик не «спасает» файл от очистки. Best-effort: закрытие заметки
 * не ждёт запросов и не показывает тостов.
 */
function cleanupUnusedAttachments(): void {
  const note = detail.value
  if (!note || attachments.value.length === 0 || readOnly.value) return
  const unused = attachments.value.filter((a) => !isAttachmentUsed(a, note.bodyMd))
  if (unused.length === 0) return
  attachments.value = attachments.value.filter((a) => isAttachmentUsed(a, note.bodyMd))
  for (const attachment of unused) {
    void attachmentsApi.remove(attachment.id).catch(() => {
      // Тихо: файл мог быть уже удалён или прав нет — заметка закрывается.
    })
  }
}

// Редактор живёт до ухода со страницы канваса (v-if на CanvasViewPage) —
// при уходе тоже чистим неиспользуемые вложения.
onBeforeUnmount(cleanupUnusedAttachments)

function dismissPendingUpload(id: string): void {
  pendingUploads.value = pendingUploads.value.filter((u) => u.id !== id)
}

async function onMediaError(attachment: Attachment): Promise<void> {
  try {
    const refreshed = await attachmentsApi.getUrl(attachment.id)
    attachments.value = attachments.value.map((a) =>
      a.id === attachment.id ? { ...a, url: refreshed.url } : a
    )
  } catch {
    // Silent: media may be unavailable due to permissions/deletion.
  }
}
</script>

<template>
  <NoteEditorDialog
    :open="open && noteId !== null"
    :prevent-close="dirty || saving"
    :can-go-back="canGoBack"
    :sticky-properties="!readOnly"
    :show-footer="!readOnly"
    @update:open="onDialogOpenChange"
    @close-request="requestClose"
    @back="goBack"
  >
    <template #title>{{ headerTitle }}</template>

    <template #status>
      <!-- В read-only статус сохранения бессмыслен — остаётся только бейдж. -->
      <span
        v-if="!detail || !readOnly"
        class="note-editor__status"
        :class="`note-editor__status--${saveStatus}`"
        role="status"
        aria-live="polite"
      >
        <Loader2
          v-if="saveStatus === 'loading' || saveStatus === 'saving'"
          :size="14"
          class="note-editor__spin"
          aria-hidden="true"
        />
        <AlertCircle
          v-else-if="saveStatus === 'save-error' || saveStatus === 'load-error'"
          :size="14"
          aria-hidden="true"
        />
        <Check v-else-if="saveStatus === 'saved'" :size="14" aria-hidden="true" />
        <span v-else class="note-editor__status-dot" aria-hidden="true" />
        {{ statusLabel }}
      </span>
      <UiBadge v-if="readOnly && detail">{{ t('note.readOnly') }}</UiBadge>
      <UiBadge v-if="inArchive" tone="archive">{{ t('note.inArchive') }}</UiBadge>
    </template>

    <div v-if="loading" class="note-editor__state" aria-busy="true">{{ t('note.loading') }}</div>

    <div v-else-if="loadError" class="note-editor__state">
      <p>{{ loadError.status === 404 ? t('note.unavailable') : t('note.loadFailed') }}</p>
      <p class="note-editor__state-detail">{{ loadError.message }}</p>
      <UiButton
        v-if="loadError.status !== 404"
        variant="ghost"
        size="sm"
        type="button"
        @click="noteId && loadNote(noteId)"
      >
        {{ t('common.retry') }}
      </UiButton>
    </div>

    <div v-else-if="detail" class="note-editor" :class="{ 'note-editor--readonly': readOnly }">
      <div class="note-editor__main">
        <!-- Read-only: свойства (настройки) неактуальны — вместо дублирующего
             названия (оно в шапке диалога) показываем мета-строку заметки. -->
        <section v-if="readOnly" class="note-editor__meta" :aria-label="t('note.properties')">
          <NoteSummary :detail="detail" :tags="graphTags" />
        </section>
        <section v-else class="note-editor__title-block">
          <label class="note-editor__title-label" for="note-editor-title">
            {{ t('note.titleLabel') }}
          </label>
          <input
            id="note-editor-title"
            ref="titleInputRef"
            class="note-editor__title-input"
            :value="draft.manifest.title"
            :placeholder="t('note.titlePlaceholder')"
            :maxlength="200"
            :aria-invalid="titleError ? 'true' : undefined"
            :aria-describedby="titleError ? 'note-editor-title-error' : undefined"
            @input="onTitleInput"
          />
          <p
            v-if="titleError"
            id="note-editor-title-error"
            class="note-editor__title-error"
            role="alert"
          >
            {{ titleError }}
          </p>
        </section>

        <section class="note-editor__content">
          <MarkdownEditor
            v-model="draft.bodyMd"
            :editable="!readOnly"
            :note-candidates="noteCandidates"
            :current-note-id="detail.id"
            :can-upload-files="!readOnly"
            :canvas-id="canvasStore.canvas?.id ?? null"
            @ready="onEditorReady"
            @files-drop="handleEditorFilesDrop"
            @pick-image="onPickImage"
            @open-link="onOpenLink"
          />
          <input
            ref="imageInputRef"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            class="note-editor__file-input"
            multiple
            @change="onImageInputChange"
          />
        </section>

        <NoteFilesSection
          v-if="!readOnly"
          :attachments="attachments"
          :pending-uploads="pendingUploads"
          :can-edit="!readOnly"
          :body-md="draft.bodyMd"
          @delete="onDeleteAttachment"
          @dismiss-upload="dismissPendingUpload"
          @media-error="onMediaError"
        />
      </div>

      <!-- Свойства — интерфейс настройки заметки: только в режиме правки. -->
      <aside v-if="!readOnly" class="note-editor__properties" :aria-label="t('note.properties')">
        <h3 class="note-editor__properties-title">{{ t('note.properties') }}</h3>
        <ManifestForm
          :model-value="draft.manifest"
          :tags="graphTags"
          :can-edit="!readOnly"
          :can-manage-visibility="canManageVisibility && !readOnly"
          :can-create-tags="canCreateTags"
          :author-id="detail.authorId"
          :author-name="detail.authorDisplayName ?? null"
          :author-avatar-url="detail.authorAvatarUrl ?? null"
          @update:model-value="draft.manifest = $event"
          @create-tag="createTag"
        />
      </aside>
    </div>

    <template #footer>
      <div v-if="detail" class="note-editor__footer">
        <span
          class="note-editor__footer-hint"
          :class="{ 'note-editor__footer-hint--error': saveStatus === 'save-error' }"
        >
          <template v-if="saveStatus === 'save-error'">{{ t('note.saveFailed') }}</template>
          <template v-else-if="saveStatus === 'dirty'">{{ t('note.unsavedChanges') }}</template>
        </span>
        <div class="note-editor__footer-actions">
          <UiButton
            type="button"
            variant="ghost"
            :disabled="!dirty || saving || Boolean(titleError)"
            :aria-busy="savingAction === 'save' || undefined"
            @click="saveOnly"
          >
            <Loader2
              v-if="savingAction === 'save'"
              :size="16"
              class="note-editor__spin"
              aria-hidden="true"
            />
            {{ savingAction === 'save' ? t('note.saving') : t('note.save') }}
          </UiButton>
          <UiButton
            type="button"
            variant="primary"
            :disabled="!dirty || saving || Boolean(titleError)"
            :aria-busy="savingAction === 'save-close' || undefined"
            @click="saveAndClose"
          >
            <Loader2
              v-if="savingAction === 'save-close'"
              :size="16"
              class="note-editor__spin"
              aria-hidden="true"
            />
            {{ savingAction === 'save-close' ? t('note.saving') : t('note.saveAndClose') }}
          </UiButton>
        </div>
      </div>
    </template>
  </NoteEditorDialog>

  <UiDialog
    v-model:open="discardOpen"
    :title="t('note.close')"
    :description="t('note.closeUnsaved')"
  >
    <div class="note-editor__discard-actions">
      <UiButton type="button" variant="danger" @click="confirmDiscard">
        {{ t('note.close') }}
      </UiButton>
      <UiButton type="button" variant="ghost" @click="cancelDiscard">
        {{ t('common.cancel') }}
      </UiButton>
    </div>
  </UiDialog>

  <!-- Переход по ссылке при несохранённом черновике: сохранить, перейти молча или отмена. -->
  <UiDialog
    :open="pendingNav !== null"
    :busy="saving"
    :title="t('note.navUnsavedTitle')"
    :description="t('note.navUnsavedDescription')"
    @update:open="onNavDialogOpenChange"
  >
    <div class="note-editor__discard-actions">
      <UiButton
        type="button"
        variant="primary"
        :disabled="saving"
        :aria-busy="saving || undefined"
        @click="confirmPendingNav"
      >
        <Loader2 v-if="saving" :size="16" class="note-editor__spin" aria-hidden="true" />
        {{ t('note.saveAndGo') }}
      </UiButton>
      <UiButton type="button" variant="ghost" :disabled="saving" @click="discardPendingNav">
        {{ t('note.goWithoutSaving') }}
      </UiButton>
      <UiButton type="button" variant="ghost" :disabled="saving" @click="pendingNav = null">
        {{ t('common.cancel') }}
      </UiButton>
    </div>
  </UiDialog>
</template>

<style scoped>
.note-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: var(--space-5);
  align-items: start;
}

.note-editor__main {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  min-width: 0;
}

.note-editor__title-block {
  display: grid;
  gap: var(--space-1);
}

/* Read-only: без properties-сайдбара — только колонка контента.
   Специфичность пары классов нужна, чтобы перебить двухколоночную
   сетку из @media ниже (у того же .note-editor). */
.note-editor.note-editor--readonly {
  grid-template-columns: minmax(0, 1fr);
}

/* Read-only: мета-строка (важность, теги, автор) вместо properties
   и вместо дублирующего названия — оно в шапке диалога. */
.note-editor__meta {
  min-width: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-alt);
}

.note-editor__title-label {
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.note-editor__title-input {
  width: 100%;
  padding: 0.15rem 0 0.35rem;
  border: 0;
  border-bottom: 2px solid var(--color-border);
  border-radius: 0;
  background: transparent;
  color: var(--color-text);
  font-size: clamp(1.5rem, 2.4vw, 2rem);
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.02em;
  transition: border-color var(--transition-fast);
}

.note-editor__title-input::placeholder {
  color: var(--color-text-faint);
  font-weight: 600;
}

.note-editor__title-input:focus {
  outline: none;
  border-bottom-color: var(--color-accent);
}

.note-editor__title-input:focus-visible {
  outline: none;
}

.note-editor__title-input:disabled {
  border-bottom-color: transparent;
  color: var(--color-text-muted);
}

.note-editor__title-error {
  margin: 0;
  color: var(--color-danger);
  font-size: var(--font-size-xs);
}

.note-editor__content {
  min-width: 0;
}

.note-editor__properties {
  min-width: 0;
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-alt);
}

.note-editor__properties-title {
  margin: 0 0 var(--space-3);
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.note-editor__status {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 0.3rem;
  padding: 0.25rem 0.55rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-surface-alt);
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
}

.note-editor__status--saved {
  color: var(--color-success);
}

.note-editor__status--dirty {
  color: var(--color-warning);
}

.note-editor__status--saving,
.note-editor__status--loading {
  color: var(--color-accent);
}

.note-editor__status--save-error,
.note-editor__status--load-error {
  color: var(--color-danger);
}

.note-editor__status-dot {
  width: 0.4rem;
  height: 0.4rem;
  border-radius: 50%;
  background: currentColor;
}

.note-editor__spin {
  animation: note-editor-spin 0.8s linear infinite;
}

@keyframes note-editor-spin {
  to {
    transform: rotate(360deg);
  }
}

.note-editor__state {
  padding: var(--space-4) 0;
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.note-editor__state-detail {
  margin: 0.25rem 0 0.75rem;
  font-size: var(--font-size-xs);
}

.note-editor__footer {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  width: 100%;
}

.note-editor__footer-hint {
  color: var(--color-text-muted);
  font-size: var(--font-size-xs);
}

.note-editor__footer-hint--error {
  color: var(--color-danger);
}

.note-editor__footer-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-left: auto;
}

.note-editor__discard-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.note-editor__file-input {
  display: none;
}

@media (max-width: 1024px) {
  .note-editor {
    grid-template-columns: minmax(0, 1fr) 260px;
    gap: var(--space-4);
  }
}

@media (max-width: 820px) {
  .note-editor {
    grid-template-columns: minmax(0, 1fr);
  }

  .note-editor__properties {
    padding: var(--space-4);
  }
}

@media (max-width: 375px) {
  .note-editor__main {
    gap: var(--space-4);
  }

  .note-editor__footer-actions {
    width: 100%;
    margin-left: 0;
  }

  .note-editor__footer-actions :deep(.ui-btn) {
    flex: 1 1 auto;
  }
}

/* Properties как стикер: выходим за правую границу диалога. Содержащий
   блок для absolutely-позиционирования — .note-dialog (у него постоянный
   transform, поэтому overflow:visible, см. NoteEditorDialog.vue). Оформление
   не меняется, только положение. Ниже брейкпоинта медиа-запрос отключается
   и блок возвращается в колонку внутри окна — без JS, чистым CSS.
   Брейкпоинт обязан совпадать с @media (min-width: 1280px)
   в NoteEditorDialog.vue. */
@media (min-width: 1280px) {
  .note-editor {
    grid-template-columns: minmax(0, 1fr);
  }

  .note-editor__properties {
    position: absolute;
    top: 50%;
    left: calc(100% + var(--space-4));
    width: 300px;
    max-height: calc(100% - 2rem);
    overflow-y: auto;
    overscroll-behavior: contain;
    transform: translateY(-50%);
    z-index: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .note-editor__spin {
    animation: none;
  }
}
</style>
