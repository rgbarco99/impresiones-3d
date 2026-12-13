<script setup lang="ts">
/* In the editor header, next to the status: the open order a piece (or a single print) is
   made for. Only the parent has an order; its parts follow it. */
import { computed } from 'vue'
import { orderChoices, type OrderChoice } from '../domain/orderLines'
import type { Project } from '../domain/types'
import { useDataStore } from '../stores/data'

const sValue = defineModel<string>({ required: true }) // «saleId|lineId», '' for none
const oProps = defineProps<{ oCurrent?: Pick<Project, 'saleId' | 'saleLine'> }>()
const oDataStore = useDataStore()
const aChoices = computed<OrderChoice[]>(() => (oDataStore.oData ? orderChoices(oDataStore.oData, oProps.oCurrent) : []))
</script>

<template>
  <v-select
    v-model="sValue"
    :items="aChoices"
    item-title="sTitle"
    item-value="sValue"
    label="Pedido"
    density="compact"
    class="editor__order"
    :no-data-text="'Ningún pedido abierto'"
  >
    <template #item="{ props: oItemProps, item }">
      <v-list-item v-bind="oItemProps" :subtitle="(item as OrderChoice).sSubtitle" />
    </template>
  </v-select>
</template>
