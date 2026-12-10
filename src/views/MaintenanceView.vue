<script setup lang="ts">
/* Maintenance of the printer: what is overdue, what comes next and what is fine,
   by days and by printer hours. */
import { mdiCheckCircleOutline, mdiClockEditOutline, mdiPlaylistPlus, mdiPlus, mdiWrenchOutline } from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import MaintenanceDialog from '../components/MaintenanceDialog.vue'
import MaintenanceLogDialog from '../components/MaintenanceLogDialog.vue'
import { realPrinterHours, todayIso } from '../domain/calc'
import { dailyPrintHours, DUE_LEVEL_COLOR, intervalLabel, maintenanceStates, printerHours, type DueLevel, type TaskState } from '../domain/maintenance'
import { X2D_TEMPLATES } from '../domain/maintenanceTemplates'
import { cloneRecord, createRecord } from '../domain/records'
import type { MaintenanceTask } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { xs } = useDisplay()

const sToday = todayIso()
const aStates = computed(() => (oDataStore.oData ? maintenanceStates(oDataStore.oData, sToday) : []))
const fHours = computed(() => (oDataStore.oData ? printerHours(oDataStore.oData) : 0))
const fRegistered = computed(() => (oDataStore.oData ? realPrinterHours(oDataStore.oData.prints) : 0))
const fOffset = computed(() => oDataStore.oData?.settings.printerHoursOffset ?? 0)
const fDaily = computed(() => (oDataStore.oData ? dailyPrintHours(oDataStore.oData.prints, sToday) : 0))

const oCounts = computed(() => {
  const mCount: Record<DueLevel, number> = { overdue: 0, soon: 0, ok: 0, never: 0, none: 0 }
  for (const oState of aStates.value) mCount[oState.sLevel]++
  const fSpent = aStates.value.reduce((fSum, oState) => fSum + oState.fSpent, 0)
  const iLogs = aStates.value.reduce((iSum, oState) => iSum + oState.oTask.log.length, 0)
  return { ...mCount, fSpent, iLogs }
})

const LEVEL_TEXT: Record<DueLevel, string> = { overdue: 'Vencida', soon: 'Próxima', ok: 'Al día', never: 'Sin registrar', none: 'Cuando haga falta' }
const round1 = (fValue: number) => Math.round(fValue * 10) / 10

/** "Venció hace 41 días" · "En 9 días o 34 h" */
function dueText(oState: TaskState): string {
  if (oState.sLevel === 'none') return 'Sin periodicidad'
  if (oState.sLevel === 'never') return 'Nunca registrada'
  const aBits: string[] = []
  if (oState.iDaysLeft !== undefined) {
    aBits.push(oState.iDaysLeft < 0 ? `venció hace ${-oState.iDaysLeft} días` : oState.iDaysLeft === 0 ? 'vence hoy' : `en ${oState.iDaysLeft} días`)
  }
  if (oState.fHoursLeft !== undefined) {
    aBits.push(oState.fHoursLeft <= 0 ? `pasada por ${formatNumber(round1(-oState.fHoursLeft))} h` : `en ${formatNumber(round1(oState.fHoursLeft))} h de impresión`)
  }
  const sText = aBits.join(' o ')
  return sText.charAt(0).toUpperCase() + sText.slice(1)
}

/* ── Editors ────────────────────────────────────────────────────────── */
const bDialog = ref(false)
const oSelected = ref<MaintenanceTask | null>(null)
const openEditor = (oTask: MaintenanceTask | null) => {
  oSelected.value = oTask
  bDialog.value = true
}
const bLogDialog = ref(false)
const oLogTask = ref<MaintenanceTask | null>(null)
const markDone = (oTask: MaintenanceTask) => {
  oLogTask.value = oTask
  bLogDialog.value = true
}

/* ── Printer counter ────────────────────────────────────────────────── */
const bCounter = ref(false)
const fCounter = ref<number | null>(null)
const openCounter = () => {
  fCounter.value = round1(fHours.value)
  bCounter.value = true
}
const saveCounter = async () => {
  const oData = oDataStore.oData
  if (!oData || fCounter.value === null || Number.isNaN(Number(fCounter.value))) return
  const oSettings = cloneRecord(oData.settings)
  oSettings.printerHoursOffset = round1(Number(fCounter.value) - fRegistered.value)
  if (oSettings.printerHoursOffset === 0) delete oSettings.printerHoursOffset
  await oDataStore.saveSettings(oSettings)
  bCounter.value = false
}

/* ── X2D recommended tasks ──────────────────────────────────────────── */
const bTemplates = ref(false)
const aChosen = ref<string[]>([])
const aTemplateRows = computed(() =>
  X2D_TEMPLATES.map((oTemplate) => {
    const oTask = oTemplate.build(fDaily.value)
    const oExisting = oDataStore.oData?.maintenance.find((oCandidate) => oTemplate.aMatch.test(oCandidate.task))
    return { oTemplate, oTask, oExisting }
  }),
)
const openTemplates = () => {
  aChosen.value = aTemplateRows.value.filter((oRow) => !oRow.oExisting).map((oRow) => oRow.oTemplate.sKey)
  bTemplates.value = true
}
const addTemplates = async () => {
  for (const oRow of aTemplateRows.value) {
    if (aChosen.value.includes(oRow.oTemplate.sKey)) await oDataStore.upsert('maintenance', createRecord<MaintenanceTask>(oRow.oTask))
  }
  bTemplates.value = false
}
</script>

<template>
  <div>
    <!-- Figures -->
    <v-sheet border rounded="lg" class="figures mb-4 text-tabular">
      <div class="figure">
        <div class="figure__label">Horas de impresora</div>
        <div class="figure__value d-flex align-center ga-1">
          {{ formatNumber(round1(fHours)) }} h
          <v-btn :icon="mdiClockEditOutline" size="x-small" variant="text" aria-label="Ajustar al contador de la impresora" title="Ajustar al contador de la impresora" @click="openCounter" />
        </div>
        <div class="figure__note">
          <template v-if="fOffset">{{ formatNumber(round1(fRegistered)) }} h registradas {{ fOffset > 0 ? '+' : '−' }} {{ formatNumber(Math.abs(fOffset)) }} h de ajuste</template>
          <template v-else>registradas en impresiones cerradas</template>
        </div>
      </div>
      <div class="figure" :class="{ 'figure--alert': oCounts.overdue > 0 }">
        <div class="figure__label">Vencidas</div>
        <div class="figure__value" :class="{ 'text-error': oCounts.overdue > 0 }">{{ oCounts.overdue }}</div>
        <div class="figure__note">tareas fuera de plazo</div>
      </div>
      <div class="figure" :class="{ 'figure--warn': oCounts.soon + oCounts.never > 0 }">
        <div class="figure__label">Próximas</div>
        <div class="figure__value" :class="{ 'text-warning': oCounts.soon + oCounts.never > 0 }">{{ oCounts.soon + oCounts.never }}</div>
        <div class="figure__note">{{ oCounts.never ? `${oCounts.never} sin registrar` : 'en el último tramo del plazo' }}</div>
      </div>
      <div class="figure">
        <div class="figure__label">Al día</div>
        <div class="figure__value text-success">{{ oCounts.ok }}</div>
        <div class="figure__note">{{ oCounts.none ? `${oCounts.none} cuando haga falta` : 'dentro de plazo' }}</div>
      </div>
      <div class="figure">
        <div class="figure__label">Gasto en mantenimiento</div>
        <div class="figure__value">{{ formatEur(oCounts.fSpent) }}</div>
        <div class="figure__note">{{ oCounts.iLogs === 1 ? '1 registro' : `${oCounts.iLogs} registros` }}</div>
      </div>
    </v-sheet>

    <!-- Tools -->
    <div class="d-flex flex-wrap align-center ga-3 mb-4">
      <div class="text-body-2 text-medium-emphasis text-tabular">Uso medio de los últimos 90 días: {{ formatNumber(Math.round(fDaily * 100) / 100) }} h de impresión al día.</div>
      <v-spacer />
      <v-btn variant="tonal" color="primary" :prepend-icon="mdiPlaylistPlus" @click="openTemplates">{{ xs ? 'Recomendadas' : 'Tareas recomendadas X2D' }}</v-btn>
      <v-btn variant="flat" color="primary" :prepend-icon="mdiPlus" @click="openEditor(null)">Nueva tarea</v-btn>
    </div>

    <!-- Tasks, most urgent first -->
    <div class="tasks">
      <v-card
        v-for="oState in aStates"
        :key="oState.oTask.id"
        border
        flat
        class="task"
        :class="`task--${DUE_LEVEL_COLOR[oState.sLevel]}`"
        @click="openEditor(oState.oTask)"
      >
        <div class="task__body">
          <v-icon :icon="mdiWrenchOutline" :color="DUE_LEVEL_COLOR[oState.sLevel]" class="task__icon" />
          <div class="task__main">
            <div class="d-flex align-center flex-wrap ga-2">
              <span class="task__name">{{ oState.oTask.task }}</span>
              <v-chip size="x-small" variant="tonal" :color="DUE_LEVEL_COLOR[oState.sLevel]">{{ LEVEL_TEXT[oState.sLevel] }}</v-chip>
            </div>
            <div class="text-body-2 text-medium-emphasis">
              {{ oState.oTask.frequencyLabel ? `${oState.oTask.frequencyLabel}, ` : '' }}{{ intervalLabel(oState.oTask) }}
            </div>
            <div v-if="oState.oTask.description" class="task__description text-body-2 text-medium-emphasis">{{ oState.oTask.description }}</div>
          </div>
          <div class="task__due text-tabular">
            <div class="font-weight-medium" :class="`text-${DUE_LEVEL_COLOR[oState.sLevel]}`">{{ dueText(oState) }}</div>
            <v-progress-linear
              v-if="oState.sLevel !== 'none'"
              :model-value="Math.min(100, oState.fProgress * 100)"
              :color="DUE_LEVEL_COLOR[oState.sLevel]"
              bg-color="pending"
              bg-opacity="0.25"
              height="6"
              rounded
              class="my-2"
            />
            <div class="text-caption text-medium-emphasis">
              <template v-if="oState.oLast">Última vez: {{ formatDate(oState.oLast.date) }}, a las {{ formatNumber(oState.oLast.printerHours) }} h</template>
              <template v-else>Sin registros</template>
            </div>
          </div>
          <div class="task__action" @click.stop>
            <v-btn color="success" variant="tonal" :prepend-icon="mdiCheckCircleOutline" @click="markDone(oState.oTask)">Hecha</v-btn>
          </div>
        </div>
      </v-card>
    </div>
    <v-empty-state
      v-if="aStates.length === 0"
      :icon="mdiWrenchOutline"
      title="Sin tareas de mantenimiento"
      text="«Tareas recomendadas X2D» añade las periódicas de la impresora; «Nueva tarea», una propia."
    />

    <!-- Printer counter -->
    <v-dialog v-model="bCounter" max-width="520">
      <v-card class="editor">
        <div class="editor__head">
          <v-icon :icon="mdiClockEditOutline" size="28" color="primary" />
          <div class="editor__name">
            <div class="text-caption text-medium-emphasis">Horas de impresora</div>
            <div class="text-h6">Ajustar al contador</div>
          </div>
        </div>
        <v-divider />
        <v-card-text class="editor__main">
          <div class="text-body-2">
            Las impresiones cerradas suman {{ formatNumber(round1(fRegistered)) }} h. Si el contador de la impresora marca otra cifra (horas anteriores a
            los registros, pruebas sin registrar…), la diferencia se guarda como ajuste y se suma desde ahora.
          </div>
          <v-text-field v-model.number="fCounter" type="number" min="0" step="0.1" label="Horas que marca la impresora" class="mt-4" autofocus />
          <div class="text-caption text-medium-emphasis text-tabular">
            Ajuste resultante: {{ formatNumber(round1((Number(fCounter) || 0) - fRegistered)) }} h
          </div>
        </v-card-text>
        <v-divider />
        <v-card-actions class="editor__actions ga-2">
          <v-spacer />
          <v-btn variant="text" @click="bCounter = false">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" @click="saveCounter">Guardar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Recommended tasks -->
    <v-dialog v-model="bTemplates" max-width="760" scrollable>
      <v-card class="editor">
        <div class="editor__head">
          <v-icon :icon="mdiPlaylistPlus" size="28" color="primary" />
          <div class="editor__name">
            <div class="text-caption text-medium-emphasis">Bambu Lab X2D</div>
            <div class="text-h6">Tareas recomendadas</div>
          </div>
        </div>
        <v-divider />
        <v-card-text class="editor__main">
          <div class="text-body-2 text-medium-emphasis">
            Intervalos del calendario de la serie X publicado por bambuhub.net, que cita la wiki de Bambu Lab. Los de los ejes dependen del uso: con
            {{ formatNumber(Math.round(fDaily * 100) / 100) }} h al día se aplica el tramo «{{ fDaily >= 5 ? '5 h o más' : fDaily >= 1 ? 'de 1 a 5 h' : 'menos de 1 h' }}».
            Todo se puede cambiar después.
          </div>
          <div class="template-list mt-3">
            <label v-for="oRow in aTemplateRows" :key="oRow.oTemplate.sKey" class="template">
              <v-checkbox-btn v-model="aChosen" :value="oRow.oTemplate.sKey" color="primary" />
              <div class="flex-grow-1">
                <div class="font-weight-medium">{{ oRow.oTask.task }}</div>
                <div class="text-caption text-medium-emphasis">{{ intervalLabel(oRow.oTask) }}</div>
                <div v-if="oRow.oExisting" class="text-caption text-info">Ya existe una parecida: «{{ oRow.oExisting.task }}»</div>
              </div>
            </label>
          </div>
        </v-card-text>
        <v-divider />
        <v-card-actions class="editor__actions ga-2">
          <v-spacer />
          <v-btn variant="text" @click="bTemplates = false">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" :disabled="aChosen.length === 0" @click="addTemplates">Añadir {{ aChosen.length }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <MaintenanceDialog v-model="bDialog" :o-task="oSelected" />
    <MaintenanceLogDialog v-model="bLogDialog" :o-task="oLogTask" />
  </div>
</template>

<style scoped>
.tasks {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.task {
  padding: 14px 16px;
}
.task--error {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-error));
  background: rgba(var(--v-theme-error), 0.05);
}
.task--warning {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-warning));
}
.task__body {
  display: flex;
  align-items: center;
  gap: 16px;
}
.task__icon {
  flex: none;
}
.task__main {
  flex: 1 1 auto;
  min-width: 0;
}
.task__name {
  font-weight: 600;
  font-size: 1rem;
}
.task__description {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  margin-top: 4px;
  max-width: 80ch;
}
.task__due {
  flex: 0 0 280px;
}
.task__action {
  flex: none;
}
.template-list {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  overflow: hidden;
}
.template {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px 8px 6px;
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
  cursor: pointer;
}
.template:first-child {
  border-top: none;
}
@media (max-width: 959px) {
  .task__body {
    flex-wrap: wrap;
  }
  .task__main {
    flex-basis: calc(100% - 40px);
  }
  .task__due {
    flex: 1 1 200px;
    margin-left: 40px;
  }
}
</style>
