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
  status?: ExpiryStatus;
}

export interface Recipe {
  id: string;
  title: string;
  description: string;
  prepTimeMins: number;
  dietaryType: string;
  primaryTargetIngredient: string;
  usedIngredients: RecipeIngredient[];
  missingIngredients: RecipeIngredient[];
  instructions: string[];
  wasteReductionScore: number;
  matchScore?: number;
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
  | 'shopping'
  | 'insights'
  | 'profile';
