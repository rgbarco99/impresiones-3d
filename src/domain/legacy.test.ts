import { describe, expect, it } from 'vitest'
import { withCurrentCircles } from './legacy'
import type { DataSet } from './types'

describe('records on the retired tier', () => {
  it('move to Amigo, which took its rule; the rest stays as it is', () => {
    const oData = {
      customers: [{ id: 'a', circle: 'friendOfFriend' }, { id: 'b', circle: 'family' }],
      sales: [{ id: 's', circle: 'friendOfFriend' }],
      quotes: [{ id: 'q', prices: { friendOfFriend: 7, customer: 9 } }],
    } as unknown as DataSet
    const oCurrent = withCurrentCircles(oData)
    expect(oCurrent.customers.map((oCustomer) => oCustomer.circle)).toEqual(['friend', 'family'])
    expect(oCurrent.sales[0].circle).toBe('friend')
    expect(oCurrent.quotes[0].prices).toEqual({ friend: 7, customer: 9 })
    const oClean = { customers: [{ id: 'b', circle: 'family' }], sales: [], quotes: [] } as unknown as DataSet
    expect(withCurrentCircles(oClean)).toBe(oClean)
  })
})
