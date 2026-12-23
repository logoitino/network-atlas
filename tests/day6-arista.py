"""Day-6 device-quality run (2026-12-23): Arista modular/campus group.
Three headline devices (CCS-720XP-48TXH-2C-S, 7388X5, 7808R3) open in the 360° chassis view
(WebGL2, front/rear presets pressed, shared camera rig); screenshots at desktop and 390 px.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser ATLAS_HTML=network-atlas-uplink-pilot.html python3 tests/day6-arista.py"""
import sys,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path('/tmp/atlas-qa/day6');OUT.mkdir(parents=True,exist_ok=True)
REFS=[('48TXH','Add CCS-720XP-48TXH-2C-S','arista-720xp-48txh',re.compile('720XP')),
 ('7388','Add 7388X5','arista-7388x5',re.compile('7388X5')),
 ('7808','Add 7808R3','arista-7808r3',re.compile('7808R3'))]
with sync_playwright() as p:
 b=launch(p);q=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(q)
 names=[]
 for search,tile,ref,heading in REFS:
  q.get_by_label('Search equipment').fill(search);L.click(tile);d=L.board()['devices'][-1];names.append(d['name'])
  assert d.get('reference')==ref or d.get('modelKey')==ref,d
 q.get_by_label('Search equipment').fill('')
 for (search,tile,ref,heading),name in zip(REFS,names):
  L.select_device(name);q.get_by_role('dialog',name='Device settings').get_by_role('button',name='360°').first.click()
  canvas=q.locator('.chassis-canvas canvas, .scene canvas').first;canvas.wait_for();assert canvas.evaluate('e=>!!e.getContext("webgl2")')
  expect(q.get_by_role('heading',name=heading)).to_be_visible()
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',v
   q.screenshot(path=str(OUT/f'day6-{search.lower()}-{v.lower()}-desktop.png'))
  r=L.rig();assert r and r['dist']>0,'chassis view runs on the shared camera rig'
  L.click('Back to workspace')
 q.set_viewport_size({'width':390,'height':844});q.wait_for_timeout(300);assert L.no_hscroll()
 for (search,tile,ref,heading),name in zip(REFS,names):
  L.select_device(name);q.get_by_role('dialog',name='Device settings').get_by_role('button',name='360°').first.click()
  canvas=q.locator('.chassis-canvas canvas, .scene canvas').first;canvas.wait_for()
  q.screenshot(path=str(OUT/f'day6-{search.lower()}-rear-390.png'))
  L.click('Back to workspace')
 assert not L.errors,L.errors;b.close()
print('Day-6 Arista 360° front/rear (desktop + 390 px, shared rig) passed')
