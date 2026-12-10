const oEur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
// Unit rates (€/kWh, €/h, €/g) need a third decimal
const oRate = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 3 })
const oShortDate = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' })
const oDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
const oDateTime = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const oNumber = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 })

export const formatNumber = (fValue: number): string => oNumber.format(fValue)

export const formatEur = (fValue: number): string => oEur.format(fValue)

export const formatRate = (fValue: number): string => oRate.format(fValue)

export const formatShortDate = (sIso: string): string => oShortDate.format(new Date(sIso))

export const formatDate = (sIso: string | Date): string => oDate.format(typeof sIso === 'string' ? new Date(sIso) : sIso)

export const formatDateTime = (sIso: string): string => oDateTime.format(new Date(sIso))

export const daysUntil = (dTarget: Date): number => Math.ceil((dTarget.getTime() - Date.now()) / 86_400_000)
