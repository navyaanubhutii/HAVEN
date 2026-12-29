from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=__import__('os').getenv('CHROME_BIN'))
 import os; c=b.new_context(viewport={'width':int(os.environ.get('WIDTH',390)),'height':844})
 t=c.new_page()
 t.set_default_timeout(6500)
 errors=[]
 t.on("pageerror",lambda e:errors.append(str(e)))
 t.goto('http://127.0.0.1:4567',wait_until='domcontentloaded')
 def btn(s):t.get_by_role('button',name=s,exact=True).click()
 def see(s):t.get_by_text(s,exact=False).first.wait_for();print(s);assert t.evaluate("document.documentElement.scrollWidth <= innerWidth")
 btn('Skip');btn('Continue as Demo Guest')
 btn('Pantry');see('On your shelves')
 btn('Open Weekly Meal Planner');see('Week at a glance')
 btn('Open HAVEN Copilot');btn('What is on my shopping list?');see('Still to buy')
 btn('Open Insights and Predictions');see('Use & waste')
 btn('Home');t.get_by_text('Only buy what you need').click();see('Shopping budget');see('Household check-in')
 t.wait_for_function('navigator.serviceWorker && navigator.serviceWorker.ready.then(r=>!!r.active)')
 c.set_offline(True);t.reload(wait_until='domcontentloaded');btn('Pantry');see('On your shelves')
 print('offline reload passed',errors)
 assert not errors
