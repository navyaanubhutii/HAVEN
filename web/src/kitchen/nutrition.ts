import sourceData from './nutrition-data.json';
import {canonicalIngredient,baseQuantity,defaultMeasures,Measures,convertQuantity} from './ingredients';
import type {RecipeIngredient,InventoryItem} from '../types';
export const nutrientNames={kcal:'Energy (kcal)',kJ:'Energy (kJ)',protein:'Protein (g)',carbs:'Carbohydrates (g)',fat:'Fat (g)',saturatedFat:'Saturated fat (g)',fibre:'Fibre (g)',sugar:'Total sugar (g)',addedSugar:'Added sugar (g)',sodium:'Sodium (mg)',calcium:'Calcium (mg)',iron:'Iron (mg)',potassium:'Potassium (mg)',magnesium:'Magnesium (mg)',vitaminA:'Vitamin A (µg RAE)',vitaminC:'Vitamin C (mg)'} as const;
export type Nutrient=keyof typeof nutrientNames;
type FoodRecord={fdcId:number;description:string;source:string;version:string;basis:string;nutrients:Partial<Record<Nutrient,number>>;portions:Record<string,number>};
const foods:Record<string,FoodRecord>=sourceData;
export const nutritionRecord=(name:string)=>foods[canonicalIngredient(name)];
export function edibleGrams(name:string,qty:number,unit:string,measures:Measures=defaultMeasures):number|null{
  if(!Number.isFinite(qty)||qty<0)return null;
  const base=baseQuantity(qty,unit,measures);
  if(base.unit==='g')return base.qty;
  const record=nutritionRecord(name);
  if(!record)return null;
  if(base.unit==='ml'){
    // USDA source household measures; normalize to 240 ml cup or 15 ml tablespoon.
    const p=record.portions;
    const density=p.cup?p.cup/240:p.tbsp?p.tbsp/15:p.tsp?p.tsp/5:p.L?p.L/1000:undefined;
    return density?base.qty*density:null;
  }
  // Recipe eggs are unspecified size: do not assume piece weights.
  if(unit.toLowerCase()==='large'&&record.portions.large)return qty*record.portions.large;
  return null;
}
export function convertIngredientQuantity(name:string,qty:number,from:string,to:string,measures=defaultMeasures):number|null{
 const direct=convertQuantity(qty,from,to,measures);
 if(direct!==null)return direct;
 const grams=edibleGrams(name,qty,from,measures);
 const target=edibleGrams(name,1,to,measures);
 return grams!==null&&target!==null&&target>0?grams/target:null;
}
export function calculateNutrition(ingredients:RecipeIngredient[],servings:number,measures=defaultMeasures){
  const totals:Partial<Record<Nutrient,number>>={};
  const counts:Partial<Record<Nutrient,number>>={};
  const breakdown=ingredients.map(ingredient=>{
    const record=nutritionRecord(ingredient.name);
    const grams=edibleGrams(ingredient.name,ingredient.numericQuantity??0,ingredient.unit??'',measures);
    const values:Partial<Record<Nutrient,number>>={};
    if(record&&grams!==null)for(const key of Object.keys(nutrientNames) as Nutrient[]){
      const value=record.nutrients[key];
      if(typeof value==='number'&&Number.isFinite(value)){
        values[key]=grams*value/100;
        totals[key]=(totals[key]??0)+values[key]!;
        counts[key]=(counts[key]??0)+1;
      }
    }
    return {ingredient:ingredient.name,grams,record,values};
  });
  const covered=breakdown.filter(b=>b.values.kcal!==undefined).length;
  const divisor=Math.max(1,servings);
  const perServing:Partial<Record<Nutrient,number>>={};
  for(const key of Object.keys(totals) as Nutrient[])perServing[key]=totals[key]!/divisor;
  return {totals,perServing,counts,breakdown,covered,totalIngredients:ingredients.length,complete:ingredients.length>0&&covered===ingredients.length};
}
export function estimateRecipeCost(ingredients:RecipeIngredient[],inventory:InventoryItem[]){
  let total=0,covered=0;
  for(const i of ingredients){
    const required=i.numericQuantity??0;
    const candidates=inventory.filter(x=>canonicalIngredient(x.name)===canonicalIngredient(i.name)&&x.quantity>0&&x.currency==='INR'&&typeof x.price==='number'&&x.price>=0)
      .sort((a,b)=>b.purchaseDate.localeCompare(a.purchaseDate));
    for(const batch of candidates){
      const native=convertIngredientQuantity(i.name,required,i.unit||'',batch.unit);
      if(native!==null){covered++;total+=batch.price!*native/batch.quantity;break;}
    }
  }
  return {total:covered?total:null,covered,totalIngredients:ingredients.length};
}
