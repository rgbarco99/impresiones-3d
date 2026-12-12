/* Buzón de pedidos de la tienda de Impresiones 3D (Cloudflare Worker).
Generado desde worker/src/index.ts con «npm run build:worker»; instrucciones en worker/README.md.
Variables: GITHUB_TOKEN (secreto), GITHUB_REPO, ALLOWED_ORIGINS. */
// src/domain/shop.ts
var ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newCode(iLength = 12) {
	const aBytes = crypto.getRandomValues(new Uint8Array(iLength));
	return Array.from(aBytes, (iByte) => ALPHABET[iByte % 31]).join("");
}
/** Upper case without spaces or dashes: "abcd-efgh" and "ABCDEFGH" are the same code. */
var normalizeCode = (sCode) => sCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
var newOrderNumber = () => `P-${newCode(5)}`;
var cents = (fValue) => Math.round(fValue * 100) / 100;
function cartTotals(aLines, oTerms, fDiscountPct = 0) {
	const iUnits = aLines.reduce((iSum, oLine) => iSum + Math.max(0, oLine.qty), 0);
	const fSubtotal = cents(aLines.reduce((fSum, oLine) => fSum + Math.max(0, oLine.qty) * oLine.unitPrice, 0));
	if (iUnits === 0) return {
		iUnits,
		fSubtotal: 0,
		fFee: 0,
		fTopUp: 0,
		fDiscount: 0,
		fTotal: 0
	};
	const fTopUp = cents(Math.max(0, oTerms.minOrder - fSubtotal - oTerms.fee));
	const fFee = cents(oTerms.fee + fTopUp);
	const fDiscount = cents((fSubtotal + fFee) * Math.min(100, Math.max(0, fDiscountPct)) / 100);
	return {
		iUnits,
		fSubtotal,
		fFee,
		fTopUp,
		fDiscount,
		fTotal: cents(fSubtotal + fFee - fDiscount)
	};
}
/** Orders that used a code; rejected ones give the use back. */
var discountUses = (sCode, aOrders) => aOrders.filter((oOrder) => oOrder.discountCode && normalizeCode(oOrder.discountCode) === normalizeCode(sCode) && oOrder.status !== "Rechazado").length;
function checkDiscount(sCode, aCodes, aOrders, sCustomerId, sToday) {
	const sWanted = normalizeCode(sCode);
	const oCode = aCodes.find((oCandidate) => normalizeCode(oCandidate.code) === sWanted);
	if (!sWanted || !oCode || !oCode.active || oCode.customerId && oCode.customerId !== sCustomerId) return {
		bOk: false,
		fPct: 0,
		sReason: "Código de descuento no válido."
	};
	if (oCode.validUntil && sToday > oCode.validUntil) return {
		bOk: false,
		fPct: 0,
		sReason: "El código de descuento ha caducado."
	};
	if (oCode.maxUses !== null && discountUses(oCode.code, aOrders) >= oCode.maxUses) return {
		bOk: false,
		fPct: 0,
		sReason: "El código de descuento ya se ha usado."
	};
	return {
		bOk: true,
		fPct: Math.min(100, Math.max(0, oCode.pct)),
		oCode
	};
}
var text = (oValue, iMax) => typeof oValue === "string" ? oValue.trim().slice(0, iMax) : "";
/** Finds the customer of an invitation code that is still valid. */
var customerOfCode = (sCode, aCustomers) => {
	const sWanted = normalizeCode(sCode);
	return sWanted ? aCustomers.find((oCustomer) => oCustomer.invite && !oCustomer.invite.revoked && normalizeCode(oCustomer.invite.code) === sWanted) : void 0;
};
/** Checks a request against the private data and builds the order, or says why not. */
function checkOrder(oRequest, oContext) {
	const fail = (iStatus, sMessage) => ({
		bOk: false,
		iStatus,
		sMessage
	});
	const oCustomer = customerOfCode(text(oRequest.code, 40), oContext.aCustomers);
	if (!oCustomer) return fail(403, "La invitación no es válida. Pedir un enlace nuevo a quien lo compartió.");
	const oSnapshot = oContext.oSnapshot;
	const oTerms = oSnapshot?.tiers[oCustomer.circle];
	if (!oSnapshot || !oTerms) return fail(503, "La tienda no está publicada todavía.");
	const sName = text(oRequest.name, 80);
	const sPhone = text(oRequest.phone, 30);
	const sAddress = text(oRequest.address, 300);
	const sComment = text(oRequest.comment, 1e3);
	const sDelivery = oRequest.delivery === "envio" ? "envio" : "mano";
	if (!sName) return fail(400, "Falta el nombre.");
	if (sPhone.replace(/\D/g, "").length < 6) return fail(400, "El teléfono no parece correcto.");
	if (sDelivery === "envio" && !sAddress) return fail(400, "Falta la dirección de envío.");
	const aRequested = Array.isArray(oRequest.items) ? oRequest.items : [];
	if (aRequested.length === 0 || aRequested.length > 50) return fail(400, "El carrito está vacío.");
	const aItems = [];
	for (const oLine of aRequested) {
		const iQty = Math.round(Number(oLine?.qty));
		const oItem = typeof oLine?.id === "string" ? oSnapshot.items[oLine.id] : void 0;
		const fPrice = oItem?.prices[oCustomer.circle];
		if (!oItem || fPrice === void 0) return fail(409, "Un producto ya no está disponible. Recargar el catálogo.");
		if (!(iQty >= 1 && iQty <= 99)) return fail(400, "Cantidad no válida.");
		const oSame = aItems.find((oCandidate) => oCandidate.itemId === oLine.id);
		if (oSame) oSame.qty = Math.min(99, oSame.qty + iQty);
		else aItems.push({
			itemId: oLine.id,
			title: oItem.title,
			qty: iQty,
			unitPrice: fPrice
		});
	}
	let oDiscount = {
		bOk: true,
		fPct: 0
	};
	const sDiscount = text(oRequest.discount, 40);
	if (sDiscount) {
		oDiscount = checkDiscount(sDiscount, oContext.aDiscounts, oContext.aOrders, oCustomer.id, oContext.sToday);
		if (!oDiscount.bOk) return fail(409, oDiscount.sReason);
	}
	const oTotals = cartTotals(aItems, oTerms, oDiscount.fPct);
	if (typeof oRequest.expectedTotal === "number" && Math.abs(oRequest.expectedTotal - oTotals.fTotal) > .004) return fail(409, "Los precios han cambiado. Recargar el catálogo para ver los nuevos.");
	return {
		bOk: true,
		oOrder: {
			id: oContext.sId,
			createdAt: oContext.sNow,
			updatedAt: oContext.sNow,
			number: newOrderNumber(),
			customerId: oCustomer.id,
			name: sName,
			phone: sPhone,
			delivery: sDelivery,
			...sDelivery === "envio" ? { address: sAddress } : {},
			...sComment ? { comment: sComment } : {},
			items: aItems,
			subtotal: oTotals.fSubtotal,
			fee: oTotals.fFee,
			...oDiscount.oCode ? { discountCode: oDiscount.oCode.code } : {},
			discountPct: oDiscount.fPct,
			discount: oTotals.fDiscount,
			total: oTotals.fTotal,
			status: "Nuevo"
		},
		oCustomer
	};
}
var MAX_CUSTOMER_ORDERS = 20;
/** The orders of whoever holds an invitation code, newest first; null when the code opens nothing. */
function customerOrders(sCode, aCustomers, aOrders, aSales) {
	const oCustomer = customerOfCode(sCode, aCustomers);
	if (!oCustomer) return null;
	return aOrders.filter((oOrder) => oOrder.customerId === oCustomer.id).sort((oLeft, oRight) => oRight.createdAt.localeCompare(oLeft.createdAt)).slice(0, MAX_CUSTOMER_ORDERS).map((oOrder) => {
		const oSale = oOrder.saleId ? aSales.find((oCandidate) => oCandidate.id === oOrder.saleId) : void 0;
		const sState = oOrder.status === "Rechazado" ? "rejected" : oOrder.status === "Nuevo" ? "received" : oSale?.status === "Entregada" ? "delivered" : oSale?.status === "Lista" ? "ready" : "accepted";
		return {
			number: oOrder.number,
			createdAt: oOrder.createdAt,
			total: oOrder.total,
			state: sState,
			...oOrder.status === "Rechazado" && oOrder.reply?.trim() ? { reply: oOrder.reply.trim() } : {},
			items: oOrder.items.map((oItem) => ({
				title: oItem.title,
				qty: oItem.qty
			}))
		};
	});
}
// worker/src/index.ts
var VERSION = "2";
var MAX_BODY = 2e4;
var ORDERS_PATH = "data/orders.json";
var oEncoder = new TextEncoder();
var oDecoder = new TextDecoder();
function base64Utf8(sText) {
	const aBytes = oEncoder.encode(sText);
	let sBinary = "";
	for (let iIndex = 0; iIndex < aBytes.length; iIndex += 32768) sBinary += String.fromCharCode(...aBytes.subarray(iIndex, iIndex + 32768));
	return btoa(sBinary);
}
function utf8Base64(sBase64) {
	const sBinary = atob(sBase64.replace(/\s/g, ""));
	const aBytes = new Uint8Array(sBinary.length);
	for (let iIndex = 0; iIndex < sBinary.length; iIndex++) aBytes[iIndex] = sBinary.charCodeAt(iIndex);
	return oDecoder.decode(aBytes);
}
/** Today in Spain, as the app counts dates. */
var todayMadrid = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(/* @__PURE__ */ new Date());
function corsHeaders(oRequest, oEnv) {
	const aAllowed = (oEnv.ALLOWED_ORIGINS ?? "https://rgbarco99.github.io").split(",").map((sOrigin) => sOrigin.trim()).filter(Boolean);
	const sOrigin = oRequest.headers.get("Origin") ?? "";
	return {
		"Access-Control-Allow-Origin": aAllowed.includes(sOrigin) ? sOrigin : aAllowed[0] ?? "",
		"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type",
		"Access-Control-Max-Age": "86400",
		Vary: "Origin"
	};
}
var reply = (oRequest, oEnv, iStatus, oBody) => new Response(JSON.stringify(oBody), {
	status: iStatus,
	headers: {
		"Content-Type": "application/json; charset=utf-8",
		...corsHeaders(oRequest, oEnv)
	}
});
var mHits = /* @__PURE__ */ new Map();
function tooMany(sKey, iLimit = 5, iWindowMs = 6e5) {
	const iNow = Date.now();
	const oHit = mHits.get(sKey);
	if (!oHit || oHit.iReset < iNow) {
		mHits.set(sKey, {
			iCount: 1,
			iReset: iNow + iWindowMs
		});
		return false;
	}
	oHit.iCount++;
	return oHit.iCount > iLimit;
}
function github(oEnv, sPath, oInit = {}) {
	const sBase = (oEnv.GITHUB_API ?? "https://api.github.com").replace(/\/+$/, "");
	return fetch(`${sBase}/repos/${oEnv.GITHUB_REPO}/${sPath}`, {
		...oInit,
		headers: {
			Authorization: `Bearer ${oEnv.GITHUB_TOKEN}`,
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			"User-Agent": "impresiones-3d-buzon",
			...oInit.body ? { "Content-Type": "application/json" } : {}
		}
	});
}
async function readJson(oEnv, sPath) {
	const oResponse = await github(oEnv, `contents/${sPath}?ref=main`);
	if (oResponse.status === 404) return { value: null };
	if (!oResponse.ok) throw new Error(`GitHub ${oResponse.status} al leer ${sPath}`);
	const oFile = await oResponse.json();
	return {
		value: JSON.parse(utf8Base64(oFile.content)),
		sha: oFile.sha
	};
}
/** Writes a file if nobody changed it since it was read; false on a conflict. */
async function writeJson(oEnv, sPath, oValue, sSha, sMessage) {
	const oResponse = await github(oEnv, `contents/${sPath}`, {
		method: "PUT",
		body: JSON.stringify({
			message: sMessage,
			content: base64Utf8(`${JSON.stringify(oValue, null, 2)}\n`),
			branch: "main",
			...sSha ? { sha: sSha } : {}
		})
	});
	if (oResponse.status === 409 || oResponse.status === 422) return false;
	if (!oResponse.ok) throw new Error(`GitHub ${oResponse.status} al guardar ${sPath}`);
	return true;
}
async function placeOrder(oRequest, oEnv) {
	if (tooMany(oRequest.headers.get("CF-Connecting-IP") ?? "local")) return reply(oRequest, oEnv, 429, { error: "Demasiados pedidos seguidos. Volver a intentarlo en unos minutos." });
	const sBody = await oRequest.text();
	if (sBody.length > MAX_BODY) return reply(oRequest, oEnv, 413, { error: "Pedido demasiado grande." });
	let oBody;
	try {
		oBody = JSON.parse(sBody);
	} catch {
		return reply(oRequest, oEnv, 400, { error: "Pedido no válido." });
	}
	for (let iAttempt = 0; iAttempt < 4; iAttempt++) {
		const [oSettings, oCustomers, oDiscounts, oOrders] = await Promise.all([
			readJson(oEnv, "data/settings.json"),
			readJson(oEnv, "data/customers.json"),
			readJson(oEnv, "data/discounts.json"),
			readJson(oEnv, ORDERS_PATH)
		]);
		const aOrders = oOrders.value?.items ?? [];
		const sNow = (/* @__PURE__ */ new Date()).toISOString();
		const oCheck = checkOrder(oBody, {
			aCustomers: oCustomers.value?.items ?? [],
			aDiscounts: oDiscounts.value?.items ?? [],
			aOrders,
			oSnapshot: oSettings.value?.shop?.snapshot,
			sToday: todayMadrid(),
			sNow,
			sId: crypto.randomUUID()
		});
		if (!oCheck.bOk) return reply(oRequest, oEnv, oCheck.iStatus, { error: oCheck.sMessage });
		if (await writeJson(oEnv, ORDERS_PATH, {
			schemaVersion: oOrders.value?.schemaVersion ?? 1,
			items: [...aOrders, oCheck.oOrder]
		}, oOrders.sha, `tienda: pedido ${oCheck.oOrder.number} de ${oCheck.oCustomer.name}`)) return reply(oRequest, oEnv, 201, {
			number: oCheck.oOrder.number,
			total: oCheck.oOrder.total
		});
	}
	return reply(oRequest, oEnv, 503, { error: "El buzón está ocupado. Volver a intentarlo en unos segundos." });
}
/** «Tus pedidos» in the shop: the orders of the invitation holder and where they are. */
async function myOrders(oRequest, oEnv) {
	if (tooMany(`orders:${oRequest.headers.get("CF-Connecting-IP") ?? "local"}`, 30)) return reply(oRequest, oEnv, 429, { error: "Demasiadas consultas seguidas. Volver a intentarlo en unos minutos." });
	const sBody = await oRequest.text();
	if (sBody.length > 500) return reply(oRequest, oEnv, 413, { error: "Consulta no válida." });
	let sCode = "";
	try {
		sCode = String(JSON.parse(sBody).code ?? "");
	} catch {
		return reply(oRequest, oEnv, 400, { error: "Consulta no válida." });
	}
	const [oCustomers, oOrders, oSales] = await Promise.all([
		readJson(oEnv, "data/customers.json"),
		readJson(oEnv, ORDERS_PATH),
		readJson(oEnv, "data/sales.json")
	]);
	const aOrders = customerOrders(sCode, oCustomers.value?.items ?? [], oOrders.value?.items ?? [], oSales.value?.items ?? []);
	if (!aOrders) return reply(oRequest, oEnv, 403, { error: "Invitación no válida." });
	return reply(oRequest, oEnv, 200, { orders: aOrders });
}
/** For «Probar» in Ajustes: the token can read the data repo and the shop is published. */
async function health(oRequest, oEnv) {
	const oSettings = await readJson(oEnv, "data/settings.json");
	return reply(oRequest, oEnv, 200, {
		ok: true,
		version: VERSION,
		repo: oEnv.GITHUB_REPO,
		published: oSettings.value?.shop?.snapshot?.generatedAt ?? null
	});
}
var src_default = { async fetch(oRequest, oEnv) {
	const sPath = new URL(oRequest.url).pathname.replace(/\/+$/, "");
	try {
		if (oRequest.method === "OPTIONS") return new Response(null, {
			status: 204,
			headers: corsHeaders(oRequest, oEnv)
		});
		if (!oEnv.GITHUB_TOKEN || !oEnv.GITHUB_REPO) return reply(oRequest, oEnv, 500, { error: "El buzón no está configurado: faltan GITHUB_TOKEN o GITHUB_REPO." });
		if (oRequest.method === "POST" && sPath === "/pedido") return await placeOrder(oRequest, oEnv);
		if (oRequest.method === "POST" && sPath === "/mis-pedidos") return await myOrders(oRequest, oEnv);
		if (oRequest.method === "GET" && sPath === "/salud") return await health(oRequest, oEnv);
		return reply(oRequest, oEnv, 404, { error: "No encontrado." });
	} catch (oError) {
		return reply(oRequest, oEnv, 502, { error: `El buzón no pudo hablar con GitHub. ${oError instanceof Error ? oError.message : ""}`.trim() });
	}
} };
export { src_default as default };
