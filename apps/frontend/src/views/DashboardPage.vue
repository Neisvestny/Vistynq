<script setup lang="ts">
/**
 * Dashboard (docs/ui-ux.md §1) — spisok kanvasov iz GET /canvases (postranichno),
 * sozdanie kanvasa, sektsiya priglasheniy (ostavlena po resheniyu polzovatelya).
 */
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { EllipsisVertical } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiInput from '@/components/ui/UiInput.vue'
import UiDropdownMenu, { type MenuItem } from '@/components/ui/UiDropdownMenu.vue'
import { applyApiError } from '@/api/errors'
import { ApiError } from '@/api/http'
import { notify } from '@/api/notify'
import type { Canvas, Invitation } from '@/api/types'
import { useAuthStore } from '@/stores/auth'
import { useCanvasesStore } from '@/stores/canvases'
import { useInvitationsStore } from '@/stores/invitations'

const { t, locale } = useI18n()
const router = useRouter()
const auth = useAuthStore()
const store = useCanvasesStore()
const invites = useInvitationsStore()

/** Lokalnoe sostoyanie formy dialoga (ne globalnoe). */
const createErrors = ref<Record<string, string>>({})
const newTitle = ref('')
const createOpen = ref(false)

/** Dialog udaleniya: cel (kanvas) + otkryt (computed cherez nabor). */
const deleteTarget = ref<Canvas | null>(null)
const deleteOpen = computed({
  get: () => deleteTarget.value !== null,
  set: (value: boolean) => {
    if (!value) deleteTarget.value = null
  },
})

/** Dialog izmeneniya nazvaniya. */
const renameTarget = ref<Canvas | null>(null)
const renameTitle = ref('')
const renameErrors = ref<Record<string, string>>({})
const renaming = ref(false)
const renameOpen = computed({
  get: () => renameTarget.value !== null,
  set: (value: boolean) => {
    if (!value) renameTarget.value = null
  },
})

const greeting = computed(() => {
  const suffix = auth.user ? t('dashboard.greetingSuffix', { name: auth.user.displayName }) : ''
  return t('dashboard.greeting', { suffix })
})

async function onCreateCanvas() {
  if (store.creating) return

  createErrors.value = {}
  const title = newTitle.value.trim()
  if (!title) {
    createErrors.value.title = t('dashboard.canvasTitleRequired')
    return
  }

  try {
    const canvas = await store.create(title)
    createOpen.value = false
    newTitle.value = ''
    await router.push({ name: 'canvas', params: { id: canvas.id } })
  } catch (error) {
    applyApiError(error, createErrors.value)
  }
}

async function onDeleteCanvas(canvas: Canvas) {
  if (store.deletingId) return
  try {
    await store.remove(canvas.id)
    deleteTarget.value = null
    notify({ title: t('dashboard.canvasDeleted', { title: canvas.title }), status: 'success' })
  } catch (error) {
    notify({ title: applyApiError(error, {}), status: 'error' })
  }
}

/** Otkryvaet dialog izmeneniya nazvaniya s tekushchim zagolovkom kanvasa. */
function openRename(canvas: Canvas) {
  renameTarget.value = canvas
  renameTitle.value = canvas.title
  renameErrors.value = {}
}

async function onRenameCanvas() {
  if (renaming.value || !renameTarget.value) return

  renameErrors.value = {}
  const title = renameTitle.value.trim()
  if (!title) {
    renameErrors.value.title = t('dashboard.canvasTitleRequired')
    return
  }

  const canvas = renameTarget.value
  if (title === canvas.title) {
    renameOpen.value = false
    return
  }

  renaming.value = true
  try {
    await store.rename(canvas.id, title)
    renameOpen.value = false
    notify({ title: t('dashboard.canvasRenamed', { title }), status: 'success' })
  } catch (error) {
    applyApiError(error, renameErrors.value)
  } finally {
    renaming.value = false
  }
}

/** Podtverzhdaet udalenie iz dialoga (cel vsegda est, poka dialog otkryt). */
function confirmDelete() {
  if (deleteTarget.value) void onDeleteCanvas(deleteTarget.value)
}

/** Kontekstnoe menyu kartochki: izmenenie nazvaniya, udalenie, otmena. */
function canvasMenuItems(canvas: Canvas): MenuItem[] {
  return [
    { label: t('dashboard.renameCanvas'), onSelect: () => openRename(canvas) },
    {
      label: t('common.delete'),
      danger: true,
      onSelect: () => {
        deleteTarget.value = canvas
      },
    },
    { label: t('common.cancel') },
  ]
}

function formatDate(iso: string): string {
  const intlLocale = locale.value === 'en' ? 'en-US' : 'ru-RU'
  return new Date(iso).toLocaleDateString(intlLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function roleTone(canvas: Canvas): 'owner' | 'editor' | 'viewer' | undefined {
  if (canvas.access.myRole === 'owner') return 'owner'
  if (canvas.access.myRole === 'editor') return 'editor'
  if (canvas.access.myRole === 'viewer') return 'viewer'
  return undefined
}

function roleLabel(canvas: Canvas): string {
  switch (canvas.access.myRole) {
    case 'owner':
      return t('dashboard.roleOwner')
    case 'editor':
      return t('dashboard.roleEditor')
    case 'viewer':
      return t('dashboard.roleViewer')
    case 'none':
      return t('dashboard.roleNotesAccess')
    default:
      return ''
  }
}

async function goToPage(nextPage: number) {
  if (store.loading) return
  const target = Math.min(Math.max(1, nextPage), store.totalPages)
  if (target === store.page) return
  await store.load(target)
}

function invitationTypeLabel(invitation: Invitation): string {
  return invitation.resourceType === 'canvas'
    ? t('dashboard.inviteCanvasType')
    : t('dashboard.inviteNoteType')
}

async function onAcceptInvitation(invitation: Invitation) {
  if (invites.busyId) return
  try {
    await invites.accept(invitation.id)
    notify({
      title: t('dashboard.inviteAccepted', { title: invitation.title }),
      status: 'success',
    })
    await Promise.all([store.load(store.page || 1), invites.load()])
  } catch (error) {
    notify({
      title: t('dashboard.inviteAcceptError'),
      description: error instanceof ApiError ? error.message : undefined,
      status: 'error',
    })
  }
}

async function onDeclineInvitation(invitation: Invitation) {
  if (invites.busyId) return
  try {
    await invites.decline(invitation.id)
    notify({ title: t('dashboard.inviteDeclined'), status: 'success' })
    await invites.load()
  } catch (error) {
    notify({
      title: t('dashboard.inviteDeclineError'),
      description: error instanceof ApiError ? error.message : undefined,
      status: 'error',
    })
  }
}

onMounted(async () => {
  // guard uzhe vosstanovil sessiyu, no posle pryamogo F5 /auth/me mozhet ne byt
  if (!auth.user) {
    try {
      await auth.fetchMe()
    } catch {
      notify({ title: t('dashboard.profileLoadError'), status: 'error' })
    }
  }
  await Promise.all([store.load(), invites.load()])
})
</script>

<template>
  <div class="container dashboard">
    <header class="dashboard__header">
      <div>
        <h1 class="dashboard__title">{{ greeting }}</h1>
        <p class="dashboard__subtitle">{{ t('dashboard.subtitle') }}</p>
      </div>

      <UiDialog
        v-model:open="createOpen"
        :title="t('dashboard.createDialogTitle')"
        :description="t('dashboard.createDialogDescription')"
        :busy="store.creating"
      >
        <template #trigger>
          <UiButton class="dashboard__create-btn">+ {{ t('dashboard.createCanvas') }}</UiButton>
        </template>

        <form class="dashboard__create" novalidate @submit.prevent="onCreateCanvas">
          <UiInput
            id="new-canvas-title"
            v-model="newTitle"
            :placeholder="t('dashboard.titlePlaceholder')"
            :disabled="store.creating"
            :error="createErrors.title"
          >
            {{ t('dashboard.titleLabel') }}
          </UiInput>

          <UiButton type="submit" :disabled="store.creating">
            {{ store.creating ? t('common.creating') : t('common.create') }}
          </UiButton>
        </form>
      </UiDialog>
    </header>

    <section
      v-if="invites.items.length > 0 || invites.loadFailed"
      class="dashboard__invites"
      aria-labelledby="dashboard-invites-title"
    >
      <h2 id="dashboard-invites-title" class="dashboard__invites-title">
        {{ t('dashboard.invitesTitle') }}
      </h2>

      <p v-if="invites.loadFailed" class="dashboard__error" role="alert">
        {{ t('dashboard.invitesLoadError') }}
        <UiButton variant="ghost" size="sm" @click="invites.load()">
          {{ t('common.retry') }}
        </UiButton>
      </p>

      <ul v-else class="dashboard__invites-list">
        <li v-for="invitation in invites.items" :key="invitation.id" class="dashboard__invite">
          <div class="dashboard__invite-body">
            <div class="dashboard__invite-top">
              <h3 class="dashboard__invite-title">{{ invitation.title }}</h3>
              <UiBadge :tone="invitation.role === 'editor' ? 'editor' : 'viewer'">
                {{
                  invitation.role === 'editor'
                    ? t('dashboard.roleEditor')
                    : t('dashboard.roleViewer')
                }}
              </UiBadge>
            </div>
            <p class="dashboard__invite-meta">
              {{ invitationTypeLabel(invitation) }}
              <template v-if="invitation.invitedByName">
                · {{ t('dashboard.inviteFrom', { name: invitation.invitedByName }) }}
              </template>
              · {{ formatDate(invitation.createdAt) }}
            </p>
          </div>

          <div class="dashboard__invite-actions">
            <UiButton
              size="sm"
              :disabled="invites.busyId !== null"
              @click="onAcceptInvitation(invitation)"
            >
              {{ t('dashboard.acceptInvite') }}
            </UiButton>
            <UiButton
              variant="ghost"
              size="sm"
              :disabled="invites.busyId !== null"
              @click="onDeclineInvitation(invitation)"
            >
              {{ t('dashboard.declineInvite') }}
            </UiButton>
          </div>
        </li>
      </ul>
    </section>

    <!-- Loading -->
    <div
      v-if="store.loading"
      class="dashboard__grid"
      aria-busy="true"
      role="status"
      :aria-label="t('common.loading')"
    >
      <UiCard v-for="n in 3" :key="n" class="dashboard__skeleton" />
    </div>

    <!-- Error zagruzki -->
    <UiCard v-else-if="store.loadFailed" role="alert">
      <p class="dashboard__hint">{{ t('dashboard.loadErrorHint') }}</p>
      <UiButton variant="ghost" size="sm" @click="store.load(store.page || 1)">
        {{ t('common.retry') }}
      </UiButton>
    </UiCard>

    <!-- Pusto -->
    <UiCard v-else-if="store.items.length === 0">
      <h2 class="dashboard__empty-title">{{ t('dashboard.emptyTitle') }}</h2>
      <p class="dashboard__hint">{{ t('dashboard.emptyHint') }}</p>
    </UiCard>

    <!-- Spisok -->
    <template v-else>
      <ul class="dashboard__grid">
        <li v-for="canvas in store.items" :key="canvas.id" class="ui-card dashboard__card">
          <RouterLink
            class="dashboard__card-link"
            :to="{ name: 'canvas', params: { id: canvas.id } }"
          >
            <div class="dashboard__card-top">
              <h2 class="dashboard__card-title">{{ canvas.title }}</h2>
              <UiBadge v-if="roleLabel(canvas)" :tone="roleTone(canvas)">
                {{ roleLabel(canvas) }}
              </UiBadge>
              <UiBadge v-if="canvas.access.level === 'public'" tone="public">
                {{ t('dashboard.public') }}
              </UiBadge>
            </div>
          </RouterLink>

          <div class="dashboard__card-actions">
            <div class="dashboard__card-meta">
              <span class="dashboard__meta-text">
                {{ t('dashboard.notesShort', { count: canvas.noteCount ?? 0 }) }}
              </span>
              <span class="dashboard__meta-text">
                {{ formatDate(canvas.updatedAt ?? canvas.createdAt) }}
              </span>
            </div>

            <UiDropdownMenu
              v-if="canvas.access.myRole === 'owner'"
              :items="canvasMenuItems(canvas)"
            >
              <template #trigger>
                <UiButton
                  variant="ghost"
                  size="sm"
                  :aria-label="t('dashboard.canvasMenuLabel', { title: canvas.title })"
                >
                  <EllipsisVertical :size="16" aria-hidden="true" />
                </UiButton>
              </template>
            </UiDropdownMenu>
          </div>
        </li>
      </ul>

      <nav
        v-if="store.totalPages > 1"
        class="dashboard__pagination"
        :aria-label="t('dashboard.paginationLabel')"
      >
        <UiButton
          variant="ghost"
          size="sm"
          :disabled="store.loading || store.page <= 1"
          @click="goToPage(store.page - 1)"
        >
          {{ t('common.back') }}
        </UiButton>
        <span class="dashboard__pagination-info">
          <span aria-current="page">{{
            t('dashboard.pageInfo', { page: store.page, totalPages: store.totalPages })
          }}</span>
          <span class="dashboard__pagination-total">
            {{ t('dashboard.totalInfo', { total: store.total }) }}
          </span>
        </span>
        <UiButton
          variant="ghost"
          size="sm"
          :disabled="store.loading || store.page >= store.totalPages"
          @click="goToPage(store.page + 1)"
        >
          {{ t('common.forward') }}
        </UiButton>
      </nav>
    </template>

    <!-- Udalenie: podtverzhdenie po centru ekrana, ostalnoe zatemnyato. -->
    <UiDialog
      v-model:open="deleteOpen"
      :title="t('dashboard.deleteCanvas')"
      :description="
        deleteTarget ? t('dashboard.deleteConfirm', { title: deleteTarget.title }) : undefined
      "
      :busy="store.deletingId !== null"
    >
      <div class="dashboard__dialog-actions">
        <UiButton variant="danger" :disabled="store.deletingId !== null" @click="confirmDelete">
          {{ store.deletingId ? t('common.deleting') : t('common.delete') }}
        </UiButton>
        <UiButton variant="ghost" :disabled="store.deletingId !== null" @click="deleteOpen = false">
          {{ t('common.cancel') }}
        </UiButton>
      </div>
    </UiDialog>

    <!-- Izmenenie nazvaniya: dialog po centru ekrana, ostalnoe zatemnyato. -->
    <UiDialog
      v-model:open="renameOpen"
      :title="t('dashboard.renameCanvas')"
      :description="t('dashboard.renameDialogDescription')"
      :busy="renaming"
    >
      <form class="dashboard__create" novalidate @submit.prevent="onRenameCanvas">
        <UiInput
          id="rename-canvas-title"
          v-model="renameTitle"
          :placeholder="t('dashboard.titlePlaceholder')"
          :disabled="renaming"
          :error="renameErrors.title"
        >
          {{ t('dashboard.titleLabel') }}
        </UiInput>

        <div class="dashboard__dialog-actions">
          <UiButton type="submit" :disabled="renaming">
            {{ renaming ? t('common.saving') : t('common.save') }}
          </UiButton>
          <UiButton type="button" variant="ghost" :disabled="renaming" @click="renameOpen = false">
            {{ t('common.cancel') }}
          </UiButton>
        </div>
      </form>
    </UiDialog>
  </div>
</template>
