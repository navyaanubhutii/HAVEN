import type { InventoryItem, ShoppingItem } from '../types';
export type Pending = {id:string} & (
  | {kind:'pantry'; item:Omit<InventoryItem,'id'|'status'|'daysRemaining'>}
  | {kind:'shop'; item:Omit<ShoppingItem,'id'|'isCompleted'>}
  | {kind:'toggle'; item:ShoppingItem; completed:boolean}
);
export function pendingKey(user:string,home:string){return 'haven.pending.v1.'+user+'.'+home;}
export function readPending(key:string):Pending[]{
  const records=JSON.parse(sessionStorage.getItem(key)||'[]');
  if(!Array.isArray(records)) throw Error('Queue unavailable');
  return records;
}
export function queueChange(key:string,change:Pending){
  const items=readPending(key);
  const next=change.kind==='toggle'?items.filter(x=>x.kind!=='toggle'||x.item.id!==change.item.id):items;
  if(next.length>=100)throw Error('Queue full');
  sessionStorage.setItem(key,JSON.stringify([...next,change]));
  window.dispatchEvent(new Event('haven-pending'));
}
export function clearChange(key:string,id:string){
  sessionStorage.setItem(key,JSON.stringify(readPending(key).filter(x=>x.id!==id)));
  window.dispatchEvent(new Event('haven-pending'));
}
export function samePurchase(a:ShoppingItem,b:ShoppingItem){
  return a.id===b.id && a.name===b.name && a.quantity===b.quantity && a.unit===b.unit;
}
