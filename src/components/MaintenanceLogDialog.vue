<script setup lang="ts">
/* Registers that a maintenance task was done: date, printer hours at that moment, cost and notes. */
import { mdiCheckCircleOutline, mdiClose } from '@mdi/js'
import { ref, watch } from 'vue'
import { todayIso } from '../domain/calc'
import { printerHours } from '../domain/maintenance'
import { touch } from '../domain/records'
import type { MaintenanceTask } from '../domain/types'
import { formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const oProps = defineProps<{ oTask: MaintenanceTask | null }>()

const oDataStore = useDataStore()

const sDate = ref(todayIso())
const fHours = ref<number | null>(null)
const fCost = ref<number | null>(null)
const sNotes = ref('')
const sError = ref('')

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  sDate.value = todayIso()
  fHours.value = oDataStore.oData ? Math.round(printerHours(oDataStore.oData) * 10) / 10 : 0
  fCost.value = null
  sNotes.value = ''
  sError.value = ''
})

const save = async () => {
  const oTask = oProps.oTask
  if (!oTask) return
  if (!sDate.value) return void (sError.value = 'Falta la fecha.')
  const oLog = {
    date: sDate.value,
    printerHours: Math.max(0, Number(fHours.value) || 0),
    ...(Number(fCost.value) > 0 ? { cost: Number(fCost.value) } : {}),
    ...(sNotes.value.trim() ? { notes: sNotes.value.trim() } : {}),
  }
  await oDataStore.upsert('maintenance', touch({ ...oTask, log: [...oTask.log, oLog] }))
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="560">
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="mdiCheckCircleOutline" size="28" color="success" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">Registrar mantenimiento</div>
          <div class="text-h6">{{ oTask?.task }}</div>
        </div>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />
      <v-card-text class="editor__main">
        <v-row dense>
          <v-col cols="12" sm="6"><v-text-field v-model="sDate" type="date" label="Fecha" /></v-col>
          <v-col cols="12" sm="6">
            <v-text-field
              v-model.number="fHours"
              type="number"
              min="0"
              step="0.1"
              label="Horas de impresora"
              :hint="`Ahora: ${formatNumber(Math.round((oDataStore.oData ? printerHours(oDataStore.oData) : 0) * 10) / 10)} h`"
              persistent-hint
            />
          </v-col>
          <v-col cols="12" sm="6"><v-text-field v-model.number="fCost" type="number" min="0" step="0.01" label="Coste (€)" hint="Recambios o material gastado" persistent-hint /></v-col>
          <v-col cols="12"><v-textarea v-model="sNotes" label="Notas" rows="2" auto-grow /></v-col>
        </v-row>
        <v-alert v-if="sError" type="error" variant="tonal" density="compact">{{ sError }}</v-alert>
      </v-card-text>
      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="success" variant="flat" min-width="120" @click="save">Registrar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
