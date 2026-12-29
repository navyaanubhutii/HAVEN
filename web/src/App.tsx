import {convertIngredientQuantity} from './kitchen/nutrition';
import {readKitchenPreferences,localLeftoverHistory,verifiedLeftoverIds} from './kitchen/workspace';
import {allocateIngredients} from './kitchen/availability';
import {canonicalIngredient} from './kitchen/ingredients';
import {PendingChanges} from './components/PendingChanges';
import {pendingKey,queueChange,readPending} from './services/pending';
import {HouseholdTools} from "./components/HouseholdTools";
import { householdAnswer } from './services/householdAnswers';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ScreenType,
  InventoryItem,
  ExtractedScanItem,
  Recipe,
  ShoppingItem,
  InsightsData,
  HouseholdProfile,
  WasteHistoryItem,
  ScanExtractionResult,
  ScanCommitOperation,
  MealPlanItem,
  CopilotMessage,
  CopilotActionSuggestion,
} from './types';
import {
  addDaysToISO,
  computeDaysAndStatus,
  computePantryHealthScore,
  getLocalTodayISO,
} from './services/store';
import { api } from './services/api';
import { AuthProvider } from './contexts/AuthContext';
import { useAuth } from './hooks/useAuth';
import {
  answerCopilotLocally,
  computeReplenishmentPredictions,
  generateDashboardInsights,
  recommendRecipes,
} from './services/intelligenceEngine';
import {
  addCloudMealPlanItem,
  deleteCloudMealPlanItem,
  fetchCloudMealPlan,
  loadGuestMealPlan,
  saveGuestMealPlan,
  updateCloudMealPlanItem,
} from './services/mealPlanRepository';
import {
  fetchCloudCopilotMessages,
  loadGuestCopilotMessages,
  saveCloudCopilotMessage,
  saveGuestCopilotMessages,
} from './services/copilotRepository';
import {
  addCloudInventoryItem,
  applyLocalScanOperations,
  commitCloudScanOperations,
  commitKitchenCooking,
  deleteCloudInventoryItem,
  fetchCloudInventory,
  fetchCloudWasteHistory,
  loadGuestInventory,
  loadGuestWasteHistory,
  logCloudWasteEvent,
  saveGuestInventory,
  saveGuestWasteHistory,
  updateCloudInventoryQuantity,
} from './services/inventoryRepository';
import {
  addCloudShoppingItem,
  mergeCloudShoppingQuantity,
  deleteCloudShoppingItem,
  fetchCloudShoppingList,
  loadGuestShoppingList,
  saveGuestShoppingList,
  toggleCloudShoppingItem,
} from './services/shoppingRepository';
import {
  clearLocalGuestWorkspaceData,
  dismissMigrationPrompt,
  executeGuestMigration,
  GuestMigrationPayload,
  inspectGuestDataForMigration,
  isMigrationPromptDismissed,
} from './services/guestMigration';
import { GuestMigrationModal } from './components/GuestMigrationModal';

// Import Screens
import { SplashScreen } from './screens/SplashScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { AuthScreen } from './screens/AuthScreen';
import { HomeScreen } from './screens/HomeScreen';
import { PantryScreen } from './screens/PantryScreen';
import { AddItemScreen } from './screens/AddItemScreen';
import { ScanScreen } from './screens/ScanScreen';
import { ScanReviewScreen } from './screens/ScanReviewScreen';
const RecipesScreen=React.lazy(()=>import('./screens/RecipesScreen').then(m=>({default:m.RecipesScreen})));
import { ShoppingListScreen } from './screens/ShoppingListScreen';
import { InsightsScreen } from './screens/InsightsScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { MealPlannerScreen } from './screens/MealPlannerScreen';
import { CopilotScreen } from './screens/CopilotScreen';

// Import Layout Components
import { Header } from './components/Header';
import { Navbar } from './components/Navbar';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';

const DEFAULT_RECIPES: Recipe[] = [
  {
    id: 'recipe-spinach-pasta',
    title: 'Creamy Garlic Spinach Pasta',
    description:
      'A delicious 20-minute comfort meal designed to utilize fresh spinach and milk before they expire.',
    prepTimeMins: 20,
    dietaryType: 'Vegetarian',
    primaryTargetIngredient: 'Spinach',
    usedIngredients: [
      { name: 'Fresh Baby Spinach', quantity: '1 pack', status: 'expiring_today' },
      { name: 'Amul T-Special Milk', quantity: '0.25 L', status: 'use_soon' },
      { name: 'Garlic Cloves', quantity: '20 g', status: 'fresh' },
      { name: 'Spaghetti Pasta', quantity: '200 g', status: 'fresh' },
    ],
    missingIngredients: [{ name: 'Olive Oil', quantity: '1 tbsp' }],
    instructions: [
      'Boil spaghetti pasta in salted water until al dente (approx 8-10 mins).',
      'Sauté minced garlic in a pan with a splash of olive oil until fragrant.',
      'Add fresh baby spinach and cook until wilted (2 minutes).',
      'Pour in milk, simmer gently, then toss with cooked pasta and cracked black pepper.',
      'Serve warm and enjoy your zero-waste meal!',
    ],
    wasteReductionScore: 98,
  },
  {
    id: 'recipe-tomato-soup',
    title: 'Roasted Tomato & Garlic Soup',
    description:
      'Rich, comforting soup that rescues ripe tomatoes and garlic before they go soft.',
    prepTimeMins: 25,
    dietaryType: 'Vegan',
    primaryTargetIngredient: 'Tomatoes',
    usedIngredients: [
      { name: 'Fresh Hybrid Tomatoes', quantity: '0.5 kg', status: 'use_soon' },
      { name: 'Garlic Cloves', quantity: '30 g', status: 'fresh' },
      { name: 'Whole Wheat Bread', quantity: '1 pack', status: 'use_soon' },
    ],
    missingIngredients: [{ name: 'Vegetable Broth', quantity: '1 cup' }],
    instructions: [
      'Halve tomatoes and roast with garlic cloves at 200°C for 20 mins.',
      'Blend roasted tomatoes and garlic with warm vegetable broth until smooth.',
      'Toast bread slices for dipping.',
      'Garnish with fresh basil and serve immediately.',
    ],
    wasteReductionScore: 92,
  },
];

const PUBLIC_SCREENS: ScreenType[] = ['splash', 'onboarding', 'auth'];

function HavenShell() {
  const {
    status,
    session,
    user,
    household,
    preferences,
    signOut,
    savePreferences,
  } = useAuth();

  const [openedKitchenRecipe,setOpenedKitchenRecipe]=useState<string|null>(null);
  const [currentScreen, setCurrentScreen] = useState<ScreenType>('splash');
  const [darkMode, setDarkMode] = useState(false);
  const [isBackendOnline, setIsBackendOnline] = useState(true);

  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [shoppingList, setShoppingList] = useState<ShoppingItem[]>([]);
  const [wasteHistory, setWasteHistory] = useState<WasteHistoryItem[]>([]);
  const [mealPlanItems, setMealPlanItems] = useState<MealPlanItem[]>([]);
  const [copilotMessages, setCopilotMessages] = useState<CopilotMessage[]>([]);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [pendingScanResult, setPendingScanResult] = useState<ScanExtractionResult | null>(null);
  const [pendingScanItems, setPendingScanItems] = useState<ExtractedScanItem[]>([]);

  const [guestProfile, setGuestProfile] = useState<HouseholdProfile>({
    name: 'Guest Demo Household',
    language: 'en',
    dietaryPrefs: [],
    membersCount: 1,
  });

  const [selectedRecipe, setSelectedRecipe] = useState<Recipe>(DEFAULT_RECIPES[0]);
  const [migrationPrompt, setMigrationPrompt] = useState<GuestMigrationPayload | null>(null);

  const activeUserIdRef = useRef<string | null>(null);
  const [guestWorkspaceReady, setGuestWorkspaceReady] = useState(false);

  // Check FastAPI backend health on startup
  useEffect(() => {
    api.healthCheck().then((res) => {
      setIsBackendOnline(res.isOnline);
    });
  }, []);

  // Sync dark mode from cloud preferences if available
  useEffect(() => {
    if (status === 'authenticated' && preferences) {
      setDarkMode(preferences.darkMode);
    }
  }, [status, preferences]);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const loadAuthenticatedWorkspace = useCallback(async (userId: string, householdId: string) => {
    setCloudLoading(true);
    setCloudError(null);
    try {
      const [cloudInv, cloudShop, cloudWaste, cloudMeals, cloudCopilot] = await Promise.all([
        fetchCloudInventory(householdId),
        fetchCloudShoppingList(householdId),
        fetchCloudWasteHistory(householdId),
        fetchCloudMealPlan(householdId).catch(() => []),
        fetchCloudCopilotMessages(householdId, userId).catch(() => []),
      ]);
      if (activeUserIdRef.current !== userId) return;

      setInventory(cloudInv);
      setShoppingList(cloudShop);
      setWasteHistory(cloudWaste);
      setMealPlanItems(cloudMeals);
      setCopilotMessages(cloudCopilot);

      if (!isMigrationPromptDismissed(userId)) {
        const guestPayload = inspectGuestDataForMigration(cloudInv);
        if (guestPayload.summary.hasMeaningfulData) {
          setMigrationPrompt(guestPayload);
        } else {
          setMigrationPrompt(null);
        }
      }
    } catch (err) {
      if (activeUserIdRef.current !== userId) return;
      setCloudError(
        err instanceof Error ? err.message : 'Unable to load your cloud household data.'
      );
    } finally {
      if (activeUserIdRef.current === userId) {
        setCloudLoading(false);
      }
    }
  }, []);

  // React to auth status transitions cleanly (never mix guest and authenticated data)
  useEffect(() => {
    if (status === 'initializing') {
      return;
    }

    if (status === 'authenticated' && user && household) {
      const switchedAccount = activeUserIdRef.current !== user.userId;
      activeUserIdRef.current = user.userId;
      if (switchedAccount) {
        setPendingScanItems([]);
        setPendingScanResult(null);
        setInventory([]);
        setShoppingList([]);
        setWasteHistory([]);
        setMealPlanItems([]);
        setCopilotMessages([]);
      }
      loadAuthenticatedWorkspace(user.userId, household.id);
      setCurrentScreen((prev) => (PUBLIC_SCREENS.includes(prev) ? 'home' : prev));
      return;
    }

    if (status === 'guest') {
      activeUserIdRef.current = null;
      setMigrationPrompt(null);
      setCloudError(null);
      setInventory(loadGuestInventory());
      setShoppingList(loadGuestShoppingList());
      setWasteHistory(loadGuestWasteHistory());
      setMealPlanItems(loadGuestMealPlan());
      setCopilotMessages(loadGuestCopilotMessages());
      setGuestWorkspaceReady(true);
      setCurrentScreen((prev) => (PUBLIC_SCREENS.includes(prev) ? 'home' : prev));
      return;
    }

    // unauthenticated / awaiting_verification / password_recovery / error
    activeUserIdRef.current = null;
    setGuestWorkspaceReady(false);
    setMigrationPrompt(null);
    setInventory([]);
    setShoppingList([]);
    setWasteHistory([]);
    setMealPlanItems([]);
    setCopilotMessages([]);
    setPendingScanItems([]);
    setPendingScanResult(null);

    if (status === 'awaiting_verification' || status === 'password_recovery' || status === 'error') {
      setCurrentScreen('auth');
    } else {
      setCurrentScreen((prev) => (PUBLIC_SCREENS.includes(prev) ? prev : 'auth'));
    }
  }, [status, user, household, loadAuthenticatedWorkspace]);

  // Refresh date-dependent labels on focus/hour
  useEffect(() => {
    const refresh = () =>
      setInventory((items) =>
        items.map((item) => ({ ...item, ...computeDaysAndStatus(item.expiryDate) }))
      );
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 60 * 60 * 1000);
    return () => {
      window.removeEventListener('focus', refresh);
      window.clearInterval(timer);
    };
  }, []);

  // Persist guest state ONLY after guest workspace has been hydrated
  useEffect(() => {
    if (status === 'guest' && guestWorkspaceReady) {
      saveGuestInventory(inventory);
    }
  }, [inventory, status, guestWorkspaceReady]);

  useEffect(() => {
    if (status === 'guest' && guestWorkspaceReady) {
      saveGuestShoppingList(shoppingList);
    }
  }, [shoppingList, status, guestWorkspaceReady]);

  useEffect(() => {
    if (status === 'guest' && guestWorkspaceReady) {
      saveGuestWasteHistory(wasteHistory);
    }
  }, [wasteHistory, status, guestWorkspaceReady]);

  useEffect(() => {
    if (status === 'guest' && guestWorkspaceReady) {
      saveGuestMealPlan(mealPlanItems);
    }
  }, [mealPlanItems, status, guestWorkspaceReady]);

  useEffect(() => {
    if (status === 'guest' && guestWorkspaceReady) {
      saveGuestCopilotMessages(copilotMessages);
    }
  }, [copilotMessages, status, guestWorkspaceReady]);

  const effectiveProfile: HouseholdProfile =
    status === 'authenticated'
      ? {
          name: household?.name || 'My Haven Home',
          language: preferences?.language || 'en',
          dietaryPrefs: preferences?.dietaryPrefs || [],
          allergies: preferences?.allergies || [],
          cuisinePrefs: preferences?.cuisinePrefs || [],
          budgetPreference: preferences?.budgetPreference,
          membersCount: household?.membersCount || 1,
        }
      : guestProfile;

  const kitchenWorkspace=status==='authenticated'?(user?.userId||'')+':'+(household?.id||''):'guest';
  const kitchenPrefs=readKitchenPreferences(kitchenWorkspace);
  const kitchenOptions={householdSize:effectiveProfile.membersCount,dietaryPrefs:[...effectiveProfile.dietaryPrefs,...kitchenPrefs.dietary],allergies:[...(effectiveProfile.allergies||[]),...kitchenPrefs.allergies],exclusions:kitchenPrefs.exclusions.split(',').map(x=>x.trim()).filter(Boolean),measures:kitchenPrefs.measures,maxCookingTime:kitchenPrefs.maxTime,cuisinePrefs:kitchenPrefs.cuisines,budgetPreference:kitchenPrefs.budget==='Any'?undefined:kitchenPrefs.budget};

  // Inventory Action Handlers
  const handleAddItem = async (newItemData: Omit<InventoryItem, 'id' | 'status' | 'daysRemaining'>) => {
    if (status === 'authenticated' && household && user) {
      if(!navigator.onLine && user){
        queueChange(pendingKey(user.userId,household.id),{id:crypto.randomUUID(),kind:'pantry',item:newItemData});
        return;
      }
      const saved = await addCloudInventoryItem({
        householdId: household.id,
        userId: user.userId,
        item: newItemData,
      });
      setInventory((prev) => [saved, ...prev]);
      return;
    }

    const { daysRemaining, status: expStatus } = computeDaysAndStatus(newItemData.expiryDate);
    const newItem: InventoryItem = {
      ...newItemData,
      id: `item-${Date.now()}`,
      daysRemaining,
      status: expStatus,
    };
    setInventory((prev) => [newItem, ...prev]);
  };

  const handleRescueItem = async (id: string) => {
    const item = inventory.find((i) => i.id === id);
    if (!item) return;

    if (status === 'authenticated' && household) {
      await deleteCloudInventoryItem(household.id, id);
      const logged = await logCloudWasteEvent({
        householdId: household.id,
        entry: {
          itemName: item.name,
          category: item.category,
          quantity: item.quantity,
          unit: item.unit,
          price: item.price,
          actionType: 'used_before_expiry',
        },
      });
      setInventory((prev) => prev.filter((i) => i.id !== id));
      setWasteHistory((prev) => [logged, ...prev]);
      return;
    }

    setInventory((prev) => prev.filter((i) => i.id !== id));
    const logEntry: WasteHistoryItem = {
      id: `waste-${Date.now()}`,
      itemName: item.name,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      price: item.price,
      actionType: 'used_before_expiry',
      loggedAt: new Date().toISOString(),
    };
    setWasteHistory((prev) => [logEntry, ...prev]);
  };

  const handleWasteItem = async (id: string) => {
    const item = inventory.find((i) => i.id === id);
    if (!item) return;

    if (status === 'authenticated' && household) {
      await deleteCloudInventoryItem(household.id, id);
      const logged = await logCloudWasteEvent({
        householdId: household.id,
        entry: {
          itemName: item.name,
          category: item.category,
          quantity: item.quantity,
          unit: item.unit,
          price: item.price,
          actionType: 'wasted',
        },
      });
      setInventory((prev) => prev.filter((i) => i.id !== id));
      setWasteHistory((prev) => [logged, ...prev]);
      return;
    }

    setInventory((prev) => prev.filter((i) => i.id !== id));
    const logEntry: WasteHistoryItem = {
      id: `waste-${Date.now()}`,
      itemName: item.name,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      price: item.price,
      actionType: 'wasted',
      loggedAt: new Date().toISOString(),
    };
    setWasteHistory((prev) => [logEntry, ...prev]);
  };

  const handleDeleteItem = async (id: string) => {
    if (status === 'authenticated' && household) {
      await deleteCloudInventoryItem(household.id, id);
    }
    setInventory((prev) => prev.filter((i) => i.id !== id));
  };

  const handleConfirmScanItems = async (
    operations: ScanCommitOperation[]
  ): Promise<{ addedCount: number; combinedCount: number; skippedCount: number }> => {
    if (status === 'authenticated' && household) {
      const clientRequestId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `scan-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const counts = await commitCloudScanOperations({
        householdId: household.id,
        operations,
        clientRequestId,
      });

      const freshInventory = await fetchCloudInventory(household.id);
      setInventory(freshInventory);
      setPendingScanItems([]);
      setPendingScanResult(null);
      return counts;
    }

    const res = applyLocalScanOperations(inventory, operations);
    setInventory(res.nextInventory);
    setPendingScanItems([]);
    setPendingScanResult(null);
    return {
      addedCount: res.addedCount,
      combinedCount: res.combinedCount,
      skippedCount: res.skippedCount,
    };
  };

  const handleCookRecipe = async (recipe: Recipe,requestId:string=crypto.randomUUID()) => {
    if(status==='authenticated' && !navigator.onLine)throw new Error('Reconnect before logging household cooking.');
    const source = status==='authenticated'&&household?await fetchCloudInventory(household.id):inventory;
    const match=allocateIngredients(recipe.requiredIngredients||[],source,readKitchenPreferences(kitchenWorkspace).measures,verifiedLeftoverIds(source,localLeftoverHistory(kitchenWorkspace)));
    const grouped=new Map<string,{batch:InventoryItem;quantity:number}>();
    for(const a of match.allocations){const previous=grouped.get(a.batch.id);grouped.set(a.batch.id,{batch:a.batch,quantity:(previous?.quantity||0)+a.quantity});}
    if(status==='authenticated'&&household){
      try{await commitKitchenCooking(household.id,requestId,[...grouped.values()]);}
      catch(error){setInventory(await fetchCloudInventory(household.id));throw new Error('No further pantry changes were made. Retry after checking stock. '+(error instanceof Error?error.message:''));}
      setInventory(await fetchCloudInventory(household.id));setWasteHistory(await fetchCloudWasteHistory(household.id));return;
    }
    const loggedEntries:WasteHistoryItem[]=[];
    let updated=[...source];
    try{
      for(const {batch,quantity} of grouped.values()){
        const next=Math.max(0,batch.quantity-quantity);
        const price=batch.price===undefined?undefined:batch.price*quantity/batch.quantity;
        const entry={itemName:batch.name,category:batch.category,quantity,unit:batch.unit,price,actionType:'used_before_expiry' as const};
        loggedEntries.push({id:crypto.randomUUID(),...entry,loggedAt:new Date().toISOString()});
        updated=updated.flatMap(i=>i.id!==batch.id?[i]:next>1e-7?[{...i,quantity:next,price:i.price===undefined?undefined:i.price-price!}]:[]);
      }
      setInventory(updated);setWasteHistory(prev=>[...loggedEntries,...prev]);
    }catch(error){
      throw new Error('Cooking log interrupted. Check recorded quantities before retrying.');
    }
  };

  const handleAddShoppingItem = async (itemData: Omit<ShoppingItem, 'id' | 'isCompleted'>) => {
    if (status === 'authenticated' && household && user) {
      if(!navigator.onLine && user){
        queueChange(pendingKey(user.userId,household.id),{id:crypto.randomUUID(),kind:'shop',item:itemData});
        return;
      }
      const saved = await addCloudShoppingItem({
        householdId: household.id,
        userId: user.userId,
        item: itemData,
      });
      setShoppingList((prev) => [saved, ...prev]);
      return;
    }

    const newItem: ShoppingItem = {
      ...itemData,
      id: crypto.randomUUID(),
      isCompleted: false,
    };
    setShoppingList((prev) => [newItem, ...prev]);
  };

  const handleToggleShoppingComplete = async (id: string) => {
    const target = shoppingList.find((s) => s.id === id);
    if (!target) return;
    const nextCompleted = !target.isCompleted;

    if (status === 'authenticated' && household) {
      if(!navigator.onLine && user){
        queueChange(pendingKey(user.userId,household.id),{id:crypto.randomUUID(),kind:'toggle',item:target,completed:nextCompleted});
        return;
      }
      await toggleCloudShoppingItem(household.id, id, nextCompleted);
    }

    setShoppingList((prev) =>
      prev.map((s) => (s.id === id ? { ...s, isCompleted: nextCompleted } : s))
    );
  };

  const handleMoveShoppingToPantry = async (item: ShoppingItem) => {
    if (status === 'authenticated' && household) {
      await deleteCloudShoppingItem(household.id, item.id);
    }
    setShoppingList((prev) => prev.filter((s) => s.id !== item.id));
    const today = getLocalTodayISO();
    await handleAddItem({
      name: item.name,
      category: (item.category as InventoryItem['category']) || 'Other',
      quantity: item.quantity,
      unit: item.unit,
      purchaseDate: today,
      expiryDate: addDaysToISO(today, 7),
      storageLocation: 'Pantry',
      isEstimatedExpiry: true,
      expirySource: 'estimated',
    });
  };

  const computeDynamicInsights = (): InsightsData & {
    hasData: boolean;
    hasExplicitPrice: boolean;
  } => {
    const rescued = wasteHistory.filter((w) => w.actionType === 'used_before_expiry');
    const wasted = wasteHistory.filter((w) => w.actionType === 'wasted');

    let totalSaved = 0;
    let hasPrice = false;
    rescued.forEach((r) => {
      if (r.price && r.price > 0) {
        totalSaved += r.price;
        hasPrice = true;
      }
    });

    const wasteCounts: Record<string, number> = {};
    wasted.forEach((w) => {
      wasteCounts[w.itemName] = (wasteCounts[w.itemName] || 0) + 1;
    });

    const topWasted =
      Object.keys(wasteCounts).length > 0
        ? Object.entries(wasteCounts).sort((a, b) => b[1] - a[1])[0][0]
        : 'None';

    const healthScore = computePantryHealthScore(inventory);
    const totalLogged = rescued.length + wasted.length;
    const reductionPct = totalLogged > 0 ? Math.round((rescued.length / totalLogged) * 100) : 0;

    return {
      currencySymbol: '₹',
      totalFoodSaved: totalSaved,
      itemsRescuedCount: rescued.length,
      itemsWastedCount: wasted.length,
      mostFrequentlyWasted: topWasted,
      wasteReductionPercentage: reductionPct,
      pantryHealthScore: healthScore,
      co2AvoidedKg: Math.round(rescued.length * 0.4 * 10) / 10,
      waterSavedLiters: rescued.length * 15,
      hasData: totalLogged > 0,
      hasExplicitPrice: hasPrice,
    };
  };

  const handleToggleDarkMode = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (status === 'authenticated') {
      savePreferences({ darkMode: next }).catch(() => {});
    }
  };

  const handleImportGuestData = async (clearLocalAfter: boolean) => {
    if (!migrationPrompt || !household || !user) return;
    const migrationKey = `guest-import-${user.userId}-${household.id}-${migrationPrompt.summary.inventoryCount}-${migrationPrompt.summary.shoppingCount}`;
    await executeGuestMigration({
      householdId: household.id,
      migrationKey,
      inventoryItems: migrationPrompt.inventoryItems,
      shoppingItems: migrationPrompt.shoppingItems,
    });
    if (clearLocalAfter) {
      clearLocalGuestWorkspaceData();
    }
    dismissMigrationPrompt(user.userId);
    setMigrationPrompt(null);
    await loadAuthenticatedWorkspace(user.userId, household.id);
  };

  // Phase 3 Intelligence derivations
  const recommendedRecipes = recommendRecipes(inventory, {
    dietaryPrefs: effectiveProfile.dietaryPrefs,
    allergies: effectiveProfile.allergies,
    householdSize: effectiveProfile.membersCount,
    cuisinePrefs: effectiveProfile.cuisinePrefs,
    budgetPreference: effectiveProfile.budgetPreference,
  });

  const predictionReport = computeReplenishmentPredictions(inventory, wasteHistory);
  const dashboardHighlights = generateDashboardInsights(
    inventory,
    wasteHistory,
    recommendedRecipes,
    predictionReport
  );

  // Meal Plan Handlers
  const handleAddMealPlanItem = async (item: Omit<MealPlanItem, 'id'>) => {
    if (status === 'authenticated' && household && user) {
      const saved = await addCloudMealPlanItem({
        householdId: household.id,
        userId: user.userId,
        item,
      });
      setMealPlanItems((prev) => [...prev, saved]);
      return;
    }
    setMealPlanItems((prev) => [...prev, { ...item, id: crypto.randomUUID() }]);
  };

  const handleUpdateMealServings = async (id: string, servings: number) => {
    const old=mealPlanItems.find(m=>m.id===id);
    if(!old)return;
    const ingredients=old.ingredients.map(i=>({...i,numericQuantity:i.numericQuantity*(servings/(old.baseServings||old.servings||1))}));
    if (status === 'authenticated' && household) {
      await updateCloudMealPlanItem({householdId:household.id,itemId:id,updates:{servings,ingredients}});
    }
    setMealPlanItems(prev=>prev.map(m=>m.id===id?{...m,servings,baseServings:servings,ingredients}:m));
  };

  const handleMoveMeal = async (id:string,day:MealPlanItem['dayOfWeek'],slot:MealPlanItem['mealSlot'])=>{
    if(status==='authenticated'&&household)await updateCloudMealPlanItem({householdId:household.id,itemId:id,updates:{dayOfWeek:day,mealSlot:slot}});
    setMealPlanItems(prev=>prev.map(m=>m.id===id?{...m,dayOfWeek:day,mealSlot:slot}:m));
  };

  const handleDeleteMealPlanItem = async (id: string) => {
    if (status === 'authenticated' && household) {
      await deleteCloudMealPlanItem(household.id, id);
    }
    setMealPlanItems((prev) => prev.filter((m) => m.id !== id));
  };

  const handleAddBulkShoppingItems = async (itemsToAdd:Omit<ShoppingItem,'id'|'isCompleted'>[])=>{
    let current=status==='authenticated'&&household&&navigator.onLine?await fetchCloudShoppingList(household.id):[...shoppingList];
    for(const item of itemsToAdd){
      const candidate=current.find(s=>!s.isCompleted&&canonicalIngredient(s.name)===canonicalIngredient(item.name)&&convertIngredientQuantity(item.name,item.quantity,item.unit,s.unit,kitchenPrefs.measures)!==null);
      if(candidate&&(status!=='authenticated'||navigator.onLine)){
        const quantity=candidate.quantity+convertIngredientQuantity(item.name,item.quantity,item.unit,candidate.unit,kitchenPrefs.measures)!;
        if(status==='authenticated'&&household)await mergeCloudShoppingQuantity(household.id,candidate,quantity);
        current=current.map(s=>s.id===candidate.id?{...s,quantity}:s);
        setShoppingList(prev=>prev.map(s=>s.id===candidate.id?{...s,quantity}:s));
      }else{
        await handleAddShoppingItem(item);
      }
    }
  };

  // HAVEN Copilot Handlers
  const handleAskCopilot = async (question: string) => {
    const userMsg: CopilotMessage = {
      id: `copilot-u-${Date.now()}`,
      role: 'user',
      content: question,
      createdAt: new Date().toISOString(),
    };
    setCopilotMessages((prev) => [...prev, userMsg]);

    if (status === 'authenticated' && household && user) {
      saveCloudCopilotMessage({
        householdId: household.id,
        userId: user.userId,
        message: { role: 'user', content: question },
      }).catch(() => {});
    }

    let assistantReply: Omit<CopilotMessage, 'id' | 'role' | 'createdAt'> | null = householdAnswer(question,inventory,shoppingList,mealPlanItems,wasteHistory);
    if(!assistantReply && /banaye|banay[eai]|bana sak|khana|khane|kya bana|cook|recipe|lunchbox|breakfast|leftover|without buying|dinner|mere paas|ghar mein|dish|suggest karo|dessert|snacks|thali|weekly|week of/i.test(question)){
      assistantReply=answerCopilotLocally({question,inventory,shoppingList,mealPlanItems,wasteHistory,dietaryPrefs:kitchenOptions.dietaryPrefs,allergies:[...kitchenOptions.allergies,...kitchenOptions.exclusions],householdSize:effectiveProfile.membersCount,measures:kitchenOptions.measures,verifiedCookedIds:verifiedLeftoverIds(inventory,localLeftoverHistory(kitchenWorkspace))});
    }
    if (!assistantReply && status === 'authenticated' && session?.access_token) {
      const remote = await api.askCopilot(session.access_token, {
        question,
        inventory_items: inventory,
        shopping_list: shoppingList,
        meal_plan_items: mealPlanItems,
        history_events: wasteHistory,
        preferences: {
          dietary_prefs: effectiveProfile.dietaryPrefs,
          allergies: effectiveProfile.allergies || [],
          members_count: effectiveProfile.membersCount,
        },
      });
      if (remote) {
        assistantReply = {
          content: remote.answer,
          claimType: remote.claim_type as CopilotMessage['claimType'],
          toolsUsed: remote.tools_used,
          provider: remote.provider,
          llmActive: remote.llm_active,
          actionSuggestion: remote.action_suggestion,
        };
      }
    }

    if (!assistantReply) {
      assistantReply = answerCopilotLocally({
        question,
        inventory,
        shoppingList,
        mealPlanItems,
        wasteHistory,
        dietaryPrefs: effectiveProfile.dietaryPrefs,
        allergies: effectiveProfile.allergies,
        householdSize: effectiveProfile.membersCount,
      });
    }

    const assistantMsg: CopilotMessage = {
      id: `copilot-a-${Date.now()}`,
      role: 'assistant',
      createdAt: new Date().toISOString(),
      ...assistantReply,
    };
    setCopilotMessages((prev) => [...prev, assistantMsg]);

    if (status === 'authenticated' && household && user) {
      saveCloudCopilotMessage({
        householdId: household.id,
        userId: user.userId,
        message: { role: 'assistant', ...assistantReply },
      }).catch(() => {});
    }
  };

  const handleConfirmCopilotAction = async (
    messageId: string,
    action: CopilotActionSuggestion
  ) => {
    if (action.type === 'add_to_shopping_list') {
      await handleAddShoppingItem({
        name: action.payload.name,
        category: action.payload.category || 'Other',
        quantity: action.payload.quantity || 1,
        unit: action.payload.unit || 'pcs',
        isAiSuggested: true,
        reason: 'Confirmed from HAVEN Copilot',
      });
    }
    setCopilotMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, actionApplied: true } : m))
    );
  };

  // Prevent protected screens flashing during initial session restore
  if (status === 'initializing') {
    return (
      <div className="min-h-screen bg-linen dark:bg-charcoal flex flex-col items-center justify-center p-6 text-center gap-3">
        <Loader2 className="w-8 h-8 text-haven-600 animate-spin" />
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Restoring your HAVEN session...
        </p>
      </div>
    );
  }

  const renderScreen = () => {
    switch (currentScreen) {
      case 'splash':
        return <SplashScreen onFinish={() => setCurrentScreen('onboarding')} />;
      case 'onboarding':
        return <OnboardingScreen onComplete={() => setCurrentScreen('auth')} />;
      case 'auth':
        return <AuthScreen />;
      case 'home':
        return (
          <HomeScreen
            inventory={inventory}
            suggestedRecipe={recommendedRecipes[0] || selectedRecipe}
            userName={user?.fullName}
            mealPlanItems={mealPlanItems}
            predictions={predictionReport}
            insightHighlights={dashboardHighlights}
            isBackendOnline={isBackendOnline}
            onNavigate={setCurrentScreen}
            onSelectRecipe={setSelectedRecipe}
          />
        );
      case 'pantry':
        return (
          <PantryScreen
            inventory={inventory}
            onNavigate={setCurrentScreen}
            onRescueItem={handleRescueItem}
            onWasteItem={handleWasteItem}
            onDeleteItem={handleDeleteItem}
          />
        );
      case 'add-item':
        return <AddItemScreen onNavigate={setCurrentScreen} onAddItem={handleAddItem} />;
      case 'scan':
        return (
          <ScanScreen
            onNavigate={setCurrentScreen}
            onScanComplete={(result) => {
              setPendingScanResult(result);
              setPendingScanItems(result.detected_items);
            }}
          />
        );
      case 'scan-review':
        return (
          <ScanReviewScreen
            pendingItems={pendingScanItems}
            existingInventory={inventory}
            receiptMeta={pendingScanResult?.receiptMeta}
            ocrDiagnostics={pendingScanResult?.ocrDiagnostics}
            warnings={pendingScanResult?.warnings}
            method={pendingScanResult?.method}
            onNavigate={setCurrentScreen}
            onConfirmAddToPantry={handleConfirmScanItems}
          />
        );
      case 'recipes':
        return (
          <React.Suspense fallback={<div role="status" className="p-6">Loading Kitchen…</div>}><RecipesScreen
            key={status==='authenticated' ? (user?.userId||'')+':'+(household?.id||''):'guest'}
            initialRecipeId={openedKitchenRecipe}
            onInitialRecipeOpened={()=>setOpenedKitchenRecipe(null)}
            workspaceKey={status==='authenticated' ? (user?.userId||'')+':'+(household?.id||''):'guest'}
            shoppingList={shoppingList}
            mealPlanItems={mealPlanItems}
            onAddShoppingItems={handleAddBulkShoppingItems}
            inventory={inventory}
            householdSize={effectiveProfile.membersCount}
            dietaryPrefs={effectiveProfile.dietaryPrefs}
            allergies={effectiveProfile.allergies}
            cuisinePrefs={effectiveProfile.cuisinePrefs}
            onNavigate={setCurrentScreen}
            onCookRecipe={handleCookRecipe}
            onPlanRecipe={async (recipe,day,slot) => {
              await handleAddMealPlanItem({
                dayOfWeek: day||'monday',
                mealSlot: slot||recipe.mealSlots?.[0]||'dinner',
                recipeId: recipe.id,
                recipeTitle: recipe.title,
                servings: recipe.servings || effectiveProfile.membersCount,
                baseServings: recipe.servings || effectiveProfile.membersCount,
                ingredients: (recipe.requiredIngredients || []).map((i) => ({
                  name: i.name,
                  numericQuantity: i.numericQuantity || 1,
                  unit: i.unit || 'pcs',
                })),
              });
              setCurrentScreen('meal-planner');
            }}
          /></React.Suspense>
        );
      case 'meal-planner':
        return (
          <MealPlannerScreen
            preferences={kitchenOptions}
            mealPlanItems={mealPlanItems}
            inventory={inventory}
            shoppingList={shoppingList}
            onAddMeal={handleAddMealPlanItem}
            onUpdateMealServings={handleUpdateMealServings}
            onMoveMeal={handleMoveMeal}
            onDeleteMeal={handleDeleteMealPlanItem}
            onAddShoppingItems={handleAddBulkShoppingItems}
          />
        );
      case 'copilot':
        return (
          <CopilotScreen
            onNavigateKitchen={setCurrentScreen}
            onOpenRecipe={id=>{setOpenedKitchenRecipe(id);setCurrentScreen('recipes');}}
            messages={copilotMessages}
            onAsk={handleAskCopilot}
            onConfirmAction={handleConfirmCopilotAction}
          />
        );
      case 'shopping':
        return (
          <ShoppingListScreen
            inventory={inventory}
            items={shoppingList}
            onNavigate={setCurrentScreen}
            onAddItem={handleAddShoppingItem}
            onToggleComplete={handleToggleShoppingComplete}
            onMoveToPantry={handleMoveShoppingToPantry}
          />
        );
      case 'insights':
        return (
          <InsightsScreen
            events={wasteHistory}
            insights={computeDynamicInsights()}
            predictions={predictionReport}
            onNavigate={setCurrentScreen}
          />
        );
      case 'profile':
        return (
          <ProfileScreen
            profile={effectiveProfile}
            onUpdateProfile={(upd) => {
              if (status === 'authenticated') {
                savePreferences({
                  language: upd.language,
                  dietaryPrefs: upd.dietaryPrefs,
                }).catch(() => {});
              } else {
                setGuestProfile((prev) => ({ ...prev, ...upd }));
              }
            }}
            onNavigate={setCurrentScreen}
            onLogout={async () => {
              if(user&&household){
                const key=pendingKey(user.userId,household.id);
                if(readPending(key).length && !confirm('Discard pending changes for this household and sign out?'))return;
                sessionStorage.removeItem(key);
              }
              await signOut();
              setCurrentScreen('auth');
            }}
          />
        );
      default:
        return <AuthScreen />;
    }
  };

  const hideHeaderAndNav = PUBLIC_SCREENS.includes(currentScreen);

  return (
    <div className="min-h-screen bg-linen dark:bg-charcoal text-slate-900 dark:text-slate-100 flex flex-col font-sans">
      {!hideHeaderAndNav && (
        <Header
          householdName={effectiveProfile.name}
          onNavigate={setCurrentScreen}
          darkMode={darkMode}
          onToggleDarkMode={handleToggleDarkMode}
          shoppingCount={shoppingList.filter((s) => !s.isCompleted).length}
          isBackendOnline={isBackendOnline}
        />
      )}

      {status==='authenticated' && user && household && <PendingChanges key={user.userId+household.id} user={user.userId} home={household.id} refresh={()=>loadAuthenticatedWorkspace(user.userId,household.id)}/>}
      {cloudError && !hideHeaderAndNav && (
        <div
          role="alert"
          className="mx-auto mt-3 px-4 w-full max-w-xl"
        >
          <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{cloudError}</span>
            </span>
            {user && household && (
              <button
                type="button"
                onClick={() => loadAuthenticatedWorkspace(user.userId, household.id)}
                className="px-2.5 py-1 rounded-lg bg-red-100 dark:bg-red-900/50 font-semibold inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
            )}
          </div>
        </div>
      )}

      {cloudLoading && !hideHeaderAndNav && (
        <div className="mx-auto mt-3 px-4 w-full max-w-xl">
          <div className="p-2.5 rounded-2xl bg-white/70 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-haven-600" />
            <span>Syncing household pantry from Supabase...</span>
          </div>
        </div>
      )}

      <main
        className={`flex-1 p-4 mx-auto w-full ${
          currentScreen === 'home' || currentScreen === 'recipes'
            ? 'max-w-6xl'
            : currentScreen === 'scan' || currentScreen === 'scan-review'
              ? 'max-w-4xl'
              : 'max-w-xl'
        }`}
      >
        {(currentScreen==="shopping"||currentScreen==="profile") && <HouseholdTools key={user?.userId||"guest"} inventory={inventory} list={shoppingList} cloud={status==="authenticated"} busy={cloudLoading} reload={()=>{if(user&&household)void loadAuthenticatedWorkspace(user.userId,household.id);}}/>}
        {renderScreen()}
      </main>

      {!hideHeaderAndNav && (
        <Navbar currentScreen={currentScreen} onNavigate={setCurrentScreen} />
      )}

      {migrationPrompt && status === 'authenticated' && household && user && (
        <GuestMigrationModal
          householdName={household.name}
          summary={migrationPrompt.summary}
          onImport={handleImportGuestData}
          onKeepSeparate={() => {
            dismissMigrationPrompt(user.userId);
            setMigrationPrompt(null);
          }}
          onSkip={() => setMigrationPrompt(null)}
        />
      )}
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <HavenShell />
    </AuthProvider>
  );
}
