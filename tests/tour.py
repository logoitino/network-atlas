"""Every onboarding-tour target exists and is visible in the built app (after the step's prerequisite actions)."""
import json,os,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
steps=json.loads(subprocess.check_output(['node','--experimental-strip-types','-e',"import('./src/learn/tour.ts').then(m=>console.log(JSON.stringify(m.TOUR_STEPS)))"],cwd=ROOT,stderr=subprocess.DEVNULL))
exe=os.environ.get('CHROMIUM_EXECUTABLE','/usr/lib64/chromium-browser/chromium-browser')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=exe if Path(exe).exists() else None,args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 pg=b.new_page(viewport={'width':1440,'height':950});errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
 pg.goto((ROOT/'network-atlas-uplink-pilot.html').as_uri()+'#network');pg.locator('nav.menu-bar').wait_for()
 prep={'connections':lambda:None,'auto-cable':lambda:pg.locator('.tray-cats [role="tab"][aria-label="Connections"]').click(),
  'select':lambda:pg.locator('section.device-tray .tray-strip .palette-tile').first.click(),
  'inspector':lambda:pg.locator('svg g.schematic-device').first.click()}
 bad=[]
 for s in steps:
  if s['id']=='select':
   # the Connections tab is open after auto-cable; go back to a device category to add one
   pg.locator('.tray-cats [role="tab"][aria-label="Switches"]').click()
  prep.get(s['id'],lambda:None)()
  # v31: rail actions fold behind 'More map tools'; the running tour forces it open (ToolRail forceOpen), so open it here too
  if '.tool-rail' in s['target'] and pg.get_by_role('button',name='More map tools').get_attribute('aria-expanded')=='false':pg.get_by_role('button',name='More map tools').click()
  pg.wait_for_timeout(250)
  loc=pg.locator(s['target'])
  if loc.count()==0 or not loc.first.is_visible():bad.append(f"{s['id']}: {s['target']}")
 assert not bad,'tour targets missing: '+', '.join(bad)
 assert not errors,errors
 print(f'tour ok: {len(steps)} steps')
 b.close()
