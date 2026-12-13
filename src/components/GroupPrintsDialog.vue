<script setup lang="ts">
/* Groups prints already registered into one print in several parts: a name for
   the whole piece and the prints that make it up. With oProject, the chosen
   prints join that piece instead. */
import { mdiClose, mdiMagnify, mdiPuzzleOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import PrintThumb from './PrintThumb.vue'
import { useLookups } from '../composables/useLookups'
import { PRINT_STATUS_COLOR } from '../domain/options'
import { commonTitlePrefix, modelKey, partTitle } from '../domain/parts'
import { createRecord, touch } from '../domain/records'
import type { Print, Project } from '../domain/types'
import { formatEur, formatShortDate } from '../lib/format'
import { useDataStore } from '../stores/data'
import { searchQuery, useSearchText } from '../composables/useSearch'

const bOpen = defineModel<boolean>({ required: true })
// bProject: opened from Proyectos, so the new piece is a project
const oProps = defineProps<{ oProject?: Project | null; bProject?: boolean }>()
const emit = defineEmits<{ done: [sProjectId: string] }>()

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { smAndDown } = useDisplay()

const sName = ref('')
const bNameTyped = ref(false)
const iUnits = ref(1)
const sSearch = useSearchText()
const aSelected = ref<string[]>([])
const sError = ref('')
const bSaving = ref(false)

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  sName.value = oProps.oProject?.name ?? ''
  bNameTyped.value = !!oProps.oProject
  iUnits.value = 1
  sSearch.value = ''
  aSelected.value = []
  sError.value = ''
})

/* Prints that are not part of any piece yet */
const aFree = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const oProjectIds = new Set(oData.projects.map((oProject) => oProject.id))
  return oData.prints.filter((oPrint) => !oPrint.projectId || !oProjectIds.has(oPrint.projectId))
})
const aChosen = computed(() => aFree.value.filter((oPrint) => aSelected.value.includes(oPrint.id)))

/* Until a name is typed, the name the chosen prints share is proposed */
watch(aChosen, (aPrints) => {
  if (!bNameTyped.value) sName.value = commonTitlePrefix(aPrints.map((oPrint) => oPrint.title))
})
const onNameInput = () => (bNameTyped.value = true)

/* Likely partners first: same model link or same name as what is already chosen */
const aRows = computed(() => {
  const sQuery = searchQuery(sSearch.value)
  const oModels = new Set([...aChosen.value.map((oPrint) => modelKey(oPrint.modelUrl)), modelKey(oProps.oProject?.modelUrl)].filter(Boolean))
  const sPiece = sName.value.trim().toLocaleLowerCase('es')
  return aFree.value
    .filter((oPrint) => !sQuery || oPrint.title.toLocaleLowerCase('es').includes(sQuery))
    .map((oPrint) => {
      const bSameModel = oModels.has(modelKey(oPrint.modelUrl))
      const bSameName = sPiece.length >= 3 && oPrint.title.toLocaleLowerCase('es').startsWith(sPiece)
      return { oPrint, bSuggested: !aSelected.value.includes(oPrint.id) && (bSameModel || bSameName), bSameModel }
    })
    .sort(
      (oLeft, oRight) =>
        Number(aSelected.value.includes(oRight.oPrint.id)) - Number(aSelected.value.includes(oLeft.oPrint.id)) ||
        Number(oRight.bSuggested) - Number(oLeft.bSuggested) ||
        oRight.oPrint.date.localeCompare(oLeft.oPrint.date),
    )
})

const toggle = (sId: string) =>
  (aSelected.value = aSelected.value.includes(sId) ? aSelected.value.filter((sCandidate) => sCandidate !== sId) : [...aSelected.value, sId])

const fTotal = computed(() => aChosen.value.reduce((fSum, oPrint) => fSum + (mCosts.value.get(oPrint.id)?.fTotal ?? 0), 0))

async function confirm() {
  const sPieceName = sName.value.trim()
  if (!sPieceName) return void (sError.value = 'Falta el nombre de la pieza.')
  if (aChosen.value.length === 0) return void (sError.value = 'No hay ninguna impresión marcada.')
  bSaving.value = true
  try {
    let oProject = oProps.oProject ?? null
    if (!oProject) {
      const aLinks = [...new Set(aChosen.value.map((oPrint) => oPrint.modelUrl).filter((sUrl): sUrl is string => !!sUrl))]
      const aColors = [...new Set(aChosen.value.flatMap((oPrint) => oPrint.colors ?? []))]
      oProject = createRecord<Project>({
        name: sPieceName,
        units: Math.max(1, Math.round(Number(iUnits.value) || 1)),
        tracked: !!oProps.bProject,
        ...(aLinks.length === 1 ? { modelUrl: aLinks[0] } : {}),
        ...(aColors.length ? { colors: aColors } : {}),
      })
      await oDataStore.upsert('projects', oProject)
    }
    // A print made for an order hands it to the piece (when the piece is for nobody yet): parts never hold one
    const oOrdered = aChosen.value.find((oPrint) => oPrint.saleId)
    if (oOrdered && !oProject.saleId) {
      oProject = touch<Project>({ ...oProject, saleId: oOrdered.saleId, ...(oOrdered.saleLine ? { saleLine: oOrdered.saleLine } : {}), tracked: true })
      await oDataStore.upsert('projects', oProject)
    }
    for (const oPrint of aChosen.value) {
      const { saleId: _sSale, saleLine: _sLine, ...oRest } = oPrint
      await oDataStore.upsert('prints', touch({ ...oRest, projectId: oProject.id, title: partTitle(oPrint.title, oProject.name) } as Print))
    }
    emit('done', oProject.id)
    bOpen.value = false
  } finally {
    bSaving.value = false
  }
}
</script>

<template>
  <v-dialog v-model="bOpen" max-width="860" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <v-icon :icon="mdiPuzzleOutline" size="28" color="primary" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ oProject ? `Añadir a «${oProject.name}»` : 'Impresión por partes' }}</div>
          <div class="text-h6">{{ oProject ? 'Añadir impresiones ya hechas' : 'Agrupar impresiones ya hechas' }}</div>
        </div>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="group-body">
        <v-row v-if="!oProject" dense class="mb-1">
          <v-col cols="12" sm="8">
            <v-text-field
              v-model="sName"
              label="Nombre de la pieza"
              placeholder="Se propone al marcar las impresiones"
              persistent-placeholder
              autofocus
              @update:model-value="onNameInput"
            />
          </v-col>
          <v-col cols="12" sm="4">
            <v-text-field v-model.number="iUnits" type="number" min="1" label="Piezas completas" />
          </v-col>
        </v-row>

        <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar impresión" density="compact" clearable class="mb-2" />

        <div class="pick-list">
          <div
            v-for="oRow in aRows"
            :key="oRow.oPrint.id"
            class="pick"
            :class="{ 'pick--on': aSelected.includes(oRow.oPrint.id) }"
            role="checkbox"
            :aria-checked="aSelected.includes(oRow.oPrint.id)"
            tabindex="0"
            @click="toggle(oRow.oPrint.id)"
            @keydown.space.prevent="toggle(oRow.oPrint.id)"
            @keydown.enter.prevent="toggle(oRow.oPrint.id)"
          >
            <v-checkbox-btn :model-value="aSelected.includes(oRow.oPrint.id)" color="primary" tabindex="-1" class="flex-grow-0" @click.stop="toggle(oRow.oPrint.id)" />
            <PrintThumb :o-print="oRow.oPrint" :i-size="40" />
            <div class="flex-grow-1 min-w-0">
              <div class="pick__title">{{ oRow.oPrint.title }}</div>
              <div class="text-caption text-medium-emphasis text-tabular">
                {{ formatShortDate(oRow.oPrint.date) }}, {{ formatEur(mCosts.get(oRow.oPrint.id)?.fTotal ?? 0) }}
                <span v-if="oRow.bSuggested" class="text-primary">, {{ oRow.bSameModel ? 'mismo modelo' : 'mismo nombre' }}</span>
              </div>
            </div>
            <v-chip size="x-small" variant="tonal" :color="PRINT_STATUS_COLOR[oRow.oPrint.status]">{{ oRow.oPrint.status }}</v-chip>
          </div>
          <div v-if="aRows.length === 0" class="text-body-2 text-medium-emphasis pa-4">Ninguna impresión suelta coincide con la búsqueda.</div>
        </div>
        <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-3">{{ sError }}</v-alert>
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <span class="text-body-2 text-medium-emphasis text-tabular">
          {{ aChosen.length === 1 ? '1 marcada' : `${aChosen.length} marcadas` }}<template v-if="aChosen.length">, {{ formatEur(fTotal) }}</template>
        </span>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" :loading="bSaving" :disabled="aChosen.length === 0" @click="confirm">
          {{ oProject ? 'Añadir' : 'Agrupar' }}{{ aChosen.length ? ` ${aChosen.length}` : '' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.group-body {
  padding: 20px 24px !important;
}
.pick-list {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 12px;
  overflow: hidden;
}
.pick {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 14px 6px 6px;
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
  cursor: pointer;
}
.pick:first-child {
  border-top: none;
}
.pick:hover,
.pick:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.04);
  outline: none;
}
.pick--on {
  background: rgba(var(--v-theme-primary), 0.1) !important;
}
.pick__title {
  font-weight: 500;
  line-height: 1.3;
}
.min-w-0 {
  min-width: 0;
}
@media (max-width: 959px) {
  .group-body {
    padding: 16px !important;
  }
}
</style>
