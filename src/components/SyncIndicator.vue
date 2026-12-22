<script setup lang="ts">
import { mdiCloudAlert, mdiCloudCheck, mdiCloudOff, mdiCloudSync, mdiRefresh } from '@mdi/js'
import { computed } from 'vue'
import { formatDateTime } from '../lib/format'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()

const oView = computed(() => {
  const iPending = oDataStore.iPending
  switch (oDataStore.sStatus) {
    case 'loading':
      return { sIcon: mdiCloudSync, sColor: 'primary', sLabel: 'Sincronizando' }
    case 'saving':
      return { sIcon: mdiCloudSync, sColor: 'primary', sLabel: 'Guardando' }
    case 'offline':
      return { sIcon: mdiCloudOff, sColor: 'warning', sLabel: iPending ? `Sin conexión · ${iPending}` : 'Sin conexión' }
    case 'error':
      return { sIcon: mdiCloudAlert, sColor: 'error', sLabel: 'Error' }
    default:
      if (iPending) return { sIcon: mdiCloudSync, sColor: 'warning', sLabel: `${iPending} sin subir` }
      // Nothing pending, but something of this device was overtaken: it has to be seen
      return oDataStore.sDiscarded
        ? { sIcon: mdiCloudAlert, sColor: 'warning', sLabel: 'Cambio descartado' }
        : { sIcon: mdiCloudCheck, sColor: 'success', sLabel: 'Al día' }
  }
})
</script>

<template>
  <v-menu location="bottom end" :close-on-content-click="false">
    <template #activator="{ props: oActivator }">
      <v-chip v-bind="oActivator" :color="oView.sColor" variant="tonal" class="mr-1" :prepend-icon="oView.sIcon">
        <span class="d-none d-sm-inline">{{ oView.sLabel }}</span>
      </v-chip>
    </template>
    <v-card min-width="280" max-width="340">
      <v-card-text>
        <div class="text-subtitle-2 mb-1">{{ oView.sLabel }}</div>
        <div v-if="oDataStore.sError" class="text-error text-body-2 mb-2">{{ oDataStore.sError }}</div>
        <!-- Something this device had queued was overtaken: said once, and closable -->
        <v-alert
          v-if="oDataStore.sDiscarded"
          type="warning"
          variant="tonal"
          density="compact"
          class="mb-2"
          closable
          close-label="Entendido"
          @click:close="oDataStore.sDiscarded = null"
        >
          {{ oDataStore.sDiscarded }}
        </v-alert>
        <div class="text-body-2 text-medium-emphasis">
          <div v-if="oDataStore.sLastSync">Última sincronización: {{ formatDateTime(oDataStore.sLastSync) }}</div>
          <div>Cambios pendientes: {{ oDataStore.iPending }}</div>
          <div v-if="oDataStore.sHeadSha">Versión: {{ oDataStore.sHeadSha.slice(0, 7) }}</div>
        </div>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn :prepend-icon="mdiRefresh" :loading="oDataStore.sStatus === 'loading' || oDataStore.sStatus === 'saving'" @click="oDataStore.sync()">
          Sincronizar
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-menu>
</template>
