import {canonicalIngredient} from '../kitchen/ingredients';
import React, { useState } from 'react';
import { ALL_CATEGORIES, InventoryItem, ScreenType } from '../types';
import { Search, Mic, Plus, Download, CheckCircle, Trash2, XCircle, Package, Sparkles } from 'lucide-react';
import { exportPantryPDF } from '../services/pdf';

interface PantryScreenProps {
  inventory: InventoryItem[];
  onNavigate: (screen: ScreenType) => void;
  onRescueItem: (id: string) => void; // Internally logs used_before_expiry
  onWasteItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onVoiceAdd?: (spokenText: string) => void;
}

export const PantryScreen: React.FC<PantryScreenProps> = ({
  inventory,
  onNavigate,
  onRescueItem,
  onWasteItem,
  onDeleteItem,
  onVoiceAdd
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [isListening, setIsListening] = useState(false);

  const [location, setLocation] = useState('');
  const [order, setOrder] = useState('expiry');
  const categories = ['All', ...ALL_CATEGORIES];

  const filteredItems = inventory.filter((item) => {
    const matchesSearch = item.name.toLowerCase().includes(search.toLowerCase()) || (search.trim()!==''&&canonicalIngredient(item.name)===canonicalIngredient(search)) || item.category.toLowerCase().includes(search.toLowerCase());
    const matchesCategory =
      selectedCategory === 'All' ||
      item.category === selectedCategory ||
      (selectedCategory === 'Household Essentials' && item.category === 'Household');
    const matchesStatus =
      statusFilter === 'All' ||
      (statusFilter === 'Expiring' && (item.status === 'expiring_today' || item.status === 'expired')) ||
      (statusFilter === 'Use Soon' && item.status === 'use_soon') ||
      (statusFilter === 'Fresh' && item.status === 'fresh');

    return matchesSearch && matchesCategory && matchesStatus && (!location || item.storageLocation === location);
  }).sort((a,b) => order === 'name' ? a.name.localeCompare(b.name) :
    order === 'purchase' ? b.purchaseDate.localeCompare(a.purchaseDate) :
    (a.daysRemaining ?? Infinity) - (b.daysRemaining ?? Infinity));

  const handleVoiceInput = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('Web Speech API is not supported in this browser environment. You can add items manually.');
      return;
    }
    try {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      recognition.lang = 'en-US';
      recognition.start();
      setIsListening(true);

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setIsListening(false);
        if (onVoiceAdd) {
          onVoiceAdd(transcript);
        } else {
          onNavigate('add-item');
        }
      };

      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
    } catch (e) {
      setIsListening(false);
    }
  };

  return (
    <div className="space-y-4 pb-24 animate-fade-in max-w-md mx-auto">
      {/* Top Header & Actions */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">Your pantry</h1>
          <p className="text-xs text-slate-500">{inventory.length} total items logged</p>
        </div>

        <div className="flex items-center gap-2">
          {/* PDF Export */}
          <button
            onClick={() => exportPantryPDF(inventory)}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 transition-colors"
            title="Export Pantry PDF Report"
          >
            <Download className="w-4 h-4" />
          </button>

          {/* Add Item Button */}
          <button
            onClick={() => onNavigate('add-item')}
            className="py-2 px-3 rounded-xl bg-haven-600 hover:bg-haven-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Item</span>
          </button>
        </div>
      </div>

      <section className="rounded-2xl bg-emerald-950 text-white p-5 space-y-3">
        <h2 className="text-xl font-serif">On your shelves</h2>
        <div className="flex flex-wrap gap-2">
          {['', ...Array.from(new Set(inventory.map(i=>i.storageLocation).filter(Boolean)))].map(place =>
            <button key={place} aria-pressed={location===place} onClick={()=>setLocation(place)}
              className={`rounded-full px-3 py-2 text-xs border border-white/40 ${location===place?'bg-lime-100 text-emerald-950':''}`}>
              {place || 'All locations'} · {inventory.filter(i=>!place||i.storageLocation===place).length}
            </button>)}
        </div>
        <div className="flex justify-between items-center text-xs gap-2">
          <span aria-live="polite">{filteredItems.length} batches · {filteredItems.filter(i=>i.daysRemaining==null).length} undated</span>
          <select aria-label="Sort inventory" value={order} onChange={e=>setOrder(e.target.value)} className="rounded-lg bg-white text-emerald-950 p-2">
            <option value="expiry">Earliest expiry</option><option value="purchase">Newest purchase</option><option value="name">Name A–Z</option>
          </select>
        </div>
      </section>
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search milk, spinach, rice..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
          />
        </div>

        <button
          onClick={handleVoiceInput}
          className={`p-2.5 rounded-xl border ${
            isListening
              ? 'bg-red-500 text-white animate-bounce border-red-500'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
          }`}
          title="Voice Command"
        >
          <Mic className="w-5 h-5" />
        </button>
      </div>

      {/* Category Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
              selectedCategory === cat
                ? 'bg-haven-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Item List */}
      <div className="space-y-2.5">
        {inventory.length === 0 ? (
          <div className="text-center py-12 glass-panel rounded-3xl space-y-3">
            <Package className="w-12 h-12 text-slate-300 mx-auto" />
            <p className="font-bold text-sm text-slate-700 dark:text-slate-300">Your pantry is currently empty</p>
            <p className="text-xs text-slate-500">Scan a receipt or add items manually to start tracking.</p>
            <button
              onClick={() => onNavigate('add-item')}
              className="mt-2 py-2 px-4 rounded-xl bg-haven-600 text-white font-bold text-xs shadow-sm"
            >
              + Add First Item
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="text-center py-10 glass-panel rounded-3xl text-xs text-slate-500">
            No items match your search filter.
          </div>
        ) : (
          filteredItems.map((item) => {
            const isExpToday = item.status === 'expiring_today';
            const isUseSoon = item.status === 'use_soon';
            const isExpired = item.status === 'expired';
            const isUnknown = item.status === 'unknown';

            return (
              <div
                key={item.id}
                className="glass-panel p-4 rounded-2xl flex flex-wrap gap-y-3 items-center justify-between border border-slate-200/80 dark:border-slate-800 hover:border-haven-300 transition-colors"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <span className="text-base">
                    {isExpired ? '🔴' : isExpToday ? '🔴' : isUseSoon ? '🟡' : isUnknown ? '⚪' : '🟢'}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-sm text-slate-900 dark:text-white break-all">{item.name}</h3>
                      {(item.expirySource === 'estimated' || (!item.expirySource && item.isEstimatedExpiry)) && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-medium flex items-center gap-0.5">
                          <Sparkles className="w-2.5 h-2.5 text-amber-500" />
                          <span>Estimated</span>
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {item.quantity} {item.unit} • {item.storageLocation} • {item.category}
                      {item.price ? ` • ₹${item.price}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <div className="text-right">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        isExpired
                          ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                          : isExpToday
                          ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                          : isUseSoon
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                          : isUnknown
                          ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          : 'bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300'
                      }`}
                    >
                      {isExpired
                        ? 'Expired'
                        : isExpToday
                        ? 'Expires today'
                        : isUseSoon && item.daysRemaining !== null
                        ? `${item.daysRemaining} day${item.daysRemaining === 1 ? '' : 's'} left`
                        : isUnknown
                        ? 'Unknown'
                        : 'Fresh'}
                    </span>
                    <div className="text-[10px] text-slate-400 mt-0.5">{item.expiryDate || 'No date'}</div>
                  </div>

                  {/* Actions dropdown or quick buttons */}
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => onRescueItem(item.id)}
                      title="Mark as Used Before Expiry"
                      className="py-1 px-2 rounded-lg text-emerald-700 dark:text-emerald-200 dark:hover:bg-emerald-900 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 font-semibold text-[11px] flex items-center gap-1"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>Mark Used</span>
                    </button>

                    <button
                      onClick={() => onWasteItem(item.id)}
                      title="Mark Wasted"
                      className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onDeleteItem(item.id)}
                      title="Delete Item"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
