/* In-app alerts, computed every time the app opens or data changes. */

import { computed } from 'vue'
import { lowStockFilaments, todayIso } from '../domain/calc'
import { maintenanceStates } from '../domain/maintenance'
import { customerName, saleTotals } from '../domain/sales'
import { daysUntil, formatDate, formatEur, formatNumber } from '../lib/format'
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

    if (oData) {
      for (const oState of maintenanceStates(oData, todayIso())) {
        if (oState.sLevel !== 'overdue' && oState.sLevel !== 'soon' && oState.sLevel !== 'never') continue
        const aBits: string[] = []
        if (oState.sLevel === 'never') aBits.push('Sin ningún registro todavía.')
        if (oState.iDaysLeft !== undefined && oState.sDueDate) {
          aBits.push(oState.iDaysLeft < 0 ? `Venció el ${formatDate(oState.sDueDate)}.` : oState.iDaysLeft === 0 ? 'Vence hoy.' : `Vence el ${formatDate(oState.sDueDate)}.`)
        }
        if (oState.fHoursLeft !== undefined) {
          const fLeft = Math.round(oState.fHoursLeft * 10) / 10
          aBits.push(fLeft <= 0 ? `Pasada por ${formatNumber(-fLeft)} h de impresión.` : `Quedan ${formatNumber(fLeft)} h de impresión.`)
        }
        aResult.push({
          id: `maintenance-${oState.oTask.id}`,
          level: oState.sLevel === 'overdue' ? 'error' : 'warning',
          title: `${oState.sLevel === 'overdue' ? 'Mantenimiento vencido' : oState.sLevel === 'never' ? 'Mantenimiento sin registrar' : 'Mantenimiento próximo'}: ${oState.oTask.task}`,
          text: aBits.join(' '),
          to: '/mantenimiento',
        })
      }
    }

    if (oData) {
      // Orders from the shop waiting for an answer
      const aNew = oData.orders.filter((oOrder) => oOrder.status === 'Nuevo' && oOrder.kind !== 'request')
      if (aNew.length) {
        const aNames = [...new Set(aNew.map((oOrder) => customerName(oData.customers, oOrder.customerId)))]
        aResult.push({
          id: 'orders-new',
          level: 'warning',
          title: aNew.length === 1 ? 'Pedido nuevo en la tienda' : `${aNew.length} pedidos nuevos en la tienda`,
          text: `${aNames.slice(0, 3).join(', ')}${aNames.length > 3 ? ` y ${aNames.length - 3} más` : ''}: ${formatEur(aNew.reduce((fSum, oOrder) => fSum + oOrder.total, 0))}. Pendiente de aceptar.`,
          to: '/ventas?filtro=pedidos',
        })
      }
      // Requests for pieces not in the catalogue («Solicitar pieza»)
      const aRequests = oData.orders.filter((oOrder) => oOrder.status === 'Nuevo' && oOrder.kind === 'request')
      if (aRequests.length) {
        const aNames = [...new Set(aRequests.map((oOrder) => customerName(oData.customers, oOrder.customerId)))]
        aResult.push({
          id: 'requests-new',
          level: 'warning',
          title: aRequests.length === 1 ? 'Solicitud de pieza en la tienda' : `${aRequests.length} solicitudes de pieza en la tienda`,
          text: `${aNames.slice(0, 3).join(', ')}${aNames.length > 3 ? ` y ${aNames.length - 3} más` : ''}. Pendiente de responder.`,
          to: '/ventas?filtro=pedidos',
        })
      }
      // Sales left to collect and to deliver
      const aUnpaid = oData.sales.filter((oSale) => !oSale.paid && saleTotals(oSale).fCharged > 0)
      if (aUnpaid.length) {
        const fUnpaid = aUnpaid.reduce((fSum, oSale) => fSum + saleTotals(oSale).fCharged, 0)
        const aNames = [...new Set(aUnpaid.map((oSale) => customerName(oData.customers, oSale.customerId)))]
        aResult.push({
          id: 'sales-unpaid',
          level: 'info',
          title: `${formatEur(fUnpaid)} por cobrar`,
          text: `${aUnpaid.length === 1 ? '1 venta' : `${aUnpaid.length} ventas`}: ${aNames.slice(0, 3).join(', ')}${aNames.length > 3 ? ` y ${aNames.length - 3} más` : ''}.`,
          to: '/ventas?filtro=cobrar',
        })
      }
      const aReady = oData.sales.filter((oSale) => oSale.status === 'Lista')
      const aOrdered = oData.sales.filter((oSale) => oSale.status === 'Encargada')
      if (aReady.length || aOrdered.length) {
        const aBits: string[] = []
        if (aReady.length) aBits.push(aReady.length === 1 ? '1 lista para entregar' : `${aReady.length} listas para entregar`)
        if (aOrdered.length) aBits.push(aOrdered.length === 1 ? '1 encargo por hacer' : `${aOrdered.length} encargos por hacer`)
        aResult.push({ id: 'sales-deliver', level: 'info', title: 'Entregas pendientes', text: `${aBits.join(' y ')}.`, to: '/ventas?filtro=entregar' })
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
