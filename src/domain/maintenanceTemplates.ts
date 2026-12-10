/* Periodic jobs of the Bambu Lab X2D, to add in one go.
   Intervals as given by the X series maintenance schedule of bambuhub.net, which
   cites Bambu Lab's wiki (x2d/maintenance/periodic-maintenance, AMS basic
   maintenance). Axis intervals depend on the average daily print time. */

import type { MaintenanceTask } from './types'

export interface MaintenanceTemplate {
  sKey: string
  aMatch: RegExp // an existing task like this one
  build: (fDailyHours: number) => Omit<MaintenanceTask, 'id' | 'createdAt' | 'updatedAt'>
}

const WIKI = 'https://wiki.bambulab.com/en/x2d/maintenance/periodic-maintenance'
/* Plain text for the description; the guide (markdown) carries the links */
const SOURCE = 'Intervalo según el calendario de la serie X de bambuhub.net, que cita la wiki de Bambu Lab; conviene confirmarlo allí.'
const guide = (sLink: string) => `${sLink}\n\nCalendario de referencia: [mantenimiento periódico de la X2D en la wiki de Bambu Lab](${WIKI}).`

/** Axis jobs by average print time per day: 5 h or more, 1 to 5 h, under 1 h. */
const byUse = (fDailyHours: number, aDays: [number, number, number]) => (fDailyHours >= 5 ? aDays[0] : fDailyHours >= 1 ? aDays[1] : aDays[2])

export const X2D_TEMPLATES: MaintenanceTemplate[] = [
  {
    sKey: 'xy',
    aMatch: /\beje(s)?\s*x\b|\bx\s*e\s*y\b|\bx\/y\b/i,
    build: (fDailyHours) => ({
      task: 'Limpiar y aceitar los ejes X e Y',
      description: `Limpiar las guías y barras de los ejes X e Y y aceitarlas. Cada 30 días con 5 h o más de impresión al día, cada 60 con 1 a 5 h y cada 90 con menos de 1 h. ${SOURCE}`,
      howTo: `Guía y calendario: [mantenimiento periódico de la X2D en la wiki de Bambu Lab](${WIKI}).`,
      material: 'Aceite ligero, paño sin pelusa y guantes.',
      everyDays: byUse(fDailyHours, [30, 60, 90]),
      log: [],
    }),
  },
  {
    sKey: 'z',
    aMatch: /\beje\s*z\b|varillas roscadas/i,
    build: (fDailyHours) => ({
      task: 'Mantenimiento a fondo del eje Z',
      description: `Limpiar y engrasar las varillas roscadas y las barras del eje Z. Cada 90 días con 5 h o más de impresión al día, cada 120 con 1 a 5 h y cada 150 con menos de 1 h. ${SOURCE}`,
      howTo: guide('Guía oficial: [Bambu Lab Wiki — lubricación de varillas roscadas](https://wiki.bambulab.com/en/general/lead-screws-lubrication)'),
      material: 'Grasa para husillos, aceite ligero, paño sin pelusa y guantes.',
      everyDays: byUse(fDailyHours, [90, 120, 150]),
      log: [],
    }),
  },
  {
    sKey: 'camera',
    aMatch: /c[aá]mara/i,
    build: () => ({
      task: 'Limpiar la lente de la cámara',
      description: `Limpiar la lente de la cámara del interior. Cada 6 meses; más a menudo si se imprime ABS. ${SOURCE}`,
      howTo: `Guía y calendario: [mantenimiento periódico de la X2D en la wiki de Bambu Lab](${WIKI}).`,
      material: 'Paño de microfibra o bastoncillo con alcohol isopropílico.',
      everyDays: 180,
      log: [],
    }),
  },
  {
    sKey: 'ptfe',
    aMatch: /ptfe/i,
    build: () => ({
      task: 'Revisar los tubos PTFE del AMS',
      description: `Revisar los tubos PTFE del AMS y cambiar los desgastados. Cada 2 meses; cada mes con filamentos abrasivos. ${SOURCE}`,
      howTo: guide('Guía oficial: [Bambu Lab Wiki — mantenimiento básico del AMS](https://wiki.bambulab.com/en/ams/maintenance/basic-maintenance)'),
      material: 'Tubo PTFE de recambio y cortador de tubo.',
      everyDays: 60,
      log: [],
    }),
  },
  {
    sKey: 'wiper',
    aMatch: /wiper|limpiador de la boquilla/i,
    build: () => ({
      task: 'Revisar el limpiador de la boquilla',
      description: `Comprobar que el limpiador de la boquilla (wiper) no tiene restos ni está dañado; cambiarlo si está deformado. Sin intervalo fijo. ${SOURCE}`,
      howTo: `Guía y calendario: [mantenimiento periódico de la X2D en la wiki de Bambu Lab](${WIKI}).`,
      log: [],
    }),
  },
  {
    sKey: 'plate',
    aMatch: /placa|pei/i,
    build: () => ({
      task: 'Limpiar la placa PEI',
      description: 'Lavar la placa con agua y jabón cuando baje la adherencia. Sin intervalo fijo.',
      howTo: 'Guía oficial: [Bambu Lab Wiki — limpieza de la placa PEI](https://wiki.bambulab.com/en/filament-acc/acc/pei-plate-clean-guide)',
      material: 'Agua templada, jabón de platos, paño o esponja suave.',
      log: [],
    }),
  },
]
