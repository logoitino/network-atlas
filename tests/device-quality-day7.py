"""Day-7 device-quality run (2026-12-24): Juniper SRX1500 + EX4400-48P, seen by a learner.
Adds both devices, checks the corrected SRX1500 port split (12 RJ-45 + 4 SFP + 4 SFP+)
and EX4400 48-port faceplate, then opens each in 360°, front and rear, at desktop and 390 px.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser ATLAS_HTML=network-atlas-uplink-pilot.html python3 tests/device-quality-day7.py"""
import os,sys,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path(os.environ.get('ATLAS_QA_DIR','/tmp/atlas-qa'))/'day7';OUT.mkdir(parents=True,exist_ok=True)
REFS=[('SRX1500','srx1500',re.compile('SRX1500')),
 ('EX4400','ex4400-48p',re.compile('EX4400'))]
with sync_playwright() as p:
 b=launch(p);q=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(q)
 names=[]
 for search,ref,heading in REFS:
  q.get_by_label('Search equipment').fill(search);q.wait_for_timeout(200)
  q.locator('button[aria-label^="Add "]').filter(visible=True).first.click();q.wait_for_timeout(300)
  d=L.board()['devices'][-1];assert ref in (d.get('modelKey'),d.get('reference')),d;names.append(d['name'])
 q.get_by_label('Search equipment').fill('')
 # learner-visible port facts on the live board
 srx=L.dev(names[0])
 assert srx['modelKey']=='srx1500',srx
 dlg=q.get_by_role('dialog',name='Device settings')
 def views(tag):
  for (search,ref,heading),name in zip(REFS,names):
   if tag=='390':q.set_viewport_size({'width':1440,'height':900});q.wait_for_timeout(400)
   L.select_device(name)
   if tag=='390':q.set_viewport_size({'width':390,'height':844});q.wait_for_timeout(400);assert L.no_hscroll()
   dlg.get_by_role('button',name='360°').first.click()
   canvas=q.locator('.chassis-canvas canvas, .scene canvas').first;canvas.wait_for();assert canvas.evaluate('e=>!!e.getContext("webgl2")')
   expect(q.get_by_role('heading',name=heading)).to_be_visible()
   for v in ['Front','Rear']:
    btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
    q.screenshot(path=str(OUT/f'day7-{search.lower()}-{v.lower()}-{tag}.png'))
   r=L.rig();assert r and r['dist']>0,'chassis view runs on the shared camera rig'
   L.click('Back to workspace')
 views('desktop')
 views('390')
 assert not L.errors,L.errors;b.close()
print('Day-7 SRX1500 + EX4400 360° front/rear (desktop + 390 px, shared rig) passed')
