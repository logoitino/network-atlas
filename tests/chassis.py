"""Chassis references (ported to the v31 UI): three real switches from the device tray (Cisco Nexus N9K-C93180YC-FX3,
Juniper QFX5120-48Y, HPE Aruba CX 8325-48Y8C) open in the 360° chassis view (WebGL2, model heading, front/rear
presets pressed, shared camera rig); in the Data Center they are auto-racked into a 42U rack from Insert ▸, render
in 3D racks, survive a reload with their reference intact; mobile width has no horizontal scroll."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright,expect
REFS=[('93180','Add Nexus N9K-C93180YC-FX3','nexus-93180yc-fx3','N9K-C93180YC-FX3'),('QFX5120','Add QFX5120-48Y','qfx5120-48y','QFX5120-48Y'),('8325','Add CX 8325-48Y8C',None,'8325')]
with sync_playwright() as p:
 b=launch(p);q=b.new_page(viewport={'width':1360,'height':900},reduced_motion='reduce');L=Lab(q)
 names=[]
 for search,tile,ref,heading in REFS:
  q.get_by_label('Search equipment').fill(search);L.click(tile);d=L.board()['devices'][-1];names.append(d['name'])
  if ref:assert d.get('reference')==ref or d.get('modelKey')==ref,d
 q.get_by_label('Search equipment').fill('')
 for (search,tile,ref,heading),name in zip(REFS,names):
  L.select_device(name);q.get_by_role('dialog',name='Device settings').get_by_role('button',name='360°').first.click()
  canvas=q.locator('.chassis-canvas canvas, .scene canvas').first;canvas.wait_for();assert canvas.evaluate('e=>!!e.getContext("webgl2")')
  expect(q.get_by_role('heading',name=__import__('re').compile(heading))).to_be_visible()
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',v
  r=L.rig();assert r and r['dist']>0,'chassis view runs on the shared camera rig'
  q.screenshot(path=str(ROOT/f'reference-{search.lower()}-rear.png'))
  L.click('Back to workspace')
 q.goto(q.url.split('#')[0]+'#datacenter');q.wait_for_selector('main.builder');q.wait_for_timeout(600)
 L.menu('Insert','19-inch rack (42U)');q.wait_for_timeout(300);assert len(L.board()['racks'])>=1
 L.menu('Insert','Auto-rack staged gear');q.wait_for_timeout(500)
 racked=[d for d in L.board()['devices'] if d['name'] in names and d.get('rack')];assert len(racked)==3,[(d['name'],d.get('rack')) for d in L.board()['devices']]
 cx=next(d for d in racked if d['name']==names[2])
 expect(q.locator(f'[data-device="{cx["id"]}"]').first).to_be_visible()
 L.view('3d');q.locator('.rack-webgl canvas').wait_for();assert q.locator('.rack-webgl canvas').evaluate('e=>!!e.getContext("webgl2")')
 q.reload();q.wait_for_selector('main.builder');q.wait_for_timeout(600)
 after={d['name']:(d.get('reference') or d.get('modelKey'),d.get('rack')) for d in L.board()['devices']}
 assert all(after[n][1] for n in names) and after[names[0]][0]=='nexus-93180yc-fx3',after
 q.set_viewport_size({'width':390,'height':844});q.wait_for_timeout(300);assert L.no_hscroll()
 assert not L.errors,L.errors;b.close()
print('Three chassis references in 360° (front/rear presets, shared rig), auto-racked in DC, 3D racks and persisted references passed')
