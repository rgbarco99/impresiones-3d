<script setup lang="ts">
/* A shop photo: a web address, a photo of the data repo (preview only) or an
   encrypted file of the shop, decrypted in the browser with its own key. */
import { ref, watch } from 'vue'
import { SHOP_URL } from '../../config'
import type { ShopPhoto } from '../../domain/shopCatalog'
import { resolvePhoto, sizedPhotoUrl } from '../../lib/photos'
import { fromBase64, openBytes } from '../../lib/shopCrypto'

const oProps = withDefaults(defineProps<{ oPhoto?: ShopPhoto; iWidth?: number; sAlt?: string; bContain?: boolean }>(), { iWidth: 640, sAlt: '' })

// Decrypted files are kept for the whole visit
const mDecrypted = new Map<string, Promise<string | null>>()
async function decrypt(oPhoto: { file: string; key: string; iv: string }): Promise<string | null> {
  try {
    const oResponse = await fetch(`${SHOP_URL}${oPhoto.file}`)
    if (!oResponse.ok) return null
    const aCipher = new Uint8Array(await oResponse.arrayBuffer())
    let sBinary = ''
    for (let iIndex = 0; iIndex < aCipher.length; iIndex += 0x8000) sBinary += String.fromCharCode(...aCipher.subarray(iIndex, iIndex + 0x8000))
    const aPlain = await openBytes(fromBase64(oPhoto.key), { iv: oPhoto.iv, data: btoa(sBinary) })
    return URL.createObjectURL(new Blob([aPlain], { type: 'image/webp' }))
  } catch {
    return null
  }
}

const sSrc = ref('')
const bFailed = ref(false)
watch(
  () => oProps.oPhoto,
  async (oPhoto) => {
    bFailed.value = false
    sSrc.value = ''
    if (!oPhoto) return
    if ('url' in oPhoto) return void (sSrc.value = sizedPhotoUrl(oPhoto.url, oProps.iWidth))
    if ('local' in oPhoto) {
      sSrc.value = (await resolvePhoto(oPhoto.local)) ?? ''
      bFailed.value = !sSrc.value
      return
    }
    let oPending = mDecrypted.get(oPhoto.file)
    if (!oPending) {
      oPending = decrypt(oPhoto)
      mDecrypted.set(oPhoto.file, oPending)
    }
    const sUrl = await oPending
    if (oProps.oPhoto === oPhoto) {
      sSrc.value = sUrl ?? ''
      bFailed.value = !sUrl
    }
  },
  { immediate: true },
)
</script>

<template>
  <img v-if="sSrc && !bFailed" :src="sSrc" :alt="sAlt" loading="lazy" class="shop-picture" :class="{ 'shop-picture--contain': bContain }" @error="bFailed = true" />
  <slot v-else name="fallback" />
</template>

<style scoped>
.shop-picture {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.shop-picture--contain {
  object-fit: contain;
}
</style>
