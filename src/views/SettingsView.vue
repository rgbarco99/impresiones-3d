<script setup lang="ts">
import ShopLiveChip from '../components/ShopLiveChip.vue'
import { mdiDelete, mdiFlash, mdiKey, mdiLock, mdiPlus, mdiPrinter3d, mdiPrinter3dNozzle, mdiStar, mdiStarOutline, mdiStorefrontOutline, mdiTimerSand, mdiTagOutline } from '@mdi/js'
import { computed, ref, watch } from 'vue'
import { ACTUAL_SCENARIO_ID, amortizationBase, DEFAULT_PURGE_ON_LOAD_G, effectiveAt, eurPerHour, realPrinterHours, todayIso } from '../domain/calc'
import type { Settings } from '../domain/types'
import { daysUntil, formatDate, formatEur, formatNumber, formatRate } from '../lib/format'
import { useAuthStore } from '../stores/auth'
import { useDataStore } from '../stores/data'
import PricingRulesDialog from '../components/PricingRulesDialog.vue'
import { pricingOf, tierLabel } from '../domain/pricing'

const oAuth = useAuthStore()
const oDataStore = useDataStore()

/* Editing happens on a draft copy; "Guardar" queues one settings operation. */
const oDraft = ref<Settings | null>(null)
const clone = (oSettings: Settings): Settings => JSON.parse(JSON.stringify(oSettings)) as Settings
const sStored = computed(() => (oDataStore.oData ? JSON.stringify(oDataStore.oData.settings) : ''))
const bDirty = computed(() => oDraft.value !== null && JSON.stringify(oDraft.value) !== sStored.value)

watch(
  () => oDataStore.oData?.settings,
  (oSettings) => {
    // Refresh from the store unless the user is in the middle of editing
    if (oSettings && !bDirty.value) oDraft.value = clone(oSettings)
  },
  { immediate: true },
)

const discard = () => {
  if (oDataStore.oData) oDraft.value = clone(oDataStore.oData.settings)
}

/* ── Derived values shown next to the inputs ───────────────────────── */
const oCurrentRate = computed(() => (oDraft.value ? effectiveAt(oDraft.value.electricity) : undefined))
const oCurrentPower = computed(() => (oDraft.value ? effectiveAt(oDraft.value.power) : undefined))
const fBase = computed(() =>
  oDraft.value && oDataStore.oData ? amortizationBase({ settings: oDraft.value, shopping: oDataStore.oData.shopping }) : 0,
)
const fSpares = computed(() => fBase.value - (oDraft.value?.amortization.printerValue ?? 0))
const fRealHours = computed(() => (oDataStore.oData ? realPrinterHours(oDataStore.oData.prints) : 0))
const bActualActive = computed(() => oDraft.value?.amortization.activeScenarioId === ACTUAL_SCENARIO_ID)

/* ── Validation ────────────────────────────────────────────────────── */
const aErrors = computed<string[]>(() => {
  const oSettings = oDraft.value
  if (!oSettings) return []
  const aResult: string[] = []
  const isNumber = (fValue: unknown, bAllowZero = true) =>
    typeof fValue === 'number' && Number.isFinite(fValue) && (bAllowZero ? fValue >= 0 : fValue > 0)
  const hasDuplicates = (aDates: string[]) => new Set(aDates).size !== aDates.length

  if (oSettings.electricity.length === 0) aResult.push('Falta al menos una tarifa de luz.')
  if (oSettings.electricity.some((oRate) => !oRate.from || !isNumber(oRate.eurPerKwh, false)))
    aResult.push('Cada tarifa de luz necesita fecha y un precio mayor que 0.')
  if (hasDuplicates(oSettings.electricity.map((oRate) => oRate.from))) aResult.push('Hay dos tarifas de luz con la misma fecha.')

  if (oSettings.power.length === 0) aResult.push('Falta al menos un perfil de consumo.')
  if (oSettings.power.some((oPower) => !oPower.from || !isNumber(oPower.startupKwh) || !isNumber(oPower.runningKw, false)))
    aResult.push('Cada perfil de consumo necesita fecha, kWh de arranque y kW en régimen.')
  if (hasDuplicates(oSettings.power.map((oPower) => oPower.from))) aResult.push('Hay dos perfiles de consumo con la misma fecha.')

  if (!isNumber(oSettings.amortization.printerValue, false)) aResult.push('El valor de la impresora debe ser mayor que 0.')
  if (oSettings.amortization.scenarios.some((oScenario) => !oScenario.name || !isNumber(oScenario.lifeHours, false)))
    aResult.push('Cada escenario necesita nombre y horas de vida mayores que 0.')
  const sActiveId = oSettings.amortization.activeScenarioId
  if (sActiveId !== ACTUAL_SCENARIO_ID && !oSettings.amortization.scenarios.some((oScenario) => oScenario.id === sActiveId))
    aResult.push('Falta el escenario de amortización activo.')
  return aResult
})

const bSaving = ref(false)
const bSavedToast = ref(false)
const save = async () => {
  if (!oDraft.value || aErrors.value.length > 0) return
  bSaving.value = true
  try {
    // Only what this page edits; pricing and the shop snapshot are saved elsewhere and must not go back to an old copy
    const oFresh = clone(oDataStore.oData!.settings)
    const oEdited = clone(oDraft.value)
    const oToSave: Settings = {
      ...oFresh,
      electricity: oEdited.electricity,
      power: oEdited.power,
      amortization: oEdited.amortization,
      printerHoursOffset: oEdited.printerHoursOffset,
      purgeOnLoadG: oEdited.purgeOnLoadG,
      shop: { ...oFresh.shop, name: oEdited.shop?.name?.trim() || undefined, welcome: oEdited.shop?.welcome?.trim() || undefined, endpoint: oEdited.shop?.endpoint?.trim().replace(/\/+$/, '') || undefined },
    }
    if (oToSave.printerHoursOffset === undefined) delete oToSave.printerHoursOffset
    if (!(Number(oToSave.purgeOnLoadG) >= 0)) delete oToSave.purgeOnLoadG
    for (const sKey of ['name', 'welcome', 'endpoint'] as const) if (oToSave.shop![sKey] === undefined) delete oToSave.shop![sKey]
    if (Object.keys(oToSave.shop!).length === 0) delete oToSave.shop
    // Keep histories sorted by date for readable files
    oToSave.electricity.sort((oLeft, oRight) => oLeft.from.localeCompare(oRight.from))
    oToSave.power.sort((oLeft, oRight) => oLeft.from.localeCompare(oRight.from))
    await oDataStore.saveSettings(oToSave)
    oDraft.value = clone(oToSave)
    bSavedToast.value = true
  } finally {
    bSaving.value = false
  }
}

/* ── Shop ───────────────────────────────────────────────────────────── */
const shopValue = (sKey: 'name' | 'welcome' | 'endpoint') => oDraft.value?.shop?.[sKey] ?? ''
const setShop = (sKey: 'name' | 'welcome' | 'endpoint', sValue: string) => {
  if (!oDraft.value) return
  oDraft.value.shop = { ...oDraft.value.shop, [sKey]: sValue }
}
const INBOX_VERSION = 8
/* What an older inbox lacks; it still takes orders */
const INBOX_FEATURES: [number, string][] = [
  [3, 'el avance de «Tus pedidos»'],
  [4, '«Solicitar pieza»'],
  [5, 'el teléfono y la dirección guardados en los pedidos'],
  [7, 'el avance por pieza en «Tus pedidos»'],
  [8, 'los encargos con precio fijo («Por encargo»)'],
]
const missingFeatures = (iVersion: number) => {
  const aMissing = INBOX_FEATURES.filter(([iSince]) => iVersion < iSince).map(([, sFeature]) => sFeature)
  return aMissing.length > 1 ? `${aMissing.slice(0, -1).join(', ')} ni ${aMissing.at(-1)}` : (aMissing[0] ?? '')
}
const sProbe = ref('')
const bProbing = ref(false)
async function probe() {
  const sEndpoint = shopValue('endpoint').trim().replace(/\/+$/, '')
  if (!sEndpoint) return
  bProbing.value = true
  sProbe.value = ''
  try {
    const oResponse = await fetch(`${sEndpoint}/salud`)
    const oAnswer = (await oResponse.json()) as { ok?: boolean; version?: string; repo?: string; published?: string | null; error?: string }
    const iVersion = Number(oAnswer.version ?? 1)
    const sOutdated = iVersion < INBOX_VERSION ? ` Versión antigua del buzón (${iVersion}): sin ${missingFeatures(iVersion)} hasta pegar el worker/buzon.js nuevo en Cloudflare.` : ''
    sProbe.value = oAnswer.ok
      ? `Buzón en marcha con ${oAnswer.repo}. ${oAnswer.published ? `Precios de la tienda publicada el ${formatDate(oAnswer.published)}.` : 'La tienda aún no se ha publicado.'}${sOutdated}`
      : `El buzón responde con un error: ${oAnswer.error ?? oResponse.status}.`
  } catch {
    sProbe.value = 'Sin respuesta del buzón: comprobar la dirección, que el worker esté desplegado y que ALLOWED_ORIGINS incluya esta web.'
  } finally {
    bProbing.value = false
  }
}
const iInvites = computed(() => (oDataStore.oData?.customers ?? []).filter((oCustomer) => oCustomer.invite && !oCustomer.invite.revoked).length)
const sPublished = computed(() => oDataStore.oData?.settings.shop?.publishedAt)
const REPO_URL = 'https://github.com/rgbarco99/impresiones-3d/blob/main/worker'

/* ── Row helpers ───────────────────────────────────────────────────── */
const addRate = () => oDraft.value?.electricity.push({ from: todayIso(), eurPerKwh: oCurrentRate.value?.eurPerKwh ?? 0 })
const addPower = () =>
  oDraft.value?.power.push({
    from: todayIso(),
    startupKwh: oCurrentPower.value?.startupKwh ?? 0,
    runningKw: oCurrentPower.value?.runningKw ?? 0,
  })
const addScenario = () => oDraft.value?.amortization.scenarios.push({ id: crypto.randomUUID(), name: '', lifeHours: 2000 })
const removeAt = <T,>(aList: T[], iIndex: number) => aList.splice(iIndex, 1)

/* ── Access: rotate token / change password ────────────────────────── */
const bTokenDialog = ref(false)
const sNewToken = ref('')
const sNewTokenExpires = ref('')
const bPasswordDialog = ref(false)
const sOldPassword = ref('')
const sNewPassword = ref('')
const sNewPasswordRepeat = ref('')
const bAccessBusy = ref(false)
const sAccessError = ref('')
const sAccessDone = ref('')

const iTokenDays = computed(() => (oAuth.dTokenExpires ? daysUntil(oAuth.dTokenExpires) : null))

const runAccessAction = async (fnAction: () => Promise<void>, sDoneText: string) => {
  bAccessBusy.value = true
  sAccessError.value = ''
  try {
    await fnAction()
    sAccessDone.value = sDoneText
    bTokenDialog.value = false
    bPasswordDialog.value = false
  } catch (oError) {
    sAccessError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bAccessBusy.value = false
  }
}

const replaceToken = () => {
  const sToken = sNewToken.value.trim()
  if (!/^(ghp_|github_pat_)/.test(sToken)) return void (sAccessError.value = 'El token debe empezar por github_pat_ o ghp_.')
  void runAccessAction(() => oAuth.replaceToken(sToken, sNewTokenExpires.value || undefined), 'Token cambiado.')
}

const changePassword = () => {
  if (sNewPassword.value.length < 12) return void (sAccessError.value = 'Mínimo 12 caracteres.')
  if (sNewPassword.value !== sNewPasswordRepeat.value) return void (sAccessError.value = 'Las contraseñas no coinciden.')
  void runAccessAction(() => oAuth.changePassword(sOldPassword.value, sNewPassword.value), 'Contraseña cambiada.')
}

/* Sale price rules (Presupuestos, Ventas) */
const bPricing = ref(false)
const oPricing = computed(() => pricingOf(oDataStore.oData?.settings ?? {}))

const sBuild = `${__APP_BUILD__.sha}, compilada el ${new Date(__APP_BUILD__.date).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}`
</script>

<template>
  <div v-if="oDraft">
    <!-- Electricity -->
    <v-card border flat class="mb-4">
      <v-card-item :prepend-icon="mdiFlash" title="Luz" subtitle="Cada impresión usa la tarifa vigente en su fecha" />
      <v-card-text>
        <v-row v-for="(oRate, iIndex) in oDraft.electricity" :key="iIndex" dense align="center" class="mb-1">
          <v-col cols="6" sm="3"><v-text-field v-model="oRate.from" type="date" label="Desde" /></v-col>
          <v-col cols="6" sm="3"><v-text-field v-model.number="oRate.eurPerKwh" type="number" step="0.001" min="0" label="€/kWh" /></v-col>
          <v-col cols="10" sm="5"><v-text-field v-model="oRate.note" label="Nota" /></v-col>
          <v-col cols="2" sm="1" class="text-right">
            <v-btn :icon="mdiDelete" variant="text" size="small" aria-label="Quitar tarifa" @click="removeAt(oDraft.electricity, iIndex)" />
          </v-col>
        </v-row>
        <div class="d-flex align-center flex-wrap ga-2 mt-2">
          <v-btn :prepend-icon="mdiPlus" variant="tonal" size="small" @click="addRate">Nueva tarifa</v-btn>
          <span v-if="oCurrentRate" class="text-caption text-medium-emphasis">
            Vigente hoy: {{ formatRate(oCurrentRate.eurPerKwh) }}/kWh desde {{ formatDate(oCurrentRate.from) }}
          </span>
        </div>
      </v-card-text>
    </v-card>

    <!-- Printer power -->
    <v-card border flat class="mb-4">
      <v-card-item :prepend-icon="mdiPrinter3d" title="Consumo de la impresora" subtitle="Medido con el enchufe Tapo P110" />
      <v-card-text>
        <v-row v-for="(oPower, iIndex) in oDraft.power" :key="iIndex" dense align="center" class="mb-1">
          <v-col cols="12" sm="3"><v-text-field v-model="oPower.from" type="date" label="Desde" /></v-col>
          <v-col cols="6" sm="2"><v-text-field v-model.number="oPower.startupKwh" type="number" step="0.001" min="0" label="kWh arranque" /></v-col>
          <v-col cols="6" sm="2"><v-text-field v-model.number="oPower.runningKw" type="number" step="0.001" min="0" label="kW régimen" /></v-col>
          <v-col cols="10" sm="4"><v-text-field v-model="oPower.note" label="Nota" /></v-col>
          <v-col cols="2" sm="1" class="text-right">
            <v-btn :icon="mdiDelete" variant="text" size="small" aria-label="Quitar perfil" @click="removeAt(oDraft.power, iIndex)" />
          </v-col>
        </v-row>
        <v-btn :prepend-icon="mdiPlus" variant="tonal" size="small" class="mt-2" @click="addPower">Nuevo perfil</v-btn>
      </v-card-text>
    </v-card>

    <!-- Filament -->
    <v-card border flat class="mb-4">
      <v-card-item :prepend-icon="mdiPrinter3dNozzle" title="Filamento" subtitle="Lo que se gasta fuera de las impresiones" />
      <v-card-text>
        <v-row dense align="center">
          <v-col cols="6" sm="3">
            <v-text-field
              v-model.number="oDraft.purgeOnLoadG"
              type="number"
              min="0"
              step="0.5"
              label="Purga por carga (g)"
              :placeholder="String(DEFAULT_PURGE_ON_LOAD_G)"
            />
          </v-col>
          <v-col cols="12" sm="9" class="text-body-2 text-medium-emphasis">
            Se descuenta de la bobina que entra cada vez que se carga en el AMS. La purga de los cambios de color dentro de una
            impresión ya viene del laminador.
          </v-col>
        </v-row>
      </v-card-text>
    </v-card>

    <!-- Amortization -->
    <v-card border flat class="mb-4">
      <v-card-item :prepend-icon="mdiTimerSand" title="Amortización" subtitle="El escenario activo fija el €/h de las impresiones nuevas" />
      <v-card-text>
        <v-row dense align="center" class="mb-2">
          <v-col cols="12" sm="4">
            <v-text-field v-model.number="oDraft.amortization.printerValue" type="number" min="0" step="1" label="Valor de la impresora (€)" hint="Sin filamentos" persistent-hint />
          </v-col>
          <v-col cols="12" sm="8" class="text-body-2 text-medium-emphasis">
            Base a amortizar: <strong class="text-high-emphasis">{{ formatEur(fBase) }}</strong>
            <span v-if="fSpares > 0"> (incluye {{ formatEur(fSpares) }} de recambios)</span>
          </v-col>
        </v-row>
        <v-row dense align="center" class="mb-1">
          <v-col cols="2" sm="1">
            <v-btn
              :icon="bActualActive ? mdiStar : mdiStarOutline"
              :color="bActualActive ? 'secondary' : undefined"
              variant="text"
              size="small"
              aria-label="Usar el escenario Actual"
              @click="oDraft.amortization.activeScenarioId = ACTUAL_SCENARIO_ID"
            />
          </v-col>
          <v-col cols="10" sm="3"><v-text-field model-value="Actual" label="Escenario" variant="filled" readonly /></v-col>
          <v-col cols="6" sm="2"><v-text-field :model-value="formatNumber(fRealHours)" label="Horas reales" variant="filled" readonly /></v-col>
          <v-col cols="6" sm="2" class="text-tabular">
            <div class="text-caption text-medium-emphasis">€/h</div>
            <div>{{ fRealHours > 0 ? formatRate(eurPerHour(fBase, fRealHours)) : '—' }}</div>
          </v-col>
          <v-col cols="12" sm="4" class="text-caption text-medium-emphasis">
            Horas de todas las impresiones registradas (sin Pendiente ni En curso; las fallidas, hasta el % alcanzado).
          </v-col>
        </v-row>
        <v-row v-for="(oScenario, iIndex) in oDraft.amortization.scenarios" :key="oScenario.id" dense align="center" class="mb-1">
          <v-col cols="2" sm="1">
            <v-btn
              :icon="oScenario.id === oDraft.amortization.activeScenarioId ? mdiStar : mdiStarOutline"
              :color="oScenario.id === oDraft.amortization.activeScenarioId ? 'secondary' : undefined"
              variant="text"
              size="small"
              :aria-label="`Usar ${oScenario.name || 'este escenario'}`"
              @click="oDraft.amortization.activeScenarioId = oScenario.id"
            />
          </v-col>
          <v-col cols="10" sm="3"><v-text-field v-model="oScenario.name" label="Escenario" /></v-col>
          <v-col cols="6" sm="2"><v-text-field v-model.number="oScenario.lifeHours" type="number" min="1" step="100" label="Horas de vida" /></v-col>
          <v-col cols="6" sm="2" class="text-tabular">
            <div class="text-caption text-medium-emphasis">€/h</div>
            <div>{{ formatRate(eurPerHour(fBase, oScenario.lifeHours)) }}</div>
          </v-col>
          <v-col cols="10" sm="3"><v-text-field v-model="oScenario.note" label="Nota" /></v-col>
          <v-col cols="2" sm="1" class="text-right">
            <v-btn
              :icon="mdiDelete"
              variant="text"
              size="small"
              aria-label="Quitar escenario"
              :disabled="oScenario.id === oDraft.amortization.activeScenarioId"
              @click="removeAt(oDraft.amortization.scenarios, iIndex)"
            />
          </v-col>
        </v-row>
        <v-btn :prepend-icon="mdiPlus" variant="tonal" size="small" class="mt-2" @click="addScenario">Nuevo escenario</v-btn>
      </v-card-text>
    </v-card>

    <!-- Access -->
    <v-card border flat class="mb-4">
      <v-card-item :prepend-icon="mdiTagOutline" title="Precios de venta" subtitle="Qué paga cada tier de cliente; lo usan Presupuestos y Ventas" />
      <v-card-text>
        <div class="text-body-2 mb-2">
          Tu hora: <strong>{{ formatEur(oPricing.laborRate) }}</strong> · impresora {{ formatEur(oPricing.machineRate) }}/h · por pedido {{ oPricing.minutes.order + oPricing.minutes.delivery }} min · por placa {{ oPricing.minutes.plate }} min · por pieza {{ oPricing.minutes.piece }} min
        </div>
        <div v-for="oCircle in oPricing.circles" :key="oCircle.key" class="d-flex ga-3 py-1 text-body-2">
          <span class="font-weight-medium" style="min-width: 210px">{{ tierLabel(oCircle) }}</span>
          <span class="text-medium-emphasis">
            {{ ['Filamento', oCircle.electricity && 'luz', oCircle.amortization && 'amortización', oCircle.failures && 'fallos', oCircle.packaging && 'embalaje', oCircle.machine && 'impresora'].filter(Boolean).join(', ') }}; {{ oCircle.laborPct }} % de tu hora<template v-if="oCircle.marginPct">; margen {{ oCircle.marginPct }} %</template><template v-if="oCircle.commissionPct">; comisión {{ oCircle.commissionPct }} %</template><template v-if="oCircle.minOrder">; pedido mínimo {{ oCircle.minOrder }} €</template>
          </span>
        </div>
        <v-btn class="mt-3" variant="tonal" color="primary" @click="bPricing = true">Editar reglas de precio</v-btn>
      </v-card-text>
    </v-card>
    <PricingRulesDialog v-model="bPricing" />

    <v-card border flat class="mb-4">
      <v-card-item :prepend-icon="mdiStorefrontOutline" title="Tienda" subtitle="Catálogo privado con invitación y buzón de pedidos" />
      <v-card-text>
        <v-row dense>
          <v-col cols="12" md="5"><v-text-field :model-value="shopValue('name')" label="Nombre de la tienda" placeholder="Impresiones 3D" @update:model-value="setShop('name', $event)" /></v-col>
          <v-col cols="12" md="7">
            <v-text-field
              :model-value="shopValue('welcome')"
              label="Texto de bienvenida"
              placeholder="Piezas impresas en casa, una a una…"
              hint="Bajo el saludo, en la portada de la tienda"
              persistent-hint
              @update:model-value="setShop('welcome', $event)"
            />
          </v-col>
          <v-col cols="12">
            <div class="d-flex flex-wrap align-start ga-2">
              <v-text-field
                :model-value="shopValue('endpoint')"
                label="Buzón de pedidos"
                placeholder="https://buzon-impresiones.<cuenta>.workers.dev"
                hint="Dirección del worker de Cloudflare que recibe los pedidos"
                persistent-hint
                class="flex-grow-1"
                @update:model-value="setShop('endpoint', $event)"
              />
              <v-btn variant="tonal" class="mt-2" :loading="bProbing" :disabled="!shopValue('endpoint').trim()" @click="probe">Probar</v-btn>
            </div>
            <div v-if="sProbe" class="text-body-2 mt-2">{{ sProbe }}</div>
          </v-col>
        </v-row>
        <div class="text-body-2 text-medium-emphasis mt-2">
          {{ sPublished ? `Publicada el ${formatDate(sPublished)}` : 'Sin publicar' }} · {{ iInvites === 1 ? '1 invitación activa' : `${iInvites} invitaciones activas` }}.
          Nombre, texto, buzón, invitaciones y códigos se publican solos al guardarlos; las fichas, con «Publicar tienda» en Galería.
        </div>
        <ShopLiveChip class="mt-2" />
        <div class="d-flex flex-wrap ga-2 mt-3">
          <v-btn variant="text" size="small" :href="`${REPO_URL}/README.md`" target="_blank" rel="noopener">Cómo crear el buzón</v-btn>
          <v-btn variant="text" size="small" :href="`${REPO_URL}/buzon.js`" target="_blank" rel="noopener">Código del buzón</v-btn>
        </div>
      </v-card-text>
    </v-card>

    <v-card border flat class="mb-4">
      <v-card-item :prepend-icon="mdiLock" title="Acceso" subtitle="Token de GitHub cifrado con la contraseña de la app" />
      <v-card-text>
        <div class="text-body-2 mb-3">
          <template v-if="oAuth.dTokenExpires">
            El token caduca el <strong>{{ formatDate(oAuth.dTokenExpires) }}</strong>
            <span v-if="iTokenDays !== null"> ({{ iTokenDays >= 0 ? `faltan ${iTokenDays} días` : 'caducado' }})</span>.
          </template>
          <template v-else>Token sin fecha de caducidad, indíquelo para obtener un recordatorio 30 días antes.</template>
        </div>
        <div class="d-flex flex-wrap ga-2">
          <v-btn :prepend-icon="mdiKey" variant="tonal" @click="(bTokenDialog = true), (sAccessError = '')">Cambiar token</v-btn>
          <v-btn :prepend-icon="mdiLock" variant="tonal" @click="(bPasswordDialog = true), (sAccessError = '')">Cambiar contraseña</v-btn>
        </div>
        <v-alert v-if="sAccessDone" type="success" variant="tonal" density="compact" class="mt-3" closable @click:close="sAccessDone = ''">
          {{ sAccessDone }} Visible en el resto de dispositivos tras la publicación (1 minuto aprox.).
        </v-alert>
      </v-card-text>
    </v-card>

    <p class="text-caption text-medium-emphasis mb-4">Versión de la app {{ sBuild }}.</p>

    <!-- Sticky save bar -->
    <v-slide-y-reverse-transition>
      <v-sheet v-if="bDirty" border rounded="lg" elevation="4" class="save-bar pa-3 d-flex align-center flex-wrap ga-2">
        <div class="flex-grow-1 text-body-2" style="min-width: 200px">
          <div v-if="aErrors.length === 0">Cambios sin guardar.</div>
          <div v-for="sError in aErrors" v-else :key="sError" class="text-error">{{ sError }}</div>
        </div>
        <div class="d-flex ga-2 ml-auto">
          <v-btn variant="text" @click="discard">Descartar</v-btn>
          <v-btn color="primary" :loading="bSaving" :disabled="aErrors.length > 0" @click="save">Guardar</v-btn>
        </div>
      </v-sheet>
    </v-slide-y-reverse-transition>

    <v-snackbar v-model="bSavedToast" timeout="2500" color="success">Guardado. Subida a GitHub en segundo plano.</v-snackbar>

    <!-- Dialogs -->
    <v-dialog v-model="bTokenDialog" max-width="460">
      <v-card title="Cambiar token de GitHub">
        <v-card-text>
          <p class="text-body-2 mb-4">Debe tener acceso a los dos repositorios con permiso <em>Contents: read and write</em>.</p>
          <v-text-field v-model="sNewToken" label="Token nuevo" placeholder="github_pat_…" autocomplete="off" class="mb-3" />
          <v-text-field v-model="sNewTokenExpires" type="date" label="Caducidad (opcional)" />
          <v-alert v-if="sAccessError" type="error" variant="tonal" density="compact" class="mt-3">{{ sAccessError }}</v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="bTokenDialog = false">Cancelar</v-btn>
          <v-btn color="primary" :loading="bAccessBusy" @click="replaceToken">Cambiar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="bPasswordDialog" max-width="460">
      <v-card title="Cambiar contraseña">
        <v-card-text>
          <v-text-field v-model="sOldPassword" type="password" label="Contraseña actual" autocomplete="current-password" class="mb-3" />
          <v-text-field v-model="sNewPassword" type="password" label="Nueva (mín. 12)" autocomplete="new-password" class="mb-3" />
          <v-text-field v-model="sNewPasswordRepeat" type="password" label="Repetir la nueva" autocomplete="new-password" />
          <v-alert v-if="sAccessError" type="error" variant="tonal" density="compact" class="mt-3">{{ sAccessError }}</v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="bPasswordDialog = false">Cancelar</v-btn>
          <v-btn color="primary" :loading="bAccessBusy" @click="changePassword">Cambiar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
  <v-skeleton-loader v-else type="article, article" />
</template>

<style scoped>
.save-bar {
  position: sticky;
  /* Stay above the mobile bottom navigation (Vuetify exposes its height) */
  bottom: calc(var(--v-layout-bottom, 0px) + 12px);
  z-index: 5;
}
</style>
