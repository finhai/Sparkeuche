import type { InventoryCategory } from './types';

export type AisleKey =
  | 'produce'
  | 'bakery'
  | 'chilled'
  | 'meat_fish'
  | 'asia_special'
  | 'pantry'
  | 'breakfast_snacks'
  | 'frozen'
  | 'drinks'
  | 'household';

export const DEFAULT_AISLE_ORDER: AisleKey[] = [
  'produce',
  'bakery',
  'chilled',
  'meat_fish',
  'asia_special',
  'pantry',
  'breakfast_snacks',
  'frozen',
  'drinks',
  'household',
];

export const AISLE_LABELS: Record<AisleKey, string> = {
  produce: 'Obst & Gemüse',
  bakery: 'Backwaren & Brot',
  chilled: 'Kühlung, Milch & Käse',
  meat_fish: 'Fleisch, Fisch & Wurst',
  asia_special: 'Asia, Feinkost & Würzsaucen',
  pantry: 'Trocken, Nudeln & Konserven',
  breakfast_snacks: 'Frühstück, Snacks & Süßes',
  frozen: 'Tiefkühl',
  drinks: 'Getränke',
  household: 'Haushalt, Drogerie & Non-Food',
};

const G_START = '(?:^|[\\s,.;:()\\-/+])';
const G_END = '(?=$|[\\s,.;:()\\-/+])';

const MEAT_FISH_RE = new RegExp(
  `${G_START}(?:hähnchen|hühner|pute|puten|rind|rinder|schwein|schweine|hackfleisch|hack|lachs|forelle|kabeljau|garnelen|thunfisch\\s+frisch|fisch(?:filet|stäbchen)?|schinken|salami|wurst|bratwurst|würstchen|bacon|speck|mortadella|lyoner|aufschnitt)`,
  'i'
);

const BAKERY_RE = new RegExp(
  `${G_START}(?:brot|brötchen|toast|toastbrot|baguette|ciabatta|laugen|brezel|croissant|wrap|wraps|tortilla|fladenbrot|naan|pita|vollkornbrot|bauernbrot|hefezopf|kuchen|muffin|donut)${G_END}`,
  'i'
);

const CHILLED_RE = new RegExp(
  `${G_START}(?:milch|vollmilch|fettarme\\s+milch|hafermilch|sojamilch|mandelmilch|haferdrink|buttermilch|joghurt|naturjoghurt|skyr|quark|magerquark|butter|margarine|sahne|schlagsahne|kochcreme|schmand|cr[eè]me\\s+fra[iî]che|frischkäse|käse|gouda|emmental|cheddar|mozzarella|parmesan|feta|camembert|brie|ricotta|mascarpone|eier|bio-eier|tofu|räuchertofu|tempeh|hummus|pesto|frische\\s+hefe|blätterteig|pizzateig|spätzle|schupfnudeln|tortellini|gnocchi)`,
  'i'
);

const BREAKFAST_SNACKS_RE = new RegExp(
  `${G_START}(?:haferflocken|müsli|cornflakes|granola|schokolade|chips|kekse|keks|riegel|gummibärchen|nüsse|mandeln|cashews|erdnüsse|popcorn|honig|marmelade|konfitüre|nutella|erdnussbutter|erdnussmus|crackers|salzstangen)${G_END}`,
  'i'
);

const HOUSEHOLD_RE = new RegExp(
  `${G_START}(?:spülmittel|spülmaschinentabs|toilettenpapier|klopapier|küchenrolle|waschmittel|weichspüler|duschgel|shampoo|zahnpasta|seife|reiniger|müllbeutel|backpapier|alufolie|frischhaltefolie|schwamm|deo)${G_END}`,
  'i'
);

const PRODUCE_RE = new RegExp(
  `${G_START}(?:apfel|äpfel|banane|bananen|birne|birnen|tomate|tomaten|rispentomaten|kirschtomaten|gurke|gurken|salatgurke|paprika|spitzpaprika|zwiebel|zwiebeln|schalotte|schalotten|knoblauch|ingwer|karotte|karotten|möhre|möhren|kartoffel|kartoffeln|süßkartoffel|süßkartoffeln|broccoli|brokkoli|blumenkohl|spinat|babyspinat|rucola|salat|eisbergsalat|kopfsalat|feldsalat|lauch|frühlingszwiebel|frühlingszwiebeln|petersilie|schnittlauch|basilikum|koriander|dill|rosmarin|thymian|champignon|champignons|pilz|pilze|zucchini|aubergine|auberginen|avocado|avocados|zitrone|zitronen|limette|limetten|orange|orangen|beere|beeren|erdbeere|erdbeeren|blaubeere|blaubeeren|heidelbeeren|himbeere|himbeeren|mango|kiwi|traube|trauben|weintrauben|kohl|spitzkohl|weißkohl|rotkohl|pak\\s*choi|kürbis|fenchel|radieschen|sellerie)${G_END}`,
  'i'
);

export function classifyShoppingAisle(itemName: string, category?: InventoryCategory): AisleKey {
  const name = (itemName || '').trim();

  if (HOUSEHOLD_RE.test(name) || category === 'Haushalt & Drogerie' || category === 'Küche & Non-Food') {
    return 'household';
  }
  if (category === 'Tiefkühl' || /\b(?:tk[-\s]|tiefkühl|gefroren|eiscreme|stieleis)\b/i.test(name)) {
    return 'frozen';
  }
  if (category === 'Getränke') {
    return 'drinks';
  }
  if (category === 'Asia / Spezial') {
    return 'asia_special';
  }
  if (MEAT_FISH_RE.test(name) && !/\b(?:brühe|fond|gewürz|aroma|chips|instant|cup|dose)\b/i.test(name)) {
    return 'meat_fish';
  }
  if (BAKERY_RE.test(name) && !/\b(?:paniermehl|gewürz|mischung|backmischung|tk[-\s])\b/i.test(name)) {
    return 'bakery';
  }
  if (BREAKFAST_SNACKS_RE.test(name) || category === 'Snacks & Süßes') {
    return 'breakfast_snacks';
  }
  if (
    category === 'Frisch & Gemüse' ||
    (PRODUCE_RE.test(name) && !/(?:dose|passiert|mark|pulver|saft|chips|sauce|soße|paste|marmelade|suppe)/i.test(name))
  ) {
    return 'produce';
  }
  if (
    category === 'Kühlung (Milch/Fleisch/Tofu)' ||
    (CHILLED_RE.test(name) && !/(?:pulver|kekse|schokolade|chips|eis|dose|h-milch\s+karton)/i.test(name))
  ) {
    return 'chilled';
  }
  if (category === 'Backwaren & Sonstiges') {
    return 'bakery';
  }
  return 'pantry';
}

export function getStoreAisleOrder(
  store: string,
  customOrders?: Record<string, string[]>
): AisleKey[] {
  const raw = customOrders?.[store] ?? customOrders?.default;
  if (!raw || raw.length === 0) return [...DEFAULT_AISLE_ORDER];
  const validSet = new Set<string>(DEFAULT_AISLE_ORDER);
  const seen = new Set<AisleKey>();
  const result: AisleKey[] = [];
  for (const k of raw) {
    if (validSet.has(k) && !seen.has(k as AisleKey)) {
      seen.add(k as AisleKey);
      result.push(k as AisleKey);
    }
  }
  for (const k of DEFAULT_AISLE_ORDER) {
    if (!seen.has(k)) result.push(k);
  }
  return result;
}

export function moveAisleInOrder(
  order: AisleKey[],
  aisleKey: AisleKey,
  direction: 'up' | 'down'
): AisleKey[] {
  const next = [...order];
  const idx = next.indexOf(aisleKey);
  if (idx < 0) return next;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= next.length) return next;
  const tmp = next[swapIdx];
  next[swapIdx] = next[idx];
  next[idx] = tmp;
  return next;
}

export function getAisleSortIndex(
  aisleKey: AisleKey,
  store: string,
  customOrders?: Record<string, string[]>
): number {
  const order = getStoreAisleOrder(store, customOrders);
  const idx = order.indexOf(aisleKey);
  return idx >= 0 ? idx : DEFAULT_AISLE_ORDER.length;
}
