import os
from playwright.sync_api import sync_playwright
issues_found = []

with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
 t=b.new_page(viewport={'width':1366,'height':960},reduced_motion="reduce")
 t.route("https://fonts.**", lambda route: route.abort())
 t.goto('http://127.0.0.1:4567',wait_until='domcontentloaded')
 t.add_script_tag(path='../checks/node_modules/axe-core/axe.min.js')
 def click(name): t.get_by_role('button',name=name,exact=True).click(timeout=8000)
 click('Skip');click('Continue as Demo Guest')
 import sys
 if 'dark' in sys.argv:t.get_by_label('Dark mode').click()
 for label in ['Home','Pantry','Shopping list','Open Weekly Meal Planner','Open HAVEN Copilot','Open Insights and Predictions','Me','Scan','Recipes']:
  click(label)
  t.wait_for_timeout(400)
  issues=t.evaluate("""async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}})).violations.map(v=>[v.id,v.nodes.length,[...new Set(v.nodes.map(n=>n.failureSummary.match(/#[0-9a-f]+/g)?.join(",")||n.html.slice(0,30)))]])""")
  print(label,issues,flush=True)
  issues_found.extend(issues)

assert not issues_found, issues_found
