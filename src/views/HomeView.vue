<script setup lang="ts">
import { mdiBellOutline, mdiCheckCircleOutline } from '@mdi/js'
import { computed } from 'vue'
import { useAlerts } from '../composables/useAlerts'
import { amortizationBase, effectiveAt, eurPerHour, resolveActiveScenario } from '../domain/calc'
import { formatNumber, formatRate } from '../lib/format'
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

const aPhases = [
  { iPhase: 0, sTitle: 'Cimientos', sText: 'Acceso con contraseña, sincronización con GitHub, PWA y Ajustes.' },
  { iPhase: 1, sTitle: 'Paridad con Notion', sText: 'Hecho: impresiones, filamentos, proyectos por partes, compras, cálculos y migración. Falta: mantenimiento y panel de amortización.' },
  { iPhase: 2, sTitle: 'Importador .3mf', sText: 'Reimportar tras volver a laminar y desglose de purga del G-code. Placas, imágenes y bobinas propuestas ya funcionan.' },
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
          <div class="text-caption text-medium-emphasis mt-3">
            Avisos de mantenimiento: disponibles en la fase 1b.
          </div>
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
