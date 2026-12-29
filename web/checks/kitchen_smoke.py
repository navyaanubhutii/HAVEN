"""Exercise the new Kitchen on the built guest app, without cloud writes."""
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
    c=b.new_context(viewport={'width':int(os.getenv('WIDTH','390')),'height':844})
    t=c.new_page()
    t.set_default_timeout(8000)
    errors=[]
    t.on('pageerror',lambda e:errors.append(str(e)))
    def btn(s): t.get_by_role('button',name=s,exact=True).click()
    def heading(s):
        t.get_by_role('heading',name=s,exact=True).first.wait_for()
        assert t.evaluate('document.documentElement.scrollWidth <= innerWidth')
    t.goto('http://127.0.0.1:4567',wait_until='domcontentloaded')
    btn('Skip');btn('Continue as Demo Guest');btn('Recipes');heading('Indian Kitchen')
    btn('Around the World');heading('A world of flavours')
    t.get_by_placeholder('Try dosa, aloo, Karnataka…').fill('Greek salad')
    btn('Save Greek salad');btn('Saved Recipes');heading('Your favourites')
    btn('View Details')
    d=t.get_by_role('dialog',name='Greek salad')
    d.get_by_label('Adjust servings').fill('4')
    d.get_by_text('500 g',exact=True).wait_for()
    d.get_by_role('button',name='Add missing to shopping list').click()
    d.get_by_role('button',name='Add to meal planner').click()
    t.wait_for_timeout(600)
    if d.is_visible():btn('Close recipe')
    btn('Recipes');btn('Build My Thali');btn('Review thali')
    btn('Start cooking mode');btn('Next step');t.get_by_text('Step 2 of',exact=False).wait_for()
    btn('Exit');btn('Close recipe')
    btn('Second Serve');heading('Give leftovers a second life')
    t.wait_for_function('navigator.serviceWorker && navigator.serviceWorker.ready.then(r=>!!r.active)')
    c.set_offline(True);t.reload(wait_until='domcontentloaded');btn('Recipes');heading('Indian Kitchen')
    assert not errors,errors
    print('Kitchen guest browse, saving, servings, shopping, plan, thali, cooking, offline passed:',os.getenv('WIDTH','390'))
