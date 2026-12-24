import {
  computeExpiresAt,
  detectContainerKind,
  extractFillTag,
  getPackagingLabel,
  normalizeAmountWithFillTag,
  sanitizeAmountLabel,
  statusFromExpiry,
} from './domain';
import type {
  FillLevelTag,
  FreshnessTier,
  InventoryCategory,
  InventoryItem,
  ItemStock,
  OpenUnit,
  PackagingKind,
  StockUnit,
  StorageLocation,
  StorageProfile,
  UrgencyStatus,
} from './types';

const MASS_UNITS = new Set<StockUnit>(['g', 'kg']);
const VOLUME_UNITS = new Set<StockUnit>(['ml', 'l']);

const UNIT_DISPLAY: Record<StockUnit, string> = {
  g: 'g',
  kg: 'kg',
  ml: 'ml',
  l: 'l',
  stk: 'Stk.',
  pack: 'Pack.',
  dose: 'Dose',
  glas: 'Glas',
  flasche: 'Flasche',
  tube: 'Tube',
  becher: 'Becher',
  bund: 'Bund',
  portion: 'Portion',
  scheibe: 'Scheibe',
  el: 'EL',
  tl: 'TL',
  wl: 'WL',
  tab: 'Tab',
  rolle: 'Rolle',
  knolle: 'Knolle',
  zehe: 'Zehe',
  kopf: 'Kopf',
};

const UNIT_DISPLAY_PLURAL: Partial<Record<StockUnit, string>> = {
  dose: 'Dosen',
  glas: 'Gläser',
  flasche: 'Flaschen',
  tube: 'Tuben',
  portion: 'Portionen',
  scheibe: 'Scheiben',
  tab: 'Tabs',
  rolle: 'Rollen',
  knolle: 'Knollen',
  zehe: 'Zehen',
  kopf: 'Köpfe',
};

export function fillTagToPercent(tag: FillLevelTag | ''): number {
  switch (tag) {
    case 'voll':
      return 100;
    case '¾ voll':
      return 75;
    case '½ voll':
      return 50;
    case '¼ voll':
      return 25;
    case 'kleiner Rest':
      return 10;
    default:
      return 100;
  }
}

export function percentToFillTag(percent: number): FillLevelTag {
  if (percent >= 92) return 'voll';
  if (percent >= 63) return '¾ voll';
  if (percent >= 38) return '½ voll';
  if (percent >= 18) return '¼ voll';
  return 'kleiner Rest';
}

export function normalizeRawUnit(raw: string): StockUnit | null {
  const cleaned = raw.trim().toLowerCase().replace(/\.$/, '');
  const map: Record<string, StockUnit> = {
    g: 'g',
    gramm: 'g',
    kg: 'kg',
    kilogramm: 'kg',
    ml: 'ml',
    milliliter: 'ml',
    l: 'l',
    liter: 'l',
    stk: 'stk',
    stück: 'stk',
    stueck: 'stk',
    knolle: 'knolle',
    knollen: 'knolle',
    zehe: 'zehe',
    zehen: 'zehe',
    kopf: 'kopf',
    köpfe: 'kopf',
    koepfe: 'kopf',
    pack: 'pack',
    packung: 'pack',
    packungen: 'pack',
    pck: 'pack',
    beutel: 'pack',
    dose: 'dose',
    dosen: 'dose',
    glas: 'glas',
    gläser: 'glas',
    glaeser: 'glas',
    flasche: 'flasche',
    flaschen: 'flasche',
    fl: 'flasche',
    tube: 'tube',
    tuben: 'tube',
    becher: 'becher',
    bund: 'bund',
    bünde: 'bund',
    portion: 'portion',
    portionen: 'portion',
    port: 'portion',
    scheibe: 'scheibe',
    scheiben: 'scheibe',
    el: 'el',
    esslöffel: 'el',
    tl: 'tl',
    teelöffel: 'tl',
    wl: 'wl',
    waschladungen: 'wl',
    tab: 'tab',
    tabs: 'tab',
    rolle: 'rolle',
    rollen: 'rolle',
  };
  return map[cleaned] ?? null;
}

export function formatNumberDe(value: number, maxDecimals = 2): string {
  const rounded = Math.round(value * 10 ** maxDecimals) / 10 ** maxDecimals;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(maxDecimals).replace(/0+$/, '').replace('.', ',');
}

export function formatUnitValue(value: number, unit: StockUnit): string {
  const safe = Math.max(0, value);
  if (unit === 'g' && safe >= 1000) {
    return `${formatNumberDe(safe / 1000, 2)} kg`;
  }
  if (unit === 'kg' && safe > 0 && safe < 1) {
    return `${formatNumberDe(safe * 1000, 0)} g`;
  }
  if (unit === 'ml' && safe >= 1000) {
    return `${formatNumberDe(safe / 1000, 2)} l`;
  }
  if (unit === 'l' && safe > 0 && safe < 1) {
    return `${formatNumberDe(safe * 1000, 0)} ml`;
  }
  const rounded = unit === 'g' || unit === 'ml' ? Math.round(safe) : Math.round(safe * 100) / 100;
  const label = rounded === 1 ? UNIT_DISPLAY[unit] : (UNIT_DISPLAY_PLURAL[unit] ?? UNIT_DISPLAY[unit]);
  return `${formatNumberDe(rounded, 2)} ${label}`;
}

export function unitDimension(unit?: StockUnit): 'mass' | 'volume' | 'other' {
  if (!unit) return 'other';
  if (MASS_UNITS.has(unit)) return 'mass';
  if (VOLUME_UNITS.has(unit)) return 'volume';
  return 'other';
}

export function convertUnitAmount(value: number, from: StockUnit, to: StockUnit): number | null {
  if (!Number.isFinite(value)) return null;
  if (from === to) return value;
  if (from === 'kg' && to === 'g') return value * 1000;
  if (from === 'g' && to === 'kg') return value / 1000;
  if (from === 'l' && to === 'ml') return value * 1000;
  if (from === 'ml' && to === 'l') return value / 1000;
  // Praktische Küchen-Umrechnung für EL/TL
  if (from === 'el') {
    if (to === 'ml' || to === 'g') return value * 15;
    if (to === 'l' || to === 'kg') return (value * 15) / 1000;
    if (to === 'tl') return value * 3;
  }
  if (from === 'tl') {
    if (to === 'ml' || to === 'g') return value * 5;
    if (to === 'l' || to === 'kg') return (value * 5) / 1000;
    if (to === 'el') return value / 3;
  }
  // Praxisübliche Knoblauch-Umrechnung: 1 Knolle ≈ 10 Zehen
  if (from === 'zehe' && to === 'knolle') return value / 10;
  if (from === 'knolle' && to === 'zehe') return value * 10;
  return null;
}

export function toBaseUnit(value: number, unit: StockUnit): { value: number; unit: StockUnit } {
  if (unit === 'kg') return { value: value * 1000, unit: 'g' };
  if (unit === 'l') return { value: value * 1000, unit: 'ml' };
  return { value, unit };
}

export interface ParsedPackSpec {
  packSize?: number;
  packUnit?: StockUnit;
  multiPackCount?: number;
  subPackSize?: number;
  fillTag: FillLevelTag | '';
  fillPercent: number;
  isExplicitlyOpen: boolean;
}

const PACK_SPEC_RE =
  /(?:(\d+)\s*[x×]\s*)?(?:(\d+)\s+)?(\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?|[½¼¾⅓⅔]|\d+(?:[.,]\d+)?)\s*(kg|kilogramm|g|gramm|ml|milliliter|l|liter|stk\.?|stück|stueck|knollen?|zehen?|kopf|packungen?|pack|pck\.?|beutel|dosen?|gläser|glaeser|glas|flaschen?|fl\.?|tuben?|becher|bünde|bund|portionen?|portion|port\.?|scheiben?|el|esslöffel|tl|teelöffel|wl|waschladungen|tabs?|rollen?)\b/i;

function parseNumericOrFractionToken(wholePart: string | undefined, mainPart: string): number {
  const whole = wholePart ? Number.parseFloat(wholePart.replace(',', '.')) : 0;
  const trimmed = (mainPart || '').trim();
  const unicodeMap: Record<string, number> = {
    '½': 0.5,
    '¼': 0.25,
    '¾': 0.75,
    '⅓': 1 / 3,
    '⅔': 2 / 3,
  };
  if (trimmed in unicodeMap) {
    return (Number.isFinite(whole) ? whole : 0) + unicodeMap[trimmed];
  }
  const slashIdx = trimmed.indexOf('/');
  if (slashIdx > 0) {
    const num = Number.parseFloat(trimmed.slice(0, slashIdx).replace(',', '.'));
    const den = Number.parseFloat(trimmed.slice(slashIdx + 1).replace(',', '.'));
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return (Number.isFinite(whole) ? whole : 0) + num / den;
    }
  }
  const base = Number.parseFloat(trimmed.replace(',', '.'));
  return (Number.isFinite(whole) ? whole : 0) + (Number.isFinite(base) ? base : 0);
}

export function parsePackSpec(amount: string): ParsedPackSpec {
  const raw = (amount || '').trim();
  const fillTag = extractFillTag(raw);
  const low = raw.toLowerCase();
  const isExplicitlyOpen =
    (fillTag !== '' && fillTag !== 'voll') || /\b(offen|angebrochen|geöffnet|rest)\b/i.test(low);
  const pctMatch = low.match(/(\d{1,3})\s*%/);
  const fillPercent = pctMatch
    ? Math.max(1, Math.min(100, Number.parseInt(pctMatch[1], 10)))
    : fillTag
      ? fillTagToPercent(fillTag)
      : isExplicitlyOpen
        ? 50
        : 100;

  const baseText = normalizeAmountWithFillTag(raw, '');
  const m = baseText.match(PACK_SPEC_RE);
  if (!m) {
    return { fillTag, fillPercent, isExplicitlyOpen };
  }
  const mult = m[1] ? Math.max(1, Number.parseInt(m[1], 10)) : 1;
  const singleVal = parseNumericOrFractionToken(m[2], m[3]);
  const parsedVal = singleVal * mult;
  const parsedUnit = normalizeRawUnit(m[4]);
  if (!parsedUnit || !Number.isFinite(parsedVal) || parsedVal <= 0) {
    return { fillTag, fillPercent, isExplicitlyOpen };
  }
  return {
    packSize: Math.round(parsedVal * 1000) / 1000,
    packUnit: parsedUnit,
    ...(mult > 1 ? { multiPackCount: mult, subPackSize: Math.round(singleVal * 1000) / 1000 } : {}),
    fillTag,
    fillPercent,
    isExplicitlyOpen,
  };
}

export const DISCRETE_COUNT_UNITS = new Set<StockUnit>([
  'stk',
  'scheibe',
  'tab',
  'wl',
  'rolle',
  'bund',
  'portion',
  'knolle',
  'zehe',
  'kopf',
]);

const DRY_MIX_OR_POWDER_RE =
  /(?:[a-zäöüß-]*)(?:kartoffelpüree|kartoffelbrei|püreepulver|pfanni|knorr\s+fix|maggi\s+fix|\bfix\b\s+(?:für|f\.|sauce|soße|auflauf|bolognese|gulasch|geschnetzeltes|chilli|chili|curry)|tütensuppe|instantsuppe|soßenpulver|saucenpulver|bratensoßenpulver|bratensaucenpulver|backmischung|kuchenglasur|puddingpulver|götterspeise|kloßmehl|kartoffelklöße|seidenklöße|klöße\s+pulver|knödelpulver|semmelknödel|semmelbrösel|paniermehl|brühpulver|tortenguss|sahnesteif|gelierzucker|speisewürze|das\s+komplette)/i;

const PERISHABLE_SAUCE_OR_DIP_RE =
  /(?:^|[\s(/\-])(?:bolognese|tomatensauce|tomatensoße|nudelsauce|nudelsoße|pastasauce|pastasoße|rahmsauce|rahmsoße|sahnesauce|sahnesoße|käsesauce|käsesoße|bratensauce|bratensoße|passata|tzatziki|zaziki|hummus|guacamole|kräuterbutter|fleischsalat)\b/i;

const CONDIMENT_COMPOUND_RE =
  /(?:[a-zäöüß-]*)(?:sojasauce|sojasoße|teriyaki(?:sauce|soße)?|ketchup|senf|mayo|mayonnaise|remoulade|sriracha|tabasco|worcester(?:shire)?(?:sauce|soße)?|fischsauce|fischsoße|austern(?:sauce|soße)|oyster[\s-]*sauce|hoisin(?:sauce|soße)?|sweet[\s-]*chili(?:sauce|soße)?|chilisauce|chilisoße|bbq[\s-]*(?:sauce|soße)|barbecue[\s-]*(?:sauce|soße)|knoblauch(?:sauce|soße)|currysauce|currysoße|grillsauce|grillsoße|steaksauce|steaksoße|würzsauce|würzsoße|salatdressing|dressing|vinaigrette|balsamico|essig|maggi|flüssigwürze|speisewürze|würzpaste|brühpaste|sambal|harissa|gochujang|miso(?:paste)?|currypaste|sardellenpaste|olivenpaste|tapenade|pesto|aioli|chutney|salsa|relish|kapern|wasabi|meerrettich|olivenöl|rapsöl|sonnenblumenöl|sesamöl|chiliöl|kokosöl|erdnussöl|leinöl|trüffelöl|bratöl|speiseöl|kräuteröl|knoblauchöl|honig|ahornsirup|agavendicksaft|marmelade|konfitüre|erdnussbutter|erdnussmus|mandelmus|tahini|tahina|nutella|paprikapulver|kurkuma|zimt|currypulver|kreuzkümmel|cumin|chiliflocken|cayenne|muskat|knoblauchpulver|zwiebelpulver|gemüsebrühe|hühnerbrühe|rinderbrühe|brühwürfel|brühe|gemüsefond|soßenbinder|saucenbinder|speisestärke|maisstärke|backpulver|natron|vanille(?:extrakt|zucker)?|gewürz(?:mischung|salz|pulver)?|hefeextrakt|pfeffer(?:körner)?|meersalz|salz|zitronensaft|limettensaft|essiggurken|gewürzgurken|cornichons|silberzwiebeln|peperoni\s*(?:glas|mild|scharf)|oliven\s*(?:glas|schwarz|grün)|jalapeños?|preiselbeeren|apfelmus|sirup|soßenpulver|saucenpulver)\b/i;

const SMALL_DOSE_CONDIMENT_RE = CONDIMENT_COMPOUND_RE;

export function isSmallDoseCondiment(
  itemOrName:
    | string
    | {
        name?: string;
        category?: InventoryCategory;
        storageLocation?: StorageLocation;
      }
): boolean {
  const name = typeof itemOrName === 'string' ? itemOrName : itemOrName.name ?? '';
  const low = name.toLowerCase();
  const storageLocation = typeof itemOrName === 'string' ? undefined : itemOrName.storageLocation;
  if (!low.trim()) return false;
  if (PERISHABLE_SAUCE_OR_DIP_RE.test(low) && !DRY_MIX_OR_POWDER_RE.test(low)) return false;
  // Tomatenmark als Tube (200 g) wird meist teelöffel-/esslöffelweise genutzt; Dose (140 g) oft ganz.
  if (/\btomatenmark\b/.test(low) && !/\bdose\b/.test(low)) return true;
  if (SMALL_DOSE_CONDIMENT_RE.test(low) || DRY_MIX_OR_POWDER_RE.test(low)) return true;
  if (/\böl\b/.test(low) && !/\b(?:fisch|sardinen|thunfisch|oliven|tomaten|schafskäse|feta)\s+in\s+öl\b/.test(low)) return true;
  if (storageLocation === 'Gewürzregal') return true;
  return false;
}

const DRY_SHELF_STABLE_BOX_RE =
  /(?:[a-zäöüß-]*)(?:spaghetti|penne|fusilli|rigatoni|tagliatelle|farfalle|makkaroni|lasagneplatten|tortiglioni|orecchiette|orzo|kritharaki|pasta|nudeln?|nudelbox(?:en)?|nudelschachtel(?:n)?|ramen(?:[-\s]?box)?|udon|soba|glasnudeln?|reisnudeln?|mie[-\s]?nudeln?|eiernudeln?|bandnudeln?|fadennudeln?|suppennudeln?|bratnudeln?|wok[-\s]?nudeln?|yum\s*yum|buldak|nongshim|basmati(?:reis)?|jasminreis|risottoreis|sushireis|vollkornreis|naturreis|langkornreis|wildreis|reis|linsen|kichererbsen|trockenbohnen|couscous|bulgur|quinoa|polenta|grieß|haferflocken|porridge|müsli|cornflakes|granola|weizenmehl|dinkelmehl|roggenmehl|kartoffelmehl|mandelmehl|kokosmehl|mehl|speisestärke|maisstärke|paniermehl|panko|puderzucker|zucker|backpulver|natron|trockenhefe|vanillezucker|kakao(?:pulver)?|kaffee(?:bohnen|pulver)?|espresso|kräutertee|grüntee|schwarztee|matcha|tee|nüsse|mandeln|cashews|walnüsse|erdnüsse|sonnenblumenkerne|kürbiskerne|kerne|sesam|chiasamen|leinsamen|kartoffelchips|chips|cracker|knäckebrot|zwieback|grissini|croutons|reiswaffeln|schokolade|kartoffelpüree|kartoffelbrei|backmischung|puddingpulver|tütensuppe|dashi(?:[\s-]?kombu)?|kombu|konbu|wakame|noriblätter|nori(?:-\s*blätter)?|algenblätter|katsuobushi|bonitoflocken|trockenpilze|shiitake\s+getrocknet)\b/i;

const PERISHABLE_WET_OR_FRESH_RE =
  /(?:^|[\s(/\-])(?:frisch(?:e[rsn]?)?|kühlregal|gekühlt|spätzle|schupfnudeln|tortellini|tortelloni|ravioli|maultaschen|gnocchi|milchreis\s*(?:becher|frisch|fertig|sahne|apfel|zimt)|joghurt|pudding|becher|fertiggericht|dose|dosen|konserve|kokosmilch|passata|dosentomaten|tomatenmark\s*\(?\s*dose|in\s+sauce|in\s+soße|zubereitet|gekocht)\b/i;

const FRESH_HERB_ONLY_RE = /\b(?:basilikum|koriander|petersilie|schnittlauch|dill|minze|rosmarin|thymian|oregano)\b/i;

/**
 * Erkennt trockene, ungekühlte Vorräte in Kartons, Boxen, Tüten oder Beuteln
 * (z. B. angebrochene Nudelbox, Spaghetti, Penne, Reis, Linsen, Haferflocken, Mehl, Kartoffelpüree-Pulver),
 * die auch nach dem Öffnen monatelang haltbar sind.
 */
export function isDryShelfStableFoodItem(
  item: Pick<InventoryItem, 'name' | 'category' | 'storageLocation' | 'amount' | 'stock' | 'notes'>
): boolean {
  if (item.stock?.isLeftover) return false;
  const text = `${item.name || ''} ${item.amount || ''} ${item.notes || ''}`.toLowerCase();
  if (!text.trim()) return false;
  if (PERISHABLE_WET_OR_FRESH_RE.test(text) && !DRY_MIX_OR_POWDER_RE.test(text)) return false;

  // Trockene Karton-/Nudelbox-/Pasta-/Pulver-Artikel bleiben auch dann haltbar, wenn ein Scanner sie versehentlich unter Kühlung/Frisch abgelegt hat
  if (
    item.category === 'Kühlung (Milch/Fleisch/Tofu)' &&
    !/(?:nudelbox|spaghetti|penne|fusilli|pasta|reis|mehl|haferflocken|müsli|trocken|kartoffelpüree|kartoffelbrei|pfanni|fix|soßenpulver|backmischung)/i.test(text)
  ) {
    return false;
  }
  if (
    item.category === 'Frisch & Gemüse' &&
    !/(?:nudelbox|spaghetti|penne|fusilli|pasta|trocken|karton|box|kartoffelpüree|kartoffelbrei|pfanni|püree|fix|soßenpulver|backmischung)/i.test(text)
  ) {
    return false;
  }
  if (/\berbsen\b/i.test(text) && !/\btrocken/i.test(text) && (item.category === 'Tiefkühl' || item.storageLocation === 'Gefrierfach')) {
    return false;
  }
  if (DRY_SHELF_STABLE_BOX_RE.test(text) || DRY_MIX_OR_POWDER_RE.test(text)) return true;
  if (/\berbsen\b/i.test(text) && item.category === 'Trocken & Konserven' && !/\bdose\b/i.test(text)) {
    return true;
  }

  // Trockene Karton-/Beutel-Vorräte im Vorratsschrank ohne Konserven/Dosen-Verderb
  const pkg = detectContainerKind(item.name || '', false);
  if (
    (item.category === 'Trocken & Konserven' ||
      item.category === 'Asia / Spezial' ||
      item.category === 'Snacks & Süßes') &&
    (pkg === 'carton' || pkg === 'bag') &&
    !/\b(?:brot|toast|brötchen|wrap|milch|drink|tomaten|sauce|soße|pesto)\b/i.test(text)
  ) {
    return true;
  }
  return false;
}

/**
 * Erkennt Artikel, die KEINE kritischen oder dringend zu rettenden Lebensmittel sind:
 * - Non-Food (Haushalt & Drogerie, Küche & Non-Food)
 * - Würzmittel, Saucen, Öle, Essig, Pasten, Gewürze, Honig/Aufstriche, Essigkonserven
 * - Trockene Kartons/Boxen/Tüten/Pulver (Nudeln, Nudelbox, Spaghetti, Penne, Reis, Mehl, Kartoffelpüree-Pulver, Fix-Tüten, Kaffee/Tee, Snacks)
 */
export function isShelfStableNonCriticalItem(
  item: Pick<InventoryItem, 'name' | 'category' | 'storageLocation' | 'amount' | 'stock' | 'notes'>
): boolean {
  if (item.category === 'Haushalt & Drogerie' || item.category === 'Küche & Non-Food') {
    return true;
  }
  if (item.stock?.isLeftover) return false;
  if (item.storageLocation === 'Gewürzregal') {
    return true;
  }
  if (isDryShelfStableFoodItem(item)) return true;

  const text = `${item.name || ''} ${item.notes || ''}`.toLowerCase();
  const driedHerbOrSpice = /\b(?:getrocknet|gerebelt|gemahlen|pulver|gewürz|glas|streuer)\b/i.test(text);
  if (FRESH_HERB_ONLY_RE.test(text) && !driedHerbOrSpice && (item.category === 'Frisch & Gemüse' || item.storageLocation === 'Kühlschrank')) {
    return false;
  }
  if (isSmallDoseCondiment(item)) {
    return true;
  }
  if (item.category === 'Frisch & Gemüse') {
    return false;
  }
  if (item.category === 'Kühlung (Milch/Fleisch/Tofu)') {
    return false;
  }
  if (
    item.category === 'Asia / Spezial' &&
    /(?:sauce|soße|paste|öl|oil|essig|tube|flasche|glas|pulver|gewürz)/i.test(text) &&
    !PERISHABLE_WET_OR_FRESH_RE.test(text)
  ) {
    return true;
  }
  return false;
}

export function getEffectiveUrgencyStatus(
  item: Pick<InventoryItem, 'name' | 'category' | 'storageLocation' | 'amount' | 'stock' | 'notes' | 'status'>
): UrgencyStatus {
  if (isShelfStableNonCriticalItem(item)) {
    return 'Vorrat (haltbar)';
  }
  return item.status;
}

export function isItemCriticalFood(
  item: Pick<InventoryItem, 'name' | 'category' | 'storageLocation' | 'amount' | 'stock' | 'notes' | 'status' | 'quantity'>
): boolean {
  if (item.quantity <= 0) return false;
  if (isShelfStableNonCriticalItem(item)) return false;
  return item.status === 'Kritisch (1-2 Tage)';
}

export function isItemUrgentOrCriticalFood(
  item: Pick<InventoryItem, 'name' | 'category' | 'storageLocation' | 'amount' | 'stock' | 'notes' | 'status' | 'quantity' | 'expiresAt'>,
  options?: { includeOpen?: boolean; refIso?: string }
): boolean {
  if (item.quantity <= 0) return false;
  if (isShelfStableNonCriticalItem(item)) return false;
  const isFrozen = item.category === 'Tiefkühl' || item.storageLocation === 'Gefrierfach';
  if (item.status === 'Kritisch (1-2 Tage)' || item.status === 'Bald (diese Woche)') {
    return true;
  }
  if (isFrozen) {
    return false;
  }
  if (options?.includeOpen !== false && (item.stock?.openUnits?.length ?? 0) > 0) {
    const refIso = (options?.refIso || new Date().toISOString()).slice(0, 10);
    const openDates = (item.stock?.openUnits ?? [])
      .map((o) => o.expiresAt)
      .filter((d): d is string => Boolean(d && d.length >= 10))
      .sort((a, b) => a.localeCompare(b));
    const earliestOpenExpiry = openDates[0] || (item.expiresAt && item.expiresAt.length >= 10 ? item.expiresAt.slice(0, 10) : '');
    if (earliestOpenExpiry) {
      const diffMs = Date.parse(`${earliestOpenExpiry.slice(0, 10)}T12:00:00Z`) - Date.parse(`${refIso}T12:00:00Z`);
      const daysRemaining = Math.round(diffMs / (24 * 60 * 60 * 1000));
      if (daysRemaining <= 10) return true;
      if (daysRemaining > 14) return false;
    }
    const openShelf = item.stock?.shelfLifeAfterOpenDays;
    if (typeof openShelf === 'number' && openShelf > 0) {
      return openShelf <= 14;
    }
    return suggestShelfLifeAfterOpen(item.name, item.category, undefined, item.storageLocation) <= 14;
  }
  return false;
}

export function isDiscreteCountPack(
  input: Pick<ItemStock, 'packSize' | 'packUnit'> | InventoryItem
): boolean {
  const st = 'name' in input ? getEffectiveStock(input) : input;
  return Boolean(st.packUnit && DISCRETE_COUNT_UNITS.has(st.packUnit) && (st.packSize ?? 1) > 1);
}

export function suggestShelfLifeAfterOpen(
  name: string,
  category: InventoryCategory,
  packaging?: PackagingKind,
  storageLocation?: StorageLocation
): number {
  const low = (name || '').toLowerCase();
  const detectedPkg =
    packaging && packaging !== 'auto'
      ? packaging
      : (detectContainerKind(name, true) as Exclude<PackagingKind, 'auto'> | '');

  if (storageLocation === 'Gefrierfach' || detectedPkg === 'frozen' || category === 'Tiefkühl') {
    return 90;
  }
  if (/knoblauch/.test(low) && !/(?:pulver|salz|öl|paste|sauce|soße|dip)/.test(low)) {
    return 14;
  }
  if (/(?:zwiebeln?|schalotten?)/.test(low) && !/(?:frühlingszwiebel|lauchzwiebel|silberzwiebel|pulver|röstzwiebel)/.test(low)) {
    return 14;
  }
  if (/(?:kartoffeln?|speisekartoffeln?|süßkartoffeln?|drillinge)/.test(low) && !/(?:chips|salat|püree|brei|pommes)/.test(low)) {
    return 14;
  }
  if (/frischmilch|vollmilch|weidemilch|buttermilch|\bmilch\b/.test(low) && !/(?:hafer|soja|mandel|reis|kokos|h-milch)/.test(low)) {
    return 5;
  }
  if (/haferdrink|hafermilch|sojamilch|mandelmilch|h-milch/.test(low)) {
    return 7;
  }
  if (/sahne|schmand|kokosmilch/.test(low)) {
    return detectedPkg === 'can' ? 4 : 5;
  }
  if (/tofu|tempeh|seitan/.test(low)) return 5;
  if (/hackfleisch|hähnchen|pute|fisch|lachs|thunfisch/.test(low)) {
    return detectedPkg === 'can' ? 3 : 2;
  }
  if (/frischkäse|quark|joghurt|skyr|ricotta|mascarpone|crème fraîche|hüttenkäse/.test(low)) return 7;
  if (/parmesan|grana padano|pecorino|bergkäse|hartkäse|butter|margarine/.test(low)) return 21;
  if (/gouda|cheddar|emmental(?:er)?|schnittkäse|feta|mozzarella/.test(low)) return 10;
  if (/(?:passata|passierte tomaten|dosentomaten|tomatensauce|tomatensoße|nudelsauce|nudelsoße|bolognese)/.test(low) && !DRY_MIX_OR_POWDER_RE.test(low)) {
    return detectedPkg === 'jar' ? 6 : 5;
  }
  if (/pesto/.test(low)) {
    return detectedPkg === 'jar' ? 21 : 10;
  }
  if (/tomatenmark/.test(low)) {
    return detectedPkg === 'can' || /\bdose\b/.test(low) ? 5 : 45;
  }
  if (/(?:sojasauce|sojasoße|teriyaki|essig|balsamico|öl\b|olivenöl|rapsöl|sonnenblumenöl|sesamöl|chiliöl|kokosöl|sriracha|tabasco|worcester|maggi|flüssigwürze|zitronensaft|limettensaft)/.test(low)) {
    return 240;
  }
  if (/(?:senf|ketchup|gewürzketchup|bbq|grillsauce)/.test(low)) {
    return detectedPkg === 'tube' ? 180 : 150;
  }
  if (/(?:mayo|mayonnaise|remoulade|aioli)/.test(low)) {
    return detectedPkg === 'tube' ? 90 : 75;
  }
  if (/(?:erdnussbutter|erdnussmus|mandelmus|tahini|honig|marmelade|konfitüre|misopaste|gochujang|currypaste|würzpaste|sambal|harissa|hoisin|austernsoße|austernsauce|fischsauce|fischsoße|sweet[\s-]*chili|chilisauce|chilisoße|chutney|essiggurken|gewürzgurken|oliven|silberzwiebeln|preiselbeeren|apfelmus)/.test(low)) {
    return 150;
  }
  if (isSmallDoseCondiment({ name, category, storageLocation })) {
    return 150;
  }
  if (
    (!PERISHABLE_WET_OR_FRESH_RE.test(low) || DRY_MIX_OR_POWDER_RE.test(low)) &&
    (DRY_SHELF_STABLE_BOX_RE.test(low) || DRY_MIX_OR_POWDER_RE.test(low)) &&
    detectedPkg !== 'can'
  ) {
    return 240;
  }
  if (/brot|toast|brötchen|wrap/.test(low)) return 5;

  if (detectedPkg === 'tube') return 90;
  if (detectedPkg === 'can') return 4;
  if (detectedPkg === 'carton') {
    if (category === 'Kühlung (Milch/Fleisch/Tofu)' || category === 'Frisch & Gemüse') return 5;
    if (category === 'Getränke') return 7;
    return 180;
  }
  if (detectedPkg === 'jar') {
    if (category === 'Haushalt & Drogerie' || category === 'Küche & Non-Food') return 365;
    return category === 'Trocken & Konserven' || category === 'Asia / Spezial' ? 120 : 10;
  }
  if (detectedPkg === 'bottle') {
    if (category === 'Haushalt & Drogerie' || category === 'Küche & Non-Food') return 365;
    if (category === 'Getränke') return 7;
    if (category === 'Asia / Spezial') return 180;
    return 60;
  }
  if (detectedPkg === 'cup') return 7;
  if (detectedPkg === 'block') return category === 'Kühlung (Milch/Fleisch/Tofu)' ? 10 : 30;
  if (detectedPkg === 'bag') {
    if (category === 'Frisch & Gemüse' || category === 'Backwaren & Sonstiges') return 6;
    return 180;
  }
  if (detectedPkg === 'fresh') return 5;

  if (category === 'Frisch & Gemüse') return 5;
  if (category === 'Kühlung (Milch/Fleisch/Tofu)') return 6;
  if (category === 'Asia / Spezial') return 150;
  if (category === 'Trocken & Konserven') return 150;
  if (category === 'Haushalt & Drogerie' || category === 'Küche & Non-Food') return 365;
  return 7;
}

export interface ShelfLifeSuggestion {
  shelfLifeDays: number;
  afterOpenDays: number;
  resolvedPackaging: Exclude<PackagingKind, 'auto'> | '';
  reason: string;
}

/**
 * Automatischer MHD-Vorschlag abhängig von Produktname, Verpackungsart, Kategorie und Lagerort.
 * Alle Werte sind realistische Haushalts-Richtwerte — Packung/MHD bleiben immer maßgeblich.
 */
export function suggestShelfLifeProfile(
  name: string,
  category: InventoryCategory,
  packaging: PackagingKind = 'auto',
  storageLocation?: StorageLocation
): ShelfLifeSuggestion {
  const low = (name || '').toLowerCase();
  const explicitPkg = packaging !== 'auto' ? packaging : '';
  const detectedPkg = (explicitPkg ||
    detectContainerKind(name, true) ||
    '') as Exclude<PackagingKind, 'auto'> | '';
  const afterOpenDays = suggestShelfLifeAfterOpen(name, category, packaging, storageLocation);

  let shelfLifeDays: number;
  if (storageLocation === 'Gefrierfach' || detectedPkg === 'frozen' || category === 'Tiefkühl') {
    if (/hackfleisch|fisch|lachs|garnelen|hähnchen|fleisch/.test(low)) shelfLifeDays = 120;
    else if (/eis|speiseeis|joghurteis/.test(low)) shelfLifeDays = 180;
    else shelfLifeDays = 180;
  } else if (/knoblauch/.test(low) && !/(?:pulver|salz|öl|paste|sauce|soße|dip)/.test(low)) {
    shelfLifeDays = 45;
  } else if (/(?:zwiebeln?|schalotten?)/.test(low) && !/(?:frühlingszwiebel|lauchzwiebel|silberzwiebel|pulver|röstzwiebel)/.test(low)) {
    shelfLifeDays = 35;
  } else if (/(?:speisekartoffeln?|süßkartoffeln?|kartoffeln?|drillinge)/.test(low) && !/(?:chips|salat|püree|brei|pommes|tk)/.test(low)) {
    shelfLifeDays = 30;
  } else if (detectedPkg === 'can') {
    shelfLifeDays = 540;
  } else if (detectedPkg === 'tube') {
    shelfLifeDays = /tomatenmark|senf|ketchup|mayo/.test(low) ? 240 : 180;
  } else if (detectedPkg === 'jar') {
    if (/honig|salz|gewürz|pulver/.test(low)) shelfLifeDays = 540;
    else if (/pesto|frisch|antipasti/.test(low)) shelfLifeDays = 180;
    else shelfLifeDays = 365;
  } else if (detectedPkg === 'bottle') {
    if (
      /öl|essig|balsamico|sojasauce|sojasoße|teriyaki|sirup|tabasco|sriracha|worcester|maggi|spülmittel|waschmittel|duschgel|shampoo/.test(low) ||
      category === 'Haushalt & Drogerie' ||
      category === 'Küche & Non-Food'
    ) {
      shelfLifeDays = 365;
    } else if (/senf|ketchup|gewürzketchup|bbq|grillsauce/.test(low)) {
      shelfLifeDays = 270;
    } else if (/frischmilch|vollmilch|weidemilch|buttermilch|smoothie|frisch.*saft/.test(low)) {
      shelfLifeDays = 10;
    } else if (category === 'Kühlung (Milch/Fleisch/Tofu)') {
      shelfLifeDays = 18;
    } else {
      shelfLifeDays = 240;
    }
  } else if (detectedPkg === 'carton') {
    if (/frischmilch|vollmilch|weidemilch/.test(low)) shelfLifeDays = 10;
    else if (/hafermilch|haferdrink|sojamilch|mandelmilch|h-milch/.test(low)) shelfLifeDays = 120;
    else if (/\bei(er)?\b|freilandeier|bio-eier/.test(low)) shelfLifeDays = 28;
    else if (category === 'Kühlung (Milch/Fleisch/Tofu)') shelfLifeDays = 18;
    else shelfLifeDays = 270;
  } else if (detectedPkg === 'cup') {
    if (/schmand|crème fraîche|sahne|ricotta|mascarpone/.test(low)) shelfLifeDays = 18;
    else shelfLifeDays = 21;
  } else if (detectedPkg === 'block') {
    if (/parmesan|grana padano|pecorino|hartkäse|schokolade|butter/.test(low)) shelfLifeDays = 35;
    else if (/gouda|cheddar|emmental|tofu|tempeh|feta|mozzarella/.test(low)) shelfLifeDays = 21;
    else if (/brot|toast|bacon|speck|schinken/.test(low)) shelfLifeDays = 7;
    else shelfLifeDays = 28;
  } else if (detectedPkg === 'bag') {
    if (/rucola|feldsalat|babyspinat|spinat/.test(low)) shelfLifeDays = 5;
    else if (/salat|eisberg/.test(low)) shelfLifeDays = 7;
    else if (/brot|toast|brötchen/.test(low)) shelfLifeDays = 7;
    else if (/kartoffel|zwiebel|knoblauch/.test(low)) shelfLifeDays = 30;
    else if (/karotte|möhre|apfel/.test(low)) shelfLifeDays = 24;
    else if (category === 'Frisch & Gemüse' || category === 'Backwaren & Sonstiges') shelfLifeDays = 8;
    else shelfLifeDays = 270;
  } else if (detectedPkg === 'fresh') {
    if (/lachs|fisch|hackfleisch|hähnchen|pute/.test(low)) {
      shelfLifeDays = 3;
    } else if (/beere|himbeere|erdbeere|spinat|babyspinat|rucola|feldsalat/.test(low)) {
      shelfLifeDays = 4;
    } else if (/salat|romana|eisberg|kräuter|koriander|basilikum|petersilie|schnittlauch|champignon|pilz|banane/.test(low)) {
      shelfLifeDays = 6;
    } else if (/knoblauch/.test(low)) {
      shelfLifeDays = 45;
    } else if (/zwiebel|schalotte/.test(low)) {
      shelfLifeDays = 35;
    } else if (/kartoffel/.test(low)) {
      shelfLifeDays = 30;
    } else if (/ingwer|apfel|äpfel|kohl|kürbis/.test(low)) {
      shelfLifeDays = 28;
    } else if (/karotte|möhre|zitrone|limette|orange/.test(low)) {
      shelfLifeDays = 21;
    } else if (/tomate|gurke|paprika|zucchini|brokkoli/.test(low)) {
      shelfLifeDays = 9;
    } else {
      shelfLifeDays = 8;
    }
  } else {
    switch (category) {
      case 'Frisch & Gemüse':
        shelfLifeDays = 8;
        break;
      case 'Kühlung (Milch/Fleisch/Tofu)':
        shelfLifeDays = 14;
        break;
      case 'Backwaren & Sonstiges':
        shelfLifeDays = 6;
        break;
      case 'Snacks & Süßes':
        shelfLifeDays = 120;
        break;
      case 'Getränke':
        shelfLifeDays = 180;
        break;
      case 'Haushalt & Drogerie':
      case 'Küche & Non-Food':
        shelfLifeDays = 365;
        break;
      default:
        shelfLifeDays = 240;
        break;
    }
  }

  if (storageLocation === 'Kühlschrank' && detectedPkg === 'bag' && shelfLifeDays > 30) {
    shelfLifeDays = Math.min(shelfLifeDays, 30);
  }
  if (storageLocation === 'Gewürzregal') {
    shelfLifeDays = Math.max(shelfLifeDays, 365);
  }

  const pkgLabel = detectedPkg ? getPackagingLabel(detectedPkg) : '';
  const parts = [pkgLabel || category, storageLocation].filter(Boolean);
  return {
    shelfLifeDays,
    afterOpenDays: Math.min(shelfLifeDays, afterOpenDays),
    resolvedPackaging: detectedPkg,
    reason: `${parts.join(' · ')}: ca. ${shelfLifeDays} T. (offen ${Math.min(shelfLifeDays, afterOpenDays)} T.) · Packung prüfen`,
  };
}

export interface PlannedIngredientFreshness {
  tier: FreshnessTier;
  shelfLifeDays: number;
  afterOpenDays: number;
  label: string;
  freezeable: boolean;
}

const PLANNED_FRESHNESS_CACHE = new Map<string, PlannedIngredientFreshness>();

/**
 * Schätzt die reale Frische-Haltbarkeit einer Einkaufszutat ab Einkaufstag bis Kochtag
 * (inkl. angebrochenem Zustand & kleinem Kühlschrank).
 */
export function estimatePlannedIngredientFreshness(
  ingredientName: string,
  productLabel?: string,
  storageProfile?: StorageProfile
): PlannedIngredientFreshness {
  const combined = `${ingredientName || ''} ${productLabel || ''}`.trim();
  const fridgeKey = storageProfile?.fridge ?? 'medium';
  const cacheKey = `${combined.toLowerCase()}::${fridgeKey}`;
  const cached = PLANNED_FRESHNESS_CACHE.get(cacheKey);
  if (cached) return cached;

  const low = combined.toLowerCase();
  const tinyFridge = fridgeKey === 'small';

  let result: PlannedIngredientFreshness;

  if (/\b(?:tk|tiefkühl|frozen)\b|rahmspinat|tk-/.test(low)) {
    result = {
      tier: 'frozen',
      shelfLifeDays: 120,
      afterOpenDays: 90,
      label: 'Tiefkühl',
      freezeable: false,
    };
  } else if (
    !/\b(?:dose|dosen|konserve|glas|mark|sauce|soße|ketchup|pesto|pulver|chips|getrocknet|tk)\b|kräuter(?:butter|quark|frischkäse|salz)/.test(
      low
    ) &&
    /(?:\blachs(?:filet)?\b|\bfisch\b|\bforelle\b|\bkabeljau\b|\bseelachs\b|\bgarnelen\b|\bscampi\b|hackfleisch|rinderhack|hähnchen|hühnchen|\bpute\b|putenbrust|geschnetzeltes|babyspinat|blattspinat|\bspinat\b|\brucola\b|feldsalat|\bromana\b|salatherz|kopfsalat|eisbergsalat|\bkräuter\b|basilikum|petersilie|koriander|schnittlauch|\bdill\b|himbeer|erdbeer|blaubeer|heidelbeer|\bbeeren\b|\bsprossen\b)/.test(
      low
    )
  ) {
    const isMeatOrFish = /(?:\blachs|\bfisch|\bforelle|\bkabeljau|\bseelachs|\bgarnelen|\bscampi|hackfleisch|rinderhack)/.test(low);
    const isVeryFragile = isMeatOrFish || /(?:himbeer|erdbeer|\bbeeren\b|babyspinat|\bspinat\b)/.test(low);
    const baseDays = isMeatOrFish ? 2 : isVeryFragile ? 4 : 5;
    const adjustedDays = tinyFridge ? Math.max(2, baseDays - 1) : baseDays;
    result = {
      tier: 'ultra_fresh',
      shelfLifeDays: adjustedDays,
      afterOpenDays: Math.min(isMeatOrFish ? 2 : 3, adjustedDays),
      label: `sehr frisch · ~${adjustedDays} T.`,
      freezeable: /(?:\blachs|\bfisch|\bforelle|\bkabeljau|\bseelachs|\bgarnelen|hackfleisch|hähnchen|pute|fleisch|\bbeeren\b)/.test(
        low
      ),
    };
  } else if (
    isDryShelfStableFoodItem({ name: combined, amount: '', category: 'Trocken & Konserven' }) ||
    isSmallDoseCondiment(combined) ||
    /\b(?:dose|dosen|passata|passierte\s*tomaten|tomatenpassata|dosentomaten|stückige\s*tomaten|gehackte\s*tomaten|geschälte\s*tomaten|pesto|tomatenmark|kokosmilch|linsen|kichererbsen|bohnen|mais|nudeln|spaghetti|penne|fusilli|tagliatelle|rigatoni|udon|reisnudeln|basmati(?:reis)?|jasmin(?:reis)?|vollkornreis|\breis\b|haferflocken|mehl|grieß|couscous|quinoa|bulgur|hafermilch|haferdrink|sojamilch|mandelmilch|h-milch|sojasauce|sojasoße|teriyaki|currypaste|miso(?:paste)?|tahini|honig|sirup|marmelade|konfitüre|nutella|erdnussbutter|olivenöl|sesamöl|rapsöl|speiseöl|\böl\b|essig|gewürz|brühe|senf|mayo|mayonnaise|ketchup|thunfisch)\b/.test(
      low
    )
  ) {
    const wetOpenedDays =
      /(?:passata|passierte\s*tomaten|tomatenpassata|dosentomaten|stückige\s*tomaten|gehackte\s*tomaten|geschälte\s*tomaten|kokosmilch)/.test(
        low
      )
        ? 5
        : /pesto/.test(low)
          ? 21
          : /tomatenmark/.test(low) && !/\bdose\b/.test(low)
            ? 45
            : 150;
    result = {
      tier: 'pantry',
      shelfLifeDays: 240,
      afterOpenDays: wetOpenedDays,
      label: 'Vorrat · haltbar',
      freezeable: false,
    };
  } else if (
    /(?:champignons?|pfifferlinge|kräuterseitlinge|\bpilze?\b|(?:rispen|cherry|strauch|cocktail)?tomaten?|salatgurke|\bgurken?\b|(?:spitz|gemüse)?paprika|\bzucchini\b|\bbrokkoli\b|\bblumenkohl\b|\bauberginen?\b|pak\s*choi|\bavocados?\b|frühlingszwiebeln?|lauchzwiebeln?|\bporree\b|\blauch\b|\bspargel\b|vollkornbrot|mischbrot|\bbrot\b|\btoast(?:brot)?\b|ciabatta|baguette|\bbrötchen\b|\bwraps?\b|\btortillas?\b|frischmilch|vollmilch|weidemilch|\bmilch\b|schlagsahne|\bsahne\b|\bschmand\b|crème\s*fraîche|kochcreme|\bspeck\b|\bbacon\b|\bschinken\b|\bbananen?\b|\btrauben\b|\bbirnen?\b)/.test(
      low
    )
  ) {
    const isMushroomOrBanana = /(?:champignons?|\bpilze?\b|\bavocados?|\bbananen?)/.test(low);
    const baseDays = isMushroomOrBanana ? 6 : 8;
    const adjustedDays = tinyFridge ? Math.max(5, baseDays - 1) : baseDays;
    result = {
      tier: 'fresh_chilled',
      shelfLifeDays: adjustedDays,
      afterOpenDays: Math.min(5, adjustedDays),
      label: `frisch · ~${adjustedDays} T.`,
      freezeable: /(?:brot|toast|ciabatta|baguette|brötchen|wraps?)/.test(low),
    };
  } else if (
    /(?:joghurt|skyr|quark|kefir|frischkäse|mozzarella|feta|ricotta|halloumi|gouda|cheddar|emmental(?:er)?|bergkäse|parmesan|grana|pecorino|räuchertofu|\btofu\b|tempeh|\beier\b|\bbutter\b|margarine|süßkartoffeln?|speisekartoffeln?|kartoffeln?|drillinge|\bkarotten?\b|\bmöhren?\b|gemüsezwiebeln?|speisezwiebeln?|schalotten?|\bzwiebeln?\b|\bknoblauch\b|\bingwer\b|\bäpfel\b|\bapfel\b|\bzitronen?\b|\blimetten?\b|\borangen?\b|weißkohl|rotkohl|spitzkohl|\bkohl\b|\bkürbis\b)/.test(
      low
    )
  ) {
    const isGarlic = /\bknoblauch\b/.test(low);
    const isOnion = /(?:gemüsezwiebeln?|speisezwiebeln?|schalotten?|\bzwiebeln?\b)/.test(low);
    const isPotato = /(?:süßkartoffeln?|speisekartoffeln?|kartoffeln?|drillinge)/.test(low);
    const isShortDairyOrTofu = /(?:joghurt|skyr|quark|kefir|mozzarella|ricotta|\btofu\b|tempeh)/.test(low);
    const baseDays = isGarlic ? 45 : isOnion ? 35 : isPotato ? 30 : isShortDairyOrTofu ? 14 : 21;
    const adjustedDays = tinyFridge && isShortDairyOrTofu ? 10 : baseDays;
    result = {
      tier: 'hardy_produce',
      shelfLifeDays: adjustedDays,
      afterOpenDays: isShortDairyOrTofu ? (tinyFridge ? 5 : 7) : isGarlic || isOnion ? 14 : 16,
      label: `robust · ~${adjustedDays} T.`,
      freezeable: false,
    };
  } else {
    const fallback = suggestShelfLifeProfile(combined, 'Frisch & Gemüse', 'auto');
    if (fallback.shelfLifeDays >= 60) {
      result = {
        tier: 'pantry',
        shelfLifeDays: fallback.shelfLifeDays,
        afterOpenDays: fallback.afterOpenDays,
        label: 'Vorrat · haltbar',
        freezeable: false,
      };
    } else if (fallback.shelfLifeDays >= 10) {
      result = {
        tier: 'hardy_produce',
        shelfLifeDays: fallback.shelfLifeDays,
        afterOpenDays: fallback.afterOpenDays,
        label: `robust · ~${fallback.shelfLifeDays} T.`,
        freezeable: false,
      };
    } else if (fallback.shelfLifeDays <= 3) {
      result = {
        tier: 'ultra_fresh',
        shelfLifeDays: fallback.shelfLifeDays,
        afterOpenDays: Math.min(2, fallback.afterOpenDays),
        label: `sehr frisch · ~${fallback.shelfLifeDays} T.`,
        freezeable: false,
      };
    } else {
      result = {
        tier: 'fresh_chilled',
        shelfLifeDays: fallback.shelfLifeDays,
        afterOpenDays: fallback.afterOpenDays,
        label: `frisch · ~${fallback.shelfLifeDays} T.`,
        freezeable: false,
      };
    }
  }

  if (PLANNED_FRESHNESS_CACHE.size >= 3000) PLANNED_FRESHNESS_CACHE.clear();
  PLANNED_FRESHNESS_CACHE.set(cacheKey, result);
  return result;
}

function makeOpenUnitId(): string {
  return `open-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeOpenUnit(ou: OpenUnit, packSize?: number, packUnit?: StockUnit): OpenUnit | null {
  const unit = ou.unit ?? packUnit;
  let fillPercent = Number.isFinite(ou.fillPercent) ? Math.round(ou.fillPercent) : 50;
  let remainingAmount =
    typeof ou.remainingAmount === 'number' && Number.isFinite(ou.remainingAmount)
      ? Math.round(ou.remainingAmount * 100) / 100
      : undefined;

  if (packSize && packSize > 0 && packUnit) {
    if (remainingAmount !== undefined && unit) {
      const converted = convertUnitAmount(remainingAmount, unit, packUnit);
      if (converted !== null) {
        if (converted <= 0.0001) return null;
        const rawPct = Math.round((converted / packSize) * 100);
        fillPercent =
          converted < packSize - 0.001
            ? Math.max(1, Math.min(99, rawPct))
            : 100;
      }
    } else if (fillPercent > 0) {
      const base = toBaseUnit(packSize, packUnit);
      remainingAmount =
        base.unit === 'g' || base.unit === 'ml'
          ? Math.max(1, Math.round((base.value * fillPercent) / 100))
          : Math.round(((packSize * fillPercent) / 100) * 100) / 100;
      return {
        ...ou,
        remainingAmount,
        unit: base.unit === 'g' || base.unit === 'ml' ? base.unit : packUnit,
        fillPercent: Math.max(1, Math.min(100, fillPercent)),
      };
    }
  }

  if (remainingAmount !== undefined && remainingAmount <= 0) return null;
  if (remainingAmount === undefined && fillPercent <= 0) return null;

  return {
    ...ou,
    remainingAmount,
    unit,
    fillPercent: Math.max(1, Math.min(100, fillPercent)),
  };
}

export function normalizeStock(stock: ItemStock): ItemStock {
  const packSize =
    typeof stock.packSize === 'number' && Number.isFinite(stock.packSize) && stock.packSize > 0
      ? Math.round(stock.packSize * 1000) / 1000
      : undefined;
  const packUnit = packSize ? stock.packUnit : undefined;
  const sealedCount = Math.max(0, Math.round(Number.isFinite(stock.sealedCount) ? stock.sealedCount : 0));
  const openUnits = (stock.openUnits || [])
    .map((ou) => normalizeOpenUnit(ou, packSize, packUnit))
    .filter((ou): ou is OpenUnit => ou !== null);
  const looseAmount =
    typeof stock.looseAmount === 'number' && Number.isFinite(stock.looseAmount) && stock.looseAmount > 0
      ? Math.round(stock.looseAmount * 100) / 100
      : undefined;
  const looseUnit = looseAmount ? stock.looseUnit : undefined;
  const portions =
    typeof stock.portions === 'number' && Number.isFinite(stock.portions) && stock.portions > 0
      ? Math.round(stock.portions * 10) / 10
      : undefined;

  return {
    ...stock,
    packSize,
    packUnit,
    sealedCount,
    openUnits,
    looseAmount,
    looseUnit,
    portions,
  };
}

/**
 * Liefert eine normalisierte ItemStock-Struktur — entweder aus `item.stock`
 * oder rückwärtskompatibel abgeleitet aus `quantity` & `amount`.
 */
export function getEffectiveStock(item: InventoryItem): ItemStock {
  if (item.stock) {
    return normalizeStock(item.stock);
  }
  const spec = parsePackSpec(item.amount);
  const isMultiPack = Boolean(spec.multiPackCount && spec.multiPackCount > 1 && spec.subPackSize);
  const unitPackSize = isMultiPack ? spec.subPackSize : spec.packSize;
  const rawQty = Math.max(0, Number.isFinite(item.quantity) ? item.quantity : 1);
  const whole = Math.floor(rawQty) * (isMultiPack ? spec.multiPackCount ?? 1 : 1);
  const frac = Math.round((rawQty - Math.floor(rawQty)) * 100) / 100;
  const openUnits: OpenUnit[] = [];
  let sealedCount = whole;

  if (frac > 0.01) {
    const pct = Math.max(1, Math.min(99, Math.round(frac * 100)));
    openUnits.push({
      id: `${item.id}-open-0`,
      fillPercent: pct,
      unit: spec.packUnit,
    });
  } else if (spec.isExplicitlyOpen) {
    if (sealedCount >= 1) {
      sealedCount -= 1;
    }
    openUnits.push({
      id: `${item.id}-open-0`,
      fillPercent: spec.fillPercent,
      unit: spec.packUnit,
    });
  }

  return normalizeStock({
    packSize: unitPackSize,
    packUnit: spec.packUnit,
    sealedCount,
    openUnits,
    isLeftover: /\b(rest|übrig|vorgekocht|leftover)\b/i.test(item.name),
    shelfLifeAfterOpenDays: suggestShelfLifeAfterOpen(item.name, item.category),
  });
}

export function getEarliestEffectiveExpiry(item: InventoryItem, stock?: ItemStock): {
  effectiveExpiry: string;
  earliestOpenExpiry: string | null;
} {
  const st = stock ?? getEffectiveStock(item);
  const openDates = st.openUnits
    .map((o) => o.expiresAt)
    .filter((d): d is string => Boolean(d && d.length >= 10))
    .sort((a, b) => a.localeCompare(b));
  const earliestOpenExpiry = openDates[0] ?? null;
  if (earliestOpenExpiry && (!item.expiresAt || earliestOpenExpiry < item.expiresAt)) {
    return { effectiveExpiry: earliestOpenExpiry, earliestOpenExpiry };
  }
  return { effectiveExpiry: item.expiresAt, earliestOpenExpiry };
}

export function isStockEmpty(stock: ItemStock): boolean {
  return (
    stock.sealedCount <= 0 &&
    stock.openUnits.length === 0 &&
    (!stock.looseAmount || stock.looseAmount <= 0) &&
    !(stock.isLeftover && stock.portions && stock.portions > 0)
  );
}

/**
 * Synchronisiert `quantity`, `amount` und `status` rückwärtskompatibel aus `stock`.
 */
export function syncItemWithStock(item: InventoryItem, rawStock: ItemStock, refIso: string): InventoryItem {
  const stock = normalizeStock(rawStock);
  const packLabel =
    stock.packSize && stock.packUnit ? formatUnitValue(stock.packSize, stock.packUnit) : '';
  const totalUnits = stock.sealedCount + stock.openUnits.length;

  let nextQty = totalUnits;
  let nextAmount = packLabel;

  if (stock.isLeftover && totalUnits === 0) {
    if (stock.portions && stock.portions > 0) {
      nextQty = stock.portions;
      nextAmount =
        stock.looseAmount && stock.looseUnit
          ? `Rest (${formatUnitValue(stock.looseAmount, stock.looseUnit)})`
          : 'Portion (Rest)';
    } else if (stock.looseAmount && stock.looseUnit) {
      nextQty = 1;
      nextAmount = `${formatUnitValue(stock.looseAmount, stock.looseUnit)} (kleiner Rest)`;
    }
  } else if (totalUnits === 0 && stock.looseAmount && stock.looseUnit) {
    nextQty = 1;
    nextAmount = formatUnitValue(stock.looseAmount, stock.looseUnit);
  } else if (stock.sealedCount === 0 && stock.openUnits.length === 1) {
    const ou = stock.openUnits[0];
    const tag = percentToFillTag(ou.fillPercent);
    nextQty = 1;
    nextAmount = packLabel
      ? normalizeAmountWithFillTag(packLabel, tag)
      : ou.remainingAmount && ou.unit
        ? formatUnitValue(ou.remainingAmount, ou.unit)
        : tag;
  } else if (stock.openUnits.length > 0) {
    nextQty = Math.max(1, totalUnits);
    nextAmount = packLabel || item.amount;
  } else {
    nextQty = Math.max(1, stock.sealedCount);
    nextAmount = packLabel || normalizeAmountWithFillTag(item.amount, '');
  }

  const isShelfStable = isShelfStableNonCriticalItem({ ...item, stock });
  const suggestedAfterOpen = isShelfStable
    ? suggestShelfLifeAfterOpen(item.name, item.category, undefined, item.storageLocation)
    : 0;
  const healedStock = isShelfStable
    ? {
        ...stock,
        shelfLifeAfterOpenDays: Math.max(stock.shelfLifeAfterOpenDays ?? 0, suggestedAfterOpen),
        openUnits:
          stock.openUnits.length > 0 && (stock.shelfLifeAfterOpenDays ?? 0) < 21
            ? stock.openUnits.map((ou) => {
                const baseIso = ou.openedAt && ou.openedAt.length >= 10 ? ou.openedAt.slice(0, 10) : refIso.slice(0, 10);
                const healedExp = computeExpiresAt(
                  suggestedAfterOpen,
                  new Date(`${baseIso}T12:00:00Z`)
                );
                if (!ou.expiresAt || ou.expiresAt < healedExp) {
                  return {
                    ...ou,
                    expiresAt:
                      item.expiresAt && item.expiresAt >= healedExp
                        ? healedExp
                        : item.expiresAt && ou.expiresAt && item.expiresAt > ou.expiresAt
                          ? item.expiresAt
                          : healedExp,
                  };
                }
                return ou;
              })
            : stock.openUnits,
      }
    : stock;

  const { effectiveExpiry } = getEarliestEffectiveExpiry(item, healedStock);
  const rawStatus = statusFromExpiry(effectiveExpiry, refIso);
  const nextStatus = isShelfStable ? 'Vorrat (haltbar)' : rawStatus;
  return {
    ...item,
    stock: healedStock,
    quantity: Math.round(nextQty * 100) / 100,
    amount: nextAmount,
    status: nextStatus,
  };
}

export function openPackAndDeduct(
  item: InventoryItem,
  refIso: string,
  options?: {
    initialFillPercent?: number;
    remainingAmount?: number;
    consumeAmount?: number;
    consumeUnit?: StockUnit | 'percent_of_pack';
    shelfLifeAfterOpenDays?: number;
    note?: string;
  }
): InventoryItem | null {
  const st = getEffectiveStock(item);
  const suggestedAfterOpen = suggestShelfLifeAfterOpen(
    item.name,
    item.category,
    undefined,
    item.storageLocation
  );
  const afterOpenDays =
    options?.shelfLifeAfterOpenDays ??
    (isShelfStableNonCriticalItem(item)
      ? Math.max(st.shelfLifeAfterOpenDays ?? 0, suggestedAfterOpen)
      : (st.shelfLifeAfterOpenDays ?? suggestedAfterOpen));
  const shortExp = computeExpiresAt(afterOpenDays, new Date(`${refIso.slice(0, 10)}T12:00:00Z`));
  const openExp = item.expiresAt && item.expiresAt < shortExp ? item.expiresAt : shortExp;

  if (options?.consumeAmount && options.consumeAmount > 0) {
    const consumeUnit =
      options.consumeUnit ??
      (st.packUnit ? st.packUnit : 'percent_of_pack');
    const prepped =
      st.openUnits.length === 0 && st.sealedCount > 0
        ? openSealedPack(item, refIso, {
            initialFillPercent: 100,
            shelfLifeAfterOpenDays: afterOpenDays,
            note: options.note,
          })
        : item;
    const res = deductFromStock(prepped, options.consumeAmount, consumeUnit, refIso);
    if (res.applied) {
      return res.item;
    }
    return prepped;
  }

  if (st.sealedCount > 0) {
    const pct = options?.initialFillPercent ?? 100;
    const base = st.packSize && st.packUnit ? toBaseUnit(st.packSize, st.packUnit) : null;
    const rem =
      options?.remainingAmount !== undefined
        ? options.remainingAmount
        : base
          ? base.unit === 'g' || base.unit === 'ml'
            ? Math.max(1, Math.round((base.value * pct) / 100))
            : Math.round(((base.value * pct) / 100) * 100) / 100
          : undefined;
    const newOpen: OpenUnit = {
      id: makeOpenUnitId(),
      fillPercent: pct,
      remainingAmount: rem,
      unit: base?.unit ?? st.packUnit,
      openedAt: refIso.slice(0, 10),
      expiresAt: openExp,
      note: options?.note,
    };
    return syncItemWithStock(
      item,
      {
        ...st,
        sealedCount: st.sealedCount - 1,
        openUnits: [...st.openUnits, newOpen],
        shelfLifeAfterOpenDays: afterOpenDays,
      },
      refIso
    );
  }

  // Bereits keine ungeöffnete Packung mehr: bei vorhandener geöffneter Packung realistisch reduzieren
  if (st.openUnits.length > 0) {
    const sortedIdx = 0;
    const target = st.openUnits[sortedIdx];
    if (
      options?.initialFillPercent === undefined &&
      options?.remainingAmount === undefined &&
      isDiscreteCountPack(st) &&
      st.packUnit
    ) {
      const res = deductFromStock(item, 1, st.packUnit, refIso);
      if (res.applied && res.item) return res.item;
    }
    const condiment = isSmallDoseCondiment(item);
    const defaultStepPct = condiment ? (target.fillPercent > 10 ? Math.max(5, target.fillPercent - 5) : Math.max(1, target.fillPercent - 2)) : target.fillPercent > 75 ? 75 : target.fillPercent > 50 ? 50 : target.fillPercent > 25 ? 25 : 10;
    const nextPct = options?.initialFillPercent ?? defaultStepPct;
    const updatedOpen: OpenUnit = {
      ...target,
      fillPercent: nextPct,
      remainingAmount: options?.remainingAmount,
      expiresAt: target.expiresAt ?? openExp,
    };
    const nextUnits = st.openUnits.map((u, idx) => (idx === sortedIdx ? updatedOpen : u));
    return syncItemWithStock(item, { ...st, openUnits: nextUnits }, refIso);
  }

  // Lose Ware / ohne Packungsanzahl als geöffnet markieren
  const condiment = isSmallDoseCondiment(item);
  const fallbackOpen: OpenUnit = {
    id: makeOpenUnitId(),
    fillPercent: options?.initialFillPercent ?? (condiment ? 95 : 75),
    remainingAmount: options?.remainingAmount ?? st.looseAmount,
    unit: st.looseUnit ?? st.packUnit,
    openedAt: refIso.slice(0, 10),
    expiresAt: openExp,
    note: options?.note,
  };
  return syncItemWithStock(
    item,
    { ...st, looseAmount: undefined, looseUnit: undefined, openUnits: [fallbackOpen] },
    refIso
  );
}

export function openSealedPack(
  item: InventoryItem,
  refIso: string,
  options?: {
    initialFillPercent?: number;
    remainingAmount?: number;
    shelfLifeAfterOpenDays?: number;
    note?: string;
  }
): InventoryItem {
  return openPackAndDeduct(item, refIso, options) ?? item;
}

export function addSealedPacks(item: InventoryItem, delta: number, refIso: string): InventoryItem | null {
  const st = getEffectiveStock(item);
  const nextSealed = Math.max(0, st.sealedCount + Math.round(delta));
  const nextStock = normalizeStock({ ...st, sealedCount: nextSealed });
  if (isStockEmpty(nextStock)) return null;
  return syncItemWithStock(item, nextStock, refIso);
}

export function updateOpenUnit(
  item: InventoryItem,
  openUnitId: string,
  patch: Partial<Pick<OpenUnit, 'remainingAmount' | 'unit' | 'fillPercent' | 'expiresAt' | 'note'>>,
  refIso: string
): InventoryItem | null {
  const st = getEffectiveStock(item);
  const nextOpen: OpenUnit[] = [];
  for (const ou of st.openUnits) {
    if (ou.id !== openUnitId) {
      nextOpen.push(ou);
      continue;
    }
    if (
      (patch.remainingAmount !== undefined && patch.remainingAmount <= 0) ||
      (patch.fillPercent !== undefined && patch.fillPercent <= 0)
    ) {
      continue;
    }
    const merged: OpenUnit = { ...ou, ...patch };
    // Wenn Prozent explizit gesetzt wurde und Menge nicht, Menge neu berechnen lassen
    if (patch.fillPercent !== undefined && patch.remainingAmount === undefined) {
      merged.remainingAmount = undefined;
    }
    const norm = normalizeOpenUnit(merged, st.packSize, st.packUnit);
    if (norm) nextOpen.push(norm);
  }
  const nextStock = normalizeStock({ ...st, openUnits: nextOpen });
  if (isStockEmpty(nextStock)) return null;
  return syncItemWithStock(item, nextStock, refIso);
}

export function consumeOpenUnit(item: InventoryItem, openUnitId: string, refIso: string): InventoryItem | null {
  const st = getEffectiveStock(item);
  const nextStock = normalizeStock({
    ...st,
    openUnits: st.openUnits.filter((u) => u.id !== openUnitId),
  });
  if (isStockEmpty(nextStock)) return null;
  return syncItemWithStock(item, nextStock, refIso);
}

/** FIFO-Einzelverbrauch: beendet zuerst die älteste/kleinste offene Packung, sonst 1 ungeöffnete Packung. */
export function consumeOneUnit(item: InventoryItem, refIso: string): InventoryItem | null {
  const st = getEffectiveStock(item);
  if (st.openUnits.length > 0) {
    const ordered = [...st.openUnits].sort(
      (a, b) =>
        (a.expiresAt || '9999-12-31').localeCompare(b.expiresAt || '9999-12-31') ||
        a.fillPercent - b.fillPercent
    );
    return consumeOpenUnit(item, ordered[0].id, refIso);
  }
  if (st.sealedCount > 0) {
    return addSealedPacks(item, -1, refIso);
  }
  if (st.isLeftover && st.portions && st.portions > 1) {
    return syncItemWithStock(item, { ...st, portions: Math.round((st.portions - 1) * 10) / 10 }, refIso);
  }
  return null;
}

/**
 * Einzelabzug für die Schnell-Taste „−“:
 * Bei Stück-Packungen (z. B. 10 Stk. Eier, 12 Scheiben Käse, 20 Tabs) wird
 * genau 1 Stück/Scheibe/Tab entnommen statt die ganze Packung zu löschen.
 */
export function consumeOnePieceOrUnit(item: InventoryItem, refIso: string): InventoryItem | null {
  const st = getEffectiveStock(item);
  if (isDiscreteCountPack(st) && st.packUnit) {
    return openPackAndDeduct(item, refIso, {
      consumeAmount: 1,
      consumeUnit: st.packUnit,
      shelfLifeAfterOpenDays: st.shelfLifeAfterOpenDays,
    });
  }
  return consumeOneUnit(item, refIso);
}

export interface DeductResult {
  item: InventoryItem | null;
  openedNewPacks: number;
  applied: boolean;
}

/**
 * Zieht eine beliebige Menge (z. B. 150 g, 250 ml, 2 EL, 0.5 Pack., 50 %)
 * FIFO zuerst aus geöffneten Packungen ab. Reicht der Anbruch nicht aus,
 * wird automatisch die nächste ungeöffnete Packung geöffnet und der Rest korrekt fortgeführt.
 */
export function deductFromStock(
  item: InventoryItem,
  amount: number,
  unit: StockUnit | 'percent_of_pack',
  refIso: string
): DeductResult {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { item, openedNewPacks: 0, applied: false };
  }
  const st = getEffectiveStock(item);
  const suggestedAfterOpen = suggestShelfLifeAfterOpen(
    item.name,
    item.category,
    undefined,
    item.storageLocation
  );
  const afterOpenDays = isShelfStableNonCriticalItem(item)
    ? Math.max(st.shelfLifeAfterOpenDays ?? 0, suggestedAfterOpen)
    : (st.shelfLifeAfterOpenDays ?? suggestedAfterOpen);
  const shortExp = computeExpiresAt(afterOpenDays, new Date(`${refIso.slice(0, 10)}T12:00:00Z`));
  const openExp = item.expiresAt && item.expiresAt < shortExp ? item.expiresAt : shortExp;

  // Fall 1: Prozent oder Packungsbruchteil
  if (unit === 'percent_of_pack' || (unit === 'pack' && st.packUnit !== 'pack')) {
    let pctToConsume = unit === 'percent_of_pack' ? amount : amount * 100;
    let sealed = st.sealedCount;
    let openedNewPacks = 0;
    const open = [...st.openUnits]
      .map((u) => ({ ...u }))
      .sort(
        (a, b) =>
          (a.expiresAt || '9999-12-31').localeCompare(b.expiresAt || '9999-12-31') ||
          a.fillPercent - b.fillPercent
      );

    for (let i = 0; i < open.length && pctToConsume > 0.01; i += 1) {
      if (open[i].fillPercent <= pctToConsume + 0.01) {
        pctToConsume -= open[i].fillPercent;
        open[i].fillPercent = 0;
        open[i].remainingAmount = 0;
      } else {
        open[i].fillPercent = Math.round(open[i].fillPercent - pctToConsume);
        open[i].remainingAmount = undefined;
        pctToConsume = 0;
      }
    }

    while (pctToConsume > 0.01 && sealed > 0) {
      sealed -= 1;
      if (pctToConsume >= 99.99) {
        pctToConsume -= 100;
      } else {
        openedNewPacks += 1;
        open.push({
          id: makeOpenUnitId(),
          fillPercent: Math.max(1, Math.round(100 - pctToConsume)),
          unit: st.packUnit,
          openedAt: refIso.slice(0, 10),
          expiresAt: openExp,
        });
        pctToConsume = 0;
      }
    }

    const nextStock = normalizeStock({ ...st, sealedCount: sealed, openUnits: open });
    return {
      item: isStockEmpty(nextStock) ? null : syncItemWithStock(item, nextStock, refIso),
      openedNewPacks,
      applied: true,
    };
  }

  // Fall 2: Portion bei Resten
  if (unit === 'portion' && st.isLeftover && st.portions && st.portions > 0) {
    const restPortions = Math.round((st.portions - amount) * 10) / 10;
    const ratio = Math.max(0, restPortions / st.portions);
    const nextStock = normalizeStock({
      ...st,
      portions: restPortions > 0 ? restPortions : undefined,
      looseAmount: st.looseAmount ? Math.round(st.looseAmount * ratio) : undefined,
    });
    return {
      item: isStockEmpty(nextStock) ? null : syncItemWithStock(item, nextStock, refIso),
      openedNewPacks: 0,
      applied: true,
    };
  }

  // Fall 3: Kompatible physische Einheit (g/kg, ml/l, EL/TL, stk, etc.)
  const targetUnit = st.packUnit ?? st.looseUnit ?? st.openUnits[0]?.unit;
  if (!targetUnit) {
    if (unit === 'stk' && Math.round(amount) >= 1) {
      let cur: InventoryItem | null = item;
      for (let i = 0; i < Math.round(amount) && cur; i += 1) {
        cur = consumeOneUnit(cur, refIso);
      }
      return { item: cur, openedNewPacks: 0, applied: true };
    }
    return { item, openedNewPacks: 0, applied: false };
  }

  const baseTarget = toBaseUnit(1, targetUnit).unit;
  const needInBase = convertUnitAmount(amount, unit, baseTarget);
  if (needInBase === null || needInBase <= 0) {
    return { item, openedNewPacks: 0, applied: false };
  }

  const packInBase =
    st.packSize && st.packUnit ? (convertUnitAmount(st.packSize, st.packUnit, baseTarget) ?? 0) : 0;

  let remainingNeed = needInBase;
  let sealed = st.sealedCount;
  let openedNewPacks = 0;
  const open = [...st.openUnits]
    .map((u) => {
      const amt =
        u.remainingAmount !== undefined && u.unit
          ? (convertUnitAmount(u.remainingAmount, u.unit, baseTarget) ?? 0)
          : (packInBase * u.fillPercent) / 100;
      return { raw: { ...u }, amtBase: amt };
    })
    .sort(
      (a, b) =>
        (a.raw.expiresAt || '9999-12-31').localeCompare(b.raw.expiresAt || '9999-12-31') ||
        a.amtBase - b.amtBase
    );

  // 3a. Zuerst geöffnete Packungen leeren (FIFO)
  for (const entry of open) {
    if (remainingNeed <= 0.001) break;
    if (entry.amtBase <= remainingNeed + 0.001) {
      remainingNeed -= entry.amtBase;
      entry.amtBase = 0;
    } else {
      entry.amtBase -= remainingNeed;
      remainingNeed = 0;
    }
  }

  const survivingOpen: OpenUnit[] = open
    .filter((e) => e.amtBase > 0.01)
    .map((e) => ({
      ...e.raw,
      remainingAmount:
        baseTarget === 'g' || baseTarget === 'ml'
          ? Math.round(e.amtBase)
          : Math.round(e.amtBase * 100) / 100,
      unit: baseTarget,
      fillPercent:
        packInBase > 0 ? Math.max(1, Math.min(100, Math.round((e.amtBase / packInBase) * 100))) : e.raw.fillPercent,
    }));

  // 3b. Falls noch Bedarf offen ist: ungeöffnete Packungen anbrechen
  if (remainingNeed > 0.01 && packInBase > 0) {
    while (remainingNeed > 0.01 && sealed > 0) {
      sealed -= 1;
      if (remainingNeed >= packInBase - 0.01) {
        remainingNeed -= packInBase;
      } else {
        const left = packInBase - remainingNeed;
        openedNewPacks += 1;
        survivingOpen.push({
          id: makeOpenUnitId(),
          remainingAmount:
            baseTarget === 'g' || baseTarget === 'ml' ? Math.round(left) : Math.round(left * 100) / 100,
          unit: baseTarget,
          fillPercent: Math.max(1, Math.min(99, Math.round((left / packInBase) * 100))),
          openedAt: refIso.slice(0, 10),
          expiresAt: openExp,
        });
        remainingNeed = 0;
      }
    }
  }

  // 3c. Falls noch Bedarf offen ist: lose Menge reduzieren
  let nextLoose = st.looseAmount;
  let nextLooseUnit = st.looseUnit;
  if (remainingNeed > 0.01 && st.looseAmount && st.looseUnit) {
    const looseBase = convertUnitAmount(st.looseAmount, st.looseUnit, baseTarget);
    if (looseBase !== null) {
      const left = Math.max(0, looseBase - remainingNeed);
      if (left <= 0.01) {
        nextLoose = undefined;
        nextLooseUnit = undefined;
      } else {
        nextLoose = baseTarget === 'g' || baseTarget === 'ml' ? Math.round(left) : Math.round(left * 100) / 100;
        nextLooseUnit = baseTarget;
      }
    }
  }

  const nextStock = normalizeStock({
    ...st,
    sealedCount: sealed,
    openUnits: survivingOpen,
    looseAmount: nextLoose,
    looseUnit: nextLooseUnit,
  });

  return {
    item: isStockEmpty(nextStock) ? null : syncItemWithStock(item, nextStock, refIso),
    openedNewPacks,
    applied: true,
  };
}

export interface StockMetrics {
  stock: ItemStock;
  sealedCount: number;
  openCount: number;
  totalUnits: number;
  hasOpened: boolean;
  isLeftover: boolean;
  totalMassG: number | null;
  totalVolumeMl: number | null;
  /** Vergleichbare Zahl für die Sortierung nach Gesamtmenge (in g/ml oder Stück). */
  sortableTotalAmount: number;
  packLabel: string;
  compactLabel: string;
  totalLabel: string;
  openSummaryLabel: string;
  earliestOpenExpiry: string | null;
  effectiveExpiry: string;
}

export function computeStockMetrics(item: InventoryItem): StockMetrics {
  const stock = getEffectiveStock(item);
  const sealedCount = stock.sealedCount;
  const openCount = stock.openUnits.length;
  const totalUnits = sealedCount + openCount;
  const hasOpened = openCount > 0;
  const packLabel =
    stock.packSize && stock.packUnit ? formatUnitValue(stock.packSize, stock.packUnit) : '';

  let massG = 0;
  let hasMass = false;
  let volMl = 0;
  let hasVol = false;
  let otherQty = 0;
  let otherUnit: StockUnit | null = null;

  const accumulate = (val: number, unit: StockUnit) => {
    const dim = unitDimension(unit);
    if (dim === 'mass') {
      massG += convertUnitAmount(val, unit, 'g') ?? 0;
      hasMass = true;
    } else if (dim === 'volume') {
      volMl += convertUnitAmount(val, unit, 'ml') ?? 0;
      hasVol = true;
    } else {
      otherQty += val;
      otherUnit = otherUnit ?? unit;
    }
  };

  if (stock.packSize && stock.packUnit && sealedCount > 0) {
    accumulate(stock.packSize * sealedCount, stock.packUnit);
  }
  for (const ou of stock.openUnits) {
    if (ou.remainingAmount !== undefined && ou.unit) {
      accumulate(ou.remainingAmount, ou.unit);
    } else if (stock.packSize && stock.packUnit) {
      accumulate((stock.packSize * ou.fillPercent) / 100, stock.packUnit);
    }
  }
  if (stock.looseAmount && stock.looseUnit) {
    accumulate(stock.looseAmount, stock.looseUnit);
  }

  let totalLabel = '';
  if (hasMass) totalLabel = formatUnitValue(massG, 'g');
  else if (hasVol) totalLabel = formatUnitValue(volMl, 'ml');
  else if (otherUnit && otherQty > 0) totalLabel = formatUnitValue(otherQty, otherUnit);
  else if (stock.isLeftover && stock.portions) totalLabel = formatUnitValue(stock.portions, 'portion');

  const openDetails = stock.openUnits.map((ou) => {
    if (ou.remainingAmount !== undefined && ou.unit) {
      return `${formatUnitValue(ou.remainingAmount, ou.unit)} (${ou.fillPercent} %)`;
    }
    return ou.fillPercent > 85 && ou.fillPercent < 100 ? `${ou.fillPercent} %` : percentToFillTag(ou.fillPercent);
  });
  const openSummaryLabel = openDetails.join(', ');

  let compactLabel = '';
  if (stock.isLeftover && totalUnits === 0) {
    const parts = ['Rest'];
    if (stock.portions) parts.push(formatUnitValue(stock.portions, 'portion'));
    if (stock.looseAmount && stock.looseUnit) parts.push(formatUnitValue(stock.looseAmount, stock.looseUnit));
    compactLabel = parts.join(' · ');
  } else if (sealedCount > 0 && openCount > 0) {
    const firstOpen = openCount === 1 ? openDetails[0] : `${openCount}× angebrochen`;
    compactLabel = `${sealedCount} × ${packLabel || 'Stk.'} zu + ${openCount === 1 ? `1 offen: ${firstOpen}` : firstOpen}`;
  } else if (openCount === 1) {
    const ou = stock.openUnits[0];
    const amtText =
      ou.remainingAmount !== undefined && ou.unit
        ? formatUnitValue(ou.remainingAmount, ou.unit)
        : packLabel;
    const fillBadge =
      ou.fillPercent > 85 && ou.fillPercent < 100 ? `${ou.fillPercent} %` : percentToFillTag(ou.fillPercent);
    compactLabel = amtText
      ? `Offen · ${amtText}${packLabel ? ` (${fillBadge})` : ''}`
      : `Offen · ${fillBadge}`;
  } else if (openCount > 1) {
    compactLabel = `${openCount} offen (${openSummaryLabel})`;
  } else if (sealedCount > 0) {
    const cleanAmt = item.amount ? sanitizeAmountLabel(item.amount, item.name) : '';
    compactLabel = packLabel ? `${sealedCount} × ${packLabel}` : cleanAmt ? `${sealedCount} × ${cleanAmt}` : `${sealedCount} Stk.`;
  } else if (stock.looseAmount && stock.looseUnit) {
    compactLabel = `${formatUnitValue(stock.looseAmount, stock.looseUnit)} lose`;
  } else {
    const cleanAmt = item.amount ? sanitizeAmountLabel(item.amount, item.name) : '';
    compactLabel = cleanAmt ? `${item.quantity} × ${cleanAmt}` : `${item.quantity} Stk.`;
  }

  if (stock.looseAmount && stock.looseUnit && totalUnits > 0) {
    compactLabel += ` + ${formatUnitValue(stock.looseAmount, stock.looseUnit)} lose`;
  }

  const { effectiveExpiry, earliestOpenExpiry } = getEarliestEffectiveExpiry(item, stock);
  const sortableTotalAmount = hasMass
    ? massG
    : hasVol
      ? volMl
      : otherQty > 0
        ? otherQty
        : stock.portions ?? item.quantity;

  return {
    stock,
    sealedCount,
    openCount,
    totalUnits,
    hasOpened,
    isLeftover: Boolean(stock.isLeftover),
    totalMassG: hasMass ? Math.round(massG * 100) / 100 : null,
    totalVolumeMl: hasVol ? Math.round(volMl * 100) / 100 : null,
    sortableTotalAmount,
    packLabel,
    compactLabel,
    totalLabel,
    openSummaryLabel,
    earliestOpenExpiry,
    effectiveExpiry,
  };
}

export interface QuickDeductContext {
  unit?: StockUnit;
  name?: string;
  category?: InventoryCategory;
  storageLocation?: StorageLocation;
  packSize?: number;
  isLeftover?: boolean;
}

export function getQuickDeductPresets(
  input?: StockUnit | QuickDeductContext
): Array<{ amount: number; unit: StockUnit | 'percent_of_pack'; label: string }> {
  const ctx: QuickDeductContext =
    typeof input === 'string' || input === undefined ? { unit: input } : input;
  const unit = ctx.unit ?? (ctx.isLeftover ? 'portion' : undefined);
  const condiment = ctx.name
    ? isSmallDoseCondiment({
        name: ctx.name,
        category: ctx.category,
        storageLocation: ctx.storageLocation,
      })
    : false;

  if (condiment) {
    if (unit === 'ml' || unit === 'l') {
      return [
        { amount: 1, unit: 'tl', label: '−1 TL (5 ml)' },
        { amount: 1, unit: 'el', label: '−1 EL (15 ml)' },
        { amount: 30, unit: 'ml', label: '−30 ml' },
      ];
    }
    if (unit === 'g' || unit === 'kg') {
      const baseG = ctx.packSize ? (unit === 'kg' ? ctx.packSize * 1000 : ctx.packSize) : 200;
      if (baseG <= 100 || ctx.storageLocation === 'Gewürzregal') {
        return [
          { amount: 2, unit: 'g', label: '−2 g' },
          { amount: 5, unit: 'g', label: '−5 g' },
          { amount: 10, unit: 'g', label: '−10 g' },
        ];
      }
      return [
        { amount: 1, unit: 'tl', label: '−1 TL (5 g)' },
        { amount: 1, unit: 'el', label: '−1 EL (15 g)' },
        { amount: 25, unit: 'g', label: '−25 g' },
      ];
    }
    return [
      { amount: 5, unit: 'percent_of_pack', label: '−5 %' },
      { amount: 10, unit: 'percent_of_pack', label: '−10 %' },
      { amount: 15, unit: 'percent_of_pack', label: '−15 %' },
    ];
  }

  if (unit === 'g' || unit === 'kg') {
    const baseG = ctx.packSize ? (unit === 'kg' ? ctx.packSize * 1000 : ctx.packSize) : 500;
    if (baseG <= 220) {
      return [
        { amount: 25, unit: 'g', label: '−25 g' },
        { amount: 50, unit: 'g', label: '−50 g' },
        { amount: 100, unit: 'g', label: '−100 g' },
      ];
    }
    return [
      { amount: 50, unit: 'g', label: '−50 g' },
      { amount: 100, unit: 'g', label: '−100 g' },
      { amount: 250, unit: 'g', label: '−250 g' },
    ];
  }
  if (unit === 'ml' || unit === 'l') {
    const baseMl = ctx.packSize ? (unit === 'l' ? ctx.packSize * 1000 : ctx.packSize) : 500;
    if (baseMl <= 250) {
      return [
        { amount: 25, unit: 'ml', label: '−25 ml' },
        { amount: 50, unit: 'ml', label: '−50 ml' },
        { amount: 100, unit: 'ml', label: '−100 ml' },
      ];
    }
    return [
      { amount: 50, unit: 'ml', label: '−50 ml' },
      { amount: 100, unit: 'ml', label: '−100 ml' },
      { amount: 250, unit: 'ml', label: '−250 ml' },
    ];
  }
  if (unit === 'portion') {
    return [
      { amount: 0.5, unit: 'portion', label: '−½ Port.' },
      { amount: 1, unit: 'portion', label: '−1 Port.' },
    ];
  }
  if (unit === 'knolle') {
    return [
      { amount: 1, unit: 'zehe', label: '−1 Zehe' },
      { amount: 2, unit: 'zehe', label: '−2 Zehen' },
      { amount: 1, unit: 'knolle', label: '−1 Knolle' },
    ];
  }
  if (unit && DISCRETE_COUNT_UNITS.has(unit)) {
    const plural = UNIT_DISPLAY_PLURAL[unit] ?? UNIT_DISPLAY[unit];
    const presets: Array<{ amount: number; unit: StockUnit | 'percent_of_pack'; label: string }> = [
      { amount: 1, unit, label: `−1 ${UNIT_DISPLAY[unit]}` },
      { amount: 2, unit, label: `−2 ${plural}` },
    ];
    if ((ctx.packSize ?? 0) >= 6) {
      presets.push({ amount: 3, unit, label: `−3 ${plural}` });
    }
    return presets;
  }
  return [
    { amount: 25, unit: 'percent_of_pack', label: '−¼ Pack.' },
    { amount: 50, unit: 'percent_of_pack', label: '−½ Pack.' },
  ];
}

export function getFillChipsForItem(item: InventoryItem): Array<{ pct: number; label: string }> {
  const st = getEffectiveStock(item);
  if (isSmallDoseCondiment(item)) {
    return [
      { pct: 100, label: 'voll' },
      { pct: 90, label: '90 %' },
      { pct: 75, label: '75 %' },
      { pct: 50, label: '50 %' },
      { pct: 25, label: '25 %' },
      { pct: 10, label: '10 %' },
      { pct: 5, label: '5 %' },
    ];
  }
  if (isDiscreteCountPack(st)) {
    return [
      { pct: 100, label: 'voll' },
      { pct: 50, label: '½' },
      { pct: 10, label: 'Rest' },
    ];
  }
  return [
    { pct: 100, label: 'voll' },
    { pct: 75, label: '¾' },
    { pct: 50, label: '½' },
    { pct: 25, label: '¼' },
    { pct: 10, label: 'Rest' },
  ];
}

export function mergeItemStocks(ordered: InventoryItem[]): ItemStock | undefined {
  if (!ordered.some((i) => i.stock)) return undefined;
  const first = getEffectiveStock(ordered[0]);
  let sealedCount = 0;
  const openUnits: OpenUnit[] = [];
  let looseAmount = 0;
  let looseUnit = first.looseUnit;
  for (const entry of ordered) {
    const st = getEffectiveStock(entry);
    sealedCount += st.sealedCount;
    for (const ou of st.openUnits) {
      openUnits.push({ ...ou });
    }
    if (st.looseAmount && st.looseUnit) {
      if (!looseUnit) looseUnit = st.looseUnit;
      const conv = convertUnitAmount(st.looseAmount, st.looseUnit, looseUnit);
      if (conv !== null) looseAmount += conv;
    }
  }
  return normalizeStock({
    ...first,
    sealedCount,
    openUnits,
    looseAmount: looseAmount > 0 ? looseAmount : undefined,
    looseUnit: looseAmount > 0 ? looseUnit : undefined,
  });
}

export function parseUnitComparableSize(unitText: string, product = ''): number {
  const spec = parsePackSpec(`${unitText} ${product}`);
  if (!spec.packSize || !spec.packUnit) return Number.POSITIVE_INFINITY;
  const base = toBaseUnit(spec.packSize, spec.packUnit);
  return base.value;
}

export interface MultiServingConsumeInput {
  ingredients: Array<{ name: string; amount?: string }>;
  usedIngredients: string[];
  baseServings?: number;
  targetServings?: number;
  servingsScale?: number;
  todayIso: string;
}

export interface MultiServingConsumeResult {
  nextInventory: InventoryItem[];
  deductedItems: string[];
  rescuedEur: number;
  scaleFactor: number;
}

function estimatePieceGrams(itemName: string, unit: StockUnit): number {
  const low = itemName.toLowerCase();
  if (unit === 'scheibe') {
    if (/brot|toast|baguette/.test(low)) return 35;
    if (/käse|gouda|cheddar|edamer|schinken|salami|bacon|speck|wurst/.test(low)) return 25;
    return 30;
  }
  if (/\bei(er)?\b/.test(low)) return 60;
  if (/knoblauch/.test(low)) return 5;
  if (/frühlingszwiebel|lauchzwiebel/.test(low)) return 20;
  if (/avocado|tomate|paprika|zwiebel|apfel|birne|zitrone|potato|kartoffel|gurke/.test(low)) return 125;
  return 100;
}

/**
 * Sammel-Verbrauch bei Mehrpersonen-Portionen:
 * Rechnet Gewichte, Volumen, Stückzahlen, Reste-Portionen und Feindosier-Würzmittel
 * proportional zur gekochten Personenzahl über geöffnete und geschlossene Packungen ab (FIFO).
 */
export function applyMultiServingConsumption(
  inventory: InventoryItem[],
  input: MultiServingConsumeInput
): MultiServingConsumeResult {
  const baseSrv = Math.max(1, input.baseServings || 1);
  const scaleFactor =
    input.servingsScale && Number.isFinite(input.servingsScale) && input.servingsScale > 0
      ? input.servingsScale
      : Math.max(0.25, (input.targetServings ?? baseSrv) / baseSrv);

  const deductedItems: string[] = [];
  let rescuedEur = 0;

  const nextInventory = inventory.flatMap((it) => {
    const iLow = it.name.toLowerCase();
    const matchedInUsed = input.usedIngredients.some((u) => {
      const uLow = u.toLowerCase();
      return uLow && (iLow.includes(uLow) || uLow.includes(iLow));
    });
    const ingMatch = input.ingredients.find((ing) => {
      const ingLow = ing.name.toLowerCase();
      return ingLow && (iLow.includes(ingLow) || ingLow.includes(iLow));
    });
    if (!matchedInUsed && !ingMatch) return [it];

    const isAtRisk = isItemUrgentOrCriticalFood(it, { includeOpen: false });
    if (isAtRisk) {
      rescuedEur += it.priceEur && it.priceEur > 0 ? it.priceEur * 0.5 : 1.75;
    }

    const st = getEffectiveStock(it);

    // 1. Gekochte Reste nach Portionen
    if (st.isLeftover && st.portions && st.portions > 0) {
      const portionsToUse = Math.max(
        0.5,
        Math.round((input.targetServings ?? baseSrv * scaleFactor) * 10) / 10
      );
      const res = deductFromStock(it, portionsToUse, 'portion', input.todayIso);
      if (res.applied) {
        deductedItems.push(`${it.name} (${formatNumberDe(portionsToUse, 1)} Port.)`);
        return res.item ? [res.item] : [];
      }
    }

    // 2. Exakt angegebene Rezeptmenge * Portions-Faktor
    const parsed = ingMatch?.amount ? parsePackSpec(ingMatch.amount) : null;
    if (parsed?.packSize && parsed.packUnit) {
      const neededAmount = Math.round(parsed.packSize * scaleFactor * 100) / 100;
      const directRes = deductFromStock(it, neededAmount, parsed.packUnit, input.todayIso);
      if (directRes.applied) {
        deductedItems.push(`${it.name} (${formatUnitValue(neededAmount, parsed.packUnit)})`);
        return directRes.item ? [directRes.item] : [];
      }

      // Umrechnung Stück/Scheibe -> Gramm, falls Vorrat nach Gewicht erfasst wurde
      const stockUnit = st.packUnit ?? st.looseUnit ?? st.openUnits[0]?.unit;
      if (
        (parsed.packUnit === 'stk' || parsed.packUnit === 'scheibe') &&
        (stockUnit === 'g' || stockUnit === 'kg')
      ) {
        const approxGrams = Math.round(neededAmount * estimatePieceGrams(it.name, parsed.packUnit));
        const gramRes = deductFromStock(it, approxGrams, 'g', input.todayIso);
        if (gramRes.applied) {
          deductedItems.push(`${it.name} (ca. ${approxGrams} g)`);
          return gramRes.item ? [gramRes.item] : [];
        }
      }
    }

    // 3. Würzmittel, Öle, Pasten, Gewürze (skalierte Feindosierung, max 25 % pro Kochvorgang)
    if (isSmallDoseCondiment(it)) {
      const pct = Math.min(25, Math.max(4, Math.round(5 * scaleFactor)));
      const fineRes = deductFromStock(it, pct, 'percent_of_pack', input.todayIso);
      const tlEstimate = Math.max(1, Math.round(scaleFactor));
      deductedItems.push(`${it.name} (ca. ${tlEstimate} TL)`);
      return fineRes.item ? [fineRes.item] : [];
    }

    // 4. Stückzahl-Packungen (Eier, Scheiben, Brötchen, Tabs)
    if (isDiscreteCountPack(st) && st.packUnit) {
      const pieces = Math.max(1, Math.round(scaleFactor * baseSrv));
      const pieceRes = deductFromStock(it, pieces, st.packUnit, input.todayIso);
      if (pieceRes.applied) {
        deductedItems.push(`${it.name} (${formatUnitValue(pieces, st.packUnit)})`);
        return pieceRes.item ? [pieceRes.item] : [];
      }
    }

    // 5. Fallback für Gewichts-/Volumen-Artikel ohne exakte Rezeptmenge: skaliert pro Portion
    if (st.packSize && st.packUnit && (MASS_UNITS.has(st.packUnit) || VOLUME_UNITS.has(st.packUnit))) {
      const pct = Math.max(20, Math.round(35 * scaleFactor));
      const packRes = deductFromStock(it, pct, 'percent_of_pack', input.todayIso);
      if (packRes.applied) {
        deductedItems.push(`${it.name} (ca. ${pct} %)`);
        return packRes.item ? [packRes.item] : [];
      }
    }

    // 6. Stück-Einheiten (z. B. 1..N Avocados / Packungen bei Mehrpersonen)
    const countToConsume = Math.max(1, Math.round(scaleFactor));
    let current: InventoryItem | null = it;
    for (let i = 0; i < countToConsume && current; i += 1) {
      current = consumeOneUnit(current, input.todayIso);
    }
    deductedItems.push(countToConsume > 1 ? `${it.name} (${countToConsume}×)` : it.name);
    return current ? [current] : [];
  });

  return {
    nextInventory,
    deductedItems,
    rescuedEur: Math.round(rescuedEur * 100) / 100,
    scaleFactor,
  };
}
