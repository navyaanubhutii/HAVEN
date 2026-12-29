import {EXPANDED_RECIPES, KitchenSeed} from '../kitchen/catalogue';
import {canonicalIngredient,baseQuantity,Measures,isCookedIngredient} from '../kitchen/ingredients';
import {allocateIngredients} from '../kitchen/availability';
import {edibleGrams,convertIngredientQuantity,calculateNutrition,estimateRecipeCost} from '../kitchen/nutrition';
import {
  CopilotMessage,
  HouseholdInsightHighlight,
  InventoryItem,
  MealPlanItem,
  MealPlanShoppingDiff,
  MealSlot,
  PredictionReport,
  Recipe,
  RecipeIngredient,
  ReplenishmentPrediction,
  ShoppingItem,
  WasteHistoryItem,
} from '../types';
import { addDaysToISO, computeDaysAndStatus, getLocalTodayISO, normalizeProductName } from './store';

type CuratedRecipeSeed = KitchenSeed;

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  dairy: ['milk', 'curd', 'yogurt', 'dahi', 'paneer', 'butter', 'ghee', 'cheese', 'cream'],
  gluten: ['wheat', 'atta', 'maida', 'bread', 'pasta', 'spaghetti', 'roti', 'sooji', 'rava'],
  nuts: ['almond', 'cashew', 'walnut', 'pistachio', 'badam', 'kaju'],
  peanuts: ['peanut', 'groundnut'],
  egg: ['egg', 'eggs'],
  soy: ['soy', 'soya', 'tofu'],
  fish: ['fish', 'salmon', 'rohu', 'tuna'],
  shellfish: ['prawn', 'shrimp', 'crab'],
  sesame:['sesame seeds','sesame oil','tahini'],
  mustard:['mustard','mustard seeds','mustard oil'],
};

export const CURATED_RECIPES: CuratedRecipeSeed[] = [
  {
    id: 'recipe-palak-paneer',
    title: 'Homestyle Palak Paneer',
    description: 'Velvety spiced spinach gravy with soft paneer cubes, ideal for rescuing fresh greens and dairy.',
    cuisine: 'Indian',
    mealSlots: ['lunch', 'dinner'],
    dietaryType: 'Vegetarian',
    dietaryTags: ['Vegetarian', 'Gluten-Free'],
    allergens: ['dairy'],
    prepTimeMins: 15,
    cookTimeMins: 20,
    servings: 3,
    budgetTier: 'balanced',
    primaryTargetIngredient: 'spinach',
    ingredients: [
      { name: 'Spinach', aliases: ['palak', 'baby spinach'], quantity: 250, unit: 'g' },
      { name: 'Paneer', aliases: ['cottage cheese'], quantity: 200, unit: 'g' },
      { name: 'Tomatoes', aliases: ['tomato'], quantity: 150, unit: 'g' },
      { name: 'Garlic', aliases: ['garlic cloves'], quantity: 15, unit: 'g' },
      { name: 'Cumin', aliases: ['jeera'], quantity: 1, unit: 'tsp' },
    ],
    substitutions: [
      { ingredient: 'Paneer', alternative: 'Firm tofu (dairy-free)' },
      { ingredient: 'Spinach', alternative: 'Methi or mustard greens' },
    ],
    instructions: [
      'Blanch washed spinach leaves for 2 minutes, then blend into a smooth puree.',
      'Sauté cumin and minced garlic in a pan, then cook chopped tomatoes until soft.',
      'Stir in the spinach puree with turmeric and salt, simmering gently for 5 minutes.',
      'Fold in paneer cubes and simmer 3 minutes before serving with roti or rice.',
    ],
  },
  {
    id: 'recipe-dal-tadka',
    title: 'Yellow Dal Tadka',
    description: 'Comforting tempered toor/moong dal with garlic, cumin, and tomatoes.',
    cuisine: 'Indian',
    mealSlots: ['lunch', 'dinner'],
    dietaryType: 'Vegan',
    dietaryTags: ['Vegan', 'Vegetarian', 'Gluten-Free'],
    allergens: [],
    prepTimeMins: 10,
    cookTimeMins: 20,
    servings: 3,
    budgetTier: 'budget',
    primaryTargetIngredient: 'dal',
    ingredients: [
      { name: 'Toor dal', aliases: ['pigeon peas split'], quantity: 200, unit: 'g' },
      { name: 'Tomatoes', aliases: ['tomato'], quantity: 120, unit: 'g' },
      { name: 'Garlic', aliases: ['garlic cloves'], quantity: 10, unit: 'g' },
      { name: 'Turmeric', aliases: ['haldi'], quantity: 0.5, unit: 'tsp' },
      { name: 'Cumin', aliases: ['jeera'], quantity: 1, unit: 'tsp' },
    ],
    substitutions: [{ ingredient: 'Toor Dal', alternative: 'Moong dal or masoor dal' }],
    instructions: [
      'Rinse dal and pressure-cook with turmeric and water until soft.',
      'Temper cumin seeds, garlic, and chopped tomatoes in the measured oil.',
      'Pour tempering over cooked dal, simmer 3 minutes, and serve with rice.',
    ],
  },
  {
    id: 'recipe-veg-pulao',
    title: 'Aromatic Vegetable Pulao',
    description: 'One-pot basmati rice simmered with seasonal vegetables and whole spices.',
    cuisine: 'Indian',
    mealSlots: ['lunch', 'dinner'],
    dietaryType: 'Vegan',
    dietaryTags: ['Vegan', 'Vegetarian', 'Gluten-Free'],
    allergens: [],
    prepTimeMins: 15,
    cookTimeMins: 20,
    servings: 3,
    budgetTier: 'budget',
    primaryTargetIngredient: 'rice',
    ingredients: [
      { name: 'Rice', aliases: ['basmati rice', 'sona masoori'], quantity: 250, unit: 'g' },
      { name: 'Tomatoes', aliases: ['tomato'], quantity: 100, unit: 'g' },
      { name: 'Green peas', aliases: ['matar'], quantity: 100, unit: 'g' },
      { name: 'Onions', aliases: ['onion', 'pyaz'], quantity: 100, unit: 'g' },
      { name: 'Cumin', aliases: ['jeera'], quantity: 1, unit: 'tsp' },
    ],
    substitutions: [{ ingredient: 'Green Peas', alternative: 'Chopped carrots, beans, or potatoes' }],
    instructions: [
      'Rinse and soak rice for 15 minutes.',
      'Sauté cumin and sliced onions until golden, then add tomatoes and vegetables.',
      'Stir in drained rice with 2x water, cover, and cook on low heat for 12 minutes.',
    ],
  },
  {
    id: 'recipe-masala-poha',
    title: 'Kanda Batata Poha',
    description: 'Light flattened-rice breakfast tempered with mustard seeds, onions, and turmeric.',
    cuisine: 'Indian',
    mealSlots: ['breakfast', 'snacks'],
    dietaryType: 'Vegan',
    dietaryTags: ['Vegan', 'Vegetarian', 'Gluten-Free'],
    allergens: ['peanuts'],
    prepTimeMins: 10,
    cookTimeMins: 10,
    servings: 2,
    budgetTier: 'budget',
    primaryTargetIngredient: 'poha',
    ingredients: [
      { name: 'Poha', aliases: ['flattened rice'], quantity: 150, unit: 'g' },
      { name: 'Onions', aliases: ['onion'], quantity: 80, unit: 'g' },
      { name: 'Potatoes', aliases: ['potato', 'aloo'], quantity: 100, unit: 'g' },
      { name: 'Turmeric', aliases: ['haldi'], quantity: 0.5, unit: 'tsp' },
      { name: 'Peanuts', aliases: ['groundnut'], quantity: 30, unit: 'g' },
    ],
    substitutions: [{ ingredient: 'Peanuts', alternative: 'Omit peanuts or use roasted chana dal' }],
    instructions: [
      'Rinse poha gently in a colander and set aside for 5 minutes.',
      'Sauté peanuts, diced potatoes, and onions with turmeric until tender.',
      'Fold in poha, steam covered for 2 minutes, and finish with lemon juice.',
    ],
  },
  {
    id: 'recipe-curd-rice',
    title: 'Classic South Indian Curd Rice',
    description: 'Cooling probiotic rice bowl perfect for rescuing curd and milk before expiry.',
    cuisine: 'Indian',
    mealSlots: ['lunch', 'dinner'],
    dietaryType: 'Vegetarian',
    dietaryTags: ['Vegetarian', 'Gluten-Free'],
    allergens: ['dairy'],
    prepTimeMins: 10,
    cookTimeMins: 5,
    servings: 2,
    budgetTier: 'budget',
    primaryTargetIngredient: 'curd',
    ingredients: [
      { name: 'Curd', aliases: ['dahi', 'yogurt'], quantity: 300, unit: 'g' },
      { name: 'Cooked rice', aliases: ['leftover rice'], quantity: 200, unit: 'g' },
      { name: 'Milk', aliases: ['toned milk'], quantity: 50, unit: 'ml' },
    ],
    substitutions: [{ ingredient: 'Milk', alternative: 'Extra curd with a splash of water' }],
    instructions: [
      'Mash warm cooked rice gently and let it cool slightly.',
      'Stir in fresh curd, milk, and salt until creamy.',
      'Top with a tempering of mustard seeds and curry leaves.',
    ],
  },
  {
    id: 'recipe-paneer-bhurji',
    title: 'Quick Masala Paneer Bhurji',
    description: 'Spiced scrambled paneer with tomatoes and onions — ready in 15 minutes.',
    cuisine: 'Indian',
    mealSlots: ['breakfast', 'lunch', 'dinner'],
    dietaryType: 'Vegetarian',
    dietaryTags: ['Vegetarian', 'Gluten-Free'],
    allergens: ['dairy'],
    prepTimeMins: 5,
    cookTimeMins: 10,
    servings: 2,
    budgetTier: 'balanced',
    primaryTargetIngredient: 'paneer',
    ingredients: [
      { name: 'Paneer', aliases: ['cottage cheese'], quantity: 200, unit: 'g' },
      { name: 'Tomatoes', aliases: ['tomato'], quantity: 100, unit: 'g' },
      { name: 'Onions', aliases: ['onion'], quantity: 80, unit: 'g' },
      { name: 'Turmeric', aliases: ['haldi'], quantity: 0.5, unit: 'tsp' },
    ],
    substitutions: [{ ingredient: 'Paneer', alternative: 'Crumbled tofu or boiled eggs' }],
    instructions: [
      'Sauté chopped onions and tomatoes with turmeric and cumin.',
      'Crumble paneer directly into the pan and cook 4 minutes.',
      'Serve hot with bread toast or chapati.',
    ],
  },
  {
    id: 'recipe-egg-curry',
    title: 'Homestyle Indian Egg Curry',
    description: 'Boiled eggs simmered in a fragrant tomato, onion, and garlic gravy.',
    cuisine: 'Indian',
    mealSlots: ['lunch', 'dinner'],
    dietaryType: 'Non-Veg',
    dietaryTags: ['Non-Veg', 'Gluten-Free'],
    allergens: ['egg'],
    prepTimeMins: 10,
    cookTimeMins: 20,
    servings: 2,
    budgetTier: 'budget',
    primaryTargetIngredient: 'eggs',
    ingredients: [
      { name: 'Eggs', aliases: ['egg', 'brown eggs'], quantity: 4, unit: 'pcs' },
      { name: 'Tomatoes', aliases: ['tomato'], quantity: 150, unit: 'g' },
      { name: 'Onions', aliases: ['onion'], quantity: 100, unit: 'g' },
      { name: 'Garlic', aliases: ['garlic cloves'], quantity: 10, unit: 'g' },
      { name: 'Turmeric', aliases: ['haldi'], quantity: 0.5, unit: 'tsp' },
    ],
    substitutions: [{ ingredient: 'Eggs', alternative: 'Roasted paneer cubes or potatoes' }],
    instructions: [
      'Boil and peel eggs, then lightly sear with a pinch of turmeric.',
      'Cook sautéed onions, garlic, and tomatoes into a smooth spiced gravy.',
      'Simmer eggs in the gravy for 5 minutes and serve with rice or roti.',
    ],
  },
  {
    id: 'recipe-spinach-pasta',
    title: 'Creamy Garlic Spinach Pasta',
    description: 'A 20-minute comfort pasta designed to use fresh spinach and milk before they expire.',
    cuisine: 'Italian',
    mealSlots: ['lunch', 'dinner'],
    dietaryType: 'Vegetarian',
    dietaryTags: ['Vegetarian'],
    allergens: ['dairy', 'gluten'],
    prepTimeMins: 10,
    cookTimeMins: 12,
    servings: 2,
    budgetTier: 'balanced',
    primaryTargetIngredient: 'spinach',
    ingredients: [
      { name: 'Spinach', aliases: ['baby spinach', 'palak'], quantity: 100, unit: 'g' },
      { name: 'Milk', aliases: ['amul milk', 'toned milk', 't-special milk'], quantity: 250, unit: 'ml' },
      { name: 'Garlic', aliases: ['garlic cloves'], quantity: 15, unit: 'g' },
      { name: 'Pasta', aliases: ['spaghetti', 'penne', 'spaghetti pasta'], quantity: 200, unit: 'g' },
    ],
    substitutions: [
      { ingredient: 'Pasta', alternative: 'Gluten-free rice pasta' },
      { ingredient: 'Milk', alternative: 'Oat or soy milk' },
    ],
    instructions: [
      'Boil pasta in salted water until al dente (8-10 mins).',
      'Sauté minced garlic in olive oil until fragrant, then wilt spinach leaves.',
      'Pour in milk, simmer gently, and toss with cooked pasta and black pepper.',
    ],
  },
  {
    id: 'recipe-tomato-soup',
    title: 'Roasted Tomato & Garlic Soup',
    description: 'Rich, comforting soup that rescues ripe tomatoes and bread before they soften.',
    cuisine: 'Continental',
    mealSlots: ['lunch', 'dinner', 'snacks'],
    dietaryType: 'Vegan',
    dietaryTags: ['Vegan', 'Vegetarian'],
    allergens: ['gluten'],
    prepTimeMins: 10,
    cookTimeMins: 20,
    servings: 2,
    budgetTier: 'budget',
    primaryTargetIngredient: 'tomatoes',
    ingredients: [
      { name: 'Tomatoes', aliases: ['hybrid tomatoes', 'tomato'], quantity: 400, unit: 'g' },
      { name: 'Garlic', aliases: ['garlic cloves'], quantity: 20, unit: 'g' },
      { name: 'Bread', aliases: ['whole wheat bread'], quantity: 2, unit: 'pcs' },
    ],
    substitutions: [{ ingredient: 'Bread', alternative: 'Omit croutons for gluten-free' }],
    instructions: [
      'Simmer or roast halved tomatoes and garlic until soft.',
      'Blend until smooth and season with black pepper and salt.',
      'Serve warm with toasted bread cubes.',
    ],
  },
  {
    id: 'recipe-masala-omelette',
    title: 'Indian Masala Omelette & Toast',
    description: 'Protein-rich 10-minute breakfast using eggs, onions, tomatoes, and bread.',
    cuisine: 'Indian',
    mealSlots: ['breakfast', 'snacks'],
    dietaryType: 'Non-Veg',
    dietaryTags: ['Non-Veg'],
    allergens: ['egg', 'gluten'],
    prepTimeMins: 5,
    cookTimeMins: 5,
    servings: 1,
    budgetTier: 'budget',
    primaryTargetIngredient: 'eggs',
    ingredients: [
      { name: 'Eggs', aliases: ['egg', 'brown eggs'], quantity: 2, unit: 'pcs' },
      { name: 'Onions', aliases: ['onion'], quantity: 40, unit: 'g' },
      { name: 'Tomatoes', aliases: ['tomato'], quantity: 40, unit: 'g' },
      { name: 'Bread', aliases: ['whole wheat bread'], quantity: 2, unit: 'pcs' },
    ],
    substitutions: [{ ingredient: 'Bread', alternative: 'Serve with roti or omit for gluten-free' }],
    instructions: [
      'Whisk eggs with finely chopped onions, tomatoes, turmeric, and salt.',
      'Cook in a lightly oiled skillet for 2-3 minutes per side.',
      'Serve alongside toasted bread.',
    ],
  },
];

const legacyAdditions:Record<string,[string,number,string][]>={
 'recipe-palak-paneer':[['Oil',15,'ml'],['Turmeric',2,'g'],['Salt',3,'g']],
 'recipe-dal-tadka':[['Oil',15,'ml'],['Salt',3,'g']],
 'recipe-veg-pulao':[['Oil',15,'ml'],['Salt',3,'g']],
 'recipe-masala-poha':[['Oil',12,'ml'],['Mustard seeds',3,'g'],['Lemon juice',15,'ml'],['Salt',3,'g']],
 'recipe-curd-rice':[['Mustard seeds',3,'g'],['Curry leaves',4,'g'],['Oil',10,'ml'],['Salt',3,'g']],
 'recipe-paneer-bhurji':[['Cumin',3,'g'],['Oil',12,'ml'],['Salt',3,'g']],
 'recipe-egg-curry':[['Oil',15,'ml'],['Salt',3,'g']],
 'recipe-spinach-pasta':[['Olive oil',15,'ml'],['Black pepper',2,'g'],['Salt',3,'g']],
 'recipe-tomato-soup':[['Black pepper',2,'g'],['Salt',3,'g']],
 'recipe-masala-omelette':[['Oil',8,'ml'],['Turmeric',1,'g'],['Salt',2,'g']],
};
for(const recipe of CURATED_RECIPES){
  recipe.source='Original HAVEN legacy seed, expanded ingredient list; not kitchen-tested';
  recipe.country=recipe.cuisine==='Indian'?'India':recipe.cuisine==='Italian'?'Italy':undefined;
  for(const [name,quantity,unit] of legacyAdditions[recipe.id]||[]) recipe.ingredients.push({name,quantity,unit,aliases:[]});
}
CURATED_RECIPES.push(...EXPANDED_RECIPES);
for (const recipe of CURATED_RECIPES) {
 recipe.slug=recipe.slug||recipe.id;
 recipe.region=recipe.region||(recipe.cuisine==='Indian'?'Indian home cooking':recipe.cuisine==='Italian'?'Italy':'International home cooking');
 recipe.country=recipe.country||(recipe.cuisine==='Indian'?'India':recipe.cuisine==='Italian'?'Italy':'International');
 recipe.category=recipe.category||(recipe.mealSlots.includes('breakfast')?'Breakfast':recipe.id.includes('soup')?'Soup':recipe.id.includes('rice')?'Rice':'Curry');
 recipe.difficulty=recipe.difficulty||'easy';
 recipe.restingTimeMins=recipe.restingTimeMins||0;
 recipe.alternateNames=recipe.alternateNames||[];
 const names=recipe.ingredients.map(i=>canonicalIngredient(i.name));
 const matches=(re:RegExp)=>names.some(n=>re.test(n));
 const guidance:string[]=[];
 if(matches(/\b(chicken|duck|turkey)\b/))guidance.push('Check the thickest part of poultry with a food thermometer: at least 74°C. Keep raw poultry separate from ready-to-eat ingredients.');
 if(matches(/\b(minced lamb|minced beef|minced pork|ground meat|pork sausage)\b/))guidance.push('Cook ground red meat and sausages to at least 71°C using a food thermometer.');
 if(matches(/\b(lamb|goat meat|beef|pork)\b/))guidance.push('For intact red meat cuts, verify at least 63°C and rest 3 minutes; cook ground meat to 71°C.');
 if(matches(/\b(fish|salmon|tuna|prawns|crab|shrimp|squid|mussels|clams)\b/))guidance.push('Cook raw fish to at least 63°C; shellfish flesh must be firm and opaque, and discard unopened shellfish.');
 if(matches(/\begg\b/))guidance.push('Cook eggs until the white and yolk are firm; mixed egg dishes need at least 71°C.');
 if(names.includes('kidney beans'))guidance.push('Soak dry kidney beans at least 5 hours; discard soaking water and boil in fresh water for at least 30 minutes before using. Do not use a slow cooker for raw kidney beans.');
 if(guidance.length)recipe.instructions=[...guidance,...recipe.instructions];
 const alternatives:Record<string,string>={'lemon juice':'Fresh lime juice, equal volume; sourness differs.','lime juice':'Fresh lemon juice, equal volume; flavor differs.','coconut oil':'Neutral cooking oil; regional flavor changes.','green chilli':'Omit or use less for a milder dish.','coriander leaves':'Fresh parsley if desired; flavor changes.','oil':'Use an appropriate neutral cooking oil; check the label.'};
 if(!recipe.substitutions.length){const ingredient=recipe.ingredients.find(i=>alternatives[canonicalIngredient(i.name)]);if(ingredient)recipe.substitutions=[{ingredient:ingredient.name,alternative:alternatives[canonicalIngredient(ingredient.name)]}];}
 recipe.storageGuidance='Refrigerate perishable leftovers promptly. Verify storage and labels; do not use uncertain leftovers.';
 recipe.leftoverGuidance='Only use reliably chilled leftovers within the documented storage limit; never repeatedly reheat.';
 recipe.equipment=recipe.instructions.some(s=>/bake|oven|roast in an oven/i.test(s))?['Oven','Mixing bowl','Knife']:recipe.instructions.some(s=>/steam|steamer/i.test(s))?['Steamer','Mixing bowl','Knife']:recipe.cookTimeMins===0?['Mixing bowl','Knife']:['Stovetop pan or pot','Knife','Mixing bowl'];
}


function scaleQty(qty: number, baseServings: number, targetServings: number): number {
  if (baseServings <= 0 || targetServings <= 0) return Math.round(qty * 100) / 100;
  return Math.round(qty * (targetServings / baseServings) * 100) / 100;
}

function formatQty(qty: number, unit: string): string {
  const clean = Math.abs(qty - Math.round(qty)) < 1e-6 ? String(Math.round(qty)) : String(qty);
  return `${clean} ${unit}`.trim();
}

function ingredientMatchesInventory(ing: { name: string; aliases: string[] }, invNorm: string): boolean {
  const candidates = [normalizeProductName(ing.name), ...ing.aliases.map((a) => normalizeProductName(a))].filter(Boolean);
  return candidates.some((c) => c === invNorm || c.includes(invNorm) || invNorm.includes(c));
}

function hasAllergyConflict(recipe: CuratedRecipeSeed, allergies: string[]): boolean {
  if (!allergies.length) return false;
  const lower = allergies.map((a) => a.trim().toLowerCase()).filter(Boolean);
  const names = recipe.ingredients.map(i=>canonicalIngredient(i.name));
  return lower.some((allergy) => {
    if (recipe.allergens.includes(allergy)) return true;
    const syns = ALLERGEN_SYNONYMS[allergy] || [allergy];
    return syns.some(s=>names.some(name=>name===canonicalIngredient(s)||name.split(' ').includes(s)));
  });
}

function isDietaryCompatible(recipe:CuratedRecipeSeed,dietaryPrefs:string[]):boolean{
 const prefs=new Set(dietaryPrefs.map(p=>p.trim().toLowerCase()));
 const t=recipe.dietaryType.toLowerCase(),a=recipe.allergens,names=recipe.ingredients.map(i=>canonicalIngredient(i.name));
 if(prefs.has('vegan')&&(t!=='vegan'||a.some(x=>['egg','dairy','fish','shellfish'].includes(x))))return false;
 if(prefs.has('vegetarian')&&(t==='non-veg'||a.includes('egg')))return false;
 if(prefs.has('eggetarian')&&t==='non-veg'&&(!a.includes('egg')||a.includes('fish')||a.includes('shellfish')))return false;
 if(prefs.has('eggetarian')&&names.some(n=>/chicken|pork|lamb|fish|beef|prawn|goat|mutton|duck|turkey|bacon|ham|crab|shrimp|mussels|squid/.test(n)))return false;
 if(prefs.has('pescatarian')&&names.some(n=>/chicken|pork|lamb|beef|goat|mutton|duck|turkey|bacon|ham/.test(n)))return false;
 if(prefs.has('jain')&&(t==='non-veg'||a.includes('egg')||names.some(n=>/onion|garlic|ginger|potato|carrot|raw banana|beet|radish|shallot|tapioca|mushroom/.test(n))))return false;
 if(prefs.has('no onion or garlic')&&names.some(n=>/onion|garlic|shallot/.test(n)))return false;
 if(prefs.has('gluten-free')&&hasAllergyConflict(recipe,['gluten']))return false;
 if(prefs.has('dairy-free')&&hasAllergyConflict(recipe,['dairy']))return false;
 return true;
}

export interface RecipeRecommendationOptions {
  dietaryPrefs?: string[];
  allergies?: string[];
  maxCookingTime?: number | null;
  householdSize?: number;
  cuisinePrefs?: string[];
  budgetPreference?: 'budget' | 'balanced' | 'premium';
  browseAll?: boolean;
  exclusions?: string[];
  measures?: Measures;
  verifiedCookedIds?:ReadonlySet<string>;
}

export function recommendRecipes(
  inventory: InventoryItem[],
  options: RecipeRecommendationOptions = {}
): Recipe[] {
  const dietaryPrefs = options.dietaryPrefs || [];
  const allergies = options.allergies || [];
  const cuisinePrefs = (options.cuisinePrefs || []).map((c) => c.trim().toLowerCase()).filter(Boolean);
  const targetServings = Math.max(1, Math.min(12, options.householdSize || 2));

  // Strictly exclude expired inventory items
  const usable = inventory
    .filter(item=>item.status!=='expired')
    .map((item) => ({
      ...item,
      ...computeDaysAndStatus(item.expiryDate),
      normName: normalizeProductName(item.name),
    }))
    .filter((item) => item.status !== 'expired' && item.quantity > 0);

  if (usable.length === 0 && !options.browseAll) return [];

  const scored: { recipe: Recipe; sortTuple: [number, number, number, number] }[] = [];

  for (const rec of CURATED_RECIPES) {
    if (hasAllergyConflict(rec, allergies)) continue;
    if (options.exclusions?.some(e => rec.ingredients.some(i => canonicalIngredient(i.name) === canonicalIngredient(e)))) continue;
    const totalTime = rec.prepTimeMins + rec.cookTimeMins;
    if (options.maxCookingTime && options.maxCookingTime > 0 && totalTime > options.maxCookingTime) continue;
    if (dietaryPrefs.length && !isDietaryCompatible(rec, dietaryPrefs)) continue;

    const requiredIngredients:RecipeIngredient[]=rec.ingredients.map(ing=>{
      const qty=scaleQty(ing.quantity,rec.servings,targetServings);
      return {name:ing.name,numericQuantity:qty,unit:ing.unit,quantity:formatQty(qty,ing.unit)};
    });
    const matched=allocateIngredients(requiredIngredients,usable,options.measures,options.verifiedCookedIds);
    const usedIngredients=matched.used,missingIngredients=matched.missing,expiringUsed=new Set(matched.urgent);
    if (!usedIngredients.length && !options.browseAll) continue;
    const checkedCount=requiredIngredients.filter(i=>canonicalIngredient(i.name)!=='water').length;
    const availabilityRatio=matched.full.length/Math.max(1,checkedCount);
    const pantryUtilizationPct = Math.round(availabilityRatio * 100);
    const expiringBonus = Math.min(30, expiringUsed.size * 15);
    const cuisineBonus = cuisinePrefs.includes(rec.cuisine.toLowerCase()) ? 6 : 0;
    const budgetBonus = options.budgetPreference && rec.budgetTier === options.budgetPreference ? 4 : 0;
    const timePenalty = Math.max(0, (totalTime - 25) * 0.25);
    const matchScore = Math.round(
      Math.min(100, Math.max(10, availabilityRatio * 65 + expiringBonus + cuisineBonus + budgetBonus - timePenalty))
    );

    const rankingReasons = [`${matched.full.length} of ${checkedCount} pantry-checked ingredients fully available`];
    if (expiringUsed.size > 0) rankingReasons.push(`Uses expiring stock: ${[...expiringUsed].join(', ')}`);
    if (missingIngredients.length === 0) rankingReasons.push('Ready to cook with zero extra shopping');

    scored.push({
      recipe: {
        id: rec.id,
        title: rec.title,
        description: rec.description,
        cuisine: rec.cuisine,
        region: rec.region,
        country: rec.country,
        category: rec.category,
        source: rec.source,
        restingTimeMins:rec.restingTimeMins, difficulty:rec.difficulty,equipment:rec.equipment,
        mealSlots: rec.mealSlots,
        prepTimeMins: rec.prepTimeMins,
        cookTimeMins: rec.cookTimeMins,
        totalTimeMins: totalTime,
        servings: targetServings,
        dietaryType: rec.dietaryType,
        dietaryTags: rec.dietaryTags,
        budgetTier: rec.budgetTier,
        primaryTargetIngredient: rec.primaryTargetIngredient,
        requiredIngredients,
        usedIngredients,
        missingIngredients,
        instructions: rec.instructions,
        substitutions: rec.substitutions,
        allergyWarnings: rec.allergens,
        pantryUtilizationPct,
        expiringItemsUsed: [...expiringUsed],
        rankingReasons,
        wasteReductionScore: matchScore,
        matchScore,
      },
      sortTuple: [availabilityRatio, expiringUsed.size, matchScore, -totalTime],
    });
  }

  scored.sort((a, b) => {
    for (let i = 0; i < 4; i++) {
      if (b.sortTuple[i] !== a.sortTuple[i]) return b.sortTuple[i] - a.sortTuple[i];
    }
    return 0;
  });

  return scored.map((s) => s.recipe);
}

function toBase(qty:number,unit:string):{base:string;qty:number}{const result=baseQuantity(qty,unit);return {base:result.unit,qty:result.qty};}

function fromBase(qty: number, base: string): { qty: number; unit: string } {
  if (base === 'g' && qty >= 1000) return { qty: Math.round((qty / 1000) * 100) / 100, unit: 'kg' };
  if (base === 'ml' && qty >= 1000) return { qty: Math.round((qty / 1000) * 100) / 100, unit: 'L' };
  return { qty: Math.round(qty * 100) / 100, unit: base };
}

export function computeMealPlanShoppingDiff(
  mealItems: MealPlanItem[],
  inventory: InventoryItem[],
  existingShopping: ShoppingItem[],
  verifiedCookedIds:ReadonlySet<string>=new Set()
): MealPlanShoppingDiff {
  const aggregated = new Map<
    string,
    { name: string; norm: string; baseUnit: string; requiredBase: number; meals: Set<string> }
  >();

  for (const meal of mealItems) {
    const scale = meal.baseServings && meal.baseServings > 0 ? meal.servings / meal.baseServings : 1;
    for (const ing of meal.ingredients) {
      const norm = canonicalIngredient(ing.name) || ing.name.toLowerCase();
      if(norm==='water')continue;
      const original=(ing.numericQuantity||1)*scale;
      const grams=edibleGrams(ing.name,original,ing.unit||'pcs');
      const {base,qty}=grams!==null?{base:'g',qty:grams}:toBase(original,ing.unit||'pcs');
      const key = `${norm}::${base}`;
      const existing = aggregated.get(key) || {
        name: ing.name,
        norm,
        baseUnit: base,
        requiredBase: 0,
        meals: new Set<string>(),
      };
      existing.requiredBase += qty;
      existing.meals.add(meal.recipeTitle);
      aggregated.set(key, existing);
    }
  }

  const activeInventory = inventory
    .filter(item=>item.status!=='expired')
    .map((item) => ({ ...item, ...computeDaysAndStatus(item.expiryDate), norm: canonicalIngredient(item.name) }))
    .filter((item) => item.status !== 'expired' && item.quantity > 0);

  const pendingShopNorms = existingShopping
    .filter((s) => !s.isCompleted)
    .map((s) => normalizeProductName(s.name))
    .filter(Boolean);

  const toAdd: MealPlanShoppingDiff['toAdd'] = [];
  const alreadyInPantry: MealPlanShoppingDiff['alreadyInPantry'] = [];
  const alreadyOnShoppingList: MealPlanShoppingDiff['alreadyOnShoppingList'] = [];

  for (const entry of aggregated.values()) {
    let pantryAvailBase = 0;
    for (const inv of activeInventory) {
      if (inv.norm === entry.norm && (!isCookedIngredient(inv.name)||verifiedCookedIds.has(inv.id))) {
        const converted=convertIngredientQuantity(entry.name,inv.quantity,inv.unit,entry.baseUnit);
        if(converted!==null)pantryAvailBase+=converted;
      }
    }

    const req = fromBase(entry.requiredBase, entry.baseUnit);
    const missingBase = Math.max(0, entry.requiredBase - pantryAvailBase);

    if (missingBase <= 0.01) {
      alreadyInPantry.push({
        name: entry.name,
        requiredQuantity: req.qty,
        unit: req.unit,
        meals: [...entry.meals],
      });
      continue;
    }

    const onList=existingShopping.filter(s=>!s.isCompleted&&canonicalIngredient(s.name)===entry.norm)
      .reduce((n,s)=>n+(convertIngredientQuantity(entry.name,s.quantity,s.unit,entry.baseUnit)??0),0);
    const remaining=Math.max(0,missingBase-onList);
    if(onList>0){
      const covered=fromBase(Math.min(missingBase,onList),entry.baseUnit);
      alreadyOnShoppingList.push({name:entry.name,missingQuantity:covered.qty,unit:covered.unit,meals:[...entry.meals]});
    }
    if(remaining<=0.01)continue;
    const miss=fromBase(remaining,entry.baseUnit);

    toAdd.push({
      name: entry.name,
      category: 'Other',
      quantity: miss.qty,
      unit: miss.unit,
      isEstimatedQuantity: true,
      reason: `Planned for ${[...entry.meals].join(', ')} (estimated after pantry check)`,
      meals: [...entry.meals],
    });
  }

  return {
    toAdd,
    alreadyInPantry,
    alreadyOnShoppingList,
    overlapIngredientsCount: [...aggregated.values()].filter((v) => v.meals.size > 1).length,
  };
}

export function computeReplenishmentPredictions(
  inventory: InventoryItem[],
  wasteHistory: WasteHistoryItem[]
): PredictionReport {
  const today = getLocalTodayISO();
  const pantryMap = new Map<
    string,
    { displayName: string; category: string; activeQty: number; unit: string; batchCount: number; soonestDays: number | null; purchaseDates: string[] }
  >();

  for (const item of inventory) {
    const norm = normalizeProductName(item.name) || item.name.toLowerCase();
    const { status, daysRemaining } = computeDaysAndStatus(item.expiryDate);
    const cur = pantryMap.get(norm) || {
      displayName: item.name,
      category: item.category,
      activeQty: 0,
      unit: item.unit,
      batchCount: 0,
      soonestDays: null,
      purchaseDates: [],
    };
    if (status !== 'expired') {
      cur.activeQty += item.quantity;
      cur.batchCount += 1;
      if (daysRemaining !== null && (cur.soonestDays === null || daysRemaining < cur.soonestDays)) {
        cur.soonestDays = daysRemaining;
      }
    }
    if (item.purchaseDate) cur.purchaseDates.push(item.purchaseDate);
    pantryMap.set(norm, cur);
  }

  const histMap = new Map<
    string,
    { displayName: string; category: string; unit: string; consumedCount: number; wastedCount: number; consumedQty: number; wastedQty: number; dates: string[] }
  >();

  for (const ev of wasteHistory) {
    const norm = normalizeProductName(ev.itemName) || ev.itemName.toLowerCase();
    const cur = histMap.get(norm) || {
      displayName: ev.itemName,
      category: ev.category,
      unit: ev.unit,
      consumedCount: 0,
      wastedCount: 0,
      consumedQty: 0,
      wastedQty: 0,
      dates: [],
    };
    if (ev.actionType === 'used_before_expiry') {
      cur.consumedCount += 1;
      cur.consumedQty += ev.quantity;
    } else {
      cur.wastedCount += 1;
      cur.wastedQty += ev.quantity;
    }
    if (ev.loggedAt) cur.dates.push(ev.loggedAt.slice(0, 10));
    histMap.set(norm, cur);
  }

  if (pantryMap.size === 0 && wasteHistory.length === 0) {
    return {
      dataSufficiency: 'insufficient',
      message: 'Not enough household inventory or consumption history yet. Add items or log usage to unlock predictions.',
      predictions: [],
      frequentlyPurchased: [],
      frequentlyWasted: [],
      overbuyingAlerts: [],
      totalHistoryEvents: 0,
    };
  }

  const allNorms = new Set([...pantryMap.keys(), ...histMap.keys()]);
  const predictions: ReplenishmentPrediction[] = [];
  const frequentlyPurchased: PredictionReport['frequentlyPurchased'] = [];
  const frequentlyWasted: PredictionReport['frequentlyWasted'] = [];
  const overbuyingAlerts: PredictionReport['overbuyingAlerts'] = [];

  for (const norm of allNorms) {
    const pantry = pantryMap.get(norm);
    const hist = histMap.get(norm);
    const displayName = pantry?.displayName || hist?.displayName || norm;
    const category = pantry?.category || hist?.category || 'Other';
    const unit = pantry?.unit || hist?.unit || 'pcs';
    const activeQty = Math.round((pantry?.activeQty || 0) * 100) / 100;
    const purchasedCount = pantry?.purchaseDates.length || 0;
    const consumedCount = hist?.consumedCount || 0;
    const wastedCount = hist?.wastedCount || 0;

    if (purchasedCount >= 2) {
      frequentlyPurchased.push({ displayName, name: displayName, category, purchaseCount: purchasedCount, activeQuantity: activeQty, unit } as any);
    }
    if (wastedCount >= 1) {
      frequentlyWasted.push({
        name: displayName,
        category,
        wastedCount,
        wastedQuantity: Math.round((hist?.wastedQty || 0) * 100) / 100,
        unit,
      });
    }
    if (((pantry?.batchCount || 0) >= 2 && wastedCount >= 1) || (wastedCount >= 2 && wastedCount > consumedCount)) {
      overbuyingAlerts.push({
        name: displayName,
        reason:
          (pantry?.batchCount || 0) >= 2 && wastedCount >= 1
            ? `${pantry?.batchCount} active batches in pantry with ${wastedCount} wasted event(s).`
            : `Wasted ${wastedCount} time(s) vs consumed ${consumedCount} time(s).`,
        suggestion: 'Consider buying a smaller pack size on your next trip.',
      });
    }

    if (consumedCount >= 2 && hist && hist.consumedQty > 0) {
      const sortedDates = [...hist.dates].sort();
      const firstMs = new Date(sortedDates[0] || today).getTime();
      const lastMs = new Date(sortedDates[sortedDates.length - 1] || today).getTime();
      const spanDays = Math.max(7, Math.round((lastMs - firstMs) / 86400000) + 1);
      const dailyRate = hist.consumedQty / spanDays;
      const estDays = Math.max(0, Math.round(activeQty / dailyRate));
      predictions.push({
        name: displayName,
        normalizedName: norm,
        category,
        prediction: estDays === 0 ? 'Out of stock — restock suggested' : `Estimated to run out in ~${estDays} day(s)`,
        estimatedDaysUntilRunout: estDays,
        recommendedShoppingDate: addDaysToISO(today, Math.max(0, estDays - 1)),
        suggestedQuantity: Math.round(Math.max(1, dailyRate * 7) * 100) / 100,
        unit,
        confidence: consumedCount >= 4 ? 'high' : 'medium',
        dataSufficiency: consumedCount >= 3 ? 'sufficient' : 'limited',
        supportingData: { currentQuantity: activeQty, purchasedCount, consumedCount, wastedCount },
        explanation: `Based on ${consumedCount} consumption events (~${Math.round(dailyRate * 100) / 100} ${unit}/day) and ${activeQty} ${unit} in pantry.`,
      });
    } else if (pantry && pantry.soonestDays !== null && pantry.soonestDays <= 2 && activeQty > 0) {
      predictions.push({
        name: displayName,
        normalizedName: norm,
        category,
        prediction: `Current batch expires in ${Math.max(0, pantry.soonestDays)} day(s)`,
        estimatedDaysUntilRunout: Math.max(0, pantry.soonestDays),
        recommendedShoppingDate: addDaysToISO(today, Math.max(0, pantry.soonestDays)),
        suggestedQuantity: activeQty,
        unit,
        confidence: 'low',
        dataSufficiency: 'limited',
        supportingData: { currentQuantity: activeQty, purchasedCount, consumedCount, wastedCount },
        explanation: `Limited consumption history (${consumedCount} events); flagged because current batch expires soon.`,
      });
    }
  }

  predictions.sort((a, b) => (a.estimatedDaysUntilRunout ?? 999) - (b.estimatedDaysUntilRunout ?? 999));
  frequentlyWasted.sort((a, b) => b.wastedCount - a.wastedCount);

  const overall: PredictionReport['dataSufficiency'] =
    wasteHistory.length >= 5 ? 'sufficient' : wasteHistory.length >= 1 || pantryMap.size >= 1 ? 'limited' : 'insufficient';

  return {
    dataSufficiency: overall,
    message:
      overall === 'sufficient'
        ? 'Predictions derived from logged household purchases, consumption, and pantry stock.'
        : 'Limited consumption history — predictions are conservative and improve as you log usage.',
    predictions,
    frequentlyPurchased,
    frequentlyWasted,
    overbuyingAlerts,
    totalHistoryEvents: wasteHistory.length,
  };
}

export function answerCopilotLocally(params: {
  question: string;
  inventory: InventoryItem[];
  shoppingList: ShoppingItem[];
  mealPlanItems: MealPlanItem[];
  wasteHistory: WasteHistoryItem[];
  dietaryPrefs?: string[];
  allergies?: string[];
  householdSize?: number;
  verifiedCookedIds?:ReadonlySet<string>;
  measures?:Measures;
}): Omit<CopilotMessage, 'id' | 'role' | 'createdAt'> {
  const q = params.question.trim();
  const ql = q.toLowerCase();
  const items = params.inventory.map((i) => ({ ...i, ...computeDaysAndStatus(i.expiryDate) }));

  if (ql.includes('expir') || ql.includes('use soon') || ql.includes('spoil')) {
    const days = ql.includes('week') ? 7 : 3;
    const exp = items
      .filter((i) => i.daysRemaining !== null && i.daysRemaining <= days)
      .sort((a, b) => (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999));
    return {
      content:
        exp.length === 0
          ? `Verified household check: No pantry items are expiring within the next ${days} days.`
          : `Verified pantry items expiring within ${days} days:\n` +
            exp
              .slice(0, 6)
              .map(
                (e) =>
                  `• ${e.name} (${e.quantity} ${e.unit}, ${e.storageLocation}) — ${
                    (e.daysRemaining ?? 0) < 0
                      ? 'expired'
                      : e.daysRemaining === 0
                        ? 'expires today'
                        : `in ${e.daysRemaining} day(s)`
                  }`
              )
              .join('\n'),
      claimType: 'verified_household',
      toolsUsed: ['lookup_expiring'],
      provider: 'deterministic_rule_engine',
      llmActive: false,
    };
  }

  if (ql.includes('waste') || ql.includes('throw away') || ql.includes('threw away') || ql.includes('discard')) {
    const wasted = params.wasteHistory.filter((w) => w.actionType === 'wasted');
    const rescued = params.wasteHistory.filter((w) => w.actionType === 'used_before_expiry');
    if (params.wasteHistory.length === 0) {
      return {
        content: 'Calculated analytics: No consumption or waste events have been logged yet. Mark items as Used or Wasted in your Pantry to track waste.',
        claimType: 'calculated_stat',
        toolsUsed: ['get_waste_analytics'],
        provider: 'deterministic_rule_engine',
        llmActive: false,
      };
    }
    const counts: Record<string, number> = {};
    wasted.forEach((w) => {
      counts[w.itemName] = (counts[w.itemName] || 0) + 1;
    });
    const top = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([n, c]) => `${n} (${c}x)`)
      .join(', ');
    return {
      content: `Calculated household stats: ${wasted.length} wasted event(s) and ${rescued.length} rescued item(s). ${
        top ? `Most frequently discarded: ${top}.` : 'No wasted items logged!'
      }`,
      claimType: 'calculated_stat',
      toolsUsed: ['get_waste_analytics'],
      provider: 'deterministic_rule_engine',
      llmActive: false,
    };
  }

  if (ql.includes('do i need to buy') || ql.includes('already have') || ql.includes('do we need')) {
    const stop = new Set(['do', 'i', 'need', 'to', 'buy', 'have', 'already', 'what', 'ingredients', 'we']);
    const tokens = normalizeProductName(q)
      .split(' ')
      .filter((t) => t && !stop.has(t));
    const matches = tokens.length
      ? items.filter((i) => tokens.some((t) => normalizeProductName(i.name).includes(t)))
      : items;
    if (tokens.length && matches.length === 0) {
      const target = tokens.map((t) => t[0].toUpperCase() + t.slice(1)).join(' ');
      return {
        content: `Verified pantry check: I did not find "${target}" in your active pantry inventory.`,
        claimType: 'verified_household',
        toolsUsed: ['lookup_inventory'],
        provider: 'deterministic_rule_engine',
        llmActive: false,
        actionSuggestion: {
          type: 'add_to_shopping_list',
          label: `Add ${target} to shopping list`,
          requiresConfirmation: true,
          payload: { name: target, quantity: 1, unit: 'pcs', category: 'Other' },
        },
      };
    }
    return {
      content:
        matches.length === 0
          ? 'Verified pantry check: Your pantry is currently empty.'
          : `Verified pantry inventory: ${matches
              .slice(0, 8)
              .map((m) => `${m.name} (${m.quantity} ${m.unit}, ${m.status})`)
              .join(', ')}.`,
      claimType: 'verified_household',
      toolsUsed: ['lookup_inventory'],
      provider: 'deterministic_rule_engine',
      llmActive: false,
    };
  }

  if(/calories|calorie|kcal|nutrition|protein/.test(ql)&&/thali/.test(ql)){
    const thalis=params.mealPlanItems.filter(m=>m.recipeTitle.toLowerCase().startsWith('thali:'));
    if(thalis.length===1){
      const m=thalis[0],n=calculateNutrition(m.ingredients.map(i=>({name:i.name,unit:i.unit,numericQuantity:i.numericQuantity*m.servings/(m.baseServings||m.servings),quantity:''})),m.servings,params.measures);
      return {content:n.perServing.kcal===undefined?'Nutrition estimate unavailable for the saved thali.':(n.complete?'Estimated':'Partial estimate')+' '+Math.round(n.perServing.kcal)+' kcal per serving for '+m.recipeTitle+'; '+n.covered+'/'+n.totalIngredients+' ingredient lines have energy data.',claimType:'calculated_stat',toolsUsed:['calculate_recipe_nutrition'],navigationTarget:'recipes',provider:'deterministic_rule_engine',llmActive:false};
    }
    return {content:'Choose a thali in Build My Thali to calculate its nutrition from selected dishes and servings. I cannot infer which thali or its quantities.',claimType:'calculated_stat',toolsUsed:['calculate_recipe_nutrition'],navigationTarget:'recipes',provider:'deterministic_rule_engine',llmActive:false};
  }
  if(/(?:plan|suggest).*(?:week|weekly)|(?:week|weekly).*(?:plan|meals)/.test(ql)){
    return {content:'Open the weekly planner and select Suggest weekly plan. Its preview reserves existing pantry quantities across meals, respects household preferences and shows shopping gaps. Confirm only when you are happy with the plan.',claimType:'ai_recommendation',toolsUsed:['get_recipe_recommendations','lookup_meal_plan'],navigationTarget:'meal-planner',provider:'deterministic_rule_engine',llmActive:false};
  }
  if(/leftover|bacha hua|bache hue/.test(ql)){
    const safe=params.verifiedCookedIds||new Set<string>();
    const matches=recommendRecipes(params.inventory,{dietaryPrefs:params.dietaryPrefs,allergies:params.allergies,verifiedCookedIds:safe,measures:params.measures,householdSize:params.householdSize}).filter(r=>r.usedIngredients.some(i=>isCookedIngredient(i.name))&&(!/rice|chawal/.test(ql)||r.usedIngredients.some(i=>canonicalIngredient(i.name)==='cooked rice'))).slice(0,3);
    if(matches.length)return {content:'Based on your recorded storage confirmations: '+matches.map(r=>r.title+' ('+r.missingIngredients.length+' missing ingredients)').join('; ')+'. Recheck the storage history before using any batch.',recipeIds:matches.map(r=>r.id),claimType:'ai_recommendation',toolsUsed:['leftover_safety_check','get_recipe_recommendations'],provider:'deterministic_rule_engine',llmActive:false};

    return {content:'Open Kitchen → Second Serve and confirm the preparation time and uninterrupted refrigerator storage for the cooked batch. I will not suggest reusing leftovers with an unknown storage history.',claimType:'verified_household',toolsUsed:['leftover_safety_check'],navigationTarget:'recipes',provider:'deterministic_rule_engine',llmActive:false};
  }

  if (ql.includes('cook') || ql.includes('dinner') || ql.includes('recipe') || ql.includes('meal plan') || ql.includes('without buying') || /banaye|banay[eai]|bana sak|khana|khane|kya bana|breakfast|lunchbox|leftover|mere paas|ghar mein|dish|suggest karo|dessert|snacks/.test(ql)) {
    const budgetPreference = ql.includes('affordable') || ql.includes('budget') ? 'budget' : undefined;
    const dietaryPrefs=[...(params.dietaryPrefs||[])];
    if(/\bvegan\b/.test(ql))dietaryPrefs.push('Vegan');
    else if(!/non[- ]?veg/.test(ql)&&/vegetarian|\bveg\b/.test(ql))dietaryPrefs.push('Vegetarian');
    let recs = recommendRecipes(params.inventory, {
      dietaryPrefs,
      allergies: params.allergies,
      householdSize: params.householdSize,
      budgetPreference,measures:params.measures,verifiedCookedIds:params.verifiedCookedIds,
      maxCookingTime: Number(ql.match(/(\d+)\s*(?:min|minute)/)?.[1])||undefined,
    });
    if(/bina onion garlic|no onion or garlic/.test(ql)) recs=recs.filter(r=>!r.requiredIngredients?.some(i=>/onion|garlic|shallot/.test(canonicalIngredient(i.name))));
    const cuisine=CURATED_RECIPES.map(r=>r.cuisine).find(c=>ql.includes(c.toLowerCase()));
    if(cuisine)recs=recs.filter(r=>r.cuisine===cuisine);
    if(/non[- ]?veg/.test(ql))recs=recs.filter(r=>r.dietaryType==='Non-Veg');
    if(/breakfast|nashta/.test(ql))recs=recs.filter(r=>r.mealSlots?.includes('breakfast'));
    if(/dessert|sweet|mithai/.test(ql))recs=recs.filter(r=>/sweet|dessert/i.test(r.category||''));
    if(/snacks/.test(ql))recs=recs.filter(r=>r.mealSlots?.includes('snacks'));
    if(/dinner/.test(ql))recs=recs.filter(r=>r.mealSlots?.includes('dinner'));
    const mentioned=CURATED_RECIPES.flatMap(r=>r.ingredients).filter(i=>i.aliases.some(a=>a.length>=3&&(' '+ql.replace(/[^a-z0-9 ]/g,' ')+' ').includes(' '+a.toLowerCase()+' '))).map(i=>canonicalIngredient(i.name));
    if(mentioned.length){const names=new Set(mentioned);recs=recs.filter(r=>r.requiredIngredients?.some(i=>names.has(canonicalIngredient(i.name))));}
    if (ql.includes('without buying')) {
      recs = recs.filter((r) => r.missingIngredients.length === 0);
    }
    if (recs.length === 0) {
      return {
        content:
          'No matching recipes found from your non-expired pantry stock' +
          (ql.includes('without buying') ? ' without buying extra ingredients.' : '.'),
        claimType: 'ai_recommendation',
        toolsUsed: ['get_recipe_recommendations'],
        provider: 'deterministic_rule_engine',
        llmActive: false,
      };
    }
    const top = recs.slice(0, 3);
    const firstMissing = top[0].missingIngredients[0];
    return {
      recipeIds: top.map(r=>r.id),
      content:
        'Recommended from your non-expired pantry:\n' +
        top
          .map(
            (r) =>
              `• ${r.title} (${r.cuisine}, ${r.totalTimeMins} mins, ${r.pantryUtilizationPct}% pantry match, ${r.missingIngredients.length} missing)`
          )
          .join('\n'),
      claimType: 'ai_recommendation',
      toolsUsed: ['get_recipe_recommendations', 'lookup_meal_plan'],
      provider: 'deterministic_rule_engine',
      llmActive: false,
      actionSuggestion: firstMissing
        ? {
            type: 'add_to_shopping_list',
            label: `Add missing ${firstMissing.name} for ${top[0].title}`,
            requiresConfirmation: true,
            payload: {
              name: firstMissing.name,
              quantity: firstMissing.numericQuantity || 1,
              unit: firstMissing.unit || 'pcs',
              category: 'Other',
            },
          }
        : null,
    };
  }

  if (ql.includes('running low') || ql.includes('purchase') || ql.includes('next seven') || ql.includes('7 days') || ql.includes('shopping')) {
    const report = computeReplenishmentPredictions(params.inventory, params.wasteHistory);
    const pendingShop = params.shoppingList.filter((s) => !s.isCompleted);
    if (report.predictions.length === 0 && pendingShop.length === 0) {
      return {
        content: `Estimated replenishment (${report.dataSufficiency} data): ${report.message}`,
        claimType: 'estimated_prediction',
        toolsUsed: ['get_replenishment_predictions', 'lookup_shopping_list'],
        provider: 'deterministic_rule_engine',
        llmActive: false,
      };
    }
    const parts: string[] = [];
    if (report.predictions.length > 0) {
      parts.push(
        'Estimated replenishment needs:\n' +
          report.predictions
            .slice(0, 4)
            .map((p) => `• ${p.name}: ${p.prediction} (${p.confidence} confidence)`)
            .join('\n')
      );
    }
    if (pendingShop.length > 0) {
      parts.push(`Already on your shopping list: ${pendingShop.slice(0, 5).map((s) => s.name).join(', ')}.`);
    }
    return {
      content: parts.join('\n\n'),
      claimType: 'estimated_prediction',
      toolsUsed: ['get_replenishment_predictions', 'lookup_shopping_list'],
      provider: 'deterministic_rule_engine',
      llmActive: false,
    };
  }

  const expiringCount = items.filter((i) => i.daysRemaining !== null && i.daysRemaining <= 3).length;
  const pendingCount = params.shoppingList.filter((s) => !s.isCompleted).length;
  return {
    content: `Verified household summary: ${items.length} item(s) in pantry, ${expiringCount} expiring within 3 days, ${params.mealPlanItems.length} planned meal(s) this week, and ${pendingCount} pending shopping item(s).`,
    claimType: 'verified_household',
    toolsUsed: ['lookup_inventory', 'lookup_expiring', 'lookup_shopping_list', 'lookup_meal_plan'],
    provider: 'deterministic_rule_engine',
    llmActive: false,
  };
}

export function generateDashboardInsights(
  inventory: InventoryItem[],
  wasteHistory: WasteHistoryItem[],
  recipes: Recipe[],
  predictions: PredictionReport
): HouseholdInsightHighlight[] {
  const highlights: HouseholdInsightHighlight[] = [];
  const urgent = inventory
    .map((i) => ({ ...i, ...computeDaysAndStatus(i.expiryDate) }))
    .filter((i) => i.daysRemaining !== null && i.daysRemaining >= 0 && i.daysRemaining <= 2)
    .sort((a, b) => (a.daysRemaining ?? 99) - (b.daysRemaining ?? 99));

  if (urgent.length > 0) {
    highlights.push({
      id: 'insight-expiry',
      type: 'expiry',
      message: `${urgent[0].name} is approaching its recorded expiration date (${urgent[0].daysRemaining === 0 ? 'today' : `in ${urgent[0].daysRemaining} day(s)`}). Consider using it in tonight's meal.`,
      basis: 'verified_household',
      targetScreen: 'pantry',
    });
  }

  if (recipes.length > 0) {
    const top = recipes[0];
    highlights.push({
      id: 'insight-recipe',
      type: 'recipe',
      message: `You already have ${top.pantryUtilizationPct ?? 0}% of the ingredients needed for ${top.title}.`,
      basis: 'calculated_stat',
      targetScreen: 'recipes',
    });
  }

  if (predictions.overbuyingAlerts.length > 0) {
    highlights.push({
      id: 'insight-overbuying',
      type: 'overbuying',
      message: `${predictions.overbuyingAlerts[0].name}: ${predictions.overbuyingAlerts[0].reason}`,
      basis: 'calculated_stat',
      targetScreen: 'insights',
    });
  } else if (predictions.predictions.length > 0) {
    highlights.push({
      id: 'insight-replenish',
      type: 'replenishment',
      message: `${predictions.predictions[0].name}: ${predictions.predictions[0].prediction}.`,
      basis: 'estimated_prediction',
      targetScreen: 'insights',
    });
  }

  const pricedItems = inventory.filter((i) => typeof i.price === 'number' && i.price > 0);
  if (pricedItems.length > 0) {
    const total = Math.round(pricedItems.reduce((sum, i) => sum + (i.price || 0), 0) * 100) / 100;
    highlights.push({
      id: 'insight-spending',
      type: 'spending',
      message: `Recorded pantry value across ${pricedItems.length} priced item(s): ₹${total}.`,
      basis: 'verified_household',
      targetScreen: 'pantry',
    });
  }

  return highlights;
}
