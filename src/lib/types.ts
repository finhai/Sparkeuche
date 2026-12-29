export type TabKey =
  | 'home'
  | 'vorrat'
  | 'inbox'
  | 'kalender'
  | 'kochen'
  | 'angebote'
  | 'wochenplan'
  | 'budget'
  | 'einstellungen'
  | 'admin';

export type ScanUploadType = 'auto' | 'receipt' | 'product' | 'flyer';
export type DetectedScanType = 'receipt' | 'product' | 'flyer';
export type QuarterTurn = 0 | 90 | 180 | 270;

export interface ScanUploadResult {
  id: string;
  detectedType: DetectedScanType;
  detectedStore?: string;
  label?: string;
  autoDetected?: boolean;
  itemCount?: number;
  engine?: string;
  entry?: StagedScanEntry;
}

export type ViewMode = 'desktop' | 'mobile';
export type SortDirection = 'asc' | 'desc';
export type InventoryViewStyle = 'photos' | 'compact' | 'table';

export type InventorySortKey =
  | 'urgency'
  | 'expiry'
  | 'name'
  | 'quantity'
  | 'total_amount'
  | 'open_count'
  | 'category'
  | 'location'
  | 'store'
  | 'price'
  | 'shelf_life'
  | 'added_at';

export type UrgencyStatus =
  | 'Kritisch (1-2 Tage)'
  | 'Bald (diese Woche)'
  | 'Vorrat (haltbar)';

export type InventoryCategory =
  | 'Frisch & Gemüse'
  | 'Kühlung (Milch/Fleisch/Tofu)'
  | 'Asia / Spezial'
  | 'Trocken & Konserven'
  | 'Snacks & Süßes'
  | 'Getränke'
  | 'Tiefkühl'
  | 'Backwaren & Sonstiges'
  | 'Haushalt & Drogerie'
  | 'Küche & Non-Food';

export type StorageLocation =
  | 'Kühlschrank'
  | 'Gefrierfach'
  | 'Vorratsschrank'
  | 'Obst & Gemüse'
  | 'Gewürzregal'
  | 'Keller / Abstellraum'
  | 'Haushalt / Bad'
  | 'Sonstiges';

export type BudgetCategory =
  | 'Kochen & Grundnahrungsmittel'
  | 'Snacks, Süßes & Getränke'
  | 'Auswärts / Bäcker / Sonstiges'
  | 'Haushalt, Drogerie & Non-Food';

export type OfferCategory =
  | 'Kochen'
  | 'Snacks & Getränke'
  | 'Haushalt & Reinigung'
  | 'Drogerie & Pflege'
  | 'Küche & Wohnen'
  | 'Technik, Freizeit & Sonstiges';

export type AldiRegion = 'Aldi Süd' | 'Aldi Nord';

export type GermanFederalState =
  | ''
  | 'BW'
  | 'BY'
  | 'BE'
  | 'BB'
  | 'HB'
  | 'HH'
  | 'HE'
  | 'MV'
  | 'NI'
  | 'NW'
  | 'RP'
  | 'SL'
  | 'SN'
  | 'ST'
  | 'SH'
  | 'TH';
export type SpiceLevel = 'mild' | 'mittel' | 'scharf' | 'sehr scharf';
export type SkillLevel = 'einsteiger' | 'alltag' | 'fortgeschritten' | 'experimentell';
export type DisplayDensity = 'minimal' | 'standard' | 'detailed';

export type FillLevelTag = 'voll' | '¾ voll' | '½ voll' | '¼ voll' | 'kleiner Rest';

export type StockUnit =
  | 'g'
  | 'kg'
  | 'ml'
  | 'l'
  | 'stk'
  | 'pack'
  | 'dose'
  | 'glas'
  | 'flasche'
  | 'tube'
  | 'becher'
  | 'bund'
  | 'portion'
  | 'scheibe'
  | 'el'
  | 'tl'
  | 'wl'
  | 'tab'
  | 'rolle'
  | 'knolle'
  | 'zehe'
  | 'kopf';

export interface OpenUnit {
  id: string;
  /** Exakte geschätzte/abgewogene Restmenge in `unit`, falls bekannt. */
  remainingAmount?: number;
  unit?: StockUnit;
  /** Verbleibender Füllstand in Prozent (1–100). */
  fillPercent: number;
  openedAt?: string;
  /** Eigenes Haltbarkeitsdatum nur für diese geöffnete Packung. */
  expiresAt?: string;
  note?: string;
}

export interface ItemStock {
  /** Größe einer einzelnen Standardpackung (z. B. 500 für 500 g). */
  packSize?: number;
  packUnit?: StockUnit;
  /** Anzahl komplett ungeöffneter Packungen (Ganzzahl >= 0). */
  sealedCount: number;
  /** Einzeln verfolgte geöffnete Packungen/Anbrüche. */
  openUnits: OpenUnit[];
  /** Zusätzliche lose Restmenge ohne feste Packungsgröße. */
  looseAmount?: number;
  looseUnit?: StockUnit;
  /** Kennzeichnet gekochte Reste / Meal-Prep-Reste. */
  isLeftover?: boolean;
  /** Optionale Portionsanzahl für Reste. */
  portions?: number;
  /** Übliche Haltbarkeit in Tagen nach dem Öffnen einer Packung. */
  shelfLifeAfterOpenDays?: number;
}

export type PackagingKind =
  | 'auto'
  | 'tube'
  | 'can'
  | 'jar'
  | 'bottle'
  | 'carton'
  | 'cup'
  | 'bag'
  | 'block'
  | 'fresh'
  | 'frozen';

export type ScopeMode = 'household' | 'private';

export interface InventoryItem {
  id: string;
  name: string;
  quantity: number;
  amount: string;
  category: InventoryCategory;
  status: UrgencyStatus;
  shelfLifeDays: number;
  expiresAt: string;
  iconKey: string;
  customImageDataUrl?: string;
  photoVerified: boolean;
  addedAt: string;
  stock?: ItemStock;
  storageLocation?: StorageLocation;
  store?: string;
  priceEur?: number;
  tags?: string[];
  notes?: string;
  barcode?: string;
  scope?: ScopeMode;
}

export type PhotoCandidateSource =
  | 'catalog'
  | 'offer_db'
  | 'openfoodfacts'
  | 'openbeautyfacts'
  | 'openproductsfacts'
  | 'searxng'
  | 'studio';

export interface PhotoCandidate {
  id: string;
  title: string;
  brand: string;
  packaging: string;
  quantity: string;
  iconKey: string;
  imageUrl?: string;
  previewUrl?: string;
  packagingLabel?: string;
  source: PhotoCandidateSource;
  ean?: string;
  score: number;
  brandConflict: boolean;
  containerConflict: boolean;
  nonFoodMismatch?: boolean;
  autoVerify: boolean;
  reasons: string[];
}

export interface CatalogEntry {
  id: string;
  ean: string;
  name: string;
  brand: string;
  quantityLabel: string;
  category: InventoryCategory;
  packaging: string;
  store: string;
  defaultShelfLifeDays: number;
  imageUrl?: string;
  rawImagePath?: string;
  imageSource: string;
  verified: boolean;
  useCount: number;
  iconKey: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BarcodeLookupResult {
  found: boolean;
  ean: string;
  source: 'catalog' | 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts' | 'none';
  catalogId: string | null;
  name: string;
  brand: string;
  quantity: string;
  category: InventoryCategory;
  packaging: string;
  store: string;
  shelfLifeDays: number;
  imageUrl: string;
  externalImageUrl?: string;
  rawImagePath?: string;
  verified: boolean;
  iconKey: string;
}

export interface StagedScanItem {
  name: string;
  quantity: number;
  amount: string;
  category: InventoryCategory;
  shelfLifeDays: number;
  priceEur: number;
  isOpened?: boolean;
  barcode?: string;
  bbox?: [number, number, number, number];
}

export interface StagedScanEntry {
  id: string;
  scanType: 'receipt' | 'product' | 'flyer';
  sourceLabel: string;
  createdAt: string;
  items: StagedScanItem[];
  offers: Omit<WeeklyOffer, 'id'>[];
  cookingTotalEur: number;
  snacksTotalEur: number;
  otherFoodTotalEur: number;
  excludedNote: string;
  previewDataUrl?: string;
  previewDataUrls?: string[];
  rawOcrText?: string;
  receiptDate?: string;
  printedTotalEur?: number;
  parsedItemsTotalEur?: number;
  reconciledTotalEur?: number;
  checksumStatus?: 'matched' | 'mismatch' | 'unknown';
  checksumDiffEur?: number;
  ocrEngine?: string;
}

export interface WeeklyOffer {
  id: string;
  store: string;
  product: string;
  price: number;
  originalPrice?: number;
  unit: string;
  basePrice: string;
  validFrom?: string;
  validUntil: string;
  saleLabel?: string;
  note?: string;
  tags?: string[];
  requiresApp?: boolean;
  appProgram?: string;
  nonAppPrice?: number;
  offerCategory: OfferCategory;
  weekKey: string;
  iconKey?: string;
  imageUrl?: string;
}

export interface RecipeIngredient {
  name: string;
  amount: string;
  amountNoScale: string;
  status: 'vorrat' | 'ersetzt' | 'fehlt' | 'optional_weggelassen';
}

export type MealSlotType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'custom';
export type MealSlotIconKey =
  | 'sunrise'
  | 'coffee'
  | 'sun'
  | 'utensils'
  | 'moon'
  | 'apple'
  | 'flame'
  | 'clock';
export type DayScheduleType = 'workday' | 'free' | 'homeoffice' | 'shift_busy' | 'flexible_focus';
export type ShiftPreset =
  | 'standard'
  | 'flexible_focus'
  | 'homeoffice_hybrid'
  | 'part_time'
  | 'early_shift'
  | 'late_shift'
  | 'night_shift'
  | 'custom';

export interface NutrientProfile {
  protein: 'low' | 'medium' | 'high';
  fiberVeggies: 'low' | 'medium' | 'high';
  carbsEnergy: 'low' | 'medium' | 'high';
  healthyFats?: boolean;
  micronutrients: string[];
  approxKcal?: number;
}

export interface MealIngredientDetail {
  name: string;
  amount: string;
  status: 'vorrat' | 'ersetzt' | 'fehlt' | 'optional';
  necessary: boolean;
  alreadyInWeekShopping?: boolean;
  pantryMatchName?: string;
  pantryAvailableAmount?: string;
  substituteWith?: string;
  substituteNote?: string;
  offerMatch?: {
    store: string;
    product: string;
    price: number;
    isFavoriteStore?: boolean;
    distanceKm?: number;
    distanceIsStale?: boolean;
    isStaleOffer?: boolean;
  };
}

export interface MealSlotConfig {
  id: string;
  slotType: MealSlotType;
  /** Optionaler Filter, welche Rezept-Kategorien in diesem Slot zulässig sind (z. B. Frühstück im Mittagsslot). */
  allowedMealTypes?: MealSlotType[];
  label: string;
  time: string;
  iconKey: MealSlotIconKey;
  enabled: boolean;
  workdayRule: 'simple' | 'quick' | 'normal' | 'batch_reheat';
  freeDayRule: 'simple' | 'quick' | 'normal' | 'elaborate';
  maxWorkdayMinutes: number;
  maxFreeDayMinutes: number;
}

export interface WorkScheduleConfig {
  preset: ShiftPreset;
  /** Keys '1' (Montag) bis '7' (Sonntag). */
  weekdayTypes: Record<string, DayScheduleType>;
  /** Optionale deaktivierte Essenszeiten pro Wochentag ('1'..'7' -> Liste von MealSlotConfig.id). */
  weekdayDisabledSlots?: Record<string, string[]>;
  /** Datums-spezifische Tagesrhythmus-Überschreibungen ('YYYY-MM-DD' -> DayScheduleType) für Woche 2 / konkrete Tage. */
  dateScheduleTypes?: Record<string, DayScheduleType>;
  /** Datums-spezifische deaktivierte Essenszeiten ('YYYY-MM-DD' -> Slot-IDs); leeres Array bedeutet explizit alle aktiv. */
  dateDisabledSlots?: Record<string, string[]>;
  /** Datums-spezifische Abwesenheits- / Auswärts-Markierung ('YYYY-MM-DD'). */
  dateAwayModes?: Record<string, 'away' | 'eating_out'>;
  /** Datums-spezifische Personenzahl ('YYYY-MM-DD' -> Portionen). */
  dateServings?: Record<string, number>;
  /** Datums- & mahlzeitenspezifische Portionen ('YYYY-MM-DD' -> { [slotId]: Portionen }). */
  dateSlotServings?: Record<string, Record<string, number>>;
  /** Datums- & mahlzeitenspezifische Abwesenheits-/Auswärts-Markierung ('YYYY-MM-DD' -> { [slotId]: 'away' | 'eating_out' }). */
  dateSlotAwayModes?: Record<string, Record<string, 'away' | 'eating_out'>>;
  /** Datums- & mahlzeitenspezifische Zeit-Überschreibung ('YYYY-MM-DD' -> { [slotId]: 'busy' | 'relaxed' }). */
  dateSlotPaceModes?: Record<string, Record<string, 'busy' | 'relaxed'>>;
}

export interface StorePlaceMeta {
  store: string;
  isFavorite: boolean;
  distanceKm?: number;
  /** True when distance is a placeholder/estimate or older than the freshness threshold. */
  distanceIsStale: boolean;
  distanceUpdatedAt?: string;
  travelNote?: string;
}

export type SlotConsumptionStatus = 'planned' | 'eaten' | 'skipped' | 'ate_other';

export interface CustomDishIngredient {
  name: string;
  amount?: string;
}

export interface FavoriteDishEntry {
  id: string;
  title: string;
  isQuickOrFrozen?: boolean;
  prepMinutes?: number;
  preferredSlotType?: MealSlotType;
  ingredients?: CustomDishIngredient[];
}

export interface PlannedMealSlot {
  id: string;
  slotId: string;
  slotType: MealSlotType;
  label: string;
  time: string;
  iconKey: MealSlotIconKey;
  title: string;
  prepTime: string;
  prepMinutes: number;
  servings: number;
  estimatedCostEur: number;
  storeHint: string;
  whyGoodForSlot: string;
  usedFromPantry: string[];
  buyItems: string[];
  ingredientDetails?: MealIngredientDetail[];
  customIngredients?: CustomDishIngredient[];
  consumptionStatus?: SlotConsumptionStatus;
  actualEatenTitle?: string;
  pantryDeducted?: boolean;
  steps?: string[];
  sourceTitle?: string;
  sourceUrl?: string;
  nutrients?: NutrientProfile;
  isQuickAdd?: boolean;
  isBatchLeftover?: boolean;
  /** Fest eingeplantes Wunschrezept aus „Vorgemerkt“ (darf vom Optimizer nicht überschrieben werden). */
  isReserved?: boolean;
  reservedRecipeId?: string;
}

export interface RecipeCard {
  id: string;
  title: string;
  prepTime: string;
  prepMinutes: number;
  servings: number;
  dietTags: string[];
  cuisine: string;
  cookingStyles?: string[];
  spiceLevel?: SpiceLevel;
  difficulty?: 'einfach' | 'mittel' | 'anspruchsvoll';
  tags?: string[];
  mealTypes?: MealSlotType[];
  isQuickSnack?: boolean;
  /** Kennzeichnet Fertig-/TK-/Aufwärmgerichte (z. B. TK-Pizza, Flammkuchen, TK-Pfanne). */
  isConvenienceMeal?: boolean;
  nutrients?: NutrientProfile;
  whyGoodHint?: string;
  requiredEquipment: string[];
  estimatedExtraCostEur: number;
  summary: string;
  ingredients: RecipeIngredient[];
  steps: string[];
  usedIngredients: string[];
  missingIngredients: string[];
  equipmentNotes: string;
  sourceTitle: string;
  sourceUrl: string;
  isDirectSource?: boolean;
  allergens?: string[];
  occasionTags?: string[];
  dishesCount?: 'one_pot' | 'normal' | 'multi';
  isGuestFriendly?: boolean;
  isCustom?: boolean;
  imageUrl?: string;
  updatedAt?: string;
  requiresMultiDayPrep?: boolean;
  prepLeadDays?: number;
  targetReadyDate?: string;
  prepSteps?: Array<{ dayOffset: number; label: string; activeMinutes: number; restNote?: string }>;
}

export interface RecipeImportResponse {
  recipe: RecipeCard;
  importMethod: 'jsonld' | 'llm';
  warning?: string;
}

export interface RecipeVerifyHit {
  title: string;
  url: string;
  snippet: string;
  engine: string;
  isDirect: boolean;
  domain: string;
  verifiedSchema: boolean;
}

export interface PlannedRecipe {
  id: string;
  cookDate: string;
  priority: 'hoch' | 'normal';
  recipe: RecipeCard;
}

export interface ReservedRecipe {
  id: string;
  recipe: RecipeCard;
  preferredDateIso?: string;
  preferredSlotType?: MealSlotType;
  servings?: number;
  addedAt: string;
}

export interface CookedRecipeLog {
  id: string;
  cookedAt: string;
  recipe: RecipeCard;
  deductedItems: string[];
}

export interface DailyNutrientSummary {
  proteinScore: number;
  veggieScore: number;
  energyScore: number;
  missingCoveredByDinner: string[];
  summaryText: string;
}

export interface MealPlanDay {
  day: string;
  dateIso: string;
  mealTitle: string;
  prepTime: string;
  servings: number;
  estimatedCostEur: number;
  storeHint: string;
  usedFromPantry: string[];
  buyItems: string[];
  note?: string;
  scheduleType?: DayScheduleType;
  slots?: PlannedMealSlot[];
  /** Slot-IDs (aus MealSlotConfig.id), die an diesem konkreten Tag bewusst ausgesetzt sind. */
  disabledSlotIds?: string[];
  dailyNutrientSummary?: DailyNutrientSummary;
  /** Lebenszyklus dieses einzelnen Tages ('active' = bestätigt/gestartet & weich gesperrt, 'draft' = neuer Entwurf). */
  planStatus?: 'active' | 'draft';
  /** Optionale Zyklus-ID zur Trennung zwischen aktivem Plan und angehängtem Folge-Entwurf. */
  planCycleId?: string;
}

export type PlanStapleStatus = 'stocked' | 'buy_offer_now' | 'waiting_for_offer';

export type StapleGroup = 'kueche' | 'haarpflege_bad' | 'reinigung_papier' | 'sonstiges';
export type StapleBuyStrategy = 'only_offer' | 'always_when_low';

export interface PlanStapleAdvisory {
  ruleId: string;
  name: string;
  defaultAmount: string;
  category: InventoryCategory;
  preferredStore?: string;
  group?: StapleGroup;
  liked?: boolean;
  preferredVariant?: string;
  buyStrategy?: StapleBuyStrategy;
  currentQuantity: number;
  minQuantity: number;
  missingQuantity: number;
  status: PlanStapleStatus;
  offerMatch?: {
    store: string;
    product: string;
    price: number;
    originalPrice?: number;
    discountPct: number;
    unit: string;
    isFavoriteStore?: boolean;
    distanceKm?: number;
    distanceIsStale?: boolean;
    isStaleOffer?: boolean;
    isCheapOffer: boolean;
  };
  reason: string;
}

export type PlanScenarioKey =
  | 'simple_basic'
  | 'balanced_pantry'
  | 'empty_fridge'
  | 'strict_budget'
  | 'batch_focus'
  | 'high_protein'
  | 'guests_weekend';

export interface PlanConstraintReport {
  budgetRespected: boolean;
  dietaryRespected: boolean;
  equipmentRespected: boolean;
  occasionMatchesCount: number;
  rescuedUrgentCount: number;
  pantryUrgentUsedCount?: number;
  pantryZeroCostDays?: number;
  offersMatchedCount?: number;
  strictBudgetEnforced?: boolean;
  budgetOverrunEur?: number;
  notes: string[];
}

export type ShoppingCadenceMode = 'auto_fresh' | 'twice_weekly' | 'weekly_once' | 'custom_days';

export interface ShoppingScheduleConfig {
  mode: ShoppingCadenceMode;
  /** Bevorzugte Wochentage ('1' = Mo .. '7' = So) für feste Einkaufstage. */
  preferredWeekdays?: string[];
  /** Vom Nutzer manuell gesetzte Einkaufsdaten ('YYYY-MM-DD'). */
  customTripDates?: string[];
}

export type FreshnessTier =
  | 'ultra_fresh'
  | 'fresh_chilled'
  | 'hardy_produce'
  | 'frozen'
  | 'pantry';

export interface PlannedShoppingTrip {
  id: string;
  tripIndex: number;
  dateIso: string;
  dayLabel: string;
  reason: string;
  stores: string[];
  itemKeys: string[];
  estimatedEur: number;
  freshCount: number;
  pantryCount: number;
  coversFromIso: string;
  coversToIso: string;
  isOfferAligned?: boolean;
  isUserPinned?: boolean;
  freshnessWarning?: string;
  closedDayWarning?: string;
  specialHoursNote?: string;
}

export interface PlannedShoppingUsage {
  dateIso: string;
  dayLabel: string;
  slotLabel: string;
  recipeTitle: string;
  amount: string;
  servings: number;
  reusedPack?: boolean;
}

export interface PlannedShoppingItem {
  key: string;
  baseKey?: string;
  name: string;
  productLabel?: string;
  offerUnit?: string;
  store: string;
  priceEur: number;
  quantity?: number;
  isOffer: boolean;
  usedInMeals: string[];
  usages?: PlannedShoppingUsage[];
  estimatedPackUses?: number;
  totalNeededLabel?: string;
  packCoverageNote?: string;
  freshnessTier?: FreshnessTier;
  freshnessDays?: number;
  freshnessLabel?: string;
  plannedBuyDate?: string;
  plannedBuyLabel?: string;
  plannedTripId?: string;
  firstUseDateIso?: string;
  lastUseDateIso?: string;
  freshnessWarning?: string;
}

export interface MealPlanOfferOverride {
  store: string;
  productLabel: string;
  priceEur: number;
  isOffer: boolean;
}

export type PlannedShoppingRowAction =
  | 'add'
  | 'skip_once'
  | 'exclude_always'
  | 'have'
  | 'favorite'
  | 'snooze';

export interface MealPlan {
  weekKey: string;
  weekSummary: string;
  detourRecommendation: string;
  estimatedTotalEur: number;
  days: MealPlanDay[];
  plannedShoppingList?: PlannedShoppingItem[];
  shoppingTrips?: PlannedShoppingTrip[];
  shoppingSchedule?: ShoppingScheduleConfig;
  skippedBuyKeys?: string[];
  mustIncludePantryIds?: string[];
  unschedulablePantryIds?: string[];
  offerOverrides?: Record<string, MealPlanOfferOverride>;
  planDaysCount?: number;
  planBudgetEur?: number;
  defaultServings?: number;
  appliedStores?: string[];
  slotConfigs?: MealSlotConfig[];
  generatedAt?: string;
  usedOfferCount?: number;
  stapleAdvisories?: PlanStapleAdvisory[];
  strictCheapOffersOnly?: boolean;
  lifePreset?: ShiftPreset;
  focusBatchMode?: boolean;
  tightBudgetMode?: boolean;
  scenario?: PlanScenarioKey;
  pantrySnapshotSignature?: string;
  appliedOccasionRules?: string[];
  constraintReport?: PlanConstraintReport;
  planningStrategy?: 'diversity' | 'budget_pantry';
  diversityFocus?: DiversityFocus;
  reviewStatus?: 'draft' | 'confirmed';
  confirmedAt?: string;
  /** True wenn ein bereits bestätigter Plan entsperrt und bearbeitet wurde, ohne die Einkaufsliste neu abzugleichen. */
  hasUnappliedShoppingDiff?: boolean;
  /** Schnappschuss der vorgemerkten Wunschrezepte dieses Plans (bleibt beim Bearbeiten erhalten). */
  reservedRecipesSnapshot?: ReservedRecipe[];
  /** Hinweise, falls vorgemerkte Rezepte verschoben oder nicht eingeplant werden konnten. */
  reservedWarnings?: string[];
  /** IDs von vorgemerkten Rezepten, die mangels freier Slots nicht eingeplant werden konnten. */
  unassignedReservedIds?: string[];
  /** Anzahl der Angebots-Datensätze, die für den geplanten Zeitraum vorlagen. */
  offersMatchedWindowCount?: number;
}

export interface MealPlanChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  followUpChips?: string[];
  proposedDays?: MealPlanDay[];
  proposedSummary?: string;
  shoppingSuggestions?: Array<{ item: string; store?: string; note?: string }>;
  appliedAt?: string;
}

export type ShoppingAction = 'keep' | 'have' | 'remove' | 'exclude';
export type ShoppingPriority = 'hoch' | 'normal' | 'niedrig';

export interface ShoppingItem {
  id: string;
  item: string;
  baseItem: string;
  store: string;
  category: InventoryCategory;
  offerStore?: string;
  offerProduct?: string;
  offerPrice?: number;
  priority?: ShoppingPriority;
  note?: string;
  plannedBuyDate?: string;
  plannedBuyLabel?: string;
  checked: boolean;
  iconKey?: string;
  imageUrl?: string;
  scope?: ScopeMode;
}

export interface ExpenseEntry {
  id: string;
  source: string;
  amountEur: number;
  budgetCategory: BudgetCategory;
  note: string;
  spentAt: string;
  scope?: ScopeMode;
}

export interface ArchivedReceipt {
  id: string;
  sourceLabel: string;
  scannedAt: string;
  cookingTotalEur: number;
  snacksTotalEur: number;
  otherFoodTotalEur: number;
  excludedNote: string;
  items: { name: string; quantity: number; amount: string; priceEur: number }[];
}

export interface ExcludedRule {
  id: string;
  itemName: string;
  mode: 'never' | 'snooze' | 'max_per_week';
  snoozeUntil?: string;
  maxPerWeek?: number;
}

export interface DisplayPreferences {
  density: DisplayDensity;
  inventory: {
    showCategory: boolean;
    showPackaging: boolean;
    showExpiry: boolean;
    showStockBreakdown: boolean;
    showTotalWeight: boolean;
    showLocation: boolean;
    showStore: boolean;
    showPrice: boolean;
    showTags: boolean;
    showNotes: boolean;
    showAddedAt: boolean;
  };
  offers: {
    showPhoto: boolean;
    showUnitPrice: boolean;
    showPackaging: boolean;
    showCategory: boolean;
    showDiscount: boolean;
    showValidity: boolean;
    showSaleLabel: boolean;
  };
  cooking: {
    showSummary: boolean;
    showIngredients: boolean;
    showEquipmentNote: boolean;
    showTags: boolean;
    showCost: boolean;
    showSource: boolean;
  };
  planner: {
    showPantryItems: boolean;
    showBuyItems: boolean;
    showCost: boolean;
    showPrepTime: boolean;
    showStoreHint: boolean;
    showShoppingPhotos: boolean;
    showShoppingCategory: boolean;
    showShoppingPrice: boolean;
    showShoppingNote: boolean;
  };
  budget: {
    showWeeklyPace: boolean;
    showDailyPace: boolean;
    showCategory: boolean;
    showNote: boolean;
    showProgressBar: boolean;
  };
  inbox: {
    showCategory: boolean;
    showPackaging: boolean;
    showPrice: boolean;
    showOpenedFlag: boolean;
  };
}

export type StorageTier = 'tiny' | 'small' | 'medium' | 'large';
export type CookingRhythm = 'batch' | 'fresh' | 'mixed' | 'quick';
export type StockUpMode = 'aggressive_dry' | 'balanced' | 'minimal' | 'off';
export type LlmPowerMode = 'eco' | 'balanced' | 'full';

export interface StorageContainer {
  id: string;
  label: string;
  volumeMl: number;
  count: number;
  freezerSafe: boolean;
  microwaveSafe: boolean;
  leakProof: boolean;
  ovenSafe: boolean;
}

export interface StorageProfile {
  dry: 'small' | 'medium' | 'large';
  fridge: 'small' | 'medium' | 'large';
  freezer: StorageTier;
  fridgeMaxBoxes: number;
  freezerMaxBoxes: number;
}

export interface StockUpStrategy {
  mode: StockUpMode;
  monthlyReservePercent: number;
  minDryDiscountPercent: number;
  minFreshDiscountPercent: number;
}

export interface LlmPowerProfile {
  mode: LlmPowerMode;
  /** 0 = Ollama decides automatically; > 0 caps CPU thread count to limit PSU load. */
  maxThreads: number;
  cooldownSeconds: number;
  maxPromptTokens: number;
  batchSameModel: boolean;
  /** Optional Phase 4 Dual-LLM mode: run compact model on CPU/RAM in parallel with VRAM GPU tasks. */
  dualLlmEnabled?: boolean;
  ramModel?: string;
  ramMinFreeMb?: number;
}

export type CalendarDayMode =
  | 'normal'
  | 'batch'
  | 'quick_reheat'
  | 'guests'
  | 'shopping'
  | 'away'
  | 'eating_out'
  | 'empty_fridge';

export type ServingsMode = 'cook_fresh_for_n' | 'use_prepped_for_n';

export interface CalendarDayEntry {
  dateIso: string;
  dayMode: CalendarDayMode;
  dayScheduleType?: DayScheduleType;
  servings: number;
  servingsMode: ServingsMode;
  /** True when the user does not want stored food consumed or cooked on this date. */
  skipStorageConsumption: boolean;
  plannedTitle?: string;
  componentId?: string;
  freshBase?: string;
  cookTime?: string;
  mealSlots?: PlannedMealSlot[];
  /** Überschreibt an diesem Datum die aktiven Essenszeiten (Slot-IDs, die ausgesetzt werden). */
  disabledSlotIds?: string[];
  hasShopping?: boolean;
  shoppingStore?: string;
  shoppingTime?: string;
  needsThawReminder?: boolean;
  note?: string;
}

export type ComponentKind = 'sauce' | 'soup' | 'curry' | 'protein' | 'base' | 'meal' | 'other';
export type ComponentStorage = 'fridge' | 'freezer' | 'pantry';

export interface CookedComponent {
  id: string;
  name: string;
  kind: ComponentKind;
  portionsTotal: number;
  portionsRemaining: number;
  volumePerPortionMl: number;
  containerId?: string;
  containerVolumeMl: number;
  containerCount: number;
  storage: ComponentStorage;
  cookedAt: string;
  expiresAt: string;
  suggestedBases: string[];
  notes?: string;
}

export interface ApplianceSpecEntry {
  key: string;
  label: string;
  value: string;
  estimated?: boolean;
}

export interface ApplianceProfile {
  id: string;
  name: string;
  category: string;
  brand?: string;
  equipmentKey?: string;
  confirmed: boolean;
  confidence?: number;
  specs: ApplianceSpecEntry[];
  notes?: string;
  addedAt: string;
}

export interface ApplianceQuestion {
  key: string;
  label: string;
  unit?: string;
  options: string[];
  estimatedValue: string;
  helpText?: string;
}

export interface ApplianceIdentifyResult {
  name: string;
  category: string;
  brand: string;
  equipmentKey: string;
  confidence: number;
  needsFollowup: boolean;
  summary: string;
  specs: ApplianceSpecEntry[];
  questions: ApplianceQuestion[];
}

export type PhotoMode = 'real_only' | 'all' | 'icons_only';

export type OfferSourceStatus =
  | 'ok'
  | 'no_offers'
  | 'blocked'
  | 'js_only'
  | 'unsupported'
  | 'unreachable'
  | 'limit_reached';

export interface CustomStoreSource {
  id: number;
  name: string;
  flyerUrl: string;
  searchQuery: string;
  enabled: boolean;
  createdAt?: string;
  lastProbeStatus?: OfferSourceStatus;
  lastProbeNote?: string;
}

export interface OfferStoreReport {
  store: string;
  rawCount: number;
  savedCount: number;
  sourcesUsed: string[];
  pagesFetched: number;
  imagesCached: number;
  truncated: boolean;
  status?: OfferSourceStatus;
  error: string;
  note: string;
}

export interface OfferProbeResult {
  store: string;
  status: OfferSourceStatus;
  sourceLabel: string;
  offerCount: number;
  sampleOffers: WeeklyOffer[];
  message: string;
}

export interface OfferFetchReport {
  week_key: string;
  fetchedAt?: string;
  total: number;
  cached_images?: number;
  errors: string[];
  storeReports?: OfferStoreReport[];
}

export type OfferExclusionGroupKey =
  | 'pets'
  | 'baby'
  | 'alcohol_tobacco'
  | 'meat_poultry'
  | 'fish_seafood'
  | 'dairy_eggs'
  | 'sweets_snacks'
  | 'soft_drinks_energy'
  | 'fashion_textiles'
  | 'diy_garden_auto'
  | 'tech_living';

export interface OfferExclusionPreferences {
  excludedGroups: OfferExclusionGroupKey[];
  excludedKeywords: string[];
}

export type TasteSignalType =
  | 'dish_cooked'
  | 'dish_planned'
  | 'dish_liked'
  | 'dish_swapped'
  | 'cuisine_used'
  | 'ingredient_snoozed'
  | 'store_shopped';

export type PreferenceSuggestionKind =
  | 'add_preferred_food'
  | 'add_cuisine'
  | 'promote_exclusion'
  | 'add_dislike'
  | 'add_store'
  | 'adjust_prep_time';

export interface PreferenceSuggestion {
  id: string;
  key: string;
  kind: PreferenceSuggestionKind;
  targetValue: string;
  title: string;
  reason: string;
  createdAt: string;
}

export interface TasteMemoryState {
  counts: Record<string, number>;
  recentPrepMinutes: number[];
  snoozedUntil: Record<string, string>;
  dismissedKeys: string[];
}

export type SavingsKind =
  | 'offer_discount'
  | 'basket_swap'
  | 'rescued_food'
  | 'home_cooked'
  | 'manual_goal';

export interface SavingsEntry {
  id: string;
  dateIso: string;
  kind: SavingsKind;
  amountEur: number;
  label: string;
  store?: string;
  note?: string;
  scope?: ScopeMode;
}

export interface StapleRule {
  id: string;
  name: string;
  minQuantity: number;
  defaultAmount: string;
  category: InventoryCategory;
  preferredStore?: string;
  enabled: boolean;
  group?: StapleGroup;
  liked?: boolean;
  preferredVariant?: string;
  buyStrategy?: StapleBuyStrategy;
  note?: string;
}

export interface ExpiryNotificationPreferences {
  enabled: boolean;
  notifyCritical: boolean;
  notifySoon: boolean;
  notifyThaw: boolean;
  lastNotifiedDate?: string;
}

export interface PrivacyPreferences {
  maskAmountsOnHome: boolean;
  hideSensitiveNotes: boolean;
  excludeExternalImageEnrichment: boolean;
  localOnlyStrict: boolean;
  defaultScope: ScopeMode;
  autoPurgeReceiptsDays: number;
  /** Keep local browser cache stripped of base64 photos & redundant server history. */
  lowDeviceStorage?: boolean;
}

export type MobileStartTab = 'shopping' | 'inventory' | 'cook' | 'camera';
export type ThemeId = 'bordeaux' | 'midnight' | 'forest' | 'light';

export type DishwashingTolerance = 'low_effort' | 'balanced' | 'any';
export type NutritionFocus =
  | 'balanced'
  | 'high_protein'
  | 'veggie_rich'
  | 'low_carb'
  | 'budget_comfort';
export type MorningHabit =
  | 'quick_sweet'
  | 'savory_protein'
  | 'porridge_oats'
  | 'coffee_only';

export interface OccasionPreferenceRule {
  id: string;
  product: string;
  occasion: string;
  category?: string;
  enabled: boolean;
}

export type DiversityFocus = 'dinner' | 'main' | 'all' | 'relaxed';

export interface UserPreferences {
  theme?: ThemeId;
  onboardingCompleted?: boolean;
  diet: string;
  cuisines: string[];
  cookingStyles?: string[];
  dietaryTags?: string[];
  preferredFoods?: string[];
  favoriteDairyMilk?: string[];
  favoriteCheeses?: string[];
  occasionRules?: OccasionPreferenceRule[];
  dishwashingTolerance?: DishwashingTolerance;
  nutritionFocus?: NutritionFocus;
  morningHabit?: MorningHabit;
  convenienceMode?: 'busy_only' | 'always' | 'off';
  diversityFocus?: DiversityFocus;
  strictBudgetEnforcement?: boolean;
  weeklyRepeatLimit?: number;
  spiceLevel?: SpiceLevel;
  skillLevel?: SkillLevel;
  dislikes: string;
  servings: number;
  maxPrepMinutes: number;
  weekendMaxPrepMinutes?: number;
  planLeftovers?: boolean;
  cookingRhythm?: CookingRhythm;
  containers?: StorageContainer[];
  storageProfile?: StorageProfile;
  stockUpStrategy?: StockUpStrategy;
  llmPowerProfile?: LlmPowerProfile;
  photoMode?: PhotoMode;
  mobileStartTab?: MobileStartTab;
  defaultShoppingStore?: string;
  adaptivePromptsEnabled?: boolean;
  defaultOpenShelfLifeDays?: number;
  expiryWarningDays?: number;
  expiryNotifications?: ExpiryNotificationPreferences;
  assumeBasicPantry?: boolean;
  customTags?: string[];
  customInventoryCategories?: string[];
  customBudgetCategories?: string[];
  monthlySavingsGoalEur?: number;
  eatingOutBaselineEur?: number;
  privacy?: PrivacyPreferences;
  locationHint: string;
  postalCode: string;
  city: string;
  nearbyAreas: string;
  radiusKm: number;
  aldiRegion: AldiRegion;
  federalState?: GermanFederalState;
  reweMarketId: string;
  selectedStores: string[];
  includeSnacksInOffers: boolean;
  includeNonFoodInOffers: boolean;
  offerExclusions?: OfferExclusionPreferences;
  recipeModel?: string;
  visionModel?: string;
  display?: DisplayPreferences;
  mealSlots?: MealSlotConfig[];
  workSchedule?: WorkScheduleConfig;
  shoppingSchedule?: ShoppingScheduleConfig;
  storePlaces?: Record<string, StorePlaceMeta>;
  offersStaleAfterDays?: number;
  defaultPlanDays?: number;
  favoriteDishes?: FavoriteDishEntry[];
  unitSystem?: 'metric' | 'imperial';
  storeAisleOrders?: Record<string, string[]>;
}

export interface QueueJobNotice {
  id: string;
  label: string;
  model: string;
  position: number;
  remainingS: number;
}

export interface AppState {
  inventory: InventoryItem[];
  inventoryView: InventoryViewStyle;
  inbox: StagedScanEntry[];
  offers: WeeklyOffer[];
  customStores?: CustomStoreSource[];
  lastOfferFetchReport?: OfferFetchReport | null;
  plannedRecipes: PlannedRecipe[];
  reservedRecipes?: ReservedRecipe[];
  cookedRecipes: CookedRecipeLog[];
  customRecipes?: RecipeCard[];
  activeCookRecipeId: string | null;
  checkedCookSteps: Record<string, boolean>;
  mealPlan: MealPlan;
  mealPlanChat?: MealPlanChatMessage[];
  shoppingList: ShoppingItem[];
  calendarDays: CalendarDayEntry[];
  cookedComponents: CookedComponent[];
  appliances: ApplianceProfile[];
  budgetLimits: Record<BudgetCategory, number>;
  expenses: ExpenseEntry[];
  receipts: ArchivedReceipt[];
  savingsLog?: SavingsEntry[];
  stapleRules?: StapleRule[];
  excludedRules: ExcludedRule[];
  preferenceSuggestions?: PreferenceSuggestion[];
  tasteMemory?: TasteMemoryState;
  equipment: Record<string, boolean>;
  preferences: UserPreferences;
  replanNotice: string | null;
  historyResetVersion?: number;
}
