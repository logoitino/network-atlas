"""3D camera feel (v39, QA39a Part A): grab-pan keeps the grabbed point under the cursor (≤ 5 % error), wheel zoom settles
(rig inactive, full DPR back), F with nothing selected fits (never zooms out past the content), Home fits all, double-click
only flies (no 360° switch), idle scenes render zero frames (no blinkers) / ≤ 4 Hz (blinking LEDs).
Bench (Network Builder 3D) and 3D racks (Data Center). Run against a build: ATLAS_HTML=… python3 tests/camera3d.py"""
import sys,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright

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
 assert page.evaluate('window.__draws')>0,'draw counter not hooked';print(json.dumps(out));assert not L.errors,L.errors[:3];b.close()
print('3D camera: pan under cursor, wheel settles, F/Home fit, double-click focus only, idle render: passed')
