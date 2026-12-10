<script setup lang="ts">
import { mdiBellOutline, mdiCheckCircleOutline, mdiScaleBalance } from '@mdi/js'
import { computed } from 'vue'
import { useAlerts } from '../composables/useAlerts'
import { amortizationSummary } from '../domain/amortization'
import { amortizationBase, effectiveAt, eurPerHour, resolveActiveScenario, todayIso } from '../domain/calc'
import { formatDate, formatEur, formatNumber, formatRate } from '../lib/format'
import { CURRENT_PHASE } from '../sections'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { aAlerts } = useAlerts()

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

const oAmortization = computed(() => (oDataStore.oData ? amortizationSummary(oDataStore.oData, todayIso()) : null))
const sYear = (sDate: string | null) => (sDate ? formatDate(sDate) : 'sin ritmo reciente')

const aPhases = [
  { iPhase: 0, sTitle: 'Cimientos', sText: 'Acceso con contraseña, sincronización con GitHub, PWA y Ajustes.' },
  { iPhase: 1, sTitle: 'Paridad con Notion', sText: 'Impresiones, filamentos, compras, mantenimiento, amortización, cálculos y migración.' },
  { iPhase: 2, sTitle: 'Importador .3mf', sText: 'Hecho por adelantado en Proyectos: placas, imágenes y bobinas propuestas. Falta: reimportar tras volver a laminar y el desglose de purga.' },
  { iPhase: 3, sTitle: 'Estadísticas', sText: 'Todas las métricas y botones rápidos en el móvil.' },
  { iPhase: 4, sTitle: 'Galería', sText: 'Publicación sin costes y compartir.' },
  { iPhase: 5, sTitle: 'Calculadora', sText: 'Precio de venta y presupuestos.' },
]
</script>

<template>
  <v-row>
    <v-col cols="12" md="7">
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
