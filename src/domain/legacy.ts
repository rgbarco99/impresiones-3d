/* Records saved by older versions, read as the current ones expect them. */

import { currentCircle } from './pricing'
import type { DataSet } from './types'

/** Customers, sales and hand-typed quote prices on a retired tier move to the tier that took its rule. */
export function withCurrentCircles(oData: DataSet): DataSet {
  const bRetired = (sKey: string) => currentCircle(sKey) !== sKey
  const bCustomers = oData.customers.some((oCustomer) => bRetired(oCustomer.circle))
  const bSales = oData.sales.some((oSale) => bRetired(oSale.circle))
  const bQuotes = oData.quotes.some((oQuote) => Object.keys(oQuote.prices ?? {}).some(bRetired))
  if (!bCustomers && !bSales && !bQuotes) return oData
  return {
    ...oData,
    customers: bCustomers ? oData.customers.map((oCustomer) => (bRetired(oCustomer.circle) ? { ...oCustomer, circle: currentCircle(oCustomer.circle) } : oCustomer)) : oData.customers,
    sales: bSales ? oData.sales.map((oSale) => (bRetired(oSale.circle) ? { ...oSale, circle: currentCircle(oSale.circle) } : oSale)) : oData.sales,
    quotes: bQuotes
      ? oData.quotes.map((oQuote) => {
          if (!oQuote.prices || !Object.keys(oQuote.prices).some(bRetired)) return oQuote
          const oPrices = Object.fromEntries(Object.entries(oQuote.prices).map(([sKey, fPrice]) => [currentCircle(sKey), fPrice]))
          return { ...oQuote, prices: oPrices }
        })
      : oData.quotes,
  }
}
