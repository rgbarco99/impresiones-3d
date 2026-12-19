/* Buzón de pedidos de la tienda de Impresiones 3D (Cloudflare Worker).
Generado desde worker/src/index.ts con «npm run build:worker»; instrucciones en worker/README.md.
Variables: GITHUB_TOKEN (secreto), GITHUB_REPO, ALLOWED_ORIGINS. */
// src/domain/orderLines.ts
var bLost = (oPrint) => oPrint.status === "Fallida" || oPrint.status === "Cancelada";
/** Made for this line: assigned to the sale and the line (or to the only line of an older sale). */
var forLine = (oItem, oSale, oLine) => oItem.saleId === oSale.id && (oItem.saleLine ? oItem.saleLine === oLine.id : oSale.lines.length === 1);
function pieceWork(oPiece, aPrints) {
	const mDone = /* @__PURE__ */ new Map();
	let bRunning = false;
	for (const oPrint of aPrints) {
		if (oPrint.projectId !== oPiece.id || bLost(oPrint)) continue;
		const sKey = `${oPrint.plateIndex ?? oPrint.title}`;
		mDone.set(sKey, (mDone.get(sKey) ?? false) || oPrint.status === "OK");
		bRunning ||= oPrint.status === "En curso";
	}
	const iDone = [...mDone.values()].filter(Boolean).length;
	return {
		sId: oPiece.id,
		sName: oPiece.name,
		bPiece: true,
		iUnits: Math.max(1, oPiece.units || 1),
		bDone: mDone.size > 0 && iDone === mDone.size,
		iDone,
		iTotal: mDone.size,
		bRunning
	};
}
var printWork = (oPrint) => ({
	sId: oPrint.id,
	sName: oPrint.title,
	bPiece: false,
	iUnits: Math.max(1, oPrint.units || 1),
	bDone: oPrint.status === "OK",
	iDone: Number(oPrint.status === "OK"),
	iTotal: 1,
	bRunning: oPrint.status === "En curso"
});
function lineWork(oSale, oLine, oData) {
	const aItems = [...oData.projects.filter((oPiece) => forLine(oPiece, oSale, oLine)).map((oPiece) => pieceWork(oPiece, oData.prints)), ...oData.prints.filter((oPrint) => !oPrint.projectId && !bLost(oPrint) && forLine(oPrint, oSale, oLine)).map(printWork)];
	const iUnits = Math.max(0, oLine.units || 0);
	const iMake = aItems.reduce((iSum, oItem) => iSum + oItem.iUnits, 0);
	const iFromStock = Math.min(iUnits, Math.max(0, oLine.fromStock ?? (iMake ? iUnits - iMake : iUnits)));
	const iMadeDone = aItems.filter((oItem) => oItem.bDone).reduce((iSum, oItem) => iSum + oItem.iUnits, 0);
	const aOpen = aItems.filter((oItem) => !oItem.bDone);
	const oCurrent = aOpen.find((oItem) => oItem.bRunning || oItem.iDone > 0) ?? aOpen[0];
	return {
		sLineId: oLine.id,
		sTitle: oLine.title,
		iUnits,
		iFromStock,
		iMake,
		iReady: Math.min(iUnits, iFromStock + iMadeDone),
		iSurplus: Math.max(0, iFromStock + iMake - iUnits),
		iSurplusReady: Math.max(0, iFromStock + iMadeDone - iUnits),
		aItems,
		...oCurrent ? { oCurrent } : {}
	};
}
/** Work behind every line of a sale; empty for sales that are not from a shop order and have nothing made for them. */
function saleWork(oSale, oData) {
	const bAssigned = oData.projects.some((oPiece) => oPiece.saleId === oSale.id) || oData.prints.some((oPrint) => !oPrint.projectId && oPrint.saleId === oSale.id);
	if (!oSale.orderId && !bAssigned) return [];
	return (oSale.lines ?? []).map((oLine) => lineWork(oSale, oLine, oData));
}
// src/domain/bambuColors.ts
var BAMBU_LINES = [
	"PLA Basic",
	"PLA Matte",
	"PLA Silk",
	"PLA Silk+",
	"PLA Marble",
	"PLA Sparkle",
	"PLA Tough",
	"PLA Aero",
	"PLA Glow",
	"PLA Dynamic",
	"PLA Galaxy",
	"PLA Wood",
	"PLA-CF",
	"ABS",
	"ASA",
	"ASA Aero",
	"ABS-GF",
	"ASA-CF",
	"PC",
	"PC FR",
	"PETG Translucent",
	"PETG HF",
	"PETG-CF",
	"PAHT-CF",
	"PA6-CF",
	"PPA-CF",
	"PA6-GF",
	"Support for PA/PET",
	"PVA",
	"Support for PLA/PETG",
	"Support for ABS",
	"PET-CF",
	"PPS-CF",
	"TPU 95A HF",
	"TPU 95A",
	"TPU for AMS",
	"PLA Lite",
	"PLA Translucent",
	"TPU 90A",
	"TPU 85A",
	"Support for PLA",
	"PLA Tough+",
	"PLA Metal",
	"PETG Basic",
	"PLA Pure",
	"TPU 75A (2.85mm)",
	"PETG Matte",
	"PLA Palette"
];
var BAMBU_COLORS = [
	[
		"PLA Basic",
		"Naranja",
		"Orange",
		["#FF6A13"],
		"s",
		"10300"
	],
	[
		"PLA Basic",
		"Naranja calabaza",
		"Pumpkin Orange",
		["#FF9016"],
		"s",
		"10301"
	],
	[
		"PLA Basic",
		"Gris azulado",
		"Blue Gray",
		["#5B6579"],
		"s",
		"10602"
	],
	[
		"PLA Basic",
		"Azul cobalto",
		"Cobalt Blue",
		["#0056B8"],
		"s",
		"10604"
	],
	[
		"PLA Basic",
		"Turquesa",
		"Turquoise",
		["#00B1B7"],
		"s",
		"10605"
	],
	[
		"PLA Basic",
		"Cian",
		"Cyan",
		["#0086D6"],
		"s",
		"10603"
	],
	[
		"PLA Basic",
		"Azul",
		"Blue",
		["#0A2989"],
		"s",
		"10601"
	],
	[
		"PLA Basic",
		"Gris",
		"Gray",
		["#8E9089"],
		"s",
		"10103"
	],
	[
		"PLA Basic",
		"Plateado",
		"Silver",
		["#A6A9AA"],
		"s",
		"10102"
	],
	[
		"PLA Basic",
		"Gris claro",
		"Light Gray",
		["#D1D3D5"],
		"s",
		"10104"
	],
	[
		"PLA Basic",
		"Gris oscuro",
		"Dark Gray",
		["#545454"],
		"s",
		"10105"
	],
	[
		"PLA Basic",
		"Verde muérdago",
		"Mistletoe Green",
		["#3F8E43"],
		"s",
		"10502"
	],
	[
		"PLA Basic",
		"Verde brillante",
		"Bright Green",
		["#BECF00"],
		"s",
		"10503"
	],
	[
		"PLA Basic",
		"Verde bambú",
		"Bambu Green",
		["#00AE42"],
		"s",
		"10501"
	],
	[
		"PLA Basic",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"10101"
	],
	[
		"PLA Basic",
		"Susurro ártico",
		"Arctic Whisper",
		["#9CDBD9", "#FFFFFF"],
		"g",
		"10900"
	],
	[
		"PLA Basic",
		"Brisa solar",
		"Solar Breeze",
		["#E94B3C", "#FFFFFF"],
		"g",
		"10901"
	],
	[
		"PLA Basic",
		"Del océano a la pradera",
		"Ocean to Meadow",
		["#307FE2", "#54FF9B"],
		"g",
		"10902"
	],
	[
		"PLA Basic",
		"Rosa cítrico",
		"Pink Citrus",
		["#F78F77", "#E4505A"],
		"g",
		"10903"
	],
	[
		"PLA Basic",
		"Lima menta",
		"Mint Lime",
		["#B6FF43", "#4EC939"],
		"g",
		"10904"
	],
	[
		"PLA Basic",
		"Chicle de arándano",
		"Blueberry Bubblegum",
		["#6FCAEF", "#8573DD"],
		"g",
		"10905"
	],
	[
		"PLA Basic",
		"Resplandor del crepúsculo",
		"Dusk Glare",
		["#CE4406", "#ED9558"],
		"g",
		"10906"
	],
	[
		"PLA Basic",
		"Nube de algodón de azúcar",
		"Cotton Candy Cloud",
		["#E7C1D5", "#8EC9E9"],
		"g",
		"10907"
	],
	[
		"PLA Basic",
		"Marrón",
		"Brown",
		["#9D432C"],
		"s",
		"10800"
	],
	[
		"PLA Basic",
		"Marrón cacao",
		"Cocoa Brown",
		["#6F5034"],
		"s",
		"10802"
	],
	[
		"PLA Basic",
		"Beis",
		"Beige",
		["#F7E6DE"],
		"s",
		"10201"
	],
	[
		"PLA Basic",
		"Rosa",
		"Pink",
		["#F55A74"],
		"s",
		"10203"
	],
	[
		"PLA Basic",
		"Púrpura índigo",
		"Indigo Purple",
		["#482960"],
		"s",
		"10701"
	],
	[
		"PLA Basic",
		"Púrpura",
		"Purple",
		["#5E43B7"],
		"s",
		"10700"
	],
	[
		"PLA Basic",
		"Magenta",
		"Magenta",
		["#EC008C"],
		"s",
		"10202"
	],
	[
		"PLA Basic",
		"Rojo",
		"Red",
		["#C12E1F"],
		"s",
		"10200"
	],
	[
		"PLA Basic",
		"Rojo granate",
		"Maroon Red",
		["#9D2235"],
		"s",
		"10205"
	],
	[
		"PLA Basic",
		"Rosa fucsia",
		"Hot Pink",
		["#F5547C"],
		"s",
		"10204"
	],
	[
		"PLA Basic",
		"Blanco jade",
		"Jade White",
		["#FFFFFF"],
		"s",
		"10100"
	],
	[
		"PLA Basic",
		"Amarillo",
		"Yellow",
		["#F4EE2A"],
		"s",
		"10400"
	],
	[
		"PLA Basic",
		"Amarillo girasol",
		"Sunflower Yellow",
		["#FEC600"],
		"s",
		"10402"
	],
	[
		"PLA Basic",
		"Bronce",
		"Bronze",
		["#847D48"],
		"s",
		"10801"
	],
	[
		"PLA Basic",
		"Dorado",
		"Gold",
		["#E4BD68"],
		"s",
		"10401"
	],
	[
		"PLA Matte",
		"Naranja Mandarina",
		"Mandarin Orange",
		["#F99963"],
		"s",
		"11300"
	],
	[
		"PLA Matte",
		"Azul cielo",
		"Sky Blue",
		["#56B7E6"],
		"s",
		"11603"
	],
	[
		"PLA Matte",
		"Azul marino",
		"Marine Blue",
		["#0078BF"],
		"s",
		"11600"
	],
	[
		"PLA Matte",
		"Azul hielo",
		"Ice Blue",
		["#A3D8E1"],
		"s",
		"11601"
	],
	[
		"PLA Matte",
		"Azul oscuro",
		"Dark Blue",
		["#042F56"],
		"s",
		"11602"
	],
	[
		"PLA Matte",
		"Gris nardo",
		"Nardo Gray",
		["#757575"],
		"s",
		"11104"
	],
	[
		"PLA Matte",
		"Gris ceniza",
		"Ash Gray",
		["#9B9EA0"],
		"s",
		"11102"
	],
	[
		"PLA Matte",
		"Verde manzana",
		"Apple Green",
		["#C2E189"],
		"s",
		"11502"
	],
	[
		"PLA Matte",
		"Verde hierba",
		"Grass Green",
		["#61C680"],
		"s",
		"11500"
	],
	[
		"PLA Matte",
		"Verde oscuro",
		"Dark Green",
		["#68724D"],
		"s",
		"11501"
	],
	[
		"PLA Matte",
		"Carbón",
		"Charcoal",
		["#000000"],
		"s",
		"11101"
	],
	[
		"PLA Matte",
		"Chocolate oscuro",
		"Dark Chocolate",
		["#4D3324"],
		"s",
		"11802"
	],
	[
		"PLA Matte",
		"Marrón Latte",
		"Latte Brown",
		["#D3B7A7"],
		"s",
		"11800"
	],
	[
		"PLA Matte",
		"Marrón oscuro",
		"Dark Brown",
		["#7D6556"],
		"s",
		"11801"
	],
	[
		"PLA Matte",
		"Caramelo",
		"Caramel",
		["#AE835B"],
		"s",
		"11803"
	],
	[
		"PLA Matte",
		"Rosa sakura",
		"Sakura Pink",
		["#E8AFCF"],
		"s",
		"11201"
	],
	[
		"PLA Matte",
		"Púrpura lila",
		"Lilac Purple",
		["#AE96D4"],
		"s",
		"11700"
	],
	[
		"PLA Matte",
		"Rojo escarlata",
		"Scarlet Red",
		["#DE4343"],
		"s",
		"11200"
	],
	[
		"PLA Matte",
		"Terracota",
		"Terracotta",
		["#B15533"],
		"s",
		"11203"
	],
	[
		"PLA Matte",
		"Ciruela",
		"Plum",
		["#950051"],
		"s",
		"11204"
	],
	[
		"PLA Matte",
		"Rojo oscuro",
		"Dark Red",
		["#BB3D43"],
		"s",
		"11202"
	],
	[
		"PLA Matte",
		"Blanco marfil",
		"Ivory White",
		["#FFFFFF"],
		"s",
		"11100"
	],
	[
		"PLA Matte",
		"Blanco hueso",
		"Bone White",
		["#CBC6B8"],
		"s",
		"11103"
	],
	[
		"PLA Matte",
		"Amarillo limón",
		"Lemon Yellow",
		["#F7D959"],
		"s",
		"11400"
	],
	[
		"PLA Matte",
		"Arena del desierto",
		"Desert Tan",
		["#E8DBB7"],
		"s",
		"11401"
	],
	[
		"PLA Silk",
		"Azul",
		"Blue",
		["#147BD1"],
		"s",
		"13601"
	],
	[
		"PLA Silk",
		"Plateado",
		"Silver",
		["#EAECEB"],
		"s",
		"13104"
	],
	[
		"PLA Silk",
		"Verde",
		"Green",
		["#4CE4A0"],
		"s",
		"13502"
	],
	[
		"PLA Silk",
		"Cobre",
		"Copper",
		["#5E4B3C"],
		"s",
		"13300"
	],
	[
		"PLA Silk",
		"Rosa",
		"Pink",
		["#EEB1C1"],
		"s",
		"13202"
	],
	[
		"PLA Silk",
		"Púrpura",
		"Purple",
		["#854CE4"],
		"s",
		"13701"
	],
	[
		"PLA Silk",
		"Rosa dorado",
		"Gilded Rose",
		["#FF9425", "#C16784"],
		"m",
		"13901"
	],
	[
		"PLA Silk",
		"Resplandor de medianoche",
		"Midnight Blaze",
		["#0047BB", "#7D1B49"],
		"m",
		"13902"
	],
	[
		"PLA Silk",
		"Ciudad de neón",
		"Neon City",
		["#0047BB", "#BB22A3"],
		"m",
		"13903"
	],
	[
		"PLA Silk",
		"Azul Hawái",
		"Blue Hawaii",
		["#418FDE", "#70C884"],
		"m",
		"13904"
	],
	[
		"PLA Silk",
		"Eclipse de terciopelo (negro-rojo)",
		"Velvet Eclipse (Black-Red)",
		["#000000", "#A34342"],
		"m",
		"13905"
	],
	[
		"PLA Silk",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"13105"
	],
	[
		"PLA Silk",
		"Dorado",
		"Gold",
		["#E5B03D"],
		"s",
		"13401"
	],
	[
		"PLA Silk+",
		"Azul bebé",
		"Baby Blue",
		["#A8C6EE"],
		"s",
		"13603"
	],
	[
		"PLA Silk+",
		"Azul",
		"Blue",
		["#008BDA"],
		"s",
		"13604"
	],
	[
		"PLA Silk+",
		"Gris titán",
		"Titan Gray",
		["#5F6367"],
		"s",
		"13108"
	],
	[
		"PLA Silk+",
		"Plateado",
		"Silver",
		["#C8C8C8"],
		"s",
		"13109"
	],
	[
		"PLA Silk+",
		"Verde caramelo",
		"Candy Green",
		["#018814"],
		"s",
		"13506"
	],
	[
		"PLA Silk+",
		"Menta",
		"Mint",
		["#96DCB9"],
		"s",
		"13507"
	],
	[
		"PLA Silk+",
		"Púrpura",
		"Purple",
		["#8671CB"],
		"s",
		"13702"
	],
	[
		"PLA Silk+",
		"Rojo caramelo",
		"Candy Red",
		["#D02727"],
		"s",
		"13205"
	],
	[
		"PLA Silk+",
		"Oro rosa",
		"Rose Gold",
		["#BA9594"],
		"s",
		"13206"
	],
	[
		"PLA Silk+",
		"Rosa",
		"Pink",
		["#F7ADA6"],
		"s",
		"13207"
	],
	[
		"PLA Silk+",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"13110"
	],
	[
		"PLA Silk+",
		"Champán",
		"Champagne",
		["#F3CFB2"],
		"s",
		"13404"
	],
	[
		"PLA Silk+",
		"Dorado",
		"Gold",
		["#F4A925"],
		"s",
		"13405"
	],
	[
		"PLA Marble",
		"Mármol blanco",
		"White Marble",
		["#F7F3F0"],
		"s",
		"13103"
	],
	[
		"PLA Marble",
		"Granate rojo",
		"Red Granite",
		["#AD4E38"],
		"s",
		"13201"
	],
	[
		"PLA Sparkle",
		"Púrpura real brillante",
		"Royal Purple Sparkle",
		["#483D8B"],
		"s",
		"13700"
	],
	[
		"PLA Sparkle",
		"Gris pizarra brillante",
		"Slate Gray Sparkle",
		["#8E9089"],
		"s",
		"13102"
	],
	[
		"PLA Sparkle",
		"Verde alpino brillante",
		"Alpine Green Sparkle",
		["#3F5443"],
		"s",
		"13501"
	],
	[
		"PLA Sparkle",
		"Negro ónix brillante",
		"Onyx Black Sparkle",
		["#2D2B28"],
		"s",
		"13101"
	],
	[
		"PLA Sparkle",
		"Rojo carmesí brillante",
		"Crimson Red Sparkle",
		["#792B36"],
		"s",
		"13200"
	],
	[
		"PLA Sparkle",
		"Dorado clásico brillante",
		"Classic Gold Sparkle",
		["#CEA629"],
		"s",
		"13402"
	],
	[
		"PLA Tough",
		"Naranja",
		"Orange",
		["#FF7F41"],
		"s",
		"12300"
	],
	[
		"PLA Tough",
		"Azul claro",
		"Light Blue",
		["#0085AD"],
		"s",
		"12600"
	],
	[
		"PLA Tough",
		"Azul lavanda",
		"Lavender Blue",
		["#6667AB"],
		"s",
		"12700"
	],
	[
		"PLA Tough",
		"Gris",
		"Gray",
		["#515A6C"],
		"s",
		"12102"
	],
	[
		"PLA Tough",
		"Plateado",
		"Silver",
		["#898D8D"],
		"s",
		"12103"
	],
	[
		"PLA Tough",
		"Verde pino",
		"Pine Green",
		["#00482B"],
		"s",
		"12500"
	],
	[
		"PLA Tough",
		"Negro",
		"Black",
		["#25282A"],
		"s",
		"12101"
	],
	[
		"PLA Tough",
		"Rojo bermellón",
		"Vermilion Red",
		["#DD3C22"],
		"s",
		"12200"
	],
	[
		"PLA Tough",
		"Blanco",
		"White",
		["#F9F7F4"],
		"s",
		"12100"
	],
	[
		"PLA Tough",
		"Amarillo",
		"Yellow",
		["#FEDB00"],
		"s",
		"12400"
	],
	[
		"PLA Aero",
		"Gris",
		"Gray",
		["#CDCECA"],
		"s",
		"14104"
	],
	[
		"PLA Aero",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"14103"
	],
	[
		"PLA Aero",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"14102"
	],
	[
		"PLA Glow",
		"Naranja brillante",
		"Glow Orange",
		["#FF9D5B"],
		"s",
		"15300"
	],
	[
		"PLA Glow",
		"Azul brillante",
		"Glow Blue",
		["#7AC0E9"],
		"s",
		"15600"
	],
	[
		"PLA Glow",
		"Verde brillante",
		"Glow Green",
		["#A1FFAC"],
		"s",
		"15500"
	],
	[
		"PLA Glow",
		"Rosa brillante",
		"Glow Pink",
		["#F17B8F"],
		"s",
		"15200"
	],
	[
		"PLA Glow",
		"Amarillo brillante",
		"Glow Yellow",
		["#F8FF80"],
		"s",
		"15400"
	],
	[
		"PLA Dynamic",
		"De blanco a coral (Cambia con los rayos UV)",
		"UV Color Changing - White to Coral",
		["#FFFFFF"],
		"s",
		"15100"
	],
	[
		"PLA Galaxy",
		"Púrpura",
		"Purple",
		["#594177"],
		"s",
		"13602"
	],
	[
		"PLA Galaxy",
		"Verde",
		"Green",
		["#3B665E"],
		"s",
		"13503"
	],
	[
		"PLA Galaxy",
		"Nebulosa",
		"Nebulae",
		["#424379"],
		"s",
		"13504"
	],
	[
		"PLA Galaxy",
		"Marrón",
		"Brown",
		["#684A43"],
		"s",
		"13203"
	],
	[
		"PLA Wood",
		"Abedul clásico",
		"Classic Birch",
		["#918669"],
		"s",
		"13505"
	],
	[
		"PLA Wood",
		"Nogal negro",
		"Black Walnut",
		["#4F3F24"],
		"s",
		"13107"
	],
	[
		"PLA Wood",
		"Marrón arcilla",
		"Clay Brown",
		["#995F11"],
		"s",
		"13801"
	],
	[
		"PLA Wood",
		"Palo de rosa",
		"Rosewood",
		["#4C241C"],
		"s",
		"13204"
	],
	[
		"PLA Wood",
		"Roble blanco",
		"White Oak",
		["#D6CCA3"],
		"s",
		"13106"
	],
	[
		"PLA Wood",
		"Amarillo ocre",
		"Ochre Yellow",
		["#C98935"],
		"s",
		"13403"
	],
	[
		"PLA-CF",
		"Azul real",
		"Royal Blue",
		["#2842AD"],
		"s",
		"14601"
	],
	[
		"PLA-CF",
		"Azul vaquero",
		"Jeans Blue",
		["#6E88BC"],
		"s",
		"14600"
	],
	[
		"PLA-CF",
		"Gris lava",
		"Lava Gray",
		["#4D5054"],
		"s",
		"14101"
	],
	[
		"PLA-CF",
		"Verde matcha",
		"Matcha Green",
		["#5C9748"],
		"s",
		"14500"
	],
	[
		"PLA-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"14100"
	],
	[
		"PLA-CF",
		"Púrpura iris",
		"Iris Purple",
		["#69398E"],
		"s",
		"14700"
	],
	[
		"PLA-CF",
		"Rojo burdeos",
		"Burgundy Red",
		["#951E23"],
		"s",
		"14200"
	],
	[
		"ABS",
		"Naranja",
		"Orange",
		["#FF6A13"],
		"s",
		"40300"
	],
	[
		"ABS",
		"Azul",
		"Blue",
		["#0A2CA5"],
		"s",
		"40600"
	],
	[
		"ABS",
		"Azul celeste",
		"Azure",
		["#489FDF"],
		"s",
		"40601"
	],
	[
		"ABS",
		"Azul marino oscuro",
		"Navy Blue",
		["#0C2340"],
		"s",
		"40602"
	],
	[
		"ABS",
		"Menta",
		"Mint",
		["#7AE1BF"],
		"s",
		"40501"
	],
	[
		"ABS",
		"Plateado",
		"Silver",
		["#87909A"],
		"s",
		"40102"
	],
	[
		"ABS",
		"Verde bambú",
		"Bambu Green",
		["#00AE42"],
		"s",
		"40500"
	],
	[
		"ABS",
		"Oliva",
		"Olive",
		["#789D4A"],
		"s",
		"40502"
	],
	[
		"ABS",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"40101"
	],
	[
		"ABS",
		"Lavanda",
		"Lavender",
		["#7248BD"],
		"s",
		"40701"
	],
	[
		"ABS",
		"Púrpura",
		"Purple",
		["#AF1685"],
		"s",
		"40700"
	],
	[
		"ABS",
		"Rojo",
		"Red",
		["#D32941"],
		"s",
		"40200"
	],
	[
		"ABS",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"40100"
	],
	[
		"ABS",
		"Amarillo",
		"Yellow",
		["#FCE900"],
		"s",
		"40400"
	],
	[
		"ABS",
		"Amarillo mandarina",
		"Tangerine Yellow",
		["#FFC72C"],
		"s",
		"40402"
	],
	[
		"ABS",
		"Beis",
		"Beige",
		["#DFD1A7"],
		"s",
		"40401"
	],
	[
		"ASA",
		"Azul",
		"Blue",
		["#2140B4"],
		"s",
		"45600"
	],
	[
		"ASA",
		"Gris",
		"Gray",
		["#8A949E"],
		"s",
		"45102"
	],
	[
		"ASA",
		"Verde",
		"Green",
		["#00A6A0"],
		"s",
		"45500"
	],
	[
		"ASA",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"45101"
	],
	[
		"ASA",
		"Rojo",
		"Red",
		["#E02928"],
		"s",
		"45200"
	],
	[
		"ASA",
		"Blanco",
		"White",
		["#FFFAF2"],
		"s",
		"45100"
	],
	[
		"ASA Aero",
		"Blanco",
		"White",
		["#F5F1DD"],
		"s",
		"46100"
	],
	[
		"ABS-GF",
		"Naranja",
		"Orange",
		["#F48438"],
		"s",
		"41300"
	],
	[
		"ABS-GF",
		"Azul",
		"Blue",
		["#0C3B95"],
		"s",
		"41600"
	],
	[
		"ABS-GF",
		"Gris",
		"Gray",
		["#C6C6C6"],
		"s",
		"41102"
	],
	[
		"ABS-GF",
		"Verde",
		"Green",
		["#61BF36"],
		"s",
		"41500"
	],
	[
		"ABS-GF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"41101"
	],
	[
		"ABS-GF",
		"Rojo",
		"Red",
		["#E83100"],
		"s",
		"41200"
	],
	[
		"ABS-GF",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"41100"
	],
	[
		"ABS-GF",
		"Amarillo",
		"Yellow",
		["#FFE133"],
		"s",
		"41400"
	],
	[
		"ASA-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"46101"
	],
	[
		"PC",
		"Negro transparente",
		"Clear Black",
		["#68686580"],
		"s",
		"60102"
	],
	[
		"PC",
		"Translúcido",
		"Transparent",
		["#00000000"],
		"s",
		"60103"
	],
	[
		"PC",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"60101"
	],
	[
		"PC",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"60100"
	],
	[
		"PC FR",
		"Gris",
		"Gray",
		["#A8A8AA"],
		"s",
		"63102"
	],
	[
		"PC FR",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"63100"
	],
	[
		"PC FR",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"63101"
	],
	[
		"PETG Translucent",
		"Naranja translúcido",
		"Translucent Orange",
		["#FF911A80"],
		"s",
		"32300"
	],
	[
		"PETG Translucent",
		"Azul claro translúcido",
		"Translucent Light Blue",
		["#61B0FF80"],
		"s",
		"32600"
	],
	[
		"PETG Translucent",
		"Transparente",
		"Clear",
		["#00000000"],
		"s",
		"32101"
	],
	[
		"PETG Translucent",
		"Gris translúcido",
		"Translucent Gray",
		["#8E8E8E80"],
		"s",
		"32100"
	],
	[
		"PETG Translucent",
		"Oliva translúcido",
		"Translucent Olive",
		["#748C4580"],
		"s",
		"32500"
	],
	[
		"PETG Translucent",
		"Verde azulado translúcido",
		"Translucent Teal",
		["#77EDD780"],
		"s",
		"32501"
	],
	[
		"PETG Translucent",
		"Marrón translúcido",
		"Translucent Brown",
		["#C9A38180"],
		"s",
		"32800"
	],
	[
		"PETG Translucent",
		"Púrpura translúcido",
		"Translucent Purple",
		["#D6ABFF80"],
		"s",
		"32700"
	],
	[
		"PETG Translucent",
		"Rosa translúcido",
		"Translucent Pink",
		["#F9C1BD80"],
		"s",
		"32200"
	],
	[
		"PETG HF",
		"Naranja",
		"Orange",
		["#F75403"],
		"s",
		"33300"
	],
	[
		"PETG HF",
		"Azul",
		"Blue",
		["#002E96"],
		"s",
		"33600"
	],
	[
		"PETG HF",
		"Azul Lago",
		"Lake Blue",
		["#1F79E5"],
		"s",
		"33601"
	],
	[
		"PETG HF",
		"Gris",
		"Gray",
		["#ADB1B2"],
		"s",
		"33101"
	],
	[
		"PETG HF",
		"Gris oscuro",
		"Dark Gray",
		["#515151"],
		"s",
		"33103"
	],
	[
		"PETG HF",
		"Verde",
		"Green",
		["#00AE42"],
		"s",
		"33500"
	],
	[
		"PETG HF",
		"Verde lima",
		"Lime Green",
		["#6EE53C"],
		"s",
		"33501"
	],
	[
		"PETG HF",
		"Verde bosque",
		"Forest Green",
		["#39541A"],
		"s",
		"33502"
	],
	[
		"PETG HF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"33102"
	],
	[
		"PETG HF",
		"Marrón cacahuete",
		"Peanut Brown",
		["#875718"],
		"s",
		"33801"
	],
	[
		"PETG HF",
		"Rojo",
		"Red",
		["#BC0900"],
		"s",
		"33200"
	],
	[
		"PETG HF",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"33100"
	],
	[
		"PETG HF",
		"Amarillo",
		"Yellow",
		["#FFD00B"],
		"s",
		"33400"
	],
	[
		"PETG HF",
		"Crema",
		"Cream",
		["#F9DFB9"],
		"s",
		"33401"
	],
	[
		"PETG-CF",
		"Azul índigo",
		"Indigo Blue",
		["#324585"],
		"s",
		"31600"
	],
	[
		"PETG-CF",
		"Gris titán",
		"Titan Gray",
		["#565656"],
		"s",
		"31101"
	],
	[
		"PETG-CF",
		"Verde malaquita",
		"Malachite Green",
		["#16B08E"],
		"s",
		"31500"
	],
	[
		"PETG-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"31100"
	],
	[
		"PETG-CF",
		"Violeta púrpura",
		"Violet Purple",
		["#583061"],
		"s",
		"31700"
	],
	[
		"PETG-CF",
		"Rojo ladrillo",
		"Brick Red",
		["#9F332A"],
		"s",
		"31200"
	],
	[
		"PAHT-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"70100"
	],
	[
		"PA6-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"72100"
	],
	[
		"PPA-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"73100"
	],
	[
		"PA6-GF",
		"Azul",
		"Blue",
		["#75AED8"],
		"s",
		"72600"
	],
	[
		"PA6-GF",
		"Blanco",
		"White",
		["#EAEAE4"],
		"s",
		"72102"
	],
	[
		"PA6-GF",
		"Gris",
		"Gray",
		["#353533"],
		"s",
		"72103"
	],
	[
		"PA6-GF",
		"Lima",
		"Lime",
		["#C5ED48"],
		"s",
		"72500"
	],
	[
		"PA6-GF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"72104"
	],
	[
		"PA6-GF",
		"Marrón",
		"Brown",
		["#5B492F"],
		"s",
		"72800"
	],
	[
		"PA6-GF",
		"Naranja",
		"Orange",
		["#FF4800"],
		"s",
		"72200"
	],
	[
		"PA6-GF",
		"Amarillo",
		"Yellow",
		["#FFCE00"],
		"s",
		"72400"
	],
	[
		"Support for PA/PET",
		"Verde",
		"Green",
		["#C0DF16"],
		"s",
		"65500"
	],
	[
		"PVA",
		"Transparente",
		"Clear",
		["#F0F1A880"],
		"s",
		"66400"
	],
	[
		"Support for PLA/PETG",
		"Naturaleza",
		"Nature",
		["#00000000"],
		"s",
		"65102"
	],
	[
		"Support for PLA/PETG",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"65103"
	],
	[
		"Support for ABS",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"66100"
	],
	[
		"PET-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"71100"
	],
	[
		"PPS-CF",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"76100"
	],
	[
		"TPU 95A HF",
		"Azul",
		"Blue",
		["#0072CE"],
		"s",
		"51600"
	],
	[
		"TPU 95A HF",
		"Gris",
		"Gray",
		["#898D8D"],
		"s",
		"51101"
	],
	[
		"TPU 95A HF",
		"Negro",
		"Black",
		["#101820"],
		"s",
		"51100"
	],
	[
		"TPU 95A HF",
		"Rojo",
		"Red",
		["#C8102E"],
		"s",
		"51200"
	],
	[
		"TPU 95A HF",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"51102"
	],
	[
		"TPU 95A HF",
		"Amarillo",
		"Yellow",
		["#F3E600"],
		"s",
		"51400"
	],
	[
		"TPU 95A",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"50101"
	],
	[
		"TPU 95A",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"50100"
	],
	[
		"TPU for AMS",
		"Azul",
		"Blue",
		["#5898DD"],
		"s",
		"53600"
	],
	[
		"TPU for AMS",
		"Gris",
		"Gray",
		["#939393"],
		"s",
		"53102"
	],
	[
		"TPU for AMS",
		"Verde neón",
		"Neon Green",
		["#90FF1A"],
		"s",
		"53500"
	],
	[
		"TPU for AMS",
		"Negro",
		"Black",
		["#000000"],
		"s",
		"53101"
	],
	[
		"TPU for AMS",
		"Rojo",
		"Red",
		["#ED0000"],
		"s",
		"53200"
	],
	[
		"TPU for AMS",
		"Blanco",
		"White",
		["#FFFFFF"],
		"s",
		"53100"
	],
	[
		"TPU for AMS",
		"Amarillo",
		"Yellow",
		["#F9EF41"],
		"s",
		"53400"
	],
	[
		"PLA Lite",
		"Black",
		"Black",
		["#000000"],
		"s",
		"16100"
	],
	[
		"PLA Lite",
		"Yellow",
		"Yellow",
		["#EFE255"],
		"s",
		"16400"
	],
	[
		"PLA Lite",
		"White",
		"White",
		["#FFFFFF"],
		"s",
		"16103"
	],
	[
		"PLA Lite",
		"Cyan",
		"Cyan",
		["#4DAFDA"],
		"s",
		"16600"
	],
	[
		"PLA Lite",
		"Red",
		"Red",
		["#C6001A"],
		"s",
		"16200"
	],
	[
		"PLA Lite",
		"Gris",
		"Gray",
		["#999D9D"],
		"s",
		"16101"
	],
	[
		"PLA Translucent",
		"Red",
		"Red",
		["#B5001180"],
		"s",
		"13210"
	],
	[
		"PLA Translucent",
		"Cherry Pink",
		"Cherry Pink",
		["#F5B6CD80"],
		"s",
		"13211"
	],
	[
		"PLA Translucent",
		"Orange",
		"Orange",
		["#F74E0280"],
		"s",
		"13301"
	],
	[
		"PLA Translucent",
		"Mellow Yellow",
		"Mellow Yellow",
		["#F5DBAB80"],
		"s",
		"13410"
	],
	[
		"PLA Translucent",
		"Light Jade",
		"Light Jade",
		["#96D8AF80"],
		"s",
		"13510"
	],
	[
		"PLA Translucent",
		"Ice Blue",
		"Ice Blue",
		["#B8CDE980"],
		"s",
		"13610"
	],
	[
		"PLA Translucent",
		"Blue",
		"Blue",
		["#0047BB80"],
		"s",
		"13611"
	],
	[
		"PLA Translucent",
		"Teal",
		"Teal",
		["#009FA180"],
		"s",
		"13612"
	],
	[
		"PLA Translucent",
		"Purple",
		"Purple",
		["#8344B080"],
		"s",
		"13710"
	],
	[
		"PLA Translucent",
		"Lavender",
		"Lavender",
		["#B8ACD680"],
		"s",
		"13711"
	],
	[
		"PLA Silk",
		"South Beach",
		"South Beach",
		["#F772A4", "#00918B"],
		"g",
		"13906"
	],
	[
		"PLA Silk",
		"Aurora Purple",
		"Aurora Purple",
		["#7F3696", "#006EC9"],
		"g",
		"13909"
	],
	[
		"PLA Silk",
		"Dawn Radiance",
		"Dawn Radiance",
		[
			"#EC984C",
			"#6CD4BC",
			"#A66EB9",
			"#D87694"
		],
		"g",
		"13912"
	],
	[
		"TPU 90A",
		"Black",
		"Black",
		["#000000"],
		"s",
		"51103"
	],
	[
		"TPU 90A",
		"White",
		"White",
		["#FFFFFF"],
		"s",
		"51105"
	],
	[
		"TPU 85A",
		"Neon Orange",
		"Neon Orange",
		["#F68B1B"],
		"s",
		"51305"
	],
	[
		"TPU 85A",
		"Light Cyan",
		"Light Cyan",
		["#C3E2D6"],
		"s",
		"51500"
	],
	[
		"TPU 90A",
		"Frozen",
		"Frozen",
		["#40B6E4", "#FFFFFF"],
		"g",
		"51900"
	],
	[
		"TPU 90A",
		"Blaze",
		"Blaze",
		["#D21B3C", "#F1AAA8"],
		"g",
		"51901"
	],
	[
		"Support for PLA",
		"White",
		"White",
		["#FFFFFF"],
		"s",
		"65104"
	],
	[
		"PLA Tough+",
		"Black",
		"Black",
		["#000000"],
		"s",
		"12104"
	],
	[
		"PLA Tough+",
		"Gray",
		"Gray",
		["#AFB1AE"],
		"s",
		"12105"
	],
	[
		"PLA Tough+",
		"Silver",
		"Silver",
		["#959698"],
		"s",
		"12106"
	],
	[
		"PLA Tough+",
		"White",
		"White",
		["#FFFFFF"],
		"s",
		"12107"
	],
	[
		"PLA Tough+",
		"Orange",
		"Orange",
		["#DC3A27"],
		"s",
		"12301"
	],
	[
		"PLA Tough+",
		"Yellow",
		"Yellow",
		["#F4D53F"],
		"s",
		"12401"
	],
	[
		"PLA Tough+",
		"Cyan",
		"Cyan",
		["#009BD8"],
		"s",
		"12601"
	],
	[
		"PLA Metal",
		"Iron Gray Metallic",
		"Iron Gray Metallic",
		["#43403D"],
		"s",
		"13100"
	],
	[
		"PLA Metal",
		"Iridium Gold Metallic",
		"Iridium Gold Metallic",
		["#B39B84"],
		"s",
		"13400"
	],
	[
		"PLA Metal",
		"Oxide Green Metallic",
		"Oxide Green Metallic",
		["#1D7C6A"],
		"s",
		"13500"
	],
	[
		"PLA Metal",
		"Cobalt Blue Metallic",
		"Cobalt Blue Metallic",
		["#39699E"],
		"s",
		"13600"
	],
	[
		"PLA Metal",
		"Copper Brown Metallic",
		"Copper Brown Metallic",
		["#AA6443"],
		"s",
		"13800"
	],
	[
		"PLA Lite",
		"Blue",
		"Blue",
		["#004EA8"],
		"s",
		"16601"
	],
	[
		"PLA Lite",
		"Sunflower Yellow",
		"Sunflower Yellow",
		["#FFB549"],
		"s",
		"16401"
	],
	[
		"PLA Lite",
		"Green",
		"Green",
		["#00BB31"],
		"s",
		"16501"
	],
	[
		"PLA Lite",
		"Orange",
		"Orange",
		["#FF671F"],
		"s",
		"16301"
	],
	[
		"PLA Lite",
		"Matte Beige",
		"Matte Beige",
		["#ECC3B2"],
		"s",
		"16700"
	],
	[
		"PLA Lite",
		"Cocoa Brown",
		"Cocoa Brown",
		["#745335"],
		"s",
		"16800"
	],
	[
		"PLA Lite",
		"Dark Gray",
		"Dark Gray",
		["#8C8B8C"],
		"s",
		"16102"
	],
	[
		"PLA Silk",
		"Mystic Magenta",
		"Mystic Magenta",
		["#720062", "#3A913F"],
		"m",
		"13913"
	],
	[
		"PLA Silk",
		"Phantom Blue",
		"Phantom Blue",
		["#00629B", "#000000"],
		"m",
		"13916"
	],
	[
		"TPU 90A",
		"Crystal Blue",
		"Crystal Blue",
		["#7EB4E180"],
		"s",
		"51601"
	],
	[
		"TPU 90A",
		"Quicksilver",
		"Quicksilver",
		["#9EA2A2"],
		"s",
		"51106"
	],
	[
		"TPU 85A",
		"Rose Beige/Flesh",
		"Rose Beige/Flesh",
		["#F3CFB2"],
		"s",
		"51201"
	],
	[
		"TPU 90A",
		"Grape Jelly",
		"Grape Jelly",
		["#D6ABFF80"],
		"s",
		"51700"
	],
	[
		"TPU 85A",
		"Black",
		"Black",
		["#000000"],
		"s",
		"51107"
	],
	[
		"TPU 85A",
		"Lime Green",
		"Lime Green",
		["#CDEA80"],
		"s",
		"51501"
	],
	[
		"TPU 90A",
		"Cocoa Brown",
		"Cocoa Brown",
		["#5C4738"],
		"s",
		"51800"
	],
	[
		"PETG Basic",
		"Black",
		"Black",
		["#000000"],
		"s",
		"30105"
	],
	[
		"PETG Basic",
		"White",
		"White",
		["#FFFFFF"],
		"s",
		"30106"
	],
	[
		"PETG Basic",
		"Gray",
		"Gray",
		["#7F7E83"],
		"s",
		"30107"
	],
	[
		"PETG Basic",
		"Yellow",
		"Yellow",
		["#FCE300"],
		"s",
		"30402"
	],
	[
		"PETG Basic",
		"Red",
		"Red",
		["#D6001C"],
		"s",
		"30201"
	],
	[
		"PETG Basic",
		"Reflex Blue",
		"Reflex Blue",
		["#001489"],
		"s",
		"30603"
	],
	[
		"PETG Basic",
		"Dark Brown",
		"Dark Brown",
		["#4F2C1D"],
		"s",
		"30800"
	],
	[
		"PETG Basic",
		"Green",
		"Green",
		["#009639"],
		"s",
		"30502"
	],
	[
		"PETG Basic",
		"Orange",
		"Orange",
		["#FF671F"],
		"s",
		"30301"
	],
	[
		"PETG Basic",
		"Pine Green",
		"Pine Green",
		["#034638"],
		"s",
		"30503"
	],
	[
		"PETG Basic",
		"Navy Blue",
		"Navy Blue",
		["#0086D6"],
		"s",
		"30604"
	],
	[
		"PETG Basic",
		"Misty Blue",
		"Misty Blue",
		["#688197"],
		"s",
		"30108"
	],
	[
		"PETG Basic",
		"Dark Beige",
		"Dark Beige",
		["#DBC8B6"],
		"s",
		"30403"
	],
	[
		"PLA Pure",
		"Pure White",
		"Pure White",
		["#FFFFFF"],
		"s",
		"17100"
	],
	[
		"PLA Pure",
		"Absolute Black",
		"Absolute Black",
		["#000000"],
		"s",
		"17101"
	],
	[
		"PLA Pure",
		"Milky Pink",
		"Milky Pink",
		["#F7CED7"],
		"s",
		"17200"
	],
	[
		"PLA Pure",
		"Baby Blue",
		"Baby Blue",
		["#A4DBE8"],
		"s",
		"17600"
	],
	[
		"PLA Pure",
		"Apricot",
		"Apricot",
		["#FFB673"],
		"s",
		"17300"
	],
	[
		"TPU 75A (2.85mm)",
		"Black",
		"Black",
		["#000000"],
		"s",
		"56100"
	],
	[
		"PETG Basic",
		"Purple",
		"Purple",
		["#8A75D1"],
		"s",
		"30701"
	],
	[
		"PETG Basic",
		"Sunflower Yellow",
		"Sunflower Yellow",
		["#FFB81C"],
		"s",
		"30404"
	],
	[
		"PETG Basic",
		"Bright Green",
		"Bright Green",
		["#97D700"],
		"s",
		"30504"
	],
	[
		"PETG Basic",
		"Hot Pink",
		"Hot Pink",
		["#F277C6"],
		"s",
		"30702"
	],
	[
		"PETG Matte",
		"White",
		"White",
		["#FFFFFF"],
		"s",
		"35100"
	],
	[
		"PETG Matte",
		"Black",
		"Black",
		["#000000"],
		"s",
		"35101"
	],
	[
		"PETG Matte",
		"Lime",
		"Lime",
		["#C0DF16"],
		"s",
		"35500"
	],
	[
		"PETG Matte",
		"Gray",
		"Gray",
		["#7F7E83"],
		"s",
		"35102"
	],
	[
		"PETG Matte",
		"Pink",
		"Pink",
		["#FABBCB"],
		"s",
		"35700"
	],
	[
		"PETG Matte",
		"Baby Blue",
		"Baby Blue",
		["#B9D9EB"],
		"s",
		"35600"
	],
	[
		"PETG Matte",
		"Rose Beige",
		"Rose Beige",
		["#F0BDA5"],
		"s",
		"35701"
	],
	[
		"PETG Matte",
		"Violet",
		"Violet",
		["#A7A4E0"],
		"s",
		"35702"
	],
	[
		"PETG Matte",
		"Avocado Green",
		"Avocado Green",
		["#BCE194"],
		"s",
		"35501"
	],
	[
		"PETG Matte",
		"Yellow",
		"Yellow",
		["#FFD100"],
		"s",
		"35400"
	],
	[
		"PETG Matte",
		"Dark Blue",
		"Dark Blue",
		["#003087"],
		"s",
		"35602"
	],
	[
		"PETG Matte",
		"Cyan",
		"Cyan",
		["#00A9E0"],
		"s",
		"35601"
	],
	[
		"PETG Matte",
		"Red",
		"Red",
		["#D6001C"],
		"s",
		"35200"
	],
	[
		"PETG Matte",
		"Orange",
		"Orange",
		["#FF671F"],
		"s",
		"35300"
	],
	[
		"PETG Matte",
		"Turquoise",
		"Turquoise",
		["#00C7B1"],
		"s",
		"35603"
	],
	[
		"PETG Matte",
		"Hot Pink",
		"Hot Pink",
		["#EF4A81"],
		"s",
		"35703"
	],
	[
		"PETG Matte",
		"Caramel",
		"Caramel",
		["#BF9474"],
		"s",
		"35801"
	],
	[
		"TPU 75A (2.85mm)",
		"Lemon Yellow",
		"Lemon Yellow",
		["#FBDB65"],
		"s",
		"56400"
	],
	[
		"TPU 75A (2.85mm)",
		"Dark Ivory",
		"Dark Ivory",
		["#F1E6B2"],
		"s",
		"56401"
	],
	[
		"TPU 75A (2.85mm)",
		"Dark Green",
		"Dark Green",
		["#617354"],
		"s",
		"56500"
	],
	[
		"TPU 75A (2.85mm)",
		"Grass Green",
		"Grass Green",
		["#7CCC6C"],
		"s",
		"56501"
	],
	[
		"TPU 75A (2.85mm)",
		"Mandarin Orange",
		"Mandarin Orange",
		["#FFA06A"],
		"s",
		"56300"
	],
	[
		"TPU 75A (2.85mm)",
		"Purple",
		"Purple",
		["#AD96DC"],
		"s",
		"56700"
	],
	[
		"TPU 75A (2.85mm)",
		"Pink",
		"Pink",
		["#FABBCB"],
		"s",
		"56701"
	],
	[
		"TPU 75A (2.85mm)",
		"Red",
		"Red",
		["#E4002B"],
		"s",
		"56200"
	],
	[
		"TPU 75A (2.85mm)",
		"Cyan",
		"Cyan",
		["#00A3E1"],
		"s",
		"56600"
	],
	[
		"PLA Palette",
		"Cyan",
		"Cyan",
		["#0090DA"],
		"s",
		"18600"
	],
	[
		"PLA Palette",
		"Magenta",
		"Magenta",
		["#E24585"],
		"s",
		"18200"
	],
	[
		"PLA Palette",
		"Yellow",
		"Yellow",
		["#FCE300"],
		"s",
		"18400"
	],
	[
		"PLA Palette",
		"White",
		"White",
		["#FFFFFF"],
		"s",
		"18100"
	],
	[
		"PLA Palette",
		"Key",
		"Key",
		["#000000"],
		"s",
		"18101"
	]
];
// src/domain/colors.ts
var normalizeName = (sName) => sName.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
var LINE_PRIORITY = [
	"PLA Basic",
	"PLA Matte",
	"PLA Silk+",
	"PLA Silk",
	"PETG HF",
	"PETG Basic",
	"PLA Translucent"
];
var lineRank = (sLine) => {
	const iIndex = LINE_PRIORITY.indexOf(sLine);
	return iIndex === -1 ? LINE_PRIORITY.length + BAMBU_LINES.indexOf(sLine) : iIndex;
};
var mByName = /* @__PURE__ */ new Map();
for (const oRow of BAMBU_COLORS) for (const sName of [oRow[1], oRow[2]]) {
	if (!sName) continue;
	const sKey = normalizeName(sName);
	const aRows = mByName.get(sKey) ?? [];
	if (!aRows.includes(oRow)) aRows.push(oRow);
	mByName.set(sKey, aRows);
}
for (const aRows of mByName.values()) aRows.sort((oLeft, oRight) => lineRank(oLeft[0]) - lineRank(oRight[0]));
// src/domain/pricing.ts
var RETIRED_CIRCLES = { friendOfFriend: "friend" };
/** A tier key as it is now: retired keys become the tier that took their rule. */
var currentCircle = (sKey) => RETIRED_CIRCLES[sKey] ?? sKey;
// src/domain/shop.ts
var ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newCode(iLength = 12) {
	const aBytes = crypto.getRandomValues(new Uint8Array(iLength));
	return Array.from(aBytes, (iByte) => ALPHABET[iByte % 31]).join("");
}
/** Upper case without spaces or dashes: "abcd-efgh" and "ABCDEFGH" are the same code. */
var normalizeCode = (sCode) => sCode.toUpperCase().replace(/[^A-Z0-9]/g, "");
var newOrderNumber = () => `P-${newCode(5)}`;
var newRequestNumber = () => `S-${newCode(5)}`;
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
/** The phone of a customer's record, when it holds one (not an e-mail or a nickname); '' otherwise. */
function phoneOnFile(oCustomer) {
	const sContact = (oCustomer.contact ?? "").trim();
	return /^\+?[\d\s().-]+$/.test(sContact) && sContact.replace(/\D/g, "").length >= 6 ? sContact.slice(0, 30) : "";
}
var addressOnFile = (oCustomer) => (oCustomer.address ?? "").trim().slice(0, 300);
function savedDetails(oCustomer) {
	const sPhone = phoneOnFile(oCustomer);
	return {
		...sPhone ? { phoneEnd: sPhone.replace(/\D/g, "").slice(-2) } : {},
		...addressOnFile(oCustomer) ? { address: true } : {}
	};
}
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
	const sCircle = currentCircle(oCustomer.circle);
	const oTerms = oSnapshot?.tiers[sCircle];
	if (!oSnapshot || !oTerms) return fail(503, "La tienda no está publicada todavía.");
	const sName = text(oRequest.name, 80);
	const sPhone = text(oRequest.phone, 30) || phoneOnFile(oCustomer);
	const sAddress = text(oRequest.address, 300) || addressOnFile(oCustomer);
	const sComment = text(oRequest.comment, 1e3);
	const sDelivery = oRequest.delivery === "envio" ? "envio" : "mano";
	if (!sName) return fail(400, "Falta el nombre.");
	if (!sPhone) return fail(400, "Falta el teléfono.");
	if (sPhone.replace(/\D/g, "").length < 6) return fail(400, "El teléfono no parece correcto.");
	if (sDelivery === "envio" && !sAddress) return fail(400, "Falta la dirección de envío.");
	const aRequested = Array.isArray(oRequest.items) ? oRequest.items : [];
	if (aRequested.length === 0 || aRequested.length > 50) return fail(400, "El carrito está vacío.");
	const aItems = [];
	for (const oLine of aRequested) {
		const iQty = Math.round(Number(oLine?.qty));
		const oItem = typeof oLine?.id === "string" ? oSnapshot.items[oLine.id] : void 0;
		const fPrice = oItem?.prices[sCircle];
		if (!oItem || fPrice === void 0) return fail(409, "Un producto ya no está disponible. Recargar el catálogo.");
		if (oItem.only && oItem.only !== oCustomer.id) return fail(403, `«${oItem.title}» es un encargo para otra persona.`);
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
/** A link as typed: the scheme is added when missing; null when it is not a web address. */
function normalizeLink(sTyped) {
	const sTrimmed = sTyped.trim();
	if (!sTrimmed) return null;
	const sLink = /^https?:\/\//i.test(sTrimmed) ? sTrimmed : `https://${sTrimmed}`;
	return /^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(sLink) && sLink.length <= 500 ? sLink : null;
}
/**
* Checks a request and builds it as an order of kind «request». A free request
* carries a link and/or a description; a commission of the catalogue («Por encargo»)
* carries its piece, with the units and the price of the tier, and the details typed.
*/
function checkRequest(oRequest, oContext) {
	const fail = (iStatus, sMessage) => ({
		bOk: false,
		iStatus,
		sMessage
	});
	const oCustomer = customerOfCode(text(oRequest.code, 40), oContext.aCustomers);
	if (!oCustomer) return fail(403, "La invitación no es válida. Pedir un enlace nuevo a quien lo compartió.");
	const sTypedLink = text(oRequest.link, 600);
	const sLink = sTypedLink ? normalizeLink(sTypedLink) : null;
	if (sTypedLink && !sLink) return fail(400, "El enlace no parece una dirección web.");
	const sText = text(oRequest.text, 1e3);
	const aItems = [];
	const sItemId = text(oRequest.itemId, 80);
	if (sItemId) {
		const oItem = oContext.oSnapshot?.items[sItemId];
		const fPrice = oItem?.prices[currentCircle(oCustomer.circle)];
		if (!oItem || fPrice === void 0) return fail(409, "Ese encargo ya no está disponible. Recargar el catálogo.");
		if (oItem.only && oItem.only !== oCustomer.id) return fail(403, `«${oItem.title}» es un encargo para otra persona.`);
		const iQty = Math.round(Number(oRequest.qty ?? 1));
		if (!(iQty >= 1 && iQty <= 99)) return fail(400, "Cantidad no válida.");
		aItems.push({
			itemId: sItemId,
			title: oItem.title,
			qty: iQty,
			unitPrice: fPrice
		});
	} else if (!sLink && !sText) return fail(400, "Falta el enlace de la pieza o una descripción.");
	const sName = text(oRequest.name, 80) || oCustomer.name;
	const sPhone = text(oRequest.phone, 30) || phoneOnFile(oCustomer);
	if (sItemId) {
		if (!sName) return fail(400, "Falta el nombre.");
		if (!sPhone) return fail(400, "Falta el teléfono.");
		if (sPhone.replace(/\D/g, "").length < 6) return fail(400, "El teléfono no parece correcto.");
	}
	const fSubtotal = cents(aItems.reduce((fSum, oItem) => fSum + oItem.qty * oItem.unitPrice, 0));
	return {
		bOk: true,
		oOrder: {
			id: oContext.sId,
			createdAt: oContext.sNow,
			updatedAt: oContext.sNow,
			number: newRequestNumber(),
			kind: "request",
			customerId: oCustomer.id,
			name: sName,
			phone: sPhone,
			delivery: "mano",
			...sLink ? { link: sLink } : {},
			...sText ? { comment: sText } : {},
			items: aItems,
			subtotal: fSubtotal,
			fee: 0,
			discountPct: 0,
			discount: 0,
			total: fSubtotal,
			status: "Nuevo"
		},
		oCustomer
	};
}
/** Where an accepted order stands: its sale, the assembly started by hand and, line by line, the units made for it. */
function acceptedState(oSale, oWork) {
	if (oSale?.status === "Entregada") return { sState: "delivered" };
	if (oSale?.status === "Lista") return { sState: "ready" };
	const aWork = oSale ? saleWork(oSale, oWork) : [];
	const aItems = aWork.map((oLine) => ({
		ready: oLine.iReady,
		...oLine.oCurrent?.bPiece && oLine.oCurrent.iTotal > 1 && oLine.iReady < oLine.iUnits ? { plates: {
			done: oLine.oCurrent.iDone,
			total: oLine.oCurrent.iTotal
		} } : {},
		...oLine.oCurrent?.bRunning && oLine.iReady < oLine.iUnits ? { printing: true } : {}
	}));
	if (oSale?.assemblyStartedAt && !oSale.assemblyEndedAt) return {
		sState: "assembling",
		...aItems.length ? { aItems } : {}
	};
	const iUnits = aWork.reduce((iSum, oLine) => iSum + oLine.iUnits, 0);
	const iReady = aWork.reduce((iSum, oLine) => iSum + oLine.iReady, 0);
	const bMoving = aWork.some((oLine) => oLine.aItems.some((oItem) => oItem.bDone || oItem.iDone > 0 || oItem.bRunning));
	const bMadeToOrder = aWork.some((oLine) => oLine.iMake > 0);
	if (iUnits > 0 && bMadeToOrder && (bMoving || iReady > 0)) return {
		sState: "preparing",
		oProgress: {
			done: iReady,
			total: iUnits
		},
		aItems
	};
	return {
		sState: "accepted",
		...aItems.length && bMadeToOrder ? { aItems } : {}
	};
}
/** The orders of whoever holds an invitation code, newest first; null when the code opens nothing. */
function customerOrders(sCode, aCustomers, aOrders, aSales, oWork = {
	prints: [],
	projects: []
}) {
	const oCustomer = customerOfCode(sCode, aCustomers);
	if (!oCustomer) return null;
	return aOrders.filter((oOrder) => oOrder.customerId === oCustomer.id).sort((oLeft, oRight) => oRight.createdAt.localeCompare(oLeft.createdAt)).slice(0, 20).map((oOrder) => {
		if (oOrder.kind === "request") {
			const sState = oOrder.status === "Rechazado" ? "rejected" : oOrder.status === "Aceptado" ? "answered" : "received";
			return {
				number: oOrder.number,
				createdAt: oOrder.createdAt,
				total: oOrder.total,
				state: sState,
				kind: "request",
				...oOrder.link ? { link: oOrder.link } : {},
				...oOrder.comment ? { text: oOrder.comment } : {},
				...oOrder.status !== "Nuevo" && oOrder.reply?.trim() ? { reply: oOrder.reply.trim() } : {},
				...oOrder.status === "Aceptado" && oOrder.answerCode ? { code: oOrder.answerCode } : {},
				items: oOrder.items.map((oItem) => ({
					itemId: oItem.itemId,
					title: oItem.title,
					qty: oItem.qty
				}))
			};
		}
		const oSale = oOrder.saleId ? aSales.find((oCandidate) => oCandidate.id === oOrder.saleId) : void 0;
		const oAccepted = oOrder.status === "Aceptado" ? acceptedState(oSale, oWork) : null;
		const sState = oOrder.status === "Rechazado" ? "rejected" : oOrder.status === "Nuevo" ? "received" : oAccepted?.sState ?? "accepted";
		return {
			number: oOrder.number,
			createdAt: oOrder.createdAt,
			total: oOrder.total,
			state: sState,
			...oAccepted?.oProgress ? { progress: oAccepted.oProgress } : {},
			...oOrder.status === "Rechazado" && oOrder.reply?.trim() ? { reply: oOrder.reply.trim() } : {},
			items: oOrder.items.map((oItem, iIndex) => ({
				itemId: oItem.itemId,
				title: oItem.title,
				qty: oItem.qty,
				...oAccepted?.aItems?.[iIndex] ?? {}
			}))
		};
	});
}
// worker/src/index.ts
var VERSION = "8";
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
/** «Por encargo»: a piece of the catalogue, or a link and/or a text, filed with the orders as a request. */
async function placeRequest(oRequest, oEnv) {
	if (tooMany(`request:${oRequest.headers.get("CF-Connecting-IP") ?? "local"}`)) return reply(oRequest, oEnv, 429, { error: "Demasiadas solicitudes seguidas. Volver a intentarlo en unos minutos." });
	const sBody = await oRequest.text();
	if (sBody.length > 4e3) return reply(oRequest, oEnv, 413, { error: "Solicitud demasiado larga." });
	let oBody;
	try {
		oBody = JSON.parse(sBody);
	} catch {
		return reply(oRequest, oEnv, 400, { error: "Solicitud no válida." });
	}
	for (let iAttempt = 0; iAttempt < 4; iAttempt++) {
		const [oSettings, oCustomers, oOrders] = await Promise.all([
			readJson(oEnv, "data/settings.json"),
			readJson(oEnv, "data/customers.json"),
			readJson(oEnv, ORDERS_PATH)
		]);
		const oCheck = checkRequest(oBody, {
			aCustomers: oCustomers.value?.items ?? [],
			oSnapshot: oSettings.value?.shop?.snapshot,
			sNow: (/* @__PURE__ */ new Date()).toISOString(),
			sId: crypto.randomUUID()
		});
		if (!oCheck.bOk) return reply(oRequest, oEnv, oCheck.iStatus, { error: oCheck.sMessage });
		const aOrders = oOrders.value?.items ?? [];
		if (await writeJson(oEnv, ORDERS_PATH, {
			schemaVersion: oOrders.value?.schemaVersion ?? 1,
			items: [...aOrders, oCheck.oOrder]
		}, oOrders.sha, `tienda: solicitud ${oCheck.oOrder.number} de ${oCheck.oCustomer.name}`)) return reply(oRequest, oEnv, 201, { number: oCheck.oOrder.number });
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
	const [oCustomers, oOrders, oSales, oPrints, oProjects] = await Promise.all([
		readJson(oEnv, "data/customers.json"),
		readJson(oEnv, ORDERS_PATH),
		readJson(oEnv, "data/sales.json"),
		readJson(oEnv, "data/prints.json"),
		readJson(oEnv, "data/projects.json")
	]);
	const aOrders = customerOrders(sCode, oCustomers.value?.items ?? [], oOrders.value?.items ?? [], oSales.value?.items ?? [], {
		prints: oPrints.value?.items ?? [],
		projects: oProjects.value?.items ?? []
	});
	if (!aOrders) return reply(oRequest, oEnv, 403, { error: "Invitación no válida." });
	return reply(oRequest, oEnv, 200, { orders: aOrders });
}
/** Order form: whether a phone and an address are saved for the invitation holder. Only the last two
digits of the phone go out; the order takes the saved ones here, when the form leaves them empty. */
async function myDetails(oRequest, oEnv) {
	if (tooMany(`details:${oRequest.headers.get("CF-Connecting-IP") ?? "local"}`, 30)) return reply(oRequest, oEnv, 429, { error: "Demasiadas consultas seguidas. Volver a intentarlo en unos minutos." });
	const sBody = await oRequest.text();
	if (sBody.length > 500) return reply(oRequest, oEnv, 413, { error: "Consulta no válida." });
	let sCode = "";
	try {
		sCode = String(JSON.parse(sBody).code ?? "").slice(0, 40);
	} catch {
		return reply(oRequest, oEnv, 400, { error: "Consulta no válida." });
	}
	const oCustomers = await readJson(oEnv, "data/customers.json");
	const oCustomer = customerOfCode(sCode, oCustomers.value?.items ?? []);
	if (!oCustomer) return reply(oRequest, oEnv, 403, { error: "Invitación no válida." });
	return reply(oRequest, oEnv, 200, savedDetails(oCustomer));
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
		if (oRequest.method === "POST" && sPath === "/solicitud") return await placeRequest(oRequest, oEnv);
		if (oRequest.method === "POST" && sPath === "/mis-datos") return await myDetails(oRequest, oEnv);
		if (oRequest.method === "GET" && sPath === "/salud") return await health(oRequest, oEnv);
		return reply(oRequest, oEnv, 404, { error: "No encontrado." });
	} catch (oError) {
		return reply(oRequest, oEnv, 502, { error: `El buzón no pudo hablar con GitHub. ${oError instanceof Error ? oError.message : ""}`.trim() });
	}
} };
export { src_default as default };
