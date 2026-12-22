<script setup lang="ts">
import { useOpenGuard } from '../composables/useOpenGuard'
/* Editor of a gallery card: what it shows (title, description, photos), whose
   design it is and under which licence, and whether it is published. On the
   right, the card as the public will see it: costs never appear there. */
import { mdiCashRegister, mdiClose, mdiDelete, mdiEyeOutline, mdiImagePlus, mdiLinkVariant, mdiOpenInNew, mdiStar, mdiStarOutline, mdiTextBoxOutline, mdiTrashCanOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import PrintThumb from './PrintThumb.vue'
import { useLookups } from '../composables/useLookups'
import { GALLERY_STATUS_COLOR, GALLERY_STATUS_TEXT, galleryStatus, knownCredits, LICENSES, licenseAllowsSelling, normalizeLicense, publicEntry, publicHash, slugify } from '../domain/gallery'
import { useOwnDesign } from '../composables/useOwnDesign'
import { cloneRecord, createRecord, touch } from '../domain/records'
import { todayIso } from '../domain/calc'
import { failureRate, pricingOf } from '../domain/pricing'
import { entryPrices } from '../domain/shopCatalog'
import type { GalleryEntry, Print, Project } from '../domain/types'
import { readThreeMf } from '../lib/threemf'
import { formatEur, formatShortDate } from '../lib/format'
import { savePhoto, usePhotoSrc } from '../lib/photos'
import { formatCode } from '../domain/shop'
import { useDataStore } from '../stores/data'
import GalleryPhoto from './GalleryPhoto.vue'

const bOpen = defineModel<boolean>({ required: true })
const bOpenGuard = useOpenGuard(bOpen)
const oProps = defineProps<{ oEntry: GalleryEntry | null; oDefaults?: Partial<GalleryEntry> }>()

const oDataStore = useDataStore()
const { mFilaments, mCosts } = useLookups()
const { smAndDown } = useDisplay()

type Draft = Omit<GalleryEntry, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<GalleryEntry, 'id' | 'createdAt' | 'updatedAt'>>
const emptyEntry = (): Draft => ({ title: '', photos: [], showPrintTime: true, published: false, ...oProps.oDefaults })
const oDraft = ref<Draft>(emptyEntry())
const sError = ref('')
const bConfirm = ref(false)
const bBusy = ref(false)
const bDragging = ref(false)
const oInput = ref<HTMLInputElement | null>(null)


/* ── What it is: a print or a piece in parts ────────────────────────── */
const aSources = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const aProjects = oData.projects.map((oProject) => ({ value: oProject.id, title: oProject.name, sSubtitle: 'Impresión por partes' }))
  const aPrints = oData.prints
    .filter((oPrint) => !oPrint.projectId && oPrint.status === 'OK')
    .sort((oLeft, oRight) => oRight.date.localeCompare(oLeft.date))
    .map((oPrint) => ({ value: oPrint.id, title: oPrint.title, sSubtitle: `Impresión del ${formatShortDate(oPrint.date)}` }))
  return [...aProjects, ...aPrints]
})
const sSource = computed({
  get: () => oDraft.value.projectId ?? oDraft.value.printId ?? null,
  set: (sId: string | null) => {
    delete oDraft.value.printId
    delete oDraft.value.projectId
    if (sId) fillFromSource(sId)
  },
})

/** Links the source and fills what is still empty from it. */
function fillFromSource(sId: string) {
  const oData = oDataStore.oData
  if (!oData) return
  const oProject = oData.projects.find((oCandidate) => oCandidate.id === sId)
  const oPrint = oProject ? undefined : oData.prints.find((oCandidate) => oCandidate.id === sId)
  if (!oProject && !oPrint) return
  if (oProject) oDraft.value.projectId = sId
  else oDraft.value.printId = sId
  const oDraftValue = oDraft.value
  if (!oDraftValue.title.trim()) oDraftValue.title = oProject?.name ?? oPrint!.title
  const sUrl = oProject?.modelUrl ?? oPrint?.modelUrl
  if (!oDraftValue.creditUrl && sUrl) oDraftValue.creditUrl = sUrl.split('#')[0]
  // Author and licence: from the print or piece, or from anything else with the same model link
  const oCredits = knownCredits(oProject ?? oPrint!, oData)
  if (oCredits.designer && !oDraftValue.designer) oDraftValue.designer = oCredits.designer
  if (oCredits.license && !oDraftValue.license) oDraftValue.license = oCredits.license
  if (oDraftValue.commercialUse === undefined && oProject?.commercialUse !== undefined) oDraftValue.commercialUse = oProject.commercialUse
  if (oDraftValue.photos.length === 0 && sSourcePhoto.value) oDraftValue.photos.push(sSourcePhoto.value)
}

/** Picture of the source: its own, or the first part with one. */
const sSourcePhoto = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return undefined
  if (oDraft.value.projectId) {
    const oProject = oData.projects.find((oCandidate) => oCandidate.id === oDraft.value.projectId)
    return oProject?.photo ?? oData.prints.find((oPrint) => oPrint.projectId === oDraft.value.projectId && oPrint.photo)?.photo
  }
  return oData.prints.find((oPrint) => oPrint.id === oDraft.value.printId)?.photo
})

/* ── Photos ─────────────────────────────────────────────────────────── */
async function addFiles(aFiles: File[]) {
  const aImages = aFiles.filter((oFile) => oFile.type.startsWith('image/'))
  if (aImages.length === 0) return void (sError.value = 'Solo se admiten imágenes.')
  bBusy.value = true
  sError.value = ''
  try {
    const aSaved: string[] = []
    for (const oFile of aImages) aSaved.push(await savePhoto(oFile))
    // Own photos go before a web image used as cover (usually the designer's render)
    const aPhotos = oDraft.value.photos
    const iFirstOwn = aPhotos.findIndex((sPhoto) => !/^https?:/i.test(sPhoto))
    if (aPhotos.length && iFirstOwn !== 0) aPhotos.splice(iFirstOwn < 0 ? 0 : iFirstOwn, 0, ...aSaved)
    else aPhotos.push(...aSaved)
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bBusy.value = false
  }
}
const onInput = (oEvent: Event) => {
  const aFiles = [...((oEvent.target as HTMLInputElement).files ?? [])]
  ;(oEvent.target as HTMLInputElement).value = ''
  void addFiles(aFiles)
}
const onDrop = (oEvent: DragEvent) => {
  bDragging.value = false
  void addFiles([...(oEvent.dataTransfer?.files ?? [])])
}
const makeCover = (iIndex: number) => {
  const [sPhoto] = oDraft.value.photos.splice(iIndex, 1)
  oDraft.value.photos.unshift(sPhoto)
}
const removePhoto = (iIndex: number) => oDraft.value.photos.splice(iIndex, 1)
const bSourcePhotoMissing = computed(() => !!sSourcePhoto.value && !oDraft.value.photos.includes(sSourcePhoto.value))

/* ── Licence ────────────────────────────────────────────────────────── */
const aLicenses = LICENSES.map((oLicense) => oLicense.sName)
const { bOwnDesign } = useOwnDesign(() => oDraft.value)
watch(
  () => oDraft.value.license,
  (sLicense, sOld) => {
    if (sLicense === sOld) return
    const bAllowed = licenseAllowsSelling(sLicense ?? undefined)
    if (bAllowed !== undefined) oDraft.value.commercialUse = bAllowed
  },
)

/* Author and licence from the model's .3mf (MakerWorld writes them in it) */
const oCreditsInput = ref<HTMLInputElement | null>(null)
const bReadingCredits = ref(false)
const sCreditsNote = ref('')
async function onCreditsFile(oEvent: Event) {
  const oFile = (oEvent.target as HTMLInputElement).files?.[0]
  ;(oEvent.target as HTMLInputElement).value = ''
  if (!oFile) return
  bReadingCredits.value = true
  sCreditsNote.value = ''
  try {
    const oRead = await readThreeMf(oFile)
    if (oRead.sDesigner) oDraft.value.designer = oRead.sDesigner
    if (oRead.sLicense) oDraft.value.license = normalizeLicense(oRead.sLicense)
    sCreditsNote.value = oRead.sDesigner || oRead.sLicense ? '' : 'El fichero no trae autor ni licencia.'
  } catch (oError) {
    sCreditsNote.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bReadingCredits.value = false
  }
}

/* ── Public preview ─────────────────────────────────────────────────── */
const sSlug = computed(() => oDraft.value.slug ?? slugify(oDraft.value.title || 'ficha'))
const oPublic = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  const oNow = new Date().toISOString()
  return publicEntry({ ...oDraft.value, id: oDraft.value.id ?? '', createdAt: oDraft.value.createdAt ?? oNow, updatedAt: oNow } as GalleryEntry, oData, mFilaments.value, sSlug.value)
})
const sStatus = computed(() => (oPublic.value ? galleryStatus(oDraft.value, publicHash(oPublic.value)) : 'draft'))
const sCoverSrc = usePhotoSrc(() => oDraft.value.photos[0])
const sMinutes = (iMinutes: number) => (iMinutes >= 60 ? `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min` : `${iMinutes} min`)

/* ── Saving ─────────────────────────────────────────────────────────── */
function sanitize(oEntry: Draft): Draft {
  const oClean: Draft = { ...oEntry, title: oEntry.title.trim(), photos: oEntry.photos.filter(Boolean) }
  for (const sKey of ['description', 'designer', 'creditUrl', 'license'] as const) {
    const sValue = oClean[sKey]?.trim()
    if (sValue) oClean[sKey] = sValue
    else delete oClean[sKey]
  }
  if (!oClean.quoteId) delete oClean.quoteId
  if (oClean.forSale !== false) delete oClean.forSale
  if (!oClean.unavailable) delete oClean.unavailable
  return oClean
}
/* ── Sale in the shop ──────────────────────────────────────────────── */
const bForSale = computed({ get: () => oDraft.value.forSale !== false, set: (bValue: boolean) => (oDraft.value.forSale = bValue) })
const oRules = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))
const aQuoteItems = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  const bSame = (oQuote: (typeof oData.quotes)[number]) =>
    (oDraft.value.projectId && oQuote.projectId === oDraft.value.projectId) || (oDraft.value.printId && oQuote.printId === oDraft.value.printId)
  return [
    { title: 'Según las reglas, con el coste real', value: null as string | null },
    ...[...oData.quotes]
      .sort((oLeft, oRight) => Number(bSame(oRight)) - Number(bSame(oLeft)) || oRight.date.localeCompare(oLeft.date))
      .map((oQuote) => ({ title: `Presupuesto «${oQuote.title}» del ${formatShortDate(oQuote.date)}`, value: oQuote.id as string | null })),
  ]
})
const aShopPrices = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return null
  const oEntry = { ...oDraft.value, id: oDraft.value.id ?? 'nueva', createdAt: '', updatedAt: '' } as GalleryEntry
  const oPrices = entryPrices(oEntry, oData, mCosts.value, oRules.value, failureRate(oData.prints, mCosts.value, todayIso(), oRules.value.failureWindowDays).fRate)
  return oPrices ? oRules.value.circles.map((oCircle) => ({ sTier: oCircle.publicName, fPrice: oPrices[oCircle.key] ?? 0 })) : null
})

async function save() {
  const oClean = sanitize(oDraft.value)
  if (!oClean.title) return void (sError.value = 'Falta el título.')
  if (oClean.published && oClean.photos.length === 0) return void (sError.value = 'Una ficha publicada necesita al menos una foto.')
  const oRecord = oClean.id ? touch(oClean as GalleryEntry) : createRecord<GalleryEntry>(oClean)
  await oDataStore.upsert('gallery', oRecord)
  await rememberCredits(oClean)
  bOpen.value = false
}
/** The linked print or piece keeps author and licence it did not have, for the next card or sale. */
async function rememberCredits(oEntry: Draft) {
  const oData = oDataStore.oData
  if (!oData || (!oEntry.designer && !oEntry.license)) return
  const oProject = oEntry.projectId ? oData.projects.find((oCandidate) => oCandidate.id === oEntry.projectId) : undefined
  const oPrint = !oProject && oEntry.printId ? oData.prints.find((oCandidate) => oCandidate.id === oEntry.printId) : undefined
  const oTarget = oProject ?? oPrint
  if (!oTarget) return
  const oPatch: { designer?: string; license?: string } = {}
  if (oEntry.designer && !oTarget.designer) oPatch.designer = oEntry.designer
  if (oEntry.license && !oTarget.license) oPatch.license = oEntry.license
  if (!oPatch.designer && !oPatch.license) return
  if (oProject) await oDataStore.upsert('projects', touch<Project>({ ...oProject, ...oPatch }))
  else await oDataStore.upsert('prints', touch<Print>({ ...oPrint!, ...oPatch }))
}

async function remove() {
  if (!oDraft.value.id) return
  await oDataStore.remove('gallery', oDraft.value.id)
  bOpen.value = false
}
// Immediate: the dialog can be created already open (Galería opened with ?ficha= or ?nueva=)
watch(
  bOpen,
  (bIsOpen) => {
    if (!bIsOpen) return
    oDraft.value = oProps.oEntry ? cloneRecord(oProps.oEntry) : emptyEntry()
    sError.value = ''
    bConfirm.value = false
    const sSourceId = oProps.oEntry ? undefined : (oDraft.value.projectId ?? oDraft.value.printId)
    if (sSourceId) fillFromSource(sSourceId)
  },
  { immediate: true },
)

const openCredit = () => oDraft.value.creditUrl && window.open(oDraft.value.creditUrl, '_blank', 'noopener')
</script>

<template>
  <v-dialog v-model="bOpen" :persistent="bOpenGuard" max-width="1240" :fullscreen="smAndDown" scrollable>
    <v-card class="editor">
      <div class="editor__head">
        <PrintThumb :o-print="{ photo: oDraft.photos[0], usage: [], title: oDraft.title }" :i-size="56" />
        <div class="editor__name">
          <div class="text-caption text-medium-emphasis">{{ oDraft.id ? 'Ficha de galería' : 'Nueva ficha de galería' }}</div>
          <input v-model="oDraft.title" class="editor__title" placeholder="Título de la ficha" aria-label="Título de la ficha" />
        </div>
        <v-chip variant="tonal" :color="GALLERY_STATUS_COLOR[sStatus]" class="flex-none">{{ GALLERY_STATUS_TEXT[sStatus] }}</v-chip>
        <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" class="editor__close" @click="bOpen = false" />
      </div>
      <v-divider />

      <v-card-text class="pa-0">
        <div class="editor__grid">
          <div class="editor__main">
            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiTextBoxOutline" size="20" color="primary" />Qué es</div>
              <v-row dense>
                <v-col cols="12">
                  <v-autocomplete v-model="sSource" :items="aSources" label="Impresión o pieza" clearable hint="Materiales, colores y tiempo salen de aquí" persistent-hint>
                    <template #item="{ props: oItemProps, item }">
                      <v-list-item v-bind="oItemProps" :subtitle="item.sSubtitle" />
                    </template>
                  </v-autocomplete>
                </v-col>
                <v-col cols="12">
                  <v-textarea v-model="oDraft.description" label="Descripción" rows="3" auto-grow hint="Texto público de la ficha" persistent-hint />
                </v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title flex-wrap">
                <v-icon :icon="mdiImagePlus" size="20" color="primary" />Fotos
                <span class="text-body-2 text-medium-emphasis font-weight-regular">La primera es la portada</span>
                <v-btn v-if="bSourcePhotoMissing" size="small" variant="text" class="ms-auto" @click="oDraft.photos.push(sSourcePhoto!)">Añadir la imagen de la impresión</v-btn>
              </div>
              <div class="photos" :class="{ 'photos--active': bDragging }" @dragover.prevent="bDragging = true" @dragleave="bDragging = false" @drop.prevent="onDrop">
                <div v-for="(sPhoto, iIndex) in oDraft.photos" :key="`${sPhoto}-${iIndex}`" class="photos__item">
                  <GalleryPhoto :s-photo="sPhoto" :s-alt="`Foto ${iIndex + 1}`" />
                  <span v-if="iIndex === 0" class="photos__badge">Portada</span>
                  <div class="photos__tools">
                    <v-btn v-if="iIndex > 0" :icon="mdiStarOutline" size="x-small" variant="flat" aria-label="Usar como portada" title="Usar como portada" @click="makeCover(iIndex)" />
                    <v-btn :icon="mdiTrashCanOutline" size="x-small" variant="flat" aria-label="Quitar foto" title="Quitar foto" @click="removePhoto(iIndex)" />
                  </div>
                  <span v-if="/^https?:/i.test(sPhoto)" class="photos__external">Enlace externo</span>
                </div>
                <button type="button" class="photos__add" @click="oInput?.click()">
                  <v-progress-circular v-if="bBusy" indeterminate color="primary" size="24" />
                  <v-icon v-else :icon="mdiImagePlus" size="28" color="primary" />
                  <span>Subir o arrastrar fotos</span>
                </button>
              </div>
              <input ref="oInput" type="file" accept="image/*" multiple hidden @change="onInput" />
            </section>

            <section class="form-section">
              <div class="form-section__title flex-wrap">
                <v-icon :icon="mdiLinkVariant" size="20" color="primary" />Créditos y licencia
                <v-btn size="small" variant="text" class="ms-auto" :loading="bReadingCredits" @click="oCreditsInput?.click()">Leer del .3mf</v-btn>
              </div>
              <input ref="oCreditsInput" type="file" accept=".3mf" hidden @change="onCreditsFile" />
              <v-row dense>
                <v-col cols="12" sm="5">
                  <v-text-field v-model="oDraft.designer" label="Diseño de" :readonly="bOwnDesign">
                    <template v-if="bOwnDesign" #prepend-inner>
                      <v-icon :icon="mdiStar" color="primary" size="20" role="img" aria-label="Diseño propio" title="Diseño propio" />
                    </template>
                  </v-text-field>
                </v-col>
                <v-col cols="12" sm="7">
                  <v-text-field v-model="oDraft.creditUrl" label="Enlace al modelo original" type="url">
                    <template v-if="oDraft.creditUrl" #append-inner>
                      <v-btn :icon="mdiOpenInNew" size="small" variant="text" aria-label="Abrir enlace" @mousedown.stop @click.stop="openCredit" />
                    </template>
                  </v-text-field>
                </v-col>
                <v-col cols="12" sm="7"><v-combobox v-model="oDraft.license" :items="aLicenses" label="Licencia" clearable /></v-col>
                <v-col cols="12" sm="5" class="d-flex align-center">
                  <v-switch v-model="oDraft.commercialUse" color="primary" label="Se puede vender" hide-details density="compact" />
                </v-col>
                <v-col cols="12" class="text-caption text-medium-emphasis pt-0">
                  <span v-if="sCreditsNote" class="text-warning">{{ sCreditsNote }} </span>
                  Autor y licencia salen de la impresión o de otra con el mismo enlace; si faltan, «Leer del .3mf» los toma del fichero del modelo y quedan guardados también en la impresión. «Se puede vender» no se publica y se marca solo según la licencia.
                </v-col>
              </v-row>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiCashRegister" size="20" color="primary" />Venta en la tienda</div>
              <v-switch v-model="bForSale" color="primary" label="Se puede pedir" hide-details density="compact" />
              <template v-if="bForSale">
                <v-select :model-value="oDraft.quoteId ?? null" :items="aQuoteItems" label="Precio" hide-details class="mt-2" @update:model-value="oDraft.quoteId = $event ?? undefined" />
                <div v-if="aShopPrices" class="shop-prices mt-2 text-tabular">
                  <span v-for="oPrice in aShopPrices" :key="oPrice.sTier"><span class="text-medium-emphasis">{{ oPrice.sTier }}</span> {{ formatEur(oPrice.fPrice) }}</span>
                </div>
                <div v-else class="text-caption text-warning mt-2">Sin impresión enlazada ni presupuesto no hay precio: la ficha se ve pero no se puede pedir.</div>
                <div class="text-caption text-medium-emphasis mt-1">Cada persona ve solo el precio de su tier. Un presupuesto aporta el trabajo extra de la pieza y los precios escritos a mano.</div>
              </template>
              <div v-if="bForSale && oDraft.commercialUse === false" class="text-caption text-warning mt-1">La licencia del modelo no permite vender sus impresiones.</div>
              <template v-if="bForSale">
                <v-switch v-model="oDraft.unavailable" color="primary" label="No disponible por ahora" hide-details density="compact" class="mt-2" />
                <div class="text-caption text-medium-emphasis">La ficha sigue en la tienda con la foto en gris y sin precio; no se puede pedir hasta quitar la marca.</div>
              </template>
            </section>

            <section class="form-section">
              <div class="form-section__title"><v-icon :icon="mdiEyeOutline" size="20" color="primary" />Publicación</div>
              <v-switch v-model="oDraft.showPrintTime" color="primary" label="Mostrar el tiempo de impresión" hide-details density="compact" />
              <v-switch v-model="oDraft.published" color="primary" label="Publicar en la tienda" hide-details density="compact" />
              <div class="text-caption text-medium-emphasis mt-1">Los cambios salen con «Publicar tienda» en Galería. Nunca se publican costes ni notas.</div>
              <div v-if="oDraft.privateCode" class="text-caption mt-2">
                Encargo por código <strong>{{ formatCode(oDraft.privateCode) }}</strong>: se pide desde «Por encargo» en la tienda aunque no esté publicada; sus cambios salen solos. El código se gestiona en Presupuestos (candado del presupuesto).
              </div>
            </section>
            <v-alert v-if="sError" type="error" variant="tonal" density="compact">{{ sError }}</v-alert>
          </div>

          <!-- Public preview -->
          <aside class="editor__side">
            <div class="editor__sticky">
              <div class="text-body-2 text-medium-emphasis mb-2">Así se verá en la tienda</div>
              <div class="preview">
                <div class="preview__image">
                  <img v-if="sCoverSrc" :src="sCoverSrc" :alt="oDraft.title" />
                </div>
                <div class="preview__body">
                  <div class="preview__title">{{ oDraft.title || 'Sin título' }}</div>
                  <div v-if="oPublic?.designer" class="text-body-2 text-medium-emphasis">Diseño de {{ oPublic.designer }}</div>
                  <div v-if="oPublic?.materials.length" class="text-body-2 mt-2">{{ oPublic.materials.join(', ') }}</div>
                  <div v-if="oPublic?.colors.length" class="preview__colors mt-2">
                    <span v-for="oColor in oPublic.colors" :key="oColor.name" class="preview__color" :title="oColor.name">
                      <span class="preview__swatch" :style="{ background: oColor.hex ?? 'transparent' }" />{{ oColor.name }}
                    </span>
                  </div>
                  <div v-if="oPublic?.printMinutes" class="text-body-2 text-medium-emphasis mt-2">{{ sMinutes(oPublic.printMinutes) }} de impresión por pieza</div>
                  <div v-if="oPublic?.license" class="text-caption text-medium-emphasis mt-2">Licencia: {{ oPublic.license }}</div>
                </div>
              </div>
              <div v-if="oDraft.publishedAt" class="text-caption text-medium-emphasis mt-3">Publicada por última vez el {{ formatShortDate(oDraft.publishedAt) }}.</div>
            </div>
          </aside>
        </div>
      </v-card-text>

      <v-divider />
      <v-card-actions class="editor__actions ga-2">
        <template v-if="oDraft.id">
          <v-btn v-if="!bConfirm" :prepend-icon="mdiDelete" color="error" variant="text" @click="bConfirm = true">Eliminar</v-btn>
          <v-btn v-else color="error" variant="flat" @click="remove">Confirmar eliminación</v-btn>
        </template>
        <v-spacer />
        <v-btn variant="text" @click="bOpen = false">Cancelar</v-btn>
        <v-btn color="primary" variant="flat" min-width="120" @click="save">Guardar</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.shop-prices {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 0.875rem;
}
.flex-none {
  flex: none;
}
.photos {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: 10px;
  padding: 4px;
  border-radius: 12px;
  outline: 2px dashed transparent;
}
.photos--active {
  outline-color: rgb(var(--v-theme-primary));
}
.photos__item {
  position: relative;
  aspect-ratio: 1;
  border-radius: 10px;
  overflow: hidden;
  background: rgb(var(--v-theme-surface-bright));
}
.photos__badge,
.photos__external {
  position: absolute;
  left: 6px;
  padding: 1px 8px;
  border-radius: 6px;
  font-size: 0.6875rem;
  font-weight: 600;
}
.photos__badge {
  top: 6px;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}
.photos__external {
  bottom: 6px;
  background: rgba(var(--v-theme-surface), 0.85);
}
.photos__tools {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  gap: 4px;
}
.photos__tools .v-btn {
  background: rgba(var(--v-theme-surface), 0.85) !important;
}
.photos__add {
  aspect-ratio: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px;
  border-radius: 10px;
  border: 1px dashed rgba(var(--v-border-color), 0.35);
  background: transparent;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font: inherit;
  font-size: 0.8125rem;
  text-align: center;
  cursor: pointer;
}
.photos__add:hover,
.photos__add:focus-visible {
  border-color: rgb(var(--v-theme-primary));
  outline: none;
}
.preview {
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
}
.preview__image {
  aspect-ratio: 1;
  background: rgb(var(--v-theme-surface-bright));
}
.preview__image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.preview__body {
  padding: 14px 16px 16px;
}
.preview__title {
  font-weight: 700;
  font-size: 1.125rem;
  line-height: 1.3;
}
.preview__colors {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: 0.8125rem;
}
.preview__color {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.preview__swatch {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-on-surface), 0.25);
}
</style>
