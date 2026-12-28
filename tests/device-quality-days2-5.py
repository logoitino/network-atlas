"""Device-quality days 2, 3 and 5 (Dec 19, 20, 22, 2026): the cards and labels those runs fixed, seen by a learner.
Seats C9400-SUP-1XL, C9400X-SUP-2 and C9400-LC-24S in a C9407R and N9K-X9732C-EX in a Nexus 9508 through the Anatomy card,
checks the saved board, then opens each chassis (and the 7280CR3-32D4) in 360°, front and rear, at desktop and 390 px.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/device-quality-days2-5.py"""
import os,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
OUT=Path(os.environ.get('ATLAS_QA_DIR','/tmp/atlas-qa'))/'days2-5';OUT.mkdir(parents=True,exist_ok=True)
REFS=[('C9407R','c9407r',[('SUP4','C9400-SUP-1XL'),('SUP4','C9400X-SUP-2'),('LC7','C9400-LC-24S')]),
 ('9508','nexus-9508',[('LC5','N9K-X9732C-EX')]),
 ('7280CR3','arista-7280cr3a-32d4',[])]
HEAD={'c9407r':'Cisco Catalyst C9407R','nexus-9508':'Cisco Nexus 9508','arista-7280cr3a-32d4':'Arista 7280CR3-32D4'}
with sync_playwright() as p:
 b=launch(p);q=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(q);names=[]
 for search,key,_ in REFS:
  q.get_by_label('Search equipment').fill(search);q.wait_for_timeout(200)
  q.locator('button[aria-label^="Add "]').filter(visible=True).first.click();q.wait_for_timeout(300)
  d=L.board()['devices'][-1];assert key in (d.get('modelKey'),d.get('reference')),d;names.append(d['name'])
 q.get_by_label('Search equipment').fill('')
 dlg=q.get_by_role('dialog',name='Device settings')
 for (search,key,seats),name in zip(REFS,names):
  L.select_device(name);an=dlg.get_by_label('Device anatomy')
  for slot,pid in seats:
   sel=an.get_by_label(f'{slot} module',exact=True)
   if not sel.count():an.locator('g.an-hot').filter(visible=True).and_(an.locator(f'g[aria-label^="{slot} ·"]')).first.dispatch_event('click')
   sel.select_option(pid)
   # the swap bench takes the old card out (installed:false); the learner then slides the new one in and seats it
   q.get_by_role('button',name='Slide it in',exact=True).click()
   q.wait_for_function('''([n,s,p])=>{const d=JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices.find(x=>x.name===n);
     return (d.hw?.modules??[]).some(m=>m.slot===s&&m.model===p&&m.installed)}''',arg=[name,slot,pid],timeout=8000)
   q.locator('.dnd-swap footer button').click()
   q.screenshot(path=str(OUT/f'{key}-{pid}-2d.png'))
 def select_chassis(name):
  # wait for the 2D diagram and desktop map box to finish resizing / refitting after 360° or a 390 -> 1440 change
  q.wait_for_function('''n=>{if(document.querySelector('.chassis-canvas,.is-chassis,.builder-diagram.cam-live'))return false;
    const s=document.querySelector('svg.builder-diagram'),m=document.querySelector('.map-stage')?.getBoundingClientRect(),
     e=document.querySelector(`[aria-label="Select ${n}"]`),f=e?.querySelector('.faceplate,.far-face')||e,r=f?.getBoundingClientRect();
    if(!s||!m||!r||m.width<600||r.width<20)return false;
    const k=[s.getAttribute('viewBox'),Math.round(m.width),Math.round(m.height),Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)].join('|');
    window.__dqn=window.__dqk===k?(window.__dqn||0)+1:0;window.__dqk=k;return window.__dqn>=4;}''',arg=name,timeout=20000)
  pt=q.evaluate('''n=>{const g=document.querySelector(`[aria-label="Select ${n}"]`),f=g.querySelector('.faceplate,.far-face')||g,r=f.getBoundingClientRect();
    for(const yf of [.5,.25,.75,.15,.85])for(let x=r.left+8;x<r.right-4;x+=10){
     const y=r.top+r.height*yf,el=document.elementFromPoint(x,y);
     if(el&&g.contains(el)&&!el.closest('[data-port]'))return [x,y];}
    return [r.left+8,r.top+r.height/2];}''',name)
  q.mouse.click(pt[0],pt[1]);q.wait_for_timeout(250)
  expect(dlg).to_be_visible(timeout=8000);assert name in (dlg.get_attribute('aria-label') or ''),(name,'selected wrong dialog',dlg.get_attribute('aria-label'))
 def views(tag):
  for (search,key,_),name in zip(REFS,names):
   # three chassis share a phone-width map, so a tap there can land on a neighbour: select at desktop width, then narrow
   if tag=='390':q.set_viewport_size({'width':1440,'height':900})
   select_chassis(name)
   if tag=='390':q.set_viewport_size({'width':390,'height':844});q.wait_for_function('()=>innerWidth<=400',timeout=8000);q.wait_for_timeout(400);assert L.no_hscroll()
   dlg.get_by_role('button',name='360°').first.click()
   expect(q.locator('.chassis-canvas, .scene').first).to_be_visible();assert HEAD[key] in q.locator('main.builder').inner_text(),(tag,name,'wrong chassis on the stage')
   c=q.locator('.chassis-canvas canvas, .scene canvas').first;c.wait_for();assert c.evaluate('e=>!!e.getContext("webgl2")')
   for v in ['Front','Rear']:
    btn=q.get_by_role('button',name=v,exact=True).last;btn.click();q.wait_for_timeout(500);assert btn.get_attribute('aria-pressed')=='true',(name,v)
    q.screenshot(path=str(OUT/f'{key}-{v.lower()}-{tag}.png'))
   L.click('Back to workspace')
 views('desktop')
 views('390')
 assert not L.errors,L.errors;b.close()
print('Device-quality days 2, 3, 5: cards seat, 360° front/rear at desktop and 390 px passed')
