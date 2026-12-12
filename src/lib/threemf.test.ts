import { describe, expect, it } from 'vitest'
import { modelUrlOf } from './threemf'

describe('link of the model in the .3mf metadata', () => {
  it('takes a link to a model site and leaves image servers out', () => {
    expect(modelUrlOf({ DesignerCover: 'https://makerworld.bblmw.com/makerworld/model/x.jpg', Description: 'Remix de https://www.printables.com/model/123-gato.' })).toBe(
      'https://www.printables.com/model/123-gato',
    )
    expect(modelUrlOf({ Origin: 'https://makerworld.com/es/models/3583443-gta-6#profileId-4103545' })).toBe('https://makerworld.com/es/models/3583443-gta-6#profileId-4103545')
  })
  it('builds the MakerWorld page from its ids, and finds nothing otherwise', () => {
    expect(modelUrlOf({ DesignModelId: '3339362', DesignProfileId: '3700000' })).toBe('https://makerworld.com/es/models/3339362#profileId-3700000')
    expect(modelUrlOf({ Designer: 'Studio Wymr', License: 'BY-NC-SA' })).toBeUndefined()
  })
})
