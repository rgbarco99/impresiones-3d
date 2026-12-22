<script setup lang="ts">
import { useOpenGuard } from '../composables/useOpenGuard'
/* Editor of a print in several parts: the piece (name, complete units, link,
   colours, notes, picture) and its parts, each one a regular print. Parts are
   saved as they are edited; the piece is saved with Guardar. */
import {
  mdiChevronDown,
  mdiChevronUp,
  mdiCubeOutline,
  mdiClose,
  mdiContentCopy,
  mdiDelete,
  mdiDotsVertical,
  mdiFileSyncOutline,
  mdiLinkVariantPlus,
  mdiNoteTextOutline,
  mdiOpenInNew,
  mdiPlus,
  mdiPuzzleOutline,
  mdiStar,
  mdiAutoFix,
  mdiTagOutline,
} from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import GroupPrintsDialog from './GroupPrintsDialog.vue'
import PhotoField from './PhotoField.vue'
import PlatePickerDialog from './PlatePickerDialog.vue'
import PrintDialog from './PrintDialog.vue'
import PrintThumb from './PrintThumb.vue'
import ReimportDialog from './ReimportDialog.vue'
import { useLookups } from '../composables/useLookups'
import { piecesFromParts, projectSummary, todayIso } from '../domain/calc'
import { PRINT_STATUS_COLOR } from '../domain/options'
import { cloneRecord, createRecord, touch } from '../domain/records'
import type { Print, Project } from '../domain/types'
import { formatEur, formatNumber, formatShortDate } from '../lib/format'
import { savePhoto } from '../lib/photos'
import { isUnsliced, plateSplit, printerName, readThreeMf, toPlate, UNSLICED_NOTICE, type ThreeMfFile, type ThreeMfPlate } from '../lib/threemf'
import { knownCredits, LICENSES, licenseAllowsSelling, normalizeLicense } from '../domain/gallery'
import { useOwnDesign } from '../composables/useOwnDesign'
import { usageFromSlice } from '../domain/colors'
import { duplicatedParts, duplicatePiece, pieceFrom, type DuplicateSource } from '../domain/duplicate'
import { useDataStore } from '../stores/data'
import { isTracked, orderFields, orderValue } from '../domain/orderLines'
import OrderSelect from './OrderSelect.vue'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
// bProject: opened from Proyectos, so a new piece is a project; from Impresiones it is not until «Crear proyecto»
const oProps = defineProps<{ oProject: Project | null; bProject?: boolean }>()

const oDataStore = useDataStore()
const { mCosts } = useLookups()
const { smAndDown, xs } = useDisplay()

type ProjectDraft = Omit<Project, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Project, 'id' | 'createdAt' | 'updatedAt'>>
const emptyProject = (): ProjectDraft => ({ name: '', units: 1, colors: [], tracked: !!oProps.bProject })

const oDraft = ref<ProjectDraft>(emptyProject())
const aLicenseNames = LICENSES.map((oLicense) => oLicense.sName)
const { bOwnDesign } = useOwnDesign(() => oDraft.value)
const sError = ref('')
const bConfirm = ref(false)
const sDuplicated = ref('') // notice after «Duplicar»: the editor now shows the copy
// The parts start folded: a piece with many plates would bury the rest of the editor
const bParts = ref(false)

watch(bOpen, (bIsOpen) => {
  if (!bIsOpen) return
  oDraft.value = oProps.oProject ? cloneRecord(oProps.oProject) : emptyProject()
  oDraft.value.colors ??= []
  // Author and licence belong to the piece: brought up from its parts or another record with the same link
  if (oProps.oProject && (!oDraft.value.designer?.trim() || !oDraft.value.license?.trim())) {
    const aOwnParts = (oDataStore.oData?.prints ?? []).filter((oPrint) => oPrint.projectId === oProps.oProject!.id)
    const sDesigner = aOwnParts.find((oPrint) => oPrint.designer?.trim())?.designer
    const sLicense = aOwnParts.find((oPrint) => oPrint.license?.trim())?.license
    const oKnown = oDataStore.oData ? knownCredits(oDraft.value, oDataStore.oData) : {}
    if (!oDraft.value.designer?.trim()) oDraft.value.designer = sDesigner ?? oKnown.designer
    if (!oDraft.value.license?.trim()) oDraft.value.license = sLicense ?? oKnown.license
  }
  sError.value = ''
  bConfirm.value = false
  sDuplicated.value = ''
  bParts.value = false
})

/* ── Parts and figures ──────────────────────────────────────────────── */
const oSummary = computed(() =>
  projectSummary({ id: oDraft.value.id ?? '', units: Number(oDraft.value.units) || 1 }, oDraft.value.id ? (oDataStore.oData?.prints ?? []) : [], mCosts.value),
)
const aParts = computed(() => oSummary.value.aParts)
const sFallbackPhoto = computed(() => aParts.value.find((oPart) => oPart.photo)?.photo)
const aAllUsage = computed(() => aParts.value.flatMap((oPart) => oPart.usage))
const aCostParts = computed(() => {
  const oValues = oSummary.value
  if (oValues.fTotal <= 0) return []
  return [
    { sLabel: 'Filamento', fValue: oValues.fFilament, sColor: 'primary' },
    { sLabel: 'Luz', fValue: oValues.fElectricity, sColor: 'info' },
    { sLabel: 'Amortización', fValue: oValues.fAmortization, sColor: 'tertiary' },
  ].map((oPart) => ({ ...oPart, fShare: (oPart.fValue / oValues.fTotal) * 100 }))
})
const sProgress = computed(() => {
  const { iDone, iOpen, iFailed } = oSummary.value
  const aBits = [`${iDone} de ${iDone + iOpen} hechas`]
  if (iFailed) aBits.push(iFailed === 1 ? '1 intento fallido' : `${iFailed} intentos fallidos`)
  return aBits.join(', ')
})
/** A piece with no parts shows the hint instead of the fold: there is nothing to hide. */
const bShowParts = computed(() => bParts.value || aParts.value.length === 0)


/* ── Saving the piece ───────────────────────────────────────────────── */
function sanitize(oProject: ProjectDraft): ProjectDraft {
  const oClean: ProjectDraft = { ...oProject, name: oProject.name.trim(), units: Math.max(1, Math.round(Number(oProject.units) || 1)) }
  for (const sKey of ['photo', 'modelUrl', 'notes', 'designer', 'license'] as const) if (!oClean[sKey]?.trim()) delete oClean[sKey]
  if (oClean.license) oClean.license = normalizeLicense(oClean.license) ?? oClean.license.trim()
  if (!oClean.colors?.length) delete oClean.colors
  return oClean
}

/** Stores the piece (creating it the first time) and returns it; parts need its id. */
async function persist(): Promise<Project | null> {
  const oClean = sanitize(oDraft.value)
  if (!oClean.name) {
    sError.value = 'Falta el nombre de la impresión.'
    return null
  }
  sError.value = ''
  const oRecord = oClean.id ? touch(oClean as Project) : createRecord<Project>(oClean)
  await oDataStore.upsert('projects', oRecord)
  oDraft.value = { ...oDraft.value, id: oRecord.id, createdAt: oRecord.createdAt, updatedAt: oRecord.updatedAt }
  // The parts keep neither their own author and licence (the piece has them) nor an order (the piece holds it)
  const bCredits = !!(oRecord.designer || oRecord.license)
  for (const oSelected of aParts.value) {
    const bOwnCredits = bCredits && !!(oSelected.designer || oSelected.license)
    if (!bOwnCredits && !oSelected.saleId && !oSelected.saleLine) continue
    const { saleId: _sSale, saleLine: _sLine, ...oNoOrder } = oSelected
    const { designer: _sDesigner, license: _sLicense, ...oNoCredits } = oNoOrder
    await oDataStore.upsert('prints', touch((bOwnCredits ? oNoCredits : oNoOrder) as Print))
  }
  return oRecord
}

const save = async () => {
  if (await persist()) bOpen.value = false
}

/* The order the piece is made for: the piece holds it, its parts follow. Made for someone, it is work under way, so it shows in Proyectos */
const sOrder = computed({
  get: () => (oDataStore.oData ? orderValue(oDraft.value, oDataStore.oData.sales) : ''),
  set: (sValue: string) => {
    const { saleId: _sSale, saleLine: _sLine, ...oRest } = oDraft.value
    const oFields = orderFields(sValue)
    oDraft.value = { ...oRest, ...oFields, ...(oFields.saleId ? { tracked: true } : {}) }
  },
})

/* ── Part editor ────────────────────────────────────────────────────── */
const bPartDialog = ref(false)
const oPart = ref<Print | null>(null)
const oPartDefaults = ref<Partial<Print>>({})

const editPart = (oSelected: Print) => {
  oPart.value = oSelected
  bPartDialog.value = true
}
const addPart = async () => {
  const oProject = await persist()
  if (!oProject) return
  oPart.value = null
  oPartDefaults.value = { projectId: oProject.id, status: 'Pendiente', modelUrl: oProject.modelUrl, units: 1 }
  bParts.value = true
  bPartDialog.value = true
}

/* Prints already registered that join this piece */
const bGroup = ref(false)
const oGroupTarget = ref<Project | null>(null)
const addExisting = async () => {
  oGroupTarget.value = await persist()
  if (!oGroupTarget.value) return
  bParts.value = true
  bGroup.value = true
}

/* ── One part: deleted, or taken out as a print of its own ──────────── */
const oPartToDelete = ref<Print | null>(null)
const bDeletingPart = ref(false)
/** Sales that list this very part, so the confirmation can say so. */
const iSalesWithPart = computed(() => {
  const sId = oPartToDelete.value?.id
  if (!sId) return 0
  return (oDataStore.oData?.sales ?? []).filter((oSale) => oSale.lines.some((oLine) => oLine.printId === sId)).length
})
/** The part goes for good; its grams go back to the spools. The piece stays. */
const deletePart = async () => {
  const oSelected = oPartToDelete.value
  if (!oSelected) return
  bDeletingPart.value = true
  try {
    await oDataStore.remove('prints', oSelected.id)
    oPartToDelete.value = null
  } finally {
    bDeletingPart.value = false
  }
}

/** Back to an independent print; the title keeps the piece name so it still makes sense alone. */
const detach = async (oSelected: Print) => {
  const { projectId: _sProject, plateIndex: _iPlate, ...oRest } = oSelected
  await oDataStore.upsert('prints', touch({ ...oRest, title: `${oDraft.value.name.trim()} · ${oSelected.title}` } as Print))
}

/* What the plates give: 4 bases and 4 logos are 4 pieces, never 8 */
const iPiecesFromParts = computed(() => piecesFromParts(aParts.value))
const bUnitsMismatch = computed(() => iPiecesFromParts.value > 0 && iPiecesFromParts.value !== Math.max(1, Number(oDraft.value.units) || 1))
const useUnitsFromParts = () => void (oDraft.value.units = iPiecesFromParts.value)

/* ── Duplicate: the parts of another piece or print, as pending ──────── */
const bDuplicate = ref(false)
const sDuplicateKey = ref<string | null>(null)
const bDuplicating = ref(false)
const aDuplicateItems = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const aProjects = oData.projects
    .filter((oProject) => oProject.id !== oDraft.value.id)
    .map((oProject) => ({ oProject, aOwn: oData.prints.filter((oPrint) => oPrint.projectId === oProject.id) }))
    .filter(({ aOwn }) => aOwn.length > 0)
    .sort((oLeft, oRight) => oRight.oProject.updatedAt.localeCompare(oLeft.oProject.updatedAt))
    .map(({ oProject, aOwn }) => ({
      value: `project:${oProject.id}`,
      title: oProject.name,
      sSubtitle: `Pieza por partes · ${aOwn.length === 1 ? '1 parte' : `${aOwn.length} partes`}`,
      oThumb: { photo: oProject.photo || aOwn.find((oPart) => oPart.photo)?.photo, usage: aOwn.flatMap((oPart) => oPart.usage), title: oProject.name },
    }))
  const aPrints = oData.prints
    .filter((oPrint) => !oPrint.projectId && oPrint.status !== 'Fallida' && oPrint.status !== 'Cancelada')
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))
    .map((oPrint) => ({ value: `print:${oPrint.id}`, title: oPrint.title, sSubtitle: `Impresión del ${formatShortDate(oPrint.date)} · ${oPrint.status}`, oThumb: oPrint }))
  return [...aProjects, ...aPrints]
})
const oDuplicatePick = computed(() => aDuplicateItems.value.find((oItem) => oItem.value === sDuplicateKey.value) ?? null)
const openDuplicate = () => {
  sDuplicateKey.value = null
  bDuplicate.value = true
}
async function duplicateFrom() {
  const oData = oDataStore.oData
  const [sKind, sId] = (sDuplicateKey.value ?? '').split(':')
  const oProject = sKind === 'project' ? oData?.projects.find((oCandidate) => oCandidate.id === sId) : undefined
  const oPrint = sKind === 'print' ? oData?.prints.find((oCandidate) => oCandidate.id === sId) : undefined
  const oSource: DuplicateSource | null = oProject ? { sKind: 'project', oProject } : oPrint ? { sKind: 'print', oPrint } : null
  if (!oData || !oSource) return
  bDuplicating.value = true
  try {
    // The new piece takes what it does not have yet: name, picture, link, credits and planned plates
    const oFrom = pieceFrom(oSource, oData.prints)
    const oFilled = { ...oDraft.value } as Record<string, unknown>
    for (const [sKey, oValue] of Object.entries(oFrom)) {
      const oCurrent = oFilled[sKey]
      if (oCurrent === undefined || oCurrent === '' || (Array.isArray(oCurrent) && !oCurrent.length)) oFilled[sKey] = oValue
    }
    oDraft.value = oFilled as ProjectDraft
    const oSaved = await persist()
    if (!oSaved) return
    const { aParts: aCopies, iUnits } = duplicatedParts(oSource, oData.prints, oSaved.id, todayIso())
    if (!aParts.value.length && (Number(oDraft.value.units) || 1) === 1 && iUnits > 1) {
      oDraft.value.units = iUnits
      await persist()
    }
    for (const oCopy of aCopies) await oDataStore.upsert('prints', oCopy)
    bParts.value = true
    bDuplicate.value = false
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bDuplicating.value = false
  }
}

/* ── «Duplicar» this piece: a new piece with every part pending ───────── */
async function duplicateThis() {
  const oData = oDataStore.oData
  const oSource = oData?.projects.find((oProject) => oProject.id === oDraft.value.id)
  if (!oData || !oSource) return
  bDuplicating.value = true
  try {
    // In Proyectos the copy is a project too; the order stays with the original
    const bTracked = isTracked({ ...oSource, saleId: undefined }, oData.prints)
    const { oPiece, aParts: aCopies } = duplicatePiece(oSource, oData.prints, todayIso(), bTracked)
    await oDataStore.upsert('projects', oPiece)
    for (const oCopy of aCopies) await oDataStore.upsert('prints', oCopy)
    oDraft.value = cloneRecord(oPiece)
    oDraft.value.colors ??= []
    bParts.value = true
    sError.value = ''
    bConfirm.value = false
    sDuplicated.value = `Copia creada con ${aCopies.length === 1 ? 'su parte pendiente' : `sus ${aCopies.length} partes pendientes`}, fecha de hoy y las tarifas actuales; esta es la copia.`
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bDuplicating.value = false
  }
}

/* ── Parts from a .3mf ──────────────────────────────────────────────── */
const bPicker = ref(false)
const oModelInput = ref<HTMLInputElement | null>(null)
const oPickedFile = ref<File | null>(null)
const bImporting = ref(false)
// The picker says which part holds each plate, by number and by name
const aTakenPlates = computed(() => aParts.value.map((oPart) => ({ iIndex: oPart.plateIndex ?? 0, sTitle: oPart.title })))

/* ── Same file again: re-import instead of adding the plates twice ──── */
const bReimport = ref(false)
const oReimportFile = ref<File | null>(null)
const oReimportInput = ref<HTMLInputElement | null>(null)
const bCanReimport = computed(() => !!oDraft.value.id && !!(oDraft.value.plates?.length || oDraft.value.sourceFile))
const oStoredProject = computed(() => oDataStore.oData?.projects.find((oProject) => oProject.id === oDraft.value.id) ?? null)

const openReimport = (oFile: File | null) => {
  oReimportFile.value = oFile
  bReimport.value = true
}
const onReimportInput = (oEvent: Event) => {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  ;(oEvent.target as HTMLInputElement).value = ''
  if (oFile) openReimport(oFile)
}
/* The editor reflects what the re-import stored */
const onReimported = () => {
  const oStored = oStoredProject.value
  if (oStored) oDraft.value = { ...oDraft.value, plates: oStored.plates, sourceFile: oStored.sourceFile, slicerVersion: oStored.slicerVersion, slicedForPrinter: oStored.slicedForPrinter, updatedAt: oStored.updatedAt }
}

/* «Datos del .3mf»: only the model information, without adding parts */
const oInfoInput = ref<HTMLInputElement | null>(null)
const bReadingInfo = ref(false)
const sInfoNote = ref('')
async function onInfoInput(oEvent: Event) {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  ;(oEvent.target as HTMLInputElement).value = ''
  if (!oFile) return
  bReadingInfo.value = true
  sInfoNote.value = ''
  try {
    const oRead = await readThreeMf(oFile)
    const aFilled = applyModelInfo(oRead, true)
    if (!oDraft.value.photo && !sFallbackPhoto.value && oRead.aPlates[0]?.oImage) {
      oDraft.value.photo = await savePhoto(oRead.aPlates[0].oImage)
      aFilled.push('imagen')
    }
    const sMissing = !oRead.sModelUrl && !oDraft.value.modelUrl?.trim() ? ' No trae enlace al modelo: hay que pegarlo a mano.' : ''
    const sUnsliced = isUnsliced(oRead) ? ` ${UNSLICED_NOTICE}` : ''
    sInfoNote.value =
      (aFilled.length
        ? `Del .3mf: ${aFilled.join(', ')}.${sMissing}`
        : 'El .3mf no trae autor, licencia ni enlace (MakerWorld los escribe en los proyectos que se descargan de allí).') + sUnsliced
  } catch (oError) {
    sInfoNote.value = oError instanceof Error ? oError.message : 'No se ha podido leer el .3mf.'
  } finally {
    bReadingInfo.value = false
  }
}

/** «Añadir partes»: a part per plate of the .3mf, and nothing else. Comparing with
    what is already here is «Actualizar desde .3mf», which is asked for on purpose. */
const onModelInput = (oEvent: Event) => {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  ;(oEvent.target as HTMLInputElement).value = ''
  if (!oFile) return
  oPickedFile.value = oFile
  bPicker.value = true
}

/* What a .3mf says about the model: name, author, licence and link (MakerWorld writes them) */
function applyModelInfo(oFile: ThreeMfFile, bReplace: boolean): string[] {
  const aFilled: string[] = []
  if (oFile.sTitle && !oDraft.value.name.trim()) oDraft.value.name = oFile.sTitle
  if (oFile.sDesigner && (bReplace || !oDraft.value.designer?.trim())) {
    oDraft.value.designer = oFile.sDesigner
    aFilled.push('autor')
  }
  if (oFile.sLicense && (bReplace || !oDraft.value.license?.trim())) {
    oDraft.value.license = normalizeLicense(oFile.sLicense) ?? oFile.sLicense
    oDraft.value.commercialUse = licenseAllowsSelling(oDraft.value.license)
    aFilled.push('licencia')
  }
  if (oFile.sModelUrl && !oDraft.value.modelUrl?.trim()) {
    oDraft.value.modelUrl = oFile.sModelUrl
    aFilled.push('enlace del modelo')
  }
  return aFilled
}

async function addPlates(aPlates: ThreeMfPlate[], oFile: ThreeMfFile) {
  applyModelInfo(oFile, false)
  sInfoNote.value = [
    !oFile.sModelUrl && !oDraft.value.modelUrl?.trim() ? 'El .3mf no trae enlace al modelo: hay que pegarlo a mano.' : '',
    isUnsliced(oFile) ? UNSLICED_NOTICE : '',
  ]
    .filter(Boolean)
    .join(' ')
  if (!oDraft.value.name.trim()) oDraft.value.name = oFile.sFileName.replace(/(\.gcode)?\.3mf$/i, '').replace(/[_-]+/g, ' ').trim()
  oDraft.value.sourceFile = oFile.sFileName
  if (oFile.sSlicerVersion) oDraft.value.slicerVersion = oFile.sSlicerVersion
  if (oFile.sPrinterModel) oDraft.value.slicedForPrinter = printerName(oFile.sPrinterModel)
  // Keep what the .3mf says about each plate: time and grams per filament
  const mPlates = new Map((oDraft.value.plates ?? []).map((oPlate) => [oPlate.index, oPlate]))
  for (const oPlate of aPlates) mPlates.set(oPlate.index, toPlate(oPlate))
  oDraft.value.plates = [...mPlates.values()].sort((oLeft, oRight) => oLeft.index - oRight.index)
  const oProject = await persist()
  if (!oProject) return
  bImporting.value = true
  try {
    for (const oPlate of aPlates) {
      const sPhoto = oPlate.oImage ? await savePhoto(oPlate.oImage) : undefined
      await oDataStore.upsert(
        'prints',
        createRecord<Print>({
          title: oPlate.name || `Placa ${oPlate.index}`,
          date: todayIso(),
          status: 'Pendiente',
          units: 1,
          minutes: oPlate.iPredictedMinutes ?? 0,
          // Spools proposed from the sliced colours; stock is only taken once the part starts
          usage: usageFromSlice(oPlate.aFilaments, oDataStore.oData?.filaments ?? []),
          ...(plateSplit(oPlate) ?? {}),
          projectId: oProject.id,
          plateIndex: oPlate.index,
          modelUrl: oProject.modelUrl,
          ...(sPhoto ? { photo: sPhoto } : {}),
          notes: oPlate.objects.length ? `Objetos: ${oPlate.objects.join(', ')}` : undefined,
        }),
      )
    }
    bParts.value = true
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bImporting.value = false
  }
}

/* ── One part updated from a .3mf: the chosen plate takes its place ──── */
const bSwap = ref(false)
const oPartToSwap = ref<Print | null>(null)
const sSwapNote = ref('')
const openSwap = (oSelected: Print) => {
  oPartToSwap.value = oSelected
  sSwapNote.value = ''
  bSwap.value = true
}
const plateTitleOf = (iIndex: number, sName: string) => sName || `Placa ${iIndex}`

/**
 * The plate replaces the part: picture, plate number and, while nothing has been
 * printed from it, time, grams and spools. A part that is already printed, running
 * or failed keeps what it recorded, as re-importing the whole file does.
 */
async function swapPlate(aPlates: ThreeMfPlate[], oFile: ThreeMfFile) {
  const oSelected = oPartToSwap.value
  const oPlate = aPlates[0]
  if (!oSelected || !oPlate) return
  bImporting.value = true
  try {
    const bOpenPart = oSelected.status === 'Pendiente'
    const oOldPlate = (oDraft.value.plates ?? []).find((oCandidate) => oCandidate.index === oSelected.plateIndex)
    // A title written by hand stays; the one the plate gave follows the new plate
    const bPlateTitle = !oSelected.title.trim() || oSelected.title === plateTitleOf(oSelected.plateIndex ?? 0, oOldPlate?.name ?? '') || oSelected.title === `Placa ${oSelected.plateIndex}`
    const sPhoto = oPlate.oImage ? await savePhoto(oPlate.oImage) : oSelected.photo
    const { modelG: _fModel, purgeG: _fPurge, ...oWithoutSplit } = oSelected
    const oPart: Print = {
      ...(bOpenPart ? (oWithoutSplit as Print) : oSelected),
      title: bPlateTitle ? plateTitleOf(oPlate.index, oPlate.name) : oSelected.title,
      plateIndex: oPlate.index,
      ...(sPhoto ? { photo: sPhoto } : {}),
      ...(bOpenPart
        ? {
            minutes: oPlate.iPredictedMinutes ?? oSelected.minutes,
            usage: usageFromSlice(oPlate.aFilaments, oDataStore.oData?.filaments ?? []),
            ...(plateSplit(oPlate) ?? {}),
            // Only the object list the importer writes is replaced; notes written by hand stay
            notes: !oSelected.notes || oSelected.notes.startsWith('Objetos: ') ? (oPlate.objects.length ? `Objetos: ${oPlate.objects.join(', ')}` : undefined) : oSelected.notes,
          }
        : {}),
    }
    await oDataStore.upsert('prints', touch(oPart))
    // The piece keeps the plan of the new plate; the old number goes if no other part uses it
    const mPlates = new Map((oDraft.value.plates ?? []).map((oCandidate) => [oCandidate.index, oCandidate]))
    const iOld = oSelected.plateIndex
    if (iOld && iOld !== oPlate.index && !aParts.value.some((oCandidate) => oCandidate.id !== oSelected.id && oCandidate.plateIndex === iOld)) mPlates.delete(iOld)
    mPlates.set(oPlate.index, toPlate(oPlate))
    oDraft.value.plates = [...mPlates.values()].sort((oLeft, oRight) => oLeft.index - oRight.index)
    if (!oDraft.value.sourceFile) oDraft.value.sourceFile = oFile.sFileName
    await persist()
    sSwapNote.value = bOpenPart ? '' : `«${oPart.title}» usa la placa ${oPlate.index} de ${oFile.sFileName}; el tiempo y los gramos registrados se mantienen.`
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bImporting.value = false
  }
}

/* ── Removing ───────────────────────────────────────────────────────── */
/* Ungroup: the parts stay as separate prints. Delete everything: the piece and
   its prints (their grams go back to the spools); sales keep their figures. */
const ungroup = async () => {
  const sId = oDraft.value.id
  if (!sId) return
  for (const oSelected of aParts.value) await detach(oSelected)
  await oDataStore.remove('projects', sId)
  bOpen.value = false
}
const deleteAll = async () => {
  const sId = oDraft.value.id
  if (!sId) return
  for (const oSelected of aParts.value) await oDataStore.remove('prints', oSelected.id)
  await oDataStore.remove('projects', sId)
  bOpen.value = false
}
const iSalesWithIt = computed(() => {
  const sId = oDraft.value.id
  if (!sId) return 0
  const setParts = new Set(aParts.value.map((oPart) => oPart.id))
  return (oDataStore.oData?.sales ?? []).filter((oSale) => oSale.lines.some((oLine) => oLine.projectId === sId || (!!oLine.printId && setParts.has(oLine.printId)))).length
})

const openModel = () => {
  const sUrl = oDraft.value.modelUrl?.trim()
  if (sUrl) window.open(sUrl, '_blank', 'noopener')
}
const sDuration = (fHours: number) => `${formatNumber(Math.round(fHours * 100) / 100)} h`
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="1240" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <PrintThumb :o-print="{ photo: oDraft.photo || sFallbackPhoto, usage: aAllUsage, title: oDraft.name }" :i-size="56" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ oDraft.id ? 'Impresión por partes' : 'Nueva impresión por partes' }}</div>
          <input v-model="oDraft.name" class="editor__title" placeholder="Nombre de la pieza" aria-label="Nombre de la pieza" />
        </div>
        <div class="editor__status-wrap">
          <v-chip variant="tonal" :color="PRINT_STATUS_COLOR[oSummary.sStatus]">
            <span class="status-dot mr-2" :class="`bg-${PRINT_STATUS_COLOR[oSummary.sStatus]}`" />{{ oSummary.sStatus }}
          </v-chip>
        </div>
        <OrderSelect v-model="sOrder" :o-current="oStoredProject ?? undefined" />
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="pa-0">
        <div class="editor__grid">
          <div class="editor__main">
            <!-- Parts -->
            <section class="form-section">
              <div class="form-section__title flex-wrap">
                <v-icon :icon="mdiPuzzleOutline" size="20" color="primary" />
                <button v-if="aParts.length" type="button" class="parts-toggle" :aria-expanded="bParts" @click="bParts = !bParts">
                  Partes<span class="text-body-2 text-medium-emphasis font-weight-regular ms-2">{{ sProgress }}</span>
                  <v-icon :icon="bParts ? mdiChevronUp : mdiChevronDown" size="20" class="ms-1" />
                </button>
                <template v-else>Partes</template>
                <div v-if="!xs" class="d-flex flex-wrap ga-2 ms-auto">
                  <v-btn v-if="!aParts.length" size="small" variant="text" :prepend-icon="mdiContentCopy" @click="openDuplicate">Duplicar otra</v-btn>
                  <v-btn size="small" variant="text" :prepend-icon="mdiLinkVariantPlus" @click="addExisting">Añadir ya hechas</v-btn>
                  <v-btn v-if="bCanReimport" size="small" variant="text" :prepend-icon="mdiFileSyncOutline" @click="oReimportInput?.click()">Actualizar desde .3mf</v-btn>
                  <v-btn size="small" variant="text" :prepend-icon="mdiPlus" @click="addPart">Parte en blanco</v-btn>
                  <v-btn size="small" variant="tonal" color="primary" :prepend-icon="mdiCubeOutline" :loading="bImporting" @click="oModelInput?.click()">
                    Añadir partes
                  </v-btn>
                </div>
                <v-menu v-else location="bottom end">
                  <template #activator="{ props: oMenuProps }">
                    <v-btn v-bind="oMenuProps" size="small" variant="tonal" color="primary" :prepend-icon="mdiPlus" :loading="bImporting" class="ms-auto">Añadir</v-btn>
                  </template>
                  <v-list density="compact">
                    <v-list-item :prepend-icon="mdiCubeOutline" title="Añadir partes" subtitle="Una por placa del .3mf" @click="oModelInput?.click()" />
                    <v-list-item :prepend-icon="mdiPlus" title="Parte en blanco" @click="addPart" />
                    <v-list-item v-if="!aParts.length" :prepend-icon="mdiContentCopy" title="Duplicar otra pieza" @click="openDuplicate" />
                    <v-list-item v-if="bCanReimport" :prepend-icon="mdiFileSyncOutline" title="Actualizar desde .3mf" @click="oReimportInput?.click()" />
                    <v-list-item :prepend-icon="mdiLinkVariantPlus" title="Impresiones ya hechas" @click="addExisting" />
                  </v-list>
                </v-menu>
              </div>
              <input ref="oModelInput" type="file" accept=".3mf" hidden @change="onModelInput" />
              <input ref="oReimportInput" type="file" accept=".3mf" hidden @change="onReimportInput" />
              <template v-if="bShowParts">
              <div v-for="oSelected in aParts" :key="oSelected.id" class="part" :class="`part--${PRINT_STATUS_COLOR[oSelected.status]}`" role="button" tabindex="0" @click="editPart(oSelected)" @keydown.enter="editPart(oSelected)">
                <span class="part__thumb">
                  <PrintThumb :o-print="oSelected" :i-size="xs ? 48 : 64" b-zoom />
                  <span v-if="oSelected.units > 1" class="part__units" :title="`${oSelected.units} copias de esta parte en la placa`" :aria-label="`${oSelected.units} copias de esta parte en la placa`" role="img">{{ oSelected.units }}</span>
                </span>
                <div class="part__body">
                  <div class="part__title">
                    <span v-if="oSelected.plateIndex" class="part__plate">{{ oSelected.plateIndex }}</span>{{ oSelected.title }}
                  </div>
                  <div class="text-caption text-medium-emphasis text-tabular">
                    {{ formatShortDate(oSelected.date) }}, {{ sDuration(mCosts.get(oSelected.id)?.fHours ?? 0) }},
                    {{ formatNumber(Math.round(mCosts.get(oSelected.id)?.fGrams ?? 0)) }} g<template v-if="oSelected.units > 1">, {{ oSelected.units }} copias en la placa</template>
                  </div>
                </div>
                <v-chip size="small" variant="tonal" :color="PRINT_STATUS_COLOR[oSelected.status]" class="part__status">{{ oSelected.status }}</v-chip>
                <div class="part__cost text-tabular">{{ formatEur(mCosts.get(oSelected.id)?.fTotal ?? 0) }}</div>
                <v-menu location="bottom end">
                  <template #activator="{ props: oMenuProps }">
                    <v-btn v-bind="oMenuProps" :icon="mdiDotsVertical" size="small" variant="text" aria-label="Más acciones" @click.stop @keydown.enter.stop />
                  </template>
                  <v-list density="compact">
                    <v-list-item title="Eliminar la parte" subtitle="Se borra la impresión de la parte" base-color="error" @click="oPartToDelete = oSelected" />
                    <v-list-item title="Actualizar la parte" subtitle="La sustituye una placa de un .3mf" @click="openSwap(oSelected)" />
                    <v-list-item title="Sacar de esta impresión" subtitle="Queda como impresión independiente" @click="detach(oSelected)" />
                  </v-list>
                </v-menu>
              </div>
              <div v-if="aParts.length === 0" class="empty-parts text-body-2 text-medium-emphasis">
                Sin partes. «Añadir partes» crea una parte por placa del .3mf, con su imagen y su tiempo; «Duplicar otra» copia como pendientes las partes de otra pieza o impresión; «Añadir ya hechas» agrupa impresiones ya registradas.
              </div>
              </template>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiTagOutline" size="20" color="primary" />Pieza</div>
              <v-row dense>
                <!-- The mismatch lives in the field: warning colour, message below, wand to fix it -->
                <v-col cols="12" sm="4">
                  <v-text-field
                    v-model.number="oDraft.units"
                    type="number"
                    min="1"
                    label="Piezas completas"
                    :hint="bUnitsMismatch ? `Las placas dan para ${iPiecesFromParts}` : 'Reparten el coste total'"
                    persistent-hint
                    :color="bUnitsMismatch ? 'warning' : undefined"
                    :base-color="bUnitsMismatch ? 'warning' : undefined"
                    :class="{ 'units-field--warn': bUnitsMismatch }"
                  >
                    <template v-if="bUnitsMismatch" #append-inner>
                      <v-btn
                        :icon="mdiAutoFix"
                        size="small"
                        variant="text"
                        color="warning"
                        :aria-label="`Poner ${iPiecesFromParts}`"
                        @mousedown.stop
                        @click.stop="useUnitsFromParts"
                      >
                        <v-icon :icon="mdiAutoFix" />
                        <v-tooltip activator="parent" location="top">Poner {{ iPiecesFromParts }}</v-tooltip>
                      </v-btn>
                    </template>
                  </v-text-field>
                </v-col>
                <v-col cols="12" sm="8">
                  <v-text-field v-model="oDraft.modelUrl" label="Enlace del modelo" type="url">
                    <template v-if="oDraft.modelUrl" #append-inner>
                      <v-btn :icon="mdiOpenInNew" size="small" variant="text" aria-label="Abrir enlace" @mousedown.stop @click.stop="openModel" />
                    </template>
                  </v-text-field>
                </v-col>
                <v-col cols="12" sm="5">
                  <v-text-field v-model="oDraft.designer" label="Diseño de" :readonly="bOwnDesign" hint="Vale para todas las partes" persistent-hint>
                    <template v-if="bOwnDesign" #prepend-inner>
                      <v-icon :icon="mdiStar" color="primary" size="20" role="img" aria-label="Diseño propio" title="Diseño propio" />
                    </template>
                  </v-text-field>
                </v-col>
                <v-col cols="12" sm="7">
                  <v-combobox v-model="oDraft.license" :items="aLicenseNames" label="Licencia" clearable />
                </v-col>
                <v-col cols="12" class="d-flex flex-wrap align-center ga-2 pt-0">
                  <v-btn size="small" variant="tonal" :prepend-icon="mdiCubeOutline" :loading="bReadingInfo" @click="oInfoInput?.click()">Datos del .3mf</v-btn>
                  <span class="text-caption text-medium-emphasis" role="status">{{ sInfoNote || 'Autor, licencia y enlace desde el fichero del modelo, sin añadir partes.' }}</span>
                  <input ref="oInfoInput" type="file" accept=".3mf" hidden @change="onInfoInput" />
                </v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiNoteTextOutline" size="20" color="primary" />Notas</div>
              <v-textarea v-model="oDraft.notes" label="Notas" rows="3" auto-grow />
            </section>
            <v-alert v-if="sError" type="error" variant="tonal" density="compact">{{ sError }}</v-alert>
          </div>

          <aside class="editor__side">
            <div class="editor__sticky">
              <PhotoField
                v-model="oDraft.photo"
                :s-title="oDraft.name"
                :a-usage="aAllUsage"
                :s-fallback="sFallbackPhoto"
                :i-size="smAndDown ? 180 : 300"
                :i-height="smAndDown ? 120 : 170"
              />
              <div v-if="!oDraft.photo && sFallbackPhoto" class="text-caption text-medium-emphasis mt-2">Sin imagen propia: se muestra la de la primera parte.</div>

              <div class="mt-5 text-tabular">
                <div class="text-body-2 text-medium-emphasis">Coste total</div>
                <div class="cost__total">{{ formatEur(oSummary.fTotal) }}</div>
                <div class="text-body-2">{{ formatEur(oSummary.fPerUnit) }} por pieza completa</div>
                <div v-if="aCostParts.length" class="cost__bar mt-4">
                  <div v-for="oPart in aCostParts" :key="oPart.sLabel" :class="`bg-${oPart.sColor}`" :style="{ width: `${oPart.fShare}%` }" />
                </div>
                <div class="mt-3">
                  <div v-for="oPart in aCostParts" :key="oPart.sLabel" class="cost__line">
                    <span class="status-dot mr-2" :class="`bg-${oPart.sColor}`" />
                    <span class="flex-grow-1">{{ oPart.sLabel }}</span>
                    <span>{{ formatEur(oPart.fValue) }}</span>
                  </div>
                </div>
                <v-divider class="my-3" />
                <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Horas de máquina</span><span>{{ sDuration(oSummary.fHours) }}</span></div>
                <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Filamento gastado</span><span>{{ formatNumber(Math.round(oSummary.fGrams * 100) / 100) }} g</span></div>
                <div class="cost__line"><span class="flex-grow-1 text-medium-emphasis">Partes</span><span>{{ aParts.length }}</span></div>
                <div v-if="oSummary.fLost > 0" class="cost__line text-error">
                  <span class="flex-grow-1">Perdido en intentos fallidos</span><span>{{ formatEur(oSummary.fLost) }}</span>
                </div>
                <div v-if="oDraft.sourceFile" class="text-caption text-medium-emphasis mt-3">
                  Placas de {{ oDraft.sourceFile }}<template v-if="oDraft.slicedForPrinter">, laminado para la {{ oDraft.slicedForPrinter }}</template>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </v-card-text>

      <v-divider />
      <v-alert v-if="sDuplicated" type="success" variant="tonal" density="compact" class="mx-4 mt-3 mb-0" role="status">{{ sDuplicated }}</v-alert>
      <v-alert v-if="sSwapNote" type="info" variant="tonal" density="compact" class="mx-4 mt-3 mb-0" role="status">{{ sSwapNote }}</v-alert>
      <v-alert v-if="bConfirm && aParts.length" type="warning" variant="tonal" density="compact" class="mx-4 mt-3 mb-0" role="status">
        <strong>Desagrupar</strong>: las {{ aParts.length === 1 ? 'parte queda' : `${aParts.length} partes quedan` }} como impresiones sueltas.
        <strong>Borrar todo</strong>: se eliminan la pieza y {{ aParts.length === 1 ? 'su impresión' : `sus ${aParts.length} impresiones` }}; sus gramos vuelven a las bobinas.{{ iSalesWithIt ? ` ${iSalesWithIt === 1 ? 'Una venta la incluye y conserva' : `${iSalesWithIt} ventas la incluyen y conservan`} sus importes.` : '' }}
      </v-alert>
      <v-card-actions class="editor__actions ga-2">
        <template v-if="oDraft.id">
          <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Eliminar</v-btn>
          <template v-else-if="aParts.length">
            <v-btn variant="tonal" @click="ungroup">Desagrupar</v-btn>
            <v-btn color="error" variant="flat" @click="deleteAll">Borrar todo</v-btn>
          </template>
          <v-btn v-else color="error" variant="flat" @click="deleteAll">Confirmar eliminación</v-btn>
          <template v-if="aParts.length && !bConfirm">
            <v-btn v-if="xs" :icon="mdiContentCopy" variant="text" aria-label="Duplicar" title="Duplicar como pendiente" :loading="bDuplicating" @click="duplicateThis" />
            <v-btn v-else :prepend-icon="mdiContentCopy" variant="text" title="Duplicar como pendiente" :loading="bDuplicating" @click="duplicateThis">Duplicar</v-btn>
          </template>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" min-width="120" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>

    <PrintDialog v-model="bPartDialog" :o-print="oPart" :o-defaults="oPartDefaults" />
    <v-dialog :model-value="!!oPartToDelete" max-width="460" @update:model-value="oPartToDelete = null">
      <v-card>
        <v-card-item :prepend-icon="mdiDelete" title="Eliminar la parte" />
        <v-card-text class="text-body-2">
          Se elimina «{{ oPartToDelete?.title }}» de esta pieza y sus gramos vuelven a las bobinas. La pieza y el resto de partes
          se quedan como están.
          <div v-if="iSalesWithPart" class="mt-2">
            {{ iSalesWithPart === 1 ? 'Una venta la incluye y conserva' : `${iSalesWithPart} ventas la incluyen y conservan` }} sus importes.
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="oPartToDelete = null">Cancelar</v-btn>
          <v-btn color="error" variant="flat" :loading="bDeletingPart" @click="deletePart">Eliminar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <v-dialog v-model="bDuplicate" max-width="560" :fullscreen="xs">
      <v-card>
        <v-card-item title="Duplicar otra pieza o impresión">
          <template #append><v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bDuplicate = false" /></template>
        </v-card-item>
        <v-card-text>
          <v-autocomplete v-model="sDuplicateKey" :items="aDuplicateItems" label="Pieza o impresión" auto-select-first hide-details autofocus>
            <template #item="{ props: oItemProps, item }">
              <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle">
                <template #prepend><PrintThumb :o-print="item.oThumb" :i-size="40" class="mr-3" /></template>
              </v-list-item>
            </template>
            <template #prepend-inner>
              <PrintThumb v-if="oDuplicatePick" :o-print="oDuplicatePick.oThumb" :i-size="28" class="mr-1" />
            </template>
          </v-autocomplete>
          <div class="text-caption text-medium-emphasis mt-2">
            Sus partes se copian como pendientes, con tiempo, gramos, bobinas propuestas e imagen de cada placa (una por parte, del último intento que no falló). Lo ya impreso se queda en la original.
          </div>
        </v-card-text>
        <v-card-actions class="px-4 pb-3">
          <v-spacer />
          <v-btn variant="text" @click="bDuplicate = false">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" :prepend-icon="mdiContentCopy" :disabled="!sDuplicateKey" :loading="bDuplicating" @click="duplicateFrom">Duplicar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <GroupPrintsDialog v-model="bGroup" :o-project="oGroupTarget" />
    <PlatePickerDialog v-model="bPicker" b-multiple :o-initial-file="oPickedFile" :a-taken-plates="aTakenPlates" @picked="addPlates" />
    <PlatePickerDialog v-model="bSwap" s-purpose="swap" :s-subject="oPartToSwap?.title ?? ''" @picked="swapPlate" />
    <ReimportDialog v-model="bReimport" :o-project="oStoredProject" :o-initial-file="oReimportFile" @done="onReimported" />
  </v-dialog>
</template>

<style scoped>
/* The «Partes» heading is the fold toggle: name, progress and chevron in one */
.parts-toggle {
  display: inline-flex;
  align-items: center;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
  border-radius: 6px;
}
.parts-toggle:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 3px;
}
.units-field--warn :deep(.v-messages) {
  color: rgb(var(--v-theme-warning));
  opacity: 1;
}
.editor__status-wrap {
  flex: none;
}
.part {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 8px 8px 10px;
  margin-top: 8px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
  cursor: pointer;
}
/* Pieces on the plate: a solid circle on the corner of the picture */
.part__thumb {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
}
.part__units {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 22px;
  height: 22px;
  padding: 0 5px;
  display: grid;
  place-items: center;
  border-radius: 11px;
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 1;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  box-shadow: 0 0 0 2px rgb(var(--v-theme-surface));
}
.part:hover,
.part:focus-visible {
  border-color: rgba(var(--v-theme-primary), 0.7);
  outline: none;
}
.part--error {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-error));
  background: rgba(var(--v-theme-error), 0.06);
}
.part--warning {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-warning));
}
.part--info {
  box-shadow: inset 3px 0 0 rgb(var(--v-theme-info));
}
.part__body {
  flex: 1 1 auto;
  min-width: 0;
}
.part__title {
  font-weight: 600;
  line-height: 1.3;
}
.part__plate {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  margin-right: 8px;
  border-radius: 6px;
  font-size: 0.75rem;
  background: rgba(var(--v-theme-primary), 0.16);
  color: rgb(var(--v-theme-primary));
}
.part__cost {
  font-weight: 600;
  min-width: 64px;
  text-align: right;
}
.empty-parts {
  padding: 16px;
  border: 1px dashed rgba(var(--v-border-color), 0.3);
  border-radius: 12px;
}
@media (max-width: 599px) {
  .part {
    flex-wrap: wrap;
    gap: 10px;
  }
  .part__body {
    flex-basis: calc(100% - 110px);
  }
  .part__status {
    margin-left: 58px;
  }
  .part__cost {
    margin-left: auto;
  }
}
@media (max-width: 959px) {
  .editor__status-wrap {
    order: 3;
    flex-basis: 100%;
  }
}
</style>
