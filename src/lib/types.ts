export type TabKey =
  | 'vorrat'
  | 'inbox'
  | 'kochen'
  | 'angebote'
  | 'wochenplan'
  | 'budget'
  | 'einstellungen';

export type ViewMode = 'desktop' | 'mobile';
export type InventoryViewStyle = 'photos' | 'compact' | 'table';
export type InventorySortKey =
  | 'urgency'
  | 'expiry_asc'
  | 'expiry_desc'
  | 'name_asc'
  | 'name_desc'
  | 'category'
  | 'newest'
  | 'quantity';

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

export type FillLevelTag = 'voll' | '¾ voll' | '½ voll' | '¼ voll' | 'kleiner Rest';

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
}

export interface PhotoCandidate {
  id: string;
  title: string;
  brand: string;
  packaging: string;
  quantity: string;
  iconKey: string;
  imageUrl?: string;
  packagingLabel?: string;
  source: 'offer_db' | 'openfoodfacts' | 'searxng';
  score: number;
  brandConflict: boolean;
  containerConflict: boolean;
  autoVerify: boolean;
  reasons: string[];
}

export interface StagedScanItem {
  name: string;
  quantity: number;
  amount: string;
  category: InventoryCategory;
  shelfLifeDays: number;
  priceEur: number;
  isOpened?: boolean;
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
}

export interface WeeklyOffer {
  id: string;
  store: string;
  product: string;
  price: number;
  unit: string;
  basePrice: string;
  validUntil: string;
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

export interface RecipeCard {
  id: string;
  title: string;
  prepTime: string;
  prepMinutes: number;
  servings: number;
  dietTags: string[];
  cuisine: string;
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
}

export interface PlannedRecipe {
  id: string;
  cookDate: string;
  priority: 'hoch' | 'normal';
  recipe: RecipeCard;
}

export interface CookedRecipeLog {
  id: string;
  cookedAt: string;
  recipe: RecipeCard;
  deductedItems: string[];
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
}

export interface MealPlan {
  weekKey: string;
  weekSummary: string;
  detourRecommendation: string;
  estimatedTotalEur: number;
  days: MealPlanDay[];
}

export type ShoppingAction = 'keep' | 'have' | 'remove' | 'exclude';

export interface ShoppingItem {
  id: string;
  item: string;
  baseItem: string;
  store: string;
  category: InventoryCategory;
  offerStore?: string;
  offerPrice?: number;
  checked: boolean;
  iconKey?: string;
  imageUrl?: string;
}

export interface ExpenseEntry {
  id: string;
  source: string;
  amountEur: number;
  budgetCategory: BudgetCategory;
  note: string;
  spentAt: string;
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

export interface UserPreferences {
  diet: string;
  cuisines: string[];
  dislikes: string;
  servings: number;
  maxPrepMinutes: number;
  locationHint: string;
  postalCode: string;
  city: string;
  nearbyAreas: string;
  radiusKm: number;
  aldiRegion: AldiRegion;
  reweMarketId: string;
  selectedStores: string[];
  includeSnacksInOffers: boolean;
  includeNonFoodInOffers: boolean;
  recipeModel: string;
  visionModel: string;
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
  plannedRecipes: PlannedRecipe[];
  cookedRecipes: CookedRecipeLog[];
  activeCookRecipeId: string | null;
  checkedCookSteps: Record<string, boolean>;
  mealPlan: MealPlan;
  shoppingList: ShoppingItem[];
  budgetLimits: Record<BudgetCategory, number>;
  expenses: ExpenseEntry[];
  receipts: ArchivedReceipt[];
  excludedRules: ExcludedRule[];
  equipment: Record<string, boolean>;
  preferences: UserPreferences;
  replanNotice: string | null;
}
