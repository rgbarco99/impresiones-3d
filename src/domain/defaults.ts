import type { CollectionKey, DataSet, ListCollectionKey, Settings } from './types'

export const SCHEMA_VERSION = 1

/** One JSON file per collection in the data repo. */
export const COLLECTION_FILES: Record<CollectionKey, string> = {
  settings: 'data/settings.json',
  filaments: 'data/filaments.json',
  stock: 'data/stock.json',
  prints: 'data/prints.json',
  projects: 'data/projects.json',
  maintenance: 'data/maintenance.json',
  shopping: 'data/shopping.json',
  gallery: 'data/gallery.json',
  quotes: 'data/quotes.json',
  customers: 'data/customers.json',
  sales: 'data/sales.json',
  discounts: 'data/discounts.json',
  orders: 'data/orders.json',
}

/** What each collection is called on screen (notices, sync messages). */
export const COLLECTION_NAMES: Record<CollectionKey, string> = {
  settings: 'ajustes',
  filaments: 'filamentos',
  stock: 'movimientos de stock',
  prints: 'impresiones',
  projects: 'piezas',
  maintenance: 'mantenimiento',
  shopping: 'compras',
  gallery: 'galería',
  quotes: 'presupuestos',
  customers: 'clientes',
  sales: 'ventas',
  discounts: 'descuentos',
  orders: 'pedidos',
}

export const LIST_COLLECTIONS: ListCollectionKey[] = [
  'filaments',
  'stock',
  'prints',
  'projects',
  'maintenance',
  'shopping',
  'gallery',
  'quotes',
  'customers',
  'sales',
  'discounts',
  'orders',
]

/** Starting values taken from the Notion workspace (Dec 2026). */
export function defaultSettings(): Settings {
  return {
    schemaVersion: SCHEMA_VERSION,
    electricity: [
      {
        from: '2026-08-01',
        eurPerKwh: 0.156,
        note: 'Iberdrola: energía 0,153404 €/kWh con 20 % dto + impuesto eléctrico 5,11 % + IVA 21 %',
      },
    ],
    power: [{ from: '2026-08-01', startupKwh: 0.047, runningKw: 0.11, note: 'Medido con Tapo P110' }],
    amortization: {
      printerValue: 870,
      scenarios: [
        { id: 'h500', name: '500 h', lifeHours: 500, note: 'Pesimista' },
        { id: 'h1000', name: '1.000 h', lifeHours: 1000, note: 'Conservador' },
        { id: 'h3000', name: '3.000 h', lifeHours: 3000, note: 'Intermedio' },
        { id: 'h5000', name: '5.000 h', lifeHours: 5000, note: 'Unos 4 años a 3-4 h diarias' },
      ],
      activeScenarioId: 'h5000',
    },
  }
}

export function emptyDataSet(): DataSet {
  return {
    settings: defaultSettings(),
    filaments: [],
    stock: [],
    prints: [],
    projects: [],
    maintenance: [],
    shopping: [],
    quotes: [],
    gallery: [],
    customers: [],
    sales: [],
    discounts: [],
    orders: [],
  }
}

/* ── File (de)serialization ───────────────────────────────────────── */

interface ListFile<T> {
  schemaVersion: number
  items: T[]
}

export function serializeCollection(sKey: CollectionKey, oData: DataSet): string {
  const oPayload =
    sKey === 'settings'
      ? oData.settings
      : ({ schemaVersion: SCHEMA_VERSION, items: oData[sKey] } satisfies ListFile<unknown>)
  // Pretty-printed so GitHub diffs stay readable
  return JSON.stringify(oPayload, null, 2) + '\n'
}

/** Builds a DataSet from raw file contents; missing files fall back to defaults. */
export function parseDataSet(mFiles: Partial<Record<CollectionKey, string | null>>): DataSet {
  const oData = emptyDataSet()
  const sSettings = mFiles.settings
  if (sSettings) oData.settings = { ...defaultSettings(), ...(JSON.parse(sSettings) as Settings) }
  for (const sKey of LIST_COLLECTIONS) {
    const sRaw = mFiles[sKey]
    if (!sRaw) continue
    const oFile = JSON.parse(sRaw) as ListFile<never>
    ;(oData[sKey] as unknown[]) = Array.isArray(oFile.items) ? oFile.items : []
  }
  return oData
}
