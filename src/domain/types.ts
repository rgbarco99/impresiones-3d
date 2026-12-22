import type { CircleKey, CostBasis, PricingSettings } from './pricing'
import type { ShopSnapshot } from './shop'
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

/** Why grams left a spool without a print behind them. */
export type StockSpendReason = 'Purga'

/**
 * Movement of one spool, of either kind:
 * - weighing: a scale reading, so from this date remaining = measured - tare - later consumptions;
 * - spend: grams gone outside any print (`spentG`), such as the purge when the spool is loaded.
 *   A spend leaves `measuredG` and `tareG` at 0: they say nothing about what is left.
 */
export interface StockAdjustment extends BaseRecord {
  filamentId: string
  date: IsoDate
  measuredG: number
  tareG: number
  spentG?: number // set = a spend, not a weighing
  reason?: StockSpendReason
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
  startedAt?: string // ISO timestamp of when it went to the printer (status En curso)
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
  saleId?: string // a single print made for this sale (a part of a piece never has it: the piece does)
  saleLine?: string // line of that sale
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
  tracked?: boolean // a project, listed in Proyectos: created there or from Impresiones («Crear proyecto»), or taken by an order
  saleId?: string // the order (its sale) this piece is made for: the piece holds it, its parts never do
  saleLine?: string // line of that sale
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
  forSale?: boolean // in the shop with a price (default: yes when a price can be worked out)
  unavailable?: boolean // shown in the shop in grey and cannot be ordered (sold out, paused)
  privateCode?: string // commission by code: ordered from «Por encargo» with it, outside the catalogue; never changes
  privateFor?: string // customer id: only that person can order the commission
  quoteId?: string // shop prices from this quote (typed prices, extra minutes); otherwise from the rules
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
  /** When these settings were saved: lets a device tell its own copy from a newer one. */
  updatedAt?: IsoDateTime
  electricity: ElectricityRate[]
  power: PowerProfile[]
  amortization: {
    printerValue: number
    scenarios: AmortScenario[]
    activeScenarioId: string
  }
  /** Hours to add to the registered ones so the total matches the printer's own counter. */
  printerHoursOffset?: number
  /** Grams purged when a spool is loaded into the printer; defaults to DEFAULT_PURGE_ON_LOAD_G. */
  purgeOnLoadG?: number
  /** Sale price rules per customer circle (Calculadora); defaults in domain/pricing.ts. */
  pricing?: PricingSettings
  /** Private shop: order inbox, keys and the prices the inbox checks orders against. */
  shop?: ShopSettings
}

export interface ShopSettings {
  name?: string // shown to customers
  welcome?: string // short text under the greeting
  owner?: string // responsible for the customers' data, named in the privacy notice
  ownerEmail?: string // where customers exercise their rights
  endpoint?: string // order inbox (Cloudflare Worker) address
  secret?: string // derives the photo keys; never published
  publishedAt?: IsoDateTime
  publishedHash?: string // fingerprint of the published catalogue
  accessHash?: string // fingerprint of invitations, tiers, codes and texts when published (before liveHash)
  liveHash?: string // fingerprint of what goes online by itself: access and units ready, when published
  snapshot?: ShopSnapshot // what the inbox checks orders against
}

/* ── Whole data set ───────────────────────────────────────────────── */

/* ── Quotes (Calculadora) ─────────────────────────────────────────── */

export type QuoteSource = 'print' | 'project' | 'file' | 'manual' | 'commission'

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
  photo?: string // commission: its picture, which becomes the cover of its shop card
  units: number // units of the order (for a file: pieces the cost is shared between)
  handMinutes: number // extra hands-on minutes per unit for this piece (assembly, gluing, painting)
  basis: CostBasis
  failureRate: number
  prices?: Partial<Record<CircleKey, number>> // per unit, fixed by hand; the other tiers follow the rules
  forSale?: number // units made and set aside for sale when quoting (the shop shows them as «Lista ya»)
  forSaleAt?: IsoDateTime // when forSale was set: later sales of the piece are taken off it
  notes?: string
}

/* ── Sales (phase 6) ──────────────────────────────────────────────── */

export type SaleStatus = 'Encargada' | 'Lista' | 'Entregada'
export type PaymentMethod = 'Bizum' | 'Efectivo' | 'Transferencia' | 'Plataforma' | 'Otro'

export interface Customer extends BaseRecord {
  name: string
  circle: CircleKey // tier whose rule prices their sales
  referredBy?: string // customer who introduced them
  contact?: string // phone: shop orders and requests use it when theirs is empty, without it ever reaching the shop
  address?: string // for deliveries by post: private, same use as the phone
  notes?: string
  invite?: Invite // access to the private shop
}

/** Personal access to the shop: the code opens the catalogue with this customer's tier. */
export interface Invite {
  code: string
  createdAt: IsoDateTime
  revoked?: boolean
}

/** Discount code for shop orders: once, N times or without limit; optionally for one person. */
export interface DiscountCode extends BaseRecord {
  code: string // upper case
  pct: number // 1–100; 100 = free
  maxUses: number | null // null = no limit
  customerId?: string
  validUntil?: IsoDate
  active: boolean
  note?: string
}

export type OrderStatus = 'Nuevo' | 'Aceptado' | 'Rechazado'
export type OrderDelivery = 'mano' | 'envio'

export interface OrderItem {
  itemId: string // gallery entry
  title: string
  qty: number
  unitPrice: number
}

/** Order placed from the shop, written by the order inbox. */
export interface Order extends BaseRecord {
  number: string // short reference shown to the customer
  customerId: string
  name: string
  phone: string
  delivery: OrderDelivery
  address?: string
  comment?: string
  items: OrderItem[]
  subtotal: number
  fee: number // preparation and delivery, with the minimum order
  discountCode?: string
  discountPct: number
  discount: number
  total: number
  status: OrderStatus
  reply?: string // message for the customer (why it was rejected, or the answer to a request), shown in «Tus pedidos»
  kind?: 'request' // «Solicitar pieza»: a link and/or a text (comment) instead of items, without prices
  link?: string // request: page of the piece wanted
  answerCode?: string // request: commission code sent with the answer («Ver el encargo» in the shop)
  saleId?: string
  handledAt?: IsoDateTime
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
  fromStock?: number // shop order accepted: units handed from the ones ready for sale; the rest come from the pieces and prints made for the line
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
  assemblyStartedAt?: IsoDateTime // «En montaje» for the customer until assemblyEndedAt
  assemblyEndedAt?: IsoDateTime
  madeToOrder?: { projectId: string; units: number }[] // before 14/12/2026: units added to a piece for this order (undone if it is deleted)
  madePieces?: string[] // pieces created for this order (removed with it while nothing of them is printed)
  linkedPrints?: string[] // single prints still to be made, taken for this order (unlinked, not deleted, if it is deleted)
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
  discountCode?: string
  orderId?: string // shop order it came from
  orderedAt?: IsoDate // when it was ordered (default: the sale date)
  deliveredAt?: IsoDate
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
  discounts: DiscountCode[]
  orders: Order[]
}

export type CollectionKey = keyof DataSet
export type ListCollectionKey = Exclude<CollectionKey, 'settings'>
export type RecordOf<K extends ListCollectionKey> = DataSet[K][number]
