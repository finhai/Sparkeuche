import { normalizeRawUnit, parsePackSpec } from './stock';
import type { InventoryCategory, StockUnit } from './types';

export type UnitFamily =
  | 'liquid'
  | 'bulb_garlic'
  | 'head_produce'
  | 'herb_bunch'
  | 'egg_discrete'
  | 'slice_discrete'
  | 'tabs_or_wl'
  | 'rolls'
  | 'produce_piece_or_weight'
  | 'single_pack_meal'
  | 'solid_mass'
  | 'generic';

export interface UnitStandardProfile {
  family: UnitFamily;
  label: string;
  ruleSummary: string;
  allowedUnits: StockUnit[];
  deductAllowedUnits: Array<StockUnit | 'percent_of_pack'>;
  defaultUnit: StockUnit;
  suggestedAmount: string;
  quickAmountPresets: string[];
  /** true = harte Validierung (z. B. Milch darf nicht in g/Stk., Knoblauch nicht in Stk.). */
  strict: boolean;
}

export interface UnitValidationResult {
  ok: boolean;
  severity: 'ok' | 'warning' | 'error';
  message?: string;
  suggestedAmount?: string;
  suggestedUnit?: StockUnit;
  parsedUnit?: StockUnit;
  family: UnitFamily;
  ruleLabel: string;
}

export interface UncertainAmountCheck {
  uncertain: boolean;
  reason?: string;
  suggestedAmount?: string;
  quickOptions: string[];
  severity: 'none' | 'warning' | 'error';
}

const GARLIC_RE = /\b(?:knoblauch(?:zehen?|knollen?|pulver|salz|öl|paste|granulat)?)\b/i;
const GARLIC_PROCESSED_RE = /\b(?:knoblauchpulver|knoblauchsalz|knoblauchöl|knoblauchpaste|knoblauchgranulat|knoblauchsauce|knoblauchsoße|knoblauchdip|knoblauchbrot|knoblauchbaguette)\b/i;
const GARLIC_CLOVE_RE = /\b(?:knoblauchzehe|knoblauchzehen|zehe|zehen)\b/i;

const WEIGHT_OR_VOLUME_CONDIMENT_RE =
  /\b(?:passata|passierte\s+tomaten|senf|ketchup|gewürzketchup|mayonnaise|mayo|remoulade|bbq[-\s]*sauce|barbecue[-\s]*sauce|grillsauce|cocktailsauce|currysauce|knoblauchsauce|salatdressing|dressing)\b/i;

const LIQUID_STRICT_RE =
  /(?:^|[\s(/\-])(?:milch|vollmilch|fettarme?\s+milch|hafermilch|haferdrink|sojamilch|sojadrink|mandelmilch|mandeldrink|kokosdrink|reismilch|kokosmilch|kokosnussmilch|schlagsahne|kochsahne|sahne|buttermilch|kefir|trinkjoghurt|ayran|wasser|mineralwasser|sprudel|saft|apfelsaft|orangensaft|o-saft|multivitamin|smoothie|cola|fanta|sprite|limonade|limo|eistee|energy|bier|wein|sekt|prosecco|sojasauce|sojasoße|teriyaki(?:sauce|soße)?|fischsauce|fischsoße|worcester(?:shire)?|essig|balsamico|reisessig|apfelessig|weinessig|branntweinessig|flüssigwürze|maggi|zitronensaft|limettensaft|sirup|ahornsirup|agavendicksaft|olivenöl|rapsöl|sonnenblumenöl|sesamöl|leinöl|erdnussöl|bratöl|speiseöl|kräuteröl|walnussöl|avocadoöl|trüffelöl|gemüsefond|hühnerfond|rinderfond|duschgel|shampoo|haarspülung|conditioner|flüssigseife|handseife|spülmittel|spüli|geschirrspülmittel|flüssigwaschmittel|weichspüler|allzweckreiniger|glasreiniger|badreiniger|wc-reiniger|mundspülung)\b/i;

const LIQUID_WEIGHT_EXCEPTION_RE =
  /\b(?:crispy\s*chiliöl|lao\s*gan\s*ma|chilicrisp|chili[-\s]*crisp|milchpulver|sahnepulver|kokosöl\s*glas|kokosnussöl|butter|schmand|crème\s*fraîche|joghurt|quark|skyr|frischkäse|käse|schokolade|pudding|eis|müsli|keks|chips|riegel|kaffee|tee|beutel|pulver)\b/i;

const HEAD_PRODUCE_RE =
  /\b(?:eisbergsalat|kopfsalat|romana(?:[-\s]*salat(?:herzen)?)?|feldsalat|lollo\s*(?:rosso|bionda)|pak\s*choi|chinakohl|weißkohl|rotkohl|wirsing|spitzkohl|blumenkohl|brokkoli|broccoli|knollensellerie|fenchel|radicchio|chicorée)\b/i;

const HERB_BUNCH_RE =
  /\b(?:frühlingszwiebel|frühlingszwiebeln|lauchzwiebel|lauchzwiebeln|petersilie|schnittlauch|basilikum|koriander|dill|minze|rosmarin|thymian|salbei|radieschen|suppengrün|suppengemüse)\b/i;

const DRIED_HERB_OR_SPICE_RE =
  /\b(?:getrocknet|gerebelt|gemahlen|pulver|gewürz|streuer|salz|pfeffer|paprikapulver|kurkuma|zimt|currypulver|kreuzkümmel|cumin|chiliflocken|cayenne|muskat)\b/i;

const EGG_RE = /(?:^|[\s(/\-])(?:ei|eier|freilandeier|bio-eier|bodenhaltungseier|wachteleier)\b/i;
const EGG_NON_WHOLE_RE = /\b(?:eiernudeln|eierspätzle|eierlikör|eierkuchen|pfannkuchen|rührei|spiegelei|eiweiß|eigelb)\b/i;

const SLICE_RE =
  /\b(?:in\s+scheiben|scheiben|toastbrot|toast|bacon|aufschnitt|käsescheiben|schinkenscheiben|salamischeiben|mortadella|lyoner)\b/i;

const TABS_OR_WL_RE =
  /\b(?:spülmaschinentabs|geschirrspültabs|tabs|waschpulver|vollwaschmittel|colorwaschmittel|pods|waschmittel-?pods|waschladungen)\b/i;

const ROLLS_RE =
  /\b(?:toilettenpapier|klopapier|küchenrolle|küchenpapier|zewa|alufolie|backpapier|frischhaltefolie|müllbeutel)\b/i;

const PRODUCE_PIECE_OR_WEIGHT_RE =
  /\b(?:spitzpaprika|paprika|zwiebel|zwiebeln|schalotte|schalotten|apfel|äpfel|birne|birnen|banane|bananen|zitrone|zitronen|limette|limetten|orange|orangen|mandarine|mandarinen|avocado|avocados|gurke|salatgurke|zucchini|aubergine|tomate|tomaten|mango|kiwi|ingwer)\b/i;

const SOLID_MASS_RE =
  /\b(?:spaghetti|penne|fusilli|rigatoni|tagliatelle|pasta|nudeln?|udon|ramen|reis|basmati|jasminreis|linsen|kichererbsen|bohnen|couscous|bulgur|quinoa|mehl|weizenmehl|dinkelmehl|zucker|haferflocken|müsli|cornflakes|nüsse|mandeln|cashews|tofu|räuchertofu|tempeh|seitan|frischkäse|quark|joghurt|skyr|ricotta|mascarpone|butter|margarine|käse|gouda|mozzarella|parmesan|feta|schafskäse|hähnchen|pute|rind|schwein|hackfleisch|lachs|thunfisch|fisch|schinken|salami|tomatenmark|erdnussbutter|erdnussmus|mandelmus|tahini|nutella|honig|marmelade|konfitüre|pesto|hummus|karotten|möhren|kartoffeln|speisekartoffeln|süßkartoffeln|champignons|pilze|shiitake|babyspinat|spinat|rucola|erbsen|mais|schokolade|chips|kekse|brot|vollkornbrot|bauernbrot|meersalz|salz)\b/i;

const SINGLE_PACK_MEAL_RE =
  /\b(?:instant[-\s]*nud(?:e|i)?ln?|instant[-\s]*nudein|cup[-\s]*noodles?|bowl[-\s]*noodles?|nudelsuppe|tütensuppe|bechersuppe|instantsuppe|dosensuppe|(?:kyoto|miso|tonkotsu|shin|buldak|cup|bowl|instant)[-\s]*ramen|ramen[-\s]*(?:miso|tonkotsu|huhn|chicken|rind|beef|spicy|pikant)|nissin|itsuki|samyang|nongshim|yum\s*yum|onigiri|mochi|takoyaki|gyoza|dim\s*sum|bao\b|bento|fertiggericht|mikrowellengericht|tiefkühlpizza|tk[-\s]*pizza|schwammkuchen|rührkuchen|kuchen|muffin|donut|croissant|joghurt\s*eis|eis\s*am\s*stiel|stieleis|eiscreme|cornetto|magnum|proteinriegel|müsliriegel|schokoriegel|riegel)\b/i;

const BARE_NUMBER_RE = /^\d+(?:[.,]\d+)?$/;
const PRICE_LIKE_RE = /^(?:\d+\s*[x×*]\s*)?\d{1,4}[.,]\d{2}(?:\s*[AB12*]{1,2})?$/i;

const UNIT_PREFS_STORAGE_KEY = 'sparkueche_unit_prefs_v1';
const COUNTABLE_PREF_UNITS = new Set<StockUnit>(['pack', 'portion', 'stk']);

export function normalizeUnitPrefKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:g|kg|ml|l|stk\.?)\b/g, '')
    .replace(/[^a-zäöüß]+/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .join(' ');
}

function readUnitPrefsMap(): Record<string, StockUnit> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(UNIT_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StockUnit>) : {};
  } catch {
    return {};
  }
}

export function getSavedUnitPreference(name: string): StockUnit | null {
  const key = normalizeUnitPrefKey(name);
  if (!key) return null;
  const val = readUnitPrefsMap()[key];
  return typeof val === 'string' && val.length > 0 ? (val as StockUnit) : null;
}

export function saveUnitPreference(name: string, amountOrUnit: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = normalizeUnitPrefKey(name);
  if (!key) return;
  const parsed = parsePackSpec(amountOrUnit);
  const unit = parsed.packUnit ?? normalizeRawUnit(amountOrUnit);
  if (!unit) return;
  try {
    const map = readUnitPrefsMap();
    map[key] = unit;
    window.localStorage.setItem(UNIT_PREFS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function applySavedCountableUnit(name: string, currentAmount: string): string {
  const saved = getSavedUnitPreference(name);
  if (!saved || !COUNTABLE_PREF_UNITS.has(saved)) return currentAmount;
  const match = (currentAmount || '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(?:stk\.?|stück|pack\.?|port\.?|portion)$/i);
  if (!match) return currentAmount;
  const count = match[1];
  const label = saved === 'pack' ? 'Pack.' : saved === 'portion' ? 'Port.' : 'Stk.';
  return `${count} ${label}`;
}

export function classifyUnitStandard(name: string, category?: InventoryCategory): UnitStandardProfile {
  const low = (name || '').toLowerCase();

  if (GARLIC_RE.test(low) && !GARLIC_PROCESSED_RE.test(low)) {
    const isClove = GARLIC_CLOVE_RE.test(low);
    return {
      family: 'bulb_garlic',
      label: 'Knoblauch (Knolle / Zehe)',
      ruleSummary: 'Bitte in Knolle, Zehen oder g erfassen — nicht als mehrdeutiges „Stk.“',
      allowedUnits: ['knolle', 'zehe', 'g'],
      deductAllowedUnits: ['zehe', 'knolle', 'g'],
      defaultUnit: isClove ? 'zehe' : 'knolle',
      suggestedAmount: isClove ? '2 Zehen' : '1 Knolle',
      quickAmountPresets: ['1 Knolle', '2 Knollen', '100 g', '2 Zehen'],
      strict: true,
    };
  }

  if (TABS_OR_WL_RE.test(low)) {
    const isPowder = /\bwaschpulver\b/i.test(low);
    const isLiquidDetergent = /\b(?:flüssig|gel)\b/i.test(low);
    return {
      family: 'tabs_or_wl',
      label: isLiquidDetergent ? 'Flüssigwaschmittel (l / WL)' : 'Tabs / Waschladungen',
      ruleSummary: isPowder
        ? 'In WL, kg oder g angeben.'
        : isLiquidDetergent
          ? 'In l, ml oder WL angeben.'
          : 'In Tabs, WL oder Pack. angeben.',
      allowedUnits: isPowder
        ? ['wl', 'g', 'kg', 'pack']
        : isLiquidDetergent
          ? ['l', 'ml', 'wl', 'pack']
          : ['tab', 'wl', 'pack', 'stk'],
      deductAllowedUnits: isPowder
        ? ['wl', 'g', 'percent_of_pack']
        : isLiquidDetergent
          ? ['ml', 'l', 'wl', 'percent_of_pack']
          : ['tab', 'wl', 'stk', 'percent_of_pack'],
      defaultUnit: isPowder ? 'wl' : isLiquidDetergent ? 'l' : 'tab',
      suggestedAmount: isPowder ? '40 WL' : isLiquidDetergent ? '1,1 l' : '40 Tabs',
      quickAmountPresets: isPowder
        ? ['20 WL', '40 WL', '2 kg']
        : isLiquidDetergent
          ? ['1,1 l', '1,5 l', '20 WL']
          : ['30 Tabs', '50 Tabs', '65 Tabs'],
      strict: false,
    };
  }

  if (ROLLS_RE.test(low)) {
    const isRollItem = !/\bmüllbeutel\b/i.test(low);
    return {
      family: 'rolls',
      label: isRollItem ? 'Rollenware' : 'Beutel / Packung',
      ruleSummary: isRollItem ? 'In Rollen oder Pack. angeben.' : 'In Stk. oder Pack. angeben.',
      allowedUnits: isRollItem ? ['rolle', 'pack', 'stk'] : ['stk', 'pack'],
      deductAllowedUnits: isRollItem ? ['rolle', 'pack', 'percent_of_pack'] : ['stk', 'pack', 'percent_of_pack'],
      defaultUnit: isRollItem ? 'rolle' : 'stk',
      suggestedAmount: isRollItem ? '8 Rollen' : '20 Stk.',
      quickAmountPresets: isRollItem ? ['4 Rollen', '8 Rollen', '12 Rollen'] : ['10 Stk.', '20 Stk.', '1 Pack.'],
      strict: false,
    };
  }

  if (EGG_RE.test(low) && !EGG_NON_WHOLE_RE.test(low)) {
    return {
      family: 'egg_discrete',
      label: 'Eier (Stückzahl)',
      ruleSummary: 'Immer als Stückzahl angeben (z. B. 6 Stk. oder 10 Stk.).',
      allowedUnits: ['stk', 'pack'],
      deductAllowedUnits: ['stk'],
      defaultUnit: 'stk',
      suggestedAmount: '10 Stk.',
      quickAmountPresets: ['6 Stk.', '10 Stk.', '12 Stk.'],
      strict: true,
    };
  }

  if (
    /\bchiliöl\b|\bchili-öl\b/i.test(low) &&
    !/\b(?:crispy|lao\s*gan\s*ma|crisp)\b/i.test(low)
  ) {
    return {
      family: 'liquid',
      label: 'Flüssigkeit (ml / l)',
      ruleSummary: 'Flüssige Öle und Saucen werden in ml oder l geführt.',
      allowedUnits: ['ml', 'l', 'el', 'tl', 'flasche'],
      deductAllowedUnits: ['tl', 'el', 'ml', 'l', 'percent_of_pack'],
      defaultUnit: 'ml',
      suggestedAmount: '250 ml',
      quickAmountPresets: ['190 ml', '250 ml', '500 ml'],
      strict: true,
    };
  }

  if (WEIGHT_OR_VOLUME_CONDIMENT_RE.test(low)) {
    const isTomato = /\b(?:passata|passierte\s+tomaten)\b/i.test(low);
    return {
      family: 'generic',
      label: isTomato ? 'Passierte Tomaten (g / ml)' : 'Sauce / Würzmittel (ml / g)',
      ruleSummary: isTomato
        ? 'Im Handel üblich als g (Tetra Pak) oder ml (Flasche).'
        : 'Im Handel üblich in ml (Flasche/Becher) oder g.',
      allowedUnits: isTomato ? ['g', 'ml', 'l', 'pack', 'glas', 'flasche'] : ['ml', 'g', 'el', 'tl', 'flasche', 'glas', 'becher', 'tube'],
      deductAllowedUnits: isTomato ? ['g', 'ml', 'l', 'percent_of_pack'] : ['tl', 'el', 'ml', 'g', 'percent_of_pack'],
      defaultUnit: isTomato ? 'g' : 'ml',
      suggestedAmount: isTomato ? '500 g' : '200 ml',
      quickAmountPresets: isTomato ? ['400 g', '500 g', '680 ml'] : ['200 ml', '250 ml', '500 ml', '800 ml'],
      strict: false,
    };
  }

  const isDryCoffeeOrTea =
    /\b(?:filterkaffee|kaffeebohnen|espressobohnen|kaffee|espresso|cappuccino|tee|kräutertee|grüntee|schwarztee|kamillentee|früchtetee|pfefferminztee|teebeutel|matcha|kakaopulver|getränkepulver|kapseln|pads|pulver)\b/i.test(low) &&
    !/\b(?:eiskaffee|eistee|iced\s+(?:coffee|tea)|cold\s+brew|ready\s+to\s+drink|rtd)\b/i.test(low);
  if (
    (LIQUID_STRICT_RE.test(low) && !LIQUID_WEIGHT_EXCEPTION_RE.test(low)) ||
    (category === 'Getränke' && !isDryCoffeeOrTea)
  ) {
    const isSmallBottle = /\b(?:sojasauce|sojasoße|teriyaki|fischsauce|worcester|tabasco|sriracha|sesamöl|zitronensaft|limettensaft|duschgel|shampoo|spülmittel|handseife|mundspülung)\b/i.test(low);
    const isOilOrVinegar = /\b(?:öl|essig|balsamico)\b/i.test(low);
    const defaultAmt = isSmallBottle ? '250 ml' : isOilOrVinegar ? '500 ml' : '1 l';
    const presets = isSmallBottle
      ? ['150 ml', '250 ml', '300 ml', '500 ml']
      : isOilOrVinegar
        ? ['250 ml', '500 ml', '750 ml', '1 l']
        : ['400 ml', '500 ml', '1 l', '1,5 l'];
    return {
      family: 'liquid',
      label: 'Flüssigkeit (ml / l)',
      ruleSummary: 'Flüssigkeiten werden immer in ml oder l geführt — nicht in g oder Stk.',
      allowedUnits: ['ml', 'l', 'el', 'tl', 'flasche'],
      deductAllowedUnits: isOilOrVinegar || isSmallBottle ? ['tl', 'el', 'ml', 'l', 'percent_of_pack'] : ['ml', 'l', 'el', 'tl', 'percent_of_pack'],
      defaultUnit: isSmallBottle || isOilOrVinegar ? 'ml' : 'l',
      suggestedAmount: defaultAmt,
      quickAmountPresets: presets,
      strict: true,
    };
  }

  if (HERB_BUNCH_RE.test(low) && !DRIED_HERB_OR_SPICE_RE.test(low)) {
    return {
      family: 'herb_bunch',
      label: 'Bundware / Kräuter',
      ruleSummary: 'Am besten als Bund oder in g angeben.',
      allowedUnits: ['bund', 'g'],
      deductAllowedUnits: ['bund', 'g', 'percent_of_pack'],
      defaultUnit: 'bund',
      suggestedAmount: '1 Bund',
      quickAmountPresets: ['1 Bund', '2 Bund', '50 g', '100 g'],
      strict: false,
    };
  }

  if (HEAD_PRODUCE_RE.test(low)) {
    return {
      family: 'head_produce',
      label: 'Kopf- & Kohlgemüse',
      ruleSummary: 'In Kopf oder g/kg angeben (z. B. 1 Kopf oder 500 g).',
      allowedUnits: ['kopf', 'g', 'kg'],
      deductAllowedUnits: ['kopf', 'g', 'kg', 'percent_of_pack'],
      defaultUnit: 'kopf',
      suggestedAmount: '1 Kopf',
      quickAmountPresets: ['1 Kopf', '400 g', '500 g', '1 kg'],
      strict: false,
    };
  }

  if (SLICE_RE.test(low)) {
    return {
      family: 'slice_discrete',
      label: 'Scheibenware',
      ruleSummary: 'In Scheiben oder g angeben.',
      allowedUnits: ['scheibe', 'g', 'kg', 'pack'],
      deductAllowedUnits: ['scheibe', 'g', 'percent_of_pack'],
      defaultUnit: 'scheibe',
      suggestedAmount: '250 g',
      quickAmountPresets: ['6 Scheiben', '10 Scheiben', '150 g', '250 g'],
      strict: false,
    };
  }

  if (PRODUCE_PIECE_OR_WEIGHT_RE.test(low) && !/\b(?:pulver|paste|sauce|soße|saft|dose|mark|öl|chips|marmelade|suppe)\b/i.test(low)) {
    return {
      family: 'produce_piece_or_weight',
      label: 'Obst & Gemüse (g / Stk.)',
      ruleSummary: 'Gewicht (g/kg) oder eindeutige Stückzahl angeben.',
      allowedUnits: ['g', 'kg', 'stk'],
      deductAllowedUnits: ['stk', 'g', 'kg', 'percent_of_pack'],
      defaultUnit: 'g',
      suggestedAmount: '500 g',
      quickAmountPresets: ['1 Stk.', '2 Stk.', '300 g', '500 g', '1 kg'],
      strict: false,
    };
  }

  if (SINGLE_PACK_MEAL_RE.test(low)) {
    return {
      family: 'single_pack_meal',
      label: 'Fertigprodukt / Einzelpackung',
      ruleSummary: 'Als Pack., Port. oder Stk. zählen — Gramm sind hier optional.',
      allowedUnits: ['pack', 'portion', 'stk', 'g', 'kg'],
      deductAllowedUnits: ['pack', 'portion', 'stk', 'percent_of_pack'],
      defaultUnit: 'pack',
      suggestedAmount: '1 Pack.',
      quickAmountPresets: ['1 Pack.', '2 Pack.', '1 Port.', '1 Stk.'],
      strict: false,
    };
  }

  if (
    SOLID_MASS_RE.test(low) ||
    category === 'Trocken & Konserven' ||
    category === 'Kühlung (Milch/Fleisch/Tofu)' ||
    category === 'Snacks & Süßes'
  ) {
    const isSpice = DRIED_HERB_OR_SPICE_RE.test(low) && !/\b(?:milch|sauce|soße|öl|saft)\b/i.test(low);
    return {
      family: 'solid_mass',
      label: isSpice ? 'Gewürz / Pulver (g)' : 'Gewicht (g / kg)',
      ruleSummary: 'Feste Lebensmittel werden in g oder kg geführt — nicht in ml/l.',
      allowedUnits: isSpice ? ['g', 'tl', 'el', 'glas'] : ['g', 'kg', 'el', 'tl', 'portion', 'scheibe', 'pack', 'dose', 'glas', 'becher', 'tube'],
      deductAllowedUnits: isSpice ? ['g', 'tl', 'el', 'percent_of_pack'] : ['g', 'kg', 'el', 'tl', 'portion', 'percent_of_pack'],
      defaultUnit: 'g',
      suggestedAmount: isSpice ? '50 g' : '500 g',
      quickAmountPresets: isSpice ? ['25 g', '50 g', '75 g', '100 g'] : ['125 g', '200 g', '250 g', '500 g', '1 kg'],
      strict: isSpice || /\b(?:spaghetti|penne|nudeln?|pasta|reis|linsen|mehl|zucker|haferflocken|tofu|frischkäse|quark|joghurt|butter|käse|karotten|möhren|kartoffeln|hackfleisch|lachs|hähnchen|tomatenmark|erdnussbutter)\b/i.test(low),
    };
  }

  return {
    family: 'generic',
    label: 'Standard',
    ruleSummary: 'Bitte eindeutige Einheit angeben (g, kg, ml, l, Stk., Bund, Knolle …).',
    allowedUnits: ['g', 'kg', 'ml', 'l', 'stk', 'knolle', 'zehe', 'kopf', 'bund', 'scheibe', 'pack', 'dose', 'glas', 'flasche', 'tube', 'becher', 'portion', 'el', 'tl', 'wl', 'tab', 'rolle'],
    deductAllowedUnits: ['g', 'kg', 'ml', 'l', 'el', 'tl', 'stk', 'zehe', 'knolle', 'kopf', 'bund', 'scheibe', 'portion', 'tab', 'wl', 'rolle', 'pack', 'percent_of_pack'],
    defaultUnit: 'g',
    suggestedAmount: '',
    quickAmountPresets: ['250 g', '500 g', '1 l', '1 Stk.'],
    strict: false,
  };
}

export function validateItemUnit(
  name: string,
  amount: string,
  category?: InventoryCategory
): UnitValidationResult {
  const cleanName = (name || '').trim();
  const cleanAmt = (amount || '').trim();
  const profile = classifyUnitStandard(cleanName, category);

  if (!cleanName) {
    return { ok: true, severity: 'ok', family: profile.family, ruleLabel: profile.label };
  }

  if (!cleanAmt) {
    return {
      ok: true,
      severity: 'warning',
      message: profile.suggestedAmount
        ? `Keine Menge angegeben — Standardvorschlag: ${profile.suggestedAmount}.`
        : 'Keine Menge/Einheit angegeben.',
      suggestedAmount: profile.suggestedAmount || undefined,
      suggestedUnit: profile.defaultUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  if (PRICE_LIKE_RE.test(cleanAmt)) {
    return {
      ok: false,
      severity: 'error',
      message: 'Das sieht nach einem Preis statt einer Menge aus.',
      suggestedAmount: profile.suggestedAmount || undefined,
      suggestedUnit: profile.defaultUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  if (BARE_NUMBER_RE.test(cleanAmt)) {
    const unitLabel = profile.defaultUnit === 'stk' ? 'Stk.' : profile.defaultUnit === 'knolle' ? 'Knolle' : profile.defaultUnit;
    return {
      ok: false,
      severity: 'error',
      message: `Einheit fehlt bei „${cleanAmt}“ (${profile.label}).`,
      suggestedAmount: `${cleanAmt} ${unitLabel}`,
      suggestedUnit: profile.defaultUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  const parsed = parsePackSpec(cleanAmt);
  const parsedUnit = parsed.packUnit ?? normalizeRawUnit(cleanAmt);
  if (!parsedUnit) {
    return {
      ok: true,
      severity: 'warning',
      message: `Einheit nicht eindeutig erkannt. ${profile.ruleSummary}`,
      suggestedAmount: profile.suggestedAmount || undefined,
      suggestedUnit: profile.defaultUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  // Harte Sonderregel: Knoblauch darf nicht als unspezifisches "Stk." gespeichert werden
  if (profile.family === 'bulb_garlic' && parsedUnit === 'stk') {
    const count = parsed.packSize ?? 1;
    const suggestion = count === 1 ? '1 Knolle' : `${count} Knollen`;
    return {
      ok: false,
      severity: 'error',
      message: 'Knoblauch bitte als Knolle, Zehen oder g angeben — nicht als „Stk.“.',
      suggestedAmount: suggestion,
      suggestedUnit: 'knolle',
      parsedUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  // Harte Sonderregel: Flüssigkeiten dürfen nicht in g/kg/stk geführt werden
  if (profile.family === 'liquid' && (parsedUnit === 'g' || parsedUnit === 'kg' || parsedUnit === 'stk' || parsedUnit === 'knolle' || parsedUnit === 'zehe')) {
    return {
      ok: false,
      severity: 'error',
      message: `Flüssigkeiten werden in ml oder l geführt (nicht „${parsedUnit}“).`,
      suggestedAmount: profile.suggestedAmount,
      suggestedUnit: profile.defaultUnit,
      parsedUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  // Harte Sonderregel: Feste Lebensmittel dürfen nicht in ml/l geführt werden
  if (
    (profile.family === 'solid_mass' || profile.family === 'produce_piece_or_weight' || profile.family === 'egg_discrete' || profile.family === 'head_produce' || profile.family === 'herb_bunch' || profile.family === 'bulb_garlic') &&
    (parsedUnit === 'ml' || parsedUnit === 'l')
  ) {
    return {
      ok: false,
      severity: 'error',
      message: `${profile.label}: Bitte nicht in ml/l angeben.`,
      suggestedAmount: profile.suggestedAmount,
      suggestedUnit: profile.defaultUnit,
      parsedUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  // Eier nicht in g/kg
  if (profile.family === 'egg_discrete' && (parsedUnit === 'g' || parsedUnit === 'kg')) {
    return {
      ok: false,
      severity: 'error',
      message: 'Eier bitte in Stückzahl angeben (z. B. 6 Stk. oder 10 Stk.).',
      suggestedAmount: '10 Stk.',
      suggestedUnit: 'stk',
      parsedUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  // Feste Grundprodukte wie Nudeln/Reis/Mehl/Frischkäse/Karotten bei "1 Stk." als Warnung/Prüfhinweis
  if (profile.family === 'solid_mass' && parsedUnit === 'stk') {
    return {
      ok: true,
      severity: 'warning',
      message: `Unklare Menge („${cleanAmt}“): ${profile.label} am besten in g oder kg angeben.`,
      suggestedAmount: profile.suggestedAmount,
      suggestedUnit: profile.defaultUnit,
      parsedUnit,
      family: profile.family,
      ruleLabel: profile.label,
    };
  }

  return {
    ok: true,
    severity: 'ok',
    parsedUnit,
    family: profile.family,
    ruleLabel: profile.label,
  };
}

/**
 * Erkennt unsichere oder fehlende Mengenangaben aus Kassenbons, Produktfotos oder Schnelleingaben,
 * damit niemals stillschweigend ein unpassendes „1 Stk." in den Vorrat übernommen wird.
 */
export function detectUncertainAmount(
  amount: string,
  name: string,
  category?: InventoryCategory
): UncertainAmountCheck {
  const cleanName = (name || '').trim();
  const cleanAmt = (amount || '').trim();
  const profile = classifyUnitStandard(cleanName, category);
  const validation = validateItemUnit(cleanName, cleanAmt, category);

  if (!cleanAmt) {
    return {
      uncertain: true,
      reason: 'Menge auf Bon/Foto nicht eindeutig erkannt — bitte kurz bestätigen.',
      suggestedAmount: profile.suggestedAmount || undefined,
      quickOptions: profile.quickAmountPresets,
      severity: 'warning',
    };
  }

  if (validation.severity === 'error') {
    return {
      uncertain: true,
      reason: validation.message,
      suggestedAmount: validation.suggestedAmount,
      quickOptions: profile.quickAmountPresets,
      severity: 'error',
    };
  }

  // Vom Nutzer gemerkte Zähleinheit (Pack. / Port. / Stk.) für dieses Produkt respektieren
  const savedUnit = getSavedUnitPreference(cleanName);
  const parsedCurrent = parsePackSpec(cleanAmt);
  const currentUnit = parsedCurrent.packUnit ?? normalizeRawUnit(cleanAmt);
  if (
    savedUnit &&
    COUNTABLE_PREF_UNITS.has(savedUnit) &&
    currentUnit &&
    COUNTABLE_PREF_UNITS.has(currentUnit)
  ) {
    return {
      uncertain: false,
      quickOptions: ['1 Pack.', '1 Port.', '1 Stk.'],
      severity: 'none',
    };
  }

  if (validation.severity === 'warning') {
    const isSolidStk = profile.family === 'solid_mass' && currentUnit === 'stk';
    const quickOptions = isSolidStk
      ? ['1 Pack.', '1 Port.', ...profile.quickAmountPresets.slice(0, 3)]
      : profile.quickAmountPresets;
    return {
      uncertain: true,
      reason: validation.message,
      suggestedAmount: validation.suggestedAmount,
      quickOptions,
      severity: 'warning',
    };
  }

  // Zusätzlicher Check: generisches "1 Stk." bei Produkten, deren Menge auf dem Bon oft fehlt (z. B. Zwiebeln, Karotten, Paprika, Salat)
  if (
    /^1\s*(?:stk\.?|stück)$/i.test(cleanAmt) &&
    (profile.family === 'head_produce' ||
      profile.family === 'herb_bunch' ||
      profile.family === 'tabs_or_wl' ||
      profile.family === 'rolls')
  ) {
    return {
      uncertain: true,
      reason: `Menge prüfen: „${cleanAmt}“ wurde automatisch ergänzt (${profile.label}).`,
      suggestedAmount: profile.suggestedAmount,
      quickOptions: profile.quickAmountPresets,
      severity: 'warning',
    };
  }

  return {
    uncertain: false,
    quickOptions: profile.quickAmountPresets,
    severity: 'none',
  };
}

export function filterAllowedUnitsForItem<T extends { value: StockUnit; label: string }>(
  name: string,
  options: T[],
  category?: InventoryCategory
): T[] {
  const profile = classifyUnitStandard(name, category);
  if (profile.family === 'generic') return options;
  const allow = new Set(profile.allowedUnits);
  const filtered = options.filter((opt) => allow.has(opt.value));
  return filtered.length > 0 ? filtered : options;
}

export function filterAllowedDeductUnitsForItem(
  name: string,
  category?: InventoryCategory
): Array<{ value: StockUnit | 'percent_of_pack'; label: string }> {
  const ALL_LABELS: Record<StockUnit | 'percent_of_pack', string> = {
    g: 'g',
    kg: 'kg',
    ml: 'ml',
    l: 'l',
    el: 'EL',
    tl: 'TL',
    stk: 'Stk.',
    knolle: 'Knolle',
    zehe: 'Zehe',
    kopf: 'Kopf',
    bund: 'Bund',
    scheibe: 'Scheiben',
    tab: 'Tabs',
    wl: 'WL',
    rolle: 'Rollen',
    portion: 'Port.',
    pack: 'Pack.',
    dose: 'Dose',
    glas: 'Glas',
    flasche: 'Flasche',
    tube: 'Tube',
    becher: 'Becher',
    percent_of_pack: '% Pack.',
  };
  const profile = classifyUnitStandard(name, category);
  return profile.deductAllowedUnits.map((u) => ({ value: u, label: ALL_LABELS[u] }));
}

export function formatGarlicHint(amount: string, name: string): string | null {
  const profile = classifyUnitStandard(name);
  if (profile.family !== 'bulb_garlic') return null;
  const parsed = parsePackSpec(amount);
  if (parsed.packUnit === 'knolle' && parsed.packSize) {
    const approxCloves = Math.max(1, Math.round(parsed.packSize * 10));
    return `≈ ${approxCloves} Zehen`;
  }
  return null;
}
