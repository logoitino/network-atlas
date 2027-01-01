"""Shared helpers for the ported legacy browser suites (chassis, hardware, manage, navigation, stacking, switching, toolbox).
Drives today's UI: top menu bar (Labs ▸ Load lab …), closed-by-default tools panel, folded tool rail, device tray."""
from pathlib import Path
import re
import os,json
ROOT=Path(__file__).resolve().parents[1]
URL=Path(os.environ.get('ATLAS_HTML',ROOT/'network-atlas-uplink-pilot.html')).resolve().as_uri() # ATLAS_HTML: a private build
ARGS=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']

def launch(p):return p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=ARGS)

class Lab:
 def __init__(s,page,hash_='network'):
  s.page=page;s.errors=[];page.on('pageerror',lambda e:s.errors.append(str(e)))
  page.goto(URL+('#'+hash_ if hash_ else ''));page.wait_for_selector('main.builder')
 # ---- basics ----
 def button(s,name):return s.page.get_by_role('button',name=name,exact=True)
 def click(s,name):
  b=s.button(name)
  if not b.count() and s.button('More map tools').count() and s.button('More map tools').get_attribute('aria-expanded')=='false':s.button('More map tools').click()
  s.button(name).last.click()
 def board(s):return s.page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1"))')
 def dev(s,name):return next(d for d in s.board()['devices'] if d['name']==name)
 @property
 def status(s):return s.page.locator('.builder [role=status]').first
 # ---- menus / panels ----
 def menu(s,*path):
  bar=s.page.get_by_role('menubar',name='Builder menu');bar.get_by_role('menuitem',name=path[0],exact=True).click()
  for i,item in enumerate(path[1:]):
   # a menu still springing open moves its items under a resting pointer, which closes the submenu just opened
   s.page.wait_for_function("()=>[...document.querySelectorAll('.menu-list')].every(m=>m.getAnimations().every(a=>a.playState!=='running'))")
   s.page.locator('.menu-list').last.get_by_role('menuitem',name=item,exact=True).click()
 def load(s,lab):s.menu('Labs','Load lab',lab);s.page.wait_for_timeout(400)
 def learn(s,name):
  """Top bar ▸ Learn ▾ ▸ the entry that starts with name (v85: everything to study is in this one list)"""
  s.page.get_by_role('navigation',name='Lab workspaces').get_by_role('button',name='Learn ▾').click();s.page.locator('.learn-pop button').filter(has_text=re.compile('^'+re.escape(name))).first.click()
 def tools(s,open_=True):
  if open_ and s.button('Show tools').count():s.button('Show tools').click()
  elif open_ and s.page.get_by_role('navigation',name='Workflow steps').count():  # v85: the 01–04 steps open it
   n=s.page.get_by_role('navigation',name='Workflow steps');(n.locator('[aria-current=step]') if n.locator('[aria-current=step]').count() else n.get_by_role('button')).first.click()
  if not open_ and s.button('Hide tools').count():s.button('Hide tools').click()
 def step(s,name):
  s.tools()
  if s.page.get_by_role('button',name='Close inspector').count():s.page.get_by_role('button',name='Close inspector').first.click()
  s.tools();s.page.get_by_role('navigation',name='Build steps').get_by_role('button',name=name).click()
 def more(s,name):
  """Dock ▸ More tools ▸ Stack devices / Cable inspector / Lab guide"""
  s.tools();det=s.page.locator('details.workflow-more')
  if det.get_attribute('open') is None:det.locator('summary').first.click()
  det.get_by_role('button',name=name,exact=True).click()
 def view(s,v):s.page.get_by_label('Workspace view',exact=True).select_option(v);s.page.wait_for_timeout(600)
 def select_device(s,name):
  # the map may still be gliding after a lab load / fit: let the live camera settle so the click lands on the device
  # (on a slow machine the fit can start a second after the load: wait until the device is on the map, too)
  s.page.wait_for_function('''n=>{if(document.querySelector('.builder-diagram.cam-live'))return false;const e=document.querySelector(`[aria-label="Select ${n}"]`),m=document.querySelector('.map-stage')?.getBoundingClientRect();if(!e||!m)return true;const r=e.getBoundingClientRect(),y=r.top+r.height/2;return r.left+6>m.left&&r.left+6<m.right&&y>m.top&&y<m.bottom;}''',arg=name,timeout=9000)
  # and until it has stopped moving: on a busy machine the glide can begin between reading its place and the press
  g=s.page.get_by_role('button',name=f'Select {name}',exact=True);b=g.bounding_box();still=0
  for _ in range(60):
   s.page.wait_for_timeout(80);n=g.bounding_box();still=still+1 if n==b else 0;b=n
   if still>=4:break
  # on a narrow map the tool rail can cover the device's left edge: press the first spot along it that really is this device
  x=s.page.evaluate('''([n,x,w,y])=>{const g=document.querySelector(`[aria-label="Select ${n}"]`);for(let d=6;d<w-2;d+=8){const e=document.elementFromPoint(x+d,y);if(e&&g&&g.contains(e))return x+d;}return x+6;}''',[name,b['x'],b['width'],b['y']+b['height']/2])
  s.page.mouse.click(x,b['y']+b['height']/2);s.page.wait_for_timeout(250)
 def path_check(s,src,dst):
  s.step('Verify');s.page.get_by_label('Source',exact=True).select_option(label=src);s.page.get_by_label('Destination',exact=True).select_option(label=dst)
  s.click('Layer 2 (frame path)');s.click('Check Layer 2 path');s.page.wait_for_timeout(200)
  return s.page.locator('.workflow-hint').filter(has_text='Path result').inner_text()
 # ---- 3D camera rig (src/motion/camera.ts) ----
 def rig(s):
  return s.page.evaluate("""()=>{const r=(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1);if(!r)return null;const c=r.camera.position,t=r.target;return {cam:[c.x,c.y,c.z],tgt:[t.x,t.y,t.z],phi:r.orientation.phi,theta:r.orientation.theta,dist:c.distanceTo(t)}}""")
 def rig_box(s):
  return s.page.evaluate("""()=>{const r=(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1);if(!r)return null;const b=r.dom.getBoundingClientRect();return [b.left,b.top,b.width,b.height]}""")
 def no_hscroll(s):
  return s.page.evaluate('document.documentElement.scrollWidth<=innerWidth')
