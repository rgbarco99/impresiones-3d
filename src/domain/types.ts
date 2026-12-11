import type { CircleKey, CostBasis, PricingSettings } from './pricing'
/* Relational data model. Relations are stored as ids; anything derivable
   (remaining grams, costs, printer hours...) is computed, never stored.
   Persisted field names are plain English (no Hungarian prefixes) so the
   JSON files stay readable in GitHub. */

export type IsoDate = string // YYYY-MM-DD
export type IsoDateTime = string // full ISO timestamp

export interface BaseRecord {
  id: string
  createdAt: IsoDateTime
  updatedAt: IsoDateTime
}

/* ── Filaments (one record per spool) ─────────────────────────────── */

export type FilamentStatus = 'Sin abrir' | 'En uso' | 'Agotado' | 'Húmedo'
export type AmsSlot = 'A1' | 'A2' | 'A3' | 'A4' | 'Auxiliar' | 'Guardado'

export interface Filament extends BaseRecord {
  name: string
  brand: string
  material: string // PLA Basic, PLA Matte, PLA Silk+, PETG HF...
  color: string
  colorHex?: string
  status: FilamentStatus
  amsSlot?: AmsSlot
  nominalWeightG: number
  price: number
  purchaseDate?: IsoDate
  usedBeforeG: number // grams spent before consumption tracking started
  kFactor?: number
  flowRatio?: number // empty = slicer default
  calibrationDate?: IsoDate
  notify: boolean // only flagged spools raise low-stock alerts
  alertThresholdG?: number
  notes?: string
}

/** Scale reading: from this date on, remaining = measured - tare - later consumptions. */
export interface StockAdjustment extends BaseRecord {
  filamentId: string
  date: IsoDate
  measuredG: number
  tareG: number
  notes?: string
}

/* ── Prints (one record per printed plate) ────────────────────────── */

export type PrintStatus = 'OK' | 'Fallida' | 'Cancelada' | 'En curso' | 'Pendiente'

export type FailureCause =
  | 'Despegue de la placa'
  | 'Base de apoyo insuficiente'
  | 'Interferencia entre piezas'
  | 'Voladizo sin soporte'
  | 'Perfil equivocado'
  | 'Atasco'
  | 'Cancelada a mano'
  | 'Alabeo de la pieza (desprendimiento)'
  | 'Otra'

/** Child row of a print: grams taken from one spool. */
export interface FilamentUsage {
  filamentId: string
  grams: number
}

/** Rates captured when a print is closed, so later setting changes do not rewrite history. */
export interface FrozenRates {
  eurPerKwh: number
  startupKwh: number
  runningKw: number
  amortEurPerHour: number
  amortScenarioId: string
}

export interface Print extends BaseRecord {
  icon?: string // legacy, no longer edited
  photo?: string // image URL (e.g. the MakerWorld cover) or a path in the data repo (photos/…)
  title: string
  date: IsoDate
  status: PrintStatus
  units: number
  minutes: number // total slicer time
  completedPct?: number // for failed/cancelled prints
  modelG?: number // model + support
  purgeG?: number // flushed + prime tower
  usage: FilamentUsage[] // sliced grams per spool (failed prints are prorated by completedPct)
  usageEstimated?: boolean // split not measured (e.g. migrated from Notion, equal parts)
  failureCause?: FailureCause
  modelUrl?: string
  designer?: string // author of the model (from its .3mf or typed)
  license?: string
  colors?: string[]
  notes?: string
  projectId?: string // part of a print in several parts
  plateIndex?: number // plate number in the .3mf
  rates?: FrozenRates
}

/* ── Projects (multi-plate .3mf) ──────────────────────────────────── */

/** One filament of a plate as sliced (slice_info.config of a sliced .3mf). */
export interface PlateFilament {
  slot: number // filament index in the project
  materialCode?: string // Bambu tray_info_idx, e.g. GFA00
  type: string // PLA, PETG…
  colorHex: string
  grams: number // includes flushing and prime tower
  meters?: number
  // Split read from the G-code of a sliced file (.gcode.3mf); they add up to grams
  modelG?: number
  supportG?: number
  flushG?: number
  towerG?: number
}

/** What the .3mf says about a plate; the part printed from it is a Print with the same plateIndex. */
export interface Plate {
  index: number
  name: string
  predictedMinutes?: number
  predictedG?: number
  modelG?: number // model + support, from the G-code
  purgeG?: number // flushed + prime tower, from the G-code
  filaments: PlateFilament[]
  objects: string[]
}

/**
 * A piece printed in several parts (plates): the bases and the logos of a
 * stand, the 17 plates of a figure… Each part is a Print with projectId.
 * Shown in Impresiones as one print that unfolds into its parts.
 */
export interface Project extends BaseRecord {
  name: string
  units: number // complete pieces the parts add up to
  photo?: string // URL or path in the data repo (photos/…)
  modelUrl?: string
  colors?: string[]
  notes?: string
  sourceFile?: string // .3mf the parts came from
  slicerVersion?: string
  slicedForPrinter?: string
  designer?: string
  license?: string
  commercialUse?: boolean
  plates?: Plate[] // planned plates, filled by the .3mf importer (phase 2)
}

/* ── Maintenance ──────────────────────────────────────────────────── */

export interface MaintenanceLog {
  date: IsoDate
  printerHours: number
  cost?: number
  notes?: string
}

export interface MaintenanceTask extends BaseRecord {
  task: string
  description?: string
  howTo?: string
  material?: string
  frequencyLabel?: string
  everyDays?: number
  everyHours?: number
  log: MaintenanceLog[]
}

/* ── Shopping list ────────────────────────────────────────────────── */

export interface ShoppingItem extends BaseRecord {
  item: string
  block?: string
  min?: number
  max?: number
  actualCost?: number
  bought: boolean
  purchaseDate?: IsoDate
  purpose?: string
  link?: string // shop page of the item
  notes?: string
  isPrinterSpare: boolean // adds to the amortization base
}

/* ── Gallery ──────────────────────────────────────────────────────── */

/**
 * Gallery card. Only the public fields (title, description, photos, credits,
 * licence and what is derived from the linked print: materials, colours and
 * optionally time) are published; costs, notes and commercialUse never are.
 */
export interface GalleryEntry extends BaseRecord {
  title: string
  slug?: string // address of the public card, fixed once published
  description?: string
  printId?: string
  projectId?: string
  photos: string[] // first one is the cover
  designer?: string
  creditUrl?: string
  license?: string
  commercialUse?: boolean // internal: whether the licence allows selling it
  showPrintTime: boolean
  published: boolean
  publishedHash?: string // fingerprint of what is online, to spot unpublished changes
  publishedAt?: IsoDateTime
}

/* ── Settings (single object) ─────────────────────────────────────── */

export interface ElectricityRate {
  from: IsoDate
  eurPerKwh: number
  note?: string
}

export interface PowerProfile {
  from: IsoDate
  startupKwh: number
  runningKw: number
  note?: string
}

export interface AmortScenario {
  id: string
  name: string
  lifeHours: number
  note?: string
}

export interface Settings {
  schemaVersion: number
  electricity: ElectricityRate[]
  power: PowerProfile[]
  amortization: {
    printerValue: number
    scenarios: AmortScenario[]
    activeScenarioId: string
  }
  /** Hours to add to the registered ones so the total matches the printer's own counter. */
  printerHoursOffset?: number
  /** Sale price rules per customer circle (Calculadora); defaults in domain/pricing.ts. */
  pricing?: PricingSettings
}

/* ── Whole data set ───────────────────────────────────────────────── */

/* ── Quotes (Calculadora) ─────────────────────────────────────────── */

export type QuoteSource = 'print' | 'project' | 'file' | 'manual'

/**
 * Quote: the price of an item for every tier, from a cost frozen when it was
 * made. Saved as a draft; published ones appear in the shared price lists.
 */
export interface Quote extends BaseRecord {
  title: string
  date: IsoDate
  source: QuoteSource
  printId?: string
  projectId?: string
  sourceFile?: string
  plates?: { index: number; name: string; minutes: number; grams: number }[] // plates used from the file
  manual?: { grams: number; pricePerKg: number; minutes: number; plates: number }
  units: number // units of the order (for a file: pieces the cost is shared between)
  handMinutes: number // extra hands-on minutes per unit for this piece (assembly, gluing, painting)
  basis: CostBasis
  failureRate: number
  prices?: Partial<Record<CircleKey, number>> // per unit, fixed by hand; the other tiers follow the rules
  notes?: string
}

/* ── Sales (phase 6) ──────────────────────────────────────────────── */

export type SaleStatus = 'Encargada' | 'Lista' | 'Entregada'
export type PaymentMethod = 'Bizum' | 'Efectivo' | 'Transferencia' | 'Plataforma' | 'Otro'

export interface Customer extends BaseRecord {
  name: string
  circle: CircleKey // tier whose rule prices their sales
  referredBy?: string // customer who introduced them
  contact?: string
  notes?: string
}

/** What a line sells: a finished print, a piece in parts, a quote not printed yet or anything else. */
export type SaleLineSource = 'print' | 'project' | 'quote' | 'custom'

export interface SaleLine {
  id: string
  source: SaleLineSource
  printId?: string
  projectId?: string
  quoteId?: string
  title: string
  units: number
  price: number // charged per unit; 0 = gift
  suggestedPrice: number // per unit, by the tier rule when the line was set
  unitCost: number // real cost per unit, frozen when the line was set
  handMinutes: number // extra hands-on minutes per unit
}

export interface SaleExtra {
  label: string // shipping, packaging…
  cost: number
  charged: number
}

export interface Sale extends BaseRecord {
  date: IsoDate
  customerId?: string
  circle: CircleKey // tier the prices came from
  commissionPct: number // platform commission of that tier, frozen
  status: SaleStatus
  paid: boolean
  paidAt?: IsoDate
  paymentMethod?: PaymentMethod
  lines: SaleLine[]
  orderFee: number // preparation and delivery charged once (raised to the tier's minimum)
  orderCost: number // packing materials of the order
  extras: SaleExtra[]
  discount: number // € off the total
  notes?: string
}

export interface DataSet {
  settings: Settings
  filaments: Filament[]
  stock: StockAdjustment[]
  prints: Print[]
  projects: Project[]
  maintenance: MaintenanceTask[]
  shopping: ShoppingItem[]
  gallery: GalleryEntry[]
  quotes: Quote[]
  customers: Customer[]
  sales: Sale[]
}

export type CollectionKey = keyof DataSet
export type ListCollectionKey = Exclude<CollectionKey, 'settings'>
export type RecordOf<K extends ListCollectionKey> = DataSet[K][number]
