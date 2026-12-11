<script setup lang="ts">
/* Notice of a new version of the app. A tab left open for days kept running the old
   code (and its old copy of the data) until it was closed: now the service worker
   is checked every 30 minutes and whenever the tab comes back to the front. */
import { mdiUpdate } from '@mdi/js'
import { useRegisterSW } from 'virtual:pwa-register/vue'

const UPDATE_CHECK_MS = 30 * 60 * 1000

const { needRefresh, updateServiceWorker } = useRegisterSW({
  immediate: true,
  onRegisteredSW(_sUrl, oRegistration) {
    if (!oRegistration) return
    const check = () => {
      if (navigator.onLine) void oRegistration.update().catch(() => undefined)
    }
    setInterval(check, UPDATE_CHECK_MS)
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
  },
  // Without a service worker (private mode, blocked) the app simply runs from the network
  onRegisterError: () => undefined,
})
</script>

<template>
  <v-snackbar v-model="needRefresh" :timeout="-1" location="bottom right" color="surface-variant" multi-line>
    <div class="d-flex align-center ga-3">
      <v-icon :icon="mdiUpdate" />
      <span>Versión nueva de la app disponible. Al actualizar se recarga la página; los cambios guardados se conservan.</span>
    </div>
    <template #actions>
      <v-btn variant="text" @click="needRefresh = false">Más tarde</v-btn>
      <v-btn variant="flat" color="primary" @click="updateServiceWorker(true)">Actualizar</v-btn>
    </template>
  </v-snackbar>
</template>
