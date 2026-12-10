<script setup lang="ts">
withDefaults(defineProps<{ sColor?: string; iSize?: number }>(), { sColor: '', iSize: 20 })
</script>

<template>
  <span
    class="swatch"
    :style="{ width: `${iSize}px`, height: `${iSize}px`, background: sColor || 'transparent' }"
    :class="{ 'swatch--empty': !sColor }"
    aria-hidden="true"
  />
</template>

<style scoped>
.swatch {
  display: inline-block;
  flex: none;
  border-radius: 50%;
  border: 1px solid rgba(var(--v-border-color), 0.35);
}
.swatch--empty {
  background: repeating-linear-gradient(45deg, transparent 0 3px, rgba(var(--v-border-color), 0.25) 3px 6px) !important;
}
</style>
