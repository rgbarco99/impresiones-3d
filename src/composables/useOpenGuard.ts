/* A dialog opened by a button can be closed by the second click of a double
   click, which lands outside it. For a moment after opening, outside clicks
   are ignored. */

import { ref, watch, type Ref } from 'vue'

export function useOpenGuard(bOpen: Ref<boolean>, iMs = 600): Ref<boolean> {
  const bGuard = ref(false)
  let iTimer: ReturnType<typeof setTimeout> | undefined
  watch(
    bOpen,
    (bIsOpen) => {
      clearTimeout(iTimer)
      bGuard.value = bIsOpen
      if (bIsOpen) iTimer = setTimeout(() => (bGuard.value = false), iMs)
    },
    { immediate: true },
  )
  return bGuard
}
