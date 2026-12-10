"""v51: city context menu + Configure: the first right-click on a city tag right after a tour focus opens that device's menu
(no hover event is needed); with the Configure panel open, no white site / device card squeezes the city."""
import sys,os,json,subprocess
sys.path.insert(0,str(__import__('pathlib').Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright
board=subprocess.run(['node','--experimental-strip-types',str(ROOT/'tests/world-sites-board.ts'),'--city'],capture_output=True,text=True,check=True).stdout
SHOTS=os.environ.get('WZ_SHOTS','/tmp/atlas/wz')
with sync_playwright() as p:
 b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900})
 ctx.add_init_script('if(!sessionStorage.getItem("s")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board)+');sessionStorage.setItem("s","1");}')
 page=ctx.new_page();L=Lab(page,'world');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1800)
 # (a) right-click a tag right after a tour focus, without moving the mouse first
 page.evaluate("()=>window.__atlasTour.focusDevice('dc-1-spine-1')");page.wait_for_timeout(2600)
 pin=page.locator('.w3d-pin').filter(has_text='spine-1').first;bb=pin.bounding_box()
 page.mouse.move(bb['x']+bb['width']/2,bb['y']+bb['height']/2,steps=1)
 page.evaluate("()=>{const z=window.__worldZoom;if(z)window.__worldZoom={...z,hover:undefined}}")  # as if no hover event fired
 page.mouse.click(bb['x']+bb['width']/2,bb['y']+bb['height']/2,button='right');page.wait_for_timeout(500)
 m=page.locator('.context-menu:visible');assert m.count()==1 and 'spine-1' in m.first.inner_text(),'the first right-click on a city tag right after a tour focus opens its menu'
 page.keyboard.press('Escape');page.wait_for_timeout(300)
 # (b) a selected site's card + Configure (inspector)
 page.evaluate("()=>window.__atlasTour.clear()");page.wait_for_timeout(400)
 page.locator('.w3d-label').filter(has_text='Harbor Tower').first.evaluate('e=>e.click()');page.wait_for_timeout(1500)
 page.evaluate("()=>window.__atlasDevice.open('dc-1-spine-1','config')");page.wait_for_timeout(1500)
 side=page.evaluate("()=>[...document.querySelectorAll('.world-host *')].filter(e=>{const r=e.getBoundingClientRect(),cs=getComputedStyle(e);return r.width>200&&r.height>150&&cs.display!=='none'&&e.tagName!=='CANVAS'&&cs.backgroundColor.startsWith('rgb(255')}).map(e=>e.className+' '+Math.round(e.getBoundingClientRect().left)+'+'+Math.round(e.getBoundingClientRect().width))")
 assert not side,('a white card beside the Configure panel squeezes the city',side)
 r=page.evaluate("()=>{const c=document.querySelector('canvas.w3d-canvas')?.getBoundingClientRect();const card=document.querySelector('.wv-card');return {canvasVisibleW:Math.round(c?.width??0),card:!!card&&getComputedStyle(card).display!=='none',insp:[...document.querySelectorAll('.ws-inspector,.dock-inspector')].filter(e=>e.getClientRects().length).map(e=>Math.round(e.getBoundingClientRect().width))}}")
 assert r['insp'] and r['canvasVisibleW']>=1000,r
 page.screenshot(path=SHOTS+'/wc-configure.png');b.close()
print('world-context: ok')
