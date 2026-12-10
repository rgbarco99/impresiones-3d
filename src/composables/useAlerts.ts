/* In-app alerts, computed every time the app opens or data changes.
   Phase 1b adds maintenance due dates. */

import { computed } from 'vue'
import { lowStockFilaments } from '../domain/calc'
import { daysUntil, formatDate, formatNumber } from '../lib/format'
import { useAuthStore } from '../stores/auth'
import { useDataStore } from '../stores/data'

export type AlertLevel = 'error' | 'warning' | 'info'

export interface AppAlert {
  id: string
  level: AlertLevel
  title: string
  text: string
  to?: string
}

const TOKEN_WARNING_DAYS = 30

export function useAlerts() {
  const oAuth = useAuthStore()
  const oDataStore = useDataStore()

  const aAlerts = computed<AppAlert[]>(() => {
    const aResult: AppAlert[] = []

    const dExpires = oAuth.dTokenExpires
    if (dExpires) {
      const iDays = daysUntil(dExpires)
      if (iDays <= TOKEN_WARNING_DAYS) {
        aResult.push({
          id: 'token-expiry',
          level: iDays <= 7 ? 'error' : 'warning',
          title: iDays < 0 ? 'El token de GitHub ha caducado' : `El token de GitHub caduca en ${iDays} días`,
          text: `Fecha: ${formatDate(dExpires)}. Sustitución en Ajustes → Acceso.`,
          to: '/ajustes',
        })
      }
    }

    const oData = oDataStore.oData
    if (oData) {
      for (const { oFilament, oStock, fThresholdG } of lowStockFilaments(oData)) {
        aResult.push({
          id: `low-${oFilament.id}`,
          level: oStock.fRemainingG <= fThresholdG / 2 ? 'error' : 'warning',
          title: `Poco filamento: ${oFilament.name}`,
          text: `${formatNumber(Math.round(oStock.fRemainingG))} g restantes (umbral ${formatNumber(fThresholdG)} g) y sin bobina de recambio.${oStock.bEstimated ? ' Cifra estimada: conviene pesarla.' : ''}`,
          to: '/filamentos',
        })
      }
    }

    if (oDataStore.sStatus === 'error' && oDataStore.sError) {
      aResult.push({ id: 'sync-error', level: 'error', title: 'No se pudo sincronizar', text: oDataStore.sError })
    }

    if (oDataStore.iPending > 0 && oDataStore.sStatus !== 'saving') {
      aResult.push({
        id: 'pending',
        level: 'info',
        title: `${oDataStore.iPending} cambios sin subir`,
        text: 'Se subirán automáticamente al recuperar la conexión.',
      })
    }

    return aResult
  })

  return { aAlerts }
}
