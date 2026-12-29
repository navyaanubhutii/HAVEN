import {it,expect} from 'vitest';
import {householdAnswer as answer} from '../services/householdAnswers';
it('distinguishes missing history from invented discards',()=>expect(answer('What did I discard most recently?',[],[],[],[])?.content).toContain('No discards'));
it('passes unrelated questions on',()=>expect(answer('Suggest a dinner',[],[],[],[])).toBeNull());
it('excludes completed purchases',()=>expect(answer('What is on my shopping list?',[],[{id:'1',name:'Tea',category:'General',unit:'g',quantity:50,isAiSuggested:false,isCompleted:true}],[],[])?.content).toContain('no open'));
