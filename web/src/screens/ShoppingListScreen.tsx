import React, { useState } from 'react';
import { ShoppingItem, ScreenType, InventoryItem } from '../types';
import { Sparkles, Plus, Check, Download, ShoppingBag, ArrowRight } from 'lucide-react';
import { exportShoppingPDF } from '../services/pdf';

interface ShoppingListScreenProps {
  inventory?: InventoryItem[];
  items: ShoppingItem[];
  onNavigate: (screen: ScreenType) => void;
  onAddItem: (item: Omit<ShoppingItem, 'id' | 'isCompleted'>) => void;
  onToggleComplete: (id: string) => void;
  onMoveToPantry: (item: ShoppingItem) => void;
}

export const ShoppingListScreen: React.FC<ShoppingListScreenProps> = ({
  items, inventory = [],
  onNavigate,
  onAddItem,
  onToggleComplete,
  onMoveToPantry
}) => {
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState('General');

  const [quantity,setQuantity] = useState('1');
  const [unit,setUnit] = useState('pcs');
  const [budget,setBudget] = useState('');
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const normalize = (v:string)=>v.trim().toLowerCase().replace(/\s+/g,' ');
  const matches = inventory.filter(i=>i.quantity>0 && normalize(i.name)===normalize(newItemName));
  const duplicate = items.some(i=>!i.isCompleted && normalize(i.name)===normalize(newItemName));
  const pending = items.filter(i=>!i.isCompleted);
  const costs = pending.map(i=>{
    const batch = inventory.filter(b=>normalize(i.name)===normalize(b.name)&&b.unit===i.unit&&b.currency==='INR'&&b.quantity>0&&(b.unitPrice!=null||b.price!=null)).sort((a,b)=>b.purchaseDate.localeCompare(a.purchaseDate))[0];
    return batch ? Math.round(100*i.quantity*(batch.unitPrice??batch.price!/batch.quantity)) : null;
  }).filter((v):v is number=>v!=null&&Number.isFinite(v));
  const total = costs.reduce((a,b)=>a+b,0)/100;
  const manualItems = items.filter((i) => !i.isAiSuggested);
  const aiSuggestedItems = items.filter((i) => i.isAiSuggested);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;

    if(saving || !(Number(quantity)>0) || !Number.isFinite(Number(quantity))) return;
    if((matches.length||duplicate)&&!window.confirm('Already in your pantry or shopping list. Add a separate entry?')) return;
    setSaving(true);setError('');
    try {
    await onAddItem({
      name: newItemName.trim(),
      category: newItemCategory,
      quantity: Number(quantity), unit,
      isAiSuggested: false
    });

    setNewItemName('');setQuantity('1');
    } catch {setError('Could not save. Your entry is still here.');} finally {setSaving(false);}
  };

  return (
    <div className="space-y-5 pb-24 animate-fade-in max-w-md mx-auto">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <span>Shopping list</span>
          </h1>
          <p className="text-xs text-slate-500">Smart restock suggestions & household list</p>
        </div>

        <button
          onClick={() => exportShoppingPDF(items)}
          className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 transition-colors"
          title="Export Shopping List PDF"
        >
          <Download className="w-4 h-4" />
        </button>
      </div>

      <section className="bg-emerald-950 text-white rounded-2xl p-5 space-y-2">
        <h2 className="font-serif text-xl">Shopping budget</h2>
        <p>{pending.length} remaining · {costs.length ? '₹'+total.toFixed(2)+' estimated subtotal' : 'No matching INR prices yet'}</p>
        <p className="text-xs">Based on the latest matching pantry price and unit. {pending.length-costs.length} unpriced items excluded.</p>
        <label className="block text-xs">Trip budget (₹, this visit)
          <input className="block mt-1 p-2 text-slate-900 rounded-lg w-full" type="number" min="0" step="0.01" value={budget} onChange={e=>setBudget(e.target.value)} />
        </label>
        {budget && +budget>=0 && costs.length>0 && <p aria-live="polite">₹{Math.abs(total-Number(budget)).toFixed(2)} {total>Number(budget)?'over budget':'left before unpriced items'}</p>}
      </section>
      <div className="flex gap-2">
        <input className="w-1/2 p-2 rounded-lg dark:bg-slate-800" aria-label="Quantity" type="number" step="any" min="0" value={quantity} onChange={e=>setQuantity(e.target.value)}/>
        <select className="w-1/2 p-2 rounded-lg dark:bg-slate-800" aria-label="Unit" value={unit} onChange={e=>setUnit(e.target.value)}>{['pcs','pack','kg','g','L','ml'].map(u=><option key={u}>{u}</option>)}</select>
      </div>
      {duplicate && <p role="status">Already on your list.</p>}
      {matches.map(i=><p key={i.id}>In {i.storageLocation} · {i.quantity} {i.unit} · {i.expiryDate||'Date unknown'}</p>)}
      {error && <p role="alert">{error}</p>}
      <form onSubmit={handleAddSubmit} className="flex gap-2">
        <input
          type="text"
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
          placeholder="Add milk, eggs, olive oil..."
          className="min-w-0 flex-1 px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-haven-600 text-sm"
        />
        <button
          type="submit" disabled={saving||!(Number(quantity)>0)}
          className="px-4 py-3 rounded-2xl bg-haven-600 hover:bg-haven-700 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-1"
        >
          <Plus className="w-4 h-4" />
          <span>Add</span>
        </button>
      </form>

      {/* HAVEN AI PREDICTIVE SUGGESTIONS */}
      {aiSuggestedItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300 dark:text-amber-400 uppercase tracking-wider px-1">
            <Sparkles className="w-4 h-4" />
            <span>Haven Predictive Restocks</span>
          </div>

          <div className="space-y-2">
            {aiSuggestedItems.map((item) => (
              <div
                key={item.id}
                className="glass-panel p-4 rounded-2xl border border-amber-200/80 dark:border-amber-900/40 flex items-center justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">{item.name}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-bold">
                      AI Suggested
                    </span>
                  </div>
                  {item.reason && (
                    <p className="text-xs text-slate-500 mt-0.5">{item.reason}</p>
                  )}
                </div>

                <button
                  onClick={() => onMoveToPantry(item)}
                  className="py-1.5 px-3 rounded-xl bg-haven-600 hover:bg-haven-700 text-white font-semibold text-xs shadow-sm flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Bought</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MANUAL ITEMS LIST */}
      <div className="space-y-3">
        <div className="text-xs font-bold text-slate-400 uppercase tracking-wider px-1">
          Your Items ({manualItems.length})
        </div>

        {manualItems.length === 0 ? (
          <div className="text-center py-8 glass-panel rounded-3xl text-xs text-slate-500">
            No items in your shopping list. Add one above!
          </div>
        ) : (
          <div className="space-y-2">
            {manualItems.map((item) => (
              <div
                key={item.id}
                className={`glass-panel p-3.5 rounded-2xl border flex items-center justify-between transition-all ${
                  item.isCompleted
                    ? 'opacity-60 bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    : 'border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center gap-3">
                  <button
                    aria-label={item.name + " purchased"} aria-pressed={item.isCompleted}
                    onClick={() => onToggleComplete(item.id)}
                    className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors ${
                      item.isCompleted
                        ? 'bg-haven-600 text-white'
                        : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800'
                    }`}
                  >
                    {item.isCompleted && <Check className="w-4 h-4" />}
                  </button>
                  <span className={`text-sm font-semibold ${item.isCompleted ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                    {item.name} ({item.quantity} {item.unit})
                  </span>
                </div>

                <button
                  onClick={() => onMoveToPantry(item)}
                  className="text-xs font-bold text-haven-600 dark:text-haven-400 hover:underline flex items-center gap-1"
                >
                  <span>Move to Pantry</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
