<script setup lang="ts">
/* Sale price calculator. The cost of one unit comes from a finished print or
   piece (real cost), from a sliced .3mf (estimate at today's rates) or from
   typed values. Each tier turns it into a price that pays the real cost, your
   hands-on time, the printer, a margin and any commission; the breakdown of
   the chosen tier shows where every euro comes from. A result can be saved as
   a quote with its cost frozen. */
import { mdiAlertOutline, mdiCalendarBlankOutline, mdiCancel, mdiChevronDown, mdiContentSaveOutline, mdiFileUploadOutline, mdiGridLarge, mdiHandBackRightOutline, mdiLockOutline, mdiPencilOutline, mdiStorefrontOutline, mdiTimerOutline, mdiTune, mdiWeightGram } from '@mdi/js'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import PhotoField from '../components/PhotoField.vue'
import PricingRulesDialog from '../components/PricingRulesDialog.vue'
import PrintThumb from '../components/PrintThumb.vue'
import PrivateLinkDialog from '../components/PrivateLinkDialog.vue'
import { formatCode } from '../domain/shop'
import QuoteDialog from '../components/QuoteDialog.vue'
import { useLookups } from '../composables/useLookups'
import { usePublish } from '../composables/usePublish'
import { sell } from '../composables/useQuickActions'
import { projectSummary, todayIso } from '../domain/calc'
import { repeatedUnits } from '../domain/finish'
import { knownCredits, licenseAllowsSelling, normalizeLicense } from '../domain/gallery'
import { PRINT_STATUS_COLOR } from '../domain/options'
import {
  averagePricePerGram,
  basisFromManual,
  basisFromPlates,
  basisFromPrint,
  basisFromProject,
  commissionBasis,
  failureRate,
  orderHandMinutes,
  pricingOf,
  quoteAll,
  quoteCircle,
  tierLabel,
  tierPrices,
  unitHandMinutes,
  type CircleKey,
  type CostBasis,
} from '../domain/pricing'
import { cardOfQuote, QUOTE_SHOP_TEXT, quoteShopState, quotesToPublish, type QuoteShopState } from '../domain/quoteShop'
import { createRecord } from '../domain/records'
import { itemStock, quoteStock } from '../domain/sales'
import type { Print, Quote, QuoteSource } from '../domain/types'
import { formatDate, formatEur, formatNumber } from '../lib/format'
import { OWN_PRINTER_MODEL, plateLabel, printerName, readThreeMf, type ThreeMfFile } from '../lib/threemf'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { xs, smAndDown, mdAndUp } = useDisplay()
const oRoute = useRoute()
const sToday = todayIso()
const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))

type SourceTab = 'print' | 'file' | 'manual' | 'commission'
const sTab = ref<SourceTab>('print')
const iUnits = ref(1)
const fHandMinutes = ref(0)
const iForSale = ref<number | null>(null) // units made and set aside for sale (the rest are kept)
const bRules = ref(false)
const sTier = ref<CircleKey>('customer')

const sDuration = (fMinutes: number) => {
  const iMinutes = Math.round(fMinutes)
  return iMinutes >= 60 ? `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min` : `${iMinutes} min`
}
const sMinutes = (fMinutes: number) => `${formatNumber(Math.round(fMinutes * 10) / 10)} min`
const sSigned = (fValue: number) => `${fValue < -0.004 ? '−' : fValue > 0.004 ? '+' : ''}${formatEur(Math.abs(fValue))}`
const sPct = (fValue: number) => `${formatNumber(Math.round(fValue * 100))} %`

/* ── Source: print or piece ─────────────────────────────────────────── */
const sItemId = ref<string | null>(null)
interface PickItem {
  title: string
  value: string
  sSubtitle: string
  oThumb: Pick<Print, 'photo' | 'usage' | 'title'>
}
const aItems = computed<PickItem[]>(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  // Pieces finished or still being made (the parts to print count with their slicing)
  const aProjects = oData.projects
    .map((oProject) => ({ oProject, oSummary: projectSummary(oProject, oData.prints, mCosts.value) }))
    .filter(({ oSummary }) => oSummary.iDone + oSummary.iOpen > 0)
    .map(({ oProject, oSummary }) => ({
      value: oProject.id,
      title: oProject.name,
      sSubtitle: oSummary.iOpen
        ? `Pieza por partes en marcha · ${oSummary.iDone} de ${oSummary.iDone + oSummary.iOpen} partes hechas · coste estimado`
        : `Pieza por partes · ${oProject.units === 1 ? '1 pieza' : `${oProject.units} piezas`} · ${formatEur(oSummary.fPerUnit)}/pieza`,
      oThumb: { photo: oProject.photo || oSummary.aParts.find((oPart) => oPart.photo)?.photo, usage: oSummary.aParts.flatMap((oPart) => oPart.usage), title: oProject.name },
    }))
  const aPrints = oData.prints
    .filter((oPrint) => !oPrint.projectId && (oPrint.status === 'OK' || oPrint.status === 'Pendiente' || oPrint.status === 'En curso'))
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))
    .map((oPrint) => ({
      value: oPrint.id,
      title: oPrint.title,
      sSubtitle: `${formatDate(oPrint.date)} · ${oPrint.units === 1 ? '1 ud' : `${oPrint.units} uds`} · ${formatEur((mCosts.value.get(oPrint.id)?.fTotal ?? 0) / Math.max(1, oPrint.units))}/ud${oPrint.status === 'OK' ? '' : ` · ${oPrint.status.toLowerCase()}, coste estimado`}`,
      oThumb: oPrint,
    }))
  return [...aProjects, ...aPrints]
})
const oPickedItem = computed(() => aItems.value.find((oItem) => oItem.value === sItemId.value) ?? null)
const oProject = computed(() => oDataStore.oData?.projects.find((oCandidate) => oCandidate.id === sItemId.value) ?? null)
const oPrint = computed(() => (oProject.value ? null : (oDataStore.oData?.prints.find((oCandidate) => oCandidate.id === sItemId.value) ?? null)))
const oProjectSummary = computed(() => (oProject.value && oDataStore.oData ? projectSummary(oProject.value, oDataStore.oData.prints, mCosts.value) : null))
watch(sItemId, () => {
  iUnits.value = 1
  fHandMinutes.value = 0
  iForSale.value = null
})
/** Made and not sold yet: the ceiling for the units set aside for sale (some may be kept). */
const iUnsold = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return 0
  if (oProject.value) return itemStock(oData, 'project', oProject.value.id, mCosts.value).iAvailable
  if (oPrint.value) return itemStock(oData, 'print', oPrint.value.id, mCosts.value).iAvailable
  return 0
})
const iForSaleClean = computed(() => Math.max(0, Math.round(Number(iForSale.value) || 0)))
// ?impresion=<id> opens the calculator on a print or piece
watch(
  () => [oRoute.query.impresion, oDataStore.oData] as const,
  ([sId, oData]) => {
    if (typeof sId === 'string' && oData) {
      sTab.value = 'print'
      sItemId.value = sId
    }
  },
  { immediate: true },
)

/* ── Source: sliced .3mf ────────────────────────────────────────────── */
const oFile = ref<ThreeMfFile | null>(null)
const aPlateIndexes = ref<number[]>([])
const bReading = ref(false)
const sFileError = ref('')
const bDragging = ref(false)
const oFileInput = ref<HTMLInputElement | null>(null)
const mPlateUrls = ref(new Map<number, string>())
const freePlateUrls = () => {
  for (const sUrl of mPlateUrls.value.values()) URL.revokeObjectURL(sUrl)
  mPlateUrls.value = new Map()
}
onBeforeUnmount(freePlateUrls)
async function loadFile(oSource: File) {
  if (!/\.3mf$/i.test(oSource.name)) return void (sFileError.value = 'Solo se admiten ficheros .3mf de Bambu Studio.')
  bReading.value = true
  sFileError.value = ''
  try {
    const oRead = await readThreeMf(oSource)
    const aSliced = oRead.aPlates.filter((oPlate) => oPlate.iPredictedMinutes && oPlate.aFilaments.length)
    if (aSliced.length === 0) throw new Error('El fichero no está laminado: sin tiempo ni gramos por placa. En Bambu Studio, laminar y guardar el proyecto (o exportar el .gcode.3mf).')
    freePlateUrls()
    const mUrls = new Map<number, string>()
    for (const oPlate of aSliced) if (oPlate.oImage) mUrls.set(oPlate.index, URL.createObjectURL(oPlate.oImage))
    mPlateUrls.value = mUrls
    oFile.value = oRead
    aPlateIndexes.value = aSliced.map((oPlate) => oPlate.index)
    iUnits.value = aSliced.length === 1 ? repeatedUnits(aSliced[0].objects) : 1
    fHandMinutes.value = 0
  } catch (oError) {
    oFile.value = null
    sFileError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bReading.value = false
  }
}
const onFileInput = (oEvent: Event) => {
  const oSource = (oEvent.target as HTMLInputElement).files?.[0]
  ;(oEvent.target as HTMLInputElement).value = ''
  if (oSource) void loadFile(oSource)
}
const onDrop = (oEvent: DragEvent) => {
  bDragging.value = false
  const oSource = oEvent.dataTransfer?.files?.[0]
  if (oSource) {
    sTab.value = 'file'
    void loadFile(oSource)
  }
}
const aSlicedPlates = computed(() => (oFile.value?.aPlates ?? []).filter((oPlate) => oPlate.iPredictedMinutes && oPlate.aFilaments.length))
const aChosenPlates = computed(() => aSlicedPlates.value.filter((oPlate) => aPlateIndexes.value.includes(oPlate.index)))
const togglePlate = (iIndex: number) =>
  (aPlateIndexes.value = aPlateIndexes.value.includes(iIndex) ? aPlateIndexes.value.filter((iCandidate) => iCandidate !== iIndex) : [...aPlateIndexes.value, iIndex])
const sFileTitle = computed(() => oFile.value?.sTitle || oFile.value?.sFileName.replace(/(\.gcode)?\.3mf$/i, '').replace(/[_-]+/g, ' ').trim() || '')
const sFileCover = computed(() => (aChosenPlates.value[0] ? mPlateUrls.value.get(aChosenPlates.value[0].index) : undefined) ?? [...mPlateUrls.value.values()][0])

/* ── Source: typed ──────────────────────────────────────────────────── */
const fAveragePla = computed(() => Math.round(averagePricePerGram(oDataStore.oData?.filaments ?? [], 'PLA') * 1000 * 100) / 100)
const oManual = ref({ fGrams: 50, fPricePerKg: 0, iHours: 2, iMinutes: 0, iPlates: 1 })
watch(fAveragePla, (fValue) => (oManual.value.fPricePerKg ||= fValue), { immediate: true })

/* ── Source: commission with a fixed price ──────────────────────────── */
const oCommission = ref<{ sTitle: string; sPhoto: string | undefined; sNotes: string }>({ sTitle: '', sPhoto: undefined, sNotes: '' })
const sCommissionPrice = ref('')
const fCommissionPrice = computed(() => {
  const fValue = Number(sCommissionPrice.value.replace(',', '.'))
  return sCommissionPrice.value.trim() && Number.isFinite(fValue) && fValue >= 0 ? Math.round(fValue * 100) / 100 : undefined
})
const bCommissionOk = computed(() => !!oCommission.value.sTitle.trim() && fCommissionPrice.value !== undefined)

/* ── Cost basis per unit ────────────────────────────────────────────── */
const iBatch = computed(() => Math.max(1, Math.round(Number(iUnits.value) || 1)))
const oBasis = computed<CostBasis | null>(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  if (sTab.value === 'print') {
    if (oProject.value) return basisFromProject(oProject.value.id, oProject.value.units || 1, oData.prints, mCosts.value)
    const oCosts = oPrint.value ? mCosts.value.get(oPrint.value.id) : undefined
    return oPrint.value && oCosts ? basisFromPrint(oPrint.value, oCosts) : null
  }
  if (sTab.value === 'commission') return commissionBasis()
  if (sTab.value === 'file') {
    if (aChosenPlates.value.length === 0) return null
    const aPlates = aChosenPlates.value.map((oPlate) => ({ minutes: oPlate.iPredictedMinutes ?? 0, filaments: oPlate.aFilaments }))
    return basisFromPlates(aPlates, iBatch.value, oData, sToday)
  }
  const oValues = oManual.value
  return basisFromManual(
    { fGrams: Number(oValues.fGrams) || 0, fPricePerKg: Number(oValues.fPricePerKg) || 0, fMinutes: (Number(oValues.iHours) || 0) * 60 + (Number(oValues.iMinutes) || 0), iPlates: Number(oValues.iPlates) || 1 },
    iBatch.value,
    oData,
    sToday,
  )
})
const oFailures = computed(() => failureRate(oDataStore.oData?.prints ?? [], mCosts.value, sToday, oRules.value.failureWindowDays))
const fMachine = computed(() => (oBasis.value ? oBasis.value.fFilament + oBasis.value.fElectricity + oBasis.value.fAmortization : 0))
const fFailureCost = computed(() => (oBasis.value && !oBasis.value.bFailuresIncluded ? fMachine.value * oFailures.value.fRate : 0))
// Electricity, filament, amortization: gold sits between the two cool hues
const aCostBar = computed(() =>
  oBasis.value
    ? [
        { sLabel: 'Luz', fValue: oBasis.value.fElectricity, sColor: 'var(--chart-electricity)' },
        { sLabel: 'Filamento', fValue: oBasis.value.fFilament, sColor: 'var(--chart-filament)' },
        { sLabel: 'Amortización', fValue: oBasis.value.fAmortization, sColor: 'var(--chart-amortization)' },
      ]
    : [],
)

/* ── What the piece is ──────────────────────────────────────────────── */
const oPiece = computed(() => {
  if (!oBasis.value) return null
  if (sTab.value === 'print' && oPickedItem.value) {
    const aFacts: string[] = []
    if (oPrint.value) aFacts.push(formatDate(oPrint.value.date), oPrint.value.units === 1 ? '1 ud en la placa' : `${oPrint.value.units} uds en la placa`)
    if (oProject.value && oProjectSummary.value) {
      const oSummary = oProjectSummary.value
      aFacts.push(`${oSummary.iDone} ${oSummary.iDone === 1 ? 'placa hecha' : 'placas hechas'}${oSummary.iFailed ? `, ${oSummary.iFailed} ${oSummary.iFailed === 1 ? 'fallida' : 'fallidas'}` : ''}`, oProject.value.units === 1 ? '1 pieza' : `${oProject.value.units} piezas`)
    }
    return { sTitle: oPickedItem.value.title, oThumb: oPickedItem.value.oThumb, sImage: undefined as string | undefined, aFacts, sStatus: oPrint.value?.status ?? oProjectSummary.value?.sStatus }
  }
  if (sTab.value === 'file' && oFile.value) {
    const aFacts = [aChosenPlates.value.length === 1 ? '1 placa' : `${aChosenPlates.value.length} placas`]
    if (oFile.value.sDesigner) aFacts.push(`Diseño de ${oFile.value.sDesigner}`)
    return { sTitle: sFileTitle.value, oThumb: null, sImage: sFileCover.value, aFacts, sStatus: undefined }
  }
  if (sTab.value === 'commission')
    return { sTitle: oCommission.value.sTitle.trim() || 'Encargo', oThumb: { photo: oCommission.value.sPhoto, usage: [], title: oCommission.value.sTitle }, sImage: undefined, aFacts: ['Precio fijo'], sStatus: undefined }
  return { sTitle: 'Valores a mano', oThumb: null, sImage: undefined, aFacts: [] as string[], sStatus: undefined }
})

/* ── Hands-on time ──────────────────────────────────────────────────── */
const fExtra = computed(() => Math.max(0, Number(fHandMinutes.value) || 0))
const oHands = computed(() => {
  if (!oBasis.value) return null
  const oMinutes = oRules.value.minutes
  const fPlates = oBasis.value.fPlates ?? 1
  const fUnit = unitHandMinutes(oBasis.value, fExtra.value, oMinutes)
  const fOrder = orderHandMinutes(oMinutes)
  return { fPlates, fPlateMinutes: oMinutes.plate * fPlates, fUnit, fOrder, fTotal: fUnit * iBatch.value + fOrder }
})

/* ── Prices per tier ────────────────────────────────────────────────── */
const oInput = computed(() => (oBasis.value ? { oBasis: oBasis.value, iUnits: iBatch.value, fHandMinutes: fExtra.value, fFailureRate: oFailures.value.fRate } : null))
// A price typed for a tier, as text with a comma
const mTyped = ref<Partial<Record<CircleKey, string>>>({})
watch([oBasis, sTab], () => (mTyped.value = {}))
const parsePrice = (sValue: string | undefined) => {
  if (sValue === undefined || sValue.trim() === '') return undefined
  const fValue = Number(sValue.replace(',', '.'))
  return Number.isFinite(fValue) && fValue >= 0 ? Math.round(fValue * 100) / 100 : undefined
}
const oTypedPrices = computed(() => {
  const oResult: Partial<Record<CircleKey, number>> = {}
  if (sTab.value === 'commission' && fCommissionPrice.value !== undefined) for (const oCircle of oRules.value.circles) oResult[oCircle.key] = fCommissionPrice.value
  for (const [sKey, sValue] of Object.entries(mTyped.value)) {
    const fValue = parsePrice(sValue)
    if (fValue !== undefined) oResult[sKey as CircleKey] = fValue
  }
  return oResult
})
const aQuotes = computed(() =>
  oInput.value ? oRules.value.circles.map((oCircle) => quoteCircle(oCircle, oInput.value!, oRules.value, oTypedPrices.value[oCircle.key])) : [],
)
const aRuleQuotes = computed(() => (oInput.value ? quoteAll(oRules.value, oInput.value) : []))
const oSelected = computed(() => aQuotes.value.find((oQuote) => oQuote.oCircle.key === sTier.value) ?? aQuotes.value[0] ?? null)
const fRuleProfit = computed(() => aRuleQuotes.value.find((oQuote) => oQuote.oCircle.key === sTier.value)?.fProfit ?? 0)

/** Price ladder of the selected tier, per unit: costs, your time, the printer, then margin, commission and rounding. */
const oLadder = computed(() => {
  const oQuote = oSelected.value
  if (!oQuote) return null
  const oCircle = oQuote.oCircle
  const fShare = Math.min(0.9, (oCircle.commissionPct + oCircle.marginPct) / 100)
  const fBeforeRounding = oQuote.fUnitBase / (1 - fShare)
  const fMargin = fBeforeRounding * (oCircle.marginPct / 100)
  const fCommission = fBeforeRounding * (oCircle.commissionPct / 100)
  const fRounding = oQuote.fSuggested - fBeforeRounding
  const aSteps: { sKey: string; sLabel: string; sDetail: string; fValue: number }[] = oQuote.aUnitLines.map((oLine) => ({ sKey: oLine.sKey, sLabel: oLine.sLabel, sDetail: oLine.sDetail ?? '', fValue: oLine.fValue }))
  if (fMargin > 0.004) aSteps.push({ sKey: 'margin', sLabel: 'Margen', sDetail: `${formatNumber(oCircle.marginPct)} % del precio`, fValue: fMargin })
  if (fCommission > 0.004) aSteps.push({ sKey: 'commission', sLabel: 'Comisión', sDetail: `${formatNumber(oCircle.commissionPct)} % del precio`, fValue: fCommission })
  if (Math.abs(fRounding) > 0.004) aSteps.push({ sKey: 'rounding', sLabel: 'Redondeo', sDetail: oCircle.rounding > 0 ? `a ${formatEur(oCircle.rounding)}` : 'al céntimo', fValue: fRounding })
  const fTop = Math.max(oQuote.fSuggested, oQuote.fPrice, 0.01)
  let fRunning = 0
  const aBars = aSteps.map((oStep) => {
    const fStart = fRunning
    fRunning += oStep.fValue
    return { ...oStep, sLeft: `${(Math.min(fStart, fRunning) / fTop) * 100}%`, sWidth: `${Math.max((Math.abs(oStep.fValue) / fTop) * 100, 0.6)}%` }
  })
  return { aBars, fTop }
})

/** Where the money of the whole order goes: real cost, what is left for you, commission. */
const aSplit = computed(() => {
  const oQuote = oSelected.value
  if (!oQuote || oQuote.fTotal <= 0) return []
  const aParts = [
    { sLabel: 'Coste real', fValue: oQuote.fRealCost, sColor: 'var(--chart-cost)' },
    { sLabel: 'Para ti', fValue: Math.max(0, oQuote.fProfit), sColor: 'var(--chart-earn)' },
    { sLabel: 'Comisión', fValue: oQuote.fCommission, sColor: 'var(--chart-fee)' },
  ]
  return aParts.filter((oPart) => oPart.fValue > 0.004)
})

const setTyped = (sKey: CircleKey, sValue: string) => (mTyped.value = { ...mTyped.value, [sKey]: sValue })
const clearTyped = (sKey: CircleKey) => {
  const oNext = { ...mTyped.value }
  delete oNext[sKey]
  mTyped.value = oNext
}

/* ── Licence of the model ───────────────────────────────────────────── */
const oLicense = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  let sLicense: string | undefined
  if (sTab.value === 'print' && (oProject.value || oPrint.value)) sLicense = knownCredits(oProject.value ?? oPrint.value!, oData).license
  else if (sTab.value === 'file') sLicense = normalizeLicense(oFile.value?.sLicense)
  if (!sLicense) return null
  return { sLicense, bAllowed: licenseAllowsSelling(sLicense) }
})

/* ── Saving a quote ─────────────────────────────────────────────────── */
const sSourceTitle = computed(() => {
  if (sTab.value === 'print') return oProject.value?.name ?? oPrint.value?.title ?? ''
  if (sTab.value === 'file') return sFileTitle.value
  if (sTab.value === 'commission') return oCommission.value.sTitle.trim() || 'Encargo'
  return 'Presupuesto'
})
const bQuote = ref(false)
const oQuoteToEdit = ref<Quote | null>(null)
const sToast = ref('')
const oToastQuote = ref<Quote | null>(null)
const bToast = computed({ get: () => !!sToast.value, set: (bValue: boolean) => void (bValue || (sToast.value = '')) })
const bSaving = ref(false)

/** Same source and same numbers as an existing quote: saving again would only duplicate it. */
const sameQuote = (oLeft: Quote, oRight: Quote) =>
  oLeft.source === oRight.source &&
  oLeft.printId === oRight.printId &&
  oLeft.projectId === oRight.projectId &&
  oLeft.sourceFile === oRight.sourceFile &&
  (oLeft.source !== 'commission' || oLeft.title === oRight.title) &&
  oLeft.units === oRight.units &&
  oLeft.handMinutes === oRight.handMinutes &&
  (oLeft.forSale ?? 0) === (oRight.forSale ?? 0) &&
  JSON.stringify(oLeft.prices ?? {}) === JSON.stringify(oRight.prices ?? {}) &&
  Math.abs(oLeft.basis.fFilament + oLeft.basis.fElectricity + oLeft.basis.fAmortization - (oRight.basis.fFilament + oRight.basis.fElectricity + oRight.basis.fAmortization)) < 0.005

/** Saves the result at once, with the prices typed for any tier; it is edited from the list. */
async function saveDraft() {
  if (!oBasis.value || bSaving.value) return
  bSaving.value = true
  try {
    const sSource: QuoteSource = sTab.value === 'print' ? (oProject.value ? 'project' : 'print') : sTab.value
    const oQuote = createRecord<Quote>({
      title: sSourceTitle.value,
      date: sToday,
      source: sSource,
      ...(oProject.value && sTab.value === 'print' ? { projectId: oProject.value.id } : {}),
      ...(oPrint.value && sTab.value === 'print' ? { printId: oPrint.value.id } : {}),
      ...(sTab.value === 'file' && oFile.value
        ? {
            sourceFile: oFile.value.sFileName,
            plates: aChosenPlates.value.map((oPlate) => ({ index: oPlate.index, name: oPlate.name, minutes: oPlate.iPredictedMinutes ?? 0, grams: oPlate.aFilaments.reduce((fSum, oFilament) => fSum + oFilament.grams, 0) })),
          }
        : {}),
      ...(sTab.value === 'commission' && oCommission.value.sPhoto ? { photo: oCommission.value.sPhoto } : {}),
      ...(sTab.value === 'commission' && oCommission.value.sNotes.trim() ? { notes: oCommission.value.sNotes.trim() } : {}),
      ...(sTab.value === 'manual'
        ? { manual: { grams: Number(oManual.value.fGrams) || 0, pricePerKg: Number(oManual.value.fPricePerKg) || 0, minutes: (Number(oManual.value.iHours) || 0) * 60 + (Number(oManual.value.iMinutes) || 0), plates: Number(oManual.value.iPlates) || 1 } }
        : {}),
      units: iBatch.value,
      handMinutes: fExtra.value,
      basis: { ...oBasis.value },
      failureRate: oFailures.value.fRate,
      ...(Object.keys(oTypedPrices.value).length ? { prices: { ...oTypedPrices.value } } : {}),
      ...(sTab.value === 'print' && iForSaleClean.value > 0 ? { forSale: iForSaleClean.value, forSaleAt: new Date().toISOString() } : {}),
    })
    const oTwin = oDataStore.oData?.quotes.find((oCandidate) => sameQuote(oQuote, oCandidate))
    if (oTwin) {
      oToastQuote.value = oTwin
      sToast.value = `Ya existe un presupuesto igual: «${oTwin.title}».`
      resetCalculator()
      showQuote(oTwin.id)
      return
    }
    await oDataStore.upsert('quotes', oQuote)
    oToastQuote.value = oQuote
    sToast.value = `Presupuesto guardado: «${oQuote.title}».`
    resetCalculator()
    showQuote(oQuote.id)
  } finally {
    bSaving.value = false
  }
}
const openQuote = (oQuote: Quote) => {
  oQuoteToEdit.value = oQuote
  bQuote.value = true
}
const openToastQuote = () => {
  const oQuote = oDataStore.oData?.quotes.find((oCandidate) => oCandidate.id === oToastQuote.value?.id)
  sToast.value = ''
  if (oQuote) openQuote(oQuote)
}
/* Selling a quote opens the sale dialog with it */
const sellQuote = (oQuote: Quote) => sell({ quoteId: oQuote.id })

/* ── Two views: the calculator and the saved quotes (?vista=presupuestos) ── */
const oRouter = useRouter()
type CalcView = 'calc' | 'quotes'
/* The quotes come first; calculating is a step to add one (or a link with ?impresion=) */
const sView = computed<CalcView>({
  get: () => (oRoute.query.vista === 'calcular' || oRoute.query.impresion ? 'calc' : 'quotes'),
  set: (sValue) => void oRouter.replace({ query: { ...oRoute.query, impresion: undefined, vista: sValue === 'calc' ? 'calcular' : undefined } }),
})
/** Quote just saved, briefly marked in the list. */
const sHighlight = ref('')
function showQuote(sId: string) {
  sHighlight.value = sId
  sView.value = 'quotes'
  setTimeout(() => (sHighlight.value === sId ? (sHighlight.value = '') : undefined), 4000)
}
/** After saving, the calculator starts empty for the next one. */
function resetCalculator() {
  sItemId.value = null
  freePlateUrls()
  oFile.value = null
  aPlateIndexes.value = []
  mTyped.value = {}
  iUnits.value = 1
  fHandMinutes.value = 0
  iForSale.value = null
  oCommission.value = { sTitle: '', sPhoto: undefined, sNotes: '' }
  sCommissionPrice.value = ''
}

/* The step-by-step breakdown stays folded unless it was left open */
const BREAKDOWN_KEY = 'calculadora:desglose'
const readBreakdown = () => {
  try {
    return localStorage.getItem(BREAKDOWN_KEY) === '1'
  } catch {
    return false
  }
}
const bBreakdown = ref(readBreakdown())
watch(bBreakdown, (bOpen) => {
  try {
    localStorage.setItem(BREAKDOWN_KEY, bOpen ? '1' : '0')
  } catch {
    /* private mode: the choice lasts this visit */
  }
})

/* ── Saved quotes and the shop ──────────────────────────────────────── */
const { bPublishing, mEntryStatus, publishQuotes, withdrawQuote, setQuoteUnavailable } = usePublish()
const stateOf = (oQuote: Quote): QuoteShopState => quoteShopState(oQuote, oDataStore.oData?.gallery ?? [], mEntryStatus.value)
const aToPublish = computed(() => quotesToPublish(aSaved.value.filter((oQuote) => stateOf(oQuote) !== 'published')))
const sBusyQuote = ref('')
async function runPublish(sQuoteId: string, fnTask: () => Promise<string>) {
  sBusyQuote.value = sQuoteId
  oToastQuote.value = null
  try {
    sToast.value = (await fnTask()) || sToast.value
  } catch (oError) {
    sToast.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    sBusyQuote.value = ''
  }
}
const publishOne = (oQuote: Quote) => runPublish(oQuote.id, () => publishQuotes([oQuote]))
const withdrawOne = (oQuote: Quote) => runPublish(oQuote.id, () => withdrawQuote(oQuote))
const isUnavailable = (oQuote: Quote) => !!cardOfQuote(oQuote, oDataStore.oData?.gallery ?? [])?.unavailable
const toggleUnavailable = (oQuote: Quote) => runPublish(oQuote.id, () => setQuoteUnavailable(oQuote, !isUnavailable(oQuote)))
/* Commission by code: ordered from «Por encargo» in the shop, outside the catalogue */
const oPrivateQuote = ref<Quote | null>(null)
const bPrivate = computed({ get: () => !!oPrivateQuote.value, set: (bValue: boolean) => void (bValue || (oPrivateQuote.value = null)) })
const privateCodeOf = (oQuote: Quote) => {
  const sCode = cardOfQuote(oQuote, oDataStore.oData?.gallery ?? [])?.privateCode
  return sCode ? formatCode(sCode) : ''
}
const publishAll = () => runPublish('*', () => publishQuotes(aToPublish.value))
const thumbOfQuote = (oQuote: Quote) => {
  const oData = oDataStore.oData
  const oProject = oQuote.projectId ? oData?.projects.find((oCandidate) => oCandidate.id === oQuote.projectId) : undefined
  const oPrint = !oProject && oQuote.printId ? oData?.prints.find((oCandidate) => oCandidate.id === oQuote.printId) : undefined
  const aParts = oProject ? (oData?.prints ?? []).filter((oPart) => oPart.projectId === oProject.id) : []
  return {
    photo: oQuote.photo ?? (oProject ? (oProject.photo ?? aParts.find((oPart) => oPart.photo)?.photo) : oPrint?.photo),
    usage: oProject ? aParts.flatMap((oPart) => oPart.usage) : (oPrint?.usage ?? []),
    title: oQuote.title,
  }
}

const aSaved = computed(() => [...(oDataStore.oData?.quotes ?? [])].sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date) || oRight.createdAt.localeCompare(oLeft.createdAt)))
const tierSummary = (oQuote: Quote) =>
  tierPrices(oQuote, oRules.value)
    .map((oTier) => `${oTier.oCircle.publicName} ${formatEur(oTier.oQuote.fPrice)}`)
    .join(' · ')
const sQuoteUnits = (oQuote: Quote) => (oQuote.units === 1 ? '1 ud por pedido' : `${oQuote.units} uds por pedido`)
const readyOf = (oQuote: Quote) => quoteStock(oQuote, oDataStore.oData?.sales ?? [], oDataStore.oData ?? undefined)
</script>

<template>
  <div v-if="oDataStore.oData" @dragover.prevent="bDragging = true" @dragleave.self="bDragging = false" @drop.prevent="onDrop">
    <!-- Header: always in view, with the actions of the open view -->
    <div class="calc-head">
      <v-tabs v-model="sView" density="comfortable" color="primary" class="calc-head__tabs">
        <v-tab value="quotes">Presupuestos<span class="calc-head__count">{{ aSaved.length }}</span></v-tab>
        <v-tab value="calc">Calcular</v-tab>
      </v-tabs>
      <v-spacer />
      <template v-if="sView === 'calc'">
        <div v-if="mdAndUp" class="text-body-2 text-medium-emphasis">Tu hora a {{ formatEur(oRules.laborRate) }}</div>
        <v-btn v-if="xs" variant="text" :icon="mdiTune" aria-label="Reglas de precio" title="Reglas de precio" @click="bRules = true" />
        <v-btn v-else variant="text" :prepend-icon="mdiTune" @click="bRules = true">Reglas de precio</v-btn>
        <v-btn color="primary" variant="flat" :prepend-icon="mdiContentSaveOutline" :loading="bSaving" :disabled="!oBasis || (sTab === 'commission' && !bCommissionOk)" @click="saveDraft">{{ xs ? 'Guardar' : 'Guardar presupuesto' }}</v-btn>
      </template>
      <v-btn v-else color="primary" variant="flat" :prepend-icon="mdiStorefrontOutline" :loading="sBusyQuote === '*'" :disabled="!aToPublish.length || bPublishing" @click="publishAll">
        Publicar todo<template v-if="aToPublish.length">&nbsp;({{ aToPublish.length }})</template>
      </v-btn>
    </div>

    <v-row v-if="sView === 'calc'">
      <!-- What: the piece, the order and your time -->
      <v-col cols="12" lg="5">
        <v-card border flat class="pa-4">
          <v-btn-toggle v-model="sTab" mandatory density="compact" variant="outlined" divided color="primary" class="source-toggle mb-4">
            <v-btn value="print">Impresión</v-btn>
            <v-btn value="file">{{ xs ? '.3mf' : 'Fichero .3mf' }}</v-btn>
            <v-btn value="manual">A mano</v-btn>
            <v-btn value="commission">{{ xs ? 'Encargo' : 'Por encargo' }}</v-btn>
          </v-btn-toggle>
          <template v-if="sTab === 'print'">
            <v-autocomplete v-model="sItemId" :items="aItems" label="Impresión correcta o pieza por partes" clearable auto-select-first hide-details>
              <template #item="{ props: oItemProps, item }">
                <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle" class="pick">
                  <template #prepend><PrintThumb :o-print="item.oThumb" :i-size="44" class="mr-3" /></template>
                </v-list-item>
              </template>
              <template #prepend-inner>
                <PrintThumb v-if="oPickedItem" :o-print="oPickedItem.oThumb" :i-size="28" class="mr-1" />
              </template>
            </v-autocomplete>
          </template>

          <template v-else-if="sTab === 'file'">
            <input ref="oFileInput" type="file" accept=".3mf" hidden @change="onFileInput" />
            <div class="dropzone" :class="{ 'dropzone--active': bDragging, 'dropzone--compact': !!oFile }" role="button" tabindex="0" @click="oFileInput?.click()" @keydown.enter="oFileInput?.click()">
              <v-progress-circular v-if="bReading" indeterminate color="primary" size="24" />
              <v-icon v-else :icon="mdiFileUploadOutline" :size="oFile ? 22 : 32" color="primary" />
              <div>
                <div class="font-weight-medium">{{ oFile ? `${oFile.sFileName} · abrir otro` : 'Seleccionar o arrastrar un .3mf laminado' }}</div>
                <div v-if="!oFile" class="text-body-2 text-medium-emphasis">Presupuesto con el tiempo y los gramos del laminado, a las tarifas de hoy.</div>
              </div>
            </div>
            <v-alert v-if="sFileError" type="warning" variant="tonal" density="compact" class="mt-3">{{ sFileError }}</v-alert>
            <template v-if="oFile">
              <div v-if="oFile.sPrinterModel && oFile.sPrinterModel !== OWN_PRINTER_MODEL" class="text-body-2 text-warning mt-3">
                Laminado para la {{ printerName(oFile.sPrinterModel) }}: los tiempos de la X2D serán distintos.
              </div>
              <div class="plates mt-3">
                <label v-for="oPlate in aSlicedPlates" :key="oPlate.index" class="plates__row">
                  <v-checkbox-btn :model-value="aPlateIndexes.includes(oPlate.index)" density="compact" color="primary" @update:model-value="togglePlate(oPlate.index)" />
                  <img v-if="mPlateUrls.get(oPlate.index)" :src="mPlateUrls.get(oPlate.index)" alt="" class="plates__image" />
                  <span class="flex-grow-1 text-truncate">{{ plateLabel(oPlate) }}</span>
                  <span class="text-caption text-medium-emphasis text-tabular text-no-wrap">{{ sDuration(oPlate.iPredictedMinutes ?? 0) }} · {{ formatNumber(Math.round((oPlate.fWeightG ?? 0) * 10) / 10) }} g</span>
                </label>
              </div>
            </template>
          </template>

          <template v-else-if="sTab === 'commission'">
            <v-row dense>
              <v-col cols="12" sm="7">
                <v-text-field v-model="oCommission.sTitle" label="Qué es el encargo" placeholder="Soporte a medida, pieza pintada…" autofocus hide-details />
              </v-col>
              <v-col cols="12" sm="5">
                <v-text-field v-model="sCommissionPrice" label="Precio fijo" suffix="€/ud" inputmode="decimal" hide-details />
              </v-col>
              <v-col cols="12">
                <v-textarea v-model="oCommission.sNotes" label="Descripción para la tienda" rows="2" auto-grow hide-details />
              </v-col>
            </v-row>
            <div class="commission mt-3">
              <PhotoField v-model="oCommission.sPhoto" :s-title="oCommission.sTitle || 'Encargo'" :a-usage="[]" :i-size="112" b-no-model />
              <div class="text-caption text-medium-emphasis">
                Foto del encargo, la que ve el cliente.
                <div class="mt-2">Sin filamento ni luz: solo cuenta tu tiempo. En la tienda se solicita, no se añade al pedido.</div>
              </div>
            </div>
          </template>

          <template v-else>
            <v-row dense>
              <v-col cols="6"><v-text-field v-model.number="oManual.fGrams" type="number" min="0" label="Filamento" suffix="g" /></v-col>
              <v-col cols="6"><v-text-field v-model.number="oManual.fPricePerKg" type="number" min="0" step="0.5" label="Precio" suffix="€/kg" :hint="`Media de PLA en las bobinas: ${formatNumber(fAveragePla)} €/kg`" persistent-hint /></v-col>
              <v-col cols="4"><v-text-field v-model.number="oManual.iHours" type="number" min="0" label="Horas" hide-details /></v-col>
              <v-col cols="4"><v-text-field v-model.number="oManual.iMinutes" type="number" min="0" max="59" label="Minutos" hide-details /></v-col>
              <v-col cols="4"><v-text-field v-model.number="oManual.iPlates" type="number" min="1" label="Placas" hide-details /></v-col>
            </v-row>
          </template>

          <!-- The piece -->
          <div v-if="oBasis && oPiece && sTab !== 'commission'" class="piece mt-4">
            <div class="piece__head">
              <div class="piece__picture">
                <PrintThumb v-if="oPiece.oThumb" :o-print="oPiece.oThumb" :i-size="xs ? 84 : 104" b-zoom />
                <img v-else-if="oPiece.sImage" :src="oPiece.sImage" alt="" class="piece__image" />
                <v-icon v-else :icon="mdiPencilOutline" size="36" class="text-medium-emphasis" />
              </div>
              <div class="min-w-0">
                <div class="d-flex align-center flex-wrap ga-2">
                  <div class="piece__title">{{ oPiece.sTitle }}</div>
                  <v-chip v-if="oPiece.sStatus" size="x-small" variant="tonal" :color="PRINT_STATUS_COLOR[oPiece.sStatus]">{{ oPiece.sStatus }}</v-chip>
                  <v-chip v-if="oBasis.bEstimated" size="x-small" variant="tonal" color="info">Estimación</v-chip>
                </div>
                <div v-if="oPiece.aFacts.length" class="text-body-2 text-medium-emphasis">
                  <v-icon :icon="mdiCalendarBlankOutline" size="14" class="mr-1" />{{ oPiece.aFacts.join(' · ') }}
                </div>
                <div class="facts mt-2 text-tabular">
                  <span title="Tiempo de impresora por unidad"><v-icon :icon="mdiTimerOutline" size="16" />{{ sDuration(oBasis.fMinutes) }}/ud</span>
                  <span title="Filamento por unidad, purga incluida"><v-icon :icon="mdiWeightGram" size="16" />{{ formatNumber(Math.round(oBasis.fGrams * 10) / 10) }} g/ud</span>
                  <span title="Placas por unidad"><v-icon :icon="mdiGridLarge" size="16" />{{ formatNumber(Math.round((oBasis.fPlates ?? 1) * 100) / 100) }} placas/ud</span>
                </div>
              </div>
            </div>

            <div class="d-flex align-baseline flex-wrap ga-2 mt-4">
              <div class="text-body-2 text-medium-emphasis">{{ oBasis.bEstimated ? 'Coste estimado por unidad' : 'Coste real por unidad' }}</div>
              <div class="cost__value text-tabular">{{ formatEur(fMachine + fFailureCost) }}</div>
            </div>
            <div v-if="oBasis.iOpenParts" class="text-caption text-medium-emphasis">
              Pieza en marcha: lo ya impreso con su coste real y {{ oBasis.iOpenParts === 1 ? 'la parte que falta' : `las ${oBasis.iOpenParts} partes que faltan` }} con su tiempo y gramos laminados y las bobinas propuestas, a las tarifas de hoy.
            </div>
            <div v-else-if="oBasis.bEstimated && oPrint && oPrint.status !== 'OK'" class="text-caption text-medium-emphasis">
              Impresión {{ oPrint.status.toLowerCase() }}: tiempo y gramos laminados con las bobinas propuestas, a las tarifas de hoy.
            </div>
            <div class="cost__bar my-2" role="img" :aria-label="aCostBar.map((oPart) => `${oPart.sLabel} ${formatEur(oPart.fValue)}`).join(', ')">
              <span v-for="oPart in aCostBar" :key="oPart.sLabel" :style="{ flexGrow: Math.max(oPart.fValue, 0.0001), background: oPart.sColor }" />
            </div>
            <div class="cost__table text-tabular">
              <div v-for="oPart in [aCostBar[1], aCostBar[0], aCostBar[2]]" :key="oPart.sLabel" class="cost__row">
                <span><span class="cost__key" :style="{ background: oPart.sColor }" />{{ oPart.sLabel }}</span>
                <span class="text-medium-emphasis">{{ oPart.sLabel === 'Filamento' ? `${formatNumber(Math.round(oBasis.fGrams * 10) / 10)} g` : oPart.sLabel === 'Amortización' ? sDuration(oBasis.fMinutes) : '' }}</span>
                <span>{{ formatEur(oPart.fValue) }}</span>
              </div>
              <div class="cost__row">
                <span><span class="cost__key cost__key--empty" />Fallos esperados</span>
                <span class="text-medium-emphasis">{{ oBasis.bFailuresIncluded ? 'ya incluidos en la pieza' : `${formatNumber(Math.round(oFailures.fRate * 1000) / 10)} % en ${oRules.failureWindowDays} días` }}</span>
                <span>{{ formatEur(fFailureCost) }}</span>
              </div>
            </div>
            <v-alert
              v-if="oLicense && oLicense.bAllowed === false"
              type="warning"
              variant="tonal"
              density="compact"
              class="mt-3"
              :title="`Licencia: ${oLicense.sLicense}`"
              text="No permite vender las impresiones del modelo. Los precios valen como referencia de coste."
            />
          </div>

          <!-- Order and hands-on time -->
          <template v-if="oBasis && oHands">
            <v-divider class="my-4" />
            <div class="text-subtitle-2 mb-3 d-flex align-center ga-2"><v-icon :icon="mdiHandBackRightOutline" size="18" />Pedido y tu tiempo</div>
            <v-row dense>
              <v-col cols="6" :md="sTab === 'print' ? 4 : 6">
                <v-text-field
                  v-model.number="iUnits"
                  type="number"
                  min="1"
                  :label="sTab === 'file' || sTab === 'manual' ? 'Piezas que salen' : 'Unidades por pedido'"
                  :hint="sTab === 'file' || sTab === 'manual' ? 'El coste del fichero se reparte entre ellas' : 'Se piden juntas: la preparación se reparte'"
                />
              </v-col>
              <v-col cols="6" :md="sTab === 'print' ? 4 : 6">
                <v-text-field v-model.number="fHandMinutes" type="number" min="0" step="1" label="Trabajo extra" suffix="min/ud" hint="Montaje, pegado, pintura…" />
              </v-col>
              <v-col v-if="sTab === 'print'" cols="12" md="4">
                <v-text-field
                  v-model.number="iForSale"
                  type="number"
                  min="0"
                  :max="iUnsold || undefined"
                  label="Listas para vender"
                  placeholder="0"
                  :hint="`De ${iUnsold} sin vender. En la tienda: «Lista ya»`"
                  :error-messages="iForSaleClean > iUnsold ? `Solo hay ${iUnsold} sin vender` : undefined"
                />
              </v-col>
            </v-row>
            <div class="hands mt-3 text-tabular">
              <div class="hands__row"><span>Por pieza (soportes, limpieza)</span><span>{{ sMinutes(oRules.minutes.piece) }}</span></div>
              <div v-if="oHands.fPlates > 0" class="hands__row">
                <span>Cambio de placa ({{ formatNumber(Math.round(oHands.fPlates * 100) / 100) }} × {{ sMinutes(oRules.minutes.plate) }})</span><span>{{ sMinutes(oHands.fPlateMinutes) }}</span>
              </div>
              <div v-if="fExtra" class="hands__row"><span>Trabajo extra</span><span>{{ sMinutes(fExtra) }}</span></div>
              <div class="hands__row hands__row--sum"><span>Por unidad</span><span>{{ sMinutes(oHands.fUnit) }}</span></div>
              <div class="hands__row"><span>Por pedido (preparar {{ sMinutes(oRules.minutes.order) }}, embalar y entregar {{ sMinutes(oRules.minutes.delivery) }})</span><span>{{ sMinutes(oHands.fOrder) }}</span></div>
              <div class="hands__row hands__row--total"><span>Tu tiempo en el pedido</span><span>{{ sDuration(oHands.fTotal) }}</span></div>
            </div>
            <button type="button" class="link mt-2" @click="bRules = true">Cambiar tiempos y tarifas</button>
          </template>
        </v-card>
      </v-col>

      <!-- How much: tiers, the breakdown of one, saving -->
      <v-col cols="12" lg="7">
        <template v-if="oBasis && oSelected">
          <v-card border flat class="pa-4">
            <div class="d-flex align-center flex-wrap ga-2 mb-3">
              <div class="text-subtitle-1 font-weight-bold">Precio por tier</div>
              <v-spacer />
              <div class="text-caption text-medium-emphasis">{{ iBatch === 1 ? 'Pedido de 1 unidad' : `Pedido de ${iBatch} unidades` }}</div>
            </div>
            <div class="tiers" role="radiogroup" aria-label="Tier a detallar">
              <div v-if="!smAndDown" class="tier tier--head text-caption text-medium-emphasis">
                <span>Tier</span>
                <span class="text-right">Por unidad</span>
                <span class="text-right">Preparación</span>
                <span class="text-right">Total</span>
                <span class="text-right">Beneficio</span>
                <span class="text-right">Tu hora</span>
              </div>
              <div
                v-for="oQuote in aQuotes"
                :key="oQuote.oCircle.key"
                class="tier"
                :class="{ 'tier--active': oQuote.oCircle.key === sTier }"
                role="radio"
                tabindex="0"
                :aria-checked="oQuote.oCircle.key === sTier"
                @click="sTier = oQuote.oCircle.key"
                @keydown.enter="sTier = oQuote.oCircle.key"
                @keydown.space.prevent="sTier = oQuote.oCircle.key"
              >
                <span class="tier__name">
                  <span class="font-weight-medium">{{ tierLabel(oQuote.oCircle) }}</span>
                  <span v-if="smAndDown" class="tier__sub">
                    {{ oQuote.fFee ? `+ ${formatEur(oQuote.fFee)} preparación · ` : '' }}total {{ formatEur(oQuote.fTotal) }} · <span :class="{ 'text-error': oQuote.fProfit < -0.004 }">{{ sSigned(oQuote.fProfit) }}</span>
                  </span>
                </span>
                <span class="tier__price text-tabular">
                  {{ formatEur(oQuote.fPrice) }}
                  <span v-if="oTypedPrices[oQuote.oCircle.key] !== undefined" class="tier__typed" title="Precio escrito a mano">a mano</span>
                </span>
                <template v-if="!smAndDown">
                  <span class="text-right text-tabular" :class="{ 'text-medium-emphasis': !oQuote.fFee }">{{ oQuote.fFee ? formatEur(oQuote.fFee) : '—' }}</span>
                  <span class="text-right text-tabular font-weight-medium">{{ formatEur(oQuote.fTotal) }}</span>
                  <span class="text-right text-tabular" :class="{ 'text-error': oQuote.fProfit < -0.004 }">{{ sSigned(oQuote.fProfit) }}</span>
                  <span class="text-right text-tabular text-medium-emphasis">{{ oQuote.fHandHours > 0 && oQuote.fProfit > 0 ? `${formatEur(oQuote.fHourly)}/h` : '—' }}</span>
                </template>
              </div>
            </div>
            <div class="typed mt-4">
              <v-text-field
                :model-value="mTyped[oSelected.oCircle.key] ?? ''"
                :placeholder="formatNumber(oSelected.fSuggested)"
                :label="`Precio a mano · ${oSelected.oCircle.publicName}`"
                suffix="€"
                inputmode="decimal"
                density="compact"
                hide-details
                class="typed__field"
                @update:model-value="setTyped(oSelected.oCircle.key, $event)"
              />
              <button v-if="mTyped[oSelected.oCircle.key]" type="button" class="link" @click="clearTyped(oSelected.oCircle.key)">Volver a {{ formatEur(oSelected.fSuggested) }}</button>
              <span v-if="oTypedPrices[oSelected.oCircle.key] !== undefined" class="text-caption" :class="oSelected.fProfit < fRuleProfit ? 'text-warning' : 'text-medium-emphasis'">
                {{ sSigned(oSelected.fProfit - fRuleProfit) }} de beneficio frente a la regla
              </span>
            </div>
            <div class="text-caption text-medium-emphasis mt-3">
              Beneficio = lo cobrado menos filamento, luz, amortización, fallos esperados, embalaje y comisión. «Tu hora» es ese beneficio entre tu tiempo de manos del pedido.
            </div>
          </v-card>

          <!-- Breakdown of the chosen tier -->
          <v-card border flat class="mt-4">
            <button type="button" class="fold" :aria-expanded="bBreakdown" aria-controls="calc-breakdown" @click="bBreakdown = !bBreakdown">
              <span class="text-subtitle-1 font-weight-bold">Cómo sale el precio · {{ tierLabel(oSelected.oCircle) }}</span>
              <span class="fold__summary text-body-2 text-medium-emphasis text-tabular">Total del pedido {{ formatEur(oSelected.fTotal) }}</span>
              <v-icon :icon="mdiChevronDown" class="fold__chevron" :class="{ 'fold__chevron--open': bBreakdown }" />
            </button>
            <v-expand-transition>
            <div v-show="bBreakdown" id="calc-breakdown" class="px-4 pb-4">
            <div class="text-body-2 text-medium-emphasis mb-3">
              Precio = (costes repercutidos + tu tiempo + impresora) / (1 − margen − comisión), redondeado hacia arriba.
            </div>

            <div class="ladder text-tabular" role="table" aria-label="Precio por unidad, paso a paso">
              <div v-for="oStep in oLadder!.aBars" :key="oStep.sKey" class="ladder__row" role="row">
                <span class="ladder__label" role="cell">{{ oStep.sLabel }}<span v-if="oStep.sDetail" class="ladder__detail">{{ oStep.sDetail }}</span></span>
                <span class="ladder__track" aria-hidden="true">
                  <span class="ladder__bar" :class="`ladder__bar--${oStep.sKey}`" :style="{ left: oStep.sLeft, width: oStep.sWidth }" />
                </span>
                <span class="ladder__value" role="cell">{{ oStep.sKey === 'rounding' ? sSigned(oStep.fValue) : formatEur(oStep.fValue) }}</span>
              </div>
              <div class="ladder__row ladder__row--total" role="row">
                <span class="ladder__label" role="cell">Precio por unidad<span class="ladder__detail">según la regla</span></span>
                <span class="ladder__track" aria-hidden="true"><span class="ladder__bar ladder__bar--total" :style="{ left: 0, width: `${(oSelected.fSuggested / oLadder!.fTop) * 100}%` }" /></span>
                <span class="ladder__value" role="cell">{{ formatEur(oSelected.fSuggested) }}</span>
              </div>
            </div>

            <!-- Once per order -->
            <div class="order mt-4">
              <div class="text-body-2 font-weight-medium mb-1">Una vez por pedido</div>
              <div v-if="oSelected.aOrderLines.length || oSelected.fTopUp" class="order__lines text-tabular">
                <div v-for="oLine in oSelected.aOrderLines" :key="oLine.sKey" class="order__row">
                  <span>{{ oLine.sLabel }}<span v-if="oLine.sDetail" class="ladder__detail">{{ oLine.sDetail }}</span></span><span>{{ formatEur(oLine.fValue) }}</span>
                </div>
                <div v-if="oSelected.fTopUp" class="order__row"><span>Hasta el mínimo del pedido<span class="ladder__detail">{{ formatEur(oSelected.oCircle.minOrder) }}</span></span><span>{{ formatEur(oSelected.fTopUp) }}</span></div>
                <div class="order__row order__row--total"><span>Preparación y entrega, con margen y comisión</span><span>{{ formatEur(oSelected.fFee) }}</span></div>
              </div>
              <div v-else class="text-body-2 text-medium-emphasis">Nada: este tier no paga preparación ni embalaje.</div>
            </div>

            <!-- Where the money of the order goes -->
            <div class="split mt-5">
              <div class="d-flex align-baseline flex-wrap ga-2">
                <div class="text-body-2 text-medium-emphasis">Total del pedido</div>
                <div class="cost__value text-tabular">{{ formatEur(oSelected.fTotal) }}</div>
                <div class="text-body-2 text-medium-emphasis text-tabular">{{ iBatch }} × {{ formatEur(oSelected.fPrice) }}{{ oSelected.fFee ? ` + ${formatEur(oSelected.fFee)}` : '' }}</div>
              </div>
              <div v-if="aSplit.length" class="cost__bar cost__bar--tall my-2" role="img" :aria-label="aSplit.map((oPart) => `${oPart.sLabel} ${formatEur(oPart.fValue)}`).join(', ')">
                <span v-for="oPart in aSplit" :key="oPart.sLabel" :style="{ flexGrow: oPart.fValue, background: oPart.sColor }" />
              </div>
              <div class="cost__legend text-tabular">
                <span v-for="oPart in aSplit" :key="oPart.sLabel"><span class="cost__key" :style="{ background: oPart.sColor }" />{{ oPart.sLabel }} {{ formatEur(oPart.fValue) }}</span>
              </div>
              <div class="figures-mini mt-4 text-tabular">
                <div>
                  <div class="figures-mini__label">Beneficio</div>
                  <div class="figures-mini__value" :class="{ 'text-error': oSelected.fProfit < -0.004 }">{{ sSigned(oSelected.fProfit) }}</div>
                  <div class="figures-mini__note">{{ oSelected.fTotal > 0 ? `${sPct(oSelected.fMarginPct)} de lo cobrado` : '—' }}</div>
                </div>
                <div>
                  <div class="figures-mini__label">Tu hora sale a</div>
                  <div class="figures-mini__value">{{ oSelected.fHandHours > 0 ? formatEur(oSelected.fHourly) : '—' }}</div>
                  <div class="figures-mini__note">{{ sDuration(oSelected.fHandHours * 60) }} de tu tiempo; tarifa {{ formatEur(oRules.laborRate) }}/h</div>
                </div>
                <div>
                  <div class="figures-mini__label">Por hora de impresora</div>
                  <div class="figures-mini__value">{{ oSelected.fMachineHours > 0 ? formatEur(oSelected.fProfit / oSelected.fMachineHours) : '—' }}</div>
                  <div class="figures-mini__note">{{ sDuration(oSelected.fMachineHours * 60) }} de máquina</div>
                </div>
              </div>
              <v-alert v-if="oSelected.fProfit < -0.004 && oSelected.oCircle.laborPct > 0" type="warning" variant="tonal" density="compact" :icon="mdiAlertOutline" class="mt-3">
                Con este precio se pierde dinero aunque no se cuente tu tiempo.
              </v-alert>
            </div>

            </div>
            </v-expand-transition>
          </v-card>
        </template>
        <v-card v-else border flat class="pa-8 text-center text-medium-emphasis">
          {{ sTab === 'print' ? 'Elegir una impresión correcta o una pieza por partes.' : sTab === 'file' ? 'Abrir un .3mf laminado y marcar sus placas.' : sTab === 'commission' ? 'Poner qué es el encargo y su precio fijo.' : 'Indicar gramos y tiempo.' }}
        </v-card>
      </v-col>
    </v-row>

    <!-- Saved quotes: published ones stay, with their state -->
    <template v-else>
      <div class="quotes-legend text-caption text-medium-emphasis mb-2">
        <span><span class="qdot bg-success" />Publicado en la tienda</span>
        <span><span class="qdot qdot--off" />Sin publicar</span>
        <span>Publicar pone la pieza a la venta con esos precios; una pieza se vende con un solo presupuesto.</span>
      </div>
      <v-card v-if="aSaved.length" border flat>
        <div v-for="oQuote in aSaved" :key="oQuote.id" class="saved" :class="{ 'saved--new': oQuote.id === sHighlight }" role="button" tabindex="0" @click="openQuote(oQuote)" @keydown.enter="openQuote(oQuote)">
          <span
            class="qdot"
            :class="stateOf(oQuote) === 'published' ? 'bg-success' : 'qdot--off'"
            role="img"
            :aria-label="QUOTE_SHOP_TEXT[stateOf(oQuote)]"
            :title="QUOTE_SHOP_TEXT[stateOf(oQuote)]"
          />
          <PrintThumb :o-print="thumbOfQuote(oQuote)" :i-size="44" />
          <div class="saved__main">
            <div class="d-flex align-center ga-2">
              <div class="font-weight-medium text-truncate">{{ oQuote.title }}</div>
              <v-chip v-if="oQuote.source === 'commission'" size="x-small" variant="tonal" color="primary">Por encargo</v-chip>
            </div>
            <div class="text-caption text-medium-emphasis text-truncate text-tabular">{{ formatDate(oQuote.date) }} · {{ sQuoteUnits(oQuote) }}<template v-if="readyOf(oQuote)"> · {{ readyOf(oQuote) === 1 ? '1 lista' : `${readyOf(oQuote)} listas` }}</template> · {{ tierSummary(oQuote) }}</div>
            <div v-if="stateOf(oQuote) === 'changed'" class="text-caption text-medium-emphasis">{{ QUOTE_SHOP_TEXT.changed }}</div>
            <div v-if="stateOf(oQuote) !== 'unpublished' && isUnavailable(oQuote)" class="text-caption text-medium-emphasis">No disponible en la tienda</div>
            <div v-if="privateCodeOf(oQuote)" class="text-caption text-medium-emphasis">Encargo por código {{ privateCodeOf(oQuote) }}</div>
          </div>
          <div class="saved__action" @click.stop @keydown.enter.stop>
            <v-btn
              size="small"
              variant="text"
              :icon="mdiLockOutline"
              :color="privateCodeOf(oQuote) ? 'primary' : undefined"
              :aria-label="privateCodeOf(oQuote) ? `Encargo por código ${privateCodeOf(oQuote)}` : 'Encargo por código'"
              :title="privateCodeOf(oQuote) ? `Encargo por código ${privateCodeOf(oQuote)}` : 'Encargo por código: pedirla en la tienda sin publicarla'"
              @click="oPrivateQuote = oQuote"
            />
            <v-btn
              v-if="stateOf(oQuote) === 'published'"
              size="small"
              variant="text"
              :icon="mdiCancel"
              :color="isUnavailable(oQuote) ? 'primary' : undefined"
              :aria-label="isUnavailable(oQuote) ? 'Volver a poner disponible' : 'Marcar como no disponible'"
              :title="isUnavailable(oQuote) ? 'Volver a poner disponible' : 'Marcar como no disponible'"
              :aria-pressed="isUnavailable(oQuote)"
              :disabled="bPublishing || sBusyQuote === oQuote.id"
              @click="toggleUnavailable(oQuote)"
            />
            <v-btn
              v-if="stateOf(oQuote) === 'published'"
              size="small"
              variant="text"
              :loading="sBusyQuote === oQuote.id"
              :disabled="bPublishing"
              @click="withdrawOne(oQuote)"
            >
              Retirar
            </v-btn>
            <v-btn
              v-else
              size="small"
              variant="tonal"
              color="primary"
              :prepend-icon="mdiStorefrontOutline"
              :loading="sBusyQuote === oQuote.id"
              :disabled="bPublishing"
              @click="publishOne(oQuote)"
            >
              Publicar
            </v-btn>
          </div>
        </div>
      </v-card>
      <v-card v-else border flat class="pa-6 text-center text-medium-emphasis">
        <div class="mb-3">Sin presupuestos guardados.</div>
        <v-btn color="primary" variant="tonal" @click="sView = 'calc'">Calcular un presupuesto</v-btn>
      </v-card>
    </template>

    <PricingRulesDialog v-model="bRules" :o-basis="oBasis" :f-hand-minutes="fExtra" :f-failure-rate="oFailures.fRate" :s-title="oPiece?.sTitle" />
    <PrivateLinkDialog v-model="bPrivate" :o-quote="oPrivateQuote" />
    <QuoteDialog v-model="bQuote" :o-quote="oQuoteToEdit" @sell="sellQuote" />
    <v-snackbar v-model="bToast" :timeout="6000">
      {{ sToast }}
      <template v-if="oToastQuote" #actions><v-btn variant="text" color="primary" @click="openToastQuote">Abrir</v-btn></template>
    </v-snackbar>
  </div>
</template>

<style scoped>
.commission {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}
.commission > :first-child {
  flex: 0 0 240px;
}
.dropzone {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px;
  border: 2px dashed rgba(var(--v-border-color), 0.3);
  border-radius: 12px;
  cursor: pointer;
}
.dropzone--compact {
  padding: 10px 14px;
  border-width: 1px;
}
.dropzone:hover,
.dropzone:focus-visible,
.dropzone--active {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.06);
  outline: none;
}
.plates {
  max-height: 280px;
  overflow-y: auto;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 10px;
}
.plates__row {
  display: flex;
  text-align: left;
  align-items: center;
  gap: 8px;
  padding: 2px 12px 2px 4px;
  cursor: pointer;
  font-size: 0.875rem;
}
.plates__row + .plates__row {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.plates__image {
  width: 36px;
  height: 36px;
  object-fit: contain;
  border-radius: 6px;
  background: rgba(var(--v-theme-on-surface), 0.05);
  flex: none;
}
.min-w-0 {
  min-width: 0;
}

/* The piece */
.piece__head {
  display: flex;
  gap: 16px;
  align-items: flex-start;
}
.piece__picture {
  flex: none;
  display: grid;
  place-items: center;
  min-width: 104px;
  min-height: 104px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.04);
  overflow: hidden;
}
.piece__image {
  width: 104px;
  height: 104px;
  object-fit: contain;
}
.piece__title {
  font-size: 1.1875rem;
  font-weight: 700;
  line-height: 1.25;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  font-size: 0.9375rem;
}
.facts > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.cost__value {
  font-size: 1.75rem;
  font-weight: 700;
  line-height: 1.2;
}
.cost__bar {
  display: flex;
  gap: 2px;
  height: 10px;
  border-radius: 5px;
  overflow: hidden;
}
.cost__bar--tall {
  height: 16px;
  border-radius: 6px;
}
.cost__bar > span:last-child,
.cost__bar > span:first-child {
  border-radius: 4px;
}
.cost__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: 0.8125rem;
}
.cost__table {
  display: grid;
  gap: 2px;
  font-size: 0.875rem;
}
.cost__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 76px;
  gap: 12px;
  align-items: center;
}
.cost__row > :last-child {
  text-align: right;
}
.cost__key {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  margin-right: 8px;
}
.cost__key--empty {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.4);
}

/* Hands-on time */
.hands {
  display: grid;
  gap: 2px;
  font-size: 0.875rem;
}
.hands__row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.hands__row--sum {
  color: rgb(var(--v-theme-on-surface));
  padding-bottom: 4px;
  margin-bottom: 2px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.hands__row--total {
  color: rgb(var(--v-theme-on-surface));
  font-weight: 700;
  padding-top: 4px;
  margin-top: 2px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.link {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  color: rgb(var(--v-theme-primary));
  font-weight: 600;
  font-size: 0.875rem;
  text-decoration: underline;
  text-underline-offset: 2px;
}

/* Tiers */
.tiers {
  display: grid;
  gap: 2px;
}
.tier {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 104px 96px 88px 92px 84px;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid transparent;
  cursor: pointer;
}
.tier:not(.tier--head):hover {
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.tier:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}
.tier--head {
  cursor: default;
  padding-top: 0;
  padding-bottom: 2px;
}
.tier--active {
  background: rgba(var(--v-theme-primary), 0.1) !important;
  border-color: rgba(var(--v-theme-primary), 0.5);
}
.tier__name {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.tier__sub {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.tier__price {
  text-align: right;
  font-weight: 700;
  font-size: 1.0625rem;
  line-height: 1.2;
}
.tier__typed {
  display: block;
  font-size: 0.6875rem;
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
}

/* Price ladder: one hue, each step starts where the previous one ended */
.ladder {
  display: grid;
  gap: 4px;
  font-size: 0.875rem;
}
.ladder__row {
  display: grid;
  grid-template-columns: minmax(150px, 1.1fr) minmax(80px, 1fr) 76px;
  gap: 12px;
  align-items: center;
}
.ladder__label {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.ladder__detail {
  display: block;
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.ladder__track {
  position: relative;
  height: 12px;
  border-radius: 4px;
  background: rgba(var(--v-theme-on-surface), 0.04);
}
.ladder__bar {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 4px;
  background: var(--chart-cost);
}
.ladder__bar--labor,
.ladder__bar--margin {
  background: var(--chart-earn);
}
.ladder__bar--commission {
  background: var(--chart-fee);
}
.ladder__bar--rounding {
  background: rgba(var(--v-theme-on-surface), 0.28);
}
.ladder__bar--total {
  background: rgb(var(--v-theme-primary));
}
.ladder__value {
  text-align: right;
}
.ladder__row--total {
  padding-top: 6px;
  margin-top: 2px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  font-weight: 700;
}
.typed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}
.typed__field {
  flex: 0 0 210px;
}
.order__lines {
  display: grid;
  gap: 2px;
  font-size: 0.875rem;
}
.order__row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
}
.order__row--total {
  font-weight: 700;
  padding-top: 4px;
  margin-top: 2px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.figures-mini {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.figures-mini__label {
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.figures-mini__value {
  font-size: 1.25rem;
  font-weight: 700;
}
.figures-mini__note {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

/* Saved quotes */
.calc-head {
  position: sticky;
  top: var(--v-layout-top, 56px);
  z-index: 4;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin: -8px 0 16px;
  padding: 8px 0;
  background: rgb(var(--v-theme-background));
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.calc-head__count {
  margin-left: 8px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 0.75rem;
  background: rgba(var(--v-theme-on-surface), 0.1);
}
.source-toggle {
  width: 100%;
  height: auto;
  flex-wrap: wrap;
}
.source-toggle .v-btn {
  flex: 1 1 120px;
}
.fold {
  background: transparent;
  border: 0;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 16px;
  text-align: left;
  color: inherit;
}
.fold:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: -2px;
}
.fold__summary {
  margin-left: auto;
}
.fold__chevron {
  transition: transform 0.2s;
}
.fold__chevron--open {
  transform: rotate(180deg);
}
.quotes-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 18px;
}
.qdot {
  display: inline-block;
  flex: none;
  width: 10px;
  height: 10px;
  margin-right: 6px;
  border-radius: 50%;
}
.qdot--off {
  background: rgba(var(--v-theme-on-surface), 0.28);
}
.saved--new {
  background: rgba(var(--v-theme-primary), 0.12);
  transition: background 1s;
}
.saved__action {
  flex: none;
  display: flex;
  align-items: center;
}
.saved {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  cursor: pointer;
}
.saved + .saved {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.saved:hover,
.saved:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.04);
  outline: none;
}
.saved__main {
  flex: 1 1 auto;
  min-width: 0;
}
@media (max-width: 959px) {
  .tier {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .ladder__row {
    grid-template-columns: minmax(0, 1fr) 72px;
  }
  .ladder__track {
    grid-column: 1 / -1;
    grid-row: 2;
    height: 8px;
  }
  .figures-mini {
    grid-template-columns: 1fr;
  }
  .piece__picture,
  .piece__image {
    min-width: 84px;
    min-height: 84px;
    width: 84px;
    height: 84px;
  }
}
</style>
