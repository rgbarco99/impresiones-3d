<script setup lang="ts">
/* Data protection where customers give their details: the basic information (first layer)
   and, one tap away, the whole notice (second layer). With bLinkOnly, only the link. */
import { mdiClose } from '@mdi/js'
import { computed, ref } from 'vue'
import { useDisplay } from 'vuetify'
import { privacyBasic, privacyFull, type PrivacyOwner } from '../domain/privacy'

const oProps = defineProps<{ oOwner: PrivacyOwner; bLinkOnly?: boolean }>()
const { smAndDown } = useDisplay()
const bFull = ref(false)
const aBasic = computed(() => privacyBasic(oProps.oOwner))
const aFull = computed(() => privacyFull(oProps.oOwner))
</script>

<template>
  <button v-if="bLinkOnly" type="button" class="privacy-link" @click="bFull = true">Privacidad</button>
  <section v-else class="privacy" aria-label="Protección de datos">
    <div class="privacy__title">Protección de datos</div>
    <dl class="privacy__list">
      <template v-for="oRow in aBasic" :key="oRow.sLabel">
        <dt>{{ oRow.sLabel }}</dt>
        <dd>{{ oRow.sText }}</dd>
      </template>
    </dl>
    <button type="button" class="privacy-link" @click="bFull = true">Más información</button>
  </section>

  <v-dialog v-model="bFull" :fullscreen="smAndDown" max-width="560" scrollable>
    <div class="privacy-full">
      <div class="privacy-full__head">
        <h2>Privacidad</h2>
        <button type="button" class="privacy-full__close" aria-label="Cerrar" @click="bFull = false"><v-icon :icon="mdiClose" /></button>
      </div>
      <div class="privacy-full__body">
        <section v-for="oSection in aFull" :key="oSection.sTitle">
          <h3>{{ oSection.sTitle }}</h3>
          <p v-for="sParagraph in oSection.aParagraphs" :key="sParagraph">{{ sParagraph }}</p>
        </section>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.privacy {
  margin-top: 18px;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(31, 35, 42, 0.04);
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--muted, #5d6370);
}
.privacy__title {
  font-weight: 600;
  color: var(--ink, #1f232a);
  margin-bottom: 6px;
}
.privacy__list {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 2px 10px;
  margin: 0;
}
.privacy__list dt {
  font-weight: 600;
}
.privacy__list dd {
  margin: 0;
}
.privacy-link {
  margin-top: 6px;
  padding: 0;
  background: none;
  border: 0;
  font: inherit;
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.privacy-full {
  display: flex;
  flex-direction: column;
  max-height: 100%;
  background: #fff;
  color: #1f232a;
  border-radius: 20px;
  font-family: 'Archivo Variable', system-ui, sans-serif;
  overflow: hidden;
}
.privacy-full__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 18px 20px 8px;
}
.privacy-full__head h2 {
  font-size: 1.25rem;
  font-weight: 700;
  margin: 0;
}
.privacy-full__close {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 50%;
  background: none;
  cursor: pointer;
}
.privacy-full__body {
  overflow-y: auto;
  padding: 4px 20px 22px;
  font-size: 0.875rem;
  line-height: 1.55;
}
.privacy-full__body h3 {
  font-size: 0.9375rem;
  font-weight: 600;
  margin: 16px 0 4px;
}
.privacy-full__body p {
  margin: 0 0 6px;
}
@media (max-width: 420px) {
  .privacy__list {
    grid-template-columns: 1fr;
  }
  .privacy__list dd {
    margin-bottom: 4px;
  }
}
</style>
