/* Search boxes of the lists. Vuetify's clear button sets the model to null, not
   to '': the ref is typed string | null so the compiler rejects a bare .trim(). */

import { ref } from 'vue'

/** Normalised text to match against; '' when the box is empty or cleared. */
export const searchQuery = (sText: string | null | undefined): string => (sText ?? '').trim().toLocaleLowerCase('es')

export const useSearchText = () => ref<string | null>('')
