<script setup lang="ts">
import {
  mdiAlertOctagonOutline,
  mdiBellOutline,
  mdiCheck,
  mdiCheckCircleOutline,
  mdiCubeOutline,
  mdiPlus,
  mdiPrinter3dNozzle,
  mdiScaleBalance,
  mdiCashRegister,
  mdiTrayArrowDown,
} from '@mdi/js'
import { computed } from 'vue'
import { useDisplay } from 'vuetify'
import PrintThumb from '../components/PrintThumb.vue'
import { useAlerts } from '../composables/useAlerts'
import { finishPrint, runQuick, sell } from '../composables/useQuickActions'
import { useRunning } from '../composables/useRunning'
import { formatMinutes, formatWhen, type RunningState } from '../domain/running'
import { amortizationSummary } from '../domain/amortization'
import { amortizationBase, effectiveAt, eurPerHour, resolveActiveScenario, todayIso } from '../domain/calc'
import { formatDate, formatEur, formatNumber, formatRate } from '../lib/format'
import { CURRENT_PHASE } from '../sections'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { aAlerts } = useAlerts()
const { xs } = useDisplay()

const oSummary = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  const oScenario = resolveActiveScenario(oData)
  const sScenario = !oScenario
    ? '—'
    : oScenario.bActual
      ? `Actual (${formatNumber(oScenario.lifeHours)} h reales)`
      : oScenario.name
  return {
    oRate: effectiveAt(oData.settings.electricity),
    oPower: effectiveAt(oData.settings.power),
    sScenario,
    fEurPerHour: oScenario ? eurPerHour(amortizationBase(oData), oScenario.lifeHours) : 0,
  }
})

/* What is on the printer now, and what is waiting in pieces printed by parts */
const { dNow, aRunning, closeDone } = useRunning()
const iPendingParts = computed(() => (oDataStore.oData?.prints ?? []).filter((oPrint) => oPrint.status === 'Pendiente' && oPrint.projectId).length)
const projectName = (sId?: string) => (sId ? oDataStore.oData?.projects.find((oProject) => oProject.id === sId)?.name : undefined)
const sRunningMeta = (oPrint: { minutes: number; projectId?: string }, oState: RunningState) => {
  const aBits = [`Empezó ${formatWhen(oState.dStart, dNow.value)}`]
  if (oPrint.minutes > 0) aBits.push(`${formatMinutes(oPrint.minutes)} laminadas`)
  const sProject = projectName(oPrint.projectId)
  if (sProject) aBits.unshift(`Parte de «${sProject}»`)
  return aBits.join(', ')
}
/** How far it has got, over the sliced time: «68 %». */
const sRunningPct = (oState: RunningState) => `${Math.round((oState.fProgress ?? 0) * 100)} %`
const sRunningEnd = (oState: RunningState) =>
  !oState.dEnd
    ? ''
    : oState.bOverdue
      ? `Debería haber terminado ${formatWhen(oState.dEnd, dNow.value)}. ¿Salió bien?`
      : `Quedan ${formatMinutes(oState.iLeftMinutes ?? 0)}; termina ${formatWhen(oState.dEnd, dNow.value)}.`

const oAmortization = computed(() => (oDataStore.oData ? amortizationSummary(oDataStore.oData, todayIso()) : null))
const sYear = (sDate: string | null) => (sDate ? formatDate(sDate) : 'sin ritmo reciente')

const aPhases = [
  { iPhase: 0, sTitle: 'Cimientos', sText: 'Acceso con contraseña, sincronización con GitHub, PWA y Ajustes.' },
  { iPhase: 1, sTitle: 'Paridad con Notion', sText: 'Impresiones, filamentos, compras, mantenimiento, amortización, cálculos y migración.' },
  { iPhase: 2, sTitle: 'Importador .3mf', sText: 'Placas, imágenes, bobinas propuestas, desglose de purga desde el G-code y reimportación tras volver a laminar.' },
  { iPhase: 3, sTitle: 'Estadísticas', sText: 'Costes, horas, fallos, consumo, purga, stock y amortización; botones rápidos.' },
  { iPhase: 4, sTitle: 'Galería', sText: 'Fichas con fotos y créditos: las piezas de la tienda.' },
  { iPhase: 5, sTitle: 'Presupuestos', sText: 'Precio con tu tiempo, la impresora, margen y comisión por tier; presupuestos.' },
  { iPhase: 6, sTitle: 'Ventas', sText: 'Ventas en segundos desde una impresión o pieza, margen real, encargos y cobros.' },
  { iPhase: 7, sTitle: 'Tienda privada', sText: 'Catálogo cifrado con invitación personal, carrito, códigos de descuento y pedidos a Ventas.' },
  { iPhase: 8, sTitle: 'Automatización', sText: 'Impresiones que se cierran con un toque al terminar; tiempo y gramos por bobina leídos de una captura de Bambu Studio o Bambu Handy.' },
  { iPhase: 9, sTitle: 'Bambu Lab', sText: 'Sincronización automática con la nube de Bambu Lab: cada impresión mandada desde Handy o Bambu Studio entra sola, con su tiempo y gramos. Apuntada.' },
]
</script>

<template>
  <v-row>
    <v-col cols="12" md="7">
      <v-card border flat class="mb-4">
        <v-card-item :prepend-icon="mdiPrinter3dNozzle" title="En la impresora" :subtitle="aRunning.length ? undefined : 'Ninguna impresión en curso'" />
        <v-card-text class="pt-0">
          <div v-for="{ oPrint, oState } in aRunning" :key="oPrint.id" class="running" :class="{ 'running--due': oState.bOverdue }">
            <PrintThumb :o-print="oPrint" :i-size="48" b-zoom />
            <div class="running__body">
              <div class="font-weight-bold">{{ oPrint.title }}</div>
              <div class="text-caption text-medium-emphasis text-tabular">{{ sRunningMeta(oPrint, oState) }}</div>
              <template v-if="oState.dEnd">
                <div v-if="!oState.bOverdue" class="running__progress-row mt-2">
                  <v-progress-linear
                    :model-value="(oState.fProgress ?? 0) * 100"
                    color="info"
                    bg-color="pending"
                    bg-opacity="0.25"
                    height="4"
                    rounded
                    class="running__progress"
                    :aria-label="`Progreso estimado de ${oPrint.title}`"
                  />
                  <span class="running__pct text-caption text-medium-emphasis text-tabular">{{ sRunningPct(oState) }}</span>
                </div>
                <div class="text-caption text-tabular mt-1" :class="oState.bOverdue ? 'text-success font-weight-medium' : 'text-medium-emphasis'">{{ sRunningEnd(oState) }}</div>
              </template>
            </div>
            <div class="running__actions">
              <v-btn size="small" variant="tonal" color="success" :prepend-icon="mdiCheck" @click="closeDone(oPrint)">Hecha</v-btn>
              <v-btn size="small" variant="tonal" color="error" :prepend-icon="mdiAlertOctagonOutline" @click="finishPrint(oPrint, 'Fallida')">Fallida</v-btn>
            </div>
          </div>
          <div v-if="iPendingParts" class="text-body-2 text-medium-emphasis mb-3">
            {{ iPendingParts === 1 ? '1 placa pendiente' : `${iPendingParts} placas pendientes` }} en
            <router-link to="/proyectos" class="text-primary">Proyectos</router-link>.
          </div>
          <div class="quick">
            <v-btn variant="tonal" color="primary" :prepend-icon="mdiPlus" @click="runQuick('newPrint')">Nueva impresión</v-btn>
            <v-btn variant="tonal" :prepend-icon="mdiCubeOutline" @click="runQuick('fromSliced')">{{ xs ? 'Desde .3mf' : 'Desde un .3mf laminado' }}</v-btn>
            <v-btn variant="tonal" :prepend-icon="mdiScaleBalance" @click="runQuick('weigh')">Pesar bobina</v-btn>
            <v-btn variant="tonal" :prepend-icon="mdiTrayArrowDown" @click="runQuick('loadSpool')">{{ xs ? 'Cargar AMS' : 'Cargar en el AMS' }}</v-btn>
            <v-btn variant="tonal" :prepend-icon="mdiCashRegister" @click="sell()">Nueva venta</v-btn>
          </div>
        </v-card-text>
      </v-card>

      <v-card border flat>
        <v-card-item :prepend-icon="mdiBellOutline" title="Avisos" />
        <v-card-text>
          <div v-if="aAlerts.length === 0" class="d-flex align-center text-medium-emphasis">
            <v-icon :icon="mdiCheckCircleOutline" color="success" class="mr-2" />
            Sin avisos.
          </div>
          <v-alert
            v-for="oAlert in aAlerts"
            :key="oAlert.id"
            :type="oAlert.level"
            :title="oAlert.title"
            :text="oAlert.text"
            variant="tonal"
            density="compact"
            class="mb-2"
            :class="{ 'cursor-pointer': oAlert.to }"
            @click="oAlert.to && $router.push(oAlert.to)"
          />
        </v-card-text>
      </v-card>

      <v-card v-if="oSummary" border flat class="mt-4">
        <v-card-item title="Parámetros vigentes" subtitle="Repositorio de datos" />
        <v-card-text>
          <v-row dense class="text-tabular">
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">Luz</div>
              <div class="text-h6">{{ oSummary.oRate ? formatRate(oSummary.oRate.eurPerKwh) : '—' }}</div>
              <div class="text-caption">por kWh</div>
            </v-col>
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">Arranque</div>
              <div class="text-h6">{{ oSummary.oPower ? formatNumber(oSummary.oPower.startupKwh) : '—' }} kWh</div>
            </v-col>
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">En régimen</div>
              <div class="text-h6">{{ oSummary.oPower ? formatNumber(oSummary.oPower.runningKw) : '—' }} kW</div>
            </v-col>
            <v-col cols="6" sm="3">
              <div class="text-caption text-medium-emphasis">Amortización</div>
              <div class="text-h6">{{ oSummary.fEurPerHour > 0 ? formatRate(oSummary.fEurPerHour) : '—' }}</div>
              <div class="text-caption">por hora · {{ oSummary.sScenario }}</div>
            </v-col>
          </v-row>
        </v-card-text>
      </v-card>
      <v-skeleton-loader v-else type="card" class="mt-4" />
    </v-col>

    <v-col cols="12" md="5">
      <v-card v-if="oAmortization" border flat class="mb-4">
        <v-card-item :prepend-icon="mdiScaleBalance" title="Amortización de la impresora" :subtitle="`Valor a amortizar: ${formatEur(oAmortization.fBase)}`" />
        <v-card-text class="text-tabular">
          <div class="d-flex align-baseline ga-2">
            <span class="text-h5 font-weight-bold text-primary">{{ formatEur(oAmortization.fCharged) }}</span>
            <span class="text-body-2 text-medium-emphasis">cargados a las impresiones ({{ formatNumber(Math.round(oAmortization.fCoveredPct * 1000) / 10) }} %)</span>
          </div>
          <v-progress-linear
            :model-value="Math.min(100, oAmortization.fCoveredPct * 100)"
            color="primary"
            bg-color="pending"
            bg-opacity="0.25"
            height="8"
            rounded
            class="my-3"
          />
          <v-row dense>
            <v-col cols="6">
              <div class="text-caption text-medium-emphasis">Horas de impresora</div>
              <div class="text-subtitle-1 font-weight-bold">{{ formatNumber(Math.round(oAmortization.fHours * 10) / 10) }} h</div>
              <div class="text-caption">{{ formatNumber(Math.round(oAmortization.fDailyHours * 100) / 100) }} h al día en los últimos 90</div>
            </v-col>
            <v-col cols="6">
              <div class="text-caption text-medium-emphasis">Coste real por hora</div>
              <div class="text-subtitle-1 font-weight-bold">{{ formatRate(oAmortization.fRealEurPerHour) }}</div>
              <div class="text-caption">valor entre las horas hechas hasta hoy</div>
            </v-col>
          </v-row>
          <div class="text-caption text-medium-emphasis mt-4 mb-1">Escenarios, al ritmo de los últimos 90 días</div>
          <div v-for="oOutlook in oAmortization.aOutlook" :key="oOutlook.oScenario.id" class="outlook" :class="{ 'outlook--active': oOutlook.bActive }">
            <span class="flex-grow-1">
              {{ oOutlook.oScenario.bActual ? 'Actual' : oOutlook.oScenario.name }}
              <v-chip v-if="oOutlook.bActive" size="x-small" color="primary" variant="tonal" class="ml-1">Activo</v-chip>
            </span>
            <span class="outlook__rate">{{ formatRate(oOutlook.fEurPerHour) }}/h</span>
            <span class="outlook__date">{{ oOutlook.oScenario.bActual ? 'reparto real' : oOutlook.fHoursLeft === 0 ? 'cubierto' : sYear(oOutlook.sDate) }}</span>
          </div>
        </v-card-text>
      </v-card>

      <v-card border flat>
        <v-card-item title="Hoja de ruta" />
        <v-list density="compact" lines="two" class="pt-0">
          <v-list-item v-for="oPhase in aPhases" :key="oPhase.iPhase" :title="`Fase ${oPhase.iPhase} · ${oPhase.sTitle}`" :subtitle="oPhase.sText">
            <template #append>
              <v-chip
                size="small"
                variant="tonal"
                :color="oPhase.iPhase < CURRENT_PHASE ? 'success' : oPhase.iPhase === CURRENT_PHASE ? 'primary' : undefined"
              >
                {{ oPhase.iPhase < CURRENT_PHASE ? 'Hecha' : oPhase.iPhase === CURRENT_PHASE ? 'Ahora' : 'Pendiente' }}
              </v-chip>
            </template>
          </v-list-item>
        </v-list>
      </v-card>
    </v-col>
  </v-row>
</template>

<style scoped>
.running {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  margin-bottom: 12px;
}
.running__body {
  flex: 1 1 auto;
  min-width: 0;
}
.running__progress-row {
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: 320px;
}
.running__progress {
  flex: 1 1 auto;
}
.running__pct {
  flex: none;
  white-space: nowrap;
}
.running--due {
  border-left: 3px solid rgb(var(--v-theme-success));
  border-radius: 0;
  padding-left: 10px;
}
.running__actions {
  display: flex;
  gap: 8px;
}
.quick {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
@media (max-width: 599px) {
  .running {
    flex-wrap: wrap;
  }
  .running__actions {
    margin-left: 60px;
  }
  .quick .v-btn {
    flex: 1 1 calc(50% - 4px);
  }
}
.outlook {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 8px;
  border-radius: 8px;
  font-size: 0.875rem;
}
.outlook--active {
  background: rgba(var(--v-theme-primary), 0.1);
}
.outlook__rate {
  width: 84px;
  text-align: right;
}
.outlook__date {
  width: 110px;
  text-align: right;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
</style>
