<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { accessApi } from '@/api/access'
import { ApiError } from '@/api/http'
import { notify } from '@/api/notify'
import type { AccessLevel, InviteRequest } from '@/api/types'
import UiButton from '@/components/ui/UiButton.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import ResourceAccessPanel from '@/components/access/ResourceAccessPanel.vue'
import { useResourceAccess } from '@/composables/useResourceAccess'
import { copyText } from '@/lib/clipboard'

const props = defineProps<{
  open: boolean
  canvasId: string
  accessLevel: AccessLevel
  publicSlug: string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'access-level-changed': [payload: { level: AccessLevel; publicSlug: string | null }]
}>()

const { t } = useI18n()
const panelRef = ref<InstanceType<typeof ResourceAccessPanel> | null>(null)
const level = ref<AccessLevel>(props.accessLevel)
const publicSlug = ref<string | null>(props.publicSlug)
const levelSaving = ref(false)
/** Инлайн-подтверждение копирования ссылки (success-тостов в проекте нет). */
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

function showCopied(): void {
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copied.value = false
    copiedTimer = undefined
  }, 2500)
}

function resetCopied(): void {
  clearTimeout(copiedTimer)
  copiedTimer = undefined
  copied.value = false
}

onUnmounted(resetCopied)

const access = useResourceAccess(() => ({
  list: () => accessApi.listCanvasAccess(props.canvasId),
  invite: (payload) => accessApi.inviteToCanvas(props.canvasId, payload),
  updateRole: (userId, payload) => accessApi.updateCanvasRole(props.canvasId, userId, payload),
  revokeAccess: (userId) => accessApi.revokeCanvasAccess(props.canvasId, userId),
  revokeInvitation: (invitationId) =>
    accessApi.revokeCanvasInvitation(props.canvasId, invitationId),
}))

const shareUrl = computed(() => {
  if (!publicSlug.value) return null
  return `${window.location.origin}/shared/canvas/${publicSlug.value}`
})

watch(
  () => props.open,
  (open) => {
    resetCopied()
    if (!open) return
    level.value = props.accessLevel
    publicSlug.value = props.publicSlug
    void access.load()
  }
)

watch(
  () => [props.accessLevel, props.publicSlug] as const,
  ([nextLevel, nextSlug]) => {
    resetCopied()
    if (!props.open) {
      level.value = nextLevel
      publicSlug.value = nextSlug
    }
  }
)

async function setLevel(next: AccessLevel): Promise<void> {
  if (next === level.value || levelSaving.value) return
  resetCopied()
  levelSaving.value = true
  try {
    const result = await accessApi.setCanvasAccessLevel(props.canvasId, next)
    level.value = result.level
    publicSlug.value = result.publicSlug
    emit('access-level-changed', result)
  } catch (error) {
    notify({
      title: t('access.canvasAccessFailed'),
      description: error instanceof ApiError ? error.message : undefined,
      status: 'error',
    })
  } finally {
    levelSaving.value = false
  }
}

async function onInvite(payload: InviteRequest): Promise<void> {
  const result = await access.invite(payload)
  if (result) panelRef.value?.onInviteSuccess()
}

async function onCopy(): Promise<void> {
  if (!shareUrl.value) return
  const ok = await copyText(shareUrl.value)
  if (ok) showCopied()
  else resetCopied()
}
</script>

<template>
  <UiDialog
    :open="open"
    :title="t('access.canvasTitle')"
    @update:open="emit('update:open', $event)"
  >
    <div class="access-dialog">
      <section class="access-dialog__section">
        <h3 class="access-dialog__title">{{ t('access.levelTitle') }}</h3>
        <div class="access-dialog__segment" role="radiogroup" :aria-label="t('access.levelAria')">
          <button
            type="button"
            class="access-dialog__segment-btn"
            :class="{ 'access-dialog__segment-btn--active': level === 'private' }"
            :aria-pressed="level === 'private'"
            :disabled="levelSaving"
            @click="setLevel('private')"
          >
            {{ t('access.onlyMe') }}
          </button>
          <button
            type="button"
            class="access-dialog__segment-btn"
            :class="{ 'access-dialog__segment-btn--active': level === 'public' }"
            :aria-pressed="level === 'public'"
            :disabled="levelSaving"
            @click="setLevel('public')"
          >
            {{ t('access.publicLink') }}
          </button>
        </div>

        <div v-if="level === 'public' && shareUrl" class="access-dialog__share">
          <label class="access-dialog__share-label" for="canvas-share-url">{{
            t('access.shareLabel')
          }}</label>
          <div class="access-dialog__share-row">
            <input
              id="canvas-share-url"
              class="access-dialog__share-input"
              :value="shareUrl"
              readonly
            />
            <UiButton type="button" variant="ghost" size="sm" @click="onCopy">{{
              t('access.copyLink')
            }}</UiButton>
          </div>
          <p v-if="copied" class="access-dialog__copied" role="status">
            {{ t('access.linkCopied') }}
          </p>
          <p class="access-dialog__hint">{{ t('access.publicHint') }}</p>
        </div>
        <p v-else class="access-dialog__hint">{{ t('access.privateHint') }}</p>
      </section>

      <hr class="access-dialog__divider" />

      <ResourceAccessPanel
        ref="panelRef"
        :entries="access.entries.value"
        :loading="access.loading.value"
        :load-error="access.loadError.value"
        :inviting="access.inviting.value"
        :invite-errors="access.inviteErrors.value"
        @invite="onInvite"
        @change-role="access.changeRole"
        @revoke="access.revoke"
        @reload="access.load"
      />
    </div>
  </UiDialog>
</template>

<style scoped>
.access-dialog {
  display: grid;
  gap: 1rem;
  margin-top: 1rem;
}
.access-dialog__section {
  display: grid;
  gap: 0.75rem;
}
.access-dialog__title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
}
.access-dialog__segment {
  display: inline-flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.access-dialog__segment-btn {
  padding: 0.5rem 0.85rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
.access-dialog__segment-btn--active {
  border-color: var(--color-accent);
  background: var(--color-accent-soft, rgba(0, 0, 0, 0.04));
  color: var(--color-accent);
}
.access-dialog__segment-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.access-dialog__share {
  display: grid;
  gap: 0.35rem;
}
.access-dialog__share-label {
  font-size: 0.85rem;
  font-weight: 500;
}
.access-dialog__share-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}
.access-dialog__share-input {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 0 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface-alt, var(--color-surface));
  color: var(--color-text);
  font: inherit;
  font-size: 0.875rem;
}
.access-dialog__share-input:focus {
  outline: none;
  border-color: rgba(0, 0, 0, 0.3);
  box-shadow: 0 0 0 2px var(--color-accent-soft, rgba(0, 0, 0, 0.08));
}
.access-dialog__copied {
  margin: 0;
  color: var(--color-success);
  font-size: 0.8rem;
  font-weight: 500;
}
.access-dialog__hint {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.8rem;
}
.access-dialog__divider {
  border: 0;
  border-top: 1px solid var(--color-border);
  margin: 0;
}
</style>
