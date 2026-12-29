import type {InventoryItem,RecipeIngredient} from '../types';
import {canonicalIngredient,convertQuantity,defaultMeasures,Measures,isCookedIngredient} from './ingredients';
import {convertIngredientQuantity} from './nutrition';
import {computeDaysAndStatus} from '../services/store';
export interface Allocation {batch:InventoryItem;quantity:number;ingredient:string}
export function allocateIngredients(requirements:RecipeIngredient[],inventory:InventoryItem[],measures:Measures=defaultMeasures,verifiedCookedIds:ReadonlySet<string>=new Set()){
  const batches=inventory.filter(b=>b.quantity>0&&b.status!=='expired'&&computeDaysAndStatus(b.expiryDate).status!=='expired'&&(!isCookedIngredient(b.name)||verifiedCookedIds.has(b.id)))
    .sort((a,b)=>(a.expiryDate||'9999').localeCompare(b.expiryDate||'9999'));
  const available=new Map(batches.map(b=>[b.id,b.quantity]));
  const allocations:Allocation[]=[];
  const used:RecipeIngredient[]=[];const missing:RecipeIngredient[]=[];const full:RecipeIngredient[]=[];
  const urgent=new Set<string>();
  for(const ing of requirements){
    if(canonicalIngredient(ing.name)==='water')continue;
    const required=ing.numericQuantity??0,unit=ing.unit??'pcs';
    let remaining=required;
    for(const batch of batches){
      if(remaining<=1e-7||canonicalIngredient(batch.name)!==canonicalIngredient(ing.name))continue;
      const amount=available.get(batch.id)||0;
      const converted=convertIngredientQuantity(ing.name,amount,batch.unit,unit,measures);
      if(converted===null||converted<=0)continue;
      const take=Math.min(converted,remaining);
      const native=convertIngredientQuantity(ing.name,take,unit,batch.unit,measures)!;
      allocations.push({batch,quantity:native,ingredient:ing.name});
      available.set(batch.id,Math.max(0,amount-native));remaining-=take;
      const s=computeDaysAndStatus(batch.expiryDate).status;
      if(s==='expiring_today'||s==='use_soon')urgent.add(batch.name);
    }
    const consumed=required-Math.max(remaining,0);
    if(consumed>1e-7){
      const a=allocations.find(x=>x.ingredient===ing.name)!;
      used.push({...ing,numericQuantity:consumed,quantity:`${Number(consumed.toFixed(4))} ${unit}`,pantryItem:a.batch.name,pantryQuantity:`${a.batch.quantity} ${a.batch.unit}`,status:a.batch.status});
    }
    if(remaining>1e-7)missing.push({...ing,numericQuantity:remaining,quantity:`${Number(remaining.toFixed(4))} ${unit}`});
    else full.push(ing);
  }
  return {allocations,used,missing,full,urgent:[...urgent]};
}
