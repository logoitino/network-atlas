"""Logical Diagram parity: visible physical equipment, exact palette drop, smooth select/drag and shared cable tools."""
import json, subprocess
from playwright.sync_api import sync_playwright, expect
from _legacy import launch, Lab, ROOT

fixture=subprocess.check_output(['node','--experimental-strip-types','--input-type=module','-e',"import {opticsStarter,make,serializeBoard} from './src/board.ts';const b=opticsStarter();for(const kind of ['patch','power']){const d=make(kind,b.devices.length);b.devices.push({...d,id:'test-'+kind,name:'Diagram '+kind});}console.log(serializeBoard(b));"],cwd=ROOT,text=True)
with sync_playwright() as p:
 b=launch(p);pg=b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce');pg.set_default_timeout(12000)
 pg.add_init_script('if(!sessionStorage.seeded){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(fixture)+');sessionStorage.seeded="1";}')
 L=Lab(pg);pg.get_by_role('combobox',name='Workspace view').select_option('diagram');svg=pg.locator('svg.diagram-svg');expect(svg).to_be_visible()
 ids=set(svg.locator('[data-dev]').evaluate_all('es=>es.map(e=>e.dataset.dev)'));assert ids=={d['id'] for d in L.board()['devices']},ids
 for key in ('patch','power'):expect(svg.locator(f'[data-dev="test-{key}"] use')).to_be_visible()
 def xy(el):
  r=el.bounding_box();return r['x']+r['width']/2,r['y']+r['height']/2
 def coords(x,y):return svg.evaluate('(s,p)=>{const q=new DOMPoint(...p).matrixTransform(s.getScreenCTM().inverse());return [q.x,q.y]}',[x,y])
 # Use an actual palette drag, not a synthetic HTML5 drop. It commits once in logical coordinates, not hidden map coordinates.
 pg.get_by_label('Search equipment').fill('C9300')
 tile=pg.get_by_role('button',name='Add Catalyst C9300-48P',exact=False).first
 if not tile.count():tile=pg.locator('.dtray-tile').first
 expect(tile).to_be_visible();sx,sy=xy(tile);r=svg.bounding_box();dx,dy=r['x']+r['width']*.33,r['y']+r['height']*.37
 expect_pos=coords(dx,dy);pg.mouse.move(sx,sy);pg.mouse.down();pg.mouse.move(dx,dy,steps=10);pg.mouse.up();pg.wait_for_timeout(650)
 dev=L.board()['devices'][-1];actual=L.board()['diagramLayout'][dev['id']];assert abs(actual['x']-expect_pos[0])<12 and abs(actual['y']-expect_pos[1])<12,(actual,expect_pos)
 sym=svg.locator(f'[data-dev="{dev["id"]}"] use');x,y=xy(sym);expect_pos=coords(x+65,y+56)
 pg.mouse.move(x,y);pg.mouse.down();pg.mouse.move(x+65,y+56,steps=7);pg.mouse.up();pg.wait_for_timeout(650)
 moved=L.board()['diagramLayout'][dev['id']];assert abs(moved['x']-expect_pos[0])<18 and abs(moved['y']-expect_pos[1])<18,(moved,expect_pos)
 # Existing port pills and cables need to be real click targets (pointer capture used to consume port taps).
 pill=svg.locator('[data-pill]').filter(has=pg.locator('rect')).first
 expect(pill).to_be_visible();pill.click();expect(pg.get_by_role('dialog',name='Port settings')).to_be_visible();pg.keyboard.press('Escape')
 # Context and explicit per-port wiring are available without leaving Diagram.
 pg.keyboard.press('Escape');sym.click(button='right');expect(pg.get_by_role('menuitem',name='Configure…',exact=True)).to_be_visible();pg.keyboard.press('Escape')
 hits=svg.locator('[data-cable-id] line[stroke="transparent"]');assert hits.count()>0
 hit=hits.first; box=hit.evaluate('e=>{const p=new DOMPoint((+e.getAttribute("x1")+ +e.getAttribute("x2"))/2,(+e.getAttribute("y1")+ +e.getAttribute("y2"))/2).matrixTransform(e.getScreenCTM());return [p.x,p.y]}');pg.mouse.click(*box)
 expect(svg.locator('[data-cable-id][aria-pressed="true"]').first).to_be_attached()
 # Escape cancels in-progress movement, including release, without writing layout.
 pg.keyboard.press('Escape');x,y=xy(sym);pg.mouse.move(x,y);pg.mouse.down();pg.mouse.move(x-55,y+20,steps=4);pg.keyboard.press('Escape');pg.mouse.up();pg.wait_for_timeout(450)
 assert L.board()['diagramLayout'][dev['id']]==moved
 # Drag the same switch model into a clear spot, then wire the two new switches in Diagram.
 r=svg.bounding_box();sx,sy=xy(tile);dx,dy=r['x']+r['width']*.23,r['y']+r['height']*.72
 pg.mouse.move(sx,sy);pg.mouse.down();pg.mouse.move(dx,dy,steps=8);pg.mouse.up();pg.wait_for_timeout(650)
 bd=L.board();second=bd['devices'][-1];assert second['id']!=dev['id']
 pg.get_by_label('Search equipment').fill('Cat6');cab=pg.get_by_role('button',name='Cable Cat6',exact=False).first
 sx,sy=xy(cab);tx,ty=xy(sym);pg.mouse.move(sx,sy);pg.mouse.down();pg.mouse.move(tx,ty,steps=8);pg.mouse.up()
 first=pg.get_by_role('dialog',name=f'Choose a port on {dev["name"]}',exact=True)
 expect(first).to_be_visible()
 # v58 (PT parity batch 2): with a data cable in hand the Diagram uses the shared port chooser — best free port first
 expect(first.locator('.pc-best')).to_be_visible();first.locator('.pc-port.st-free').first.click()
 svg.locator(f'[data-dev="{second["id"]}"] use').click()
 dialog=pg.get_by_role('dialog',name=f'Choose a port on {second["name"]}',exact=True);expect(dialog.locator('.pc-prompt')).to_contain_text('finish the link');dialog.locator('.pc-best').click()
 pg.wait_for_timeout(700);new=L.board()['cables'];assert len(new)==len(bd['cables'])+1
 added=new[-1];assert {added['a']['device'],added['b']['device']}=={dev['id'],second['id']}
 # Explicit inspection is non-destructive even in Delete mode; a type swap keeps the cable identity.
 new_hit=svg.locator(f'[data-cable-id="{added["id"]}"] line[stroke="transparent"]')
 pg.keyboard.press('Alt+d')
 # A port pill can cover the geometric midpoint. Pick a visible SVG stroke coordinate as a user would.
 mid=new_hit.evaluate('e=>{const out=[];for(const t of [.5,.38,.62,.28,.72,.18,.82,.1,.9]){const a=k=>Number(e.getAttribute(k)),p=new DOMPoint(a("x1")+(a("x2")-a("x1"))*t,a("y1")+(a("y2")-a("y1"))*t).matrixTransform(e.getScreenCTM());if(document.elementFromPoint(p.x,p.y)===e)out.push([p.x,p.y])}return out}')
 assert mid,'New cable should have a reachable stroke'
 for q in mid:
  pg.mouse.click(*q,button='right');pg.wait_for_timeout(200)
  if pg.get_by_role('menuitem',name='Inspect link',exact=True).count():mid=q;break
  pg.keyboard.press('Escape')  # a port pill's own hit area reaches a few pixels past it
 pg.get_by_role('menuitem',name='Inspect link',exact=True).click();pg.wait_for_timeout(450)
 assert next(c for c in L.board()['cables'] if c['id']==added['id'])==added
 pg.keyboard.press('Escape');pg.keyboard.press('Alt+v');pg.mouse.click(*mid,button='right')
 swap=pg.get_by_role('menuitem',name='Change cable type',exact=True);swap.hover();pg.get_by_role('menuitem',name='Cat5e',exact=False).first.click();pg.wait_for_timeout(600)
 changed=next(c for c in L.board()['cables'] if c['id']==added['id']);assert changed['type']=='cat5e-ethernet' and all(changed.get(k)==added.get(k) for k in ('a','b','label','lengthM','createdAt')),changed
 pg.keyboard.press('Escape')
 # Diagram automation and camera tools never write the hidden physical coordinates.
 physical={d['id']:(d['x'],d['y']) for d in L.board()['devices']};before=svg.get_attribute('viewBox')
 svg.locator(f'[data-dev="{second["id"]}"] use').click(button='right');pg.get_by_role('menuitem',name='Zoom to device',exact=True).click();expect(svg).not_to_have_attribute('viewBox',before)
 pg.keyboard.press('Alt+0');pg.wait_for_timeout(250)
 blank=svg.evaluate('s=>{const r=s.getBoundingClientRect();for(let y=r.top+20;y<r.bottom-30;y+=24)for(let x=r.left+200;x<r.right-50;x+=24){const e=document.elementFromPoint(x,y);if(e?.closest("svg.diagram-svg")===s&&!e.closest("[data-dev],[data-pill],[data-link]"))return [x,y]}return null}')
 assert blank;pg.mouse.click(*blank,button='right');pg.get_by_role('menuitem',name='Tidy layout',exact=True).click();pg.wait_for_timeout(600)
 assert not L.board().get('diagramLayout') and physical=={d['id']:(d['x'],d['y']) for d in L.board()['devices']}
 assert not L.errors,L.errors
 b.close()
print('Diagram inventory, palette placement, move/cancel, ports, device context and cable highlight: passed')
