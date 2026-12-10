"""v50: the zoomed-in data center renders the same while the camera moves as it does at rest (no z-fighting, no
transparent-sort flips, no motion-only quality change). Frames drawn mid-pan (captured right after render, with the exact
pose they were drawn from) are compared against the same pose re-rendered at rest, at several points along the pan.
Run against a build: ATLAS_HTML=… python3 tests/world-stability.py"""
import sys,os,json,base64
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright
SHOTS=Path(os.environ.get('WZ_SHOTS','/tmp/atlas/wz'));SHOTS.mkdir(parents=True,exist_ok=True)
RIG="(window.__atlasRigs||[]).filter(x=>x.dom.isConnected&&x.dom.offsetParent!==null).at(-1)"
DIFF="""([a,b])=>Promise.all([a,b].map(u=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=u;}))).then(([A,B])=>{const W=A.width,H=A.height,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true});
 g.drawImage(A,0,0);const da=g.getImageData(0,0,W,H).data;g.clearRect(0,0,W,H);g.drawImage(B,0,0);const db=g.getImageData(0,0,W,H).data;let n=0,big=0,tot=W*H;for(let k=0;k<da.length;k+=4){const d=Math.abs(da[k]-db[k])+Math.abs(da[k+1]-db[k+1])+Math.abs(da[k+2]-db[k+2]);if(d>30)n++;if(d>120)big++;}return {changed:n/tot,big:big/tot};})"""
LIMIT=float(os.environ.get('STABILITY_LIMIT','0.004'))  # ≤ 0.4 % of pixels may differ (anti-aliasing on edges) between a moving frame and the same pose at rest
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900});L=Lab(page,'world');page.wait_for_selector('.world-view')
 page.evaluate("()=>{localStorage.setItem('network-atlas-builder-v1',JSON.stringify({version:1,devices:[],cables:[],racks:[]}));localStorage.removeItem('atlas.world.light')}");page.reload();page.wait_for_selector('.world-view')
 page.get_by_role('button',name='3D city',exact=True).click();page.wait_for_timeout(1200);page.locator('.wv-starter').filter(has_text='ata center').first.click();page.wait_for_timeout(2500)
 page.locator('.w3d-label').first.evaluate('e=>e.click()');page.wait_for_timeout(2500)
 for i in range(3):page.mouse.move(720,500);page.mouse.wheel(0,-200);page.wait_for_timeout(150)
 page.wait_for_function(f'()=>!{RIG}.active',timeout=15000);page.wait_for_timeout(1200)
 z=page.evaluate('()=>window.__worldZoom');assert z['site'] and z['level'] in ('site','building'),z
 page.evaluate("()=>{window.__worldCapture={max:400,frames:[]}}")
 # a slow pan across the halls (a glide = frames drawn while the camera moves)
 p0=page.evaluate(f'()=>{RIG}.getPose()');p1=dict(p0,target=[p0['target'][0]+p0['radius']*.6,p0['target'][1],p0['target'][2]+p0['radius']*.25])
 page.evaluate(f'p=>{RIG}.setPose(p,{{animate:true,duration:2400}})',p1);page.wait_for_timeout(2700)
 page.evaluate("()=>{window.__moving=window.__worldCapture.frames.filter(f=>f.moving)}")
 fr=page.evaluate("()=>window.__moving.map((f,i)=>({i,pose:f.pose}))")
 assert len(fr)>=6,('frames drawn during the pan',len(fr))
 picks=[fr[int(len(fr)*q)] for q in (.15,.35,.55,.75,.9)]
 worst=0;rows=[]
 for k,f in enumerate(picks):
  mov=page.evaluate("i=>window.__moving[i].url",f['i'])
  page.evaluate("()=>{window.__worldCapture={max:400,frames:[]}}")
  page.evaluate(f'p=>{RIG}.setPose(p)',f['pose']);page.wait_for_timeout(900)
  rest=page.evaluate("()=>{const f=window.__worldCapture.frames;return f.length?f[f.length-1].url:null}")
  if os.environ.get('WS_DEBUG'):print(k,'moving:',page.evaluate("i=>window.__moving[i].state",f['i']),'\n  rest:',page.evaluate("()=>window.__worldCapture.frames.at(-1).state"))
  assert rest,'a rest frame was drawn'
  d=page.evaluate(DIFF,[mov,rest]);rows.append(round(d['changed'],4));worst=max(worst,d['changed'])
  if d['changed']>=worst:
   Path(SHOTS/'ws-moving.png').write_bytes(base64.b64decode(mov.split(',')[1]));Path(SHOTS/'ws-rest.png').write_bytes(base64.b64decode(rest.split(',')[1]))
 # and the same pose nudged by a hair (sub-pixel) must not flicker either (z-fighting)
 page.evaluate("()=>{window.__worldCapture={max:400,frames:[]}}");pz=page.evaluate(f'()=>{RIG}.getPose()')
 page.evaluate(f'p=>{RIG}.setPose(p)',dict(pz,target=[pz['target'][0]+pz['radius']*2e-4,pz['target'][1],pz['target'][2]]));page.wait_for_timeout(900)
 a=page.evaluate("()=>window.__worldCapture.frames.at(-1).url");page.evaluate("()=>{window.__worldCapture={max:400,frames:[]}}")
 page.evaluate(f'p=>{RIG}.setPose(p)',dict(pz,target=[pz['target'][0]-pz['radius']*2e-4,pz['target'][1],pz['target'][2]]));page.wait_for_timeout(900)
 c=page.evaluate("()=>window.__worldCapture.frames.at(-1).url");jit=page.evaluate(DIFF,[a,c])['changed']
 print('moving vs rest (share of pixels changed):',rows,'· sub-pixel nudge:',round(jit,4))
 assert worst<=LIMIT,('frames drawn while moving differ from the same pose at rest',rows,LIMIT)
 assert jit<=LIMIT*3,('a sub-pixel camera nudge makes surfaces flicker (z-fighting)',jit)
 assert not L.errors,L.errors
 b.close()
print('world-stability: ok')
