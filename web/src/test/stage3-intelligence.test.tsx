import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  answerCopilotLocally,
  computeMealPlanShoppingDiff,
  computeReplenishmentPredictions,
  recommendRecipes,
} from '../services/intelligenceEngine';
import { RecipesScreen } from '../screens/RecipesScreen';
import { MealPlannerScreen } from '../screens/MealPlannerScreen';
import { CopilotScreen } from '../screens/CopilotScreen';
import { InventoryItem, MealPlanItem, ShoppingItem, WasteHistoryItem } from '../types';
import { addDaysToISO, getLocalTodayISO } from '../services/store';

const today = getLocalTodayISO();

const sampleInventory: InventoryItem[] = [
  {
    id: 'inv-spinach',
    name: 'Fresh Baby Spinach',
    category: 'Vegetables',
    quantity: 250,
    unit: 'g',
    purchaseDate: today,
    expiryDate: addDaysToISO(today, 1),
    storageLocation: 'Fridge',
    status: 'use_soon',
    daysRemaining: 1,
  },
  {
    id: 'inv-paneer',
    name: 'Amul Paneer',
    category: 'Dairy',
    quantity: 200,
    unit: 'g',
    purchaseDate: today,
    expiryDate: addDaysToISO(today, 4),
    storageLocation: 'Fridge',
    status: 'fresh',
    daysRemaining: 4,
  },
  {
    id: 'inv-expired',
    name: 'Expired Milk',
    category: 'Dairy',
    quantity: 1,
    unit: 'L',
    purchaseDate: addDaysToISO(today, -10),
    expiryDate: addDaysToISO(today, -2),
    storageLocation: 'Fridge',
    status: 'expired',
    daysRemaining: -2,
  },
];

describe('Stage 3 Intelligence Engine (Frontend)', () => {
  it('excludes expired items and declared allergies from recipe recommendations', () => {
    const recs = recommendRecipes(sampleInventory, { householdSize: 2 });
    expect(recs.length).toBeGreaterThan(0);
    expect(recs.some((r) => r.title === 'Homestyle Palak Paneer')).toBe(true);
    recs.forEach((r) => {
      expect(r.usedIngredients.some((u) => u.pantryItem === 'Expired Milk')).toBe(false);
    });

    const dairyFree = recommendRecipes(sampleInventory, { allergies: ['dairy'] });
    expect(dairyFree.some((r) => r.title === 'Homestyle Palak Paneer')).toBe(false);
  });

  it('computes meal-plan shopping diff with pantry subtraction and deduplication', () => {
    const meals: MealPlanItem[] = [
      {
        id: 'm1',
        dayOfWeek: 'monday',
        mealSlot: 'dinner',
        recipeTitle: 'Homestyle Palak Paneer',
        servings: 3,
        baseServings: 3,
        ingredients: [
          { name: 'Spinach', numericQuantity: 250, unit: 'g' },
          { name: 'Tomatoes', numericQuantity: 150, unit: 'g' },
        ],
      },
    ];
    const shop: ShoppingItem[] = [
      { id: 's1', name: 'Tomatoes', category: 'Vegetables', quantity: 1, unit: 'kg', isAiSuggested: false, isCompleted: false },
    ];

    const diff = computeMealPlanShoppingDiff(meals, sampleInventory, shop);
    expect(diff.alreadyInPantry.some((p) => p.name === 'Spinach')).toBe(true);
    expect(diff.alreadyOnShoppingList.some((s) => s.name === 'Tomatoes')).toBe(true);
    expect(diff.toAdd.length).toBe(0);
  });

  it('reports insufficient data honestly and detects waste/predictions when history exists', () => {
    const emptyReport = computeReplenishmentPredictions([], []);
    expect(emptyReport.dataSufficiency).toBe('insufficient');

    const history: WasteHistoryItem[] = [
      { id: 'w1', itemName: 'Fresh Baby Spinach', category: 'Vegetables', quantity: 100, unit: 'g', actionType: 'used_before_expiry', loggedAt: addDaysToISO(today, -4) },
      { id: 'w2', itemName: 'Fresh Baby Spinach', category: 'Vegetables', quantity: 100, unit: 'g', actionType: 'used_before_expiry', loggedAt: addDaysToISO(today, -1) },
      { id: 'w3', itemName: 'Amul Paneer', category: 'Dairy', quantity: 200, unit: 'g', actionType: 'wasted', loggedAt: today },
    ];
    const report = computeReplenishmentPredictions(sampleInventory, history);
    expect(report.predictions.length).toBeGreaterThan(0);
    expect(report.frequentlyWasted.length).toBe(1);
  });

  it('answers copilot questions with grounded claims and confirmable action suggestions', () => {
    const expRes = answerCopilotLocally({
      question: 'What is expiring this week?',
      inventory: sampleInventory,
      shoppingList: [],
      mealPlanItems: [],
      wasteHistory: [],
    });
    expect(expRes.claimType).toBe('verified_household');
    expect(expRes.content).toContain('Fresh Baby Spinach');

    const missingRes = answerCopilotLocally({
      question: 'Do I need to buy olive oil?',
      inventory: sampleInventory,
      shoppingList: [],
      mealPlanItems: [],
      wasteHistory: [],
    });
    expect(missingRes.actionSuggestion?.requiresConfirmation).toBe(true);
  });
});

describe('Stage 3 Screens UI', () => {
  it('renders Kitchen Intelligence and filters out dairy when allergy is toggled', () => {
    render(
      <RecipesScreen
        inventory={sampleInventory}
        onNavigate={vi.fn()}
        onCookRecipe={vi.fn()}
      />
    );
    expect(screen.getByText('Homestyle Palak Paneer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^dairy$/i }));
    expect(screen.queryByText('Homestyle Palak Paneer')).not.toBeInTheDocument();
  });

  it('renders Weekly Meal Planner and opens shopping diff preview', () => {
    const mealItems: MealPlanItem[] = [
      {
        id: 'm1',
        dayOfWeek: 'monday',
        mealSlot: 'dinner',
        recipeTitle: 'Homestyle Palak Paneer',
        servings: 3,
        baseServings: 3,
        ingredients: [{ name: 'Tomatoes', numericQuantity: 150, unit: 'g' }],
      },
    ];
    render(
      <MealPlannerScreen
        mealPlanItems={mealItems}
        inventory={sampleInventory}
        shoppingList={[]}
        onAddMeal={vi.fn()}
        onUpdateMealServings={vi.fn()}
        onDeleteMeal={vi.fn()}
        onAddShoppingItems={vi.fn()}
      />
    );
    expect(screen.getByText('Homestyle Palak Paneer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Generate Shopping List/i }));
    expect(screen.getByRole('heading', { name: /Pantry-Checked Shopping Diff/i })).toBeInTheDocument();
  });

  it('renders CopilotScreen and invokes onAsk and onConfirmAction', async () => {
    const onAsk = vi.fn().mockResolvedValue(undefined);
    const onConfirmAction = vi.fn().mockResolvedValue(undefined);

    render(
      <CopilotScreen
        messages={[
          {
            id: 'msg-1',
            role: 'assistant',
            content: 'Did not find Milk in pantry.',
            claimType: 'verified_household',
            toolsUsed: ['lookup_inventory'],
            llmActive: false,
            actionSuggestion: {
              type: 'add_to_shopping_list',
              label: 'Add Milk to shopping list',
              requiresConfirmation: true,
              payload: { name: 'Milk', quantity: 1, unit: 'L', category: 'Dairy' },
            },
            createdAt: new Date().toISOString(),
          },
        ]}
        onAsk={onAsk}
        onConfirmAction={onConfirmAction}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Confirm: Add Milk to shopping list/i }));
    await waitFor(() => expect(onConfirmAction).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /What can I cook tonight\?/i }));
    await waitFor(() => expect(onAsk).toHaveBeenCalledWith('What can I cook tonight?'));
  });
});
