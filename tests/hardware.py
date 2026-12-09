"""Hardware parts (ported to the v31 UI): optics & PSU lab — optical mismatch blocks the path; the 3D bench renders
(WebGL2) and the view cube drives the shared camera rig; on Leaf-1 the inspector swaps the 100G-LR4 module for the
CWDM4 that matches Leaf-2 (carrier comes up), the missing PSU 2 is reseated from the inspector, a fan tray is pulled (engine shows the fault) and
reseated; the 360° chassis view offers its camera presets; the path then passes over 3 cables; DC 3D racks render."""
import sys,time,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright,expect
ART=Path(__import__('os').environ.get('ATLAS_QA_DIR','/tmp'))
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1400,'height':920},reduced_motion='reduce');L=Lab(page)
 L.load('Optics & PSU lab')
 assert 'Optical mismatch' in L.path_check('Ops Workstation','Compute Node 01')
 # 3D bench + view cube
 L.tools(False);L.view('3d')
 page.locator('.network-webgl canvas').wait_for();assert page.locator('.network-webgl canvas').evaluate('e=>!!e.getContext("webgl2")')
 cube=page.locator('.viewcube');expect(cube).to_be_visible()
 cube.get_by_role('button',name='Top view').evaluate('e=>e.click()');page.wait_for_timeout(900);r=L.rig();assert r and r['phi']<0.2,r
 cube.get_by_role('button',name='Isometric view').click();page.wait_for_timeout(900)
 page.screenshot(path=str(ART/'pilot-3d-network.png'));L.view('2d')
 leaf=L.dev('Leaf-1 · Nexus')
 # optic swap: Leaf-1 Fo1 (QSFP28) holds a 100G-LR4, Leaf-2 a CWDM4 — the inspector's engine-driven fix seats the matching CWDM4
 # (the port card lists the cage's real QSFP28 optics)
 page.locator(f'[data-port="{leaf["id"]}:Fo1"]').click()
 card=page.get_by_role('dialog',name='Port settings');expect(card).to_be_visible()
 opts=card.get_by_label('Card port optic').evaluate('e=>[...e.options].map(o=>o.textContent)');assert any('SR4' in o for o in opts) and 'Empty cage' in opts,opts
 page.keyboard.press('Escape')
 L.select_device('Leaf-1 · Nexus');dev=page.get_by_role('dialog',name='Device settings')
 dev.get_by_role('button',name='Seat CWDM4 in Ethernet1/49').click();page.wait_for_timeout(400)
 assert L.dev('Leaf-1 · Nexus')['optics']['Fo1']=='CWDM4',L.dev('Leaf-1 · Nexus')['optics']
 # PSU 2 is out: the inspector flags single-PSU operation and reseats it
 expect(dev).to_contain_text('one PSU')
 def bench_done(cond,what):
  for name in ['Slide it in','Pull it out','Slide it out','Pull']:
   bt=page.locator('.dnd-swap').get_by_role('button',name=name,exact=True)
   if bt.count():bt.first.click();break
  for _ in range(60):
   if cond():break
   page.wait_for_timeout(200)
  assert cond(),what
  btn=page.locator('.dnd-swap footer button');btn.first.wait_for(timeout=8000);btn.first.click();page.wait_for_timeout(300)
 # hands-on: the reseat runs the swap bench (real step timings); the board changes when the PSU seats, not on click
 dev.get_by_role('button',name='Reseat PSU').click();expect(page.locator('.dnd-swap')).to_be_visible()

 def parts(name,key):
  d=L.dev('Leaf-1 · Nexus');hw=(d.get('hw') or {}).get(key)
  return [x.get('installed',True) and x.get('ok',True)!=False for x in hw] if hw else [bool(x) for x in (d.get(key) or [True,True])]
 page.wait_for_timeout(300)
 bench_done(lambda:all(parts('Leaf-1 · Nexus','psus')),'PSU 2 seated by the bench')
 # pull a fan tray: the bench pulls it, the engine shows the fault; then reseat it from the Anatomy card
 page.evaluate("document.querySelectorAll('[role=dialog] details').forEach(x=>x.open=true)")
 fan=page.locator('.an-bay').filter(has_text=re.compile(r'^\s*Fan( tray)? 1')).first
 fan.get_by_role('button',name='Remove').click();expect(page.locator('.dnd-swap')).to_be_visible()
 bench_done(lambda:not all(parts('Leaf-1 · Nexus','fans')),'fan tray pulled')
 page.evaluate("document.querySelectorAll('[role=dialog] details').forEach(x=>x.open=true)")
 fan=page.locator('.an-bay').filter(has_text=re.compile(r'^\s*Fan( tray)? 1')).first
 fan.locator('select').first.select_option(index=1)  # empty bay: 'Insert…' picker lists the compatible FRUs
 page.wait_for_timeout(300)
 if page.locator('.dnd-swap').count():bench_done(lambda:all(parts('Leaf-1 · Nexus','fans')),'fan tray reseated')
 assert all(parts('Leaf-1 · Nexus','fans'))
 # 360° chassis view: camera presets on the shared rig
 dev.get_by_role('button',name='360°').first.click();page.wait_for_timeout(1500)
 for v in ['Front','Rear','Left','Top']:page.get_by_role('button',name=v,exact=True).last.click();page.wait_for_timeout(250)
 page.screenshot(path=str(ART/'pilot-chassis-workbench.png'))
 L.click('Back to workspace')
 res=L.path_check('Ops Workstation','Compute Node 01');assert 'through 3 cables' in res,res
 page.goto(page.url.split('#')[0]+'#datacenter');page.wait_for_selector('main.builder');page.wait_for_timeout(800)
 L.view('3d');page.locator('.rack-webgl canvas').wait_for()
 for v in ['Cold aisle (front)','Hot aisle (rear)']:
  if page.get_by_role('button',name=v,exact=True).count():page.get_by_role('button',name=v,exact=True).click();page.wait_for_timeout(300)
 page.screenshot(path=str(ART/'pilot-dc-aisle.png'))
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(300);assert L.no_hscroll()
 assert not L.errors,L.errors;b.close()
print('Optical mismatch, 3D bench + view cube, port-card optic list + engine optic fix, hands-on PSU reseat, fan pull/reseat, 360° presets, recovered path and DC aisles passed')

# ---- v45 QA P1-12: 3D hardware is never crushed to black under the studio look (SwiftShader, as the suites run): charcoal racks
#      and chassis read well above black in the DC 3D racks, and the R760 rear (fans / PSUs) keeps its detail in the 360° view
from _lum import luma_stats
with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(pg)
 L.load('Optics & PSU lab');pg.wait_for_timeout(600);L.tools(False);L.view('2d');pg.get_by_role('button',name='Data Center',exact=True).first.click();pg.wait_for_timeout(1200);L.view('3d');pg.wait_for_timeout(4000);pg.mouse.move(5,890);pg.wait_for_timeout(800)
 names={d['id']:d['name'] for d in L.board()['devices']};lum={}
 for r in pg.evaluate('()=>window.__atlas3dDeviceRects()'):
  if not names.get(r['id'],'').startswith(('Leaf','Compute')):continue
  cx,cy=r['x']+r['w']/2,r['y']+r['h']/2;w,h=max(8,r['w']*.6),max(8,r['h']*.6)
  m,p10=luma_stats(pg.screenshot(clip={'x':max(0,cx-w/2),'y':max(72,cy-h/2),'width':w,'height':h}));lum[names[r['id']]]=(round(m,1),p10)
 assert lum and all(m>=50 and p10>=25 for m,p10 in lum.values()),f'racked chassis too dark (mean, p10 luma): {lum}'
 L.view('2d');pg.get_by_role('button',name='Network Builder',exact=True).first.click();pg.wait_for_timeout(800)
 L.select_device('Compute Node 01');pg.get_by_role('dialog',name='Device settings').get_by_role('button',name='360°').first.click();pg.wait_for_timeout(3000)
 pg.get_by_role('button',name='Rear',exact=True).first.click();pg.wait_for_timeout(2000);pg.mouse.move(5,890);pg.wait_for_timeout(500)
 m,p10=luma_stats(pg.screenshot(clip={'x':360,'y':330,'width':720,'height':120}));lum['360 rear']=(round(m,1),p10)
 assert m>=55 and p10>=30,f'360° rear crushed to black: {lum}'
 assert not L.errors,L.errors[:3];b.close()
print(f'v45 QA luminance: racked chassis and 360° rear well above black {lum}: passed')
