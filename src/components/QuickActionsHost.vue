<script setup lang="ts">
/* Dialogs of the quick actions, mounted once, and the floating button that
   offers them on the phone from any screen. */
import { mdiAlertOctagonOutline, mdiCashRegister, mdiCheck, mdiCubeOutline, mdiPlus, mdiPrinter3dNozzle, mdiScaleBalance, mdiTrayArrowDown } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useDisplay } from 'vuetify'
import LoadSpoolDialog from './LoadSpoolDialog.vue'
import PlatePickerDialog from './PlatePickerDialog.vue'
import PrintDialog from './PrintDialog.vue'
import SaleDialog from './SaleDialog.vue'
import WeighDialog from './WeighDialog.vue'
import { finishPrint, oQuick, runQuick, sell } from '../composables/useQuickActions'
import { oClosedNotice, useRunning } from '../composables/useRunning'
import { todayIso } from '../domain/calc'
import { usageFromSlice } from '../domain/colors'
import { finishPatch, repeatedUnits } from '../domain/finish'
import { normalizeLicense } from '../domain/gallery'
import type { Print } from '../domain/types'
import { savePhoto } from '../lib/photos'
import { plateSplit, type ThreeMfFile, type ThreeMfPlate } from '../lib/threemf'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const oRoute = useRoute()
const { smAndDown } = useDisplay()

const bPrint = ref(false)
const oPrint = ref<Print | null>(null)
const oDefaults = ref<Partial<Print>>({})
const oPatch = ref<Partial<Print> | undefined>(undefined)
const bPicker = ref(false)
const bWeigh = ref(false)
const bLoad = ref(false)
const bSale = ref(false)
const sError = ref('')
const bError = computed({ get: () => !!sError.value, set: (bValue: boolean) => void (bValue || (sError.value = '')) })

watch(
  () => oQuick.iRequest,
  () => {
    const oData = oDataStore.oData
    if (!oData) return
    if (oQuick.sAction === 'newPrint') {
      oPrint.value = null
      oPatch.value = undefined
      oDefaults.value = { status: 'En curso', date: todayIso() }
      bPrint.value = true
    } else if (oQuick.sAction === 'fromSliced') bPicker.value = true
    else if (oQuick.sAction === 'weigh') bWeigh.value = true
    else if (oQuick.sAction === 'loadSpool') bLoad.value = true
    else if (oQuick.sAction === 'sell') bSale.value = true
    else if (oQuick.sAction === 'finish' && oQuick.oPrint) {
      oPrint.value = oQuick.oPrint
      oDefaults.value = {}
      oPatch.value = finishPatch(oQuick.oPrint, oData.projects, oData.filaments, oQuick.sStatus, todayIso())
      bPrint.value = true
    }
  },
)

/** A plate of a sliced file becomes a new print in progress, everything proposed. */
async function onPlate(aPlates: ThreeMfPlate[], oFile: ThreeMfFile) {
  const oPlate = aPlates[0]
  if (!oPlate) return
  sError.value = ''
  let sPhoto: string | undefined
  try {
    sPhoto = oPlate.oImage ? await savePhoto(oPlate.oImage) : undefined
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  }
  const sFileTitle = oFile.sFileName.replace(/(\.gcode)?\.3mf$/i, '').replace(/[_-]+/g, ' ').trim()
  oPrint.value = null
  oPatch.value = undefined
  oDefaults.value = {
    title: oPlate.name || sFileTitle,
    status: 'En curso',
    date: todayIso(),
    units: repeatedUnits(oPlate.objects),
    minutes: oPlate.iPredictedMinutes ?? 0,
    usage: usageFromSlice(oPlate.aFilaments, oDataStore.oData?.filaments ?? []),
    ...(plateSplit(oPlate) ?? {}),
    ...(sPhoto ? { photo: sPhoto } : {}),
    ...(oPlate.objects.length ? { notes: `Objetos: ${oPlate.objects.join(', ')}` } : {}),
    ...(oFile.sDesigner ? { designer: oFile.sDesigner } : {}),
    ...(oFile.sLicense ? { license: normalizeLicense(oFile.sLicense) } : {}),
    ...(oFile.sModelUrl ? { modelUrl: oFile.sModelUrl } : {}),
  }
  bPrint.value = true
}

/* Floating button: phones only; Inicio already shows the same actions */
const bFab = computed(() => smAndDown.value && oRoute.name !== 'login' && oRoute.name !== 'home' && !!oDataStore.oData)
const { aRunning, closeDone, undoClose } = useRunning()

/** Opens the print closed in one tap, as saved, to review it. */
const reviewClosed = () => {
  const oClosed = oDataStore.oData?.prints.find((oCandidate) => oCandidate.id === oClosedNotice.sPrintId)
  oClosedNotice.bShow = false
  if (!oClosed) return
  oPrint.value = oClosed
  oDefaults.value = {}
  oPatch.value = undefined
  bPrint.value = true
}
</script>

<template>
  <PrintDialog v-model="bPrint" :o-print="oPrint" :o-defaults="oDefaults" :o-patch="oPatch" />
  <PlatePickerDialog v-model="bPicker" @picked="onPlate" />
  <WeighDialog v-model="bWeigh" :s-filament-id="oQuick.sFilamentId" />
  <LoadSpoolDialog v-model="bLoad" :s-slot="oQuick.sSlot" />
  <SaleDialog v-model="bSale" :o-sale="oQuick.oSale" :o-from="oQuick.oSellFrom" :i-request="oQuick.iRequest" />
  <v-snackbar v-model="bError" color="error" :timeout="5000">{{ sError }}</v-snackbar>
  <v-snackbar v-model="oClosedNotice.bShow" :timeout="10000" color="surface-variant" multi-line>
    {{ oClosedNotice.sText }}
    <template #actions>
      <v-btn variant="text" @click="reviewClosed">Revisar</v-btn>
      <v-btn variant="text" color="primary" @click="undoClose">Deshacer</v-btn>
    </template>
  </v-snackbar>

  <v-menu v-if="bFab" location="top end" offset="8" :close-on-content-click="true">
    <template #activator="{ props: oMenuProps }">
      <v-btn v-bind="oMenuProps" class="quick-fab" color="primary" :icon="mdiPlus" size="large" rounded="circle" elevation="6" aria-label="Acciones rápidas" />
    </template>
    <v-list density="comfortable" min-width="280" class="py-1">
      <template v-if="aRunning.length">
        <v-list-subheader>En la impresora</v-list-subheader>
        <v-list-item
          v-for="{ oPrint: oRunning, oState } in aRunning"
          :key="oRunning.id"
          :title="oRunning.title"
          :subtitle="oState.bOverdue ? 'Debería haber terminado' : undefined"
          :prepend-icon="mdiPrinter3dNozzle"
        >
          <template #append>
            <v-btn :icon="mdiCheck" size="small" variant="tonal" color="success" class="mr-1" :aria-label="`Hecha: ${oRunning.title}`" @click="closeDone(oRunning)" />
            <v-btn :icon="mdiAlertOctagonOutline" size="small" variant="tonal" color="error" :aria-label="`Fallida: ${oRunning.title}`" @click="finishPrint(oRunning, 'Fallida')" />
          </template>
        </v-list-item>
        <v-divider class="my-1" />
      </template>
      <v-list-item :prepend-icon="mdiPlus" title="Nueva impresión" @click="runQuick('newPrint')" />
      <v-list-item :prepend-icon="mdiCubeOutline" title="Desde un .3mf laminado" @click="runQuick('fromSliced')" />
      <v-list-item :prepend-icon="mdiScaleBalance" title="Pesar bobina" @click="runQuick('weigh')" />
      <v-list-item :prepend-icon="mdiTrayArrowDown" title="Cargar bobina en el AMS" @click="runQuick('loadSpool')" />
      <v-list-item :prepend-icon="mdiCashRegister" title="Nueva venta" @click="sell()" />
    </v-list>
  </v-menu>
</template>

<style scoped>
.quick-fab {
  position: fixed;
  right: 16px;
  /* above the bottom navigation and the home indicator */
  bottom: calc(72px + env(safe-area-inset-bottom, 0px));
  z-index: 1004;
}
</style>
