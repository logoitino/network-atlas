"""Day-10 device-quality run (2026-12-27): servers, endpoints, Fortinet and Palo Alto, seen by a learner.
One fresh page per device (no accumulated renderer state): add the device, open it in
360° front and rear at desktop and 390 px.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser ATLAS_HTML=network-atlas-uplink-pilot.html python3 tests/device-quality-day10.py"""
import os,sys,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path(os.environ.get('ATLAS_QA_DIR','/tmp/atlas-qa'))/'day10';OUT.mkdir(parents=True,exist_ok=True)
# (search text, modelKey, 360° heading, file tag)
REFS=[('R760','r760',re.compile('R760'),'r760'),
 ('R660','r660',re.compile('R660'),'r660'),
 ('DL380','dl380-g11',re.compile('DL380'),'dl380-g11'),
 ('Precision 5680','precision-5680',re.compile('Precision'),'precision-5680'),
 ('OptiPlex 7010','optiplex-7010t',re.compile('OptiPlex'),'optiplex-7010t'),
 ('148F','fs-148f-poe',re.compile('148F'),'fs-148f-poe'),
 ('FortiGate 100F','fortigate-100f',re.compile('FortiGate 100F'),'fortigate-100f'),
 ('231F','fap-231f',re.compile('231F'),'fap-231f'),
 ('PA-3220','pa-3220',re.compile('PA-3220'),'pa-3220'),
 ('r2800','f5-r2800',re.compile('r2800'),'f5-r2800'),
 ('SNS-3615','cisco-sns-3615',re.compile('SNS'),'sns-3615')]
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
   q.screenshot(path=str(OUT/f'day10-{f}-{v.lower()}-desktop.png'))
  r=L.rig();assert r and r['dist']>0,'chassis view runs on the shared camera rig'
  q.set_viewport_size({'width':390,'height':844});q.wait_for_timeout(400);assert L.no_hscroll()
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
   q.screenshot(path=str(OUT/f'day10-{f}-{v.lower()}-390.png'))
  assert not L.errors,(f,L.errors)
  q.close()
 b.close()
print('Day-10 servers/security/endpoints 360° front/rear (desktop + 390 px, shared rig) passed')
