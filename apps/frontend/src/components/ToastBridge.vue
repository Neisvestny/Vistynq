<script setup lang="ts">
import { onUnmounted } from 'vue'
import { useToast } from '@/composables/useToast'
import { setNotifyHandler } from '@/api/notify'

const { notify } = useToast()
setNotifyHandler(notify)

onUnmounted(() => setNotifyHandler(null))
</script>

<template>
  <span hidden />
</template>
