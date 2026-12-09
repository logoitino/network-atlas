"""World choreography + calm city + guided-tour hooks (v46).
- calm city: hovering/focusing a building keeps its full plate; the others step back (class calm), and come back after
- tour hooks (window.__atlasTour, src/world/tour.ts): focusBuilding / focusDevice / focusPath ease the camera with the
  World spring, resolve on arrival, then highlight (plate focus, device tag ring, glowing path); Esc clears
- one continuous shot: Open in Network Builder never shows a veil; the camera settles top-down over the site before the
  Builder appears, and the Builder opens already framed on that site's outline; Back to city reverses without a veil
Run against a build: ATLAS_HTML=… python3 tests/world-tour.py"""
import sys,os,json,math,subprocess,time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
board=subprocess.run(['node','--experimental-strip-types',str(ROOT/'tests/world-sites-board.ts')],capture_output=True,text=True,check=True).stdout
B=json.loads(board);site={s['name']:s for s in B['sites']};HOME,DC=site['Smith House']['id'],site['DC-East']['id']
RIG="(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1)"
pose=lambda page:page.evaluate(f'()=>{{const r={RIG};return r&&r.getPose()}}')
Z=lambda page:page.evaluate('()=>window.__worldZoom||null')
pick=lambda sid,kinds:next(d for k in kinds for d in B['devices'] if d.get('site')==sid and d['kind']==k)
with sync_playwright() as p:
 b=launch(p);ctx=b.new_context(viewport={'width':1440,'height':900})
 ctx.add_init_script('if(!sessionStorage.getItem("ws-seeded")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board)+');sessionStorage.setItem("ws-seeded","1");}')
 page=ctx.new_page();L=Lab(page,'world');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1800)
 assert '3d-city' in page.evaluate('()=>window.__atlasTour.hosts()')
 plate=lambda n:page.locator('.w3d-label').filter(has_text=n).first
 # 1. calm city
 assert not page.locator('.w3d-label.calm').count(),'no focus → every plate full'
 plate('DC-East').hover();page.wait_for_timeout(400)
 assert 'focus' in plate('DC-East').get_attribute('class') and 'calm' in plate('Smith House').get_attribute('class'),'hover: focus keeps the full plate, the others step back'
 page.screenshot(path=str(SHOTS/'wt-0-calm-city.png'))
 page.mouse.move(720,100);page.wait_for_timeout(500);assert not page.locator('.w3d-label.calm').count(),'calm again after hover'  # pointer off the canvas
 # 2. tour: building
 t0=time.time();r=page.evaluate(f'()=>window.__atlasTour.focusBuilding({json.dumps(DC)})');dt=time.time()-t0
 assert r['ok'] and r['host']=='3d-city' and dt>.4,(r,dt)
 page.wait_for_timeout(900);z=Z(page);assert z['tour']['kind']=='building' and z['tour']['arrived'],z;assert 'focus' in plate('DC-East').get_attribute('class')
 assert page.evaluate("()=>[...document.querySelectorAll('.w3d-label:not(.w3d-outside)')].filter(e=>e.style.display!=='none'&&!e.classList.contains('focus')).every(e=>e.classList.contains('calm')||e.classList.contains('hid'))"),'every other visible plate steps back'
 # 3. tour: device — the camera lands on it, its tag gets the ring
 dev=pick(DC,['router','firewall','switch'])
 r=page.evaluate(f'()=>window.__atlasTour.focusDevice({json.dumps(dev["id"])})');assert r['ok'],r;page.wait_for_timeout(1500)
 z=Z(page);assert z['site']==DC and z['level'] in ('site','building') and z['tour']['ids']==[dev['id']],z
 tag=page.locator('.w3d-pin.w3d-tour');assert tag.count()==1 and dev['name'] in tag.inner_text(),tag.count()
 page.screenshot(path=str(SHOTS/'wt-1-focus-device.png'))
 # 4. tour: path across buildings
 path=[pick(HOME,['router','switch'])['id'],dev['id']]
 r=page.evaluate(f'()=>window.__atlasTour.focusPath({json.dumps(path)})');assert r['ok'],r;page.wait_for_timeout(1500)
 z=Z(page);assert z['tour']['kind']=='path' and z['tour']['ids']==path,z
 page.screenshot(path=str(SHOTS/'wt-2-focus-path.png'))
 bad=page.evaluate('()=>window.__atlasTour.focusPath(["nope"])');assert not bad['ok'] and 'two devices' in bad['reason']
 page.locator('canvas.w3d-canvas').focus();page.keyboard.press('Escape');page.wait_for_timeout(300);assert not Z(page).get('tour'),'Esc clears the tour highlight'
 # 5. one continuous shot into the Builder: no veil, top-down framing reached before the view changes
 page.evaluate(f'()=>window.__atlasTour.focusBuilding({json.dumps(HOME)})');page.evaluate('()=>window.__atlasTour.clear()')
 page.evaluate("""()=>{window.__shot=[];window.__veil=false;const t0=performance.now();const tick=()=>{const r=(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1);
   if(document.querySelector('.w3d-xfade.on'))window.__veil=true;if(r&&location.hash==='#world')window.__shot.push([performance.now()-t0,r.getPose().pitch]);if(performance.now()-t0<4000)requestAnimationFrame(tick);};requestAnimationFrame(tick);}""")
 page.get_by_role('button',name='Open in Network Builder',exact=True).first.click()
 page.wait_for_function("()=>location.hash==='#network'",timeout=8000);t_nav=time.time()
 frame=page.locator(f'[data-site-frame="{HOME}"]');page.wait_for_function(f"""()=>{{const g=document.querySelector('[data-site-frame="{HOME}"]');if(!g)return false;const r=g.getBoundingClientRect();return r.width>150&&r.top+r.height/2>60&&r.top+r.height/2<900}}""",timeout=8000)
 framed_in=time.time()-t_nav
 shot=page.evaluate('()=>window.__shot');veil=page.evaluate('()=>window.__veil')
 assert not veil,'no white veil during the hand-off'
 pitches=[q[1] for q in shot];assert len(pitches)>3 and pitches[-1]<.12,('settles top-down before the Builder appears',pitches[-5:])
 assert all(pitches[i+1]<=pitches[i]+.02 for i in range(len(pitches)-1)),'one continuous move (no back-and-forth)'
 page.wait_for_timeout(1200)
 # every site outline's name plate sits clear of the other buildings' devices (DC-East's plate used to land on H1 PC-1)
 clash=page.evaluate("""()=>{const out=[];const frames=[...document.querySelectorAll('[data-site-frame]')];for(const f of frames){const pl=f.querySelector('.site-plate');if(!pl)continue;const b=pl.getBoundingClientRect();
  for(const g of document.querySelectorAll('g[aria-label^="Select "]')){const face=g.querySelector('.faceplate,.far-face');if(!face)continue;const r=face.getBoundingClientRect();if(r.width&&b.left<r.right-2&&b.right>r.left+2&&b.top<r.bottom-2&&b.bottom>r.top+2)out.push([f.dataset.siteName,g.getAttribute('aria-label')]);}}return out;}""")
 assert not clash,('site plates sit on devices',clash)
 # v48: device names after the hand-off: none on a site plate, across an outline border, or on another device
 page.wait_for_timeout(600)
 bad=page.evaluate("""()=>{const svg=document.querySelector('svg.builder-diagram'),R=s=>[...svg.querySelectorAll(s)].map(e=>e.getBoundingClientRect()).filter(q=>q.width>0);
  const plates=R('.site-plate'),hulls=[...svg.querySelectorAll('[data-site-frame] > .site-hull')],out=[];
  const straddles=b=>hulls.some(h=>{const m=h.getScreenCTM().inverse();const ins=[[b.left-2,b.top-2],[b.right+2,b.top-2],[b.right+2,b.bottom+2],[b.left-2,b.bottom+2]].map(([x,y])=>h.isPointInFill(new DOMPoint(x,y).matrixTransform(m)));return ins.some(Boolean)&&!ins.every(Boolean);});const ov=(a,b,m=1)=>a.left<b.right-m&&a.right>b.left+m&&a.top<b.bottom-m&&a.bottom>b.top+m;
  for(const t of svg.querySelectorAll('text.dev-name[data-dev]')){const b=t.getBoundingClientRect();if(!b.width||getComputedStyle(t).display==='none'||b.right<0||b.left>innerWidth||b.bottom<0||b.top>innerHeight)continue; /* what is on screen */const n=t.textContent.trim().slice(0,24);
   let g=t.parentElement;while(g&&g!==svg&&!g.querySelector('.faceplate,.far-face'))g=g.parentElement;const own=g&&g!==svg?g.querySelector('.faceplate,.far-face'):null;
   if(plates.some(p=>ov(b,p)))out.push([n,'plate']);
   if(straddles(b))out.push([n,'outline border']);
   for(const e of svg.querySelectorAll('.faceplate,.far-face,.role-badge')){if(g&&g!==svg&&g.contains(e)&&e.matches('.role-badge'))continue;const r=e.getBoundingClientRect();if(r.width&&ov(b,r))out.push([n,'device '+(e.closest('g[aria-label]')?.getAttribute('aria-label')||'')]);}}
  return out;}""")
 assert not bad,('device names after the hand-off',bad)
 page.screenshot(path=str(SHOTS/'wt-3-builder.png'))
 # 6. back: reverse shot, no veil
 page.evaluate("()=>{window.__veil=false;const t0=performance.now();const tick=()=>{if(document.querySelector('.w3d-xfade.on'))window.__veil=true;if(performance.now()-t0<3000)requestAnimationFrame(tick);};requestAnimationFrame(tick);}")
 back=page.get_by_role('button',name='← Back to city')
 if back.count() and back.first.is_visible():back.first.click()
 else:page.locator('main.builder .breadcrumb .crumb-world').first.click()
 page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1600);assert not page.evaluate('()=>window.__veil'),'no veil on the way back'
 p1=pose(page);assert p1['pitch']>.4,('back out of the top-down plan view',p1)
 assert not L.errors,L.errors
 b.close()
 # a mission board with no buildings: the tour frames the "Outside any building" cluster and offers to turn the gear into sites
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Inter-VLAN routing');page.wait_for_timeout(800)
 ids=[d['id'] for d in L.board()['devices'] if d['kind'] in ('router','switch','workstation')][:3];assert len(ids)>=2
 page.get_by_role('button',name='World',exact=True).first.click();page.wait_for_selector('.world-view');page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1500)
 assert page.locator('.wv-empty').count()==1,'no sites yet: onboarding card'
 r=page.evaluate(f'()=>window.__atlasTour.focusDevice({json.dumps(ids[0])})');assert r['ok'] and 'no building' in r.get('note',''),r
 page.wait_for_timeout(400);assert page.locator('.wv-empty').count()==0 and page.get_by_role('button',name='Turn them into sites').is_visible(),'tour on a site-less board: card steps aside, offer to make sites'
 r=page.evaluate(f'()=>window.__atlasTour.focusPath({json.dumps(ids)})');assert r['ok'],r
 r=page.evaluate('()=>window.__atlasTour.focusBuilding("__outside")');assert r['ok'],r
 page.screenshot(path=str(SHOTS/'wt-4-outside-tour.png'))
 page.get_by_role('button',name='Turn them into sites').click();page.wait_for_timeout(1500);assert len(L.board().get('sites') or [])>=1,'sites created'
 assert not L.errors,L.errors
 b.close()
print(f'world-tour: ok (Builder framed {framed_in:.2f}s after the hand-off)')
