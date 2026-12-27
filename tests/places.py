"""v76: real places. A bank, hospital and airport open from the start screen, the Labs menu and the empty world as an empty building; the guide
adds the network step by step with a device counter; rooms show their VLAN; plain questions draw the way and name the rule that stopped it;
switching off a main device changes the way, not the answer; many devices can be added at once. Desktop and 390 px.
Run against a build: ATLAS_HTML=… python3 tests/places.py"""
import sys,os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,URL
from playwright.sync_api import sync_playwright
RIG="(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1)"
G='.place-host'
def arrived(page,kind,ids=None):page.wait_for_function('([k,i])=>{const t=window.__worldZoom?.tour;return t&&t.kind===k&&t.arrived&&(!i||i.every(x=>t.ids.includes(x)))}',arg=[kind,ids],timeout=20000)
def count(page):
 # the number climbs: read it once it matches the label, which carries the real count
 page.wait_for_function('()=>{const c=document.querySelector(".place-host .plc-count");return c&&c.getAttribute("aria-label").startsWith(c.querySelector("b").textContent+" ")}',timeout=10000);return int(page.locator(f'{G} .plc-count b').inner_text())
with sync_playwright() as p:
 b=launch(p)
 # ---- 1. from the start screen, step by step, in the 3D building
 ctx=b.new_context(viewport={'width':1440,'height':900});page=ctx.new_page();errs=[];page.on('pageerror',lambda e:errs.append(str(e)))
 page.goto(URL+'#start');page.locator('.ss-places button').filter(has_text='Downtown bank').click();page.wait_for_selector(G);page.wait_for_selector('canvas.w3d-canvas')
 bd=lambda:page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1"))')
 page.wait_for_function('()=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")||"{}").place?.id==="bank"')
 assert count(page)==0 and not bd()['devices'],'an empty building first'
 # the building is centred in the part of the view the guide leaves free
 page.wait_for_function(f'()=>{{const r={RIG};return r&&!r.active}}',timeout=15000);page.wait_for_timeout(600)
 lab=page.locator('.w3d-label').first.bounding_box();g=page.locator(G).bounding_box();assert lab['x']+lab['width']<g['x'],('name plate clear of the guide',lab,g)
 seen=[0]
 for i in range(8):
  page.locator(f'{G} .plc-btn.primary').click();page.wait_for_timeout(150);n=count(page);assert n>=seen[-1],(i,n,seen);seen.append(n)
 assert seen[1]>5 and seen[-1]>150 and seen[-1]==len(bd()['devices']),seen
 assert bd()['place']=={'id':'bank','stage':'rules'};assert 'Test it' in page.locator(f'{G} .plc-btn.primary').inner_text()
 # ---- 2. rooms carry their VLAN
 page.locator(f'{G} [role=tab]').nth(1).click();page.locator('.plc-rooms button').filter(has_text='ATM lobby').click();arrived(page,'room',['bank','atm'])
 t=page.locator('.plc-room').inner_text();assert 'VLAN 20 ATMS' in t and 'PAYMENT-SRV over HTTPS' in t and 'anything else' in t,t
 page.wait_for_function('()=>[...document.querySelectorAll(".w3d-room")].some(e=>e.style.display!=="none"&&/ATM lobby\\s*VLAN 20/.test(e.textContent))',timeout=10000)
 # ---- 3. plain questions
 page.locator(f'{G} [role=tab]').nth(2).click();qs=page.locator('.plc-q');assert qs.count()==5
 qs.nth(0).click();arrived(page,'path',['edge-1']);a=page.locator('.plc-answer').first.inner_text();assert a.startswith('Yes.') and 'EDGE-1' in a and 'DC-FW' in a,a
 qs.nth(1).click();page.wait_for_function('()=>{const t=window.__worldZoom?.tour;return t?.arrived&&t.ids.at(-1)==="core-1"}',timeout=20000);assert qs.nth(1).locator('b').inner_text()=='No'
 a=page.locator('.plc-qs li').nth(1).inner_text();assert 'GUEST-IN on CORE-1' in a and 'deny ip 10.20.60.0 0.0.0.255 10.0.0.0 0.255.255.255' in a,a
 # ---- 4. break it: the twin takes over, the old answers are withdrawn
 page.get_by_role('button',name='Switch off EDGE-1').click();page.wait_for_function('()=>!document.querySelector(".plc-answer")')
 qs.nth(0).click();arrived(page,'path',['edge-2']);a=page.locator('.plc-answer').first.inner_text();assert a.startswith('Yes.') and 'EDGE-2' in a and 'EDGE-1' not in a,a
 page.get_by_role('button',name='Switch EDGE-1 back on').click()
 page.get_by_text('Ask your own question').click();f=page.locator('.plc-ask');f.locator('select').nth(0).select_option(label='TELLER-01');f.locator('select').nth(1).select_option(label='ACCOUNTS-SRV');f.locator('select').nth(2).select_option('443');f.get_by_role('button',name='Ask').click()
 assert f.locator('.plc-answer').inner_text().startswith('Yes. TELLER-01 reaches ACCOUNTS-SRV')
 # ---- 5. the same network on the 2D map, all of it in view
 page.locator(f'{G} [role=tab]').nth(0).click();page.get_by_text('See it on the network map').click();page.wait_for_selector('svg.builder-diagram');page.wait_for_timeout(3500)
 v=page.evaluate('''()=>{const s=document.querySelector('svg.builder-diagram').getBoundingClientRect(),q=document.querySelector('.place-host').getBoundingClientRect();const r=[...document.querySelectorAll('svg.builder-diagram g[data-device]')].map(e=>e.getBoundingClientRect());return {n:r.length,out:r.filter(e=>e.left<s.left-2||e.right>s.right+2||e.top<s.top-2||e.bottom>s.bottom+2).length,under:r.filter(e=>e.left>q.left&&e.top<q.bottom).length}}''')
 assert v['n']>150 and v['out']==0 and v['under']==0,('whole map in view, none under the guide',v)
 page.locator(f'{G} [role=tab]').nth(2).click();qs.nth(1).click();page.wait_for_selector('.hl-mark.is-stop');assert page.locator('.hl-mark.is-stop').inner_text()=='Stopped here'
 # ---- 6. fold, close, open again; reload keeps the place
 page.get_by_role('button',name='Fold the place guide').click();assert 'Step 9 of 9' in page.locator('.plc-unfold').inner_text();page.locator('.plc-unfold').click();page.get_by_role('button',name='Close the place guide').click();assert not page.locator(G).count()
 L=Lab.__new__(Lab);L.page=page;L.errors=errs
 L.menu('Labs','Build a real place','Show the guide for Downtown bank');page.wait_for_selector(G)
 # ---- 7. undo takes a step back
 L.menu('Labs','Build a real place','Build a network for an airport');page.wait_for_function('()=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).place?.id==="airport"');page.wait_for_selector('canvas.w3d-canvas')
 page.locator(f'{G} .plc-btn.primary').click();page.wait_for_function('()=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).place?.stage==="core"');page.keyboard.press('Control+z');page.wait_for_function('()=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).place?.stage==="building"');assert count(page)==0 and 'added in this step' not in page.locator(G).inner_text(),'undo takes the note of the undone step with it'
 assert not errs,errs[:3];ctx.close()
 # ---- 8. many devices at once, and a question about any map
 ctx=b.new_context(viewport={'width':1440,'height':900});page=ctx.new_page();L=Lab(page)
 page.goto(URL+'#network');page.wait_for_selector('main.builder');page.evaluate("()=>window.dispatchEvent(new CustomEvent('atlas:place',{detail:'hospital'}))");page.wait_for_selector(G)
 for i in range(4):page.locator(f'{G} .plc-btn.primary').click();page.wait_for_timeout(500)
 page.get_by_text('See it on the network map').click();page.wait_for_selector('svg.builder-diagram');page.wait_for_timeout(2500);n0=len(L.board()['devices'])
 L.menu('Insert','Add many at once…');d=page.get_by_role('dialog',name='Add many devices');d.locator('input').fill('99');d.get_by_role('button',name='Add 99 PCs').click();assert 'free copper port' in d.locator('.bulk-err').inner_text()
 d.locator('select').nth(1).select_option(label=next(o for o in d.locator('select').nth(1).locator('option').all_inner_texts() if o.startswith('SW-THEATRES')));assert d.locator('select').nth(2).input_value()=='20' and d.locator('select').nth(3).input_value()=='theatres','suggests what the switch already serves';d.locator('input').fill('12');d.locator('select').nth(2).select_option('40');d.get_by_role('button',name='Add 12 PCs').click()
 page.wait_for_function('n=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.length===n',arg=n0+12);assert not page.locator('.teach-toast').count(),'no teaching card over the guide';new=[x for x in L.board()['devices'] if x['name'].startswith('PC-')];assert len(new)==12 and all(x['net']['lease']['ip'].startswith('10.30.40.') for x in new)
 L.menu('Analyze','Ask: can this device reach that one?');d=page.get_by_role('dialog',name='Can it get there?');d.locator('select').nth(0).select_option(label='PC-01');d.locator('select').nth(1).select_option(label='HOSPITAL-SRV');d.get_by_role('button',name='Ask').click();assert d.locator('.plc-answer').inner_text().startswith('Yes.')
 d.get_by_role('button',name='Show the way').click();page.wait_for_function('()=>!document.querySelector(".ask-dlg")')
 assert not L.errors,L.errors[:3];ctx.close()
 # ---- 9. phone
 ctx=b.new_context(viewport={'width':390,'height':844},has_touch=True);page=ctx.new_page();page.on('pageerror',lambda e:errs.append(str(e)));page.goto(URL+'#start');page.locator('.ss-places button').filter(has_text='City hospital').click();page.wait_for_selector(G);page.wait_for_selector('canvas.w3d-canvas')
 for i in range(8):page.locator(f'{G} .plc-btn.primary').click();page.wait_for_timeout(500)
 page.wait_for_function(f'()=>{{const r={RIG};return r&&!r.active}}',timeout=15000);q=page.locator(G).bounding_box();c=page.locator('canvas.w3d-canvas').bounding_box();assert q['y']-c['y']>150,('the building stays in view above the sheet',q,c);assert q['x']>=0 and q['x']+q['width']<=391
 page.locator(f'{G} .plc-btn.primary').click();page.locator('.plc-q').nth(1).click();arrived(page,'path');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 small=page.evaluate('()=>[...document.querySelectorAll(".plc-q,.plc-tabs button,.plc-acts button")].filter(e=>e.getBoundingClientRect().height<28).length');assert small==0
 assert not errs,errs[:3];ctx.close();b.close()
print('places OK')
