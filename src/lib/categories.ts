import type { InventoryCategory, OfferCategory } from './types';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeClassifyText(text: string): string {
  return (text || '')
    .replace(/\u00ad/g, '') // Soft hyphens (z. B. "Lamm\u00ad-Medaillons")
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Kompiliert ein wortgrenzensensitives deutsches Suchmuster.
 * - Standardbegriff: exakte Wort-/Phrasengrenzen (`wein` trifft weder `schweinefilet` noch `weintrauben`).
 * - `~begriff`: erlaubt links zusammengesetzte deutsche Komposita (`~waschmittel` -> `colorwaschmittel`).
 * - `begriff~`: erlaubt rechts zusammengesetzte Komposita (`duschgel~` -> `duschgel-set`).
 */
export function buildBoundaryRegex(specs: readonly string[]): RegExp {
  const parts = specs
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((spec) => {
      const leftOpen = spec.startsWith('~');
      const rightOpen = spec.endsWith('~');
      const core = spec.replace(/^~+|~+$/g, '');
      const escaped = escapeRegex(core).replace(/\\ /g, '[\\s-]+');
      const prefix = leftOpen ? '[a-zäöüß0-9-]*' : '';
      const suffix = rightOpen ? '[a-zäöüß0-9-]*' : '';
      return `${prefix}${escaped}${suffix}`;
    });
  return new RegExp(`(?:^|[^a-zäöüß0-9])(?:${parts.join('|')})(?=$|[^a-zäöüß0-9])`, 'i');
}

// ---------------------------------------------------------------------------
// 1. Tierbedarf & Kulinarische-Kräuter-Guards (höchste Konflikt-Priorität)
// ---------------------------------------------------------------------------

// Tiernahrung & Tierzubehör VOR Fleisch-/Fisch-/Gourmet-Regeln prüfen!
// (z. B. "Vitakraft Bonas Kaustangen mit Huhn oder Filets Streifen mit Entenbrust",
//  "Max & Mila's World Gourmet Getrocknete Filets", "Sheba Katzennahrung")
export const PET_SUPPLIES_RE = buildBoundaryRegex([
  'katzenfutter',
  'katzennahrung',
  'katzennassfutter',
  'katzen nassfutter',
  'katzentrockenfutter',
  'katzentrockennahrung',
  'katzenstreu',
  'katzensnack',
  'katzensnacks',
  'katzenleckerli',
  'hundefutter',
  'hundenahrung',
  'hundenassfutter',
  'hunde nassfutter',
  'hundetrockenfutter',
  'hundetrockennahrung',
  'hundesnack',
  'hundesnacks',
  'hundekotbeutel',
  'hundehalsband',
  'hundeleine',
  'hundebett',
  'hundespielzeug',
  'katzenspielzeug',
  'tiernahrung',
  'tierfutter',
  'vogelfutter',
  'meisenknödel',
  'nagerfutter',
  'alleinfuttermittel',
  'ergänzungsfuttermittel',
  'kratzbaum',
  'kaustangen',
  'kauknochen',
  'knuspertaschen',
  'schleckerli',
  'leckerli',
  'leckerlies',
  'sheba',
  'whiskas',
  'purina',
  'purina one',
  'purina felix',
  'felix katze~',
  'felix katzennassfutter',
  'felix so gut wie es aussieht',
  'felix doppelt lecker',
  'felix in gelee',
  'felix in soße',
  'felix knackits',
  'felix crispies',
  'felix soup',
  'felix sensations',
  'cachet',
  'romeo',
  'dokas',
  'saftige brocken',
  'multifit',
  'dreamies',
  'pedigree',
  'vitakraft',
  'gourmet gold',
  'gourmet perle',
  'winston katze',
  'winston katzen',
  'winston hund',
  "max & mila",
  "max & mila's world",
  'kitekat',
  'cesar',
  'frolic',
  'chappi',
  'brekkies',
  'animonda',
  'perfect fit',
  'dein bestes',
  'royal canin',
  'josera',
  'bozita',
  'miamor',
  'schmusy',
]);

// Kulinarische Küchenkräuter: dürfen durch KaufDA/Marktguru-"Garten"/"Pflanzen"-Tags
// NIEMALS in "Technik, Freizeit & Sonstiges" verschoben werden (außer Saatgut/Dünger/Erde).
export const CULINARY_HERB_RE = buildBoundaryRegex([
  'petersilie',
  'schnittlauch',
  'basilikum',
  'koriander',
  'dill',
  'minze',
  'pfefferminze',
  'rosmarin',
  'thymian',
  'oregano',
  'salbei',
  'majoran',
  'bärlauch',
  'estragon',
  'kerbel',
  'liebstöckel',
  'zitronenmelisse',
  'kresse',
  'gartenkresse',
  'brunnenkresse',
  'küchenkräuter',
  'kräutertopf',
  'kräuterbund',
  'lorbeerblätter',
  'lorbeer',
  'suppengrün',
  'bio kräuter',
  'frische kräuter',
  'italienische kräuter',
  'festtagskräuter',
  'gewürzkräuter',
  'kräutermischung',
  'kräuter-trio',
]);

const GARDEN_SUBSTRATE_GUARD_RE = buildBoundaryRegex([
  'saatgut',
  'samenset',
  'blumenkasten',
  'blumenerde',
  'pflanzerde',
  'kräutererde',
  'anzuchterde',
  'dünger',
  'flüssigdünger',
]);

// Zierpflanzen & Floristik (Technik, Freizeit & Sonstiges — NICHT Kochen)
export const ORNAMENTAL_PLANTS_RE = buildBoundaryRegex([
  'weihnachtsstern',
  'princettia',
  'weihnachtskaktus',
  'schmetterlingsorchidee',
  'orchidee',
  'phalaenopsis',
  'christrose',
  'amaryllis',
  'hyazinthe',
  'hyazinthen',
  'flamingoblume',
  'anthurie',
  'alpenveilchen',
  'cyclamen',
  'kalanchoe',
  'picea',
  'picea-bäumchen',
  'zuckerhutfichte',
  'nordmanntanne',
  'topftanne',
  'weihnachtsbaum',
  'christbaum',
  'adventskranz',
  'türkranz',
  'blumenstrauß',
  'rosenstrauß',
  'tulpenstrauß',
  'schnittblumen',
  'blumenzwiebeln',
  'blumenerde',
  'pflanzerde',
  'blumentopf',
  'pflanztopf',
  'blumenkasten',
  'zimmerpflanze',
  'topfpflanze',
  'grünpflanze',
  'pflanze',
  'pflanzen',
  'sukkulente',
  'kakteen',
  'kaktus',
  'rasensamen',
  'rasendünger',
  'gartendünger',
  'dünger',
  'gießkanne',
  'gartenschlauch',
  'gartenschere',
]);

const KAKTUSFEIGE_GUARD_RE = buildBoundaryRegex(['kaktusfeige', 'kaktusfeigen']);

// ---------------------------------------------------------------------------
// 2. Eindeutige Non-Food-Regeln (strikt getrennt, ohne generische Substring-Treffer)
// ---------------------------------------------------------------------------

export const HOUSEHOLD_CLEANING_RE = buildBoundaryRegex([
  'waschmittel',
  'vollwaschmittel',
  'colorwaschmittel',
  'feinwaschmittel',
  'wollwaschmittel',
  'sportwaschmittel',
  '~waschmittel',
  'waschkapseln',
  'waschcaps',
  '~megaperls',
  'megaperls',
  'weichspüler',
  '~weichspüler',
  'wäscheduft',
  'wäscheparfüm',
  '~wäscheparfüm',
  'fleckensalz',
  'fleckenentferner',
  'wäschebleiche',
  'farbfangtücher',
  'schmutzfangtücher',
  'fangtücher',
  'gallseife',
  'spülmaschinentabs',
  'spülmaschinencaps',
  'geschirrspültabs',
  'geschirrspülcaps',
  'spültabs',
  'spülmaschinenpulver',
  'spülmaschinengel',
  'spülmaschinensalz',
  'maschinenpfleger',
  'spülmittel',
  'handspülmittel',
  'klarspüler',
  'allzweckreiniger',
  'badreiniger',
  'wc-reiniger',
  'wc reiniger',
  'wc-stein',
  'wc-gel',
  'wc frisch',
  'wc-frisch',
  'duftspüler',
  '~duftspüler',
  'kraft-aktiv-duftspüler',
  'glasreiniger',
  'bodenreiniger',
  'holzreiniger',
  'hygienereiniger',
  'backofenreiniger',
  'edelstahlreiniger',
  'kühlschrankreiniger',
  '~reiniger',
  'fettlöser',
  'putzmittel',
  'entkalker',
  'scheuermilch',
  'rohrreiniger',
  'abflussreiniger',
  'schimmelentferner',
  'möbelpolitur',
  'desinfektionsmittel',
  'desinfektionsspray',
  'geruchsabsorber',
  'toilettenpapier',
  'klopapier',
  'küchenrolle',
  'küchentücher',
  'zewa',
  'taschentücher',
  'servietten',
  'müllbeutel',
  'mülltüten',
  'biomüllbeutel',
  'putzschwamm',
  'topfschwamm',
  'schwamm',
  'schwämme',
  'mikrofasertuch',
  'mikrofasertücher',
  'reinigungstücher',
  'bodenwischtücher',
  'wischtuch',
  'wischtücher',
  'putzlappen',
  'wischmopp',
  'staubmagnet',
  'swiffer',
  'besen',
  'kehrblech',
  'wäscheständer',
  'wäscheklammern',
  'staubsaugerbeutel',
  'raumerfrischer',
  'lufterfrischer',
  '~lufterfrischer',
  'raumduft',
  'raumspray',
  'duftstecker',
  'duftspray',
  'febreze',
  'airwick',
  'air wick',
  'glade',
  'persil',
  'ariel',
  'domol',
  'denkmit',
  'sagrotan',
  'meister proper',
  'cillit bang',
  'bref',
  'finish',
  'somat',
  'pril',
  'frosch',
  'lenor',
  'vernel',
  'kuschelweich',
  'softlan',
  'perwoll',
  'spee',
  'weißer riese',
  'coral',
  'tandil',
  'formil',
  'calgon',
  'dr. beckmann',
]);

// Küchenfolien, Backpapier, Gefrierbeutel & Filter: im Angebots-Tab unter "Haushalt & Reinigung",
// im Vorrat unter "Küche & Non-Food" (vgl. Modulkatalog).
export const KITCHEN_CONSUMABLES_RE = buildBoundaryRegex([
  'backpapier',
  'butterbrotpapier',
  'alufolie',
  'frischhaltefolie',
  'gefrierbeutel',
  'zip-beutel',
  'kaffeefilter',
  'filtertüten',
  'teefilter',
  'einweghandschuhe',
  'haushaltshandschuhe',
  'spießchen',
  'schaschlikspieße',
  'zahnstocher',
  'eiswürfelbeutel',
]);

export const DRUGSTORE_CARE_RE = buildBoundaryRegex([
  'shampoo',
  '~shampoo',
  'trockenshampoo',
  'haarspülung',
  'conditioner',
  'haarkur',
  'haarmaske',
  'haargel',
  'haarwachs',
  'haarspray',
  'haarschaum',
  'haaröl',
  'bartöl',
  'haarfarbe',
  'haartönung',
  'coloration',
  'ansatzset',
  'keratin color',
  'duschgel',
  '~duschgel',
  'duschbad',
  'duschcreme',
  'duschöl',
  'badesalz',
  'schaumbad',
  'badezusatz',
  'badeöl',
  'handseife',
  'flüssigseife',
  'stückseife',
  'cremeseife',
  'seife',
  'deo',
  'deodorant',
  'deo-roller',
  'deo-roll-on',
  'deo-spray',
  'bodyspray',
  'body spray',
  'antitranspirant',
  'bodylotion',
  'körperlotion',
  'körpermilch',
  'bodymilk',
  'handcreme',
  'fußcreme',
  'gesichtscreme',
  'tagescreme',
  'nachtcreme',
  'augencreme',
  'feuchtigkeitscreme',
  'körpercreme',
  'bodycreme',
  'sonnencreme',
  'sonnenmilch',
  'sonnenspray',
  'after sun',
  'hautcreme',
  'pflegecreme',
  'wundschutzcreme',
  'babycreme',
  'nivea creme',
  'körperöl',
  'massageöl',
  'babyöl',
  'teebaumöl',
  'reinigungsmilch',
  'abschminkmilch',
  'gesichtswasser',
  'mizellenwasser',
  'waschgel',
  'gesichtspeeling',
  'gesichtsmaske',
  'glow serum',
  'peptide glow serum',
  'hyaluron',
  'retinol',
  'lippenpflege',
  'lippenbalsam',
  'labello',
  'zahnpasta',
  'zahncreme',
  'zahnbürste',
  'aufsteckbürsten',
  'mundspülung',
  'listerine',
  'elmex',
  'aronal',
  'meridol',
  'sensodyne',
  'oral-b',
  'zahnseide',
  'interdentalbürsten',
  'haftcreme',
  'rasierer',
  'rasierklingen',
  'rasierschaum',
  'rasiergel',
  'rasiercreme',
  'aftershave',
  'epilierer',
  'windeln',
  'pampers',
  'feuchttücher',
  'kosmetiktücher',
  'abschminktücher',
  'wattepads',
  'wattestäbchen',
  'tampons',
  'binden',
  'damenbinden',
  'slipeinlagen',
  'kondome',
  'gleitgel',
  'actigel',
  'multi-gyn',
  'nagelpilz~',
  'fußpilz~',
  'fusspilz~',
  'kontaktlinsenlösung',
  'pflaster',
  'wundpflaster',
  'händedesinfektion',
  'desinfektionsgel',
  'parfüm',
  'eau de toilette',
  'eau de parfum',
  'duftset',
  'makeup',
  'make-up',
  'foundation',
  'concealer',
  'mascara',
  'wimperntusche',
  'eyeliner',
  'kajal',
  'lidschatten',
  'lippenstift',
  'lipgloss',
  'nagellack',
  'nagellackentferner',
  'nagelfeile',
  'pinzette',
  'nasenspray',
  'hustensaft',
  'halspastillen',
  'vitamintabletten',
  'brausetabletten',
  'nahrungsergänzung',
  'balea',
  'alverde',
  'isana',
  'schaebens',
  'ebelin',
  'nø cosmetics',
  'head & shoulders',
  'pantene',
  'gliss kur',
  'elvital',
  'syoss',
  'schauma',
  'nivea',
  'axe bodyspray',
  'kneipp',
  'tetesept',
  'sebamed',
  'garnier',
  'cien',
  'taft',
  'schwarzkopf',
  'bebe',
  'tangle teezer',
  'invisibobble',
  'cremedusche',
  'duschschaum',
  'haarschneider',
  'bartschneider',
  'g.bellini',
]);

// Küche & Wohnen (ohne nacktes "pfanne", "becher", "teekanne", "kissen", "decke", "mixer", "schale")
export const KITCHEN_HOME_RE = buildBoundaryRegex([
  'bratpfanne',
  'schmorpfanne',
  'grillpfanne',
  'wokpfanne',
  'servierpfanne',
  'crêpepfanne',
  'crepepfanne',
  'pfannenset',
  'pfannenwender',
  'kochtopf',
  'schnellkochtopf',
  'suppentopf',
  'stieltopf',
  'topfset',
  'bräter',
  'auflaufform',
  'springform',
  'kuchenform',
  'muffinform',
  'backform',
  'backblech',
  'schneidebrett',
  'küchenmesser',
  'kochmesser',
  'brotmesser',
  'hackmesser',
  'messerblock',
  'messerset',
  'küchenschere',
  'sparschäler',
  'käsereibe',
  'knoblauchpresse',
  'schneebesen',
  'schöpfkelle',
  'kochlöffel',
  'teigschaber',
  'nudelsieb',
  'küchensieb',
  'salatschleuder',
  'vorratsdose',
  'vorratsdosen',
  'frischhaltedose',
  'frischhaltedosen',
  'frischebox',
  'brotdose',
  'lunchbox',
  'trinkflasche',
  'thermoskanne',
  'isolierkanne',
  'kaffeetasse',
  'teetasse',
  'espressotasse',
  'tassen-set',
  'tassenset',
  'trinkbecher',
  'kaffeebecher',
  'thermobecher',
  'isolierbecher',
  'isolier-trinkbecher',
  'mixbecher',
  'messbecher',
  'zahnputzbecher',
  'trinkglas',
  'trinkgläser',
  'weinglas',
  'weingläser',
  'bierglas',
  'biergläser',
  'wasserglas',
  'wassergläser',
  'kaffeeglas',
  'kaffeegläser',
  'sektglas',
  'sektgläser',
  'longdrinkgläser',
  'gläserset',
  'suppenteller',
  'essteller',
  'speiseteller',
  'frühstücksteller',
  'kuchenteller',
  'tellerset',
  'geschirrset',
  'essgeschirr',
  'tafelservice',
  'kaffeeservice',
  'salatschüssel',
  'rührschüssel',
  'müslischüssel',
  'schüsselset',
  'dipschale',
  'dipschalen',
  'müslischale',
  'salatschale',
  'servierschale',
  'besteck',
  'besteckset',
  'kaffeekanne',
  'tee-ei',
  'eiswürfelform',
  'wasserfilter',
  'filterkartusche',
  'filterkartuschen',
  'brita',
  'maxtra',
  'sodastream',
  'co2-zylinder',
  'tauschzylinder',
  'wärmflasche',
  'wasserkocher',
  'toaster',
  'sandwichtoaster',
  'kontaktgrill',
  'waffeleisen',
  'reiskocher',
  'eierkocher',
  'stabmixer',
  'handmixer',
  'standmixer',
  'hochleistungsmixer',
  'multizerkleinerer',
  'zerkleinerer',
  'smoothie-maker',
  'küchenmaschine',
  'airfryer',
  'heißluftfritteuse',
  'fritteuse',
  'kaffeemaschine',
  'kaffeevollautomat',
  'siebträgermaschine',
  'kapselmaschine',
  'milchaufschäumer',
  'kaffeemühle',
  'mikrowelle',
  'vakuumierer',
  'küchenwaage',
  'bettwäsche',
  'spannbettlaken',
  'bettdecke',
  'kopfkissen',
  'kissenbezug',
  'dekokissen',
  'sofakissen',
  'zierkissen',
  'sitzkissen',
  'nackenkissen',
  'wohndecke',
  'fleecedecke',
  'kuscheldecke',
  'tagesdecke',
  'wolldecke',
  'gewichtsdecke',
  'handtuch',
  'handtücher',
  'duschtuch',
  'badetuch',
  'gästehandtuch',
  'geschirrtuch',
  'badematte',
  'fußmatte',
  'teppich',
  'vorhang',
  'gardine',
  'duftkerze',
  'duftkerzen',
  'stumpenkerze',
  'stumpenkerzen',
  'stabkerze',
  'stabkerzen',
  'kerze',
  'kerzen',
  'teelicht',
  'teelichter',
  'kerzenhalter',
  'tischdecke',
  'platzset',
  'bilderrahmen',
  'aufbewahrungsbox',
  'aufbewahrungskorb',
  'kleiderbügel',
]);

// Kontextuelle Pfannen-Prüfung (z. B. "Aluguss-Pfanne 28 cm", aber NICHT "Gemüsepfanne 450 g")
const BARE_PAN_WORD_RE = /(?:^|[^a-zäöüß0-9])pfanne(?:n)?(?=$|[^a-zäöüß0-9])/i;
const PAN_COOKWARE_HINT_RE =
  /(?:^|[^a-zäöüß0-9])(?:aluguss|edelstahl|gusseisen|induktion|antihaft|beschichtet|glasdeckel|stiel|cm|ø|tefal|wmf|fissler|zwilling|silit|berndes|schulte-ufer)(?=$|[^a-zäöüß0-9])/i;
const PAN_FOOD_DISH_RE = buildBoundaryRegex([
  'pfannengemüse',
  'gemüsepfanne',
  'asiapfanne',
  'asia-pfanne',
  'reispfanne',
  'nudelpfanne',
  'hähnchenpfanne',
  'gyrospfanne',
  'gyros-pfanne',
  'bauernpfanne',
  'kartoffelpfanne',
  'fischpfanne',
  'pilzpfanne',
  'pfannenschnitzel',
  'pfannengyros',
  'schupfnudelpfanne',
  'spätzlepfanne',
  'paellapfanne',
]);

// Kontextuelle Teekannen-Prüfung (Marke "Teekanne" ist Tee, außer bei eindeutigem Kannen-Hardware-Kontext)
const BARE_TEEKANNE_WORD_RE = /(?:^|[^a-zäöüß0-9])teekanne(?=$|[^a-zäöüß0-9])/i;
const TEEKANNE_HARDWARE_HINT_RE =
  /(?:^|[^a-zäöüß0-9])(?:edelstahl|gusseisen|porzellan|keramik|borosilikat|glas|stövchen|siebeinsatz|teezubereiter|crofton|ambiano|silvercrest|wmf|kela|cm|ø)(?=$|[^a-zäöüß0-9])/i;
const TEEKANNE_TEA_HINT_RE =
  /(?:^|[^a-zäöüß0-9])(?:tee|teebeutel|aufguss|kräuter|früchte|kamille|pfefferminz|fenchel|salbei|grüntee|schwarztee|rooibos|chai|ingwer|harmonie|fix|beutel)(?=$|[^a-zäöüß0-9])/i;

function isCookwarePan(text: string): boolean {
  if (!BARE_PAN_WORD_RE.test(text)) return false;
  if (PAN_FOOD_DISH_RE.test(text)) return false;
  if (PAN_COOKWARE_HINT_RE.test(text)) return true;
  // Ohne Speise-/Grammangabe nur dann Kochgeschirr, wenn kein offensichtliches Lebensmittelgewicht vorliegt
  return !/\b\d+\s*(?:g|kg)\b/i.test(text);
}

function isCookwareTeapot(text: string): boolean {
  if (!BARE_TEEKANNE_WORD_RE.test(text)) return false;
  if (TEEKANNE_TEA_HINT_RE.test(text)) return false;
  if (TEEKANNE_HARDWARE_HINT_RE.test(text)) return true;
  return false;
}

export function isKitchenHomeNonFoodText(text: string): boolean {
  const norm = normalizeClassifyText(text);
  return KITCHEN_HOME_RE.test(norm) || isCookwarePan(norm) || isCookwareTeapot(norm);
}

export const TECH_LEISURE_RE = buildBoundaryRegex([
  'batterien',
  'batterie',
  'knopfzelle',
  'akku',
  'akkus',
  'powerbank',
  'ladekabel',
  'datenkabel',
  'usb-c',
  'usb-kabel',
  'ladegerät',
  'netzteil',
  'steckdosenleiste',
  'verlängerungskabel',
  'glühbirne',
  'energiesparlampe',
  'sparbirne',
  'leuchtmittel',
  'halogenlampe',
  'led-lampe',
  'led-birne',
  'led-leuchte',
  'led-spot',
  'led-streifen',
  'led-licht',
  'müller-licht',
  'muellerlicht',
  'rubin licht',
  'dauerbrenner',
  'grablicht',
  'taschenlampe',
  'kopfhörer',
  'in-ear',
  'bluetooth-lautsprecher',
  'bt-lautsprecher',
  'lautsprecher',
  'lautspecher',
  'funkwecker',
  'wetterstation',
  'fernseher',
  'tastatur',
  'mauspad',
  'speicherkarte',
  'usb-stick',
  'akkuschrauber',
  'akku-schrauber',
  'schraubendreher',
  'schraubenschlüssel',
  'werkzeugkoffer',
  'werkzeug',
  'bohrerset',
  'bohrer',
  'bohrlochfülle',
  'wasserwaage',
  'maßband',
  'zollstock',
  'klebeband',
  'panzertape',
  'malerkrepp',
  'sekundenkleber',
  'heißklebepistole',
  'farbrolle',
  'waschbeckenstöpsel',
  'abflussstöpsel',
  'motoröl',
  'liqui moly',
  'scheibenfrostschutz',
  'frostschutzmittel',
  'scheibenwischer',
  'warnweste',
  'feuerwerk',
  '~feuerwerk',
  'feuerwerksbatterie',
  'feuerwerksortiment',
  'verbund-feuerwerk',
  'leuchtfeuerwerk',
  'tischfeuerwerk',
  '~raketen',
  'raketensortiment',
  'raketen-set',
  'kanonenschläge',
  'china böller',
  'china-böller',
  'böller',
  'knicklicht',
  'knicklichter',
  'wunderkerzen',
  'feuerzeug',
  'feuerzeuge',
  'stabfeuerzeug',
  'megalighter',
  'feuerlöscher',
  'pulverfeuerlöscher',
  'holzkohle',
  'grillkohle',
  'grillbriketts',
  'grillanzünder',
  'socken',
  'strümpfe',
  't-shirt',
  'poloshirt',
  'pullover',
  'hoodie',
  'sweatshirt',
  'regenjacke',
  'winterjacke',
  'jacke',
  'jeans',
  'jogginghose',
  'leggings',
  'unterwäsche',
  'boxershorts',
  'pyjama',
  'schlafanzug',
  'bademantel',
  'sneaker',
  'hausschuhe',
  'wanderschuhe',
  'schuhe',
  'creolen',
  'ohrringe',
  'rucksack',
  'reisetasche',
  'regenschirm',
  'fahrradhelm',
  'fahrradschloss',
  'fahrrad',
  'fitnessmatte',
  'yogamatte',
  'hantel',
  'spielzeug',
  'plüschtier',
  'brettspiel',
  'puzzle',
  'malbuch',
  'buntstifte',
  'filzstifte',
  'kugelschreiber',
  'kopierpapier',
  'druckerpapier',
  'schreibwaren',
  'zeitschrift',
  'magazin',
  'tabak',
  'zigarette',
  'zigaretten',
  'briefmarke',
  'telefonkarte',
  'eshop card',
  'e-shop card',
  'geschenkkarte',
  'gutscheinkarte',
  'guthabenkarte',
  'prepaid smart',
  'allnet flat',
  'sockenwolle',
  'strickwolle',
  'fortissima',
  'wolle',
  'haarklammer',
]);

// ---------------------------------------------------------------------------
// 3. Lebensmittel-Kategorien (Angebote + 10 Vorratskategorien)
// ---------------------------------------------------------------------------

// Pflanzendrinks bleiben Grundnahrungsmittel ("Kochen" / "Kühlung"), nicht Softdrinks
const FOOD_PLANT_MILK_RE = buildBoundaryRegex([
  'hafermilch',
  'haferdrink',
  'sojamilch',
  'sojadrink',
  'mandelmilch',
  'mandeldrink',
  'kokosdrink',
  'reisdrink',
  'erbsendrink',
  'cashewdrink',
  'vollmilch',
  'frischmilch',
  'h-milch',
  'weidemilch',
  'alpenmilch',
  'buttermilch',
  'fruchtbuttermilch',
]);

const OFFER_DRINK_RE = buildBoundaryRegex([
  'cola',
  'coca-cola',
  'pepsi',
  'fanta',
  'sprite',
  'mezzo mix',
  'spezi',
  'limo',
  'limonade',
  'bitter lemon',
  'tonic water',
  'ginger ale',
  'eistee',
  'ice tea',
  'lipton',
  'near water',
  'energy drink',
  'red bull',
  'monster energy',
  'orangensaft',
  'apfelsaft',
  'multivitaminsaft',
  'multi-vitamin',
  'traubensaft',
  'kirschsaft',
  'ananassaft',
  'grapefruitsaft',
  'fruchtsaft',
  'direktsaft',
  'nektar',
  'saft',
  'apfelschorle',
  'schorle',
  'mineralwasser',
  'tafelwasser',
  'heilwasser',
  'sprudel',
  'bier',
  '~bier',
  'pils',
  'pilsener',
  'weizenbier',
  'weißbier',
  'helles',
  'export',
  'kölsch',
  'altbier',
  'radler',
  'malzbier',
  'malzgetränk',
  'karamalz',
  'vitamalz',
  'craft beer',
  'mexican beer',
  'premium lager',
  'krombacher',
  'bitburger',
  'warsteiner',
  'veltins',
  'jever',
  'paulaner',
  'erdinger',
  'franziskaner',
  'augustiner',
  'könig ludwig',
  'carlsberg',
  'wein',
  'rotwein',
  'weißwein',
  'roséwein',
  'rosewein',
  'glühwein',
  'landwein',
  'qualitätswein',
  'weinfreunde',
  'riesling',
  'chardonnay',
  'merlot',
  'spätburgunder',
  'grauburgunder',
  'grauer burgunder',
  'weißburgunder',
  'weißer burgunder',
  'weisser burgunder',
  'dornfelder',
  'trollinger',
  'primitivo',
  'lugana',
  'sauvignon blanc',
  'pinot grigio',
  'prosecco',
  'sekt',
  'secco',
  'champagner',
  'cava',
  'crémant',
  'cremant',
  'aperol',
  'aperitif',
  'aperitivo',
  'lillet',
  'ramazzotti',
  'amaro',
  'grappa',
  'cognac',
  'gin',
  'vodka',
  'wodka',
  'whisky',
  'whiskey',
  'rum',
  'havana club',
  'likör',
  '~likör',
  'eierlikör',
  'vodkalikör',
  'baileys',
  'jägermeister',
  'kaffee',
  '~kaffee',
  'kaffeebohnen',
  'bohnenkaffee',
  'filterkaffee',
  'kaffeepads',
  'kaffeekapseln',
  'coffee balls',
  'coffeeb',
  'espresso',
  'cappuccino',
  'latte macchiato',
  'eiskaffee',
  'jacobs krönung',
  'kräutertee',
  'grüntee',
  'schwarztee',
  'früchtetee',
  'kamillentee',
  'pfefferminztee',
  'teebeutel',
  'matcha',
  'chai',
  'tee',
  'trinkkakao',
  'frischer kakao',
  'kaba',
  'nesquik',
  'smoothie',
  'trinkjoghurt',
  'actimel',
  'sirup',
]);

// Kochzutaten mit "saft/wein/kakao/tee/wasser"-Anklang, die NICHT Getränke sind
const NON_BEVERAGE_COOKING_GUARD_RE = buildBoundaryRegex([
  'zitronensaft',
  'limettensaft',
  'tomatensaft',
  'weißweinessig',
  'rotweinessig',
  'weinessig',
  'rotweinsauce',
  'rotweinsoße',
  'weißweinsauce',
  'weißweinsoße',
  'rotweinjus',
  'weißweinjus',
  'reiswein',
  'kochwein',
  'mirin',
  'shaoxing',
  'weintrauben',
  'weinblätter',
  'bierwurst',
  'bierschinken',
  'bierhefe',
  'biergulasch',
  'biersoße',
  'saftschinken',
  'backkakao',
  'kakaopulver',
  'kokoswasser',
  'rosenwasser',
  'mineralwasserbad',
  'kaffeepulver',
  'ahornsirup',
  'agavendicksaft',
  'reissirup',
  'zuckerrübensirup',
]);

// Kompositum-sichere Eiscreme-Erkennung (trifft "Bratapfel-Eis", "Eis-Tannenbäume", "Speiseeis",
// aber NIEMALS "Reis", "Mais", "Preis", "Fleisch", "Eisbergsalat" oder "Eisbein")
const COMPOUND_ICE_CREAM_RE =
  /(?:^|[^a-zäöüß0-9])(?:[a-zäöüß]+-eis|eis-(?!salat|bein|würfel)[a-zäöüß]+)(?=$|[^a-zäöüß0-9])/i;

const OFFER_SNACK_RE = buildBoundaryRegex([
  'chips',
  '~chips',
  'kartoffelchips',
  'kesselchips',
  'tortilla chips',
  'nachos',
  'flips',
  'erdnussflips',
  'salzstangen',
  'salzbrezeln',
  'salzgebäck',
  'knabber',
  'knabbermix',
  'popcorn',
  'cracker',
  'cheez-it',
  'nic nac',
  "nic nac's",
  'pretzel',
  'schokolade',
  '~schokolade',
  'vollmilchschokolade',
  'zartbitterschokolade',
  'schoko',
  'schokoriegel',
  'schokokissen',
  'zimtkissen',
  'schokobons',
  'schokopudding',
  'vanillepudding',
  'pudding',
  '~pudding',
  'grand dessert',
  'mousse au chocolat',
  'mousse',
  'crème brûlée',
  'creme brulee',
  'tiramisu',
  'panna cotta',
  'cannoli',
  'milchreis',
  'grießbrei',
  'nutella',
  'nuss-nougat-creme',
  'nuss-nougat',
  'haselnusscreme',
  'schokocreme',
  'schokoaufstrich',
  'pralinen',
  'pralinés',
  'praline',
  'mon chéri',
  'mon cheri',
  'küsschen',
  'ferrero',
  'duplo',
  'kinder bueno',
  'kinder pingui',
  'kinder riegel',
  'kinder schokolade',
  'kinder country',
  'milchschnitte',
  'maxi king',
  'hanuta',
  'knoppers',
  'toffifee',
  'merci',
  'lindor',
  'ritter sport',
  'milka',
  'mixed minis',
  'protein powder',
  'proteinpulver',
  'protein duo',
  'keks',
  'kekse',
  '~kekse',
  'cookies',
  '~cookies',
  'waffeln',
  'waffelröllchen',
  'spekulatius',
  'lebkuchen',
  'dominosteine',
  'gummibärchen',
  'fruchtgummi',
  'haribo',
  'katjes',
  'lakritz',
  'bonbon',
  'bonbons',
  'kaugummi',
  'riegel',
  'müsliriegel',
  'proteinriegel',
  'marshmallow',
  'studentenfutter',
  'eis am stiel',
  'stieleis',
  'magnum',
  'cornetto',
  'speiseeis',
  'eiscreme',
  '~eiscreme',
  'joghurteis',
  'joghurt eis',
  'fruchteis',
  'milcheis',
  'wassereis',
  'softeis',
  'sorbet',
]);

function isSnackOrDessertText(text: string): boolean {
  return OFFER_SNACK_RE.test(text) || COMPOUND_ICE_CREAM_RE.test(text);
}

export const FOOD_DAIRY_GUARD_RE = buildBoundaryRegex([
  'joghurt',
  '~joghurt',
  'yoghurt',
  'almighurt',
  'activia',
  'froop',
  'schmand',
  'quark',
  'magerquark',
  'speisequark',
  'skyr',
  'kefir',
  'buttermilch',
  'fruchtbuttermilch',
  'schlagsahne',
  'sahne',
  'crème fraîche',
  'creme fraiche',
  'creme vega',
  'creme cuisine',
  'kochcreme',
  'saure sahne',
  'mascarpone',
  'ricotta',
  'mozzarella',
  'frischkäse',
  'frischkäsezubereitung',
  'philadelphia',
  'exquisa',
  'buko',
  'miree',
  'bressot',
  'almette',
  'burrata',
  'hüttenkäse',
  'butter',
  '~butter',
  'kerrygold',
  'margarine',
  'käse',
  '~käse',
  'gouda',
  'edamer',
  'emmentaler',
  'parmesan',
  'parmigiano',
  'comté',
  'comte',
  'manchego',
  'ziegenrolle',
  'feta',
  'hirtenkäse',
  'vollmilch',
  'frischmilch',
  'h-milch',
  'hafermilch',
  'haferdrink',
  'sojamilch',
  'sojadrink',
  'mandelmilch',
  'mandeldrink',
  'kokosdrink',
  'reisdrink',
  'erbsendrink',
]);

const INVENTORY_FROZEN_RE = buildBoundaryRegex([
  'tiefkühl',
  'tiefkühlkost',
  'tiefgekühlt',
  'tk',
  'tk-pizza',
  'tiefkühlpizza',
  'steinofenpizza',
  'speiseeis',
  'eiscreme',
  '~eiscreme',
  'joghurt eis',
  'joghurt-eis',
  'joghurteis',
  'fruchteis',
  'milcheis',
  'wassereis',
  'stieleis',
  'eis am stiel',
  'softeis',
  'frozen yogurt',
  'magnum',
  'ben & jerry',
  'häagen-dazs',
  'sorbet',
  'fischstäbchen',
  'backfisch',
  'pommes',
  'pommes frites',
  'frites',
  'kroketten',
  'beeren-mix tk',
  'beerenmix tk',
  'spinat tk',
  'rahmspinat',
  'erbsen tk',
  'pfannengemüse',
  'tk-gemüse',
  'naturgemüse',
  'königsgemüse',
  'rahm-königsgemüse',
  'gemüsepfanne',
  'asiapfanne',
  'gyoza',
  'dumplings',
  'frühlingsrollen',
  'pizza',
]);

const FROZEN_NON_PIZZA_GUARD_RE = buildBoundaryRegex([
  'pizzateig',
  'pizzasauce',
  'pizzasoße',
  'pizzatomaten',
  'pizzakäse',
  'pizzagewürz',
]);

const INVENTORY_ASIA_RE = buildBoundaryRegex([
  'sojasauce',
  'sojasoße',
  'tamari',
  'teriyaki',
  'hoisin',
  'austernsauce',
  'austernsoße',
  'fischsauce',
  'fischsoße',
  'nam pla',
  'nuoc mam',
  'sriracha',
  'sweet chili',
  'chilisauce',
  'chilisoße',
  'sambal',
  'sambal oelek',
  'sesamöl',
  'chiliöl',
  'lao gan ma',
  'laoganma',
  'kokosmilch',
  'kokosnussmilch',
  'kokosnuss-milch',
  'kokoscreme',
  'currypaste',
  'thai-curry',
  'massaman',
  'panang',
  'laksa',
  'kimchi',
  'miso',
  'misopaste',
  'gochujang',
  'ssamjang',
  'doenjang',
  'nori',
  'seetang',
  'wakame',
  'kombu',
  'udon',
  'ramen',
  'ramyun',
  'buldak',
  'soba',
  'reisnudeln',
  'glasnudeln',
  'mie-nudeln',
  'mienudeln',
  'reispapier',
  'sushireis',
  'wasabi',
  'reisessig',
  'mirin',
  'shaoxing',
  'pak choi',
  'bok choy',
  'shiitake',
  'enoki',
  'panko',
  'furikake',
  'togarashi',
  'dashi',
  'edamame',
  'tempeh',
]);

// Konserven, Saucen, Öle, Gewürze, Mehl, Pasta, Reis, Hülsenfrüchte (VOR Frisch & Gemüse prüfen!)
const INVENTORY_PANTRY_DRY_RE = buildBoundaryRegex([
  'passata',
  'passierte tomaten',
  'dosentomaten',
  'geschälte tomaten',
  'gehackte tomaten',
  'stückige tomaten',
  'pizzatomaten',
  'polpa',
  'tomatenmark',
  'tomatensauce',
  'tomatensoße',
  'nudelsauce',
  'nudelsoße',
  'pizzasauce',
  'pizzasoße',
  'bolognese',
  'sugo',
  'arrabbiata',
  'marinara',
  'hollandaise',
  'feigen-senfsauce',
  'rotweinsauce',
  'pesto',
  'basilikumpesto',
  'ketchup',
  'senf',
  'mayonnaise',
  'mayo',
  'remoulade',
  'salatcreme',
  'miracel whip',
  'aioli',
  'bbq-sauce',
  'barbecue sauce',
  'grillsauce',
  'salatdressing',
  'dressing',
  '~sauce',
  '~soße',
  'soße',
  'essig',
  '~essig',
  'balsamico',
  'apfelessig',
  'weißweinessig',
  'rotweinessig',
  'weinessig',
  'kräuteressig',
  'oliva da cucina',
  'olivenöl',
  'rapsöl',
  'sonnenblumenöl',
  'pflanzenöl',
  'bratöl',
  'leinöl',
  'kokosöl',
  'walnussöl',
  'kürbiskernöl',
  'knoblauchöl',
  'kräuteröl',
  'trüffelöl',
  'speiseöl',
  'butterschmalz',
  'ghee',
  'paprikapulver',
  'knoblauchpulver',
  'zwiebelpulver',
  'chilipulver',
  'currypulver',
  'kakaopulver',
  'backkakao',
  'backpulver',
  'vanillezucker',
  'vanilleextrakt',
  'trockenhefe',
  'gelierzucker',
  'chiliflocken',
  'gewürz',
  'gewürze',
  'pizzagewürz',
  'gerebelt',
  'salz',
  'alpensalz',
  'meersalz',
  'kräutersalz',
  'pfeffer',
  'oregano',
  'kurkuma',
  'kreuzkümmel',
  'cumin',
  'zimt',
  'muskat',
  'lorbeer',
  'lorbeerblätter',
  'brühe',
  'gemüsebrühe',
  'hühnerbrühe',
  'rinderbrühe',
  '~fond',
  'rinder fond',
  'gemüse fond',
  'suppenwürze',
  'spaghetti',
  'penne',
  'fusilli',
  'rigatoni',
  'farfalle',
  'tagliatelle',
  'linguine',
  'makkaroni',
  'maccheroni',
  'lasagneplatten',
  'lasagne',
  'pasta',
  'nudeln',
  'eiernudeln',
  'knödel',
  '~knödel',
  'kloßteig',
  'klößchen',
  'backmischung',
  'backmischungen',
  'overnight oats',
  'reis',
  'basmatireis',
  'basmati',
  'jasminreis',
  'risottoreis',
  'vollkornreis',
  'parboiled reis',
  'mehl',
  'weizenmehl',
  'dinkelmehl',
  'vollkornmehl',
  'speisestärke',
  'maisstärke',
  'haferflocken',
  'dinkelflocken',
  'müsli',
  'porridge',
  'cornflakes',
  'granola',
  'couscous',
  'bulgur',
  'quinoa',
  'polenta',
  'grieß',
  'paniermehl',
  'semmelbrösel',
  'zucker',
  'puderzucker',
  'brauner zucker',
  'linsen',
  'rote linsen',
  'belugalinsen',
  'tellerlinsen',
  'kichererbsen',
  'kidneybohnen',
  'schwarze bohnen',
  'weiße bohnen',
  'bohnen',
  'zuckermais',
  'gewürzgurken',
  'essiggurken',
  'cornichons',
  'silberzwiebeln',
  'oliven',
  'kapern',
  'getrocknete tomaten',
  'sauerkraut',
  'rotkohl im glas',
  'apfelmus',
  'tomatensuppe',
  'suppe',
  'eintopf',
  'fertiggericht',
  'konserve',
  'thunfisch dose',
  'sardinen',
  'honig',
  'blütenhonig',
  'ahornsirup',
  'agavendicksaft',
  'marmelade',
  'konfitüre',
  'fruchtaufstrich',
  'pflaumenmus',
  'erdnussbutter',
  'erdnussmus',
  'mandelmus',
  'cashewmus',
  'tahini',
  'sesampaste',
  'mandeln',
  'walnüsse',
  'walnusskerne',
  'haselnüsse',
  'cashews',
  'cashewkerne',
  'pinienkerne',
  'sonnenblumenkerne',
  'kürbiskerne',
  'chiasamen',
  'leinsamen',
  'sesam',
  'rosinen',
  'datteln',
  'zitronensaft',
  'limettensaft',
  'tomatensaft',
  'weissweinessig',
  'kochwein',
]);

const INVENTORY_CHILLED_RE = buildBoundaryRegex([
  'milch',
  'vollmilch',
  'frischmilch',
  'h-milch',
  'weidemilch',
  'alpenmilch',
  'buttermilch',
  'fruchtbuttermilch',
  'kefir',
  'hafermilch',
  'haferdrink',
  'sojamilch',
  'sojadrink',
  'mandelmilch',
  'mandeldrink',
  'kokosdrink',
  'reisdrink',
  'erbsendrink',
  'joghurt',
  '~joghurt',
  'yoghurt',
  'naturjoghurt',
  'sahnejoghurt',
  'almighurt',
  'activia',
  'froop',
  'quark',
  'magerquark',
  'speisequark',
  'skyr',
  'sahne',
  'schlagsahne',
  'kochcreme',
  'creme cuisine',
  'creme vega',
  'crème fraîche',
  'creme fraiche',
  'schmand',
  'saure sahne',
  'butter',
  '~butter',
  'süßrahmbutter',
  'kräuterbutter',
  'trüffelbutter',
  'kerrygold',
  'margarine',
  'streichfett',
  'griebenschmalz',
  'gänseschmalz',
  'schmalz',
  'gänse schmaus',
  'frischkäse',
  'frischkäsezubereitung',
  'philadelphia',
  'exquisa',
  'buko',
  'miree',
  'bressot',
  'almette',
  'burrata',
  'hüttenkäse',
  'mascarpone',
  'ricotta',
  'käse',
  '~käse',
  'käsescheiben',
  'käsestücke',
  'gouda',
  'edamer',
  'emmentaler',
  'mozzarella',
  'parmesan',
  'parmigiano',
  'grana padano',
  'pecorino',
  'comté',
  'comte',
  'manchego',
  'ziegenrolle',
  'cheddar',
  'feta',
  'hirtenkäse',
  'camembert',
  'brie',
  'halloumi',
  'bergkäse',
  'raclette',
  'reibekäse',
  'pizzakäse',
  'schnittkäse',
  'weichkäse',
  'hartkäse',
  'ofenkäse',
  'sandwichscheiben',
  'eier',
  'freilandeier',
  'bio-eier',
  'ei',
  'tofu',
  'räuchertofu',
  'seidentofu',
  'seitan',
  'veggie hack',
  'hummus',
  'tzatziki',
  'guacamole',
  'kartoffelsalat',
  'nudelsalat',
  'eiersalat',
  'krautsalat',
  'meistersalat',
  'brotaufstrich',
  'pizzateig',
  'blätterteig',
  'flammkuchenteig',
  'kloßteig',
  'gnocchi',
  'fleisch',
  '~fleisch',
  'hackfleisch',
  'rinderhackfleisch',
  'rinderhack',
  'schweinehack',
  'schweinefilet',
  'schweineschnitzel',
  'schweinenacken',
  'schweinebauch',
  'schnitzel',
  'kotelett',
  'koteletts',
  'gulasch',
  'rindersteak',
  'rumpsteak',
  'roastbeef',
  'rinder-roastbeef',
  'rinder-rouladen',
  '~rouladen',
  '~braten',
  'lachsbraten',
  'entrecôte',
  'rindfleisch',
  'schweinefleisch',
  'kalbfleisch',
  'kalbs-leber',
  'lammfleisch',
  'lamm-hüfte',
  'lamm-medaillons',
  'lammhaxe',
  'kasseler-nackenscheiben',
  'kasseler-lachsscheiben',
  'minutensteaks',
  'ministeaks',
  'hähnchensteaks',
  'pollo fino',
  'cevapcici',
  'geschnetzeltes',
  'kaninchen',
  'ente',
  'entenbrust',
  'entenschenkel',
  'gans',
  'hafermast~',
  '~gänse',
  'gänsekeulen',
  'gänsebrust',
  'hähnchen',
  'hähnchenbrust',
  'hähnchenbrustfilet',
  'hähnchenschenkel',
  'hühnchen',
  'pute',
  'putenbrust',
  'putenschnitzel',
  'puten-innenfilet',
  'innenfilet',
  'geflügel',
  'wurst',
  '~wurst',
  'bratwurst',
  'bockwurst',
  'wiener würstchen',
  'würstchen',
  'würstel',
  'sacher-würstel',
  'frankfurter',
  'leberwurst',
  'mettwurst',
  'bierwurst',
  'lyoner',
  'mortadella',
  'salami',
  '~salami',
  'cervelatwurst',
  'neuburger',
  'schinken',
  '~schinken',
  'prosciutto',
  'kochschinken',
  'lachsschinken',
  'kesselschinken',
  'schwarzwälder schinken',
  'bierschinken',
  'speck',
  'bacon',
  'aufschnitt',
  'frikadelle',
  'fisch',
  'lachs',
  '~lachs',
  'wildlachs',
  'räucherlachs',
  'lachsfilet',
  'lachsfilet-portionen',
  'forelle',
  'kabeljau',
  'seelachs',
  'hering',
  'heringsfilets',
  'matjes',
  'garnele',
  'garnelen',
  'prawns',
  'shrimps',
  'octopusarme',
  'thunfisch',
]);

const INVENTORY_BAKERY_RE = buildBoundaryRegex([
  'brot',
  'vollkornbrot',
  'mischbrot',
  'graubrot',
  'bauernbrot',
  'roggenbrot',
  'dinkelbrot',
  'knäckebrot',
  'wasa',
  'toast',
  'toastbrot',
  'sandwichtoast',
  'brötchen',
  'aufbackbrötchen',
  'landbrötchen',
  'semmel',
  'semmeln',
  'croissant',
  'laugenstange',
  'laugenbrötchen',
  'brezel',
  'baguette',
  'ciabatta',
  'fladenbrot',
  'naan',
  'pita',
  'tortilla',
  'wrap',
  'wraps',
  'dürüm',
  'burger buns',
  'berliner',
  'krapfen',
  'kuchen',
  'zitronenkuchen',
  'marmorkuchen',
  'muffin',
  'teilchen',
  'zimtschnecke',
  'bäcker',
]);

const INVENTORY_FRESH_RE = buildBoundaryRegex([
  'tomate',
  'tomaten',
  'cherrytomate',
  'cherrytomaten',
  'rispentomate',
  'rispentomaten',
  'strauchtomaten',
  'gurke',
  'gurken',
  'salatgurke',
  'minigurke',
  'salat',
  'salatmischung',
  'kopfsalat',
  'eisbergsalat',
  'feldsalat',
  'romana',
  'endivie',
  'chicorée',
  'radicchio',
  'rucola',
  'spinat',
  'babyspinat',
  'blattspinat',
  'paprika',
  'spitzpaprika',
  'chili',
  'peperoni',
  'jalapeño',
  'karotte',
  'karotten',
  'möhre',
  'möhren',
  'zwiebel',
  'zwiebeln',
  'speisezwiebeln',
  'rote zwiebeln',
  'schalotte',
  'schalotten',
  'frühlingszwiebeln',
  'lauchzwiebeln',
  'lauch',
  'porree',
  'knoblauch',
  'knoblauchzehe',
  'kartoffel',
  'kartoffeln',
  'speisekartoffeln',
  'süßkartoffel',
  'süßkartoffeln',
  'brokkoli',
  'broccoli',
  'blumenkohl',
  'romanesco',
  'rosenkohl',
  'weißkohl',
  'weisskohl',
  'rotkohl',
  'wirsing',
  'spitzkohl',
  'kohlrabi',
  'zucchini',
  'aubergine',
  'fenchel',
  'sellerie',
  'staudensellerie',
  'knollensellerie',
  'spargel',
  'radieschen',
  'rettich',
  'rote bete',
  'pastinake',
  'kürbis',
  'hokkaido',
  'butternut',
  'prinzessbohnen',
  'pilz',
  'pilze',
  'champignon',
  'champignons',
  'pfifferling',
  'sommertrüffel',
  'ingwer',
  'zitronengras',
  'petersilie',
  'basilikum',
  'schnittlauch',
  'koriander',
  'dill',
  'minze',
  'salbei',
  'thymian',
  'rosmarin',
  'suppengrün',
  'apfel',
  'äpfel',
  'tafeläpfel',
  'birne',
  'birnen',
  'tafelbirnen',
  'banane',
  'bananen',
  'zitrone',
  'zitronen',
  'limette',
  'limetten',
  'limone',
  'limonen',
  'orange',
  'orangen',
  'riesenorangen',
  'mandarine',
  'mandarinen',
  'clementine',
  'grapefruit',
  'traube',
  'trauben',
  'weintrauben',
  'beeren',
  'erdbeere',
  'erdbeeren',
  'blaubeere',
  'blaubeeren',
  'heidelbeeren',
  'himbeere',
  'himbeeren',
  'brombeere',
  'brombeeren',
  'johannisbeeren',
  'kirsche',
  'kirschen',
  'pflaume',
  'pflaumen',
  'zwetschge',
  'pfirsich',
  'nektarine',
  'aprikose',
  'mango',
  'ananas',
  'kiwi',
  'litschi',
  'passionsfrucht',
  'passionsfrüchte',
  'maracuja',
  'kaktusfeige',
  'kaktusfeigen',
  'melone',
  'melonen-mix',
  'galiamelone',
  'wassermelone',
  'honigmelone',
  'avocado',
  'granatapfel',
  'feige',
]);

// Kassenbon: typische Non-Food-Artikel, die nicht im Lebensmittel-Budget landen
export const NON_FOOD_RECEIPT_EXCLUDE_RE = buildBoundaryRegex([
  'toilettenpapier',
  'klopapier',
  'küchenrolle',
  'küchentücher',
  'zewa',
  'taschentücher',
  'spülmittel',
  'handspülmittel',
  'spülmaschinentabs',
  'spülmaschinencaps',
  'geschirrspültabs',
  'spültabs',
  'klarspüler',
  'waschmittel',
  'vollwaschmittel',
  'colorwaschmittel',
  '~megaperls',
  'weichspüler',
  'allzweckreiniger',
  'badreiniger',
  'wc-reiniger',
  'wc-frisch',
  'glasreiniger',
  'entkalker',
  'scheuermilch',
  'lufterfrischer',
  'duschgel',
  'duschbad',
  'shampoo',
  'haarspülung',
  'handseife',
  'flüssigseife',
  'zahnpasta',
  'zahncreme',
  'zahnbürste',
  'mundspülung',
  'deo',
  'deodorant',
  'bodyspray',
  'bodylotion',
  'handcreme',
  'sonnencreme',
  'rasierer',
  'rasierklingen',
  'windeln',
  'feuchttücher',
  'wattepads',
  'tampons',
  'binden',
  'müllbeutel',
  'gefrierbeutel',
  'backpapier',
  'alufolie',
  'frischhaltefolie',
  'duftkerze',
  'teelichter',
  'kerze',
  'batterien',
  'batterie',
  'glühbirne',
  'led-lampe',
  'bratpfanne',
  'kochtopf',
  'katzenfutter',
  'katzennahrung',
  'hundefutter',
  'hundenahrung',
  'katzenstreu',
  'alleinfuttermittel',
  'blumenerde',
  'feuerwerk',
  'zeitschrift',
  'magazin',
  'tabak',
  'zigarette',
  'zigaretten',
  'briefmarke',
  'telefonkarte',
]);

function isOrnamentalPlantText(text: string): boolean {
  const norm = normalizeClassifyText(text);
  if (!ORNAMENTAL_PLANTS_RE.test(norm)) return false;
  if (KAKTUSFEIGE_GUARD_RE.test(norm)) return false;
  if (CULINARY_HERB_RE.test(norm) && !GARDEN_SUBSTRATE_GUARD_RE.test(norm)) return false;
  return true;
}

function isCulinaryHerbFoodText(text: string): boolean {
  const norm = normalizeClassifyText(text);
  if (!CULINARY_HERB_RE.test(norm)) return false;
  if (GARDEN_SUBSTRATE_GUARD_RE.test(norm)) return false;
  if (DRUGSTORE_CARE_RE.test(norm) || HOUSEHOLD_CLEANING_RE.test(norm)) return false;
  if (OFFER_DRINK_RE.test(norm) && !NON_BEVERAGE_COOKING_GUARD_RE.test(norm)) return false;
  return true;
}

function hasAnyRecognizedFoodSignal(text: string): boolean {
  return (
    CULINARY_HERB_RE.test(text) ||
    FOOD_DAIRY_GUARD_RE.test(text) ||
    INVENTORY_FROZEN_RE.test(text) ||
    INVENTORY_ASIA_RE.test(text) ||
    INVENTORY_PANTRY_DRY_RE.test(text) ||
    INVENTORY_CHILLED_RE.test(text) ||
    INVENTORY_BAKERY_RE.test(text) ||
    INVENTORY_FRESH_RE.test(text) ||
    OFFER_DRINK_RE.test(text) ||
    isSnackOrDessertText(text)
  );
}

export function classifyNonFoodOfferCategory(text: string): OfferCategory | null {
  const norm = normalizeClassifyText(text);
  // 1. Tiernahrung & Tierbedarf ZUERST (vor Fleisch-/Fisch- & Gourmet-Wörtern)
  if (PET_SUPPLIES_RE.test(norm)) {
    return 'Technik, Freizeit & Sonstiges';
  }
  // 2. Haushalt & Reinigung + Küchenverbrauchsmaterial
  if (HOUSEHOLD_CLEANING_RE.test(norm) || KITCHEN_CONSUMABLES_RE.test(norm)) {
    return 'Haushalt & Reinigung';
  }
  // 3. Drogerie & Pflege
  if (DRUGSTORE_CARE_RE.test(norm)) {
    return 'Drogerie & Pflege';
  }
  // 4. Küche & Wohnen
  if (isKitchenHomeNonFoodText(norm)) {
    return 'Küche & Wohnen';
  }
  // 5. Zierpflanzen (nach Küchenkräuter-Guard) sowie Technik, Freizeit, Feuerwerk, Textil
  if (isOrnamentalPlantText(norm) || TECH_LEISURE_RE.test(norm)) {
    return 'Technik, Freizeit & Sonstiges';
  }
  return null;
}

export function isNonFoodOfferCategory(category: OfferCategory): boolean {
  return (
    category === 'Haushalt & Reinigung' ||
    category === 'Drogerie & Pflege' ||
    category === 'Küche & Wohnen' ||
    category === 'Technik, Freizeit & Sonstiges'
  );
}

// Generische Prospekt-Dachkategorien ohne eigene Aussagekraft (z. B. KaufDA "Lebensmittel und Getränke")
const UMBRELLA_RAW_CATEGORY_SEGMENTS = new Set([
  'lebensmittel und getränke',
  'lebensmittel & getränke',
  'lebensmittel und getraenke',
  'lebensmittel & getraenke',
  'lebensmittel',
  'nahrungsmittel',
  'essen & trinken',
  'essen und trinken',
  'produkte',
  'marken',
  'marken lebensmittel',
  'marken bio',
  'sortiment',
  'aktionen',
  'angebote',
  'highlight',
  'highlights',
  'xmas',
  'weihnachten',
  'silvester',
  'ostern',
  'veganes',
  'vegetarisches',
  'bio',
  'saison',
]);

function classifyRawCategorySegment(
  seg: string,
  hasCookingFoodSignal: boolean,
  isCulinaryHerb: boolean
): OfferCategory | null {
  const low = seg.trim().toLowerCase();
  if (!low || UMBRELLA_RAW_CATEGORY_SEGMENTS.has(low)) return null;

  // Tierbedarf / Tiernahrung (auch wenn Produktname "Filets" o. ä. enthält)
  if (
    /\b(?:katzenfutter|hundefutter|hundezubehör|katzenzubehör|tierbedarf|tiernahrung|tierfutter|haustier|alleinfuttermittel)\b/i.test(
      low
    )
  ) {
    return 'Technik, Freizeit & Sonstiges';
  }

  // Eindeutige Haushalts- & Reinigungs-Kategorien
  if (
    /\b(?:waschmittel|putzmittel|reinigung|reinigen|spülmittel|lufterfrischer|müllbeutel|müllentsorgung|toilettenpapier|küchenrolle|servietten|haushalt\s*&\s*reinigung|sanitär)\b/i.test(
      low
    ) ||
    (low === 'haushalt' && !hasCookingFoodSignal)
  ) {
    return 'Haushalt & Reinigung';
  }

  // Drogerie & Pflege
  if (
    /\b(?:drogerie|kosmetik|körperpflege|hygiene|duschgel|haarpflege|gesichtspflege|zahngesundheit|damenhygiene|deo|haarentfernung|rasierer|lippenstifte|damen\s+düfte|herren\s+düfte|duftsets|nahrungsergänzung|erkältungsmittel|nagelpflegeartikel|schmuck|drogerie\s*&\s*pflege)\b/i.test(
      low
    )
  ) {
    return 'Drogerie & Pflege';
  }

  // Küche & Wohnen
  if (
    !hasCookingFoodSignal &&
    /\b(?:küche\s*&\s*wohnen|kueche\s*&\s*wohnen|essgeschirr|aufbewahrungsbehälter|filtersysteme|küchengeräte|haushaltswaren|küchenhelfer|kochgeschirr|geschirr|wohnen|möbel|heimtextilien|dekoration|kerzen|weihnachtsdeko)\b/i.test(
      low
    )
  ) {
    return 'Küche & Wohnen';
  }

  // Technik, Freizeit, Feuerwerk, Textil, Pflanzen/Garten (bei Kräutern blockiert!)
  if (
    /\b(?:technik|elektronik|gesundheitselektronik|freizeit|werkzeug|baumarkt|farben|auto|brennstoffe|feuerwerk|lampen|leuchten|arbeitsbekleidung|bekleidung|mode|pullover|schuhe|socken|unterwäsche|sport|spiele|spielwaren|plüschtiere|bausteine|non-food|nonfood)\b/i.test(
      low
    )
  ) {
    return 'Technik, Freizeit & Sonstiges';
  }

  if (/\b(?:garten|gartenpflanzen|gartenbepflanzung|zimmerpflanzen|pflanzen)\b/i.test(low)) {
    if (isCulinaryHerb || hasCookingFoodSignal) return null;
    return 'Technik, Freizeit & Sonstiges';
  }

  // Getränke, Süßwaren, Snacks (nur wenn kein explizites Koch-/Frische-Signal erkannt wurde)
  if (
    /\b(?:snacks\s*&\s*getränke|snacks\s*&\s*getraenke|snacks|knabbereien|salzgebäck|chips|süßwaren|süßigkeiten|schokoladen|schokolade|schokoaufstrich|kekse|fruchtgummi|kaffee|tee|softdrinks|wasser|bier|wein|rotweine|weissweine|weißweine|roséweine|sekt|champagner|cava|liköre|wodka|cocktails|spirituosen|alkohol|eis|speiseeis|desserts|getränke|getraenke)\b/i.test(
      low
    )
  ) {
    return hasCookingFoodSignal ? null : 'Snacks & Getränke';
  }

  // Explizite Lebensmittel-/Koch-Blattkategorien (Marktguru / REWE / KaufDA-Leaf)
  if (
    /\b(?:käse|hartkäse|weichkäse|schnittkäse|joghurt|milch|butter|eier|wurst|würste|schinken|salami|fleisch|rindfleisch|schweinefleisch|geflügel|wildfleisch|hackfleisch|mariniertes\s+fleisch|tiefkühlfleisch|tiefkühlgerichte|frischfisch|räucherfisch|meeresfrüchte|fischkonserven|gemüsekonserven|obst|gemüse|beeren|melonen|zitrusfrüchte|exotische\s+früchte|trockenobst|paprika|tomaten|salate\s+und\s+blattgemüse|wurzelgemüse|zwiebeln\s+und\s+knoblauch|nudeln|eier-teigwaren|teigwaren|reis|mehl|backzubehör|fonds|soßen|hollandaise|pesto|dips|salatdressing|essig\s+und\s+balsamico|öle\s+und\s+fette|gewürzmischungen|salz|honig|marmeladen|herzhafte\s+aufstriche|brot|antipasti|babynahrung|instantgerichte|kartoffelgerichte|nüsse)\b/i.test(
      low
    )
  ) {
    return 'Kochen';
  }

  return null;
}

function classifyRawOfferCategoryHint(
  rawCategory: string,
  hasCookingFoodSignal: boolean,
  isCulinaryHerb: boolean
): OfferCategory | null {
  const cleaned = normalizeClassifyText(rawCategory);
  if (!cleaned) return null;

  const segments = cleaned
    .split(/\s*(?:>|\||\/|;|,)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Leaf-to-Root-Auswertung: spezifischste Kategorie gewinnt vor Dachkategorien
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const match = classifyRawCategorySegment(segments[i], hasCookingFoodSignal, isCulinaryHerb);
    if (match) return match;
  }

  return classifyRawCategorySegment(cleaned, hasCookingFoodSignal, isCulinaryHerb);
}

export interface OfferClassificationResult {
  category: OfferCategory;
  confident: boolean;
}

export function classifyOfferWithConfidence(
  product: string,
  rawCategory = '',
  unit = ''
): OfferClassificationResult {
  const productText = normalizeClassifyText(product);
  const unitText = normalizeClassifyText(unit);
  const combined = `${productText} ${unitText}`.trim();

  // 1. Produktnamen-/Einheiten-Non-Food zuerst (Tierfutter -> Haushalt -> Drogerie -> Küche -> Pflanzen/Technik)
  const nonFoodFromProduct = classifyNonFoodOfferCategory(combined);
  if (nonFoodFromProduct) {
    return { category: nonFoodFromProduct, confident: true };
  }

  // 2. Kulinarische Kräuter schützen (vor Prospekt-"Garten/Pflanzen"-Hinweisen)
  const isCulinaryHerb = isCulinaryHerbFoodText(combined);
  const isPlantMilk = FOOD_PLANT_MILK_RE.test(combined);
  const hasFoodMatch = hasAnyRecognizedFoodSignal(combined);
  const isNonBeverageCooking = NON_BEVERAGE_COOKING_GUARD_RE.test(combined);
  const isFrozenSavory =
    INVENTORY_FROZEN_RE.test(combined) &&
    !FROZEN_NON_PIZZA_GUARD_RE.test(combined) &&
    !isSnackOrDessertText(combined);

  // 3. Eindeutige Tiernahrung/Non-Food-Blattkategorie aus Feed prüfen, falls Produktname generisch ist
  // (z. B. "Max & Mila's World Gourmet Festtagspastete" mit Marktguru-Kategorie "Hundefutter")
  if (rawCategory) {
    const rawNonFood = classifyRawOfferCategoryHint(rawCategory, false, isCulinaryHerb);
    if (rawNonFood === 'Technik, Freizeit & Sonstiges' && /\b(?:katzenfutter|hundefutter|tiernahrung|tierbedarf|alleinfuttermittel|feuerwerk)\b/i.test(rawCategory)) {
      return { category: rawNonFood, confident: true };
    }
  }

  // 4. Snacks, Süßigkeiten, Desserts, Eis & Getränke (nach Non-Food, Pflanzenmilch & Koch-Guards)
  if (isSnackOrDessertText(combined)) {
    return { category: 'Snacks & Getränke', confident: true };
  }
  if (OFFER_DRINK_RE.test(combined) && !isNonBeverageCooking && !isPlantMilk) {
    return { category: 'Snacks & Getränke', confident: true };
  }

  // 5. Konkrete Koch- & Frische-Lebensmittel (inkl. kulinarischer Kräuter)
  if (isCulinaryHerb || hasFoodMatch || isFrozenSavory || isNonBeverageCooking) {
    return { category: 'Kochen', confident: true };
  }

  // 6. Fallback über hierarchische Prospekt-Kategorie bei unbekannten Produktnamen
  const fromRaw = classifyRawOfferCategoryHint(rawCategory, false, isCulinaryHerb);
  if (fromRaw) {
    return { category: fromRaw, confident: false };
  }

  return { category: 'Kochen', confident: false };
}

export function deriveOfferCategory(product: string, rawCategory = '', unit = ''): OfferCategory {
  return classifyOfferWithConfidence(product, rawCategory, unit).category;
}

const VALID_OFFER_CATEGORIES = new Set<OfferCategory>([
  'Kochen',
  'Snacks & Getränke',
  'Haushalt & Reinigung',
  'Drogerie & Pflege',
  'Küche & Wohnen',
  'Technik, Freizeit & Sonstiges',
]);

export function repairOfferCategory(
  offer: { product: string; offerCategory: OfferCategory; unit?: string }
): OfferCategory {
  const { category: derived, confident } = classifyOfferWithConfidence(offer.product, '', offer.unit || '');
  if (!VALID_OFFER_CATEGORIES.has(offer.offerCategory)) {
    return derived;
  }
  if (offer.offerCategory === derived) {
    return offer.offerCategory;
  }
  // Eindeutige Fehlzuordnungen in ALLEN Kategorien automatisch heilen
  if (confident) {
    return derived;
  }
  // Schutz für alte Becher-Milchprodukte aus Prospekt-Kategorie "Küche & Wohnen"
  const looksLikeCupFoodUnit =
    /\bbecher\b/i.test(offer.unit || '') && /\b\d+\s*(?:-\s*\d+\s*)?-?\s*(?:g|ml)\b/i.test(offer.unit || '');
  if (offer.offerCategory === 'Küche & Wohnen' && looksLikeCupFoodUnit && !isKitchenHomeNonFoodText(offer.product)) {
    return derived;
  }
  return offer.offerCategory;
}

export interface InventoryClassificationResult {
  category: InventoryCategory;
  shelfLifeDays: number;
  confident: boolean;
}

export function inferInventoryCategory(
  name: string,
  options?: { offerCategory?: OfferCategory }
): InventoryClassificationResult {
  const text = normalizeClassifyText(name);
  const offerCategory = options?.offerCategory;

  // 1. Tierbedarf & Tiernahrung ZUERST (vor Fleisch/Fisch-Regeln)
  if (PET_SUPPLIES_RE.test(text)) {
    return { category: 'Küche & Non-Food', shelfLifeDays: 365, confident: true };
  }

  // 2. Haushalt, Reinigung & Drogerie (VOR Lebensmitteln wg. Duschgel/Shampoo/Scheuermilch/Sonnenmilch)
  if (DRUGSTORE_CARE_RE.test(text) || HOUSEHOLD_CLEANING_RE.test(text)) {
    return { category: 'Haushalt & Drogerie', shelfLifeDays: 365, confident: true };
  }

  // 3. Küche & Non-Food (Kochgeschirr, Backpapier/Folien, Technik, Zierpflanzen, Garten, Textil)
  if (
    KITCHEN_CONSUMABLES_RE.test(text) ||
    isKitchenHomeNonFoodText(text) ||
    isOrnamentalPlantText(text) ||
    TECH_LEISURE_RE.test(text)
  ) {
    return { category: 'Küche & Non-Food', shelfLifeDays: 365, confident: true };
  }

  // 4. Tiefkühl (VOR Frisch, Kühlung & Snacks wg. TK-Gemüse, Eiscreme, Joghurt Eis, TK-Pizza)
  if ((INVENTORY_FROZEN_RE.test(text) || COMPOUND_ICE_CREAM_RE.test(text)) && !FROZEN_NON_PIZZA_GUARD_RE.test(text)) {
    return { category: 'Tiefkühl', shelfLifeDays: 120, confident: true };
  }

  // 5. Asia / Spezial (VOR Kühlung & Trocken wg. Kokosmilch, Sojasauce, Chiliöl, Pak Choi)
  if (INVENTORY_ASIA_RE.test(text)) {
    return { category: 'Asia / Spezial', shelfLifeDays: 180, confident: true };
  }

  // 6. Getränke (VOR Frisch & Snacks wg. Apfelsaft, Orangensaft, Kaffee, Tee, Wein, Bier; mit Koch- & Pflanzendrink-Guard)
  const isNonBeverageCooking = NON_BEVERAGE_COOKING_GUARD_RE.test(text);
  const isPlantMilk = FOOD_PLANT_MILK_RE.test(text);
  if (OFFER_DRINK_RE.test(text) && !isNonBeverageCooking && !isPlantMilk) {
    return { category: 'Getränke', shelfLifeDays: 90, confident: true };
  }

  // 7. Snacks & Süßes (VOR Frisch & Kühlung wg. Kartoffelchips, Nuss-Nougat-Creme, Schokopudding, Grand Dessert)
  if (OFFER_SNACK_RE.test(text)) {
    return { category: 'Snacks & Süßes', shelfLifeDays: 60, confident: true };
  }

  // 8. Trocken & Konserven (Konserven, Passata, Pesto, Öle, Gewürze, Pasta, Reis, Mehl — STRIKT VOR Frisch & Kühlung!)
  if (INVENTORY_PANTRY_DRY_RE.test(text)) {
    return { category: 'Trocken & Konserven', shelfLifeDays: 180, confident: true };
  }

  // 9. Kühlung (Milch, Joghurt, Käse, Butter, Fleisch, Wurst, Fisch, Tofu, Eier)
  if (INVENTORY_CHILLED_RE.test(text)) {
    return { category: 'Kühlung (Milch/Fleisch/Tofu)', shelfLifeDays: 8, confident: true };
  }

  // 10. Backwaren & Sonstiges
  if (INVENTORY_BAKERY_RE.test(text)) {
    return { category: 'Backwaren & Sonstiges', shelfLifeDays: 5, confident: true };
  }

  // 11. Frisches Obst, Gemüse & frische Kräuter
  if (INVENTORY_FRESH_RE.test(text) || isCulinaryHerbFoodText(text)) {
    return { category: 'Frisch & Gemüse', shelfLifeDays: 6, confident: true };
  }

  // Angebotskategorie als Fallback für unbekannte Produktnamen
  if (offerCategory === 'Drogerie & Pflege' || offerCategory === 'Haushalt & Reinigung') {
    return { category: 'Haushalt & Drogerie', shelfLifeDays: 365, confident: false };
  }
  if (offerCategory === 'Küche & Wohnen' || offerCategory === 'Technik, Freizeit & Sonstiges') {
    return { category: 'Küche & Non-Food', shelfLifeDays: 365, confident: false };
  }
  if (offerCategory === 'Snacks & Getränke') {
    return { category: 'Snacks & Süßes', shelfLifeDays: 60, confident: false };
  }

  return { category: 'Trocken & Konserven', shelfLifeDays: 180, confident: false };
}

export function mapOfferToInventoryCategory(
  offerCategory?: OfferCategory,
  productName = ''
): InventoryCategory {
  return inferInventoryCategory(productName, { offerCategory }).category;
}

export function isNonFoodInventoryCategory(category: InventoryCategory): boolean {
  return category === 'Haushalt & Drogerie' || category === 'Küche & Non-Food';
}

export function isHairBathNonFoodText(name: string): boolean {
  return DRUGSTORE_CARE_RE.test(normalizeClassifyText(name));
}

export function isCleanPaperNonFoodText(name: string): boolean {
  const norm = normalizeClassifyText(name);
  return HOUSEHOLD_CLEANING_RE.test(norm) || KITCHEN_CONSUMABLES_RE.test(norm);
}
