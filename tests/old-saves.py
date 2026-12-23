"""Boards saved before the Dec 23, 2026 datasheet corrections must open in the app, not come up blank:
C9400X-SUP-2 on its old 100G port, a 7808R3 racked at 13U under another switch, and a board an earlier release had
already set aside as a recovery copy. Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/old-saves.py"""
import json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,URL
from playwright.sync_api import sync_playwright
K='network-atlas-builder-v1'
def dev(i,m,x,**o):return {'id':i,'kind':'switch','name':i.upper(),'x':x,'y':65,'power':True,'vlan':1,'rack':'','unit':1,'disabled':[],'modelKey':m,**o}
sup={'modules':[{'slot':'SUP3','installed':True,'model':'C9400X-SUP-2'}]}
OLD={'version':1,'racks':[{'id':'r1','name':'Rack A','units':42}],
 'devices':[dev('core','c9407r',90,hw=sup,optics={'Fo1309':'LR4'}),dev('peer','c9407r',400,hw=sup,optics={'Fo1309':'LR4'}),
  dev('big','arista-7808r3',700,rack='r1'),dev('top','c9300-48p',900,rack='r1',unit=14)],
 'cables':[{'id':'c1','a':{'device':'core','port':'Fo1309'},'b':{'device':'peer','port':'Fo1309'},'media':'fiber','type':'os2-lc-lc'}]}
EMPTY={'version':1,'racks':[],'devices':[],'cables':[]}
with sync_playwright() as p:
 b=launch(p)
 for name,store in [('saved board',{K:OLD}),('recovery copy behind an empty board',{K:EMPTY,K+'-recovery':OLD})]:
  c=b.new_context(viewport={'width':1440,'height':900},reduced_motion='reduce');q=c.new_page();errs=[];q.on('pageerror',lambda e:errs.append(str(e)))
  q.goto(URL+'#network');q.wait_for_selector('main.builder');q.evaluate('s=>{localStorage.clear();for(const [k,v] of Object.entries(s))localStorage.setItem(k,JSON.stringify(v));}',store)
  q.add_init_script(f"if(!sessionStorage.seeded){{sessionStorage.seeded=1;for(const [k,v] of Object.entries({json.dumps(store)}))localStorage.setItem(k,JSON.stringify(v));}}") # the closing page saves its own board: seed again before the app starts
  q.reload();q.wait_for_selector('main.builder');q.wait_for_timeout(1200)
  for n in ['CORE','PEER','BIG','TOP']:assert q.get_by_role('button',name=f'Select {n}',exact=True).count(),(name,n,'missing from the map')
  assert 'could not be opened' not in q.locator('main.builder').inner_text(),name
  q.mouse.click(700,600);q.wait_for_timeout(700)
  s=q.evaluate(f'JSON.parse(localStorage.getItem("{K}"))');assert len(s['devices'])==4 and s['cables'][0]['a']['port']=='Fo1305',(name,s['cables'])
  assert q.evaluate(f'localStorage.getItem("{K}-recovery")') is None,name
  assert not errs,errs;c.close()
 b.close()
print('Old saves: SUP-2 100G, 7808R3 rack and recovery copy all open with their devices and cables: passed')
