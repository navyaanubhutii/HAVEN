import type {InventoryItem,MealPlanItem,ShoppingItem,WasteHistoryItem} from '../types';

export function householdAnswer(question:string, inventory:InventoryItem[], shopping:ShoppingItem[], plan:MealPlanItem[], events:WasteHistoryItem[]) {
  const q = question.trim().toLowerCase().replace(/[?.!]+$/, '');
  const reply = (content:string, source:string)=>({content,claimType:'verified_household' as const,toolsUsed:[source],provider:'local',llmActive:false});
  if (/^(what('s| is) (still )?on my shopping list|show my shopping list)$/.test(q)){
    const rows = shopping.filter(i=>!i.isCompleted);
    return reply(rows.length ? 'Still to buy: '+rows.map(i=>i.name+' × '+i.quantity+' '+i.unit).join('; ')+'.':'Your shopping list has no open items.','shopping_list');
  }
  if (/^(which items have no expiry date|show undated items)$/.test(q)) {
    const rows = inventory.filter(i=>!i.expiryDate && i.quantity>0);
    return reply(rows.length?'Check labels for '+rows.map(i=>i.name+' ('+i.storageLocation+')').join(', ')+'.':'No undated batches in your current inventory.','inventory');
  }
  const day=q.match(/(?:planned for|plan for|on) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/);
  if(day && /meal|planned/.test(q)){
    const rows=plan.filter(m=>m.dayOfWeek===day[1]);
    return reply(rows.length?rows.map(m=>m.mealSlot+': '+m.recipeTitle+' ('+m.servings+' servings)').join('; '):'No meals planned for '+day[1]+'.','meal_plan');
  }
  const query=q.match(/^(?:where (?:is|are)|how much of|do i have|find) (?:my |the |any )?(.+?)(?: in stock| left| stored)?$/);
  if(query){
    const name=query[1].trim();
    const rows=inventory.filter(i=>i.quantity>0 && i.name.toLowerCase().includes(name));
    return reply(rows.length?rows.map(i=>i.name+' · '+i.quantity+' '+i.unit+' in '+i.storageLocation+' · '+(i.expiryDate?(i.expirySource==='estimated'?'estimated ':'recorded ')+i.expiryDate:'date unknown')).join('; '):'No pantry name matches “'+name+'”. Try a shorter name.','inventory');
  }
  if(q==='what did i discard most recently'){
    const last=events.filter(e=>e.actionType==='wasted').sort((a,b)=>b.loggedAt.localeCompare(a.loggedAt))[0];
    return reply(last?last.itemName+' · '+last.quantity+' '+last.unit+' on '+last.loggedAt.slice(0,10):'No discards recorded in the available history.','history');
  }
  return null;
}
