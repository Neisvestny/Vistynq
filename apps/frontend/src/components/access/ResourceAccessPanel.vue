<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Trash2 } from 'lucide-vue-next'
import UiBadge from '@/components/ui/UiBadge.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiDropdownMenu, { type MenuItem } from '@/components/ui/UiDropdownMenu.vue'
import UiInput from '@/components/ui/UiInput.vue'
import { isValidEmail } from '@/api/errors'
import type { AccessEntry, InviteRequest } from '@/api/types'

const props = withDefaults(
  defineProps<{
    entries: AccessEntry[]
    loading?: boolean
    loadError?: string | null
    inviting?: boolean
    inviteErrors?: Record<string, string>
  }>(),
  {
    loading: false,
    loadError: null,
    inviting: false,
    inviteErrors: () => ({}),
  }
)

const emit = defineEmits<{
  invite: [payload: InviteRequest]
  'change-role': [entry: AccessEntry, role: 'viewer' | 'editor']
  revoke: [entry: AccessEntry]
  reload: []
}>()

const { t } = useI18n()
const email = ref('')
const role = ref<'viewer' | 'editor'>('viewer')
/* Клиентские ошибки поля email (формат, дубликат). Серверные приходят
   пропом inviteErrors — показываем то, что есть, локальная важнее. */
const localEmailError = ref<string | null>(null)
/* Зелёный лейбл «Приглашение отправлено» под кнопкой после успеха. */
const inviteSent = ref(false)

/* Правка в поле снимает клиентскую ошибку: не висит после исправления.
   Лейбл успеха гаснет при начале нового ввода, но не при очистке формы
   после самой отправки (там email ставится в '' — значение пустое). */
watch(email, (value) => {
  localEmailError.value = null
  if (value.trim()) inviteSent.value = false
})

function revokeKey(entry: AccessEntry): string {
  return entry.invitationId ?? entry.userId ?? entry.email
}

/* Меню-мусорка карточки: вопрос подтверждения в шапке (label) +
   «Отозвать» (danger) и «Отмена». Меню рендерится в портале —
   верстка карточки от него не зависит. */
function revokeMenuItems(entry: AccessEntry): MenuItem[] {
  return [
    {
      label: t('access.revoke'),
      danger: true,
      onSelect: () => emit('revoke', entry),
    },
    { label: t('common.cancel') },
  ]
}

/* Вопрос подтверждения в шапке меню. */
function revokeMenuLabel(entry: AccessEntry): string {
  return entry.pending
    ? t('access.revokeInviteConfirm', { email: entry.email })
    : t('access.revokeConfirm', { email: entry.email })
}

const sortedEntries = computed(() => {
  return [...props.entries].sort((a, b) => {
    if (a.pending !== b.pending) return a.pending ? 1 : -1
    return a.email.localeCompare(b.email, 'ru')
  })
})

/* Ошибка под полем email: локальная (валидация до запроса) имеет
   приоритет над серверной из inviteErrors. */
const emailError = computed(() => localEmailError.value ?? props.inviteErrors.email ?? null)

function onInvite(): void {
  const value = email.value.trim()
  if (!value) return

  /* Пузырь браузера отключён (novalidate) — валидируем сами, тем же
     regex, что в auth-формах, и показываем сообщение под инпутом. */
  if (!isValidEmail(value)) {
    localEmailError.value = t('access.emailInvalid')
    return
  }

  /* Дубликаты проверяем по уже загруженному списку: pending-инвайт или
     выданный доступ — ошибка без ухода запроса (бэкенд при этом не
     меняется, upsert роли для повторного инвайта остаётся). */
  const normalized = value.toLowerCase()
  const duplicate = props.entries.find((entry) => entry.email.trim().toLowerCase() === normalized)
  if (duplicate) {
    localEmailError.value = duplicate.pending
      ? t('access.inviteAlreadySent')
      : t('access.alreadyHasAccess')
    return
  }

  emit('invite', { email: value, role: role.value })
}

function onInviteSuccess(): void {
  email.value = ''
  role.value = 'viewer'
  inviteSent.value = true
}

defineExpose({ onInviteSuccess })
</script>

<template>
  <section class="access-panel">
    <div class="access-panel__section">
      <h3 class="access-panel__title">{{ t('access.usersTitle') }}</h3>

      <form class="access-panel__invite" novalidate @submit.prevent="onInvite">
        <div class="access-panel__invite-row">
          <div class="access-panel__invite-email">
            <UiInput
              id="access-invite-email"
              v-model="email"
              type="email"
              placeholder="email@example.com"
              autocomplete="email"
              :disabled="inviting"
            >
              {{ t('common.email') }}
            </UiInput>
            <p v-if="emailError" class="access-panel__error" role="alert">{{ emailError }}</p>
          </div>

          <label class="access-panel__role">
            <span class="access-panel__label">{{ t('access.roleLabel') }}</span>
            <select v-model="role" class="access-panel__select" :disabled="inviting">
              <option value="viewer">{{ t('access.roleViewer') }}</option>
              <option value="editor">{{ t('access.roleEditor') }}</option>
            </select>
            <p v-if="inviteErrors.role" class="access-panel__error">{{ inviteErrors.role }}</p>
          </label>

          <div class="access-panel__invite-submit">
            <UiButton type="submit" size="sm" :disabled="inviting || !email.trim()">
              {{ inviting ? t('access.inviting') : t('access.grant') }}
            </UiButton>
            <p v-if="inviteSent" class="access-panel__success" role="status">
              {{ t('access.inviteSent') }}
            </p>
          </div>
        </div>
      </form>
    </div>

    <div class="access-panel__section">
      <div class="access-panel__list-header">
        <h4 class="access-panel__subtitle">{{ t('access.accesses') }}</h4>
        <UiButton v-if="loadError" variant="ghost" size="sm" type="button" @click="emit('reload')">
          {{ t('common.retry') }}
        </UiButton>
      </div>

      <p v-if="loading" class="access-panel__muted">{{ t('common.loading') }}</p>
      <p v-else-if="loadError" class="access-panel__error">{{ loadError }}</p>
      <p v-else-if="sortedEntries.length === 0" class="access-panel__muted">
        {{ t('access.noAccess') }}
      </p>

      <ul v-else class="access-panel__list">
        <li v-for="entry in sortedEntries" :key="revokeKey(entry)" class="access-panel__item">
          <div class="access-panel__item-email">{{ entry.email }}</div>

          <div class="access-panel__item-actions">
            <UiBadge v-if="entry.pending" tone="neutral">{{
              t('access.pendingAcceptance')
            }}</UiBadge>

            <label v-if="!entry.pending && entry.userId" class="access-panel__inline-role">
              <span class="sr-only">{{ t('access.roleFor', { email: entry.email }) }}</span>
              <select
                class="access-panel__select access-panel__select--sm"
                :value="entry.role"
                @change="
                  emit(
                    'change-role',
                    entry,
                    ($event.target as HTMLSelectElement).value as 'viewer' | 'editor'
                  )
                "
              >
                <option value="viewer">{{ t('access.roleViewer') }}</option>
                <option value="editor">{{ t('access.roleEditor') }}</option>
              </select>
            </label>

            <UiDropdownMenu :items="revokeMenuItems(entry)" :label="revokeMenuLabel(entry)">
              <template #trigger>
                <UiButton
                  variant="ghost"
                  size="sm"
                  icon
                  type="button"
                  :aria-label="
                    entry.pending
                      ? t('access.revokeInvite', { email: entry.email })
                      : t('access.revokeAccess', { email: entry.email })
                  "
                >
                  <Trash2 :size="16" aria-hidden="true" />
                </UiButton>
              </template>
            </UiDropdownMenu>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.access-panel {
  display: grid;
  gap: 1rem;
}
.access-panel__section {
  display: grid;
  gap: 0.75rem;
}
.access-panel__title,
.access-panel__subtitle {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 600;
}
.access-panel__invite-row {
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.75rem;
  align-items: end;
}
.access-panel__invite-email,
.access-panel__role {
  display: grid;
  gap: 0.25rem;
}
.access-panel__invite-submit {
  display: grid;
  gap: 0.25rem;
  justify-items: start;
}
.access-panel__success {
  margin: 0;
  color: var(--color-success);
  font-size: 0.8rem;
}
.access-panel__label {
  font-size: 0.85rem;
  font-weight: 500;
}
.access-panel__select {
  width: 100%;
  min-height: 40px;
  padding: 0 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
}
.access-panel__select--sm {
  min-height: 34px;
  padding: 0 0.5rem;
  font-size: 0.85rem;
}
.access-panel__list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.access-panel__muted {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.875rem;
}
.access-panel__error {
  margin: 0;
  color: var(--color-danger, #b42318);
  font-size: 0.8rem;
}
.access-panel__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.5rem;
  /* Большой список участников прокручивается внутри диалога, чтобы
     форма выдачи оставалась на виду. */
  max-height: 320px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.access-panel__item {
  display: flex;
  /* Карточка участника: два ряда фиксированной высоты — строка email
     и ряд контролов (селект/бейдж + мусорка). */
  flex-direction: column;
  justify-content: space-between;
  gap: 0.75rem;
  height: 96px;
  padding: 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: 8px;
}
.access-panel__item-email {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.9rem;
}
.access-panel__item-actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  justify-content: space-between;
}
.access-panel__inline-role {
  width: 110px;
}
</style>
