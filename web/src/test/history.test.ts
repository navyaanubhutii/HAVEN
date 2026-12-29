import {it,expect} from 'vitest';
import {summarizeHistory} from '../components/WasteTrend';
it('separates adjacent periods and excludes future and invalid dates',()=>{
  const dates=['2026-01-01','2026-01-02','2026-01-08','2026-01-09','invalid'];
  const items=dates.map(loggedAt=>({loggedAt:loggedAt+'T09:00:00',quantity:1,unit:'L',category:'Dairy',itemName:'Milk',id:loggedAt,actionType:'wasted' as const}));
  expect(summarizeHistory(items,7,new Date(2026,0,8,12))).toMatchObject({discarded:2,priorDiscards:1,rows:[['Dairy',2]]});
});
