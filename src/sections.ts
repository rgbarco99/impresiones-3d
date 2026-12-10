import {
  mdiAlbum,
  mdiCalculator,
  mdiCart,
  mdiChartBar,
  mdiCog,
  mdiFolderMultiple,
  mdiHome,
  mdiImageMultiple,
  mdiPrinter3dNozzle,
  mdiWrench,
} from '@mdi/js'

/** Phase currently delivered; later sections show a placeholder. */
export const CURRENT_PHASE = 0

export interface Section {
  path: string
  name: string
  title: string
  icon: string
  phase: number
  summary: string
  mobileTab?: boolean
}

export const SECTIONS: Section[] = [
  { path: '/', name: 'home', title: 'Inicio', icon: mdiHome, phase: 0, summary: 'Avisos y estado.', mobileTab: true },
  {
    path: '/impresiones',
    name: 'prints',
    title: 'Impresiones',
    icon: mdiPrinter3dNozzle,
    phase: 1,
    summary: 'Registro de cada placa con consumo por bobina, coste ponderado, luz y amortización con tarifas congeladas.',
    mobileTab: true,
  },
  {
    path: '/filamentos',
    name: 'filaments',
    title: 'Filamentos',
    icon: mdiAlbum,
    phase: 1,
    summary: 'Bobinas, ranura del AMS, calibración y restante calculado con cada consumo.',
    mobileTab: true,
  },
  {
    path: '/proyectos',
    name: 'projects',
    title: 'Proyectos',
    icon: mdiFolderMultiple,
    phase: 2,
    summary: 'Importación de .3mf y marcado de placas impresas; cada placa genera su impresión con los gramos de cada bobina.',
    mobileTab: true,
  },
  {
    path: '/mantenimiento',
    name: 'maintenance',
    title: 'Mantenimiento',
    icon: mdiWrench,
    phase: 1,
    summary: 'Tareas por días o por horas de impresora, con historial y avisos al abrir la app.',
  },
  {
    path: '/compras',
    name: 'shopping',
    title: 'Compras',
    icon: mdiCart,
    phase: 1,
    summary: 'Lista de la compra; los recambios de la impresora se suman a la amortización.',
  },
  {
    path: '/estadisticas',
    name: 'stats',
    title: 'Estadísticas',
    icon: mdiChartBar,
    phase: 3,
    summary: 'Costes, horas, fallos por causa, purga, consumo por material y color, stock y amortización.',
  },
  {
    path: '/galeria',
    name: 'gallery',
    title: 'Galería',
    icon: mdiImageMultiple,
    phase: 4,
    summary: 'Impresiones con fotos y créditos, publicadas sin costes y listas para compartir.',
  },
  {
    path: '/calculadora',
    name: 'calculator',
    title: 'Calculadora',
    icon: mdiCalculator,
    phase: 5,
    summary: 'Precio de venta a partir del coste real, fallos, acabado, embalaje, margen y comisión.',
  },
  { path: '/ajustes', name: 'settings', title: 'Ajustes', icon: mdiCog, phase: 0, summary: 'Tarifas, consumo, amortización y acceso.' },
]
