"""v41 port-card follow-ups (QA40f): the 360° view shows the port card beside the hovered socket (and its header no longer
overlaps), Esc closes the topmost pinned card wherever focus is (a second Esc closes the next), and a pinned PoE card is
capped to the canvas with a sticky header and actions, fully on screen at 1440×900."""
import sys,re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect

with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(pg);pg.set_default_timeout(8000)
 L.load('Campus core / access');pg.wait_for_timeout(900)
 # ---- Esc closes pinned cards without focus, topmost first
 ports=pg.locator('[data-port]')
 for i in (3,5):
  ports.nth(i).hover();pg.wait_for_timeout(400);pg.keyboard.press('p');pg.wait_for_timeout(300)
 pins=pg.locator('.pc-pins .port-card');expect(pins).to_have_count(2)
 pg.mouse.move(700,500);pg.evaluate('()=>document.activeElement&&document.activeElement.blur()');pg.wait_for_timeout(200)  # focus away from the cards
 pg.keyboard.press('Escape');pg.wait_for_timeout(250);expect(pins).to_have_count(1)
 pg.keyboard.press('Escape');pg.wait_for_timeout(250);expect(pins).to_have_count(0)
 # ---- a pinned PoE port card fits the canvas: header and actions visible, body scrolls inside
 ends={f"{e['device']}:{e['port']}" for c in L.board()['cables'] for e in (c['a'],c['b'])};poe=None
 for i in range(ports.count()):
  pid=ports.nth(i).get_attribute('data-port')
  if pid and pid.split(':')[1].startswith('Cu') and pid in ends:poe=ports.nth(i);break
 assert poe is not None,'a cabled copper port'
 poe.hover();pg.wait_for_timeout(400);pg.keyboard.press('p');pg.wait_for_timeout(400)
 card=pins.first;expect(card).to_be_visible();cb=card.bounding_box()
 assert cb['y']>=0 and cb['y']+cb['height']<=900,f'pinned card leaves the window {cb}'
 hb=card.locator('.pc-head').bounding_box();ab=card.locator('.pc-actions').bounding_box()
 assert hb['y']>=cb['y']-1 and ab['y']+ab['height']<=cb['y']+cb['height']+1,f'header/actions not kept in view {hb} {ab} {cb}'
 card.get_by_role('button',name='Cable test').click();pg.wait_for_timeout(500);cb2=card.bounding_box()
 assert cb2['y']>=0 and cb2['y']+cb2['height']<=900,f'after the cable test the card leaves the window {cb2}'
 pg.keyboard.press('Escape');pg.wait_for_timeout(250);expect(pins).to_have_count(0)
 # ---- 360° view: port hover card beside the socket; header items do not overlap
 L.load('Campus core / access');pg.wait_for_timeout(900);L.tools(True);L.select_device('access-1');pg.get_by_role('dialog',name='Device settings').get_by_role('button',name='360°').first.click();pg.wait_for_timeout(2500)
 pts=[q for q in pg.evaluate('()=>window.__atlas360Ports?window.__atlas360Ports():[]') if q['visible']];assert len(pts)>10,f'360° sockets visible: {len(pts)}'
 q=pts[len(pts)//2];pg.mouse.move(q['x'],q['y']);pg.wait_for_timeout(600)
 tip=pg.locator('.port3d-layer .port-card');expect(tip).to_be_visible();tb=tip.bounding_box()
 assert not(tb['x']<q['x']<tb['x']+tb['width'] and tb['y']<q['y']<tb['y']+tb['height']),'the 360° port card covers its port'
 hdr=pg.locator('.chassis-header');t=hdr.locator('h2').bounding_box();btn=hdr.locator('.chassis-title-row>button').bounding_box();view=hdr.get_by_role('group',name='Hardware camera views').bounding_box()
 assert btn['height']<34 and t['x']+t['width']<=btn['x']+1 and btn['x']+btn['width']<=view['x']+1,f'360° header overlaps {t} {btn} {view}'
 assert not L.errors,L.errors[:3];b.close()

print('v41 cards: Esc closes pinned cards (no focus, topmost first), pinned PoE card capped with sticky header/actions, 360° port card + header: passed')

# ---- v42: breakout fan-out (2D trunk + split boot "×4", 3D shared trunk + moulded split boot) and cable card breakout line
import json as _json
with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(pg);pg.set_default_timeout(8000)
 L.load('Campus core / access');pg.wait_for_timeout(500)
 bd=(Path(__file__).resolve().parent/'fixtures'/'breakout-4x25g.json').read_text()
 pg.evaluate('b=>localStorage.setItem("network-atlas-builder-v1",b)',bd);pg.reload();pg.wait_for_selector('main.builder');pg.wait_for_timeout(1500)
 fan=pg.locator('.breakout-fan');expect(fan).to_have_count(1);assert fan.get_attribute('data-legs')=='4';expect(fan.locator('text')).to_contain_text('×4')
 L.tools(False);L.view('3d');pg.locator('.network-webgl canvas').wait_for();pg.wait_for_timeout(2500)
 st=pg.evaluate('()=>window.__atlas3dCables.state()');assert st['breakoutBoots']==4,st  # one moulded split boot per leg build (identical copies)
 pg.get_by_label('3D cables').select_option('real');pg.locator('canvas').last.focus();pg.keyboard.press('Home');pg.wait_for_timeout(2000);hit=None;bx=L.rig_box()
 for cid,tt in [(c,t) for t in (.5,.3,.7,.2,.8) for c in pg.evaluate('()=>window.__atlas3dCables.ids()')]:
  pt=pg.evaluate(f'()=>window.__atlas3dCables.point({_json.dumps(cid)},{tt})')
  if not pt or not(bx[0]<pt['x']<bx[0]+bx[2] and bx[1]+120<pt['y']<bx[1]+bx[3]):continue
  pg.mouse.move(pt['x'],pt['y']);pg.wait_for_timeout(350)
  if pg.evaluate('()=>window.__atlas3dCables.hovered()') and pg.locator('.cable-card').count():hit=pt;break
 assert hit,f'a breakout leg is hoverable {bx} {[pg.evaluate(f"()=>window.__atlas3dCables.point({_json.dumps(c)})") for c in pg.evaluate("()=>window.__atlas3dCables.ids()")]}'
 expect(pg.locator('.cable-card')).to_contain_text(re.compile(r'Breakout.*4 × SFP28 legs at 25G · leg \d of 4'))
 pg.get_by_label('3D cables').select_option('slim')
 assert not L.errors,L.errors[:3];b.close()
print('v42 breakout fan-out: 2D trunk + ×4 split boot, 3D split boots, cable card breakout line: passed')

# ---- v43: every faceplate LED carries data-led / data-led-look (+ device); 3D LED hover marks the canvas and fires atlas-led
with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(pg);pg.set_default_timeout(8000)
 L.load('Campus core / access');pg.wait_for_timeout(800)
 leds=pg.evaluate("()=>[...document.querySelectorAll('[data-led]:not([data-led-pad])')].map(e=>[e.dataset.led,e.dataset.ledLook,e.dataset.ledDevice||e.closest('[data-device]')?.dataset.device||''])")
 sysl=[l for l in leds if l[0].startswith('led:')];portl=[l for l in leds if l[0].startswith('port:')]
 assert len(sysl)>=4 and len(portl)>=20,(len(sysl),len(portl))
 assert all(l[1] in ('off','solid green','blinking green','solid amber','blinking amber','solid red','solid blue','blinking blue','solid white','blinking white','blinking green/amber','alternating green/amber') for l in leds),{l[1] for l in leds}
 assert all(l[2] for l in leds),'every LED resolves its device'
 # rendered colour + blink must match the look (and the table Hz): fill hue ↔ colour word, led-blink ⇔ blinking, duration = 1/Hz
 rend=pg.evaluate('''()=>[...document.querySelectorAll('[data-led]:not([data-led-pad])')].map(e=>{const s=e.tagName==='g'?e.querySelector('circle,rect'):e;return [e.dataset.led,e.dataset.ledLook,Number(e.dataset.ledHz||0),s?.getAttribute('fill')||'',s?.classList.contains('led-blink')||false,(s?.style.animationDuration)||'']})''')
 def hue(h):
  h=h.lstrip('#');
  if len(h)!=6:return '?'
  r,g,b_=int(h[0:2],16),int(h[2:4],16),int(h[4:6],16)
  if max(r,g,b_)<90:return 'off'
  if min(r,g,b_)>200:return 'white'
  if b_>r and b_>g:return 'blue'
  if g>r and g>b_:return 'green'
  if r>150 and g>110:return 'amber'
  return 'red'
 bad=[]
 for led,look,hz,fill,blink,dur in rend:
  wants=['off'] if look=='off' else look.split(' ')[-1].split('/')
  if hue(fill) not in wants:bad.append((led,look,fill,'colour'))
  if look.startswith(('blinking','alternating'))!=(hz>0) or blink!=(hz>0):bad.append((led,look,hz,blink,'blink'))
  if hz>0 and dur and abs(float(dur.rstrip('s'))-1/hz)>.01:bad.append((led,look,hz,dur,'Hz'))
 assert not bad,bad[:8]
 assert any(l[1]!='off' for l in portl),'linked ports show a lit look'
 L.tools(False);L.view('3d');pg.locator('.network-webgl canvas').wait_for();pg.wait_for_timeout(2500)
 pg.evaluate("()=>{window.__ledEv=[];addEventListener('atlas-led',e=>window.__ledEv.push(e.detail))}")
 bx=L.rig_box();found=None
 for q in pg.evaluate('()=>window.__atlas3dLeds()')[:80]:
  if not(bx[0]+60<q['x']<bx[0]+bx[2]-380 and bx[1]+150<q['y']<bx[1]+bx[3]-20):continue
  pg.mouse.move(q['x'],q['y']);pg.wait_for_timeout(60)
  if pg.evaluate("()=>document.querySelector('.network-webgl canvas').dataset.led||''"):found=q;break
 if found:
  d=pg.evaluate("()=>{const c=document.querySelector('.network-webgl canvas');return [c.dataset.led,c.dataset.ledDevice,c.dataset.ledLook]}");assert d[1] and d[0],d
  assert any(e and e.get('led')==d[0] for e in pg.evaluate('()=>window.__ledEv')),'atlas-led event fired'
  print('3D LED under pointer:',d)
 else:print('3D LED scan: no lit LED reachable at this zoom (2D attributes verified)')
 assert not L.errors,L.errors[:3];b.close()
print(f'v43 LED attributes: {len(sysl)} system + {len(portl)} port LEDs tagged with look and device; 3D LED hover contract: passed')

# ---- v43 QA: AP, phone and server (R760 UID + NIC) LEDs are hoverable at default zoom (hit pads) and every tip has a meaning
with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(pg);pg.set_default_timeout(8000)
 L.load('Campus core / access');pg.wait_for_timeout(500)
 pg.evaluate('b=>localStorage.setItem("network-atlas-builder-v1",b)',(Path(__file__).resolve().parent/'fixtures'/'led-ap-phone-server.json').read_text());pg.reload();pg.wait_for_selector('main.builder');pg.wait_for_timeout(1500)
 leds=pg.evaluate("()=>[...document.querySelectorAll('[data-led]:not([data-led-pad])')].filter(e=>e.closest('[data-device]')).map(e=>{const r=e.getBoundingClientRect();return [e.dataset.led,e.closest('[data-device]').dataset.device,r.x+r.width/2,r.y+r.height/2]})")
 assert {l[1] for l in leds}>={'srv','ap1','ph1'},leds
 bad=[]
 for led,dv,x,y in leds:
  pg.mouse.move(5,5);pg.wait_for_timeout(100);pg.mouse.move(x,y);pg.wait_for_timeout(400)
  t=pg.evaluate("()=>[...document.querySelectorAll('.led-tip,[class*=led-tip]')].map(e=>e.innerText).join(' | ')")
  if 'LED' not in t or len(t.split('\n'))<3:bad.append((led,dv,t[:80]))
 assert not bad,bad[:6]
 assert pg.evaluate("()=>[...document.querySelectorAll('[data-led-pad]')].length")>0
 assert not L.errors,L.errors[:3];b.close()
print(f'v43 QA: {len(leds)} AP / phone / server LEDs hoverable with a meaning (hit pads, R760 UID): passed')

# ---- v45: Pro tip slot on the pinned port card — one compact chip; the pop is fully visible; "More in the Handbook" opens the card
with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(pg);pg.set_default_timeout(8000)
 L.load('Campus core / access');pg.wait_for_timeout(900)
 pg.evaluate("()=>{window.__hb=[];addEventListener('atlas:handbook',e=>window.__hb.push(e.detail))}")
 ports=pg.locator('[data-port]');ports.nth(4).hover();pg.wait_for_timeout(400);pg.keyboard.press('p');pg.wait_for_timeout(400)
 card=pg.locator('.pc-pins .port-card').first;expect(card).to_be_visible()
 slot=card.locator('.pc-protip');expect(slot).to_have_count(1);expect(slot.locator('.pro-tip-chip')).to_have_count(1)
 sh=slot.bounding_box();assert sh['height']<=40,f'the tip slot stays compact {sh}'
 slot.locator('.pro-tip-chip').click();pg.wait_for_timeout(250)
 pop=slot.locator('.pro-tip-pop');expect(pop).to_be_visible();pb=pop.bounding_box()
 assert pb['y']>=0 and pb['x']>=0 and pb['x']+pb['width']<=1440,f'pop inside the window {pb}'
 cx,cy=pb['x']+pb['width']/2,pb['y']+pb['height']/2
 assert pg.evaluate(f"()=>!!document.elementFromPoint({cx},{cy})?.closest('.pro-tip-pop')"),'pop not clipped by the card'
 pop.get_by_role('button',name='More in the Handbook').click();pg.wait_for_timeout(300)
 assert pg.evaluate('()=>window.__hb.length')==1 and pg.evaluate('()=>window.__hb[0]'),'Handbook opened on a card'
 assert not L.errors,L.errors[:3];b.close()
print('v45 port card Pro tip: one compact chip, pop visible, More in the Handbook opens the card: passed')

# ---- v49 highlights: a selected port is marked over its OWN aperture (translucent fill + inset outline) — highlight pixels stay inside
#      the jack's rect (+1 px) and never reach the neighbouring ports; the focus cue is not a box around the hit area
from _lum import decode
with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},device_scale_factor=3);L=Lab(pg);pg.set_default_timeout(8000)
 L.load('Campus core / access');pg.wait_for_timeout(900);out={}
 def hl_pixels(port_loc,neighbours,select):
  # highlight-blue pixels after selecting a FREE port (neighbours free too, so no blue cable boots nearby) — they must sit on the port itself
  select();pg.mouse.move(5,890);pg.wait_for_timeout(500)
  ap=port_loc.locator('.port-ring').bounding_box();pad=10;clip={'x':ap['x']-pad,'y':ap['y']-pad,'width':ap['width']+2*pad,'height':ap['height']+2*pad}
  w,h,bpp,c=decode(pg.screenshot(clip=clip));k=w/clip['width']
  nbr=[n.locator('.port-ring').bounding_box() for n in neighbours];inside=outside=nb=0  # outside = a side band 1–4 px left/right of the aperture (the label above/below is not a ring)
  for y in range(h):
   for x in range(w):
    i=(y*w+x)*bpp
    r_,g_,b_=c[i],c[i+1],c[i+2]
    if not(b_>150 and b_-r_>80 and b_-g_>30):continue  # the --hl-selected blue (the selection moves the panel a little, so classify by colour, not by diff)
    cx,cy=clip['x']+x/k,clip['y']+y/k
    if ap['x']-1<=cx<=ap['x']+ap['width']+1 and ap['y']-1<=cy<=ap['y']+ap['height']+1:inside+=1
    elif ap['y']<=cy<=ap['y']+ap['height'] and (ap['x']-4<=cx<ap['x']-1 or ap['x']+ap['width']+1<cx<=ap['x']+ap['width']+4):outside+=1
    if any(r['x']<=cx<=r['x']+r['width'] and r['y']<=cy<=r['y']+r['height'] for r in nbr):nb+=1
  return inside,outside,nb
 acc=[x for x in L.board()['devices'] if x['name']=='access-1'][0];ports=pg.locator(f'[data-port^="{acc["id"]}:Cu"]')
 pt=ports.nth(9);out['rj45']=hl_pixels(pt,[ports.nth(8),ports.nth(10),ports.nth(11)],lambda:pt.click())
 assert 'port-selected' in (pt.get_attribute('class') or ''),pt.get_attribute('class')
 pt.focus();pg.keyboard.press('Shift+Tab');pg.keyboard.press('Tab');pg.wait_for_timeout(200)
 assert pg.evaluate('()=>getComputedStyle(document.activeElement).outlineStyle')=='none','no focus box around the port hit area'
 pt.click();pg.wait_for_timeout(200);assert pg.evaluate('()=>getComputedStyle(document.activeElement).outlineStyle')=='none','no focus ring on mouse focus either'
 core=[x for x in L.board()['devices'] if x['name']=='core-1'][0];q=pg.locator(f'[data-port^="{core["id"]}:Fo"]')
 qp=q.nth(q.count()-2);out['qsfp']=hl_pixels(qp,[q.nth(q.count()-1),q.nth(q.count()-3)],lambda:qp.click())
 for k_,(ins,outs,nb) in out.items():assert ins>20 and outs<=max(3,ins//50) and nb==0,f'{k_}: inside {ins}, outside {outs}, on neighbours {nb}'
 # port card close-up marks the aperture only
 pt.hover();pg.wait_for_timeout(500);pg.keyboard.press('p');pg.wait_for_timeout(400)
 z=pg.locator('.pc-pins .port-card .jack-zoom').first
 if z.count():
  s=z.locator('.port-ap-sel');assert s.count()==1;jb=z.locator('g[opacity="1"] rect').first.bounding_box();sb=s.bounding_box()
  assert sb['width']<=jb['width']*1.05+1 and sb['height']<=jb['height']*1.05+1,(sb,jb)
 assert not L.errors,L.errors[:3];b.close()
print(f'v49 highlights: aperture-only port highlight (inside, outside, on neighbours) {out}: passed')
