"""Power cords in the 2D rack rear view (v33): a tray click racks a server and two 0U PDUs (A left, B right);
pointerdown on a PSU inlet starts a cord carry (never a device drag) with the PDU's fitting outlets lit; releasing on
an outlet plugs PSU 1 → PDU A and PSU 2 → PDU B; releasing on a PDU body picks its nearest free outlet; Esc puts a
carried cord back; the device never moves; the live guide never says "Open rear view" while already in the rear view."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');L=Lab(page);page.set_default_timeout(8000)
 page.get_by_role('button',name='Data Center',exact=True).first.click();page.wait_for_timeout(900)
 page.get_by_role('button',name='+ Rack',exact=True).click();page.wait_for_timeout(400)
 s=page.get_by_label('Search equipment')
 for q in ['AP8868','AP8868','R760']:s.fill(q);page.wait_for_timeout(250);page.locator('.dtray-tile').first.click();page.wait_for_timeout(450)
 bd=L.board();devs={d['name']:d for d in bd['devices']}
 srv=next(d for n,d in devs.items() if n.startswith('R760'));pa=next(d for n,d in devs.items() if n.startswith('PDU A'));pb=next(d for n,d in devs.items() if n.startswith('PDU B'))
 assert srv['rack'] and pa['zeroU']['side']=='left' and pb['zeroU']['side']=='right',(srv,pa,pb)
 page.get_by_role('button',name='Rear view',exact=True).click();page.wait_for_timeout(700)
 assert 'Open rear view' not in page.locator('main.builder').inner_text()
 def c(sel):
  bb=page.locator(sel).first.bounding_box();return bb['x']+bb['width']/2,bb['y']+bb['height']/2
 def carry(src,dst,steps=12):
  x,y=c(src);page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+3,y+3);page.mouse.move(x+8,y+8)
  tx,ty=c(dst) if isinstance(dst,str) else dst
  for i in range(1,steps+1):page.mouse.move(x+(tx-x)*i/steps,y+(ty-y)*i/steps)
  return tx,ty
 pos0=(srv['x'],srv['y'],srv['unit'])
 # PSU 1 → an outlet on PDU A (legal outlets light up while carrying)
 carry(f'[data-service-port="{srv["id"]}:Pwr1"]',f'[data-service-port^="{pa["id"]}:Out"]')
 assert page.locator(f'[data-service-port^="{pa["id"]}:"].svc-ok').count()>0
 assert page.locator('.cord-carry').count()==1
 page.mouse.up();page.wait_for_timeout(400);expect(L.status).to_contain_text('Corded')
 # Esc cancels a carry without plugging
 carry(f'[data-service-port="{srv["id"]}:Pwr2"]',f'[data-service-port^="{pb["id"]}:Out"]');page.keyboard.press('Escape');page.mouse.up();page.wait_for_timeout(300)
 assert len(L.board().get('serviceCables',[]))==1
 # PSU 2 → released on PDU B's body: nearest free outlet
 bb=page.locator(f'[data-device="{pb["id"]}"] .faceplate').first.bounding_box()
 carry(f'[data-service-port="{srv["id"]}:Pwr2"]',(bb['x']+bb['width']/2,bb['y']+bb['height']*.3));page.mouse.up();page.wait_for_timeout(400)
 bd=L.board();sc=bd.get('serviceCables',[])
 ends={(c2['a']['device'],c2['a']['port'],c2['b']['device']) for c2 in sc}|{(c2['b']['device'],c2['b']['port'],c2['a']['device']) for c2 in sc}
 assert (srv['id'],'Pwr1',pa['id']) in ends and (srv['id'],'Pwr2',pb['id']) in ends,sc
 s2=next(d for d in bd['devices'] if d['id']==srv['id']);assert (s2['x'],s2['y'],s2['unit'])==pos0,'the server moved during a cord drag'
 assert not L.errors,L.errors
 print('cords: PSU1→PDU A, PSU2→PDU B (nearest outlet), Esc cancels, device stays put — ok')
 b.close()
