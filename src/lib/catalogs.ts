import type {
  DishwashingTolerance,
  DisplayDensity,
  DisplayPreferences,
  InventoryCategory,
  MorningHabit,
  NutritionFocus,
  OccasionPreferenceRule,
  OfferCategory,
  PlanScenarioKey,
  SkillLevel,
  SpiceLevel,
  StapleBuyStrategy,
  StapleGroup,
  StockUnit,
  StorageLocation,
  ThemeId,
} from './types';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  subtitle: string;
  baseHex: string;
  cardHex: string;
  accentHex: string;
  isLight?: boolean;
}

export const THEME_OPTIONS: readonly ThemeMeta[] = [
  {
    id: 'bordeaux',
    label: 'Dark Bordeaux',
    subtitle: 'Warmes Pflaumen-Dunkel (Standard)',
    baseHex: '#120F14',
    cardHex: '#1D1620',
    accentHex: '#C94B82',
  },
  {
    id: 'midnight',
    label: 'Nachtblau',
    subtitle: 'Kühles Tiefblau & Kobalt',
    baseHex: '#0B1019',
    cardHex: '#162032',
    accentHex: '#3D7BE0',
  },
  {
    id: 'forest',
    label: 'Tannengrün',
    subtitle: 'Ruhiges Waldgrün & Salbei',
    baseHex: '#0C1411',
    cardHex: '#172721',
    accentHex: '#3AA178',
  },
  {
    id: 'light',
    label: 'Tageslicht (Hell)',
    subtitle: 'Helles Pergament für die Küche am Tag',
    baseHex: '#F6F2ED',
    cardHex: '#FFFFFF',
    accentHex: '#B63E73',
    isLight: true,
  },
];

export interface CatalogGroup {
  id: string;
  label: string;
  items: readonly string[];
}

/** Häufig genutzte Märkte — in den Einstellungen direkt sichtbar, ohne zu überladen. */
export const QUICK_STORES: readonly string[] = [
  'Penny',
  'Aldi Süd',
  'Aldi Nord',
  'Lidl',
  'Rewe',
  'Edeka',
  'Kaufland',
  'Netto Marken-Discount',
  'Norma',
  'dm',
  'Go Asia',
];

/** Vollständiger Marktkatalog nach Kategorien (aufklappbar in den Einstellungen). */
export const STORE_GROUPS: readonly CatalogGroup[] = [
  {
    id: 'asia_international',
    label: 'Asia & International',
    items: [
      'Go Asia',
      'Tains',
      'Vinh-Loi',
      'Heng Long',
      'iShop / Ochama',
      'Oriental / Türkischer Supermarkt',
      'Mix Markt',
      'Indischer Supermarkt',
      'Italienischer Feinkostmarkt',
    ],
  },
  {
    id: 'supermarkets',
    label: 'Supermärkte & Discounter',
    items: [
      'Penny',
      'Aldi Süd',
      'Aldi Nord',
      'Lidl',
      'Rewe',
      'Edeka',
      'Kaufland',
      'Netto Marken-Discount',
      'Netto (Scottie)',
      'Norma',
      'Hit',
      'Globus',
      'Marktkauf',
      'Famila',
      'Tegut',
      'Combi',
    ],
  },
  {
    id: 'organic',
    label: 'Bio & Unverpackt',
    items: [
      'Alnatura',
      "Denn's Biomarkt",
      'Bio Company',
      'VollCorner',
      'Reformhaus',
      'Unverpackt-Laden',
    ],
  },
  {
    id: 'drugstore',
    label: 'Drogerie & Sonderposten',
    items: ['dm', 'Rossmann', 'Müller', 'Budni', 'Action', 'Thomas Philipps'],
  },
  {
    id: 'market_delivery',
    label: 'Markt, Großhandel & Lieferung',
    items: [
      'Wochenmarkt',
      'Bäckerei / Metzgerei',
      'Metro',
      'Selgros',
      'Picnic',
      'Knuspr',
    ],
  },
];

export const EXPANDED_STORE_CATALOG: string[] = Array.from(
  new Set([...QUICK_STORES, ...STORE_GROUPS.flatMap((g) => g.items)])
);

export const STORAGE_LOCATIONS: StorageLocation[] = [
  'Kühlschrank',
  'Gefrierfach',
  'Vorratsschrank',
  'Obst & Gemüse',
  'Gewürzregal',
  'Keller / Abstellraum',
  'Haushalt / Bad',
  'Sonstiges',
];

export const STOCK_UNIT_OPTIONS: Array<{ value: StockUnit; label: string }> = [
  { value: 'g', label: 'g' },
  { value: 'kg', label: 'kg' },
  { value: 'ml', label: 'ml' },
  { value: 'l', label: 'l' },
  { value: 'stk', label: 'Stk.' },
  { value: 'pack', label: 'Pack.' },
  { value: 'dose', label: 'Dose' },
  { value: 'glas', label: 'Glas' },
  { value: 'flasche', label: 'Flasche' },
  { value: 'tube', label: 'Tube' },
  { value: 'becher', label: 'Becher' },
  { value: 'bund', label: 'Bund' },
  { value: 'portion', label: 'Portion' },
  { value: 'scheibe', label: 'Scheibe' },
  { value: 'el', label: 'EL' },
  { value: 'tl', label: 'TL' },
  { value: 'wl', label: 'WL' },
  { value: 'tab', label: 'Tab' },
  { value: 'rolle', label: 'Rolle' },
];

export const INVENTORY_TAG_SUGGESTIONS: readonly string[] = [
  'Bio',
  'Vegan',
  'Vegetarisch',
  'Glutenfrei',
  'Angebot',
  'Vorratspack',
  'Asiatisch',
  'Scharf',
  'Favorit',
  'Meal-Prep',
  'Rest / Vorgekocht',
  'Nachkaufen',
];

export const EQUIPMENT_GROUPS: readonly CatalogGroup[] = [
  {
    id: 'basics',
    label: 'Grundausstattung',
    items: [
      'Herd/Kochplatten',
      'Großer Kochtopf',
      'Bratpfanne',
      'Scharfes Messer & Schneidebrett',
      'Wasserkocher',
      'Sieb/Nudelsieb',
    ],
  },
  {
    id: 'heat_appliances',
    label: 'Geräte & Hitze',
    items: [
      'Backofen',
      'Induktionskochfeld',
      'Gasherd',
      'Mikrowelle',
      'Heißluftfritteuse (Airfryer)',
      'Reiskocher',
      'Schnellkochtopf / Instant Pot',
      'Slow Cooker / Schongarer',
      'Dampfgarer',
      'Kontaktgrill / Sandwichmaker',
      'Toaster',
      'Waffeleisen',
      'Multizerkleinerer / Thermomix-Stil',
      'Brotbackautomat',
      'Eismaschine',
      'Raclette / Fondue',
      'Sous-Vide-Garer',
    ],
  },
  {
    id: 'pots_pans_baking',
    label: 'Töpfe, Pfannen & Backen',
    items: [
      'Wok',
      'Gusseisenpfanne',
      'Edelstahlpfanne',
      'Beschichtete Pfanne',
      'Grillpfanne',
      'Kleiner Stieltopf',
      'Bräter / Dutch Oven',
      'Dämpfeinsatz / Bambusdämpfer',
      'Auflaufform',
      'Backblech',
      'Springform / Kastenform',
      'Muffinform / Tarteform',
      'Pizzastein',
      'Teigrolle / Nudelholz',
    ],
  },
  {
    id: 'prep_tools',
    label: 'Vorbereitung & Messen',
    items: [
      'Küchenwaage',
      'Messbecher',
      'Messlöffel-Set',
      'Sparschäler/Reibe',
      'Feinreibe / Zestenreißer',
      'Schneebesen & Teigschaber',
      'Rührschüssel-Set',
      'Küchenschere',
      'Reiswaschsieb / Feinsieb',
      'Pürierstab/Standmixer',
      'Hochleistungsmixer',
      'Zerkleinerer / Food Processor',
      'Küchenmaschine',
      'Handrührgerät',
      'Nudelmaschine',
      'Mandoline / Gemüsehobel',
      'Knoblauchpresse',
      'Mörser & Stößel',
      'Salatschleuder',
      'Zitruspresse',
      'Kochthermometer',
    ],
  },
  {
    id: 'coffee_drinks',
    label: 'Kaffee, Tee & Getränke',
    items: [
      'Filterkaffeemaschine',
      'Siebträger / Espressomaschine',
      'Espressokocher / Moka',
      'French Press / AeroPress',
      'Kaffeemühle',
      'Milchschäumer',
      'Teekanne / Tee-Sieb',
      'Wassersprudler (SodaStream)',
      'Entsafter / Slow Juicer',
    ],
  },
  {
    id: 'storage',
    label: 'Kühlung & Aufbewahrung',
    items: [
      'Gefrierfach',
      'Großer Tiefkühler',
      'Frischhaltedosen / Meal-Prep-Boxen',
      'Einmachgläser',
      'Vakuumierer',
    ],
  },
];

export const QUICK_CUISINES: readonly string[] = [
  'Deutsch / Hausmannskost',
  'Asiatisch',
  'Mediterran / Italienisch',
  'Schnelle Feierabendküche (< 25 Min)',
  'One-Pot / Pfannengerichte',
  'Meal-Prep geeignet',
];

export const REGIONAL_CUISINE_OPTIONS: readonly string[] = [
  'Deutsch / Hausmannskost',
  'Mediterran / Italienisch',
  'Asiatisch',
  'Chinesisch / Sichuan',
  'Japanisch',
  'Koreanisch',
  'Thailändisch',
  'Vietnamesisch',
  'Indisch',
  'Griechisch',
  'Türkisch / Levante',
  'Mexikanisch',
  'Amerikanisch / Comfort Food',
  'Französisch',
  'Osteuropäisch / Nordisch',
  'Spanisch / Tapas',
];

export const COOKING_STYLE_OPTIONS: readonly string[] = [
  'Express (< 15 Min)',
  'Schnelle Feierabendküche (< 25 Min)',
  'One-Pot / Pfannengerichte',
  'Wok & Stir-Fry',
  'Ofenblech / Auflauf',
  'Suppen & Eintöpfe',
  'Bowls & Salate',
  'Meal-Prep geeignet',
  'Low-Effort / Wenig Abwasch',
  'Vorratsschrank-Gericht',
  'Dämpfen & Schonend',
  'Airfryer-Gerichte',
  'Grillen & Kontaktgrill',
  'Proteinreich / Fitness',
  'Budget-Fokus / Sparsam',
  'Resteverwertung',
  'Frühstück & Brunch',
  'Gäste & Wochenende',
  'Saisonale Frischküche',
  'Herzhaft Backen',
  'Süße Hauptgerichte / Pfannkuchen',
  'Kalt / No-Cook',
];

export const DIETARY_TAG_OPTIONS: readonly string[] = [
  'Vegetarisch',
  'Vegan',
  'High-Protein',
  'Low-Carb',
  'Laktosefrei',
  'Glutenfrei',
  'Nussfrei',
  'Erdnussfrei',
  'Sojafrei',
  'Eifrei',
  'Sesamfrei',
  'Fisch- & Meeresfrüchtefrei',
  'Schweinefleischfrei / Halal',
  'Alkoholfrei',
  'Ohne Koriander',
  'Histaminarm',
  'Fruktosearm',
  'Zuckerarm',
  'Salzarm',
  'Ballaststoffreich',
  'Kalorienbewusst',
];

export const MILK_FAVORITE_OPTIONS: readonly string[] = [
  'Vollmilch 3,5 %',
  'Fettarme Milch 1,5 %',
  'H-Milch',
  'Laktosefreie Milch',
  'Hafermilch Barista',
  'Hafermilch ungesüßt',
  'Sojamilch',
  'Mandelmilch',
  'Buttermilch / Kefir',
];

export const CHEESE_FAVORITE_OPTIONS: readonly string[] = [
  'Parmesan / Grana Padano',
  'Pecorino',
  'Mozzarella / Burrata',
  'Gouda jung / mittelalt',
  'Emmentaler / Bergkäse',
  'Feta / Hirtenkäse',
  'Cheddar',
  'Frischkäse Natur / Kräuter',
  'Halloumi',
  'Ricotta / Mascarpone',
  'Ziegenkäse',
  'Hüttenkäse',
];

export const OCCASION_CONTEXT_OPTIONS: readonly string[] = [
  'Nudelgerichte',
  'Kaffee & Porridge',
  'Salate & Bowls',
  'Frühstück & Rührei',
  'Pfannengerichte',
  'Überbacken & Ofen',
  'Brote & Toasts',
  'Suppen & Eintöpfe',
  'Gäste & Wochenende',
  'Abends & Snack',
];

export const OCCASION_RULE_PRESETS: ReadonlyArray<Omit<OccasionPreferenceRule, 'id' | 'enabled'>> = [
  { product: 'Parmesan / Grana Padano', occasion: 'Nudelgerichte', category: 'Käse' },
  { product: 'Hafermilch Barista', occasion: 'Kaffee & Porridge', category: 'Milch' },
  { product: 'Mozzarella / Burrata', occasion: 'Überbacken & Ofen', category: 'Käse' },
  { product: 'Gourmetschinken', occasion: 'Frühstück & Rührei', category: 'Aufschnitt' },
  { product: 'Avocado', occasion: 'Salate & Bowls', category: 'Frisches' },
  { product: 'Feta / Hirtenkäse', occasion: 'Salate & Bowls', category: 'Käse' },
  { product: 'Cheddar', occasion: 'Brote & Toasts', category: 'Käse' },
  { product: 'Chiliöl', occasion: 'Pfannengerichte', category: 'Aromen' },
];

export const NUTRITION_FOCUS_OPTIONS: Array<{ value: NutritionFocus; label: string; hint: string }> = [
  { value: 'balanced', label: 'Ausgewogen & abwechslungsreich', hint: 'Gleicher Mix aus Protein, Gemüse und Sättigung' },
  { value: 'high_protein', label: 'Proteinreich / Sättigend', hint: 'Priorisiert Eier, Quark, Tofu, Fisch, Schinken & Hülsenfrüchte' },
  { value: 'veggie_rich', label: 'Gemüse- & Ballaststofffokus', hint: 'Viele Salate, Pilze, Spinat & frisches Gemüse' },
  { value: 'low_carb', label: 'Leicht & Low-Carb-betont', hint: 'Weniger schwere Beilagen, mehr Salate, Bowls & Pfannen' },
  { value: 'budget_comfort', label: 'Günstige Alltagsküche', hint: 'Maximale Preis-Leistung mit Vorratsklassikern' },
];

export const DISHWASHING_TOLERANCE_OPTIONS: Array<{ value: DishwashingTolerance; label: string }> = [
  { value: 'low_effort', label: 'Wenig Abwasch (One-Pot / Pfanne / Blech)' },
  { value: 'balanced', label: 'Ausgewogen (Alltag & Wochenende)' },
  { value: 'any', label: 'Egal — Hauptsache lecker' },
];

export const MORNING_HABIT_OPTIONS: Array<{ value: MorningHabit; label: string }> = [
  { value: 'quick_sweet', label: 'Schnell & leicht (Toast, Quark, Obst)' },
  { value: 'savory_protein', label: 'Herzhaft & proteinreich (Rührei, Schinken, Avocado)' },
  { value: 'porridge_oats', label: 'Porridge & Haferflocken mit Lieblingsmilch' },
  { value: 'coffee_only', label: 'Minimal / Fokus auf Hauptmahlzeiten' },
];

export const PLAN_SCENARIO_META: ReadonlyArray<{
  key: PlanScenarioKey;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    key: 'balanced_pantry',
    label: 'Ausgewogen & Vorrat',
    shortLabel: 'Ausgewogen',
    description: 'Nutzt zuerst Vorräte & Angebote bei ausgeglichener Nährstoff-Balance.',
  },
  {
    key: 'empty_fridge',
    label: 'Kühlschrank leer kochen',
    shortLabel: 'Kühlschrank leer',
    description: 'Rettet bevorzugt frische, offene & bald ablaufende Vorräte vor neuen Einkäufen.',
  },
  {
    key: 'strict_budget',
    label: 'Strikte Budget-Woche',
    shortLabel: 'Striktes Budget',
    description: 'Hält das Wochenbudget hart ein und tauscht teure Gerichte automatisch gegen 0-€-/Angebotsküche.',
  },
  {
    key: 'batch_focus',
    label: 'Fokus & Vorkochen',
    shortLabel: 'Batch & Fokus',
    description: 'Kocht größere Portionen und plant Reste automatisch am nächsten Mittag mit ein.',
  },
  {
    key: 'high_protein',
    label: 'High-Protein Alltag',
    shortLabel: 'High-Protein',
    description: 'Setzt auf eiweißreiche Pfannen, Bowls, Eier, Schinken, Tofu und Quark.',
  },
  {
    key: 'guests_weekend',
    label: 'Gäste & Wochenende',
    shortLabel: 'Gäste / WE',
    description: 'Berücksichtigt mehr Kochzeit, gemeinsame Blech-/Pasta-Gerichte und mehr Portionen.',
  },
];

export const PREFERRED_FOOD_GROUPS: readonly CatalogGroup[] = [
  {
    id: 'dairy_milk',
    label: 'Milch, Drinks & Milchprodukte',
    items: [
      'Vollmilch 3,5 %',
      'Fettarme Milch 1,5 %',
      'H-Milch',
      'Laktosefreie Milch',
      'Hafermilch Barista',
      'Hafermilch ungesüßt',
      'Sojamilch',
      'Mandelmilch',
      'Joghurt Natur / Griechischer Joghurt',
      'Quark / Skyr',
      'Sahne / Kochsahne',
      'Schmand / Crème fraîche',
      'Butter / Margarine',
    ],
  },
  {
    id: 'cheeses',
    label: 'Käse & Überbackenes',
    items: [
      'Parmesan / Grana Padano',
      'Pecorino',
      'Mozzarella / Burrata',
      'Gouda jung / mittelalt',
      'Emmentaler / Bergkäse',
      'Feta / Hirtenkäse',
      'Cheddar',
      'Frischkäse Natur / Kräuter',
      'Halloumi',
      'Ricotta / Mascarpone',
      'Ziegenkäse',
      'Hüttenkäse',
    ],
  },
  {
    id: 'proteins',
    label: 'Proteine, Fleisch, Fisch & Hülsenfrüchte',
    items: [
      'Eier',
      'Gourmetschinken',
      'Rohschinken / Prosciutto',
      'Putenbrust / Hähnchen',
      'Bacon / Speck',
      'Rind / Hackfleisch',
      'Lachs',
      'Thunfisch',
      'Garnelen',
      'Tofu',
      'Räuchertofu',
      'Seidentofu',
      'Tempeh',
      'Linsen',
      'Kichererbsen',
      'Bohnen',
      'Edamame',
    ],
  },
  {
    id: 'veggies',
    label: 'Salate, Frisches, Gemüse & Pilze',
    items: [
      'Avocado',
      'Romana-Salatherzen',
      'Rucola / Feldsalat',
      'Eisberg- / Kopfsalat',
      'Champignons',
      'Shiitake / Enoki',
      'Babyspinat',
      'Pak Choi',
      'Brokkoli',
      'Blumenkohl',
      'Paprika',
      'Karotten',
      'Zucchini',
      'Aubergine',
      'Gurke',
      'Tomaten',
      'Frühlingszwiebeln',
      'Lauch / Zwiebeln',
      'Kohl / Kimchi',
      'Erbsen / Mais',
    ],
  },
  {
    id: 'carbs',
    label: 'Reis, Nudeln, Brot & Sättigung',
    items: [
      'Spaghetti / Pasta',
      'Gnocchi',
      'Jasminreis',
      'Basmatireis',
      'Klebreis / Sushireis',
      'Ramen-Nudeln',
      'Udon-Nudeln',
      'Reisnudeln',
      'Glasnudeln',
      'Kartoffeln',
      'Süßkartoffeln',
      'Bauernbrot / Sauerteig',
      'Toast / Vollkorntoast',
      'Ciabatta / Baguette',
      'Wraps / Tortillas',
      'Haferflocken',
      'Couscous / Bulgur',
    ],
  },
  {
    id: 'aromatics',
    label: 'Aromen, Öle, Kräuter & Saucen',
    items: [
      'Knoblauch',
      'Ingwer',
      'Basilikum / Petersilie',
      'Schnittlauch / Dill',
      'Koriander',
      'Olivenöl',
      'Balsamico / Essig',
      'Chiliöl',
      'Sojasauce',
      'Misopaste',
      'Sesamöl',
      'Gochujang',
      'Currypaste',
      'Kokosmilch',
      'Erdnussbutter',
      'Tahini',
      'Reisessig',
      'Sriracha',
      'Limette / Zitrone',
      'Senf / Honig',
      'Pesto / Tomatenmark',
    ],
  },
];

export const SPICE_LEVEL_OPTIONS: Array<{ value: SpiceLevel; label: string }> = [
  { value: 'mild', label: 'Mild' },
  { value: 'mittel', label: 'Mittelwürzig' },
  { value: 'scharf', label: 'Scharf' },
  { value: 'sehr scharf', label: 'Sehr scharf' },
];

export const SKILL_LEVEL_OPTIONS: Array<{ value: SkillLevel; label: string }> = [
  { value: 'einsteiger', label: 'Einsteiger (sehr einfach)' },
  { value: 'alltag', label: 'Alltagskoch' },
  { value: 'fortgeschritten', label: 'Fortgeschritten' },
  { value: 'experimentell', label: 'Experimentierfreudig' },
];

export const DISPLAY_PRESETS: Record<DisplayDensity, DisplayPreferences> = {
  minimal: {
    density: 'minimal',
    inventory: {
      showCategory: false,
      showPackaging: false,
      showExpiry: true,
      showStockBreakdown: true,
      showTotalWeight: false,
      showLocation: false,
      showStore: false,
      showPrice: false,
      showTags: false,
      showNotes: false,
      showAddedAt: false,
    },
    offers: {
      showPhoto: false,
      showUnitPrice: true,
      showPackaging: false,
      showCategory: false,
      showDiscount: true,
      showValidity: false,
      showSaleLabel: false,
    },
    cooking: {
      showSummary: true,
      showIngredients: false,
      showEquipmentNote: false,
      showTags: false,
      showCost: true,
      showSource: false,
    },
    planner: {
      showPantryItems: false,
      showBuyItems: true,
      showCost: true,
      showPrepTime: true,
      showStoreHint: true,
      showShoppingPhotos: false,
      showShoppingCategory: false,
      showShoppingPrice: true,
      showShoppingNote: false,
    },
    budget: {
      showWeeklyPace: true,
      showDailyPace: false,
      showCategory: true,
      showNote: false,
      showProgressBar: true,
    },
    inbox: {
      showCategory: false,
      showPackaging: false,
      showPrice: true,
      showOpenedFlag: true,
    },
  },
  standard: {
    density: 'standard',
    inventory: {
      showCategory: true,
      showPackaging: true,
      showExpiry: true,
      showStockBreakdown: true,
      showTotalWeight: true,
      showLocation: false,
      showStore: false,
      showPrice: false,
      showTags: true,
      showNotes: false,
      showAddedAt: false,
    },
    offers: {
      showPhoto: true,
      showUnitPrice: true,
      showPackaging: false,
      showCategory: true,
      showDiscount: true,
      showValidity: true,
      showSaleLabel: true,
    },
    cooking: {
      showSummary: true,
      showIngredients: true,
      showEquipmentNote: false,
      showTags: true,
      showCost: true,
      showSource: true,
    },
    planner: {
      showPantryItems: true,
      showBuyItems: true,
      showCost: true,
      showPrepTime: true,
      showStoreHint: true,
      showShoppingPhotos: true,
      showShoppingCategory: false,
      showShoppingPrice: true,
      showShoppingNote: true,
    },
    budget: {
      showWeeklyPace: true,
      showDailyPace: false,
      showCategory: true,
      showNote: true,
      showProgressBar: true,
    },
    inbox: {
      showCategory: true,
      showPackaging: false,
      showPrice: true,
      showOpenedFlag: true,
    },
  },
  detailed: {
    density: 'detailed',
    inventory: {
      showCategory: true,
      showPackaging: true,
      showExpiry: true,
      showStockBreakdown: true,
      showTotalWeight: true,
      showLocation: true,
      showStore: true,
      showPrice: true,
      showTags: true,
      showNotes: true,
      showAddedAt: true,
    },
    offers: {
      showPhoto: true,
      showUnitPrice: true,
      showPackaging: true,
      showCategory: true,
      showDiscount: true,
      showValidity: true,
      showSaleLabel: true,
    },
    cooking: {
      showSummary: true,
      showIngredients: true,
      showEquipmentNote: true,
      showTags: true,
      showCost: true,
      showSource: true,
    },
    planner: {
      showPantryItems: true,
      showBuyItems: true,
      showCost: true,
      showPrepTime: true,
      showStoreHint: true,
      showShoppingPhotos: true,
      showShoppingCategory: true,
      showShoppingPrice: true,
      showShoppingNote: true,
    },
    budget: {
      showWeeklyPace: true,
      showDailyPace: true,
      showCategory: true,
      showNote: true,
      showProgressBar: true,
    },
    inbox: {
      showCategory: true,
      showPackaging: true,
      showPrice: true,
      showOpenedFlag: true,
    },
  },
};

export const DEFAULT_DISPLAY_PREFERENCES: DisplayPreferences = DISPLAY_PRESETS.standard;

export function mergeDisplayPreferences(raw?: Partial<DisplayPreferences>): DisplayPreferences {
  const base = DEFAULT_DISPLAY_PREFERENCES;
  if (!raw) return base;
  return {
    density: raw.density ?? base.density,
    inventory: { ...base.inventory, ...(raw.inventory ?? {}) },
    offers: { ...base.offers, ...(raw.offers ?? {}) },
    cooking: { ...base.cooking, ...(raw.cooking ?? {}) },
    planner: { ...base.planner, ...(raw.planner ?? {}) },
    budget: { ...base.budget, ...(raw.budget ?? {}) },
    inbox: { ...base.inbox, ...(raw.inbox ?? {}) },
  };
}

export const DISPLAY_FIELD_LABELS: {
  [K in Exclude<keyof DisplayPreferences, 'density'>]: Array<{
    key: keyof DisplayPreferences[K];
    label: string;
  }>;
} = {
  inventory: [
    { key: 'showStockBreakdown', label: 'Offen / Ungeöffnet-Status' },
    { key: 'showTotalWeight', label: 'Gesamtmenge (z. B. 1,22 kg)' },
    { key: 'showExpiry', label: 'Haltbarkeit / MHD' },
    { key: 'showCategory', label: 'Kategorie' },
    { key: 'showPackaging', label: 'Verpackungsart' },
    { key: 'showLocation', label: 'Lagerort' },
    { key: 'showStore', label: 'Markt / Quelle' },
    { key: 'showPrice', label: 'Preis (€)' },
    { key: 'showTags', label: 'Tags' },
    { key: 'showNotes', label: 'Notiz' },
    { key: 'showAddedAt', label: 'Hinzugefügt am' },
  ],
  offers: [
    { key: 'showPhoto', label: 'Produktfoto' },
    { key: 'showUnitPrice', label: 'Grundpreis (€/kg, €/l …)' },
    { key: 'showDiscount', label: 'Rabatt & Streichpreis' },
    { key: 'showSaleLabel', label: 'Aktions-Hinweis' },
    { key: 'showCategory', label: 'Kategorie' },
    { key: 'showPackaging', label: 'Verpackung' },
    { key: 'showValidity', label: 'Gültig bis' },
  ],
  cooking: [
    { key: 'showSummary', label: 'Kurzbeschreibung' },
    { key: 'showIngredients', label: 'Zutatenliste' },
    { key: 'showTags', label: 'Stil-, Schärfe- & Zeit-Hinweise' },
    { key: 'showCost', label: 'Zusatzkosten (€)' },
    { key: 'showEquipmentNote', label: 'Geräte-Hinweis' },
    { key: 'showSource', label: 'Quellen-Link' },
  ],
  planner: [
    { key: 'showPrepTime', label: 'Zubereitungszeit' },
    { key: 'showStoreHint', label: 'Markt-Hinweis (Plan)' },
    { key: 'showCost', label: 'Geschätzte Kosten' },
    { key: 'showPantryItems', label: 'Zutaten aus Vorrat' },
    { key: 'showBuyItems', label: 'Einkaufs-Zutaten' },
    { key: 'showShoppingPhotos', label: 'Fotos in Einkaufsliste' },
    { key: 'showShoppingPrice', label: 'Preise in Einkaufsliste' },
    { key: 'showShoppingCategory', label: 'Kategorie in Einkaufsliste' },
    { key: 'showShoppingNote', label: 'Notizen in Einkaufsliste' },
  ],
  budget: [
    { key: 'showProgressBar', label: 'Fortschrittsbalken' },
    { key: 'showWeeklyPace', label: 'Wochenziel (€/Wo.)' },
    { key: 'showDailyPace', label: 'Tagesziel (€/Tag)' },
    { key: 'showCategory', label: 'Kategorie pro Ausgabe' },
    { key: 'showNote', label: 'Notiz pro Ausgabe' },
  ],
  inbox: [
    { key: 'showCategory', label: 'Kategorie' },
    { key: 'showPackaging', label: 'Verpackungsart' },
    { key: 'showPrice', label: 'Preis (€)' },
    { key: 'showOpenedFlag', label: 'Hinweis „angebrochen“' },
  ],
};

export interface StapleGroupMeta {
  id: StapleGroup;
  label: string;
  shortLabel: string;
  hint: string;
}

export const STAPLE_GROUP_META: readonly StapleGroupMeta[] = [
  {
    id: 'kueche',
    label: 'Küche & Vorrat',
    shortLabel: 'Küche',
    hint: 'Grundzutaten, Öle, Trockenvorräte & Getränke für den Alltag',
  },
  {
    id: 'haarpflege_bad',
    label: 'Haarpflege & Bad',
    shortLabel: 'Haare & Bad',
    hint: 'Shampoo, Spülung, Haarstyling, Duschgel, Zahnpasta, Deo & Pflege',
  },
  {
    id: 'reinigung_papier',
    label: 'Papier, Wäsche & Reinigung',
    shortLabel: 'Haushalt & Papier',
    hint: 'Toilettenpapier, Küchenrolle, Waschmittel, Tabs, Spüli & Müllbeutel',
  },
  {
    id: 'sonstiges',
    label: 'Sonstiges & Eigene',
    shortLabel: 'Sonstiges',
    hint: 'Individuelle Alltagshelfer, Technik-Verbrauch oder Hobby-Bedarf',
  },
];

export interface ModularNecessityTemplate {
  key: string;
  name: string;
  defaultAmount: string;
  minQuantity: number;
  category: InventoryCategory;
  group: StapleGroup;
  preferredStore: string;
  buyStrategy: StapleBuyStrategy;
  preferredVariant?: string;
}

export interface ModularNecessityModule {
  id: string;
  title: string;
  subtitle: string;
  group: StapleGroup;
  items: readonly ModularNecessityTemplate[];
}

export const MODULAR_NECESSITY_MODULES: readonly ModularNecessityModule[] = [
  {
    id: 'mod_papier_hygiene',
    title: 'Papier & Bad-Basis',
    subtitle: 'Wichtige Papierwaren & Alltags-Hygiene',
    group: 'reinigung_papier',
    items: [
      {
        key: 'tp',
        name: 'Toilettenpapier',
        defaultAmount: '10 Rollen',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'dm',
        buyStrategy: 'always_when_low',
        preferredVariant: '3-lagig / 4-lagig',
      },
      {
        key: 'kuechenrolle',
        name: 'Küchenrolle',
        defaultAmount: '4 Rollen',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'Aldi Süd',
        buyStrategy: 'only_offer',
      },
      {
        key: 'taschentuecher',
        name: 'Taschentücher',
        defaultAmount: '1 Box / Pack',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'wattepads',
        name: 'Wattepads',
        defaultAmount: '140 Stk.',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
    ],
  },
  {
    id: 'mod_haarpflege_bad',
    title: 'Haarpflege & Körperpflege',
    subtitle: 'Shampoo, Styling, Duschgel & persönliche Favoriten',
    group: 'haarpflege_bad',
    items: [
      {
        key: 'shampoo',
        name: 'Shampoo',
        defaultAmount: '300 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'conditioner',
        name: 'Haarspülung / Conditioner',
        defaultAmount: '250 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'haarstyling',
        name: 'Haargel / Haarwachs',
        defaultAmount: '150 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'haarkur',
        name: 'Haarkur / Haaröl',
        defaultAmount: '150 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'duschgel',
        name: 'Duschgel',
        defaultAmount: '300 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'deo',
        name: 'Deo / Deodorant',
        defaultAmount: '150 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'always_when_low',
      },
      {
        key: 'zahnpasta',
        name: 'Zahnpasta',
        defaultAmount: '75 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'always_when_low',
      },
      {
        key: 'handseife',
        name: 'Handseife',
        defaultAmount: '500 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'haarpflege_bad',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
    ],
  },
  {
    id: 'mod_waschen_putzen',
    title: 'Waschen, Spülen & Haushalt',
    subtitle: 'Sauberkeit, Spülmaschine, Wäsche & Beutel',
    group: 'reinigung_papier',
    items: [
      {
        key: 'waschmittel',
        name: 'Waschmittel',
        defaultAmount: '20 WL',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'spueltabs',
        name: 'Spülmaschinentabs',
        defaultAmount: '40 Tabs',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'spuelmittel',
        name: 'Spülmittel',
        defaultAmount: '500 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'dm',
        buyStrategy: 'always_when_low',
      },
      {
        key: 'muellbeutel',
        name: 'Müllbeutel',
        defaultAmount: '1 Rolle',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'Aldi Süd',
        buyStrategy: 'always_when_low',
      },
      {
        key: 'reiniger',
        name: 'Allzweckreiniger',
        defaultAmount: '750 ml',
        minQuantity: 1,
        category: 'Haushalt & Drogerie',
        group: 'reinigung_papier',
        preferredStore: 'dm',
        buyStrategy: 'only_offer',
      },
      {
        key: 'backpapier',
        name: 'Backpapier',
        defaultAmount: '1 Rolle / 30 Bogen',
        minQuantity: 1,
        category: 'Küche & Non-Food',
        group: 'reinigung_papier',
        preferredStore: 'Aldi Süd',
        buyStrategy: 'only_offer',
      },
    ],
  },
  {
    id: 'mod_kueche_basics',
    title: 'Küche & Getränke-Basics',
    subtitle: 'Beliebte Grundvorräte für Vorratsschrank & Morgenroutine',
    group: 'kueche',
    items: [
      {
        key: 'olivenoel',
        name: 'Olivenöl',
        defaultAmount: '500 ml',
        minQuantity: 1,
        category: 'Trocken & Konserven',
        group: 'kueche',
        preferredStore: 'Aldi Süd',
        buyStrategy: 'only_offer',
      },
      {
        key: 'kaffee',
        name: 'Kaffee / Bohnen',
        defaultAmount: '500 g',
        minQuantity: 1,
        category: 'Getränke',
        group: 'kueche',
        preferredStore: 'Rewe',
        buyStrategy: 'only_offer',
      },
      {
        key: 'haferflocken',
        name: 'Haferflocken',
        defaultAmount: '500 g',
        minQuantity: 1,
        category: 'Trocken & Konserven',
        group: 'kueche',
        preferredStore: 'Aldi Süd',
        buyStrategy: 'only_offer',
      },
      {
        key: 'zwiebeln',
        name: 'Zwiebeln',
        defaultAmount: '1 kg',
        minQuantity: 1,
        category: 'Frisch & Gemüse',
        group: 'kueche',
        preferredStore: 'Penny',
        buyStrategy: 'always_when_low',
      },
      {
        key: 'reis',
        name: 'Jasminreis / Basmati',
        defaultAmount: '1 kg',
        minQuantity: 1,
        category: 'Trocken & Konserven',
        group: 'kueche',
        preferredStore: 'Go Asia',
        buyStrategy: 'only_offer',
      },
    ],
  },
];

const HAIR_BATH_RE =
  /(shampoo|spülung|conditioner|haargel|haarwachs|haarspray|haarkur|haaröl|haarfarbe|trockenshampoo|bürste|kamm|duschgel|duschbad|seife|handseife|zahnpasta|zahncreme|zahnbürste|mundspülung|deo|deodorant|creme|lotion|rasier|bart|pflege|balea|alverde|head.*shoulders|pantene|garnier|schwarzkopf|nivea)/i;

const CLEAN_PAPER_RE =
  /(toilettenpapier|klopapier|küchenrolle|küchentücher|zewa|taschentücher|wattepads|wattestäbchen|feuchttücher|waschmittel|weichspüler|spülmaschinen|spültabs|spülmittel|reiniger|putzmittel|entkalker|müllbeutel|mülltüten|gefrierbeutel|backpapier|alufolie|frischhaltefolie|schwamm|lappen|batterie)/i;

export function inferStapleGroup(
  name: string,
  category?: InventoryCategory,
  explicit?: StapleGroup
): StapleGroup {
  if (explicit) return explicit;
  const low = name.toLowerCase();
  if (HAIR_BATH_RE.test(low)) return 'haarpflege_bad';
  if (CLEAN_PAPER_RE.test(low)) return 'reinigung_papier';
  if (category === 'Haushalt & Drogerie') return 'haarpflege_bad';
  if (category === 'Küche & Non-Food') return 'reinigung_papier';
  return 'kueche';
}

export function inferDefaultBuyStrategy(
  group: StapleGroup,
  explicit?: StapleBuyStrategy
): StapleBuyStrategy {
  if (explicit) return explicit;
  if (group === 'reinigung_papier' || group === 'haarpflege_bad') return 'only_offer';
  return 'only_offer';
}

export function mapOfferCategoryToInventoryCategory(
  offerCategory?: OfferCategory,
  productName = ''
): InventoryCategory {
  if (offerCategory === 'Drogerie & Pflege') return 'Haushalt & Drogerie';
  if (offerCategory === 'Haushalt & Reinigung') {
    const g = inferStapleGroup(productName);
    return g === 'haarpflege_bad' ? 'Haushalt & Drogerie' : 'Küche & Non-Food';
  }
  if (offerCategory === 'Küche & Wohnen') return 'Küche & Non-Food';
  if (offerCategory === 'Snacks & Getränke') return 'Snacks & Süßes';
  const inferred = inferStapleGroup(productName);
  if (inferred === 'haarpflege_bad') return 'Haushalt & Drogerie';
  if (inferred === 'reinigung_papier') return 'Küche & Non-Food';
  return 'Trocken & Konserven';
}

