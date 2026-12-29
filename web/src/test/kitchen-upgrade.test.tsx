import React from 'react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {render,screen,fireEvent,within,waitFor} from '@testing-library/react';
import {CURATED_RECIPES,recommendRecipes,computeMealPlanShoppingDiff,answerCopilotLocally} from '../services/intelligenceEngine';
import {canonicalIngredient,convertQuantity} from '../kitchen/ingredients';
import {allocateIngredients} from '../kitchen/availability';
import {calculateNutrition,convertIngredientQuantity,nutritionRecord,estimateRecipeCost} from '../kitchen/nutrition';
import {makeThali,reserveInventory} from '../kitchen/workspace';
import {RecipesScreen} from '../screens/RecipesScreen';
import type {InventoryItem,RecipeIngredient,MealPlanItem,ShoppingItem} from '../types';
import {getLocalTodayISO,addDaysToISO} from '../services/store';
const today=getLocalTodayISO();
const inv=(name:string,quantity:number,unit='g',id=name,days=3,price?:number):InventoryItem=>({id,name,quantity,unit,category:'Other',expiryDate:addDaysToISO(today,days),purchaseDate:today,status:days<0?'expired':'fresh',daysRemaining:days,storageLocation:'Pantry',currency:'INR',price});
const ing=(name:string,numericQuantity:number,unit='g'):RecipeIngredient=>({name,numericQuantity,unit,quantity:numericQuantity+' '+unit});
beforeEach(()=>localStorage.clear());

describe('Kitchen catalogue structural validation',()=>{
 it('has unique IDs, distinct titles, valid amounts, instructions and classifications',()=>{
  const seen=new Set<string>(),titles=new Set<string>(),slugs=new Set<string>(),contents=new Set<string>();
  const indian=CURATED_RECIPES.filter(r=>r.cuisine==='Indian');
  console.log(`Catalogue: ${indian.length} Indian, ${CURATED_RECIPES.length-indian.length} international. Target: 350 / 150.`);
  for(const r of CURATED_RECIPES){
   expect(seen.has(r.id)).toBe(false);seen.add(r.id);
   const title=r.title.toLowerCase();expect(titles.has(title)).toBe(false);titles.add(title);
   expect(r.id).toMatch(/^[a-z0-9-]+$/);expect(r.source).toBeTruthy();
   expect(r.slug).toBeTruthy();expect(slugs.has(r.slug!)).toBe(false);slugs.add(r.slug!);
   expect(r.region).toBeTruthy();expect(r.country).toBeTruthy();expect(r.category).toBeTruthy();expect(r.difficulty).toBeTruthy();expect(r.equipment?.length).toBeGreaterThan(0);
   const signature=JSON.stringify([r.ingredients.map(i=>[canonicalIngredient(i.name),i.quantity,i.unit]).sort(),r.instructions]);
   expect(contents.has(signature)).toBe(false);contents.add(signature);
   expect(r.title.trim().length).toBeGreaterThan(2);expect(r.description.trim()).not.toBe('');
   expect(r.servings).toBeGreaterThan(0);expect(r.prepTimeMins+r.cookTimeMins).toBeGreaterThan(0);
   expect(r.mealSlots.length).toBeGreaterThan(0);expect(r.instructions.length).toBeGreaterThanOrEqual(3);
   expect(r.instructions.every(x=>x.length>15)).toBe(true);
   const ingredients=new Set<string>();
   for(const i of r.ingredients){expect(i.quantity).toBeGreaterThan(0);expect(['g','kg','ml','L','tsp','tbsp','pcs','cup','katori']).toContain(i.unit);expect(canonicalIngredient(i.name)).toBeTruthy();expect(ingredients.has(canonicalIngredient(i.name))).toBe(false);ingredients.add(canonicalIngredient(i.name));}
   if(r.dietaryType==='Vegan')expect(r.allergens.filter(a=>['egg','fish','dairy','shellfish'].includes(a))).toEqual([]);
  }
  {
    expect(indian.length,'Full Indian catalogue target').toBeGreaterThanOrEqual(350);
    expect(CURATED_RECIPES.length-indian.length,'Full international target').toBeGreaterThanOrEqual(150);
  }
 });
 it('keeps original ingredient identities separate and records traceable USDA data',()=>{
   expect(canonicalIngredient('Tata Sampann Toor Dal 500g')).toBe('pigeon peas split');
   expect(canonicalIngredient('togari bele')).toBe('pigeon peas split');
   expect(canonicalIngredient('dahi')).toBe('curd');
   expect(canonicalIngredient('raw rice')).not.toBe(canonicalIngredient('cooked rice'));
   expect(canonicalIngredient('peanut butter')).not.toBe(canonicalIngredient('peanuts'));
   expect(canonicalIngredient('methi leaves')).not.toBe(canonicalIngredient('methi seeds'));
   expect(nutritionRecord('rice')?.fdcId).toBe(168877);
   expect(nutritionRecord('cooked rice')?.fdcId).toBe(168878);
 });
});

describe('Deterministic kitchen calculations',()=>{
 it('converts compatible units and only source-backed density',()=>{
   expect(convertQuantity(1,'kg','g')).toBe(1000);
   expect(convertQuantity(1,'katori','ml',{cupMl:250,katoriMl:180})).toBe(180);
   expect(convertQuantity(1,'pack','g')).toBeNull();
   expect(convertIngredientQuantity('milk',1,'cup','g')).toBe(244);
   expect(convertIngredientQuantity('paneer',1,'cup','g')).toBeNull();
 });
 it('allocates separate batches, shows shortfalls, excludes expired and incompatible units',()=>{
   const inventory=[inv('atta',.1,'kg','a'),inv('Whole wheat flour',50,'g','b'),inv('atta',20,'kg','expired',-1),inv('atta',1,'pack','pack')];
   const r=allocateIngredients([ing('whole wheat flour',200),ing('whole wheat flour',50)],inventory);
   expect(r.allocations.map(x=>x.batch.id)).toEqual(['a','b']);
   expect(r.missing.reduce((a,x)=>a+x.numericQuantity!,0)).toBeCloseTo(100);
   expect(r.full.length).toBe(0);
   expect(reserveInventory(inventory,[ing('atta',150)]).find(i=>i.id==='a')).toBeUndefined();
 });
 it('does not mark partial ingredient availability as a full match',()=>{
   const recipe=recommendRecipes([inv('palak',1)],{browseAll:true}).find(r=>r.id==='recipe-palak-paneer')!;
   expect(recipe.pantryUtilizationPct).toBe(0);expect(recipe.usedIngredients.length).toBeGreaterThan(0);
   expect(recipe.missingIngredients.some(i=>i.name==='Spinach')).toBe(true);
   expect(recommendRecipes([inv('palak',100)],{browseAll:true,allergies:['dairy']}).some(r=>r.id===recipe.id)).toBe(false);
   expect(recommendRecipes([],{browseAll:true,dietaryPrefs:['Jain']}).some(r=>r.id==='recipe-dal-tadka')).toBe(false);
 });
 it('calculates per serving and total, preserves missing nutrient coverage',()=>{
   const base=calculateNutrition([ing('rice',100)],2),scaled=calculateNutrition([ing('rice',200)],4);
   expect(base.totals.kcal).toBeCloseTo(nutritionRecord('rice')!.nutrients.kcal!);
   expect(scaled.perServing.kcal).toBeCloseTo(base.perServing.kcal!);
   expect(scaled.totals.kcal).toBeCloseTo(base.totals.kcal!*2);
   const partial=calculateNutrition([ing('rice',100),ing('paneer',100)],2);
   expect(partial.complete).toBe(false);expect(partial.covered).toBe(1);
   expect(calculateNutrition([ing('paneer',100)],1).totals.kcal).toBeUndefined();
 });
 it('uses recorded INR prices only and subtracts compatible quantities on shopping list',()=>{
   const stock=[inv('atta',1,'kg','flour',3,80)];
   expect(estimateRecipeCost([ing('Whole wheat flour',250)],stock).total).toBeCloseTo(20);
   expect(estimateRecipeCost([ing('paneer',100)],stock).total).toBeNull();
   const meal:MealPlanItem={id:'m',dayOfWeek:'monday',mealSlot:'lunch',recipeTitle:'roti',servings:2,ingredients:[{name:'atta',numericQuantity:1200,unit:'g'}]};
   const shop:ShoppingItem={id:'s',name:'whole wheat flour',category:'Grains',quantity:100,unit:'g',isAiSuggested:false,isCompleted:false};
   const diff=computeMealPlanShoppingDiff([meal],stock,[shop]);expect(diff.toAdd[0].quantity).toBeCloseTo(100);
 });
 it('combines thali quantities before checking stock',()=>{
   const catalogue=recommendRecipes([],{browseAll:true});
   const r=catalogue.find(r=>r.id==='kitchen-plain-phulka')!;
   const t=makeThali([r,r],[inv('atta',160)],2);
   expect(t.requiredIngredients!.find(i=>canonicalIngredient(i.name)==='whole wheat flour')?.numericQuantity).toBe(320);
   expect(t.missingIngredients.find(i=>canonicalIngredient(i.name)==='whole wheat flour')?.numericQuantity).toBe(160);
 });
 it('recognizes a pantry-grounded Hinglish cooking query',()=>{
   const answer=answerCopilotLocally({question:'Aaj khane mein kya banaye?',inventory:[inv('spinach',250),inv('paneer',200)],shoppingList:[],mealPlanItems:[],wasteHistory:[]});
   expect(answer.claimType).toBe('ai_recommendation');expect(answer.content).toMatch(/pantry|matching/i);
 });
});

describe('Kitchen interactions',()=>{
 it('shows non-veg, vegetarian and vegan choices, including on older vegetarian demo profiles',async()=>{
   render(<RecipesScreen inventory={[]} dietaryPrefs={['Vegetarian']} onNavigate={vi.fn()} onCookRecipe={vi.fn()}/>);
   const diet=screen.getByRole('group',{name:'Recipe diet'});
   fireEvent.click(within(diet).getByRole('button',{name:'Non-veg'}));
   fireEvent.change(screen.getByPlaceholderText('Try dosa, aloo, Karnataka…'),{target:{value:'Butter chicken'}});
   await waitFor(()=>expect(screen.getByText('Butter chicken',{exact:true})).toBeInTheDocument());
   fireEvent.click(within(diet).getByRole('button',{name:'Vegetarian'}));
   await waitFor(()=>expect(screen.queryByText('Butter chicken',{exact:true})).not.toBeInTheDocument());
   fireEvent.click(within(diet).getByRole('button',{name:'Vegan'}));
   fireEvent.change(screen.getByPlaceholderText('Try dosa, aloo, Karnataka…'),{target:{value:'Besan laddoo'}});
   await waitFor(()=>expect(screen.queryByText('Besan laddoo',{exact:true})).not.toBeInTheDocument());
   fireEvent.click(within(diet).getByRole('button',{name:'Vegetarian'}));
   fireEvent.click(within(screen.getByRole('group',{name:'Meal category'})).getByRole('button',{name:'Desserts'}));
   await waitFor(()=>expect(screen.getByText('Besan laddoo',{exact:true})).toBeInTheDocument());
   fireEvent.click(within(screen.getByRole('group',{name:'Meal category'})).getByRole('button',{name:'Snacks'}));
   fireEvent.change(screen.getByPlaceholderText('Try dosa, aloo, Karnataka…'),{target:{value:'Maddur vade'}});
   await waitFor(()=>expect(screen.getByText('Maddur vade',{exact:true})).toBeInTheDocument());
 });
 it('never relaxes allergens even during explicit non-veg browsing',async()=>{
   render(<RecipesScreen inventory={[]} dietaryPrefs={['Vegetarian']} allergies={['dairy']} onNavigate={vi.fn()} onCookRecipe={vi.fn()}/>);
   fireEvent.click(within(screen.getByRole('group',{name:'Recipe diet'})).getByRole('button',{name:'Non-veg'}));
   fireEvent.change(screen.getByPlaceholderText('Try dosa, aloo, Karnataka…'),{target:{value:'Butter chicken'}});
   await waitFor(()=>expect(screen.queryByText('Butter chicken',{exact:true})).not.toBeInTheDocument());
   fireEvent.change(screen.getByPlaceholderText('Try dosa, aloo, Karnataka…'),{target:{value:'Andhra kodi kura'}});
   await waitFor(()=>expect(screen.getByText('Andhra kodi kura',{exact:true})).toBeInTheDocument());
 });

 it('browses Indian and global, saves recipe, updates quantities, and plans',async()=>{
   const onPlanRecipe=vi.fn(),onAddShoppingItems=vi.fn();
   render(<RecipesScreen inventory={[]} onNavigate={vi.fn()} onCookRecipe={vi.fn()} onPlanRecipe={onPlanRecipe} onAddShoppingItems={onAddShoppingItems}/>);
   fireEvent.click(screen.getByRole('button',{name:'Around the World'}));
   expect(screen.getByRole('heading',{name:'A world of flavours'})).toBeInTheDocument();
   fireEvent.change(screen.getByPlaceholderText('Try dosa, aloo, Karnataka…'),{target:{value:'Greek salad'}});
   await waitFor(()=>expect(screen.getByText('Greek salad',{exact:true})).toBeInTheDocument());
   fireEvent.click(screen.getByRole('button',{name:'Save Greek salad'}));
   fireEvent.click(screen.getByRole('button',{name:'Saved Recipes'}));
   expect(screen.getByText('Greek salad',{exact:true})).toBeInTheDocument();
   fireEvent.click(screen.getByRole('button',{name:'View Details'}));
   const d=screen.getByRole('dialog',{name:'Greek salad'});
   fireEvent.change(within(d).getByLabelText('Adjust servings'),{target:{value:'4'}});
   expect(within(d).getByText('500 g',{exact:true})).toBeInTheDocument();
   fireEvent.click(within(d).getByRole('button',{name:'Add missing to shopping list'}));
   await waitFor(()=>expect(onAddShoppingItems).toHaveBeenCalled());
   fireEvent.click(within(d).getByRole('button',{name:'Add to meal planner'}));
   await waitFor(()=>expect(onPlanRecipe).toHaveBeenCalledWith(expect.objectContaining({servings:4}),'monday','dinner'));
 });
 it('keeps cooking write action behind explicit confirmation',async()=>{
   const onCookRecipe=vi.fn().mockResolvedValue(undefined);
   render(<RecipesScreen inventory={[]} onNavigate={vi.fn()} onCookRecipe={onCookRecipe}/>);
   fireEvent.click(screen.getAllByRole('button',{name:'View Details'})[0]);
   fireEvent.click(screen.getByRole('button',{name:'Start cooking mode'}));
   expect(onCookRecipe).not.toHaveBeenCalled();
   fireEvent.click(screen.getByRole('button',{name:'Next step'}));
   expect(screen.getByText(/Step 2 of/)).toBeInTheDocument();
   fireEvent.click(screen.getByRole('button',{name:'Confirm cooking & log pantry usage'}));
   await waitFor(()=>expect(onCookRecipe).toHaveBeenCalledTimes(1));
 });
});
