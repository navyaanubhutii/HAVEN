import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AuthProvider } from '../contexts/AuthContext';
import { AuthScreen } from '../screens/AuthScreen';
import { GuestMigrationModal } from '../components/GuestMigrationModal';
import { validateEmail, validatePassword } from '../services/auth';
import {
  GUEST_INVENTORY_KEY,
  applyLocalScanOperations,
  createDefaultGuestInventory,
} from '../services/inventoryRepository';
import {
  GUEST_SHOPPING_KEY,
  createDefaultGuestShoppingList,
} from '../services/shoppingRepository';
import {
  clearLocalGuestWorkspaceData,
  inspectGuestDataForMigration,
} from '../services/guestMigration';
import { InventoryItem } from '../types';

describe('Stage 2 Auth Validation & Error Handling', () => {
  it('validates email and password strength', () => {
    expect(validateEmail('')).toBe('Email address is required.');
    expect(validateEmail('not-an-email')).toBe('Please enter a valid email address.');
    expect(validateEmail('navya@example.com')).toBeNull();

    expect(validatePassword('')).toBe('Password is required.');
    expect(validatePassword('short')).toBe('Password must be at least 8 characters long.');
    expect(validatePassword('strongPass123')).toBeNull();
  });

  it('shows honest unconfigured Supabase notice and allows Demo Guest mode', async () => {
    render(
      <AuthProvider>
        <AuthScreen />
      </AuthProvider>
    );

    expect(await screen.findByText(/Supabase cloud environment not configured/i)).toBeInTheDocument();
    const submitBtn = screen.getByRole('button', { name: /Sign In/i });
    expect(submitBtn).toBeDisabled();

    const guestBtn = screen.getByRole('button', { name: /Continue as Demo Guest/i });
    expect(guestBtn).toBeEnabled();
    fireEvent.click(guestBtn);

    await waitFor(() => {
      expect(localStorage.getItem('haven_guest_mode_active_v2')).toBe('true');
    });
  });

  it('switches between Sign In, Create Account, and Forgot Password modes', async () => {
    render(
      <AuthProvider>
        <AuthScreen />
      </AuthProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: /Don't have an account\? Create Account/i }));
    expect(screen.getByLabelText(/Full Name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Confirm Password/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Already have an account\? Sign In/i }));
    fireEvent.click(screen.getByRole('button', { name: /Forgot password\?/i }));
    expect(screen.getByRole('heading', { name: /Reset your password/i })).toBeInTheDocument();
  });
});

describe('Stage 2 Guest Isolation & Consent-Based Migration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('ignores seed guest items and detects only user-created guest items with duplicate counts', () => {
    const seedInv = createDefaultGuestInventory();
    const seedShop = createDefaultGuestShoppingList();

    localStorage.setItem(GUEST_INVENTORY_KEY, JSON.stringify(seedInv));
    localStorage.setItem(GUEST_SHOPPING_KEY, JSON.stringify(seedShop));

    const seedOnly = inspectGuestDataForMigration([]);
    expect(seedOnly.summary.hasMeaningfulData).toBe(false);
    expect(seedOnly.summary.inventoryCount).toBe(0);

    const customItem: InventoryItem = {
      id: 'item-custom-1',
      name: 'Amul Paneer 200g',
      category: 'Dairy',
      quantity: 1,
      unit: 'pack',
      purchaseDate: '2026-12-29',
      expiryDate: '2027-01-03',
      storageLocation: 'Fridge',
      status: 'fresh',
      daysRemaining: 5,
      expirySource: 'user_entered',
      isEstimatedExpiry: false,
    };

    localStorage.setItem(GUEST_INVENTORY_KEY, JSON.stringify([customItem, ...seedInv]));

    const cloudExisting: InventoryItem[] = [
      { ...customItem, id: 'cloud-1', name: 'Amul Paneer' },
    ];

    const detected = inspectGuestDataForMigration(cloudExisting);
    expect(detected.summary.hasMeaningfulData).toBe(true);
    expect(detected.summary.inventoryCount).toBe(1);
    expect(detected.summary.duplicateNamesCount).toBe(1);

    clearLocalGuestWorkspaceData();
    expect(localStorage.getItem(GUEST_INVENTORY_KEY)).toBeNull();
    expect(localStorage.getItem(GUEST_SHOPPING_KEY)).toBeNull();
  });

  it('renders GuestMigrationModal choices and invokes explicit callbacks', async () => {
    const onImport = vi.fn().mockResolvedValue(undefined);
    const onKeepSeparate = vi.fn();
    const onSkip = vi.fn();

    render(
      <GuestMigrationModal
        householdName="Navya Home"
        summary={{
          inventoryCount: 2,
          shoppingCount: 1,
          wasteCount: 0,
          hasMeaningfulData: true,
          duplicateNamesCount: 1,
        }}
        onImport={onImport}
        onKeepSeparate={onKeepSeparate}
        onSkip={onSkip}
      />
    );

    expect(screen.getByText(/Navya Home/i)).toBeInTheDocument();
    expect(screen.getByText(/1 item already exist/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Import my local data/i }));
    await waitFor(() => {
      expect(onImport).toHaveBeenCalledWith(false);
    });

    fireEvent.click(screen.getByRole('button', { name: /Keep local separate/i }));
    expect(onKeepSeparate).toHaveBeenCalledTimes(1);
  });

  it('preserves expiry provenance and handles duplicate merge vs separate vs skip locally', () => {
    const existing: InventoryItem[] = [
      {
        id: 'inv-1',
        name: 'Toned Milk',
        category: 'Dairy',
        quantity: 1,
        unit: 'L',
        purchaseDate: '2026-12-28',
        expiryDate: '2027-01-01',
        storageLocation: 'Fridge',
        status: 'use_soon',
        daysRemaining: 3,
        expirySource: 'manufacturer_verified',
        isEstimatedExpiry: false,
      },
    ];

    const result = applyLocalScanOperations(existing, [
      {
        action: 'combine',
        targetItemId: 'inv-1',
        confirmedDifferentExpiryMerge: true,
        item: {
          name: 'Toned Milk',
          category: 'Dairy',
          quantity: 500,
          unit: 'ml',
          purchaseDate: '2026-12-29',
          expiryDate: '2027-01-02',
          expirySource: 'estimated',
          isEstimatedExpiry: true,
          storageLocation: 'Fridge',
          ocrConfidence: 0.92,
          parseConfidence: 'high',
        },
      },
      {
        action: 'add_separate',
        item: {
          name: 'Brown Bread',
          category: 'Bakery',
          quantity: 1,
          unit: 'pack',
          purchaseDate: '2026-12-29',
          expiryDate: '2027-01-02',
          expirySource: 'user_entered',
          isEstimatedExpiry: false,
          storageLocation: 'Pantry',
          ocrConfidence: null,
          parseConfidence: 'high',
        },
      },
      {
        action: 'skip',
        item: {
          name: 'Skipped Item',
          category: 'Other',
          quantity: 1,
          unit: 'pcs',
          purchaseDate: '2026-12-29',
          expiryDate: '2027-01-05',
          expirySource: 'estimated',
          isEstimatedExpiry: true,
          storageLocation: 'Pantry',
          ocrConfidence: null,
          parseConfidence: 'low',
        },
      },
    ]);

    expect(result.combinedCount).toBe(1);
    expect(result.addedCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    const mergedMilk = result.nextInventory.find((i) => i.id === 'inv-1');
    expect(mergedMilk?.quantity).toBe(1.5);
    expect(mergedMilk?.unit).toBe('L');
    expect(mergedMilk?.expirySource).toBe('manufacturer_verified');
  });
});
