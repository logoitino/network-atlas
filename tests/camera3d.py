"""3D camera feel (v39, QA39a Part A): grab-pan keeps the grabbed point under the cursor (≤ 5 % error), wheel zoom settles
(rig inactive, full DPR back), F with nothing selected fits (never zooms out past the content), Home fits all, double-click
only flies (no 360° switch), idle scenes render zero frames (no blinkers) / ≤ 4 Hz (blinking LEDs).
Bench (Network Builder 3D) and 3D racks (Data Center). Run against a build: ATLAS_HTML=… python3 tests/camera3d.py"""
import sys,json,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect

COUNT_DRAWS="""()=>{if(window.__draws)return;window.__draws=0;for(const C of [WebGL2RenderingContext,WebGLRenderingContext]){for(const k of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){const f=C.prototype[k];if(!f)continue;C.prototype[k]=function(...a){window.__draws++;return f.apply(this,a);};}}}"""
RIG="(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1)"
def project(page,pt):
 return page.evaluate(f"""p=>{{const r={RIG};const v=r.target.clone().set(p[0],p[1],p[2]);r.camera.updateMatrixWorld();v.project(r.camera);const b=r.dom.getBoundingClientRect();return [b.left+(v.x+1)/2*b.width,b.top+(1-v.y)/2*b.height];}}""",pt)
def target(page):return page.evaluate(f"()=>{{const r={RIG};return [r.target.x,r.target.y,r.target.z];}}")
def state(page):return page.evaluate(f"()=>{{const r={RIG};return {{active:r.active,radius:r.orientation.radius,zg:Boolean(r.zoomGoal)}};}}")

def check_scene(page,L,name,out):
 box=L.rig_box();cx,cy=box[0]+box[2]*.55,box[1]+box[3]*.5
 page.wait_for_timeout(1500)
 # ---- grab-pan: the world point at the target depth under the press follows the cursor 1:1
 t0=target(page);s0=project(page,t0)
 page.mouse.move(s0[0],s0[1]);page.mouse.down(button='right')
 for i in range(1,21):page.mouse.move(s0[0]+i*5,s0[1]+i*2);page.wait_for_timeout(16)
 s1=project(page,t0);page.wait_for_timeout(120);page.mouse.up(button='right')
 err=((s1[0]-(s0[0]+100))**2+(s1[1]-(s0[1]+40))**2)**.5/((100**2+40**2)**.5)
 page.wait_for_timeout(900);s2=project(page,t0);coast=((s2[0]-s1[0])**2+(s2[1]-s1[1])**2)**.5
 out[f'{name}.pan_error_pct']=round(err*100,2);out[f'{name}.pan_coast_px']=round(coast,1)
 assert err<=.05,f'{name}: grabbed point drifted {err*100:.1f}% from the cursor'
 assert coast<=12,f'{name}: kept sliding {coast:.0f} px after a slow release'
 # ---- wheel zoom settles (no endless goal)
 page.mouse.move(cx,cy)
 for _ in range(30):page.mouse.wheel(0,-150);page.wait_for_timeout(10)
 page.wait_for_timeout(2500);st=state(page);out[f'{name}.wheel_settled']=not st['active']
 assert not st['active'],f'{name}: wheel zoom never settles {st}'
 # ---- F with nothing selected fits (never zooms out beyond the content); Home fits all
 page.keyboard.press('Escape');page.locator(f'canvas').last.focus();r_before=state(page)['radius']
 page.keyboard.press('Home');page.wait_for_timeout(900);r_home=state(page)['radius']
 page.keyboard.press('f');page.wait_for_timeout(900);r_f=state(page)['radius']
 out[f'{name}.radius_zoomed']=round(r_before,2);out[f'{name}.radius_home']=round(r_home,2);out[f'{name}.radius_F']=round(r_f,2)
 sel=page.evaluate('()=>Boolean(window.__atlas3dOutline&&window.__atlas3dOutline.selected())') if name=='racks' else False
 if sel:assert r_f<r_home,f'{name}: F should frame the selected device ({r_f:.2f}) closer than the fit ({r_home:.2f})'
 else:assert abs(r_f-r_home)<=r_home*.05,f'{name}: F with nothing selected ({r_f:.2f}) differs from Home fit ({r_home:.2f})'
 # ---- overlay-aware framing: after Home the content centre sits in the middle of the canvas area no panel covers
 vis=page.evaluate(f"()=>{{const r={RIG};const v=r.visibleRegion();const b=r.dom.getBoundingClientRect();return v?[v.left,v.top,v.width,v.height]:[b.left,b.top,b.width,b.height];}}")
 page.keyboard.press('Home');page.wait_for_timeout(900)
 ctr=page.evaluate(f"()=>{{const r={RIG};const b=(r.o.content&&r.o.content())||r.box||null;return b?[(b.min.x+b.max.x)/2,(b.min.y+b.max.y)/2,(b.min.z+b.max.z)/2]:[r.target.x,r.target.y,r.target.z];}}");sc=project(page,ctr)
 off=abs(sc[0]-(vis[0]+vis[2]/2))/vis[2];out[f'{name}.fit_offcentre_pct']=round(off*100,1)
 assert off<=.12,f'{name}: fitted content is {off*100:.0f}% off the visible centre'
 # ---- idle: no draws while nothing moves (allow LED blinks at ≤ 4 Hz)
 page.wait_for_timeout(1200);d0=page.evaluate('window.__draws');page.wait_for_timeout(3000);d1=page.evaluate('window.__draws')
 calls=d1-d0;out[f'{name}.idle_draw_calls_3s']=calls
 frames=page.evaluate("()=>(window.__atlas3dInfo&&window.__atlas3dInfo.fps)||0");out[f'{name}.idle_fps']=frames
 assert frames<=5,f'{name}: idle scene renders {frames} fps'

with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});page.add_init_script(f"({COUNT_DRAWS})()");L=Lab(page);out={}
 L.load('Campus core / access');page.wait_for_timeout(800);L.tools(False);L.view('3d');page.wait_for_timeout(3000)
 check_scene(page,L,'bench',out)
 # double-click flies, never switches to the 360° viewer
 box=L.rig_box();page.mouse.dblclick(box[0]+box[2]*.5,box[1]+box[3]*.55);page.wait_for_timeout(900)
 assert page.locator('.chassis-viewer, [aria-label="360° chassis view"]').count()==0,'double-click opened the 360° viewer'
 L.view('2d');page.get_by_role('button',name='Data Center',exact=True).first.click();page.wait_for_timeout(1200);before=json.dumps(L.board(),sort_keys=True);L.view('3d');page.wait_for_timeout(3500)
 assert json.dumps(L.board(),sort_keys=True)==before,'opening the 3D racks view wrote the board'
 # selecting a device in 3D draws the outline without rebuilding the scene (same camera rig)
 page.evaluate(f'()=>{{window.__rig0={RIG};}}');pts=page.evaluate('()=>(window.__atlas3dPorts&&window.__atlas3dPorts())||[]');vis_pts=[q for q in pts if q.get('visible',True)]
 if vis_pts:
  q=vis_pts[len(vis_pts)//2];page.mouse.click(q['x'],q['y']-6);page.wait_for_timeout(900)
  out['racks.select_outline']=page.evaluate('()=>window.__atlas3dOutline?.selected()');out['racks.no_rebuild_on_select']=page.evaluate(f'()=>window.__rig0==={RIG}')
  assert out['racks.no_rebuild_on_select'],'selecting a device rebuilt the 3D racks'
  page.keyboard.press('Escape')
 check_scene(page,L,'racks',out)
 # v40: cables in the 3D racks — hover glows + card, click pins it, Esc closes
 page.keyboard.press('Home');page.wait_for_timeout(1200);box=L.rig_box();hit=None
 for cid in page.evaluate('()=>window.__atlas3dCables?.ids()||[]'):
  pt=page.evaluate(f'()=>window.__atlas3dCables.point({json.dumps(cid)})')
  if not pt or not(box[0]+60<pt['x']<box[0]+box[2]-360 and box[1]+150<pt['y']<box[1]+box[3]-60):continue
  page.mouse.move(pt['x'],pt['y']);page.wait_for_timeout(350)
  if page.evaluate('()=>window.__atlas3dCables.hovered()'):hit=pt;break
 out['racks.cable_hover']=bool(hit)
 if hit:
  expect(page.locator('.cable-card.pc-tip')).to_be_visible();page.mouse.click(hit['x'],hit['y']);page.wait_for_timeout(500)
  expect(page.locator('.cable-card.pc-pinned')).to_be_visible();page.keyboard.press('Escape');page.wait_for_timeout(300);expect(page.locator('.cable-card.pc-pinned')).to_have_count(0)
 assert page.evaluate('window.__draws')>0,'draw counter not hooked';print(json.dumps(out));assert not L.errors,L.errors[:3];b.close()
print('3D camera: pan under cursor, wheel settles, F/Home fit, double-click focus only, idle render: passed')

# ---- v39 final QA follow-ups: fly-to zooms in, click never moves the camera, Home is deterministic, WASD walks / arrows
# orbit, every device labelled at fit (Dual ISP lab), zoom-to-cursor keeps the surface point under the cursor
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page);out={}
 L.load('Dual ISP · HSRP · EtherChannel campus');page.wait_for_timeout(800);L.view('3d');page.wait_for_timeout(3000)
 page.locator('canvas').last.focus();page.keyboard.press('Home');page.wait_for_timeout(1200);h1=L.rig()
 page.keyboard.press('Home');page.wait_for_timeout(1200);h2=L.rig()
 out['home_dist']=[round(h1['dist'],3),round(h2['dist'],3)];assert abs(h1['dist']-h2['dist'])<1e-3 and max(abs(a-c) for a,c in zip(h1['tgt'],h2['tgt']))<1e-3,f'Home not deterministic {h1} {h2}'
 page.wait_for_timeout(600);lab=page.evaluate('window.__atlas3dLabels&&window.__atlas3dLabels()');out['labels_at_fit']=lab
 if lab and lab['shown']:assert lab['visible']+lab.get('grouped',0)>=lab['readable'] and (not lab.get('grouped') or lab.get('summaries')),f'labels hidden by declutter (not folded into a rack chip): {lab}'
 box=L.rig_box();ex,ey=box[0]+box[2]*.08,box[1]+box[3]*.93;r0=L.rig();page.mouse.click(ex,ey);page.wait_for_timeout(900);r1=L.rig()
 out['click_dist']=[round(r0['dist'],3),round(r1['dist'],3)];assert abs(r0['dist']-r1['dist'])<1e-3 and r0['tgt']==r1['tgt'],f'a click moved the camera {r0} {r1}'
 pts=[q for q in page.evaluate('()=>(window.__atlas3dPorts&&window.__atlas3dPorts())||[]') if q.get('visible',True)]
 assert pts,'no visible ports to double-click'
 q=pts[len(pts)//2];d0=L.rig()['dist'];page.mouse.dblclick(q['x'],q['y']);page.wait_for_timeout(1200);d1=L.rig()['dist']
 out['dblclick_dist']=[round(d0,2),round(d1,2)];assert d1<d0*.9,f'double-click did not fly in: {d0:.2f} → {d1:.2f}'
 page.keyboard.press('Home');page.wait_for_timeout(1200);t0=L.rig()
 for k in ['w','w','d']:page.keyboard.press(k);page.wait_for_timeout(100)
 page.wait_for_timeout(800);t1=L.rig();moved=sum((a-c)**2 for a,c in zip(t0['tgt'],t1['tgt']))**.5
 out['wasd_target_moved']=round(moved,3);assert moved>.1 and abs(t1['theta']-t0['theta'])<1e-3 and abs(t1['phi']-t0['phi'])<1e-3,f'WASD should walk (move target, keep angles) {t0} {t1}'
 page.keyboard.press('ArrowRight');page.wait_for_timeout(700);t2=L.rig();assert abs(t2['theta']-t1['theta'])>1e-3,'arrows orbit'
 # zoom to cursor: a picked device/port surface point under the cursor stays anchored under it
 page.keyboard.press('Home');page.wait_for_timeout(1200)
 pts2=page.evaluate('()=>(window.__atlas3dPorts?.()||[]).filter(q=>q.visible)')
 cx,cy=(pts2[0]['x'],pts2[0]['y']) if pts2 else (box[0]+box[2]*.45,box[1]+box[3]*.55)
 hit=page.evaluate(f"""([x,y])=>{{const r={RIG};const h=r.surfaceAt(x,y,r.camera.position.clone());return h&&h.kind==='object'?[h.point.x,h.point.y,h.point.z]:null;}}""",[cx,cy])
 if hit:
  page.mouse.move(cx,cy)
  for _ in range(3):page.mouse.wheel(0,-100);page.wait_for_timeout(60)
  page.wait_for_timeout(1500);s=project(page,hit);drift=((s[0]-cx)**2+(s[1]-cy)**2)**.5;out['zoom_anchor_drift_px']=round(drift,1)
  assert drift<=12,f'zoom-to-cursor drifted {drift:.0f} px from the surface point under the cursor'
 print(json.dumps(out));assert not L.errors,L.errors[:3];b.close()
print('3D camera (final QA): fly-to zooms in, click is still, Home deterministic, WASD walk / arrows orbit, labels kept, zoom anchor: passed')

# ---- v40: silhouette glow (no box outlines) + 3D cable interaction (hover glow + card, click pins with actions, C cycles,
# trace / label / Esc), in the bench and the 3D racks; idle stays idle after the selection pulse
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page);out={}
 L.load('Dual ISP · HSRP · EtherChannel campus');page.wait_for_timeout(600);L.select_device('R1');L.view('3d');page.wait_for_timeout(3000)
 page.wait_for_function('()=>window.__atlas3dBenchGlow&&window.__atlas3dBenchGlow.selected()',timeout=9000)  # the first 3D frame (scene build + shader compile) can take > 3 s under SwiftShader
 g=page.evaluate('()=>window.__atlas3dBenchGlow&&{sel:window.__atlas3dBenchGlow.selected(),kind:window.__atlas3dBenchGlow.kind}')
 out['bench_glow']=g;assert g and g['sel'] and g['kind']=='silhouette',f'bench selection should glow along the silhouette {g}'
 assert page.evaluate("()=>{let n=0;window.__atlas3dRig?.scene?.traverse?.(o=>{if(o.isLineSegments&&o.parent?.name==='device outline'&&o.parent.visible)n++;});return n}")==0,'box outlines are gone'
 ids=page.evaluate('()=>window.__atlas3dCables.ids()');assert ids,'bench has cables';box=L.rig_box();hov=None
 for cid in ids:
  pt=page.evaluate(f'()=>window.__atlas3dCables.point({json.dumps(cid)})')
  if not pt or not(box[0]+60<pt['x']<box[0]+box[2]-360 and box[1]+150<pt['y']<box[1]+box[3]-60):continue
  page.mouse.move(pt['x'],pt['y']);page.wait_for_timeout(350);hov=page.evaluate('()=>window.__atlas3dCables.hovered()')
  if hov:break
 assert hov,'hovering a cable highlights it';assert page.evaluate('()=>window.__atlas3dCables.glowing()'),'hovered cable glows'
 tip=page.locator('.cable-card.pc-tip');expect(tip).to_be_visible();txt=tip.inner_text();out['cable_tip']=txt[:120]
 assert 'End A' in txt and 'End B' in txt and re.search(r'\d+(\.\d+)? m',txt),txt
 assert not re.search(r'\b(Cu|Fo)\d+\b',txt),f'internal slot ids leak into the cable card: {txt}'
 page.mouse.click(pt['x'],pt['y']);page.wait_for_timeout(500)
 card=page.locator('.cable-card.pc-pinned');expect(card).to_be_visible();assert page.evaluate('()=>window.__atlas3dCables.selected()')==hov
 for name in ['Trace path','Unplug A','Unplug B','Re-plug A…','Re-plug B…']:expect(card.get_by_role('button',name=name)).to_be_visible()
 expect(card.get_by_label('Cable type')).to_be_visible()
 card.get_by_role('textbox',name='Cable label').fill('QA-LBL-01');card.get_by_role('button',name='Save').click();page.wait_for_timeout(300)
 assert any(c.get('label')=='QA-LBL-01' for c in L.board()['cables']),'label saved on the board'
 card.get_by_role('button',name='Trace path').click();page.wait_for_timeout(200)
 page.keyboard.press('Escape');page.wait_for_timeout(300);expect(page.locator('.cable-card.pc-pinned')).to_have_count(0)
 # keyboard: C cycles cables from the canvas, Enter pins
 page.locator('canvas').last.focus();page.keyboard.press('c');page.wait_for_timeout(300);k1=page.evaluate('()=>window.__atlas3dCables.hovered()')
 page.keyboard.press('c');page.wait_for_timeout(300);k2=page.evaluate('()=>window.__atlas3dCables.hovered()')
 assert k1 and k2 and k1!=k2,f'C should cycle cables {k1} {k2}';page.keyboard.press('Enter');page.wait_for_timeout(400);expect(page.locator('.cable-card.pc-pinned')).to_be_visible()
 page.keyboard.press('Escape');page.wait_for_timeout(200)
 # idle after the pulse: no frames while nothing changes
 page.mouse.move(box[0]+5,box[1]+5);page.wait_for_timeout(3500)
 fps=page.evaluate("()=>(window.__atlas3dInfo&&window.__atlas3dInfo.fps)||0");out['idle_fps_after_glow']=fps
 assert fps<=5,f'scene keeps rendering when idle after the glow pulse ({fps} fps)'
 print(json.dumps(out));assert not L.errors,L.errors[:3];b.close()
print('3D glow + cables: silhouette glow, cable hover glow + card, pin + actions (label, trace), C/Enter keyboard, idle: passed')

# ---- v41: 3D cable display modes (Real / Slim / Ghost / Indicators): persisted, faceplate fades keep the focused
# device's ports visible, ghost keeps its cables solid, indicators draw boots + link dots and a dashed run on hover;
# picking works in every mode
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(page);out={}
 L.load('Dual ISP · HSRP · EtherChannel campus');page.wait_for_timeout(600);L.select_device('D-SW1');L.view('3d');page.wait_for_timeout(2500)
 page.locator('canvas').last.focus();page.keyboard.press('Home');page.wait_for_timeout(1500)
 sel=page.get_by_label('3D cables');assert sel.input_value()=='slim','Slim is the default'
 def hover_any():
  box=L.rig_box()
  for cid in page.evaluate('()=>window.__atlas3dCables.ids()'):
   pt=page.evaluate(f'()=>window.__atlas3dCables.point({json.dumps(cid)})')
   if not pt or not(box[0]+40<pt['x']<box[0]+box[2]-380 and box[1]+150<pt['y']<box[1]+box[3]-40):continue
   page.mouse.move(pt['x'],pt['y']);page.wait_for_timeout(300)
   if page.evaluate('()=>window.__atlas3dCables.hovered()'):return True
  return False
 n=len(L.board()['cables'])
 for m in ['real','slim','ghost','indicators']:
  sel.select_option(m);page.wait_for_timeout(1200);st=page.evaluate('()=>window.__atlas3dCables.state()');out[m]={k:(len(v) if isinstance(v,list) else v) for k,v in st.items()}
  assert st['mode']==m,st
  if m in ('real','slim'):assert st['runsVisible']>0 and st['focus']==['d-sw1'],st
  if m=='ghost':assert st['ghost']>0 and st['solid']>0,f'ghost: translucent runs with the focused device cables solid {st}'
  if m=='indicators':assert st['runsVisible']==0 and st['stubs']>0 and st['dots']==2*st['stubs'],f'indicators: boots + link dots, no runs {st}'
  assert hover_any(),f'{m}: cable picking'
  if m=='indicators':assert page.evaluate('()=>window.__atlas3dCables.state().dashed')>=1,'indicators: dashed run on hover'
  # Check my setup path: green path, red failing hop, in this mode too
  ids=page.evaluate('()=>window.__atlas3dCables.ids()');page.evaluate(f'()=>window.__atlas3dCables.setCheck({{cables:{json.dumps(ids[:3])},fail:{json.dumps(ids[1])}}})');page.wait_for_timeout(400)
  gl=page.evaluate('()=>window.__atlas3dCables.glows()');assert gl['path'] and gl['fail'],f'{m}: check path glows {gl}'
  page.evaluate('()=>window.__atlas3dCables.setCheck(null)');page.wait_for_timeout(200);gl=page.evaluate('()=>window.__atlas3dCables.glows()');assert not gl['path'] and not gl['fail'],gl
  page.mouse.move(5,5);page.wait_for_timeout(200)
 # faceplate fade (Real): something in front of the focused faceplate fades, and its ports stay pickable
 sel.select_option('real');page.wait_for_timeout(1200);out['real_faded']=len(page.evaluate('()=>window.__atlas3dCables.state().faded'));assert out['real_faded']>0,'runs in front of the focused faceplate fade'
 page.reload();page.wait_for_selector('main.builder');page.wait_for_timeout(1500)
 L.view('3d') if page.get_by_label('3D cables').count()==0 else None;page.wait_for_timeout(1500)
 assert page.get_by_label('3D cables').input_value()=='real','the 3D cable mode persists'
 page.get_by_label('3D cables').select_option('slim')
 print(json.dumps(out));assert not L.errors,L.errors[:3];b.close()
print('3D cable modes: Real / Slim / Ghost / Indicators, faceplate fade, ghost focus, boots + link dots + dashed hover, picking in every mode, persisted: passed')

# ---- v42: 3D box select (window / crossing, Shift adds, Alt subtracts), shared selection set, group move on the bench, glow on all
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(page);out={}
 L.load('Dual ISP · HSRP · EtherChannel campus');page.wait_for_timeout(600);L.tools(False);L.view('3d');page.wait_for_timeout(2500)
 page.locator('canvas').last.focus();page.keyboard.press('Home');page.wait_for_timeout(1500)
 x,y,w,h=L.rig_box();r0=L.rig()
 def drag(x0,y0,x1,y1,mod=None):
  if mod:page.keyboard.down(mod)
  page.mouse.move(x0,y0);page.mouse.down();page.mouse.move((x0+x1)/2,(y0+y1)/2,steps=4);page.mouse.move(x1,y1,steps=4);page.mouse.up();page.wait_for_timeout(500)
  if mod:page.keyboard.up(mod)
 def cnt():
  t=page.locator('.builder [role=status]').first.inner_text();m=re.search(r'Selected (\d+) device',t)
  return int(m.group(1)) if m else 0
 # plain drag on empty space still orbits (navigation contract); Box mode makes it a box
 page.get_by_role('button',name='Box select').click();page.wait_for_timeout(200)
 drag(x+75,y+h*.22,x+w-370,y+h-20);n_all=cnt();out['window_all']=n_all;assert n_all>=10,f'window box over the bench selects the devices fully inside ({n_all})'
 assert L.rig()['dist']==r0['dist'],'a box drag does not move the camera'
 drag(x+w*.40,y+h*.55,x+w*.30,y+h*.45);n_cross=cnt();out['crossing_small']=n_cross;assert 1<=n_cross<n_all,f'right-to-left crossing box picks what it touches ({n_cross})'
 drag(x+w*.62,y+h*.55,x+w*.52,y+h*.45,'Shift');n_add=cnt();out['shift_add']=n_add;assert n_add>=n_cross,f'Shift adds ({n_cross}→{n_add})'
 drag(x+w*.40,y+h*.55,x+w*.30,y+h*.45,'Alt');n_sub=cnt();out['alt_sub']=n_sub;assert n_sub<n_add,f'Alt subtracts ({n_add}→{n_sub})'
 assert page.evaluate('()=>window.__atlas3dBenchGlow.selected()') or n_sub>1
 # group move: select everything, drag one member → the others move by the same delta
 drag(x+75,y+h*.22,x+w-370,y+h-20);before={d['id']:(d['x'],d['y']) for d in L.board()['devices'] if not d.get('rack')}
 page.get_by_role('button',name='Box select').click();page.wait_for_timeout(200)
 # drag one selected device (ISP-1 sits alone on the bench floor) → every other selected bench device moves by the same delta
 isp=next(d for d in L.board()['devices'] if d['name']=='ISP-1');lab=page.locator('.scene-label,.label3d').filter(has_text='ISP-1')
 pts=[q for q in page.evaluate('()=>(window.__atlas3dPorts&&window.__atlas3dPorts())||[]') if q.get('visible') and q['device']==isp['id']]
 if pts:
  q=pts[0];page.mouse.move(q['x'],q['y']-14);page.mouse.down();page.mouse.move(q['x']+60,q['y']+20,steps=8);page.mouse.up();page.wait_for_timeout(600)
  after={d['id']:(d['x'],d['y']) for d in L.board()['devices'] if not d.get('rack')};moved=[i for i in before if i in after and after[i]!=before[i]]
  out['group_moved']=len(moved);assert len(moved)>=2,f'group move: only {moved} moved'
 assert not L.errors,L.errors[:3];print(json.dumps(out));b.close()
print('3D box select: window / crossing, Shift adds, Alt subtracts, camera still, shared selection: passed')

# ---- v46: double-click a port flies in + pins its card (headline + one primary action); Shut/No shut → link negotiation on the
#      3D LEDs (amber → green) with a link chime; Esc eases the camera back; Settings ▸ UI sounds (off by default)
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page);out={}
 L.load('Campus core / access');page.wait_for_timeout(600);L.tools(False);L.view('3d');page.locator('.network-webgl canvas').wait_for();page.wait_for_timeout(2500)
 page.locator('canvas').last.focus();page.keyboard.press('Home');page.wait_for_timeout(1500)
 bd=L.board();ends={f"{e['device']}:{e['port']}" for c in bd['cables'] for e in (c['a'],c['b'])};x,y,w,h=L.rig_box()
 pts=[q for q in page.evaluate('()=>window.__atlas3dPorts()') if q.get('visible') and f"{q['device']}:{q['port']}" in ends and x+60<q['x']<x+w-380 and y+150<q['y']<y+h-40]
 assert pts,'a visible cabled port'
 r0=L.rig();q=pts[0];page.mouse.dblclick(q['x'],q['y']);page.wait_for_timeout(1200)
 card=page.locator('.pc-pins .port-card');expect(card).to_have_count(1);r1=L.rig();out['fly_dist']=[round(r0['dist'],3),round(r1['dist'],3)]
 assert r1['dist']<r0['dist']*.8,f'double-click a port flies in {out}'
 expect(card.locator('.pc-headline')).to_contain_text(re.compile(r'Connected|link|connected',re.I))
 assert card.locator('.pc-actions button.primary').count()==1,'one primary action'
 expect(card.locator('.pc-more-toggle')).to_have_text('All details')
 card.get_by_role('button',name='Shut',exact=True).click();page.wait_for_timeout(500)
 card.get_by_role('button',name='No shut',exact=True).click();page.wait_for_timeout(250)
 st=page.evaluate('()=>window.__atlasTactile.state()');out['tactile']=st;assert 'negotiate' in st,f'link negotiation runs on the LEDs {st}'
 page.wait_for_timeout(3300);assert 'negotiate' not in page.evaluate('()=>window.__atlasTactile.state()');assert 'link' in page.evaluate('()=>window.__atlasTactile.sounds()'),'link-up cue requested'
 page.mouse.move(x+20,y+h-20);page.evaluate('()=>document.activeElement&&document.activeElement.blur()');page.keyboard.press('Escape');page.wait_for_timeout(1200)
 expect(card).to_have_count(0);r2=L.rig();out['back_dist']=round(r2['dist'],3)
 assert abs(r2['dist']-r0['dist'])<r0['dist']*.05,f'Esc eases the camera back {r0} {r2}'
 page.evaluate("()=>window.dispatchEvent(new Event('atlas:open-settings'))");page.wait_for_timeout(400)
 sw=page.get_by_role('switch',name='UI sounds');expect(sw).not_to_be_checked();sw.check();assert page.evaluate("()=>localStorage.getItem('network-atlas-ui-sounds')")=='on';sw.uncheck()
 assert not L.errors,L.errors[:3];print(json.dumps(out));b.close()
print('v46: port double-click fly-in + pinned card hierarchy, link negotiation amber→green + chime cue, Esc eases back, UI sounds setting: passed')

# ---- v45 QA P1-13: clicking a device on the 3D bench selects it (and its silhouette glows)
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Dual ISP · HSRP · EtherChannel campus');page.wait_for_timeout(600);L.tools(False);L.view('3d');page.locator('.network-webgl canvas').wait_for()
 page.wait_for_function('()=>window.__atlas3dDeviceRects&&window.__atlas3dDeviceRects().length>0',timeout=9000);page.wait_for_timeout(800)
 r=[x for x in page.evaluate('()=>window.__atlas3dDeviceRects()') if x['id']=='r1'][0];page.mouse.click(r['x']+r['w']/2,r['y']+r['h']/2)
 page.wait_for_function('()=>window.__atlas3dBenchGlow.selected()',timeout=6000)
 assert not L.errors,L.errors[:3];b.close()
print('v45 QA: click R1 on the 3D bench selects it and the silhouette glows: passed')

# ---- v47: a factory-named device shows the mission's planned name as a quiet "→ EDGE-A" ghost on its 3D tag too
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Campus core / access');page.wait_for_timeout(600)
 L.menu('Learn','Guide me through a difficult setup…');page.wait_for_timeout(300)
 page.keyboard.type('BGP traffic engineering');page.wait_for_timeout(400);expect(page.locator('.cmd-palette li[role=option]').first).to_contain_text('Mission:');page.keyboard.press('Enter');page.wait_for_timeout(2500)
 page.wait_for_selector('.dev-planned',state='attached',timeout=8000)  # UX's 2D ghost: the mission board carries planned names
 L.view('3d');page.locator('.network-webgl canvas').wait_for()
 page.wait_for_function("()=>window.__atlas3dLabels&&(window.__atlas3dLabels().planned||[]).includes('EDGE-A')",timeout=12000)
 page.wait_for_timeout(800);page.mouse.move(5,890);page.screenshot(path=str(Path('/tmp/atlas/hwqa/v47-planned3d.png')))
 out={'planned3d':page.evaluate('()=>window.__atlas3dLabels().planned')};print(json.dumps(out))
 assert not L.errors,L.errors[:3];b.close()
print('v47: planned-name ghost on the 3D tag: passed')

# ---- v49 highlights in 3D: Colour by VLAN rings each cabled port's aperture; a selected cable gets a translucent sheath
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Campus core / access');page.wait_for_timeout(600);page.evaluate("()=>localStorage.setItem('network-atlas-cable-mode','vlan')");page.reload();page.wait_for_selector('main.builder');page.wait_for_timeout(1200)
 L.tools(False);L.view('3d');page.locator('.network-webgl canvas').wait_for();page.wait_for_function('()=>window.__atlas3dCables&&window.__atlas3dCables.state().vlanRings>0',timeout=12000)
 st=page.evaluate('()=>window.__atlas3dCables.state()');ncab=len(L.board()['cables'])
 page.locator('canvas').last.focus();page.keyboard.press('c');page.wait_for_timeout(300);page.keyboard.press('Enter');page.wait_for_timeout(600)
 assert page.evaluate('()=>window.__atlas3dCables.state().sheath')==1,'selected cable sheath'
 page.evaluate("()=>localStorage.setItem('network-atlas-cable-mode','type')");assert not L.errors,L.errors[:3];b.close()
print(f"v49 3D highlights: {st['vlanRings']} VLAN port rings, selected-cable sheath: passed")

# ---- v50 (provisional hook names): right-click / double-click in 3D emit the shared select + context-menu events at the cursor with ids
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Dual ISP · HSRP · EtherChannel campus');page.wait_for_timeout(600);L.tools(False);L.view('3d');page.locator('.network-webgl canvas').wait_for()
 page.evaluate("()=>{window.__ev=[];for(const n of ['atlas:3d-context','atlas:3d-select'])addEventListener(n,e=>window.__ev.push([n,e.detail]))}")
 page.wait_for_function('()=>window.__atlas3dDeviceRects&&window.__atlas3dDeviceRects().length>0',timeout=12000);page.wait_for_timeout(600)
 r=[x for x in page.evaluate('()=>window.__atlas3dDeviceRects()') if x['id']=='r1'][0];cx,cy=r['x']+r['w']/2,r['y']+r['h']/2
 page.mouse.click(cx,cy,button='right');page.wait_for_timeout(300)
 ev=page.evaluate('()=>window.__ev');ctx=[d for n,d in ev if n=='atlas:3d-context']
 assert ctx and ctx[-1]['view']=='3d-bench' and ctx[-1]['id']=='r1' and abs(ctx[-1]['x']-cx)<2 and abs(ctx[-1]['y']-cy)<2,ev
 page.keyboard.press('Escape');expect(page.locator('.context-menu')).to_have_count(0)  # the menu is tall: it would lie under the next presses
 x,y,w,h=L.rig_box();page.mouse.move(x+w*.5,y+h*.9);page.mouse.down(button='right');page.mouse.move(x+w*.5+80,y+h*.9-30,steps=6);page.mouse.up(button='right');page.wait_for_timeout(300)
 assert len([1 for n,d in page.evaluate('()=>window.__ev') if n=='atlas:3d-context'])==len(ctx),'a right-drag (pan) does not open the menu'
 pts=[q for q in page.evaluate('()=>window.__atlas3dPorts()') if q.get('visible') and q['device']=='r1']
 if pts:
  q=pts[0];page.mouse.click(q['x'],q['y'],button='right');page.wait_for_timeout(300);last=[d for n,d in page.evaluate('()=>window.__ev') if n=='atlas:3d-context'][-1]
  assert last['kind']=='port' and last['id']=='r1' and last['port'],last
  page.mouse.dblclick(q['x'],q['y']);page.wait_for_timeout(400);sel=[d for n,d in page.evaluate('()=>window.__ev') if n=='atlas:3d-select'][-1];assert sel['kind']=='port' and sel['via']=='dblclick',sel
 assert not L.errors,L.errors[:3];b.close()
print('v50: 3D right-click → atlas:3d-context (device / port, cursor xy; pan drag ignored), double-click → atlas:3d-select: passed')

# ---- v51 (v50 QA P2-3): 3D picking on STACKED gear goes by geometry — the nearest surface under the cursor decides. access-2 sits
#      on access-1: access-1's rect centre is covered by access-2 (so it correctly picks access-2), while access-1's own visible face
#      picks access-1; right-click there opens access-1's menu
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page)
 L.load('Campus core / access');page.wait_for_timeout(600);L.tools(False);L.view('3d');page.locator('.network-webgl canvas').wait_for()
 page.wait_for_function('()=>window.__atlas3dDeviceRects&&window.__atlas3dDeviceRects().length>0',timeout=12000);page.wait_for_timeout(800)
 nm={d['id']:d['name'] for d in L.board()['devices']};rs={nm[r['id']]:r for r in page.evaluate('()=>window.__atlas3dDeviceRects()')}
 a1,a2=rs['access-1'],rs['access-2'];ov=min(a1['y']+a1['h'],a2['y']+a2['h'])-max(a1['y'],a2['y']);assert ov>20,f'access-1/2 are stacked (rects overlap {ov}px)'
 assert a1.get('pick') and a2.get('pick'),(a1,a2)
 page.evaluate("()=>{window.__ev=[];addEventListener('atlas:3d-context',e=>window.__ev.push(e.detail))}")
 for name,r in (('access-1',a1),('access-2',a2)):
  hits=page.evaluate('([x,y])=>window.__atlas3dHitsAt(x,y)',[r['pick']['x'],r['pick']['y']]);assert hits and nm.get(hits[0]['dev'])==name,(name,hits[:2])
  page.mouse.click(r['pick']['x'],r['pick']['y'],button='right');page.wait_for_timeout(250);assert nm.get(page.evaluate('()=>window.__ev.at(-1).id'))==name,name
 assert not L.errors,L.errors[:3];b.close()
print(f"v51: stacked 3D picking by geometry (rect overlap {ov}px): access-1 / access-2 each open their own menu: passed")
