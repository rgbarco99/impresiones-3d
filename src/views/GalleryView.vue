<script setup lang="ts">
import ShopLiveChip from '../components/ShopLiveChip.vue'
/* Gallery cards: the pieces of the private shop. Drafts, published ones and
   changes not online yet; publishing writes the encrypted shop (no costs) to
   the app repo in one commit. */
import { mdiCloudUploadOutline, mdiEyeOutline, mdiMagnify, mdiPlus } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDisplay } from 'vuetify'
import GalleryDialog from '../components/GalleryDialog.vue'
import GalleryPhoto from '../components/GalleryPhoto.vue'
import { useLookups } from '../composables/useLookups'
import { GALLERY_STATUS_COLOR, GALLERY_STATUS_TEXT, publicEntry, slugify, type GalleryStatus } from '../domain/gallery'
import { formatEur } from '../lib/format'
import type { GalleryEntry } from '../domain/types'
import { usePublish } from '../composables/usePublish'
import { useDataStore } from '../stores/data'
import { searchQuery, useSearchText } from '../composables/useSearch'

const oDataStore = useDataStore()
const { mFilaments } = useLookups()
// Status of every card comes from the shared publish state (declared below)
const oRoute = useRoute()
const oRouter = useRouter()
const { xs } = useDisplay()

type Filter = 'all' | 'published' | 'draft'
const sFilter = ref<Filter>('all')
const sSearch = useSearchText()

const aCards = computed(() => {
  const oData = oDataStore.oData
  if (!oData) return []
  return oData.gallery
    .map((oEntry) => {
      const oPublic = publicEntry(oEntry, oData, mFilaments.value, oEntry.slug ?? slugify(oEntry.title))
      const sStatus: GalleryStatus = mEntryStatus.value.get(oEntry.id) ?? 'draft'
      const sSource = oEntry.projectId
        ? oData.projects.find((oProject) => oProject.id === oEntry.projectId)?.name
        : oData.prints.find((oPrint) => oPrint.id === oEntry.printId)?.title
      const oRow = oCatalogue.value?.aRows.find((oCandidate) => oCandidate.oEntry.id === oEntry.id)
      const sPrices = oRow?.oPrices ? `${formatEur(oRow.oPrices.friend ?? 0)}–${formatEur(oRow.oPrices.customer ?? 0)}` : ''
      return { oEntry, oPublic, sStatus, sSource, sPrices, iAvailable: oRow?.oItem.available ?? 0 }
    })
    .sort((oLeft, oRight) => oRight.oEntry.updatedAt.localeCompare(oLeft.oEntry.updatedAt))
})
const aVisible = computed(() => {
  const sQuery = searchQuery(sSearch.value)
  return aCards.value.filter(({ oEntry, sStatus }) => {
    if (sQuery && !`${oEntry.title} ${oEntry.description ?? ''} ${oEntry.designer ?? ''}`.toLocaleLowerCase('es').includes(sQuery)) return false
    if (sFilter.value === 'published') return sStatus === 'published' || sStatus === 'changed'
    if (sFilter.value === 'draft') return sStatus === 'draft' || sStatus === 'withdrawing'
    return true
  })
})
const { bPublishing, mEntryStatus, iPending, iPendingCards, bShopChanged, publish: runPublish, oCatalogue } = usePublish()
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

/* ── Publishing (gallery and price lists together) ───────────────── */
const sMessage = ref('')
const bMessage = computed({ get: () => !!sMessage.value, set: (bValue: boolean) => void (bValue || (sMessage.value = '')) })
const sPublishError = ref('')

async function publish() {
  sPublishError.value = ''
  try {
    sMessage.value = await runPublish()
  } catch (oError) {
    sPublishError.value = oError instanceof Error ? oError.message : String(oError)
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
      <div class="d-flex flex-wrap align-center ga-2">
        <ShopLiveChip />
        <v-btn variant="text" :prepend-icon="mdiEyeOutline" to="/tienda-vista">{{ xs ? 'Ver' : 'Vista previa' }}</v-btn>
        <v-btn variant="tonal" color="primary" :prepend-icon="mdiCloudUploadOutline" :loading="bPublishing" :disabled="iPending === 0" @click="publish">
          {{ xs ? 'Publicar' : 'Publicar tienda' }}<template v-if="iPending">&nbsp;({{ iPending }})</template>
        </v-btn>
        <v-btn variant="flat" color="primary" :prepend-icon="mdiPlus" @click="openEntry(null)">{{ xs ? 'Nueva' : 'Nueva ficha' }}</v-btn>
      </div>
    </div>

    <v-alert v-if="sPublishError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="sPublishError = ''">{{ sPublishError }}</v-alert>
    <div class="text-body-2 text-medium-emphasis mb-4">
      {{ iOnline === 1 ? '1 ficha en la tienda' : `${iOnline} fichas en la tienda` }}<template v-if="iPendingCards">; {{ iPendingCards === 1 ? '1 ficha tiene cambios por publicar' : `${iPendingCards} fichas tienen cambios por publicar` }}</template><template v-if="bShopChanged && !iPendingCards">; invitaciones, códigos o precios por publicar</template>.
      La tienda es privada: cada ficha se ve solo con una invitación (Ventas → Clientes), con el precio del tier de esa persona y sin costes.
    </div>

    <div v-if="aVisible.length" class="cards">
      <v-card v-for="{ oEntry, oPublic, sStatus, sSource, sPrices, iAvailable } in aVisible" :key="oEntry.id" border flat class="card" @click="openEntry(oEntry)">
        <div class="card__image">
          <GalleryPhoto v-if="oEntry.photos[0]" :s-photo="oEntry.photos[0]" :s-alt="oEntry.title" />
          <v-chip v-if="oEntry.privateCode && sStatus === 'draft'" size="small" variant="flat" color="info" class="card__status">Encargo por código</v-chip>
          <v-chip v-else size="small" variant="flat" :color="GALLERY_STATUS_COLOR[sStatus]" class="card__status">{{ GALLERY_STATUS_TEXT[sStatus] }}</v-chip>
        </div>
        <div class="card__body">
          <div class="card__title">{{ oEntry.title }}</div>
          <div class="text-body-2 text-medium-emphasis text-truncate">{{ sSource ?? 'Sin impresión enlazada' }}</div>
          <div class="d-flex align-center mt-2">
            <span class="text-caption text-medium-emphasis flex-grow-1">
              {{ oEntry.photos.length === 1 ? '1 foto' : `${oEntry.photos.length} fotos` }}<template v-if="oPublic.materials.length"> · {{ oPublic.materials.join(', ') }}</template>
            </span>
            <span v-if="oEntry.unavailable" class="text-caption text-medium-emphasis">No disponible</span>
            <span v-else class="text-caption text-tabular" :class="sPrices ? '' : 'text-medium-emphasis'" :title="sPrices ? 'Precio T2 – T4' : ''">{{ sPrices || 'Sin precio' }}</span>
          </div>
          <div v-if="sPrices && !oEntry.unavailable" class="text-caption text-medium-emphasis">{{ iAvailable ? `${iAvailable} listas ya` : 'Por encargo' }}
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
