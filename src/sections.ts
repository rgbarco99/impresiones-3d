import {
  mdiAlbum,
  mdiCalculator,
  mdiCashRegister,
  mdiCart,
  mdiChartBar,
  mdiCog,
  mdiFolderMultiple,
  mdiHome,
  mdiImageMultiple,
  mdiPrinter3dNozzle,
  mdiWrench,
} from '@mdi/js'

/** Phase in progress (Inicio shows it as "Ahora"). */
export const CURRENT_PHASE = 3

export interface Section {
  path: string
  name: string
  title: string
  icon: string
  phase: number
  ready: boolean // implemented; otherwise the drawer shows its phase and the route a placeholder
  summary: string
  mobileTab?: boolean
}

export const SECTIONS: Section[] = [
  { path: '/', name: 'home', title: 'Inicio', icon: mdiHome, phase: 0, ready: true, summary: 'Avisos y estado.', mobileTab: true },
  {
    path: '/impresiones',
    name: 'prints',
    title: 'Impresiones',
    icon: mdiPrinter3dNozzle,
    phase: 1,
    ready: true,
    summary: 'Registro de cada placa con consumo por bobina, coste ponderado, luz y amortización con tarifas congeladas.',
    mobileTab: true,
  },
  {
    path: '/filamentos',
    name: 'filaments',
    title: 'Filamentos',
    icon: mdiAlbum,
    phase: 1,
    ready: true,
    summary: 'Bobinas, ranura del AMS, calibración y restante calculado con cada consumo.',
    mobileTab: true,
  },
  {
    path: '/proyectos',
    name: 'projects',
    title: 'Proyectos',
    icon: mdiFolderMultiple,
    phase: 1,
    ready: true,
    summary: 'Piezas impresas por partes, placa a placa: empezar, marcar como impresa o fallida, con las bobinas propuestas desde el .3mf.',
    mobileTab: true,
  },
  {
    path: '/mantenimiento',
    name: 'maintenance',
    title: 'Mantenimiento',
    icon: mdiWrench,
    phase: 1,
    ready: true,
    summary: 'Tareas por días o por horas de impresora, con historial y avisos al abrir la app.',
  },
  {
    path: '/compras',
    name: 'shopping',
    title: 'Compras',
    icon: mdiCart,
    phase: 1,
    ready: true,
    summary: 'Lista de la compra; los recambios de la impresora se suman a la amortización.',
  },
  {
    path: '/estadisticas',
    name: 'stats',
    title: 'Estadísticas',
    icon: mdiChartBar,
    phase: 3,
    ready: true,
    summary: 'Costes, horas, fallos por causa, purga, consumo por material y color, stock y amortización.',
  },
  {
    path: '/galeria',
    name: 'gallery',
    title: 'Galería',
    icon: mdiImageMultiple,
    phase: 4,
    ready: false,
    summary: 'Impresiones con fotos y créditos, publicadas sin costes y listas para compartir.',
  },
  {
    path: '/calculadora',
    name: 'calculator',
    title: 'Calculadora',
    icon: mdiCalculator,
    phase: 5,
    ready: false,
    summary: 'Precio de venta a partir del coste real, fallos, acabado, embalaje, margen y comisión.',
  },
  {
    path: '/ventas',
    name: 'sales',
    title: 'Ventas',
    icon: mdiCashRegister,
    phase: 6,
    ready: false,
    summary: 'Ventas enlazadas a impresiones y piezas, con precio según el círculo del cliente, margen real y lo pendiente de cobro.',
  },
  { path: '/ajustes', name: 'settings', title: 'Ajustes', icon: mdiCog, phase: 0, ready: true, summary: 'Tarifas, consumo, amortización y acceso.' },
]
