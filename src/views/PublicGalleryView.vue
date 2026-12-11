<script setup lang="ts">
/* Public gallery, open to anyone without signing in. Reads galeria.json
   published next to the app; it holds no costs or internal data. */
import { mdiArrowLeft, mdiArrowRight, mdiClose, mdiOpenInNew, mdiShareVariantOutline } from '@mdi/js'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import { GALLERY_URL, PUBLIC_SITE_URL } from '../config'
import type { PublicGallery, PublicGalleryEntry } from '../domain/gallery'
import type { PublicPriceList } from '../domain/priceList'
import { formatEur } from '../lib/format'
import { sizedPhotoUrl } from '../lib/photos'

const oRoute = useRoute()
const oRouter = useRouter()
const { smAndDown } = useDisplay()

const oGallery = ref<PublicGallery | null>(null)
const sError = ref('')
const bLoading = ref(true)

onMounted(async () => {
  try {
    const oResponse = await fetch(`${GALLERY_URL}galeria.json`, { cache: 'no-cache' })
    if (oResponse.status === 404) oGallery.value = { generatedAt: '', entries: [] }
    else if (!oResponse.ok) throw new Error(String(oResponse.status))
    else oGallery.value = (await oResponse.json()) as PublicGallery
  } catch {
    sError.value = 'La galería no está disponible ahora. Volver a intentarlo en unos minutos.'
  } finally {
    bLoading.value = false
  }
})

const aEntries = computed(() => oGallery.value?.entries ?? [])

/* Opened from a tier price list (?precios=<key>): the card shows that price and leads back to the list */
const sPriceKey = computed(() => (typeof oRoute.query.precios === 'string' ? oRoute.query.precios : ''))
const oPriceList = ref<PublicPriceList | null>(null)
watch(
  sPriceKey,
  async (sKey) => {
    oPriceList.value = null
    if (!sKey) return
    try {
      const oResponse = await fetch(`${GALLERY_URL}precios/${encodeURIComponent(sKey)}.json`, { cache: 'no-cache' })
      if (oResponse.ok) oPriceList.value = (await oResponse.json()) as PublicPriceList
    } catch {
      /* no price shown */
    }
  },
  { immediate: true },
)
const priceOf = (sSlug: string) => oPriceList.value?.items.find((oItem) => oItem.slug === sSlug)?.price
const photoUrl = (sPhoto: string, iWidth = 640) => (/^https?:/i.test(sPhoto) ? sizedPhotoUrl(sPhoto, iWidth) : `${GALLERY_URL}${sPhoto}`)
const sMinutes = (iMinutes: number) => (iMinutes >= 60 ? `${Math.floor(iMinutes / 60)} h ${String(iMinutes % 60).padStart(2, '0')} min` : `${iMinutes} min`)
const oMonth = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' })
const sMonth = (sDate: string) => oMonth.format(new Date(`${sDate}T12:00:00`))

/* ── One card open, at /g/<slug> ────────────────────────────────────── */
const oOpen = computed(() => aEntries.value.find((oEntry) => oEntry.slug === oRoute.params.slug) ?? null)
const bDetail = computed({
  get: () => !!oOpen.value,
  set: (bValue: boolean) => void (bValue || oRouter.push(sPriceKey.value ? `/g/precios/${sPriceKey.value}` : '/g')),
})
const iPhoto = ref(0)
watch(oOpen, () => (iPhoto.value = 0))
const step = (iDelta: number) => {
  const iCount = oOpen.value?.photos.length ?? 0
  if (iCount) iPhoto.value = (iPhoto.value + iDelta + iCount) % iCount
}

/* ── Sharing: the share page shows title and photo in messaging apps ── */
const sToast = ref('')
const bToast = computed({ get: () => !!sToast.value, set: (bValue: boolean) => void (bValue || (sToast.value = '')) })
async function share(oEntry: PublicGalleryEntry) {
  const sUrl = `${PUBLIC_SITE_URL}galeria/${oEntry.slug}/`
  try {
    if (navigator.share) {
      await navigator.share({ title: oEntry.title, text: oEntry.title, url: sUrl })
      return
    }
    await navigator.clipboard.writeText(sUrl)
    sToast.value = 'Enlace copiado.'
  } catch {
    /* share sheet closed */
  }
}
</script>

<template>
  <div class="public">
    <header class="public__head">
      <div class="public__brand">Impresiones 3D</div>
      <h1 class="public__title">Galería</h1>
      <p class="public__lead">Piezas impresas en una Bambu Lab X2D, con los colores de filamento de cada una.</p>
      <div v-if="aEntries.length" class="public__count text-tabular">{{ aEntries.length === 1 ? '1 pieza' : `${aEntries.length} piezas` }}</div>
    </header>

    <div v-if="bLoading" class="public__grid">
      <v-skeleton-loader v-for="iIndex in 6" :key="iIndex" type="image, list-item-two-line" class="public__skeleton" />
    </div>
    <v-alert v-else-if="sError" type="info" variant="tonal" class="public__notice">{{ sError }}</v-alert>
    <div v-else-if="aEntries.length === 0" class="public__notice text-medium-emphasis">Todavía no hay piezas publicadas.</div>

    <div v-else class="public__grid">
      <router-link v-for="oEntry in aEntries" :key="oEntry.slug" :to="`/g/${oEntry.slug}`" class="piece">
        <div class="piece__image">
          <img v-if="oEntry.photos[0]" :src="photoUrl(oEntry.photos[0], 480)" :alt="oEntry.title" loading="lazy" />
        </div>
        <div class="piece__body">
          <div class="piece__title">{{ oEntry.title }}</div>
          <div class="piece__meta">
            <span class="piece__spools" aria-hidden="true">
              <span v-for="oColor in oEntry.colors.slice(0, 6)" :key="oColor.name" class="piece__spool" :style="{ background: oColor.hex ?? 'transparent' }" />
            </span>
            <span class="text-truncate">{{ oEntry.materials.join(', ') || sMonth(oEntry.date) }}</span>
          </div>
        </div>
      </router-link>
    </div>

    <!-- Card -->
    <v-dialog v-model="bDetail" max-width="1100" :fullscreen="smAndDown" scrollable>
      <v-card v-if="oOpen" class="detail">
        <div class="detail__grid">
          <div class="detail__media">
            <div class="detail__photo">
              <v-btn v-if="smAndDown" :icon="mdiClose" class="detail__close" variant="flat" size="small" aria-label="Cerrar" @click="bDetail = false" />
              <img :src="photoUrl(oOpen.photos[iPhoto], 1000)" :alt="`${oOpen.title}, foto ${iPhoto + 1}`" />
              <template v-if="oOpen.photos.length > 1">
                <v-btn :icon="mdiArrowLeft" class="detail__nav detail__nav--prev" variant="flat" size="small" aria-label="Foto anterior" @click="step(-1)" />
                <v-btn :icon="mdiArrowRight" class="detail__nav detail__nav--next" variant="flat" size="small" aria-label="Foto siguiente" @click="step(1)" />
              </template>
            </div>
            <div v-if="oOpen.photos.length > 1" class="detail__thumbs">
              <button v-for="(sPhoto, iIndex) in oOpen.photos" :key="sPhoto" type="button" class="detail__thumb" :class="{ 'is-active': iIndex === iPhoto }" :aria-label="`Foto ${iIndex + 1}`" @click="iPhoto = iIndex">
                <img :src="photoUrl(sPhoto, 160)" alt="" />
              </button>
            </div>
          </div>
          <div class="detail__info">
            <div class="d-flex align-start ga-2">
              <h2 class="detail__title flex-grow-1">{{ oOpen.title }}</h2>
              <v-btn :icon="mdiClose" variant="text" aria-label="Cerrar" @click="bDetail = false" />
            </div>
            <div class="text-body-2 text-medium-emphasis mb-4">{{ sMonth(oOpen.date) }}</div>
            <div v-if="priceOf(oOpen.slug) !== undefined" class="detail__price text-tabular">
              {{ formatEur(priceOf(oOpen.slug)!) }} <span class="text-body-2 text-medium-emphasis">por unidad, precios {{ oPriceList?.tier }}</span>
            </div>
            <p v-if="oOpen.description" class="detail__text">{{ oOpen.description }}</p>

            <dl class="detail__facts">
              <template v-if="oOpen.materials.length">
                <dt>Material</dt>
                <dd>{{ oOpen.materials.join(', ') }}</dd>
              </template>
              <template v-if="oOpen.colors.length">
                <dt>Colores</dt>
                <dd class="detail__colors">
                  <span v-for="oColor in oOpen.colors" :key="oColor.name" class="detail__color">
                    <span class="piece__spool" :style="{ background: oColor.hex ?? 'transparent' }" />{{ oColor.name }}
                  </span>
                </dd>
              </template>
              <template v-if="oOpen.printMinutes">
                <dt>Impresión</dt>
                <dd>{{ sMinutes(oOpen.printMinutes) }} por pieza</dd>
              </template>
              <template v-if="oOpen.designer || oOpen.creditUrl">
                <dt>Diseño</dt>
                <dd>
                  {{ oOpen.designer ?? 'Modelo original' }}
                  <a v-if="oOpen.creditUrl" :href="oOpen.creditUrl" target="_blank" rel="noopener" class="detail__link">
                    Ver el modelo<v-icon :icon="mdiOpenInNew" size="14" class="ml-1" />
                  </a>
                </dd>
              </template>
              <template v-if="oOpen.license">
                <dt>Licencia</dt>
                <dd>{{ oOpen.license }}</dd>
              </template>
            </dl>

            <v-btn color="primary" variant="flat" :prepend-icon="mdiShareVariantOutline" class="mt-6" @click="share(oOpen)">Compartir</v-btn>
          </div>
        </div>
      </v-card>
    </v-dialog>
    <v-snackbar v-model="bToast" :timeout="3000">{{ sToast }}</v-snackbar>
  </div>
</template>

<style scoped>
.public {
  max-width: 1280px;
  margin: 0 auto;
  padding: 40px 24px 64px;
}
.public__head {
  margin-bottom: 32px;
}
.public__brand {
  font-size: 0.875rem;
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
}
.public__title {
  font-size: clamp(2.5rem, 6vw, 4rem);
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  margin: 6px 0 12px;
}
.public__lead {
  max-width: 52ch;
  font-size: 1.0625rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  margin: 0;
}
.public__count {
  margin-top: 16px;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.public__notice {
  max-width: 560px;
  padding: 24px 0;
}
.public__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 20px;
}
.public__skeleton {
  border-radius: 16px;
}
.piece {
  display: block;
  color: inherit;
  text-decoration: none;
  border-radius: 16px;
  overflow: hidden;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  transition: border-color 0.15s;
}
.piece:hover,
.piece:focus-visible {
  border-color: rgba(var(--v-theme-primary), 0.8);
  outline: none;
}
.piece__image {
  aspect-ratio: 1;
  background: rgb(var(--v-theme-surface-bright));
}
.piece__image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.piece__body {
  padding: 14px 16px 16px;
}
.piece__title {
  font-weight: 700;
  font-size: 1.0625rem;
  line-height: 1.3;
}
.piece__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  font-size: 0.8125rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  min-width: 0;
}
/* Filament colours drawn as small spools: the subject's own vocabulary */
.piece__spools {
  display: inline-flex;
  flex: none;
}
.piece__spool {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 3px solid rgb(var(--v-theme-surface));
  box-shadow: 0 0 0 1px rgba(var(--v-theme-on-surface), 0.28);
  margin-right: -3px;
  flex: none;
}
.detail {
  overflow: hidden;
}
.detail__grid {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  min-height: 0;
}
.detail__media {
  background: rgb(var(--v-theme-surface-bright));
  padding: 16px;
}
.detail__photo {
  position: relative;
  aspect-ratio: 1;
  border-radius: 12px;
  overflow: hidden;
}
.detail__photo img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}
.detail__nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  background: rgba(var(--v-theme-surface), 0.85) !important;
}
.detail__close {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 1;
  background: rgba(var(--v-theme-surface), 0.85) !important;
}
.detail__nav--prev {
  left: 10px;
}
.detail__nav--next {
  right: 10px;
}
.detail__thumbs {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  overflow-x: auto;
}
.detail__thumb {
  width: 64px;
  height: 64px;
  flex: none;
  padding: 0;
  border-radius: 8px;
  overflow: hidden;
  border: 2px solid transparent;
  background: none;
  cursor: pointer;
}
.detail__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.detail__thumb.is-active,
.detail__thumb:focus-visible {
  border-color: rgb(var(--v-theme-primary));
  outline: none;
}
.detail__info {
  padding: 20px 24px 28px;
  overflow-y: auto;
}
.detail__title {
  font-size: 1.75rem;
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.01em;
  margin-top: 4px;
}
.detail__price {
  font-size: 1.75rem;
  font-weight: 800;
  color: rgb(var(--v-theme-primary));
  margin-bottom: 16px;
}
.detail__text {
  white-space: pre-line;
  line-height: 1.6;
  max-width: 60ch;
}
.detail__facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 10px 20px;
  margin-top: 20px;
  font-size: 0.9375rem;
}
.detail__facts dt {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}
.detail__facts dd {
  margin: 0;
}
.detail__colors {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
}
.detail__color {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.detail__link {
  display: inline-flex;
  align-items: center;
  margin-left: 8px;
  color: rgb(var(--v-theme-primary));
}
@media (max-width: 959px) {
  .public {
    padding: 28px 16px 48px;
  }
  .detail__grid {
    grid-template-columns: 1fr;
  }
}
@media (prefers-reduced-motion: reduce) {
  .piece {
    transition: none;
  }
}
</style>
