import { BAMBU_LINES } from './bambuColors'
import type { AmsSlot, FailureCause, FilamentStatus, PrintStatus } from './types'

export const FILAMENT_STATUSES: FilamentStatus[] = ['En uso', 'Sin abrir', 'Húmedo', 'Agotado']
export const AMS_SLOTS: AmsSlot[] = ['A1', 'A2', 'A3', 'A4', 'Auxiliar', 'Guardado']
const COMMON_MATERIALS = ['PLA Basic', 'PLA Matte', 'PLA Silk+', 'PLA Silk', 'PETG HF', 'PETG Basic', 'PLA Translucent', 'ABS', 'ASA', 'TPU for AMS']
/** Common lines first, then every other Bambu Lab line, then generic entries */
export const MATERIALS = [...new Set([...COMMON_MATERIALS, ...[...BAMBU_LINES].sort((sLeft, sRight) => sLeft.localeCompare(sRight)), 'PETG', 'TPU', 'Soporte'])]
export const BRANDS = ['Bambu Lab', 'Otra']

export const PRINT_STATUSES: PrintStatus[] = ['En curso', 'OK', 'Fallida', 'Cancelada', 'Pendiente']
export const FAILURE_CAUSES: FailureCause[] = [
  'Despegue de la placa',
  'Base de apoyo insuficiente',
  'Interferencia entre piezas',
  'Voladizo sin soporte',
  'Perfil equivocado',
  'Atasco',
  'Cancelada a mano',
  'Alabeo de la pieza (desprendimiento)',
  'Otra',
]

export const FILAMENT_STATUS_COLOR: Record<FilamentStatus, string> = {
  'En uso': 'success',
  'Sin abrir': 'info',
  Húmedo: 'warning',
  Agotado: 'pending',
}

export const PRINT_STATUS_COLOR: Record<PrintStatus, string> = {
  OK: 'success',
  Fallida: 'error',
  Cancelada: 'warning',
  'En curso': 'info',
  Pendiente: 'pending',
}

/** Order used to sort spools: what is in use first, exhausted last. */
export const FILAMENT_STATUS_ORDER: Record<FilamentStatus, number> = { 'En uso': 0, Húmedo: 1, 'Sin abrir': 2, Agotado: 3 }
