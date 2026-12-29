import type {Recipe,RecipeIngredient,MealPlanItem,InventoryItem,DayOfWeek,MealSlot} from '../types';
import {canonicalIngredient,baseQuantity,defaultMeasures,Measures,isCookedIngredient} from './ingredients';
import {allocateIngredients} from './availability';
import {computeDaysAndStatus} from '../services/store';
export interface KitchenPreferences {dietary:string[];allergies:string[];exclusions:string;hideNutrition:boolean;measures:Measures;maxTime:number;skill?:'Any'|'easy'|'intermediate'|'advanced';equipment?:string[];cuisines?:string[];spice?:'Any'|'Mild'|'Medium'|'Hot';budget?:'Any'|'budget'|'balanced'|'premium'}
export const initialPreferences:KitchenPreferences={dietary:[],allergies:[],exclusions:'',hideNutrition:false,measures:defaultMeasures,maxTime:120,skill:'Any',equipment:[],cuisines:[],spice:'Any',budget:'Any'};
export const thaliTemplates:Record<string,string[]> = {
 'Karnataka':['kitchen-steamed-rice','kitchen-homestyle-sambar','kitchen-cabbage-palya','kitchen-kosambari','kitchen-cucumber-raita'],
 'Bengali':['kitchen-steamed-rice','kitchen-aloo-posto','kitchen-shorshe-maach'],
 'South Indian':['kitchen-lemon-rice','kitchen-gongura-pappu','kitchen-avial','kitchen-cucumber-raita'],
 'Punjabi':['kitchen-plain-phulka','kitchen-rajma-masala','recipe-palak-paneer','kitchen-cucumber-raita'],
 'Gujarati':['kitchen-methi-thepla','kitchen-gujarati-kadhi','kitchen-dhokla','kitchen-kosambari'],
 'Maharashtrian':['kitchen-bajra-roti','kitchen-pithla','kitchen-kosambari','kitchen-cucumber-raita'],
 'Everyday':['kitchen-plain-phulka','recipe-dal-tadka','kitchen-kosambari','kitchen-cucumber-raita'],
 'Rajasthani':['kitchen-bajra-roti','kitchen-gatte-ki-sabzi','kitchen-kosambari'],
 'Kerala-inspired':['kitchen-puttu','kitchen-kadala-curry','kitchen-avial'],
 'Student-friendly':['kitchen-plain-phulka','recipe-dal-tadka','kitchen-kosambari'],
};
export function combineIngredients(recipes:Recipe[]):RecipeIngredient[]{
 const m=new Map<string,RecipeIngredient>();
 for(const r of recipes)for(const ing of r.requiredIngredients||[]){
   const b=baseQuantity(ing.numericQuantity??0,ing.unit||'pcs'),key=canonicalIngredient(ing.name)+'::'+b.unit;
   const previous=m.get(key); const n=(previous?.numericQuantity||0)+b.qty;
   m.set(key,{name:ing.name,numericQuantity:n,unit:b.unit,quantity:`${Number(n.toFixed(3))} ${b.unit}`});
 }
 return [...m.values()];
}
export function makeThali(recipes:Recipe[],inventory:InventoryItem[],servings:number,measures=defaultMeasures,verifiedCookedIds:ReadonlySet<string>=new Set()):Recipe{
 const requiredIngredients=combineIngredients(recipes);
 const m=allocateIngredients(requiredIngredients,inventory,measures,verifiedCookedIds);
 const prep=recipes.reduce((sum,r)=>sum+r.prepTimeMins,0);
 const cook=recipes.reduce((sum,r)=>sum+(r.cookTimeMins||0),0);
 return {id:'thali-'+recipes.map(r=>r.id).join('+').slice(0,100),title:('Thali: '+recipes.map(r=>r.title).join(' + ')).slice(0,250),description:'Custom thali; time range is an estimate. Parallel preparation requires enough equipment and safe attention.',cuisine:'Indian',category:'Thali',mealSlots:['lunch','dinner'],servings,prepTimeMins:prep,cookTimeMins:cook,totalTimeMins:prep+cook,restingTimeMins:Math.max(0,...recipes.map(r=>r.restingTimeMins||0)),dietaryType:'Mixed dishes',primaryTargetIngredient:'',requiredIngredients,usedIngredients:m.used,missingIngredients:m.missing,instructions:recipes.flatMap(r=>[r.title,...r.instructions]),allergyWarnings:[...new Set(recipes.flatMap(r=>r.allergyWarnings||[]))],pantryUtilizationPct:Math.round(m.full.length/Math.max(1,requiredIngredients.filter(i=>canonicalIngredient(i.name)!=='water').length)*100),wasteReductionScore:0};
}
export function plannedIngredients(items:MealPlanItem[]):RecipeIngredient[]{
 return items.flatMap(m=>m.ingredients.map(i=>{const n=i.numericQuantity*m.servings/(m.baseServings||m.servings||1);return {name:i.name,quantity:`${n} ${i.unit}`,numericQuantity:n,unit:i.unit};}));
}

export function reserveInventory(inventory:InventoryItem[],requirements:RecipeIngredient[]):InventoryItem[]{
 const allocation=allocateIngredients(requirements,inventory);
 const used=new Map<string,number>();
 for(const a of allocation.allocations)used.set(a.batch.id,(used.get(a.batch.id)||0)+a.quantity);
 return inventory.map(i=>({...i,quantity:Math.max(0,i.quantity-(used.get(i.id)||0))})).filter(i=>i.quantity>1e-7);
}
export function readKitchenPreferences(workspace:string):KitchenPreferences{
 try{const raw=JSON.parse(localStorage.getItem('haven-kitchen-v1:'+workspace+':prefs')||'null');return raw?{...initialPreferences,...raw,measures:{...initialPreferences.measures,...raw.measures}}:initialPreferences;}catch{return initialPreferences;}
}

export type LeftoverHistory=Record<string,{preparedAt:string;chilled:boolean;batchName:string}>;
export function verifiedLeftoverIds(inventory:InventoryItem[],history:LeftoverHistory,now=Date.now()):Set<string>{
 return new Set(inventory.filter(b=>{
   const h=history[b.id]; if(!isCookedIngredient(b.name)||!h?.chilled||h.batchName!==b.name||b.storageLocation!=='Fridge'||b.status==='expired'||computeDaysAndStatus(b.expiryDate).status==='expired')return false;
   const elapsed=now-new Date(h.preparedAt).getTime();
   return Number.isFinite(elapsed)&&elapsed>=0&&elapsed<=(canonicalIngredient(b.name)==='cooked rice'?24:48)*3600000;
 }).map(b=>b.id));
}
export function localLeftoverHistory(workspace:string):LeftoverHistory{
 try{return JSON.parse(localStorage.getItem('haven-kitchen-v1:'+workspace+':leftovers')||'{}')||{};}catch{return {};}
}
