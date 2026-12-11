<script setup lang="ts">
/* Gallery cards: drafts, published ones and changes not online yet. Publishing
   writes the public copy (no costs) to the app repo in one commit. */
import { mdiCloudUploadOutline, mdiMagnify, mdiOpenInNew, mdiPlus, mdiShareVariantOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import GalleryDialog from '../components/GalleryDialog.vue'
import GalleryPhoto from '../components/GalleryPhoto.vue'
import { useLookups } from '../composables/useLookups'
import { PUBLIC_SITE_URL } from '../config'
import { GALLERY_STATUS_COLOR, GALLERY_STATUS_TEXT, galleryStatus, publicEntry, publicHash, slugify, type GalleryStatus } from '../domain/gallery'
import { touch } from '../domain/records'
import type { GalleryEntry } from '../domain/types'
import { publishGallery } from '../lib/galleryPublish'
import { useDataStore } from '../stores/data'

const oDataStore = useDataStore()
const { mFilaments } = useLookups()
const oRoute = useRoute()
const oRouter = useRouter()
const { xs } = useDisplay()

type Filter = 'all' | 'published' | 'draft'
const sFilter = ref<Filter>('all')
const sSearch = ref('')

const aCards = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  return oData.gallery
    .map((oEntry) => {
      const oPublic = publicEntry(oEntry, oData, mFilaments.value, oEntry.slug ?? slugify(oEntry.title))
      const sStatus: GalleryStatus = galleryStatus(oEntry, publicHash(oPublic))
      const sSource = oEntry.projectId
        ? oData.projects.find((oProject) => oProject.id === oEntry.projectId)?.name
        : oData.prints.find((oPrint) => oPrint.id === oEntry.printId)?.title
      return { oEntry, oPublic, sStatus, sSource }
    })
    .sort((oLeft, oRight) => oRight.oEntry.updatedAt.localeCompare(oLeft.oEntry.updatedAt))
})
const aVisible = computed(() => {
  const sQuery = sSearch.value.trim().toLocaleLowerCase('es')
  return aCards.value.filter(({ oEntry, sStatus }) => {
    if (sQuery && !`${oEntry.title} ${oEntry.description ?? ''} ${oEntry.designer ?? ''}`.toLocaleLowerCase('es').includes(sQuery)) return false
    if (sFilter.value === 'published') return sStatus === 'published' || sStatus === 'changed'
    if (sFilter.value === 'draft') return sStatus === 'draft' || sStatus === 'withdrawing'
    return true
  })
})
const iPending = computed(() => aCards.value.filter(({ sStatus }) => sStatus === 'changed' || sStatus === 'withdrawing').length)
const iOnline = computed(() => aCards.value.filter(({ oEntry }) => !!oEntry.publishedHash).length)

/* ── Editor (also opened from Impresiones with ?ficha=<id> or ?nueva=<print or piece id>) ── */
const bDialog = ref(false)
const oSelected = ref<GalleryEntry | null>(null)
const oDefaults = ref<Partial<GalleryEntry>>({})
const openEntry = (oEntry: GalleryEntry | null, oNewDefaults: Partial<GalleryEntry> = {}) => {
  oSelected.value = oEntry
  oDefaults.value = oNewDefaults
  bDialog.value = true
}
watch(
  () => [oRoute.query.ficha, oRoute.query.nueva, oDataStore.oData] as const,
  ([sEntryId, sSourceId, oData]) => {
    if (!oData) return
    if (typeof sEntryId === 'string') {
      const oEntry = oData.gallery.find((oCandidate) => oCandidate.id === sEntryId)
      if (oEntry) openEntry(oEntry)
    } else if (typeof sSourceId === 'string') {
      const bProject = oData.projects.some((oProject) => oProject.id === sSourceId)
      openEntry(null, bProject ? { projectId: sSourceId } : { printId: sSourceId })
    } else return
    void oRouter.replace({ path: '/galeria' })
  },
  { immediate: true },
)

/* ── Publishing ─────────────────────────────────────────────────────── */
const bPublishing = ref(false)
const sMessage = ref('')
const bMessage = computed({ get: () => !!sMessage.value, set: (bValue: boolean) => void (bValue || (sMessage.value = '')) })
const sPublishError = ref('')

async function publish() {
  const oData = oDataStore.oData
  if (!oData) return
  bPublishing.value = true
  sPublishError.value = ''
  try {
    // Pending edits first, so what goes online matches what is saved
    await oDataStore.flush()
    const oResult = await publishGallery(oDataStore.oData ?? oData, mFilaments.value)
    for (const oEntry of oResult.aEntries) await oDataStore.upsert('gallery', touch(oEntry))
    sMessage.value = `Galería publicada: ${oResult.iCards === 1 ? '1 ficha' : `${oResult.iCards} fichas`}. Visible en la web en uno o dos minutos, cuando termine el despliegue.`
  } catch (oError) {
    sPublishError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bPublishing.value = false
  }
}

/* ── Links ──────────────────────────────────────────────────────────── */
const sGalleryUrl = `${PUBLIC_SITE_URL}galeria/`
const cardUrl = (sSlug: string) => `${PUBLIC_SITE_URL}galeria/${sSlug}/`
async function share(oEntry: GalleryEntry) {
  if (!oEntry.slug) return
  const sUrl = cardUrl(oEntry.slug)
  try {
    if (navigator.share) await navigator.share({ title: oEntry.title, url: sUrl })
    else {
      await navigator.clipboard.writeText(sUrl)
      sMessage.value = 'Enlace copiado.'
    }
  } catch {
    /* share sheet closed */
  }
}
</script>

<template>
  <div>
    <div class="toolbar mb-4">
      <v-text-field v-model="sSearch" :prepend-inner-icon="mdiMagnify" placeholder="Buscar ficha" density="compact" clearable class="toolbar__search" />
      <v-btn-toggle v-model="sFilter" mandatory density="comfortable" variant="outlined" divided color="primary">
        <v-btn value="all">Todas</v-btn>
        <v-btn value="published">Publicadas</v-btn>
        <v-btn value="draft">Borradores</v-btn>
      </v-btn-toggle>
      <v-spacer />
      <div class="d-flex flex-wrap ga-2">
        <v-btn variant="text" :prepend-icon="mdiOpenInNew" :href="sGalleryUrl" target="_blank" rel="noopener">{{ xs ? 'Ver' : 'Ver la galería' }}</v-btn>
        <v-btn variant="tonal" color="primary" :prepend-icon="mdiCloudUploadOutline" :loading="bPublishing" :disabled="iPending === 0" @click="publish">
          Publicar<template v-if="iPending">&nbsp;({{ iPending }})</template>
        </v-btn>
        <v-btn variant="flat" color="primary" :prepend-icon="mdiPlus" @click="openEntry(null)">{{ xs ? 'Nueva' : 'Nueva ficha' }}</v-btn>
      </div>
    </div>

    <v-alert v-if="sPublishError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="sPublishError = ''">{{ sPublishError }}</v-alert>
    <div class="text-body-2 text-medium-emphasis mb-4">
      {{ iOnline === 1 ? '1 ficha en la web' : `${iOnline} fichas en la web` }}<template v-if="iPending">; {{ iPending === 1 ? '1 ficha tiene cambios por publicar' : `${iPending} fichas tienen cambios por publicar` }}</template>.
      La galería pública muestra fotos, descripción, créditos, licencia, materiales, colores y, si se elige, el tiempo de impresión; nunca costes.
    </div>

    <div v-if="aVisible.length" class="cards">
      <v-card v-for="{ oEntry, oPublic, sStatus, sSource } in aVisible" :key="oEntry.id" border flat class="card" @click="openEntry(oEntry)">
        <div class="card__image">
          <GalleryPhoto v-if="oEntry.photos[0]" :s-photo="oEntry.photos[0]" :s-alt="oEntry.title" />
          <v-chip size="small" variant="flat" :color="GALLERY_STATUS_COLOR[sStatus]" class="card__status">{{ GALLERY_STATUS_TEXT[sStatus] }}</v-chip>
        </div>
        <div class="card__body">
          <div class="card__title">{{ oEntry.title }}</div>
          <div class="text-body-2 text-medium-emphasis text-truncate">{{ sSource ?? 'Sin impresión enlazada' }}</div>
          <div class="d-flex align-center mt-2">
            <span class="text-caption text-medium-emphasis flex-grow-1">
              {{ oEntry.photos.length === 1 ? '1 foto' : `${oEntry.photos.length} fotos` }}<template v-if="oPublic.materials.length"> · {{ oPublic.materials.join(', ') }}</template>
            </span>
            <v-btn
              v-if="oEntry.slug && oEntry.publishedHash"
              :icon="mdiShareVariantOutline"
              size="small"
              variant="text"
              aria-label="Compartir"
              title="Compartir"
              @click.stop="share(oEntry)"
            />
          </div>
        </div>
      </v-card>
    </div>
    <v-card v-else border flat class="pa-8 text-center text-medium-emphasis">
      {{ aCards.length ? 'Ninguna ficha con ese filtro.' : 'Sin fichas. «Nueva ficha» crea una a partir de una impresión o de una pieza por partes.' }}
    </v-card>

    <GalleryDialog v-model="bDialog" :o-entry="oSelected" :o-defaults="oDefaults" />
    <v-snackbar v-model="bMessage" :timeout="6000">{{ sMessage }}</v-snackbar>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.toolbar__search {
  flex: 0 1 300px;
  min-width: 200px;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 16px;
}
.card {
  cursor: pointer;
  overflow: hidden;
}
.card:hover,
.card:focus-visible {
  border-color: rgba(var(--v-theme-primary), 0.7) !important;
}
.card__image {
  position: relative;
  aspect-ratio: 1;
  background: rgb(var(--v-theme-surface-bright));
}
.card__status {
  position: absolute;
  top: 10px;
  left: 10px;
}
.card__body {
  padding: 12px 14px 10px;
}
.card__title {
  font-weight: 700;
  line-height: 1.3;
}
</style>
