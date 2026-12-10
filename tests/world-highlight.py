"""v49 World highlights follow the shape (no padded boxes) and obey Settings ▸ Highlights tokens:
- hovering / selecting a building draws its silhouette (footprint + roof edge) in the highlight colour; nothing else grows
- selecting a device in the city draws a silhouette on that device only
- selecting a WAN link (click its pill) draws a thicker translucent arc; Esc clears
- width / opacity / colour tokens (CSS vars + 'atlas-highlight-change') change the live outlines
- the VLAN / VRF toggle colours the WAN links by what they carry and labels the pills
- 2D: the site outline is a rounded hull path hugging the devices, with far less area than the bounding rectangle
Run against a build: ATLAS_HTML=… python3 tests/world-highlight.py"""
import sys,os,json,subprocess
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
board=subprocess.run(['node','--experimental-strip-types',str(ROOT/'tests/world-sites-board.ts'),'--city'],capture_output=True,text=True,check=True).stdout
B=json.loads(board);site={s['name']:s for s in B['sites']};DC=site['DC-East']['id'];HOME=site['Smith House']['id']
H='()=>window.__worldHl||null'
with sync_playwright() as p:
 b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900})
 ctx.add_init_script('if(!sessionStorage.getItem("ws-seeded")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board)+');localStorage.removeItem("atlas.world.wanTags");localStorage.removeItem("atlas.highlight");sessionStorage.setItem("ws-seeded","1");}')
 page=ctx.new_page();L=Lab(page,'world');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(2000)
 h=page.evaluate(H);assert h and h['building']==[] and h['wan']['selected'] is None,h
 plate=lambda n:page.locator('.w3d-label').filter(has_text=n).first
 # 1. hover a building → its silhouette only
 plate('DC-East').evaluate('e=>e.dispatchEvent(new PointerEvent("pointerenter"))');page.wait_for_timeout(700)
 h=page.evaluate(H);ids=[x['id'] for x in h['building']];assert ids==[DC],('only the hovered building outlines',h['building'])
 assert h['building'][0]['opacity']>.5 and abs(h['building'][0]['width']-h['style']['width']*2.2)<1e-6,h
 page.screenshot(path=str(SHOTS/'wh-1-building.png'))
 plate('DC-East').evaluate('e=>e.dispatchEvent(new PointerEvent("pointerleave"))');page.wait_for_timeout(800);assert page.evaluate(H)['building']==[],'fades out after hover'
 # 2. tokens: width/opacity/colour from Settings ▸ Highlights (CSS custom properties) apply live
 page.evaluate("()=>{const s=document.documentElement.style;s.setProperty('--atlas-hl-width','4');s.setProperty('--hl-stroke-opacity','.4');s.setProperty('--atlas-hl-opacity','.35');s.setProperty('--atlas-hl-color','#e11d48');window.dispatchEvent(new Event('atlas-highlight-change'))}")
 page.wait_for_timeout(200);plate('DC-East').evaluate('e=>e.dispatchEvent(new PointerEvent("pointerenter"))');page.wait_for_timeout(700)
 h=page.evaluate(H);assert h['style']['width']==4 and h['style']['stroke']==.4 and h['style']['opacity']==.35 and h['style']['color']=='#e11d48',h['style']  # outlines follow the STROKE opacity, fills the fill opacity
 assert h['building'][0]['width']==8.8 and h['building'][0]['opacity']<=.41,h['building']
 plate('DC-East').evaluate('e=>e.dispatchEvent(new PointerEvent("pointerleave"))')
 page.evaluate("()=>{const s=document.documentElement.style;for(const k of ['--atlas-hl-width','--atlas-hl-opacity','--hl-stroke-opacity','--atlas-hl-color'])s.removeProperty(k);window.dispatchEvent(new Event('atlas-highlight-change'))}");page.wait_for_timeout(600)
 # 3. WAN link: click its pill → thicker translucent arc; Esc clears
 pill=page.locator('.w3d-wan:not(.hid):visible').first;key=pill.get_attribute('data-wan');pill.click();page.wait_for_timeout(500)
 h=page.evaluate(H);assert h['wan']['selected']==key and pill.get_attribute('aria-pressed')=='true',h['wan']
 assert h['wan']['width']==h['style']['width']*4,h['wan']
 page.screenshot(path=str(SHOTS/'wh-2-wan.png'))
 page.locator('canvas.w3d-canvas').focus();page.keyboard.press('Escape');page.wait_for_timeout(300);assert page.evaluate(H)['wan']['selected'] is None,'Esc clears the WAN selection'
 # 4. VLAN / VRF overlay
 tags=page.get_by_role('button',name='VLAN / VRF');assert tags.get_attribute('aria-pressed')=='false';tags.click();page.wait_for_timeout(400)
 h=page.evaluate(H);assert h['tags'] and all(t for t in h['tags']),h;assert any(x in page.locator('.w3d-wan').first.inner_text() for x in ['VLAN','VRF','trunk','Routed']),page.locator('.w3d-wan').first.inner_text()
 page.screenshot(path=str(SHOTS/'wh-3-vlan.png'))
 tags.click();page.wait_for_timeout(300);assert page.evaluate(H)['tags'] is None
 # 5. a device selected in the city: silhouette on that device
 plate('Smith House').evaluate('e=>e.click()');page.wait_for_timeout(1500)
 for i in range(12):
  z=page.evaluate('()=>window.__worldZoom')
  if z and z['level']=='building':break
  page.mouse.move(720,470);page.mouse.wheel(0,-200);page.wait_for_timeout(150)
 page.wait_for_timeout(1200);tag=page.locator('.w3d-pin:visible').first;name=tag.inner_text().strip();tag.click();page.wait_for_timeout(600)
 h=page.evaluate(H);dev=next(d for d in L.board()['devices'] if d['name']==name);assert h['device'] and h['device']['id']==dev['id'],(h['device'],name)
 page.mouse.move(720,880);page.wait_for_timeout(400);page.screenshot(path=str(SHOTS/'wh-4-device.png'))
 page.get_by_role('button',name='Close',exact=True).first.click();page.wait_for_timeout(400);assert page.evaluate(H)['device'] is None,'closing the card clears the silhouette'
 # 6. 2D: the site outline is a rounded hull, tight around its devices
 page.get_by_role('button',name='Open in Network Builder',exact=True).first.click();page.wait_for_function("()=>location.hash==='#network'");page.wait_for_timeout(2500)
 r=page.evaluate("""id=>{const g=document.querySelector(`[data-site-frame="${id}"]`),h=g&&g.querySelector('.site-hull');if(!h)return null;const len=h.getTotalLength(),pts=[];for(let i=0;i<200;i++){const q=h.getPointAtLength(len*i/200);pts.push([q.x,q.y]);}
  let a=0;for(let i=0;i<pts.length;i++){const p=pts[i],q=pts[(i+1)%pts.length];a+=p[0]*q[1]-q[0]*p[1];}const bb=h.getBBox();return {area:Math.abs(a)/2,box:bb.width*bb.height,rect:g.querySelectorAll(':scope > rect').length,on:g.classList.contains('on'),stroke:getComputedStyle(h).stroke}}""",HOME)
 assert r and r['rect']==0 and r['area']<r['box']*.97 and r['on'],r
 page.screenshot(path=str(SHOTS/'wh-5-2d-hull.png'))
 assert not L.errors,L.errors
 b.close()
print('world-highlight: ok')
