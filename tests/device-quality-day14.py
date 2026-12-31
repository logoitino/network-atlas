"""Day-14 device-quality run (2026-12-31): structured cabling, rack accessories and PDUs, seen by a learner.
One fresh page per device (no accumulated renderer state): add the device, open it in
360° front and rear at desktop and 390 px.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser ATLAS_HTML=network-atlas-uplink-pilot.html python3 tests/device-quality-day14.py"""
import os,sys,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path(os.environ.get('ATLAS_QA_DIR','/tmp/atlas-qa'))/'day14';OUT.mkdir(parents=True,exist_ok=True)
# (search text, modelKey, 360° heading, file tag)
REFS=[('CCH-01U','cch-01u',re.compile('CCH'),'cch-01u'),
 ('Fiber Entrance','fap-ose-4u',re.compile('OSE|Entrance'),'fap-ose-4u'),
 ('Cat6A shielded','cat6a-24-stp',re.compile('Cat6A'),'cat6a-24-stp'),
 ('Cat6 48-port','cat6-48-utp',re.compile('48-port|Cat6'),'cat6-48-utp'),
 ('fibre enclosure cassettes','fhd-1u-4cas',re.compile('cassette|Fibre'),'fhd-1u-4cas'),
 ('MPO adapter','mpo-2u-adapter',re.compile('MPO'),'mpo-2u-adapter'),
 ('Cat6 fixed punch','cat6-24-fixed',re.compile('fixed|punch'),'cat6-24-fixed'),
 ('PatchRunner 6','vcm-6in',re.compile('6 in'),'vcm-6in'),
 ('PatchRunner 10','vcm-10in',re.compile('10 in'),'vcm-10in'),
 ('blanking 1U','blank-1u-toolless',re.compile('blanking'),'blank-1u-toolless'),
 ('blanking 2U','blank-2u-toolless',re.compile('blanking'),'blank-2u-toolless'),
 ('cantilever shelf','shelf-1u-cantilever',re.compile('shelf|cantilever'),'shelf-1u-cantilever'),
 ('NetManager NM1','hcm-1u',re.compile('NM1|NetManager'),'hcm-1u'),
 ('NetManager NM2','hcm-2u',re.compile('NM2'),'hcm-2u'),
 ('Metered C13 C19','pdu-1u-c13c19',re.compile('C13|Metered'),'pdu-1u-c13c19'),
 ('Basic NEMA PDU','pdu-1u-nema',re.compile('NEMA|Basic'),'pdu-1u-nema'),
 ('AP8868','pdu-0u-ap8868',re.compile('AP8868'),'pdu-0u-ap8868')]
with sync_playwright() as p:
 b=launch(p)
 for search,ref,heading,f in REFS:
  q=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(q)
  if q.locator('[aria-label="Search equipment"]').count()==0:
   exp=q.get_by_label('Expand device tray')
   if exp.count()>0:exp.first.click();q.wait_for_timeout(300)
  showall=q.locator('label.tray-scope input[type="checkbox"]')
  if showall.count()>0 and not showall.first.is_checked():
   showall.first.click();q.wait_for_timeout(250)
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
  L.select_device(name)
  dlg=q.get_by_role('dialog',name='Device settings')
  assert re.match(rf'^{re.escape(name)}\s*[\n|·]',dlg.inner_text(),re.S),(name,'wrong selection',dlg.inner_text()[:100])
  dlg.get_by_role('button',name='360°').first.click()
  expect(q.get_by_role('heading',name=heading)).to_be_visible(timeout=20000)
  canvas=q.locator('.chassis-canvas canvas:visible, .scene canvas:visible').first;canvas.wait_for();assert canvas.evaluate('e=>!!e.getContext("webgl2")')
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
   q.screenshot(path=str(OUT/f'day14-{f}-{v.lower()}-desktop.png'))
  r=L.rig();assert r and r['dist']>0,'chassis view runs on the shared camera rig'
  q.set_viewport_size({'width':390,'height':844});q.wait_for_timeout(400);assert L.no_hscroll()
  for v in ['Front','Rear']:
   btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
   q.screenshot(path=str(OUT/f'day14-{f}-{v.lower()}-390.png'))
  assert not L.errors,(f,L.errors)
  q.close()
 b.close()
print('Day-14 cabling-rack-power 360° front/rear (desktop + 390 px, shared rig) passed')
