"""World / 3D city graphics (v45): procedural facades with glowing windows, streets with sidewalks, crosswalks and
streetlights, soft shadows, Daylight / Dusk / Night lighting toggle (persisted), animated WAN data pulses that pause when
idle (on-demand rendering: zero frames while nothing moves) and never run with reduced motion, warm textured cutaway
interiors; perf budget (draw calls) at city level. Screenshots: day, dusk, night city and a cutaway interior.
Run against a build: ATLAS_HTML=… python3 tests/world-art.py"""
import sys,os,json,base64,subprocess
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
board=subprocess.run(['node','--experimental-strip-types',str(ROOT/'tests/world-sites-board.ts'),'--city'],capture_output=True,text=True,check=True).stdout
ART='()=>window.__worldArt||null'
def luma(page):
 png=base64.b64encode(page.screenshot(clip={'x':0,'y':160,'width':1440,'height':640})).decode()
 return page.evaluate("""u=>new Promise(r=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=144;c.height=64;const g=c.getContext('2d');g.drawImage(i,0,0,144,64);const d=g.getImageData(0,0,144,64).data;let s=0;for(let k=0;k<d.length;k+=4)s+=.2126*d[k]+.7152*d[k+1]+.0722*d[k+2];r(s/(d.length/4));};i.src='data:image/png;base64,'+u;})""",png)
def world(p,reduced=False):
 b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900},reduced_motion='reduce' if reduced else 'no-preference')
 ctx.add_init_script('if(!sessionStorage.getItem("ws-seeded")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board)+');localStorage.removeItem("atlas.world.light");sessionStorage.setItem("ws-seeded","1");}')
 page=ctx.new_page();L=Lab(page,'world');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(2200);return b,page,L
with sync_playwright() as p:
 b,page,L=world(p)
 a=page.evaluate(ART);assert a and a['light']=='day' and a['shadows'] and a['streetlights']>10 and a['windows']>=4,a
 st=page.evaluate('()=>window.__world3d');assert st and st['drawCalls']<400,('city draw-call budget',st)
 page.mouse.move(720,860);page.wait_for_timeout(300);day=luma(page);page.screenshot(path=str(SHOTS/'wa-1-day.png'))
 # lighting toggle: dusk and night darken the scene, light windows and streetlights; the choice persists
 light=page.get_by_role('radiogroup',name='Lighting')
 light.get_by_role('radio',name='Dusk').click();page.wait_for_timeout(900);dusk=luma(page);page.screenshot(path=str(SHOTS/'wa-2-dusk.png'))
 light.get_by_role('radio',name='Night').click();page.wait_for_timeout(900);night=luma(page);page.screenshot(path=str(SHOTS/'wa-3-night.png'))
 assert day>dusk>night and day-night>40,('day > dusk > night',day,dusk,night)
 assert page.evaluate(ART)['light']=='night' and page.locator('.w3d[data-light=night]').count()==1
 assert light.get_by_role('radio',name='Night').get_attribute('aria-checked')=='true'
 page.reload();page.get_by_role('button',name='3D city',exact=True).click()
 # the saved choice is applied at mount (before the first frame); poll for the first frame's report under load instead of a fixed wait
 page.wait_for_function("()=>window.__worldArt&&window.__worldArt.renders>0",timeout=15000);assert page.evaluate(ART)['light']=='night','lighting choice persists (applied on first mount)'
 assert page.locator('.w3d[data-light=night]').count()==1,'toolbar shows the saved choice'
 # data pulses animate while you interact, then pause: on-demand rendering goes back to zero frames
 page.evaluate('()=>{window.__worldPulseIdleMs=1500}');page.mouse.move(700,500);page.mouse.move(720,520);page.wait_for_timeout(300)
 a=page.evaluate(ART);assert a['pulses'],a;r0=a['renders'];page.wait_for_timeout(700);assert page.evaluate(ART)['renders']>r0+3,'pulses animate'
 page.wait_for_timeout(2000);a=page.evaluate(ART);assert not a['pulses'],a;r1=a['renders'];page.wait_for_timeout(1200);assert page.evaluate(ART)['renders']==r1,'idle city renders zero frames'
 page.get_by_role('button',name='Data pulses').click();assert page.get_by_role('button',name='Data pulses').get_attribute('aria-pressed')=='false'
 page.get_by_role('button',name='Data pulses').click()
 # cutaway: back to dusk, zoom into a house — textured rooms, warm interior light, device tags
 light.get_by_role('radio',name='Dusk').click();page.wait_for_timeout(500)
 page.locator('.w3d-label').filter(has_text='Smith House').first.evaluate('e=>e.click()');page.wait_for_timeout(1500)  # the plate may be decluttered at city zoom
 for i in range(12):
  z=page.evaluate('()=>window.__worldZoom')
  if z and z['level']=='building':break
  page.mouse.move(720,470);page.mouse.wheel(0,-200);page.wait_for_timeout(150)
 page.wait_for_timeout(1500);z=page.evaluate('()=>window.__worldZoom');assert z['level'] in ('site','building') and z['devicesShown']>0,z
 assert page.locator('.w3d-pin:visible').count()>=2;page.mouse.move(720,860);page.wait_for_timeout(300)
 page.screenshot(path=str(SHOTS/'wa-4-cutaway.png'))
 assert not L.errors,L.errors
 b.close()
 # reduced motion: no animation at all
 b,page,L=world(p,True);page.mouse.move(700,500);page.wait_for_timeout(400);a=page.evaluate(ART);assert not a['pulses'],a;r=a['renders'];page.wait_for_timeout(900);assert page.evaluate(ART)['renders']==r,'reduced motion: no pulse frames'
 assert page.get_by_role('button',name='Data pulses').get_attribute('aria-pressed')=='false';b.close()
print('world-art: ok',round(day),round(dusk),round(night))
