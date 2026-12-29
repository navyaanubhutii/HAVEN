"""Staging-only two independent browser sessions; no production writes."""
import os, json, time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
url=os.environ['HAVEN_STAGE_FRONTEND']
assert url.startswith('http://127.0.0.1:'), 'Use isolated local frontend configured with staging API keys'
assert os.environ['HAVEN_STAGE_CONFIRM']=='STAGING_ONLY'
stage_url=os.environ['HAVEN_STAGE_URL'].rstrip('/')
assert stage_url.startswith('https://') and 'aqamcvkfgmqihbjbkaex' not in stage_url
users=json.load(open(os.environ['HAVEN_STAGE_TEST_USERS']))
assert all(u['email'].endswith('@example.test') for u in users)
with sync_playwright() as p:
    args=['--no-sandbox']
    proxy=os.getenv('HTTPS_PROXY')
    launch={'executable_path':os.getenv('CHROME_BIN','/usr/bin/chromium'),'args':args}
    if proxy: launch['proxy']={'server':proxy,'bypass':'localhost,127.0.0.1'}
    browser=p.chromium.launch(**launch)
    c1=browser.new_context(viewport={'width':390,'height':844},ignore_https_errors=True)
    c2=browser.new_context(viewport={'width':1366,'height':900},ignore_https_errors=True)
    errors=[]
    def network_guard(route):
        target=urlparse(route.request.url)
        if target.hostname and target.hostname.endswith('.supabase.co') and not route.request.url.startswith(stage_url+'/'):
            errors.append('Blocked non-staging Supabase request');route.abort();return
        route.continue_()
    c1.route('**/*',network_guard);c2.route('**/*',network_guard)
    def login(c):
        t=c.new_page();t.set_default_timeout(30000);t.on('pageerror',lambda e:errors.append(str(e)))
        t.goto(url,wait_until='domcontentloaded')
        skip=t.get_by_role('button',name='Skip',exact=True)
        if skip.is_visible():skip.click()
        else:
            try:skip.wait_for(timeout=10000);skip.click()
            except:pass
        u=users[0];t.get_by_label('Email Address').fill(u['email']);t.get_by_label('Password',exact=True).fill(u['password']);t.get_by_role('button',name='Sign In',exact=True).click()
        t.get_by_role('button',name='Recipes',exact=True).wait_for();t.get_by_role('button',name='Recipes',exact=True).click();t.get_by_role('heading',name='Indian Kitchen',exact=True).wait_for()
        return t
    a,b=login(c1),login(c2)
    def find(t,name):
        t.get_by_placeholder('Try dosa, aloo, Karnataka…').fill(name);t.get_by_role('heading',name=name,exact=True).wait_for()
    def toggle(t,name):
        target=t.get_by_role('button',name='Save '+name,exact=True)
        if not target.is_visible(): t.get_by_role('button',name='Unsave '+name,exact=True).click()
        else:target.click()
    def refresh(t):t.evaluate("window.dispatchEvent(new Event('focus'))")
    find(a,'Butter chicken');find(b,'Butter chicken');time.sleep(5)
    desired='Unsave Butter chicken' if a.get_by_role('button',name='Save Butter chicken',exact=True).is_visible() else 'Save Butter chicken'
    toggle(a,'Butter chicken');time.sleep(3);refresh(b);b.get_by_role('button',name=desired,exact=True).wait_for()
    print('PASS: real browser sign-in and saved recipes synchronize between mobile/desktop contexts',flush=True)
    # Align revisions then make one edit offline and a concurrent remote edit.
    c1.set_offline(True);find(a,'Besan laddoo');toggle(a,'Besan laddoo');a.get_by_text('Offline — edits are kept on this device.',exact=True).first.wait_for()
    find(b,'Maddur vade');toggle(b,'Maddur vade');time.sleep(3);c1.set_offline(False);refresh(a)
    a.get_by_text('Another device changed this setting. Choose which copy to keep.',exact=True).first.wait_for()
    row=a.locator('.k-source').filter(has_text='Saved recipes');row.get_by_role('button',name='Use cloud copy').click();row.wait_for(state='hidden')
    find(a,'Maddur vade');name='Unsave Maddur vade' if b.get_by_role('button',name='Unsave Maddur vade',exact=True).is_visible() else 'Save Maddur vade';a.get_by_role('button',name=name,exact=True).wait_for()
    assert not errors,errors
    print('PASS: offline edit, concurrent remote edit, reconnect, conflict surfaced and cloud resolution verified',flush=True)
    browser.close()
