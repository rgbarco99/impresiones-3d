/* Data protection (RGPD and LOPDGDD) for the shop: the notice customers read where they give
   their details, in two layers (art. 11 LOPDGDD: who, what for, rights, and where the rest is),
   the record of the processing for Ventas, and what is kept and for how long. */

import type { Customer, Order, ShopSettings } from './types'

export interface PrivacyOwner {
  owner: string // name of whoever decides on the data
  email: string // where rights are exercised
}

/** Months a closed order keeps its phone and address. */
export const ORDER_DATA_MONTHS = 12

export const privacyOwner = (oShop: Pick<ShopSettings, 'owner' | 'ownerEmail'> | undefined): PrivacyOwner | null =>
  oShop?.owner?.trim() && oShop.ownerEmail?.trim() ? { owner: oShop.owner.trim(), email: oShop.ownerEmail.trim() } : null

/** First layer, shown where the details are given (order and «Solicitar pieza»). */
export function privacyBasic(oOwner: PrivacyOwner): { sLabel: string; sText: string }[] {
  return [
    { sLabel: 'Responsable', sText: oOwner.owner },
    { sLabel: 'Finalidad', sText: 'Preparar, entregar y cobrar el pedido, responder a la solicitud y avisar de su estado.' },
    { sLabel: 'Legitimación', sText: 'El propio pedido o solicitud.' },
    { sLabel: 'Destinatarios', sText: 'Nadie. Se guardan en servicios de GitHub y Cloudflare.' },
    { sLabel: 'Derechos', sText: `Acceso, rectificación, supresión y los demás del RGPD, escribiendo a ${oOwner.email}.` },
  ]
}

/** Second layer: the whole notice. */
export function privacyFull(oOwner: PrivacyOwner): { sTitle: string; aParagraphs: string[] }[] {
  return [
    {
      sTitle: 'Quién trata los datos',
      aParagraphs: [`${oOwner.owner}, contacto: ${oOwner.email}. Venta ocasional de piezas impresas en 3D a familia y amigos, con invitación y sin actividad profesional.`],
    },
    {
      sTitle: 'Qué datos y para qué',
      aParagraphs: [
        'Nombre, teléfono, forma de entrega, dirección (solo en envíos), comentarios y piezas pedidas; en «Solicitar pieza», además, el enlace y la descripción.',
        'Se usan para preparar, entregar y cobrar los pedidos, responder a las solicitudes y avisar de su estado, también por mensaje o llamada al teléfono indicado. No se usan para publicidad ni para elaborar perfiles.',
      ],
    },
    {
      sTitle: 'Base jurídica',
      aParagraphs: ['La ejecución del pedido o de la solicitud (artículo 6.1.b del RGPD). Sin estos datos el pedido no se puede preparar ni entregar.'],
    },
    {
      sTitle: 'Cuánto tiempo',
      aParagraphs: [
        `Mientras el pedido está abierto y, después, como máximo ${ORDER_DATA_MONTHS} meses desde que se cierra, para atender dudas o reclamaciones.`,
        'El teléfono y la dirección también quedan en la ficha de cliente para no pedirlos en cada pedido, hasta que se pida su supresión.',
      ],
    },
    {
      sTitle: 'Quién más los ve',
      aParagraphs: [
        'No se ceden a nadie. Se guardan en un repositorio privado de GitHub y los pedidos llegan a través de un servicio de Cloudflare; la tienda se sirve desde GitHub Pages. Estos proveedores pueden tratar datos en EE. UU. con las garantías del Marco de Privacidad de Datos UE-EE. UU.',
        'La tienda no publica ni muestra estos datos: del teléfono guardado solo enseña sus dos últimas cifras, y solo a quien tiene la invitación.',
      ],
    },
    {
      sTitle: 'Derechos',
      aParagraphs: [
        `Acceso, rectificación, supresión, oposición, limitación del tratamiento y portabilidad, escribiendo a ${oOwner.email}. Si la respuesta no es satisfactoria, se puede presentar una reclamación ante la Agencia Española de Protección de Datos (aepd.es).`,
      ],
    },
    {
      sTitle: 'En este dispositivo',
      aParagraphs: ['La tienda guarda en el navegador la invitación, el pedido en curso y los encargos abiertos, para no pedirlos de nuevo. No usa cookies de seguimiento ni analítica.'],
    },
  ]
}

/** Record of the processing (art. 30 RGPD), shown in Ventas → Privacidad. */
export function privacyRecord(oOwner: PrivacyOwner | null): { sLabel: string; sText: string }[] {
  return [
    { sLabel: 'Responsable', sText: oOwner ? `${oOwner.owner} (${oOwner.email})` : 'Sin indicar' },
    { sLabel: 'Actividad', sText: 'Venta ocasional de impresiones 3D a familia y amigos, por invitación.' },
    { sLabel: 'Finalidad', sText: 'Pedidos y solicitudes: preparar, entregar, cobrar y avisar de su estado.' },
    { sLabel: 'Base jurídica', sText: 'Ejecución del pedido (art. 6.1.b RGPD).' },
    { sLabel: 'Interesados', sText: 'Clientes con invitación a la tienda.' },
    { sLabel: 'Datos', sText: 'Nombre, teléfono, dirección de envío, comentarios, piezas pedidas e importes.' },
    { sLabel: 'Encargados', sText: 'GitHub (repositorio privado y GitHub Pages) y Cloudflare (buzón de pedidos), en EE. UU. bajo el Marco de Privacidad de Datos UE-EE. UU.' },
    { sLabel: 'Conservación', sText: `Pedidos cerrados: teléfono y dirección ${ORDER_DATA_MONTHS} meses. Ficha de cliente: hasta que se pida su supresión.` },
    {
      sLabel: 'Seguridad',
      sText: 'Repositorio privado y acceso a la app con token cifrado; catálogo cifrado (AES-256-GCM) y solo con invitación; la tienda nunca recibe el teléfono ni la dirección guardados; límite de pedidos por conexión.',
    },
  ]
}

type ClosedOrder = Pick<Order, 'status' | 'phone' | 'address' | 'updatedAt' | 'saleId'>

/** Closed orders past the retention time that still keep a phone or an address. */
export function staleOrders<T extends ClosedOrder>(aOrders: T[], mSaleClosed: Map<string, string | undefined>, sNow: string): T[] {
  const oLimit = new Date(sNow)
  oLimit.setMonth(oLimit.getMonth() - ORDER_DATA_MONTHS)
  const sLimit = oLimit.toISOString()
  return aOrders.filter((oOrder) => {
    if (!oOrder.phone && !oOrder.address) return false
    // Rejected orders close when answered; accepted ones when their sale is delivered and paid
    const sClosedAt = oOrder.status === 'Rechazado' ? oOrder.updatedAt : oOrder.saleId ? mSaleClosed.get(oOrder.saleId) : undefined
    return !!sClosedAt && sClosedAt < sLimit
  })
}

/** What is kept about a customer, for a request of access. */
export function customerData(oCustomer: Customer, aOrders: Order[]): Record<string, unknown> {
  return {
    nombre: oCustomer.name,
    ...(oCustomer.contact ? { contacto: oCustomer.contact } : {}),
    ...(oCustomer.address ? { direccion: oCustomer.address } : {}),
    ...(oCustomer.notes ? { notas: oCustomer.notes } : {}),
    pedidos: aOrders
      .filter((oOrder) => oOrder.customerId === oCustomer.id)
      .map((oOrder) => ({
        numero: oOrder.number,
        fecha: oOrder.createdAt.slice(0, 10),
        nombre: oOrder.name,
        telefono: oOrder.phone,
        entrega: oOrder.delivery,
        ...(oOrder.address ? { direccion: oOrder.address } : {}),
        ...(oOrder.comment ? { comentario: oOrder.comment } : {}),
        ...(oOrder.link ? { enlace: oOrder.link } : {}),
        piezas: oOrder.items.map((oItem) => `${oItem.qty} × ${oItem.title}`),
        estado: oOrder.status,
      })),
  }
}
