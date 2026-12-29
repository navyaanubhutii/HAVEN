import unittest
from datetime import date,timedelta
from recipe_engine import CURATED_RECIPES,generate_recipe_suggestions,_canonical
class KitchenExpansionTests(unittest.TestCase):
    def test_count_and_classifications(self):
        self.assertGreaterEqual(sum(r['cuisine']=='Indian' for r in CURATED_RECIPES),350)
        self.assertGreaterEqual(sum(r['cuisine']!='Indian' for r in CURATED_RECIPES),150)
        self.assertEqual(len({r['id'] for r in CURATED_RECIPES}),len(CURATED_RECIPES))
        self.assertTrue(any(r['dietary_type']=='Non-Veg' and r['category']=='Dessert' for r in CURATED_RECIPES if r.get('category')))
    def test_exact_aliases_and_partial_stock(self):
        expiry=(date.today()+timedelta(days=3)).isoformat()
        r=generate_recipe_suggestions([{'name':'Tata Sampann Toor Dal 500g','quantity':20,'unit':'g','expiry_date':expiry}],household_size=2)
        dish=next(x for x in r if x['id']=='recipe-dal-tadka')
        self.assertEqual(dish['pantry_utilization_pct'],0)
        self.assertEqual(dish['used_ingredients'][0]['numeric_quantity'],20)
        self.assertGreater(dish['missing_ingredients'][0]['numeric_quantity'],0)
        self.assertNotEqual(_canonical('raw rice'),_canonical('cooked rice'))
        self.assertNotEqual(_canonical('peanut butter'),_canonical('peanuts'))
    def test_no_cooked_batch_without_verified_storage(self):
        expiry=(date.today()+timedelta(days=3)).isoformat()
        self.assertEqual(generate_recipe_suggestions([{'name':'cooked rice','quantity':350,'unit':'g','expiry_date':expiry}]),[])
