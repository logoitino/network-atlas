"""v41 port-card follow-ups (QA40f): the 360° view shows the port card beside the hovered socket (and its header no longer
overlaps), Esc closes the topmost pinned card wherever focus is (a second Esc closes the next), and a pinned PoE card is
capped to the canvas with a sticky header and actions, fully on screen at 1440×900. PA-3220 HSCI takes only a DAC."""
import sys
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
 pg.mouse.move(700,500);pg.mouse.click(700,880);pg.wait_for_timeout(200)  # focus away from the cards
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
 L.load('Campus core / access');pg.wait_for_timeout(900);L.select_device('access-1');pg.get_by_role('button',name='360°').first.click();pg.wait_for_timeout(2500)
 pts=[q for q in pg.evaluate('()=>window.__atlas360Ports?window.__atlas360Ports():[]') if q['visible']];assert len(pts)>10,f'360° sockets visible: {len(pts)}'
 q=pts[len(pts)//2];pg.mouse.move(q['x'],q['y']);pg.wait_for_timeout(600)
 tip=pg.locator('.port3d-layer .port-card');expect(tip).to_be_visible();tb=tip.bounding_box()
 assert not(tb['x']<q['x']<tb['x']+tb['width'] and tb['y']<q['y']<tb['y']+tb['height']),'the 360° port card covers its port'
 hdr=pg.locator('.chassis-header');t=hdr.locator('h2').bounding_box();btn=hdr.locator('.chassis-title-row>button').bounding_box();view=hdr.get_by_role('group',name='Hardware camera views').bounding_box()
 assert btn['height']<34 and t['x']+t['width']<=btn['x']+1 and btn['x']+btn['width']<=view['x']+1,f'360° header overlaps {t} {btn} {view}'
 assert not L.errors,L.errors[:3];b.close()

# ---- PA-3220 HSCI is SFP+ DAC only (no "takes Cat6" nudge)
import subprocess,json
out=subprocess.run(['node','--experimental-strip-types','-e',"""
import('./src/cli/common.ts').then(async()=>{const {make,blank}=await import('./src/board.ts');const {cablesForPort}=await import('./src/liveGuide.ts');
const d={...make('firewall',0),id:'x',modelKey:'pa-3220'};const b={...blank(),devices:[d]};console.log(JSON.stringify(cablesForPort(b,{device:'x',port:'Fo9'})));});"""],capture_output=True,text=True,cwd=str(Path(__file__).resolve().parent.parent))
types=json.loads(out.stdout.strip().splitlines()[-1]);assert types and all('dac' in t for t in types),types
print('v41 cards: Esc closes pinned cards (no focus, topmost first), pinned PoE card capped with sticky header/actions, 360° port card + header, PA-3220 HSCI DAC-only: passed')
