"""Day-15 device-quality run (2027-01-01): modules-campus-edge, seen by a learner.
One fresh page per host (no accumulated renderer state): add the device, open it in
360° front and rear at desktop and 390 px; for the new day-15 bays, seat a card through
the Anatomy module picker first and screenshot the swapped faceplate.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser ATLAS_HTML=network-atlas-uplink-pilot.html python3 tests/device-quality-day15.py"""
import os,re,time
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path(os.environ.get('ATLAS_QA_DIR','/tmp/atlas-qa'))/'day15';OUT.mkdir(parents=True,exist_ok=True)
# (search text, modelKey, 360° heading, file tag, module slot label or None, card to seat or None)
REFS=[('C9300-48P','c9300-48p',re.compile('C9300'),'c9300-48p','NM module','C9300-NM-2Q','C9300-NM-8X'),
 ('C9300X-48HX','c9300x-48hx',re.compile('C9300X'),'c9300x-48hx',None,None,None),
 ('C9200-48P','c9200-48p',re.compile('C9200'),'c9200-48p',None,None,None),
 ('EX4300-48P','ex4300-48p',re.compile('EX4300'),'ex4300-48p','PIC2 module','EX-UM-BLANK','EX-UM-4X4SFP'),
 ('EX4400-48P','ex4400-48p',re.compile('EX4400'),'ex4400-48p','EM module','EX4400-EM-4S','EX4400-EM-4Y'),
 ('C8300-2N2S','c8300-2n2s-4t2x',re.compile('C8300'),'c8300-2n2s-4t2x','NIM1 module','NIM-2T','NIM-BLANK'),
 ('SRX1500','srx1500',re.compile('SRX1500'),'srx1500',None,None,None)]
def add_device(q,L,search,ref):
 q.get_by_label('Search equipment').fill(search);q.wait_for_timeout(300)
 btns=q.locator('button[aria-label^="Add "]').filter(visible=True);assert btns.count()>0,(search,'no add button')
 got=None
 for i in range(min(btns.count(),8)):
  btns.nth(i).click();q.wait_for_timeout(350)
  d=L.board()['devices'][-1];got=(d.get('modelKey'),d.get('reference'))
  if ref in got:break
  q.keyboard.press('Escape');q.wait_for_timeout(150)
  q.keyboard.press('ControlOrMeta+z');q.wait_for_timeout(250)
 assert ref in got,(search,got)
 name=next(d for d in L.board()['devices'] if ref in (d.get('modelKey'),d.get('reference')))['name']
 q.get_by_label('Search equipment').fill('')
 return name
def expand_parts(an,q):
 # the dialog keeps the All-parts open state: click only when its buttons are hidden
 an.locator('summary',has_text='All parts').scroll_into_view_if_needed()
 if an.locator('.an-group button:visible').count()==0:
  an.locator('summary',has_text='All parts').click()
 an.locator('.an-group button:visible').first.wait_for(timeout=10000)
def open_chassis(q,L,name,heading):
 L.select_device(name)
 dlg=q.get_by_role('dialog',name='Device settings')
 assert re.match(rf'^{re.escape(name)}\s*[\n|·]',dlg.inner_text(),re.S),(name,'wrong selection',dlg.inner_text()[:100])
 dlg.get_by_role('button',name='360°').first.click()
 expect(q.get_by_role('heading',name=heading)).to_be_visible(timeout=20000)
 canvas=q.locator('.chassis-canvas canvas:visible, .scene canvas:visible').first;canvas.wait_for();assert canvas.evaluate('e=>!!e.getContext("webgl2")')
 # a just-seated card may still animate behind a summary card: it clears by itself, or waits on its Close button
 overlay=lambda:q.get_by_text(re.compile(r'^Replacing \w+ →'))
 deadline=time.time()+30
 while time.time()<deadline:
  if overlay().count()==0:break
  # drag stage offers "Slide it in", the finished summary offers "Close" — press what is offered
  for nm in ['Slide it in','Close']:
   b=q.get_by_role('button',name=nm,exact=True)
   if b.count()>0 and b.first.is_visible():b.first.click();q.wait_for_timeout(800);break
  else:q.wait_for_timeout(500)
 if overlay().count()>0:
  for nm in ['Slide it in','Close']:
   b=q.get_by_role('button',name=nm,exact=True)
   if b.count()>0 and b.first.is_visible():b.first.click();q.wait_for_timeout(2000);break
 if overlay().count()>0:
  txt=q.locator('body').evaluate('b=>b.innerText')
  import re as _re
  idxs=[m.start() for m in _re.finditer('Replacing',txt)]
  print('STUCK CONTEXTS:',[txt[max(0,i-120):i+120].replace(chr(10),' | ') for i in idxs][:4])
 assert overlay().count()==0,'swap summary still open'
 q.wait_for_timeout(400)
 return dlg
with sync_playwright() as p:
 b=launch(p)
 for search,ref,heading,f,slot_label,card,_default_card in REFS:
  q=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(q)
  if q.locator('[aria-label="Search equipment"]').count()==0:
   exp=q.get_by_label('Expand device tray')
   if exp.count()>0:exp.first.click();q.wait_for_timeout(300)
  showall=q.locator('label.tray-scope input[type="checkbox"]')
  if showall.count()>0 and not showall.first.is_checked():
   showall.first.click();q.wait_for_timeout(250)
  name=add_device(q,L,search,ref)
  # stock faceplate first: 360° front/rear at desktop and 390 px
  dlg=open_chassis(q,L,name,heading)
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
   q.screenshot(path=str(OUT/f'day15-{f}-{v.lower()}-desktop.png'))
  r=L.rig();assert r and r['dist']>0,'chassis view runs on the shared camera rig'
  q.set_viewport_size({'width':390,'height':844});q.wait_for_timeout(400);assert L.no_hscroll()
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
   q.screenshot(path=str(OUT/f'day15-{f}-{v.lower()}-390.png'))
  q.set_viewport_size({'width':1440,'height':900});q.wait_for_timeout(400)
  assert not L.errors,(f,L.errors)
  if slot_label and card:
   # then the swapped faceplate, seated through the real Anatomy module picker (day-4 pattern); no restore needed
   slot=slot_label.split(' ')[0]
   q.keyboard.press('Escape');q.wait_for_timeout(300)
   q.keyboard.press('Escape');q.wait_for_timeout(300)
   L.select_device(name);q.wait_for_timeout(300)
   dlg=q.get_by_role('dialog',name='Device settings')
   an=dlg.get_by_label('Device anatomy');expand_parts(an,q)
   an.locator('.an-group button').filter(has_text=f'{slot} ·').first.click();q.wait_for_timeout(300)
   an.get_by_label(slot_label,exact=True).select_option(card)
   q.get_by_role('button',name='Slide it in',exact=True).click()
   q.wait_for_function('([s,p])=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.some(d=>d.name===s&&(d.hw?.modules??[]).some(m=>m.slot===p.slot&&m.model===p.card&&m.installed))',arg=[name,{'slot':slot,'card':card}],timeout=9000)
   q.keyboard.press('Escape');q.wait_for_timeout(300)
   dlg=open_chassis(q,L,name,heading)
   btn=q.get_by_role('button',name='Front',exact=True).last;btn.click();q.wait_for_timeout(500)
   q.screenshot(path=str(OUT/f'day15-{f}-{card.lower()}-front-desktop.png'))
   assert not L.errors,(f,card,L.errors)
  q.close()
 # EM-1C gets its own page: the single-QSFP28 faceplate differs most from the default
 q=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(q)
 exp=q.get_by_label('Expand device tray')
 if exp.count()>0:exp.first.click();q.wait_for_timeout(300)
 showall=q.locator('label.tray-scope input[type="checkbox"]')
 if showall.count()>0 and not showall.first.is_checked():
  showall.first.click();q.wait_for_timeout(250)
 name=add_device(q,L,'EX4400-48P','ex4400-48p')
 L.select_device(name);q.wait_for_timeout(300)
 dlg=q.get_by_role('dialog',name='Device settings')
 an=dlg.get_by_label('Device anatomy');expand_parts(an,q)
 an.locator('.an-group button').filter(has_text='EM ·').first.click();q.wait_for_timeout(300)
 an.get_by_label('EM module',exact=True).select_option('EX4400-EM-1C')
 q.get_by_role('button',name='Slide it in',exact=True).click()
 q.wait_for_function('p=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.some(d=>(d.hw?.modules??[]).some(m=>m.slot==="EM"&&m.model===p&&m.installed))',arg='EX4400-EM-1C',timeout=9000)
 dlg=open_chassis(q,L,name,re.compile('EX4400'))
 btn=q.get_by_role('button',name='Front',exact=True).last;btn.click();q.wait_for_timeout(500)
 q.screenshot(path=str(OUT/'day15-ex4400-48p-ex4400-em-1c-front-desktop.png'))
 assert not L.errors,('ex4400-em-1c',L.errors)
 q.close()
 b.close()
print('Day-15 modules-campus-edge 360° front/rear (desktop + 390 px, swapped-card fronts, shared rig) passed')
