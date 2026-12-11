<script setup lang="ts">
import { useOpenGuard } from '../composables/useOpenGuard'
/* Editor of a maintenance task: what it is, how often (days and/or printer
   hours, whichever comes first), how it is done and every time it was done. */
import {
  mdiCalendarClock,
  mdiCheckCircleOutline,
  mdiClose,
  mdiDelete,
  mdiEyeOutline,
  mdiPencilOutline,
  mdiTextBoxOutline,
  mdiToolboxOutline,
  mdiWrenchOutline,
} from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import MaintenanceLogDialog from './MaintenanceLogDialog.vue'
import { todayIso } from '../domain/calc'
import { DUE_LEVEL_COLOR, intervalLabel, printerHours, taskState } from '../domain/maintenance'
import { cloneRecord, createRecord, touch } from '../domain/records'
import type { MaintenanceLog, MaintenanceTask } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { renderMarkdown } from '../lib/markdown'
import { useDataStore } from '../stores/data'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oTask: MaintenanceTask | null }>()

const oDataStore = useDataStore()
const { smAndDown } = useDisplay()

type TaskDraft = Omit<MaintenanceTask, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<MaintenanceTask, 'id' | 'createdAt' | 'updatedAt'>>
const emptyTask = (): TaskDraft => ({ task: '', log: [] })

const oDraft = ref<TaskDraft>(emptyTask())
const sError = ref('')
const bConfirmDelete = ref(false)
const bEditGuide = ref(false)
/* New tasks: when it was last done (empty = never) */
const sFirstDone = ref<string>('')

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  oDraft.value = oProps.oTask ? cloneRecord(oProps.oTask) : emptyTask()
  sError.value = ''
  bConfirmDelete.value = false
  bEditGuide.value = !oProps.oTask?.howTo
  sFirstDone.value = ''
})

/* The live record (logs registered from here are saved at once) */
const oLive = computed(() => oDataStore.oData?.maintenance.find((oTask) => oTask.id === oDraft.value.id))
const fNowHours = computed(() => (oDataStore.oData ? printerHours(oDataStore.oData) : 0))
const oState = computed(() => taskState({ ...(oDraft.value as MaintenanceTask), log: oLive.value?.log ?? oDraft.value.log }, fNowHours.value, todayIso()))
const aHistory = computed(() =>
  [...(oLive.value?.log ?? oDraft.value.log)].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.printerHours - oLeft.printerHours),
)
const sGuideHtml = computed(() => renderMarkdown(oDraft.value.howTo))

const sDueText = computed(() => {
  const oValue = oState.value
  if (oValue.sLevel === 'none') return 'Sin periodicidad: se hace cuando haga falta.'
  if (oValue.sLevel === 'never') return 'Sin registrar todavía.'
  const aBits: string[] = []
  if (oValue.iDaysLeft !== undefined && oValue.sDueDate) {
    aBits.push(oValue.iDaysLeft < 0 ? `venció el ${formatDate(oValue.sDueDate)} (hace ${-oValue.iDaysLeft} días)` : oValue.iDaysLeft === 0 ? 'vence hoy' : `vence el ${formatDate(oValue.sDueDate)} (en ${oValue.iDaysLeft} días)`)
  }
  if (oValue.fHoursLeft !== undefined) {
    const fLeft = Math.round(oValue.fHoursLeft * 10) / 10
    aBits.push(fLeft <= 0 ? `pasada por ${formatNumber(-fLeft)} h de impresión` : `quedan ${formatNumber(fLeft)} h de impresión`)
  }
  const sText = aBits.join('; ')
  return sText.charAt(0).toUpperCase() + sText.slice(1) + '.'
})

function sanitize(oTask: TaskDraft): TaskDraft {
  const oClean: TaskDraft = { ...oTask, task: oTask.task.trim() }
  for (const sKey of ['everyDays', 'everyHours'] as const) {
    const fValue = Number(oClean[sKey])
    if (!(fValue > 0)) delete oClean[sKey]
    else oClean[sKey] = Math.round(fValue)
  }
  for (const sKey of ['description', 'howTo', 'material', 'frequencyLabel'] as const) if (!oClean[sKey]?.trim()) delete oClean[sKey]
  return oClean
}

const save = async () => {
  const oClean = sanitize(oDraft.value)
  if (!oClean.task) return void (sError.value = 'Falta el nombre de la tarea.')
  if (oClean.id) {
    // Logs may have changed from this dialog: keep the live ones
    await oDataStore.upsert('maintenance', touch({ ...(oClean as MaintenanceTask), log: oLive.value?.log ?? oClean.log }))
  } else {
    const aLog: MaintenanceLog[] = sFirstDone.value ? [{ date: sFirstDone.value, printerHours: Math.round(fNowHours.value * 10) / 10, notes: 'Última vez antes de registrarla' }] : []
    await oDataStore.upsert('maintenance', createRecord<MaintenanceTask>({ ...oClean, log: aLog }))
  }
  bOpen.value = false
}

/* Register from here: the task is saved first if it is new */
const bLogDialog = ref(false)
const oLogTask = ref<MaintenanceTask | null>(null)
const register = async () => {
  const oClean = sanitize(oDraft.value)
  if (!oClean.task) return void (sError.value = 'Falta el nombre de la tarea.')
  let oRecord: MaintenanceTask
  if (oClean.id) oRecord = touch({ ...(oClean as MaintenanceTask), log: oLive.value?.log ?? oClean.log })
  else {
    oRecord = createRecord<MaintenanceTask>({ ...oClean, log: [] })
    oDraft.value = { ...oDraft.value, id: oRecord.id, createdAt: oRecord.createdAt, updatedAt: oRecord.updatedAt }
  }
  await oDataStore.upsert('maintenance', oRecord)
  oLogTask.value = oRecord
  bLogDialog.value = true
}

const removeLog = async (oLog: MaintenanceLog) => {
  const oTask = oLive.value
  if (!oTask) return
  await oDataStore.upsert('maintenance', touch({ ...oTask, log: oTask.log.filter((oCandidate) => oCandidate !== oLog) }))
}

const remove = async () => {
  if (!oDraft.value.id) return
  await oDataStore.remove('maintenance', oDraft.value.id)
  bOpen.value = false
}
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="1180" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="mdiWrenchOutline" size="28" :color="DUE_LEVEL_COLOR[oState.sLevel]" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ oDraft.id ? intervalLabel(oDraft) : 'Nueva tarea de mantenimiento' }}</div>
          <input v-model="oDraft.task" class="editor__title" placeholder="Nombre de la tarea" aria-label="Nombre de la tarea" />
        </div>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="pa-0">
        <div class="editor__grid">
          <div class="editor__main">
            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiCalendarClock" size="20" color="primary" />Cada cuánto</div>
              <v-row dense>
                <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.everyDays" type="number" min="0" label="Cada (días)" /></v-col>
                <v-col cols="6" sm="4"><v-text-field v-model.number="oDraft.everyHours" type="number" min="0" label="Cada (horas de impresión)" /></v-col>
                <v-col cols="12" sm="4"><v-text-field v-model="oDraft.frequencyLabel" label="Etiqueta" placeholder="Trimestral" persistent-placeholder /></v-col>
              </v-row>
              <div class="text-caption text-medium-emphasis mt-2">
                Con días y horas, vence lo que llegue antes. Sin ninguno de los dos, la tarea queda como «cuando haga falta».
              </div>
              <v-row v-if="!oDraft.id" dense class="mt-2">
                <v-col cols="12" sm="6">
                  <v-text-field v-model="sFirstDone" type="date" label="Hecha por última vez" hint="Vacío si no se ha hecho nunca" persistent-hint clearable />
                </v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiTextBoxOutline" size="20" color="primary" />Qué es</div>
              <v-textarea v-model="oDraft.description" label="Descripción" rows="2" auto-grow />
              <v-text-field v-model="oDraft.material" label="Material necesario" class="mt-3" />
            </section>

            <section class="form-section">
              <div class="form-section__title">
                <v-icon :icon="mdiToolboxOutline" size="20" color="primary" />Cómo se hace
                <v-spacer />
                <v-btn-toggle v-model="bEditGuide" mandatory density="compact" variant="outlined" divided color="primary">
                  <v-btn :value="false" size="small" :prepend-icon="mdiEyeOutline">Ver</v-btn>
                  <v-btn :value="true" size="small" :prepend-icon="mdiPencilOutline">Editar</v-btn>
                </v-btn-toggle>
              </div>
              <v-textarea
                v-if="bEditGuide"
                v-model="oDraft.howTo"
                label="Pasos"
                rows="8"
                auto-grow
                hint="Admite formato: **negrita**, listas «1.» y enlaces [texto](https://…)"
                persistent-hint
              />
              <!-- eslint-disable-next-line vue/no-v-html -- sanitized by DOMPurify in renderMarkdown -->
              <div v-else-if="sGuideHtml" class="guide" v-html="sGuideHtml" />
              <div v-else class="text-body-2 text-medium-emphasis">Sin pasos escritos.</div>
            </section>
            <v-alert v-if="sError" type="error" variant="tonal" density="compact">{{ sError }}</v-alert>
          </div>

          <aside class="editor__side">
            <div class="editor__sticky">
              <div class="text-body-2 text-medium-emphasis">Estado</div>
              <div class="due" :class="`text-${DUE_LEVEL_COLOR[oState.sLevel]}`">
                {{ { overdue: 'Vencida', soon: 'Próxima', ok: 'Al día', never: 'Sin registrar', none: 'Cuando haga falta' }[oState.sLevel] }}
              </div>
              <v-progress-linear
                v-if="oState.sLevel !== 'none'"
                :model-value="Math.min(100, oState.fProgress * 100)"
                :color="DUE_LEVEL_COLOR[oState.sLevel]"
                bg-color="pending"
                bg-opacity="0.25"
                height="8"
                rounded
                class="mt-2"
              />
              <div class="text-body-2 mt-2">{{ sDueText }}</div>

              <v-btn color="success" variant="flat" block class="mt-4" :prepend-icon="mdiCheckCircleOutline" @click="register">Registrar como hecha</v-btn>

              <div class="d-flex align-baseline mt-5">
                <span class="text-subtitle-2 font-weight-bold">Historial</span>
                <v-spacer />
                <span v-if="oState.fSpent > 0" class="text-caption text-medium-emphasis text-tabular">{{ formatEur(oState.fSpent) }} gastados</span>
              </div>
              <div v-for="(oLog, iIndex) in aHistory" :key="`${oLog.date}-${iIndex}`" class="log">
                <div class="flex-grow-1 min-w-0">
                  <div class="text-body-2 font-weight-medium text-tabular">
                    {{ formatDate(oLog.date) }}, a las {{ formatNumber(oLog.printerHours) }} h<template v-if="oLog.cost">, {{ formatEur(oLog.cost) }}</template>
                  </div>
                  <div v-if="oLog.notes" class="text-caption text-medium-emphasis">{{ oLog.notes }}</div>
                </div>
                <v-btn v-if="oDraft.id" :icon="mdiDelete" size="small" variant="text" aria-label="Eliminar registro" @click="removeLog(oLog)" />
              </div>
              <div v-if="aHistory.length === 0" class="text-caption text-medium-emphasis mt-2">Ningún registro todavía.</div>
            </div>
          </aside>
        </div>
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <template v-if="oDraft.id">
          <v-btn v-if="!bConfirmDelete" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirmDelete = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" min-width="120" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
    <MaintenanceLogDialog v-model="bLogDialog" :o-task="oLogTask" />
  </v-dialog>
</template>

<style scoped>
.due {
  font-size: 1.5rem;
  font-weight: 600;
  line-height: 1.2;
}
.log {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid rgba(var(--v-border-color), 0.1);
}
.log:first-of-type {
  margin-top: 8px;
}
.guide {
  font-size: 0.9375rem;
  line-height: 1.6;
  max-width: 72ch;
}
.guide :deep(p) {
  margin: 0 0 0.75em;
}
.guide :deep(ol),
.guide :deep(ul) {
  padding-left: 1.4em;
  margin: 0 0 0.75em;
}
.guide :deep(li) {
  margin-bottom: 0.35em;
}
.guide :deep(a) {
  color: rgb(var(--v-theme-primary));
}
.min-w-0 {
  min-width: 0;
}
</style>
