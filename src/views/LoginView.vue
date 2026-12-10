<script setup lang="ts">
import { mdiEye, mdiEyeOff, mdiGithub, mdiLock, mdiPrinter3dNozzle } from '@mdi/js'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_REPO, DATA_REPO, GITHUB_OWNER } from '../config'
import { useAuthStore } from '../stores/auth'

const oAuth = useAuthStore()
const oRoute = useRoute()
const oRouter = useRouter()

const sPassword = ref('')
const sPasswordRepeat = ref('')
const sNewToken = ref('')
const sTokenExpires = ref('')
const bRemember = ref(true)
const bShowPassword = ref(false)
const bBusy = ref(false)
const sError = ref('')

const bSetupMode = computed(() => oAuth.bNeedsSetup)

const goToApp = async () => {
  const sRedirect = typeof oRoute.query.redirect === 'string' ? oRoute.query.redirect : '/'
  await oRouter.replace(sRedirect)
}

const submitLogin = async () => {
  if (!sPassword.value) return
  bBusy.value = true
  sError.value = ''
  try {
    const bOk = await oAuth.login(sPassword.value, bRemember.value)
    if (bOk) await goToApp()
    else {
      sError.value = 'Contraseña incorrecta.'
      sPassword.value = ''
    }
  } finally {
    bBusy.value = false
  }
}

const submitSetup = async () => {
  sError.value = ''
  if (sPassword.value.length < 12) return void (sError.value = 'Mínimo 12 caracteres.')
  if (sPassword.value !== sPasswordRepeat.value) return void (sError.value = 'Las contraseñas no coinciden.')
  const sToken = sNewToken.value.trim()
  if (!/^(ghp_|github_pat_)/.test(sToken)) return void (sError.value = 'El token debe empezar por github_pat_ o ghp_.')
  bBusy.value = true
  try {
    await oAuth.setup(sPassword.value, sToken, sTokenExpires.value || undefined)
    await goToApp()
  } catch (oError) {
    sError.value = oError instanceof Error ? oError.message : String(oError)
  } finally {
    bBusy.value = false
  }
}
</script>

<template>
  <v-container class="fill-height d-flex align-center justify-center py-8">
    <v-card width="100%" max-width="440" class="pa-2" border flat>
      <v-card-item class="text-center pt-6">
        <v-icon :icon="mdiPrinter3dNozzle" size="40" color="primary" class="mb-2" />
        <v-card-title class="text-h5">Impresiones 3D</v-card-title>
        <v-card-subtitle>{{ bSetupMode ? 'Configuración inicial' : 'Acceso con contraseña' }}</v-card-subtitle>
      </v-card-item>

      <v-card-text v-if="!oAuth.bConfigLoaded" class="text-center py-8">
        <v-progress-circular indeterminate color="primary" />
      </v-card-text>

      <!-- Login -->
      <v-card-text v-else-if="!bSetupMode">
        <v-form @submit.prevent="submitLogin">
          <v-text-field
            v-model="sPassword"
            label="Contraseña"
            :type="bShowPassword ? 'text' : 'password'"
            :prepend-inner-icon="mdiLock"
            :append-inner-icon="bShowPassword ? mdiEyeOff : mdiEye"
            autocomplete="current-password"
            autofocus
            :error-messages="sError"
            @click:append-inner="bShowPassword = !bShowPassword"
          />
          <v-checkbox v-model="bRemember" label="Recordar en este dispositivo" density="compact" hide-details class="mt-2" />
          <v-btn type="submit" color="primary" block size="large" class="mt-4" :loading="bBusy" :disabled="!sPassword">Entrar</v-btn>
        </v-form>
      </v-card-text>

      <!-- First-run setup -->
      <v-card-text v-else>
        <p class="text-body-2 mb-4">
          Acceso sin configurar. Se necesita una contraseña para la app y un token de GitHub con acceso a
          <code>{{ GITHUB_OWNER }}/{{ APP_REPO }}</code> y <code>{{ GITHUB_OWNER }}/{{ DATA_REPO }}</code>
          (permiso <em>Contents: read and write</em>). El token se guarda cifrado con la contraseña.
        </p>
        <v-form @submit.prevent="submitSetup">
          <v-text-field v-model="sPassword" label="Contraseña de la app (mín. 12)" type="password" autocomplete="new-password" class="mb-3" />
          <v-text-field v-model="sPasswordRepeat" label="Repetir contraseña" type="password" autocomplete="new-password" class="mb-3" />
          <v-text-field v-model="sNewToken" label="Token de GitHub" placeholder="github_pat_…" :prepend-inner-icon="mdiGithub" autocomplete="off" class="mb-3" />
          <v-text-field v-model="sTokenExpires" label="Caducidad del token (opcional)" type="date" hint="Permite un recordatorio 30 días antes de que caduque" persistent-hint />
          <v-alert v-if="sError" type="error" variant="tonal" density="compact" class="mt-4">{{ sError }}</v-alert>
          <v-btn type="submit" color="primary" block size="large" class="mt-5" :loading="bBusy">Configurar</v-btn>
        </v-form>
      </v-card-text>
    </v-card>
  </v-container>
</template>
