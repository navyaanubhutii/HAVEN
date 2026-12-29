export type ExpiryStatus = 'fresh' | 'use_soon' | 'expiring_today' | 'expired' | 'unknown';

export type ExpirySource = 'manufacturer_verified' | 'user_entered' | 'estimated' | 'unknown';

export type Category =
  | 'Dairy'
  | 'Vegetables'
  | 'Fruits'
  | 'Grains'
  | 'Pulses'
  | 'Bakery'
  | 'Snacks'
  | 'Beverages'
  | 'Spices'
  | 'Meat & Seafood'
  | 'Frozen Foods'
  | 'Household Essentials'
  | 'Household'
  | 'Other';

export const ALL_CATEGORIES: Exclude<Category, 'Household'>[] = [
  'Dairy',
  'Vegetables',
  'Fruits',
  'Grains',
  'Pulses',
  'Bakery',
  'Snacks',
  'Beverages',
  'Spices',
  'Meat & Seafood',
  'Frozen Foods',
  'Household Essentials',
  'Other',
];

export type StorageLocation = 'Fridge' | 'Freezer' | 'Pantry' | 'Cabinet';

export const STORAGE_LOCATIONS: StorageLocation[] = ['Fridge', 'Freezer', 'Pantry', 'Cabinet'];

export const COMMON_UNITS = ['pcs', 'pack', 'kg', 'g', 'L', 'ml', 'bottle', 'box', 'can', 'jar', 'dozen', 'bunch'];

export interface InventoryItem {
  id: string;
  name: string;
  category: Category;
  quantity: number;
  unit: string;
  purchaseDate: string;
  expiryDate: string;
  storageLocation: StorageLocation;
  price?: number; // Optional explicit purchase price (total item price)
  unitPrice?: number;
  currency?: string;
  status: ExpiryStatus;
  daysRemaining: number | null;
  isEstimatedExpiry?: boolean; // True if Haven estimated date; False if user/manufacturer provided
  expirySource?: ExpirySource;
}

export interface WasteHistoryItem {
  id: string;
  itemName: string;
  category: string;
  quantity: number;
  unit: string;
  price?: number;
  actionType: 'used_before_expiry' | 'wasted';
  loggedAt: string;
}

export type ParseConfidence = 'high' | 'medium' | 'low';

export type CategorySource = 'keyword_rule' | 'product_rule' | 'csv_column' | 'user_selected' | 'default_other';

export type DuplicateAction = 'add_separate' | 'combine' | 'skip';

export interface ExtractedScanItem {
  id?: string;
  name: string;
  normalizedName?: string;
  category: Category;
  categorySource?: CategorySource;
  categoryReason?: string;
  quantity: number;
  unit: string;
  unitPrice?: number | null;
  totalPrice?: number | null;
  currency?: string | null;
  purchaseDate: string;
  expiryDate: string;
  expirySource: ExpirySource;
  expiryBasis?: string;
  expiryNote?: string;
  isEstimatedExpiry: boolean;
  storageLocation: StorageLocation;
  storageSource?: string;
  ocrConfidence: number | null; // Real Tesseract confidence [0,1] or null for text/CSV
  parseConfidence: ParseConfidence;
  parseNotes?: string[];
  needsReview?: boolean;
  rawLine?: string;
  confidence?: number; // Optional legacy field (never invented)
  // Duplicate resolution state managed in Review
  duplicateAction?: DuplicateAction;
  duplicateTargetId?: string;
  confirmedDifferentExpiryMerge?: boolean;
}

export interface ReceiptMetadata {
  merchantName: string | null;
  purchaseDate: string | null;
  effectivePurchaseDate: string;
  currency: string | null;
  receiptTotal: number | null;
  totalDiscountDetected: number | null;
  linesProcessed: number;
  metadataLinesSkipped: number;
}

export interface OCRDiagnostics {
  engine: string;
  tesseractVersion: string | null;
  language: string;
  meanConfidence: number | null;
  linesRecognized: number;
  preprocessingApplied: string[];
  imageDimensions: { width: number; height: number };
  elapsedMs: number;
}

export interface ScanExtractionResult {
  success: boolean;
  method: string;
  errorCode?: string | null;
  message?: string;
  detected_items: ExtractedScanItem[];
  receiptMeta?: ReceiptMetadata | null;
  ocrDiagnostics?: OCRDiagnostics | null;
  warnings?: string[];
}

export interface OCRStatusInfo {
  available: boolean;
  engine: string;
  tesseractVersion: string | null;
  configuredLanguage: string;
  availableLanguages: string[];
  languageInstalled: boolean;
  opencvAvailable: boolean;
  timeoutSeconds: number;
  maxScanBytes: number;
  message?: string;
}

export interface DuplicateCandidate {
  existingItem: InventoryItem;
  reason: string;
  unitsCompatible: boolean;
  differentExpiry: boolean;
  matchScore: number; // internal ranking only, never shown as fabricated ML %
}

export interface ScanCommitOperation {
  action: DuplicateAction;
  item: ExtractedScanItem;
  targetItemId?: string;
  confirmedDifferentExpiryMerge?: boolean;
}

export interface RecipeIngredient {
  name: string;
  quantity: string;
  numericQuantity?: number;
  unit?: string;
  pantryItem?: string;
  pantryQuantity?: string;
  status?: ExpiryStatus;
}

export interface RecipeSubstitution {
  ingredient: string;
  alternative: string;
}

export interface Recipe {
  id: string;
  title: string;
  description: string;
  cuisine?: string;
  region?: string;
  country?: string;
  category?: string;
  source?: string;
  restingTimeMins?: number;
  difficulty?: string;
  equipment?: string[];
  mealSlots?: MealSlot[];
  prepTimeMins: number;
  cookTimeMins?: number;
  totalTimeMins?: number;
  servings?: number;
  dietaryType: string;
  dietaryTags?: string[];
  budgetTier?: 'budget' | 'balanced' | 'premium';
  primaryTargetIngredient: string;
  requiredIngredients?: RecipeIngredient[];
  usedIngredients: RecipeIngredient[];
  missingIngredients: RecipeIngredient[];
  instructions: string[];
  substitutions?: RecipeSubstitution[];
  allergyWarnings?: string[];
  pantryUtilizationPct?: number;
  expiringItemsUsed?: string[];
  rankingReasons?: string[];
  wasteReductionScore: number;
  matchScore?: number;
}

export type DayOfWeek =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snacks';

export interface MealPlanItem {
  id: string;
  dayOfWeek: DayOfWeek;
  mealSlot: MealSlot;
  recipeId?: string;
  recipeTitle: string;
  servings: number;
  baseServings?: number;
  ingredients: {
    name: string;
    numericQuantity: number;
    unit: string;
  }[];
  notes?: string;
}

export interface MealPlanShoppingDiff {
  toAdd: {
    name: string;
    category: string;
    quantity: number;
    unit: string;
    isEstimatedQuantity: boolean;
    reason: string;
    meals: string[];
  }[];
  alreadyInPantry: {
    name: string;
    requiredQuantity: number;
    unit: string;
    meals: string[];
  }[];
  alreadyOnShoppingList: {
    name: string;
    missingQuantity: number;
    unit: string;
    meals: string[];
  }[];
  overlapIngredientsCount: number;
}

export interface ReplenishmentPrediction {
  name: string;
  normalizedName: string;
  category: string;
  prediction: string;
  estimatedDaysUntilRunout: number | null;
  recommendedShoppingDate: string | null;
  suggestedQuantity: number | null;
  unit: string;
  confidence: 'high' | 'medium' | 'low' | 'insufficient';
  dataSufficiency: 'sufficient' | 'limited' | 'insufficient';
  supportingData: {
    currentQuantity: number;
    purchasedCount: number;
    consumedCount: number;
    wastedCount: number;
  };
  explanation: string;
}

export interface PredictionReport {
  dataSufficiency: 'sufficient' | 'limited' | 'insufficient';
  message: string;
  predictions: ReplenishmentPrediction[];
  frequentlyPurchased: {
    name: string;
    category: string;
    purchaseCount: number;
    activeQuantity: number;
    unit: string;
  }[];
  frequentlyWasted: {
    name: string;
    category: string;
    wastedCount: number;
    wastedQuantity: number;
    unit: string;
  }[];
  overbuyingAlerts: {
    name: string;
    reason: string;
    suggestion: string;
  }[];
  totalHistoryEvents: number;
}

export type CopilotClaimType =
  | 'verified_household'
  | 'calculated_stat'
  | 'estimated_prediction'
  | 'ai_recommendation';

export interface CopilotActionSuggestion {
  type: 'add_to_shopping_list';
  label: string;
  requiresConfirmation: boolean;
  payload: {
    name: string;
    quantity: number;
    unit: string;
    category: string;
  };
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  claimType?: CopilotClaimType;
  toolsUsed?: string[];
  provider?: string;
  llmActive?: boolean;
  actionSuggestion?: CopilotActionSuggestion | null;
  actionApplied?: boolean;
  recipeIds?:string[];
  navigationTarget?:'recipes'|'meal-planner';
  createdAt: string;
}

export interface HouseholdInsightHighlight {
  id: string;
  type: 'expiry' | 'recipe' | 'replenishment' | 'overbuying' | 'spending';
  message: string;
  basis: 'verified_household' | 'calculated_stat' | 'estimated_prediction';
  targetScreen: ScreenType;
}

export interface ShoppingItem {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  isAiSuggested: boolean;
  reason?: string;
  isCompleted: boolean;
}

export interface InsightsData {
  currencySymbol: string;
  totalFoodSaved: number;
  itemsRescuedCount: number;
  itemsWastedCount: number;
  mostFrequentlyWasted: string;
  wasteReductionPercentage: number;
  pantryHealthScore: number;
  co2AvoidedKg: number;
  waterSavedLiters: number;
}

export interface HouseholdProfile {
  name: string;
  language: 'en' | 'hi' | 'kn' | 'ta' | 'te';
  dietaryPrefs: string[];
  allergies?: string[];
  cuisinePrefs?: string[];
  budgetPreference?: 'budget' | 'balanced' | 'premium';
  membersCount: number;
}

export type AuthStatus =
  | 'initializing'
  | 'unauthenticated'
  | 'guest'
  | 'authenticated'
  | 'awaiting_verification'
  | 'password_recovery'
  | 'error';

export type HouseholdRole = 'owner' | 'admin' | 'member';

export interface UserProfileRecord {
  id: string;
  email: string | null;
  fullName: string | null;
  activeHouseholdId: string | null;
}

export interface HouseholdRecord {
  id: string;
  name: string;
  ownerId: string | null;
  timezone: string;
  preferredCurrency: string;
  role: HouseholdRole;
  membersCount: number;
}

export interface UserPreferencesRecord {
  language: 'en' | 'hi' | 'kn' | 'ta' | 'te';
  dietaryPrefs: string[];
  darkMode: boolean;
  allergies?: string[];
  cuisinePrefs?: string[];
  budgetPreference?: 'budget' | 'balanced' | 'premium';
}

export interface AuthSessionSummary {
  userId: string;
  email: string | null;
  emailVerified: boolean;
  fullName: string | null;
}

export interface GuestDataSummary {
  inventoryCount: number;
  shoppingCount: number;
  wasteCount: number;
  hasMeaningfulData: boolean;
  duplicateNamesCount: number;
}

export type ScreenType =
  | 'splash'
  | 'onboarding'
  | 'auth'
  | 'home'
  | 'pantry'
  | 'add-item'
  | 'scan'
  | 'scan-review'
  | 'recipes'
  | 'meal-planner'
  | 'copilot'
  | 'shopping'
  | 'insights'
  | 'profile';
