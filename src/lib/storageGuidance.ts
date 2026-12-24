import { detectContainerKind } from './domain';
import type { InventoryCategory, PackagingKind, StorageLocation } from './types';

export interface ItemStorageGuidance {
  locationLabel: string;
  tip: string;
  shelfSummary: string;
  packagingReminder: string;
}

const DEFAULT_PACKAGING_REMINDER =
  'Bitte immer Packung, MHD bzw. Verbrauchsdatum sowie Optik & Geruch prüfen.';

interface StorageRule {
  pattern: RegExp;
  exclude?: RegExp;
  locationLabel: string;
  tip: string;
  shelfSummary: string;
  packagingReminder?: string;
}

const ITEM_STORAGE_RULES: StorageRule[] = [
  {
    pattern: /\bknoblauch(?:zehen?|knollen?)?\b/i,
    exclude: /\b(?:pulver|salz|granulat|öl|paste|sauce|soße|dip|brot|baguette)\b/i,
    locationLabel: 'Kühl, dunkel & trocken (luftig)',
    tip: 'Nicht in den Kühlschrank oder in Plastiktüten legen — trocken & luftig lagern, einzelne Zehen erst kurz vor dem Kochen schälen.',
    shelfSummary: 'Ganze Knolle ca. 6–8 Wochen · offene Zehen ca. 1–2 Wochen',
  },
  {
    pattern: /\b(?:zwiebeln?|schalotten?)\b/i,
    exclude: /\b(?:frühlingszwiebel|lauchzwiebel|silberzwiebel|pulver|röstzwiebel)\b/i,
    locationLabel: 'Kühl, dunkel & trocken',
    tip: 'Luftig im Netz oder Korb fern von Kartoffeln lagern, damit beide länger fest bleiben.',
    shelfSummary: 'Ungeöffnet ca. 4–6 Wochen',
  },
  {
    pattern: /\b(?:speisekartoffeln?|süßkartoffeln?|kartoffeln?|drillinge)\b/i,
    exclude: /\b(?:chips|püree|brei|klöße|salat|pulver|tk|pommes)\b/i,
    locationLabel: 'Dunkel, kühl & trocken',
    tip: 'Vor Licht schützen (verhindert grüne Stellen) und nicht direkt neben Zwiebeln oder Äpfeln lagern.',
    shelfSummary: 'Ca. 4 Wochen (je nach Sorte & Lager)',
  },
  {
    pattern: /\bingwer\b/i,
    exclude: /\b(?:pulver|tee|shot|sirup|paste)\b/i,
    locationLabel: 'Kühl & trocken oder Gemüsefach',
    tip: 'Ungeschält im lockeren Papierbeutel lagern; angeschnittene Stellen trocknen leicht an und lassen sich dünn abschneiden.',
    shelfSummary: 'Ca. 3–4 Wochen',
  },
  {
    pattern: /\b(?:tomatenmark)\b/i,
    locationLabel: 'Vorratsschrank · offen im Kühlschrank',
    tip: 'Tube gut verschlossen in den Kühlschrank stellen; bei Dosen Reste in ein kleines Glas umfüllen und dünn mit Öl abdecken.',
    shelfSummary: 'Tube offen ca. 6 Wochen · Dose offen ca. 4 Tage',
  },
  {
    pattern: /\b(?:senf|ketchup|gewürzketchup|bbq|grillsauce|worcester|sojasauce|sojasoße|teriyaki|tabasco|sriracha|maggi|flüssigwürze)\b/i,
    locationLabel: 'Kühl & gut verschlossen (Türfach)',
    tip: 'Immer sauber dosieren und Deckel fest schließen. Würzsaucen mit Salz, Essig oder Zucker sind sehr langlebig und selten kurzfristig kritisch.',
    shelfSummary: 'Offen meist mehrere Monate haltbar',
  },
  {
    pattern: /\b(?:mayonnaise|mayo|remoulade|aioli)\b/i,
    locationLabel: 'Kühlschrank (gut verschlossen)',
    tip: 'Nach dem Öffnen stets kühl im mittleren Fach oder Türfach lagern und nur mit sauberem Löffel entnehmen.',
    shelfSummary: 'Offen ca. 2–3 Monate (Glas/Tube)',
  },
  {
    pattern: /\b(?:essig|balsamico|olivenöl|rapsöl|sonnenblumenöl|sesamöl|chiliöl|speiseöl|bratöl|leinöl)\b/i,
    locationLabel: 'Dunkel & bei Zimmertemperatur',
    tip: 'Vor direkter Sonne und Herdwärme schützen. Flasche immer fest verschließen (Leinöl nach dem Öffnen in den Kühlschrank).',
    shelfSummary: 'Viele Monate bis über 1 Jahr',
  },
  {
    pattern: /\b(?:honig|marmelade|konfitüre|erdnussbutter|erdnussmus|mandelmus|tahini|nutella)\b/i,
    locationLabel: 'Trocken · Marmelade offen kühl',
    tip: 'Honig und Nussmus trocken & dunkel lagern; Marmelade nach dem Öffnen kühl stellen und nur mit sauberem Löffel entnehmen.',
    shelfSummary: 'Offen mehrere Monate haltbar',
  },
  {
    pattern: /\bpesto\b/i,
    locationLabel: 'Vorratsschrank · offen im Kühlschrank',
    tip: 'Nach dem Öffnen mit einer dünnen Schicht Öl bedecken, damit es nicht austrocknet oder schimmelt.',
    shelfSummary: 'Offen ca. 2–3 Wochen',
  },
  {
    pattern: /\b(?:passata|passierte tomaten|dosentomaten|tomatensauce|tomatensoße)\b/i,
    locationLabel: 'Vorratsschrank · offen im Kühlschrank',
    tip: 'Nach dem Öffnen aus der Dose in ein Schraubglas umfüllen und zügig verbrauchen oder portionsweise einfrieren.',
    shelfSummary: 'Offen ca. 4–5 Tage',
  },
  {
    pattern: /\b(?:essiggurken|gewürzgurken|cornichons|oliven|kapern|silberzwiebeln|misopaste|gochujang|currypaste|sambal|harissa)\b/i,
    locationLabel: 'Offen im Kühlschrank (in Lake)',
    tip: 'Immer unter der Flüssigkeit/Lake halten und mit sauberer Gabel oder Löffel entnehmen.',
    shelfSummary: 'Offen mehrere Monate haltbar',
  },
  {
    pattern: /\b(?:babyspinat|blattspinat|spinat|rucola|feldsalat)\b/i,
    exclude: /\b(?:tk|tiefkühl|rahmspinat)\b/i,
    locationLabel: 'Gemüsefach (trocken ausgelegt)',
    tip: 'Ein Blatt Küchenpapier in die Packung oder Box legen — das saugt Kondenswasser auf und hält die Blätter knackig.',
    shelfSummary: 'Ca. 3–5 Tage',
  },
  {
    pattern: /\b(?:eisbergsalat|kopfsalat|romana|salatherz|salat)\b/i,
    exclude: /\b(?:kartoffelsalat|fleischsalat|nudelsalat|dressing|öl)\b/i,
    locationLabel: 'Gemüsefach (leicht feucht)',
    tip: 'Ungewaschen in ein feuchtes Tuch oder eine lockere Box legen; erst kurz vor dem Servieren waschen.',
    shelfSummary: 'Ca. 5–7 Tage',
  },
  {
    pattern: /\b(?:schnittlauch|petersilie|koriander|basilikum|dill|minze)\b/i,
    exclude: /\b(?:getrocknet|gerebelt|gewürz|pesto|butter|quark|tk|8-kräuter|kräuterbutter)\b/i,
    locationLabel: 'Kühlschrank · Basilikum bei Zimmertemperatur',
    tip: 'Stiele frisch anschneiden: Petersilie/Schnittlauch in leicht feuchtem Küchenpapier im Kühlschrank, Basilikum wie Blumen im Glas.',
    shelfSummary: 'Ca. 5–7 Tage',
  },
  {
    pattern: /\b(?:champignons?|pfifferlinge|kräuterseitlinge|pilze?)\b/i,
    exclude: /\b(?:getrocknet|dose|glas|suppe|soße|sauce)\b/i,
    locationLabel: 'Kühlschrank in Papiertüte',
    tip: 'Aus der Plastikschale nehmen und locker in Papier lagern, damit keine Feuchtigkeit entsteht und die Pilze nicht schmierig werden.',
    shelfSummary: 'Ca. 5–6 Tage',
  },
  {
    pattern: /\b(?:tomaten?|strauchtomaten|rispentomaten|cherrytomaten)\b/i,
    exclude: /\b(?:mark|passiert|dose|ketchup|sauce|soße|suppe|getrocknet|pesto)\b/i,
    locationLabel: 'Zimmertemperatur, lichtgeschützt',
    tip: 'Nicht in den Kühlschrank — Kälte nimmt Aroma. Nicht direkt neben Äpfel oder Bananen legen.',
    shelfSummary: 'Ca. 7–10 Tage',
  },
  {
    pattern: /\b(?:salatgurke|gurke)\b/i,
    exclude: /\b(?:essig|gewürz|cornichon)\b/i,
    locationLabel: 'Kühl, aber nicht zu kalt (ca. 10 °C)',
    tip: 'Vor Kälte im kältesten Kühlschrankfach schützen (wird sonst glasig). Fern von Tomaten und Äpfeln lagern.',
    shelfSummary: 'Ca. 7–10 Tage',
  },
  {
    pattern: /\b(?:paprika|spitzpaprika|zucchini|aubergine)\b/i,
    exclude: /\b(?:pulver|edelsüß|rosenscharf|gewürz|chips)\b/i,
    locationLabel: 'Gemüsefach (locker & trocken)',
    tip: 'Trocken und ohne Druckstellen lagern; angeschnittene Hälften mit Folie oder Box abdecken.',
    shelfSummary: 'Ca. 7–10 Tage',
  },
  {
    pattern: /\b(?:karotten?|möhren?|möhre)\b/i,
    locationLabel: 'Gemüsefach (in feuchtem Tuch/Box)',
    tip: 'Grün vorher entfernen, damit es den Möhren keine Feuchtigkeit entzieht. Aus der Plastiktüte nehmen.',
    shelfSummary: 'Ca. 2–3 Wochen',
  },
  {
    pattern: /\b(?:äpfel|apfel|birnen?|birne)\b/i,
    exclude: /\b(?:saft|mus|essig|schorle|kuchen)\b/i,
    locationLabel: 'Kühl & separat (Reifegas)',
    tip: 'Äpfel geben Ethylen ab und lassen anderes Obst/Gemüse schneller reifen — daher separat lagern.',
    shelfSummary: 'Ca. 3–4 Wochen (kühl)',
  },
  {
    pattern: /\b(?:zitronen?|limetten?|orangen?|mandarinen?)\b/i,
    exclude: /\b(?:saft|tee|aroma|schale)\b/i,
    locationLabel: 'Kühl & luftig (oder Gemüsefach)',
    tip: 'Im Netz luftig aufbewahren; Druckstellen oder feuchte Stellen regelmäßig prüfen.',
    shelfSummary: 'Ca. 2–3 Wochen',
  },
  {
    pattern: /\bbananen?\b/i,
    locationLabel: 'Zimmertemperatur (nicht in den Kühlschrank)',
    tip: 'Einzeln oder hängend lagern; Stielansatz abwickeln verlangsamt das Braunwerden. Überreife Bananen lassen sich prima einfrieren.',
    shelfSummary: 'Ca. 5–7 Tage',
  },
  {
    pattern: /\b(?:beeren?|erdbeeren?|himbeeren?|blaubeeren?|heidelbeeren?)\b/i,
    exclude: /\b(?:marmelade|konfitüre|joghurt|tk|tiefkühl|tee)\b/i,
    locationLabel: 'Kühlschrank (ungewaschen)',
    tip: 'Erst kurz vor dem Essen waschen und weiche Beeren direkt aussortieren, damit kein Schimmel übergreift.',
    shelfSummary: 'Ca. 3–5 Tage',
  },
  {
    pattern: /\b(?:vollmilch|frischmilch|weidemilch|buttermilch|milch)\b/i,
    exclude: /\b(?:kokosmilch|h-milch|hafer|soja|mandel|reis|schoko)\b/i,
    locationLabel: 'Kühlschrank hinten (nicht in der Tür)',
    tip: 'Im unteren/hinteren Fach bleibt es gleichmäßig kühl (ca. 4 °C). Nach dem Öffnen zügig verbrauchen.',
    shelfSummary: 'Ungeöffnet ca. 10 T. · offen ca. 5 T.',
  },
  {
    pattern: /\b(?:hafermilch|haferdrink|sojamilch|sojadrink|mandelmilch|h-milch)\b/i,
    locationLabel: 'Ungeöffnet Raumtemperatur · offen kühl',
    tip: 'Nach dem Öffnen in den Kühlschrank stellen, gut verschließen und vor dem Ausgießen schütteln.',
    shelfSummary: 'Offen ca. 5–7 Tage',
  },
  {
    pattern: /\b(?:eier|freilandeier|bio-eier|ei)\b/i,
    exclude: /\b(?:nudeln|likör|reis)\b/i,
    locationLabel: 'Kühlschrank im Karton (konstante Kälte)',
    tip: 'Im Originalkarton lassen (schützt vor Gerüchen und zeigt das MHD). Mit der Spitze nach unten bleiben sie länger frisch.',
    shelfSummary: 'Ungeöffnet ca. 4 Wochen',
    packagingReminder: 'Immer auf das aufgedruckte MHD achten und bei Unsicherheit Geruchs-/Wassertest machen.',
  },
  {
    pattern: /\b(?:joghurt|naturjoghurt|skyr|speisequark|quark|frischkäse|schmand|crème fraîche|sahne|schlagsahne|ricotta|mascarpone)\b/i,
    exclude: /\b(?:eis|kuchen)\b/i,
    locationLabel: 'Kühlschrank (4–6 °C, gut verschlossen)',
    tip: 'Mit sauberem Löffel entnehmen und Deckel fest schließen. Oft deutlich über das MHD hinaus genießbar — kurz sehen & riechen.',
    shelfSummary: 'Offen ca. 5–7 Tage',
  },
  {
    pattern: /\b(?:butter|markenbutter|margarine)\b/i,
    locationLabel: 'Kühlschrank (Butterdose oder Folie)',
    tip: 'Eingewickelt oder in einer geschlossenen Dose aufbewahren, damit sie keine Fremdgerüche annimmt.',
    shelfSummary: 'Ca. 4–5 Wochen (offen ca. 3 Wochen)',
  },
  {
    pattern: /\b(?:parmesan|grana padano|pecorino|bergkäse|hartkäse)\b/i,
    locationLabel: 'Kühlschrank in Käsepapier oder Dose',
    tip: 'Locker in Käse- oder Backpapier einschlagen, damit er atmen kann und nicht schwitzt.',
    shelfSummary: 'Offen ca. 3–4 Wochen',
  },
  {
    pattern: /\b(?:gouda|cheddar|emmental(?:er)?|schnittkäse|feta|mozzarella|käse)\b/i,
    exclude: /\b(?:frischkäse|käsekuchen|sauce|soße|dip)\b/i,
    locationLabel: 'Kühlschrank (gut verpackt)',
    tip: 'Scheiben luftdicht verpacken; Feta in Lake belassen und nach dem Öffnen vollständig bedecken.',
    shelfSummary: 'Offen ca. 7–10 Tage',
  },
  {
    pattern: /\b(?:räuchertofu|tofu|tempeh|seitan)\b/i,
    locationLabel: 'Kühlschrank (2–7 °C)',
    tip: 'Angebrochenen Naturtofu in eine Box mit frischem Wasser legen und alle 2 Tage wechseln.',
    shelfSummary: 'Offen ca. 5 Tage',
  },
  {
    pattern: /\b(?:hähnchen|hühnchen|pute|rind|schwein|hackfleisch|fleisch|wurst|schinken|salami|lachs|fisch|forelle|garnelen)\b/i,
    exclude: /\b(?:brühe|fond|gewürz|thunfisch.*dose|tk|tiefkühl|vegan|veggie|ersatz|soja)\b/i,
    locationLabel: 'Kältestes Fach über Gemüsefach (0–4 °C)',
    tip: 'Bei Hackfleisch, Geflügel und frischem Fisch strikt das Verbrauchsdatum beachten — nicht erst riechen. Sonst direkt einfrieren.',
    shelfSummary: 'Ca. 1–3 Tage (oder einfrieren)',
    packagingReminder: 'Verbrauchsdatum („zu verbrauchen bis“) unbedingt genau beachten!',
  },
  {
    pattern: /\b(?:brot|bauernbrot|mischbrot|toast|toastbrot|brötchen|ciabatta|baguette)\b/i,
    exclude: /\b(?:tk|aufback|paniermehl|gewürz|knäcke|zwieback)\b/i,
    locationLabel: 'Brotkasten / Papiertüte (nicht Kühlschrank)',
    tip: 'Bei Zimmertemperatur lagern — im Kühlschrank wird Brot schneller altbacken. Vorrat einfach scheibenweise einfrieren.',
    shelfSummary: 'Ca. 5–7 Tage',
  },
  {
    pattern: /\b(?:kaffee|filterkaffee|espresso|kaffeebohnen|tee|schwarztee|grüntee|kräutertee|kakao)\b/i,
    locationLabel: 'Trocken, dunkel & luftdicht',
    tip: 'Fest verschlossen und fern von Gewürzen oder Hitze lagern, damit das Aroma erhalten bleibt.',
    shelfSummary: 'Viele Monate haltbar',
  },
  {
    pattern: /\b(?:spaghetti|penne|fusilli|pasta|nudeln?|reis|basmati|jasminreis|linsen|kichererbsen|mehl|haferflocken|müsli|zucker|grieß|couscous|bulgur|quinoa)\b/i,
    exclude: /\b(?:dose|kühlregal|frisch|tortellini|ravioli|spätzle|gnocchi)\b/i,
    locationLabel: 'Trocken, dunkel & verschlossen',
    tip: 'Angebrochene Tüten mit Clip oder in Vorratsdosen verschließen — schützt vor Feuchtigkeit und Vorratsschädlingen.',
    shelfSummary: 'Viele Monate bis > 1 Jahr',
  },
];

export function resolveItemStorageGuidance(input: {
  name: string;
  category?: InventoryCategory;
  packaging?: PackagingKind;
  storageLocation?: StorageLocation;
}): ItemStorageGuidance {
  const name = (input.name || '').trim();
  const cat = input.category;
  const loc = input.storageLocation;
  const pkg =
    input.packaging && input.packaging !== 'auto'
      ? input.packaging
      : (detectContainerKind(name, true) as Exclude<PackagingKind, 'auto'> | '');

  if (cat === 'Haushalt & Drogerie' || cat === 'Küche & Non-Food') {
    return {
      locationLabel: loc || 'Trocken, kühl & kindersicher',
      tip: 'Gut verschlossen lagern, vor Frost und direkter Hitze schützen. Tabs & Pulver besonders trocken halten.',
      shelfSummary: 'Sehr lange haltbar',
      packagingReminder: 'Dosier- und Sicherheitshinweise auf der Verpackung beachten.',
    };
  }

  if (cat === 'Tiefkühl' || loc === 'Gefrierfach' || pkg === 'frozen') {
    return {
      locationLabel: 'Gefrierfach (-18 °C)',
      tip: 'Kühlkette einhalten und angebrochene Beutel luftdicht wieder verschließen, um Gefrierbrand zu vermeiden.',
      shelfSummary: 'Mehrere Monate haltbar',
      packagingReminder: DEFAULT_PACKAGING_REMINDER,
    };
  }

  for (const rule of ITEM_STORAGE_RULES) {
    if (rule.pattern.test(name) && (!rule.exclude || !rule.exclude.test(name))) {
      return {
        locationLabel: rule.locationLabel,
        tip: rule.tip,
        shelfSummary: rule.shelfSummary,
        packagingReminder: rule.packagingReminder || DEFAULT_PACKAGING_REMINDER,
      };
    }
  }

  if (pkg === 'can') {
    return {
      locationLabel: 'Vorratsschrank · offen in Glas/Box',
      tip: 'Ungeöffnet kühl und trocken lagern. Geöffnete Dosenreste immer in ein verschließbares Gefäß in den Kühlschrank umfüllen.',
      shelfSummary: 'Ungeöffnet > 1 Jahr · offen ca. 4 Tage',
      packagingReminder: DEFAULT_PACKAGING_REMINDER,
    };
  }

  if (loc === 'Gewürzregal') {
    return {
      locationLabel: 'Dunkel, trocken & kühl (nicht direkt über dem Herd)',
      tip: 'Hitze und Dampf lassen Gewürze schneller Aroma verlieren. Deckel nach Nutzung sofort schließen.',
      shelfSummary: 'Sehr lange haltbar',
      packagingReminder: DEFAULT_PACKAGING_REMINDER,
    };
  }

  switch (cat) {
    case 'Frisch & Gemüse':
      return {
        locationLabel: loc || 'Gemüsefach oder kühl & luftig',
        tip: 'Druckstellen und Feuchtigkeit vermeiden; erst kurz vor der Zubereitung waschen.',
        shelfSummary: 'Richtwert je nach Sorte — bitte prüfen',
        packagingReminder: DEFAULT_PACKAGING_REMINDER,
      };
    case 'Kühlung (Milch/Fleisch/Tofu)':
      return {
        locationLabel: loc || 'Kühlschrank (4–6 °C)',
        tip: 'Kühlkette möglichst kurz halten und geöffnete Packungen gut wieder verschließen.',
        shelfSummary: 'Offen meist 4–7 Tage (je nach Produkt)',
        packagingReminder: DEFAULT_PACKAGING_REMINDER,
      };
    case 'Asia / Spezial':
      return {
        locationLabel: loc || 'Dunkel & trocken · Pasten/Saucen offen kühl',
        tip: 'Gut verschlossen aufbewahren — viele Saucen und Pasten halten durch Salz/Fermentation Monate.',
        shelfSummary: 'Offen meist mehrere Monate',
        packagingReminder: DEFAULT_PACKAGING_REMINDER,
      };
    case 'Backwaren & Sonstiges':
      return {
        locationLabel: loc || 'Trocken bei Zimmertemperatur',
        tip: 'Im Brotkasten oder luftig verpackt lagern — Reste lassen sich einfach einfrieren.',
        shelfSummary: 'Ca. 5–7 Tage',
        packagingReminder: DEFAULT_PACKAGING_REMINDER,
      };
    case 'Getränke':
      return {
        locationLabel: loc || 'Kühl & dunkel · offen im Kühlschrank',
        tip: 'Angebrochene Säfte und Milchalternativen im Kühlschrank aufbewahren und bald genießen.',
        shelfSummary: 'Ungeöffnet Monate · offen ca. 5–7 Tage',
        packagingReminder: DEFAULT_PACKAGING_REMINDER,
      };
    case 'Snacks & Süßes':
      return {
        locationLabel: loc || 'Trocken & kühl (nicht in die Sonne)',
        tip: 'Geöffnete Tüten gut zuklippen, damit Chips & Kekse knusprig bleiben.',
        shelfSummary: 'Mehrere Monate haltbar',
        packagingReminder: DEFAULT_PACKAGING_REMINDER,
      };
    default:
      return {
        locationLabel: loc || 'Kühl, trocken & lichtgeschützt',
        tip: 'Nach dem Öffnen fest verschließen (oder bei feuchten Lebensmitteln in den Kühlschrank stellen).',
        shelfSummary: 'Bitte Packungsangabe beachten',
        packagingReminder: DEFAULT_PACKAGING_REMINDER,
      };
  }
}
