"""Day-8 device-quality run (2026-12-25): OCP/NVIDIA AI network switches, seen by a learner.
One fresh page per device (no accumulated renderer state): add the device, open it in
360° front and rear at desktop and 390 px.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser ATLAS_HTML=network-atlas-uplink-pilot.html python3 tests/device-quality-day8.py"""
import os,sys,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path(os.environ.get('ATLAS_QA_DIR','/tmp/atlas-qa'))/'day8';OUT.mkdir(parents=True,exist_ok=True)
# (search text, modelKey, 360° heading, file tag)
REFS=[('100BF','wedge100s-32x',re.compile('Wedge 100'),'wedge100s'),
 ('Wedge 400C','wedge400c',re.compile('Wedge 400C'),'wedge400c'),
 ('Wedge 400','wedge400',re.compile('Wedge 400'),'wedge400'),
 ('AS8000','minipack',re.compile('Minipack'),'minipack'),
 ('Minipack2','minipack2',re.compile('Minipack2'),'minipack2'),
 ('Minipack3','minipack3',re.compile('Minipack3'),'minipack3'),
 ('OMP800','backpack',re.compile('Backpack|OMP800'),'backpack'),
 ('SN5600','sn5600',re.compile('SN5600'),'sn5600'),
 ('Q3400','q3400',re.compile('Q3400'),'q3400'),
 ('NVLink switch','gb300-nvswitch-tray',re.compile('NVLink'),'gb300-nvswitch')]
with sync_playwright() as p:
 b=launch(p)
 for search,ref,heading,f in REFS:
  q=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(q)
  q.get_by_label('Search equipment').fill(search);q.wait_for_timeout(250)
  btns=q.locator('button[aria-label^="Add "]').filter(visible=True);assert btns.count()>0,(search,'no add button')
  got=None
  for i in range(min(btns.count(),5)):
   btns.nth(i).click();q.wait_for_timeout(350)
   d=L.board()['devices'][-1];got=(d.get('modelKey'),d.get('reference'))
   if ref in got:break
   q.keyboard.press('Escape');q.wait_for_timeout(150)
   q.keyboard.press('ControlOrMeta+z');q.wait_for_timeout(250)
  assert ref in got,(search,got)
  name=next(d for d in L.board()['devices'] if ref in (d.get('modelKey'),d.get('reference')))['name']
  q.get_by_label('Search equipment').fill('')
  L.select_device(name)
  dlg=q.get_by_role('dialog',name='Device settings')
  assert re.match(rf'^{re.escape(name)}\s*[\n|·]',dlg.inner_text(),re.S),(name,'wrong selection',dlg.inner_text()[:100])
  dlg.get_by_role('button',name='360°').first.click()
  expect(q.get_by_role('heading',name=heading)).to_be_visible(timeout=20000)
  canvas=q.locator('.chassis-canvas canvas:visible, .scene canvas:visible').first;canvas.wait_for();assert canvas.evaluate('e=>!!e.getContext("webgl2")')
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
   q.screenshot(path=str(OUT/f'day8-{f}-{v.lower()}-desktop.png'))
  r=L.rig();assert r and r['dist']>0,'chassis view runs on the shared camera rig'
  q.set_viewport_size({'width':390,'height':844});q.wait_for_timeout(400);assert L.no_hscroll()
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
   q.screenshot(path=str(OUT/f'day8-{f}-{v.lower()}-390.png'))
  assert not L.errors,(f,L.errors)
  q.close()
 b.close()
print('Day-8 OCP/NVIDIA 360° front/rear (desktop + 390 px, shared rig) passed')
