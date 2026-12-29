import {expect,it,beforeEach} from 'vitest';
import {queueChange,readPending,clearChange,pendingKey,samePurchase} from '../services/pending';
const item={id:'milk',quantity:1,unit:'L',name:'Milk',category:'Dairy',isCompleted:false,isAiSuggested:false};
const key=pendingKey('a','b');
beforeEach(()=>sessionStorage.clear());
it('keeps drafts isolated by household and user',()=>{
  queueChange(key,{kind:'shop',id:'first',item});
  expect(readPending(pendingKey('b','b'))).toHaveLength(0);
  expect(readPending(pendingKey('a','c'))).toHaveLength(0);
  expect(readPending(key)).toHaveLength(1);
});
it('retains just the final checkmark and acknowledges only that operation',()=>{
  queueChange(key,{kind:'toggle',id:'old',item,completed:true});
  queueChange(key,{kind:'toggle',id:'new',item,completed:false});
  clearChange(key,'old');
  expect(readPending(key)).toMatchObject([{id:'new',completed:false}]);
  clearChange(key,'new');
  expect(readPending(key)).toHaveLength(0);
});
it('flags changed quantities, names and units before replay',()=>{
  for(const edit of [{name:'Bread'},{unit:'ml'},{quantity:2}])expect(samePurchase(item,{...item,...edit})).toBe(false);
});
