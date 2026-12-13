import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRecipeIngredients,
  applyMealPlanToCalendarDays,
  computeDailyNutrientSummary,
  createQuickMealSlot,
  evaluatePlanStapleAdvisories,
  generateGuidedMealPlan,
  normalizeLegacyMealPlan,
  rankOfferCandidatesForIngredient,
  recomputeDayFromSlots,
  refreshMealPlanWithLiveData,
  replanSingleDay,
} from './smartPlanner';
import {
  buildWorkScheduleForPreset,
  DEFAULT_MEAL_SLOTS,
  evaluateCheapOffer,
} from './plannerLogic';
import { buildScopedIcsContent, buildUpcomingCalendarEvents } from './calendarSync';
import {
  createInitialState,
  QUICK_SNACK_PRESETS,
  RECIPE_CATALOG,
  REFERENCE_TODAY_ISO,
} from './seedData';
import type {
  CalendarDayEntry,
  ExcludedRule,
  InventoryItem,
  StapleRule,
  StorePlaceMeta,
  WeeklyOffer,
} from './types';

const TODAY_ISO = REFERENCE_TODAY_ISO;

test('generateGuidedMealPlan creates custom-length plans, respects away locks, and tracks budget', () => {
  const initial = createInitialState();
  const calendarDays: CalendarDayEntry[] = [
    {
      dateIso: '2026-12-12',
      dayMode: 'away',
      servings: 1,
      servingsMode: 'cook_fresh_for_n',
      skipStorageConsumption: true,
      note: 'Bei Freunden eingeladen',
    },
  ];

  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 5,
    planBudgetEur: 35,
    calendarDays,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  assert.equal(plan.days.length, 5);
  assert.equal(plan.planDaysCount, 5);
  assert.equal(plan.planBudgetEur, 35);

  const lockedDay = plan.days.find((d) => d.dateIso === '2026-12-12');
  assert.ok(lockedDay);
  assert.equal(lockedDay.slots?.length ?? 0, 0);
  assert.equal(lockedDay.estimatedCostEur, 0);

  const activeDay = plan.days.find((d) => d.dateIso === TODAY_ISO);
  assert.ok(activeDay);
  assert.equal(activeDay.slots?.length, 3);
  for (const slot of activeDay.slots ?? []) {
    assert.ok(slot.sourceUrl && slot.sourceUrl.startsWith('https://'));
    assert.ok(slot.whyGoodForSlot.length > 10);
    assert.ok((slot.steps?.length ?? 0) > 0);
  }
});

test('schedule-aware planning keeps workday midday quick and adapts to shift presets', () => {
  const initial = createInitialState();
  const earlyShift = buildWorkScheduleForPreset('early_shift');
  assert.equal(earlyShift.weekdayTypes['1'], 'shift_busy');
  assert.equal(earlyShift.weekdayTypes['6'], 'free');

  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14', // Monday
    planDaysCount: 6,
    planBudgetEur: 45,
    workSchedule: earlyShift,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: '2026-12-14',
  });

  const monday = plan.days[0];
  const saturday = plan.days[5];
  assert.equal(monday.scheduleType, 'shift_busy');
  assert.equal(saturday.scheduleType, 'free');

  const mondayLunch = monday.slots?.find((s) => s.slotType === 'lunch');
  assert.ok(mondayLunch);
  assert.ok(mondayLunch.prepMinutes <= 20, `Expected quick shift lunch, got ${mondayLunch.prepMinutes} min`);
});

test('quick-add snacks and whole-day nutrient compensation adjust dinner coverage', () => {
  const initial = createInitialState();
  const nutellaPreset = QUICK_SNACK_PRESETS.find((p) => p.id === 'quick-toast-nutella');
  const baconPreset = QUICK_SNACK_PRESETS.find((p) => p.id === 'quick-bacon-toast');
  assert.ok(nutellaPreset);
  assert.ok(baconPreset);

  const morningConfig = DEFAULT_MEAL_SLOTS.find((s) => s.slotType === 'breakfast')!;
  const lunchConfig = DEFAULT_MEAL_SLOTS.find((s) => s.slotType === 'lunch')!;

  const nutellaSlot = createQuickMealSlot({
    preset: nutellaPreset,
    slotConfig: morningConfig,
    scheduleType: 'workday',
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(nutellaSlot.isQuickAdd, true);
  assert.equal(nutellaSlot.nutrients?.protein, 'low');

  const baconSlot = createQuickMealSlot({
    preset: baconPreset,
    slotConfig: lunchConfig,
    scheduleType: 'workday',
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  assert.equal(baconSlot.nutrients?.protein, 'high');
  assert.equal(baconSlot.nutrients?.fiberVeggies, 'low');

  // Dinner that supplies high veggies + protein covers the low-veggie morning/lunch
  const lentilDinner = RECIPE_CATALOG.find((r) => r.id === 'rec-linsen-tomaten-eintopf')!;
  const dinnerSlot = {
    id: 'test-dinner',
    slotId: 'dinner',
    slotType: 'dinner' as const,
    label: 'Abendessen',
    time: '18:30',
    iconKey: 'utensils' as const,
    title: lentilDinner.title,
    prepTime: lentilDinner.prepTime,
    prepMinutes: lentilDinner.prepMinutes,
    servings: 1,
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    whyGoodForSlot: lentilDinner.whyGoodHint || 'Ausgewogen',
    usedFromPantry: [],
    buyItems: [],
    steps: lentilDinner.steps,
    sourceTitle: lentilDinner.sourceTitle,
    sourceUrl: lentilDinner.sourceUrl,
    nutrients: lentilDinner.nutrients,
  };

  const summary = computeDailyNutrientSummary([nutellaSlot, dinnerSlot]);
  assert.ok(summary.missingCoveredByDinner.includes('Eiweiß-Ausgleich'));
  assert.ok(summary.missingCoveredByDinner.includes('Gemüse & Ballaststoffe'));

  const recomputed = recomputeDayFromSlots({
    day: 'Freitag',
    dateIso: TODAY_ISO,
    mealTitle: '',
    prepTime: '',
    servings: 1,
    estimatedCostEur: 0,
    storeHint: 'Vorrat',
    usedFromPantry: [],
    buyItems: [],
    slots: [dinnerSlot, baconSlot],
  });
  assert.equal(recomputed.slots?.[0].slotId, 'lunch');
  assert.ok(recomputed.dailyNutrientSummary?.missingCoveredByDinner.includes('Gemüse & Ballaststoffe'));
});

test('analyzeRecipeIngredients detects sensible pantry substitutions and optional items', () => {
  const initial = createInitialState();
  const tofuRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-tofu-pakchoi-pfanne')!;
  // initial.inventory has Zwiebeln (substitutes Frühlingszwiebeln), plus Räuchertofu, Jasminreis, Sojasauce
  const analysis = analyzeRecipeIngredients(
    tofuRecipe,
    initial.inventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );

  const subs = analysis.details.filter((d) => d.status === 'ersetzt');
  assert.ok(subs.length >= 1, 'Expected sensible pantry substitutions');
  const riceSub = subs.find((d) => /reis/i.test(d.name));
  assert.ok(riceSub, 'Expected Jasminreis to be substituted with Pasta/Spaghetti from pantry');
  assert.match(riceSub.substituteWith || '', /Spaghetti/i);
  const onionSub = subs.find((d) => /frühlingszwiebel/i.test(d.name));
  assert.ok(onionSub, 'Expected Frühlingszwiebeln to be substituted with Zwiebel/Knoblauch from pantry');
  assert.match(onionSub.substituteWith || '', /Zwiebel|Knoblauch/i);

  const pastaRecipe = RECIPE_CATALOG.find((r) => r.id === 'rec-tomaten-frischkaese-pasta')!;
  const noCheeseInventory = initial.inventory.filter(
    (item) => !/käse|gouda|erdnuss/i.test(item.name)
  );
  const pastaAnalysis = analyzeRecipeIngredients(
    pastaRecipe,
    noCheeseInventory,
    initial.offers,
    initial.preferences,
    TODAY_ISO
  );
  const optionalItem = pastaAnalysis.details.find((d) => d.status === 'optional');
  assert.ok(optionalItem);
  assert.equal(optionalItem.necessary, false);
});

test('rankOfferCandidatesForIngredient favors favorite places, verified distances, and fresh offers over stale ones', () => {
  const offers: WeeklyOffer[] = [
    {
      id: 'off-stale',
      store: 'Aldi',
      product: 'Räuchertofu Bio',
      price: 1.49,
      originalPrice: 2.29,
      unit: '200 g',
      basePrice: '7,45 €/kg',
      validUntil: '2026-11-07',
      offerCategory: 'Kochen',
      weekKey: '2026-W45',
    },
    {
      id: 'off-far-stale-dist',
      store: 'Lidl',
      product: 'Räuchertofu Classic',
      price: 1.69,
      originalPrice: 1.99,
      unit: '200 g',
      basePrice: '8,45 €/kg',
      validUntil: '2026-12-13',
      offerCategory: 'Kochen',
      weekKey: '2026-W50',
    },
    {
      id: 'off-fav-fresh',
      store: 'Rewe',
      product: 'Räuchertofu Natur',
      price: 1.79,
      originalPrice: 2.19,
      unit: '200 g',
      basePrice: '8,95 €/kg',
      validUntil: '2026-12-13',
      offerCategory: 'Kochen',
      weekKey: '2026-W50',
    },
  ];

  const storePlaces: Record<string, StorePlaceMeta> = {
    Rewe: { store: 'Rewe', isFavorite: true, distanceKm: 0.6, distanceIsStale: false },
    Lidl: { store: 'Lidl', isFavorite: false, distanceKm: 1.8, distanceIsStale: true },
    Aldi: { store: 'Aldi', isFavorite: true, distanceKm: 0.5, distanceIsStale: false },
  };

  const best = rankOfferCandidatesForIngredient(
    'Räuchertofu',
    offers,
    storePlaces,
    ['Rewe', 'Lidl', 'Aldi'],
    TODAY_ISO,
    7
  );
  assert.ok(best);
  assert.equal(best.offer.id, 'off-fav-fresh');
  assert.equal(best.isFavoriteStore, true);
  assert.equal(best.distanceIsStale, false);
  assert.equal(best.isStaleOffer, false);
});

test('multi-slot plan syncs to calendar and exports per-slot events with icon metadata and recipe links', () => {
  const initial = createInitialState();
  const plan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 2,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  const syncedCalendar = applyMealPlanToCalendarDays(plan, []);
  assert.equal(syncedCalendar.length, 2);
  assert.equal(syncedCalendar[0].mealSlots?.length, 3);

  const upcoming = buildUpcomingCalendarEvents(syncedCalendar, [], plan, TODAY_ISO, 'all', 20);
  const firstDayCooks = upcoming.filter((e) => e.dateIso === TODAY_ISO && e.kind === 'cook');
  assert.equal(firstDayCooks.length, 3);
  assert.ok(firstDayCooks.every((e) => Boolean(e.slotIconKey) && Boolean(e.slotLabel)));
  assert.ok(firstDayCooks.some((e) => e.description.includes('https://')));

  const ics = buildScopedIcsContent(syncedCalendar, [], plan, 'cooking_only');
  assert.match(ics, /Frühstück:/);
  assert.match(ics, /Mittagessen:/);
  assert.match(ics, /Abendessen:/);
});

test('normalizeLegacyMealPlan converts raw markdown weekSummary and blank days into structured slots', () => {
  const legacyMarkdownSummary =
    '## 📅 7-Tage-Wochenplan ### Montag: Gebratene Romana-Salatherzen mit Champignons, Schinken und Avocado 👥 1 Port. · ⏱️ 25 Min · [Quelle](https://www.chefkoch.de/rezepte/240261097318050/Gebratene-Salatherzen.html) 🔄 **Hinweis:** Kritische Vorräte werden zuerst verbraucht. **Zutaten:** - ✅ 1 Romana Salatherz - ✅ 100 g braune Champignons - 🛒 40 g Pinienkerne (Original für 4 Port., Faktor 0.25×) _(Originalzutat aus dem Rezept — bitte prüfen.)_ - 🛒 300 g Hähnchenunterkeulen _(Aldi Angebot)_ **Zubereitung:** 1. Salatherz waschen und scharf anbraten. 2. Mit Sojasauce ablöschen und servieren. ### Dienstag: Thai-Gelb-Curry mit Hähnchenunterkeulen 👥 2 Port. · ⏱️ 35 Min · [Quelle](https://www.chefkoch.de/rezepte/3885021591279910/Rotes-Thai-Curry-mit-Haehnchen-und-Gemuese.html) **Hinweis:** Kokosmilch aus dem Vorrat nutzen. **Zutaten:** - 🛒 200 g Basmati Reis _(Aldi Angebot)_ - ✅ 200 ml Kokosmilch **Zubereitung:** 1. Reis kochen. 2. Curry mit Kokosmilch köcheln. ## 💶 Kostencheck & Ersparnis - Geschätzte Kosten Kochen: **11.15 €** - **Brunnthal-Fazit:** Alle kritischen Vorräte werden Mo–Do verbraucht. --- **🔗 Verifizierte Rezept-Quellen:** - [Chefkoch](https://www.chefkoch.de/rezepte/240261097318050/Gebratene-Salatherzen.html)';

  const normalized = normalizeLegacyMealPlan({
    weekKey: '2026-W50',
    generatedAt: '2026-12-06T12:00:00Z',
    weekSummary: legacyMarkdownSummary,
    detourRecommendation: '',
    estimatedTotalEur: 0,
    days: [
      {
        day: 'Montag',
        dateIso: '2026-12-07',
        mealTitle: '',
        prepTime: '',
        servings: 1,
        estimatedCostEur: 0,
        storeHint: '',
        usedFromPantry: [],
        buyItems: [],
      },
      {
        day: 'Dienstag',
        dateIso: '2026-12-08',
        mealTitle: '',
        prepTime: '',
        servings: 1,
        estimatedCostEur: 0,
        storeHint: '',
        usedFromPantry: [],
        buyItems: [],
      },
    ],
  });

  assert.ok(normalized);
  assert.equal(normalized.estimatedTotalEur, 11.15);
  assert.doesNotMatch(normalized.weekSummary, /###|\*\*|🔗/);
  assert.match(normalized.weekSummary, /Alle kritischen Vorräte werden Mo–Do verbraucht/);

  const monday = normalized.days[0];
  assert.match(monday.mealTitle, /Gebratene Romana-Salatherzen/);
  assert.equal(monday.prepTime, '25 Min.');
  assert.equal(monday.slots?.length, 1);
  assert.equal(
    monday.slots?.[0].sourceUrl,
    'https://www.chefkoch.de/rezepte/240261097318050/Gebratene-Salatherzen.html'
  );
  assert.ok(monday.usedFromPantry.some((item) => /Romana Salatherz/i.test(item)));
  assert.ok(monday.buyItems.some((item) => /Hähnchenunterkeulen/i.test(item)));
  assert.ok(!monday.buyItems.some((item) => /Pinienkerne/i.test(item)));
  assert.equal(monday.slots?.[0].steps?.length, 2);

  const tuesday = normalized.days[1];
  assert.match(tuesday.mealTitle, /Thai-Gelb-Curry/);
  assert.equal(tuesday.servings, 2);
  assert.equal(tuesday.storeHint, 'Aldi');
});

test('evaluateCheapOffer distinguishes active bargains from full-price and stale offers', () => {
  const initial = createInitialState();
  const strategy = initial.preferences.stockUpStrategy;

  const bargain: WeeklyOffer = {
    id: 'off-bargain',
    store: 'Aldi Süd',
    product: 'Barilla Spaghetti',
    price: 0.99,
    originalPrice: 1.99,
    unit: '500 g',
    basePrice: '1,98 €/kg',
    validUntil: '2026-12-13',
    offerCategory: 'Kochen',
    weekKey: '2026-W50',
  };
  const regularPrice: WeeklyOffer = {
    id: 'off-regular',
    store: 'Rewe',
    product: 'Natives Olivenöl Extra',
    price: 7.49,
    unit: '750 ml',
    basePrice: '9,99 €/l',
    validUntil: '2026-12-13',
    offerCategory: 'Kochen',
    weekKey: '2026-W50',
  };
  const staleDeal: WeeklyOffer = {
    ...bargain,
    id: 'off-stale',
    validUntil: '2026-11-20',
  };

  const bargainEval = evaluateCheapOffer(bargain, TODAY_ISO, strategy, 7);
  assert.equal(bargainEval.isCheap, true);
  assert.equal(bargainEval.isStale, false);
  assert.equal(bargainEval.discountPct, 50);

  const regularEval = evaluateCheapOffer(regularPrice, TODAY_ISO, strategy, 7);
  assert.equal(regularEval.isCheap, false);
  assert.equal(regularEval.isStale, false);

  const staleEval = evaluateCheapOffer(staleDeal, TODAY_ISO, strategy, 7);
  assert.equal(staleEval.isCheap, false);
  assert.equal(staleEval.isStale, true);
});

test('evaluatePlanStapleAdvisories detects stocked, synonym cheap offers, and waiting-for-offer staples', () => {
  const initial = createInitialState();
  const rules: StapleRule[] = [
    ...(initial.stapleRules ?? []),
    {
      id: 'staple-olive-test',
      name: 'Olivenöl',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Trocken & Konserven',
      preferredStore: 'Rewe',
      enabled: true,
    },
  ];
  const noOliveInventory = initial.inventory.filter((i) => !/olivenöl/i.test(i.name));

  const advisories = evaluatePlanStapleAdvisories({
    stapleRules: rules,
    inventory: noOliveInventory,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
    strictCheapOffersOnly: true,
  });

  const garlic = advisories.find((a) => a.name === 'Knoblauch');
  assert.ok(garlic);
  assert.equal(garlic.status, 'stocked');

  // Seed inventory has Hafermilch at qty 0, while Lidl offers Oatly Haferdrink (-28%)
  const oatMilk = advisories.find((a) => a.name === 'Hafermilch');
  assert.ok(oatMilk);
  assert.equal(oatMilk.status, 'buy_offer_now');
  assert.equal(oatMilk.offerMatch?.store, 'Lidl');

  // Olivenöl missing with no active cheap offer -> waiting_for_offer with clear manual override hint
  const oliveOil = advisories.find((a) => a.name === 'Olivenöl');
  assert.ok(oliveOil);
  assert.equal(oliveOil.status, 'waiting_for_offer');
  assert.match(oliveOil.reason, /warten auf ein günstiges Angebot/i);
  assert.match(oliveOil.reason, /Einkaufsliste/i);
});

test('generateGuidedMealPlan supports flexible_focus lifestyle, tight budget, and strict cheap staple guard', () => {
  const initial = createInitialState();
  const flexSchedule = buildWorkScheduleForPreset('flexible_focus');
  assert.equal(flexSchedule.weekdayTypes['1'], 'flexible_focus');
  assert.equal(flexSchedule.weekdayTypes['6'], 'free');

  const rules: StapleRule[] = [
    ...(initial.stapleRules ?? []),
    {
      id: 'staple-olive-wait',
      name: 'Olivenöl',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Trocken & Konserven',
      preferredStore: 'Aldi Süd',
      enabled: true,
    },
  ];
  const inventoryWithoutOlive = initial.inventory.filter((i) => !/olivenöl/i.test(i.name));

  const plan = generateGuidedMealPlan({
    startDateIso: '2026-12-14', // Monday
    planDaysCount: 7,
    planBudgetEur: 28,
    workSchedule: flexSchedule,
    calendarDays: [],
    inventory: inventoryWithoutOlive,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: initial.cookedComponents,
    stapleRules: rules,
    todayIso: '2026-12-14',
    goals: {
      strictCheapOffersOnly: true,
      tightBudgetMode: true,
      focusBatchMode: true,
    },
  });

  assert.equal(plan.lifePreset, 'flexible_focus');
  assert.equal(plan.strictCheapOffersOnly, true);
  assert.equal(plan.tightBudgetMode, true);
  assert.equal(plan.focusBatchMode, true);
  assert.equal(plan.days[0].scheduleType, 'flexible_focus');
  assert.equal(plan.days[5].scheduleType, 'free');

  assert.ok(Array.isArray(plan.stapleAdvisories));
  assert.ok(
    plan.stapleAdvisories?.some((a) => a.name === 'Olivenöl' && a.status === 'waiting_for_offer')
  );
  assert.match(plan.weekSummary, /Grundzutat.*warten auf.*Angebot/i);
});

test('evaluatePlanStapleAdvisories handles household/haircare offers, preferredVariant boost, liked sorting, and always_when_low restock', () => {
  const initial = createInitialState();
  const householdOffers: WeeklyOffer[] = [
    {
      id: 'off-tp-22',
      store: 'Rossmann',
      product: 'Alouette Klopapier 3-lagig 10er',
      price: 2.79,
      originalPrice: 3.59, // ~22% off -> triggers DRY_STAPLE_RE 20% threshold
      unit: '10 Rollen',
      basePrice: '0,28 €/Rolle',
      validUntil: '2026-12-16',
      offerCategory: 'Haushalt & Reinigung',
      weekKey: '2026-W50',
    },
    {
      id: 'off-shampoo-generic',
      store: 'Aldi Süd',
      product: 'Kür Shampoo Kräuter',
      price: 1.19,
      originalPrice: 1.59, // ~25% off
      unit: '300 ml',
      basePrice: '3,97 €/l',
      validUntil: '2026-12-16',
      offerCategory: 'Drogerie & Pflege',
      weekKey: '2026-W50',
    },
    {
      id: 'off-shampoo-fav',
      store: 'dm',
      product: 'Balea Feuchtigkeits-Shampoo Kokos',
      price: 0.79,
      originalPrice: 0.99, // ~20% off, matches preferredVariant
      unit: '300 ml',
      basePrice: '2,63 €/l',
      validUntil: '2026-12-16',
      offerCategory: 'Drogerie & Pflege',
      weekKey: '2026-W50',
    },
  ];

  // Check 22% household paper bargain counts as cheap (dry/non-food threshold = 20%, not 30%)
  const tpBargainEval = evaluateCheapOffer(
    householdOffers[0],
    TODAY_ISO,
    initial.preferences.stockUpStrategy,
    7
  );
  assert.equal(tpBargainEval.isCheap, true);

  const rules: StapleRule[] = [
    {
      id: 'st-tp-necessary',
      name: 'Toilettenpapier',
      minQuantity: 1,
      defaultAmount: '1 Packung',
      category: 'Küche & Non-Food',
      preferredStore: 'Rossmann',
      enabled: true,
      group: 'reinigung_papier',
      buyStrategy: 'always_when_low',
      liked: false,
    },
    {
      id: 'st-shampoo-fav',
      name: 'Shampoo',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Haushalt & Drogerie',
      preferredStore: 'dm',
      enabled: true,
      group: 'haarpflege_bad',
      buyStrategy: 'only_offer',
      preferredVariant: 'Balea Feuchtigkeits-Shampoo',
      liked: true,
    },
    {
      id: 'st-dish-always',
      name: 'Spülmittel',
      minQuantity: 1,
      defaultAmount: '1 Flasche',
      category: 'Küche & Non-Food',
      preferredStore: 'dm',
      enabled: true,
      group: 'reinigung_papier',
      buyStrategy: 'always_when_low',
      liked: false,
    },
  ];

  const advisories = evaluatePlanStapleAdvisories({
    stapleRules: rules,
    inventory: [],
    offers: householdOffers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
    strictCheapOffersOnly: true,
  });

  // Liked shampoo should sort ahead of unliked items within buy_offer_now
  assert.equal(advisories[0].ruleId, 'st-shampoo-fav');
  assert.equal(advisories[0].status, 'buy_offer_now');
  assert.equal(advisories[0].offerMatch?.product, 'Balea Feuchtigkeits-Shampoo Kokos');
  assert.equal(advisories[0].group, 'haarpflege_bad');

  const tp = advisories.find((a) => a.ruleId === 'st-tp-necessary');
  assert.ok(tp);
  assert.equal(tp.status, 'buy_offer_now');
  assert.equal(tp.offerMatch?.product, 'Alouette Klopapier 3-lagig 10er');

  // Spülmittel has no offer, yet buyStrategy='always_when_low' & qty=0 => immediate restock!
  const dish = advisories.find((a) => a.ruleId === 'st-dish-always');
  assert.ok(dish);
  assert.equal(dish.status, 'buy_offer_now');
  assert.equal(dish.offerMatch, undefined);
  assert.match(dish.reason, /Pflichtartikel|Sofort nachkaufen/i);
});

test('live pantry Avocado, Romana-Salatherzen, Champignons & Gourmetschinken drive rescue planning and live refresh', () => {
  const initial = createInitialState();
  const customInventory: InventoryItem[] = [
    {
      id: 'inv-avocado',
      name: 'Avocado',
      quantity: 2,
      amount: '2 Stk.',
      category: 'Frisch & Gemüse',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 2,
      expiresAt: '2026-12-11',
      iconKey: 'fresh',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-romana',
      name: 'Romana-Salatherzen',
      quantity: 1,
      amount: '2 Stk.',
      category: 'Frisch & Gemüse',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 2,
      expiresAt: '2026-12-11',
      iconKey: 'fresh',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-champignons',
      name: 'Champignons braun',
      quantity: 1,
      amount: '400 g',
      category: 'Frisch & Gemüse',
      status: 'Bald (diese Woche)',
      shelfLifeDays: 4,
      expiresAt: '2026-12-13',
      iconKey: 'fresh',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
    {
      id: 'inv-schinken',
      name: 'Gourmetschinken',
      quantity: 1,
      amount: '150 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Kritisch (1-2 Tage)',
      shelfLifeDays: 2,
      expiresAt: '2026-12-11',
      iconKey: 'meat',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];

  const emptyFridgePlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 3,
    planBudgetEur: 25,
    calendarDays: [],
    inventory: customInventory,
    offers: initial.offers,
    preferences: initial.preferences,
    excludedRules: [],
    cookedComponents: [],
    scenario: 'empty_fridge',
    todayIso: TODAY_ISO,
  });

  assert.equal(emptyFridgePlan.scenario, 'empty_fridge');
  assert.ok(emptyFridgePlan.pantrySnapshotSignature);
  const usedAll = emptyFridgePlan.days.flatMap((d) => d.usedFromPantry).join(' ').toLowerCase();
  assert.match(usedAll, /avocado/);
  assert.match(usedAll, /champignon/);
  assert.match(usedAll, /schinken|gourmetschinken/);
  assert.ok((emptyFridgePlan.constraintReport?.pantryUrgentUsedCount ?? 0) >= 2);

  // Now remove Gourmetschinken from inventory -> live refresh must immediately update buyItems instead of showing stale pantry
  const inventoryWithoutHam = customInventory.filter((i) => i.id !== 'inv-schinken');
  const refreshed = refreshMealPlanWithLiveData(emptyFridgePlan, {
    inventory: inventoryWithoutHam,
    offers: initial.offers,
    preferences: initial.preferences,
    todayIso: TODAY_ISO,
  });
  const dayUsingHam = refreshed.days.find(
    (d) => d.mealTitle.toLowerCase().includes('schinken') || d.buyItems.some((b) => /schinken/i.test(b))
  );
  if (dayUsingHam) {
    assert.ok(dayUsingHam.buyItems.some((b) => /schinken/i.test(b)));
    assert.ok(!dayUsingHam.usedFromPantry.some((u) => /gourmetschinken/i.test(u)));
  }
});

test('occasionRules (Parmesan -> Nudelgerichte), dietaryTags, equipment and max_per_week constrain the week planner strictly', () => {
  const initial = createInitialState();
  const parmesanPantry: InventoryItem[] = [
    ...initial.inventory,
    {
      id: 'inv-parmesan',
      name: 'Parmesan Grana Padano',
      quantity: 1,
      amount: '150 g',
      category: 'Kühlung (Milch/Fleisch/Tofu)',
      status: 'Vorrat (haltbar)',
      shelfLifeDays: 20,
      expiresAt: '2026-12-28',
      iconKey: 'cheese',
      photoVerified: true,
      addedAt: TODAY_ISO,
    },
  ];
  const occasionPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 4,
    planBudgetEur: 45,
    calendarDays: [],
    inventory: parmesanPantry,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      favoriteCheeses: ['Parmesan / Grana Padano'],
      favoriteDairyMilk: ['Hafermilch Barista'],
      occasionRules: [
        {
          id: 'occ-parm-pasta',
          product: 'Parmesan',
          occasion: 'Nudelgerichte',
          category: 'Käse',
          enabled: true,
        },
      ],
    },
    excludedRules: [],
    cookedComponents: [],
    todayIso: TODAY_ISO,
  });

  // Verify occasion rules report when pasta appears
  assert.ok(Array.isArray(occasionPlan.appliedOccasionRules));

  // Verify dietaryTags + equipment + max_per_week strict constraints
  const maxRule: ExcludedRule = {
    id: 'excl-max-tofu',
    itemName: 'Tofu',
    mode: 'max_per_week',
    maxPerWeek: 1,
  };
  const strictPlan = generateGuidedMealPlan({
    startDateIso: TODAY_ISO,
    planDaysCount: 4,
    planBudgetEur: 30,
    calendarDays: [],
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: {
      ...initial.preferences,
      diet: 'Vegetarisch',
      dietaryTags: ['Schweinefleischfrei / Halal', 'Laktosefrei'],
      strictBudgetEnforcement: true,
    },
    excludedRules: [maxRule],
    cookedComponents: [],
    equipment: { ...initial.equipment, Backofen: false },
    scenario: 'strict_budget',
    todayIso: TODAY_ISO,
  });

  assert.equal(strictPlan.scenario, 'strict_budget');
  assert.ok(strictPlan.estimatedTotalEur <= 30, `Expected <= 30 EUR, got ${strictPlan.estimatedTotalEur}`);
  const allTitlesAndItems = strictPlan.days
    .flatMap((d) => [d.mealTitle, ...d.usedFromPantry, ...d.buyItems])
    .join(' ')
    .toLowerCase();
  assert.doesNotMatch(allTitlesAndItems, /gourmetschinken|kochschinken|bacon|speck|feta/);

  // Verify no Backofen-only dish is picked when Backofen=false
  const backofenIds = new Set(
    RECIPE_CATALOG.filter((r) => r.requiredEquipment?.includes('Backofen')).map((r) => r.title)
  );
  for (const d of strictPlan.days) {
    assert.ok(!backofenIds.has(d.mealTitle), `Unexpected Backofen dish: ${d.mealTitle}`);
  }

  // Test single-day replan updates that day and recalculates total
  const singleRes = replanSingleDay({
    mealPlan: strictPlan,
    dayIndex: 1,
    inventory: initial.inventory,
    offers: initial.offers,
    preferences: { ...initial.preferences, diet: 'Vegetarisch' },
    excludedRules: [],
    calendarDays: [],
    cookedComponents: [],
    equipment: { ...initial.equipment, Backofen: false },
    todayIso: TODAY_ISO,
    extraAvoidTitle: strictPlan.days[1]?.mealTitle,
  });
  assert.ok(singleRes.replacedDay);
  assert.equal(singleRes.mealPlan.days.length, 4);
});

