import re
"""Offline Chromium QA for the Network Builder workflow and its shared rack state."""
from pathlib import Path
import json
import sys
import os,re
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
URL=Path(os.environ.get('ATLAS_HTML',ROOT/'network-atlas-uplink-pilot.html')).resolve().as_uri()+'#network'  # ATLAS_HTML: a private build
ART=Path(os.environ.get('ATLAS_QA_DIR',str(ROOT)))
ART.mkdir(exist_ok=True,parents=True)


def dev_click(page,loc):
 bb=loc.bounding_box();page.mouse.click(bb['x']+bb['width']/2,bb['y']+bb['height']*.66)

def run(page):
 page.set_default_timeout(7000)
 errors,requests=[],[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.on('request',lambda r:requests.append(r.url))
 page.add_init_script('delete window.showSaveFilePicker')  # no native Save dialog in a headless browser: the app then downloads the file
 page.goto(URL+'#network')
 def button(name): return page.get_by_role('button',name=name,exact=True)
 def click(name):
  # v31: the tools panel starts closed and closes again on reload; hiding an already-hidden panel is a no-op
  if name=='Hide tools' and not button(name).count():return
  if name=='Show tools' and not button(name).count():  # v85: the 01–04 steps open it
   n=page.get_by_role('navigation',name='Workflow steps');(n.locator('[aria-current=step]') if n.locator('[aria-current=step]').count() else n.get_by_role('button')).first.click();return
  # v31: map actions (Fit map, Tidy layout, Assistant…) fold into the rail's 'More map tools'; open it when needed
  if not button(name).count() and button('More map tools').count() and button('More map tools').get_attribute('aria-expanded')=='false':button('More map tools').click()
  button(name).last.click()
 def step(name): page.get_by_role('navigation',name='Build steps').get_by_role('button',name=name).click()
 def select(label,value): page.get_by_label(label,exact=True).select_option(value)
 def snap(): return page.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1"))')
 def port(dev,slot):return page.locator(f'[data-port="{dev}:{slot}"]')
 def summary(name):  # open a section (v51: sections may already be open when the panel has room)
  sm=page.locator('summary').filter(has_text=name).first
  if not sm.evaluate('e=>e.parentElement.open'): sm.click()
 status=page.locator('.builder .hud-status[role=status]')  # the status line (port cards have their own role=status headline)
 # v31: the map opens canvas-first (tools panel closed); these flows drive the workflow panel, so open it like a learner would
 expect(page.get_by_role('complementary',name='Build workflow')).to_have_count(0)
 if not button('Hide tools').count():click('Show tools')
 expect(page.locator('main.builder')).to_be_visible()
 return button,click,step,select,snap,port,summary,status,errors,requests


TB_JS="""()=>{const t=document.querySelector('.sel-toolbar');if(!t)return null;const a=t.getBoundingClientRect();
 const ov=b=>a.left<b.right-1&&a.right>b.left+1&&a.top<b.bottom-1&&a.bottom>b.top+1,bad=[];
 for(const g of document.querySelectorAll('[data-device]')){const lbl=g.querySelector(':scope > [role=button]')?.getAttribute('aria-label')||'';
  const fp=g.querySelector(':scope > [role=button] .faceplate, :scope > [role=button] .far-face');if(fp&&ov(fp.getBoundingClientRect()))bad.push('device '+lbl);
  const nm=g.querySelector(':scope > .dev-name');if(nm&&g.querySelector(':scope > [role=button][aria-pressed=true]')&&ov(nm.getBoundingClientRect()))bad.push('own name '+lbl);}
 for(const s of ['.bottom-dock','.guide-host','.guide-rail','.tool-rail','.device-tray']){const e=document.querySelector(s),r=e?.getBoundingClientRect();if(r&&r.width&&ov(r))bad.push(s);}
 const m=document.querySelector('.map-stage').getBoundingClientRect();if(a.left<m.left-1||a.right>m.right+1||a.top<m.top-1||a.bottom>m.bottom+1)bad.push(`outside the map (toolbar ${[a.left,a.top,a.right,a.bottom].map(Math.round)} map ${[m.left,m.top,m.right,m.bottom].map(Math.round)})`);return bad;}"""

def toolbar_clear(browser):
 """v34.1: with the bottom dock open, the selection quick-toolbar never covers the selected device (box or name), any
 other device, the dock, the guide rail, the tool rail or the tray — on two labs at 1440×900 and 1280×720."""
 sys.path.insert(0,str(Path(__file__).resolve().parent))
 from _legacy import Lab
 for vw,vh in [(1440,900),(1280,720)]:
  for lab in ['Inter-VLAN routing','Campus core / access']:
   page=browser.new_page(viewport={'width':vw,'height':vh},reduced_motion='reduce');L=Lab(page);page.set_default_timeout(8000)
   L.load(lab);page.wait_for_timeout(1200);L.menu('View','Bottom dock');expect(page.locator('.bottom-dock')).to_be_visible();page.wait_for_timeout(300)
   checked=0
   for d in L.board()['devices']:
    # Escape below closes the panels, and the map refits: read positions once it stands still (three equal reads)
    page.wait_for_function("""()=>{const s=document.querySelector('svg.builder-diagram'),m=document.querySelector('.map-stage').getBoundingClientRect(),k=s.getAttribute('viewBox')+m.width+m.height+s.classList.contains('cam-live');window.__still=window.__lastK===k&&!s.classList.contains('cam-live')?(window.__still||0)+1:0;window.__lastK=k;return window.__still>=3}""",polling=120,timeout=20000)
    btn=page.get_by_role('button',name=f"Select {d['name']}",exact=True)
    if not btn.count():continue
    bb=btn.first.bounding_box()
    if not bb or bb['width']<4:continue
    page.mouse.click(bb['x']+4,bb['y']+bb['height']/2);page.wait_for_timeout(250)
    # the inspector opening resizes the map; let the toolbar settle (two equal reads) before judging its place
    prev=None
    for _ in range(12):
     cur=page.evaluate("(()=>{const t=document.querySelector('.sel-toolbar'),m=document.querySelector('.map-stage');if(!t||!m)return null;const a=t.getBoundingClientRect(),b=m.getBoundingClientRect();return [a.x,a.y,a.width,b.width,b.height].map(Math.round).join(',')})()")
     if cur==prev:break
     prev=cur;page.wait_for_timeout(300)
    # v77: the map refits 0.33 s after the Configure panel opens beside the dock (a double-click must still land): judge the toolbar where it comes to rest
    page.wait_for_timeout(450);bad=page.evaluate(TB_JS)
    for _ in range(4):
     if bad==[]:break
     page.wait_for_timeout(250);bad=page.evaluate(TB_JS)
    if bad==[]:page.wait_for_timeout(250);bad=page.evaluate(TB_JS)  # and it stays there
    if bad is None:continue
    assert not bad,f"{vw}x{vh} {lab}: toolbar for {d['name']} overlaps {bad}"
    checked+=1;page.keyboard.press('Escape')
   assert checked>=4,f'{vw}x{vh} {lab}: only {checked} selections showed a toolbar'
   assert not L.errors,L.errors
   page.close()

def practice(page):
 button,click,step,select,snap,port,summary,status,errors,requests=run(page)
 expect(page.get_by_text('Add your first device')).to_be_visible()
 expect(page.get_by_role('navigation',name='Build steps').get_by_role('button')).to_have_count(4)
 expect(page.get_by_role('toolbar',name='Equipment palette')).to_be_visible()
 expect(page.locator('.hover-palette')).to_have_count(0)
 click('Start wiring practice')
 assert len(snap()['devices'])==4 and snap()['cables']==[]
 expect(button('Create direct link')).to_be_disabled()
 port('practice-workstation','Cu1').click()
 expect(port('practice-access','Cu1')).to_have_class('diagram-port port-copper port-match')
 port('practice-access','Fo1').click()
 expect(page.locator('.workflow-error')).to_contain_text('do not mate',ignore_case=True)
 expect(button('Create direct link')).to_be_disabled()
 port('practice-access','Cu1').click()
 expect(page.get_by_label('Cable type')).to_have_value('cat6-ethernet')
 select('Cable type','cat6a-ethernet')
 click('Create direct link')
 assert snap()['cables'][0]['type']=='cat6a-ethernet'
 assert snap()['cables'][0]['b']=={'device':'practice-access','port':'Cu1'}
 # Used jacks are not suggested or overwritten.
 port('practice-workstation','Cu1').click()
 expect(status).to_contain_text('already connected')
 expect(button('Create direct link')).to_be_disabled()
 click('Use this port pair')
 expect(page.get_by_label('A port',exact=True)).to_have_value('Fo1')
 expect(page.get_by_label('Cable type')).to_have_value('om4-lc-lc')
 opts=page.get_by_label('Cable type').locator('option').evaluate_all('o=>o.map(x=>x.value)'); assert 'om4-lc-lc' in opts and set(opts)<={'om3-lc-lc','om4-lc-lc','om5-lc-lc','os2-lc-lc','os2-armored-osp','sfp28-dac'}, opts  # empty SFP cages: the fibre/DAC a tech can seat a transceiver for (OM4 + SR is the default pick)
 page.screenshot(path=str(ART/'atlas-v12-wire.png'))
 click('Create direct link')
 click('Use this port pair')
 expect(page.get_by_label('B port',exact=True)).to_have_value('Cu2')
 click('Create direct link')
 records=snap()['cables']
 assert len(records)==3 and records[2]['b']['port']=='Cu2'
 expect(page.locator('g.direct-link')).to_have_count(3)
 # Compare rendered path endpoints against the hit-test pin centers in screen coordinates.
 aligned=page.locator('g.direct-link').evaluate_all('''links => links.every(link => {
  const p=link.querySelector('.cable-route'), m=p.getScreenCTM();
  const a=p.getPointAtLength(0).matrixTransform(m), b=p.getPointAtLength(p.getTotalLength()).matrixTransform(m);
  const end=k=>{const r=document.querySelector(`[data-port="${link.dataset[k]}"] .port-ring`),bb=r.getBBox(),pt=r.ownerSVGElement.createSVGPoint();pt.x=bb.x+bb.width/2;pt.y=bb.y+bb.height/2;return pt.matrixTransform(r.getScreenCTM());};
  const ea=end('endA'),eb=end('endB');
  return Math.hypot(a.x-ea.x,a.y-ea.y)<0.5&&Math.hypot(b.x-eb.x,b.y-eb.y)<0.5;
 })''')
 assert aligned
 page.locator('g.direct-link').first.press('Enter')
 expect(page.get_by_role('heading',name='Inspect a direct link')).to_be_visible()
 expect(page.locator('.inspect-result')).to_contain_text('Cat6A Ethernet')
 expect(page.locator('.inspect-result')).to_contain_text('USB-C Ethernet adapter')
 step('Verify')
 click('Layer 2 (frame path)');click('Check Layer 2 path')
 expect(status).to_contain_text('Path blocked')
 expect(page.get_by_role('list',name='Frame path')).to_contain_text('VLAN 20')
 step('Connect')
 click('Continue to Configure')
 expect(page.get_by_label('Selected device')).to_have_value('practice-access')
 expect(page.get_by_label('Configure port')).to_have_value('Cu1')
 page.screenshot(path=str(ART/'atlas-v12-configure.png'))
 click('Apply access VLAN 20')
 click('Open next port')
 click('Set trunk · allow 20')
 click('Open next port')
 click('Apply access VLAN 20')
 click('Open next port')
 click('Set trunk · allow 20')
 click('Continue to Verify')
 click('Layer 2 (frame path)');click('Check Layer 2 path')
 expect(status).to_contain_text('VLAN 20: modeled Layer 2 path through 3 cables')
 expect(page.locator('.verified-cable')).to_have_count(3)
 expect(page.get_by_role('list',name='Frame path')).to_contain_text('802.1Q VLAN 20')
 page.screenshot(path=str(ART/'atlas-v12-verify.png'))
 # When a physical change invalidates evidence the path no longer appears verified.
 port('practice-distribution','Fo1').press('Enter')
 click('Disable port')
 expect(page.locator('.map-card-status')).to_contain_text('administratively down')
 expect(page.locator('.verified-cable')).to_have_count(0)
 click('Enable port');page.keyboard.press('Escape')
 select('Workspace view','3d')
 expect(page.locator('.network-webgl canvas')).to_be_visible()
 assert page.locator('.network-webgl canvas').evaluate('e => !!e.getContext("webgl2")')
 select('Workspace view','2d')
 click('Hide tools')
 expect(page.get_by_role('complementary',name='Build workflow')).to_have_count(0)
 click('Show tools')
 page.reload()
 assert [c['type'] for c in snap()['cables']]==[c['type'] for c in records]
 expect(page.locator('g.direct-link')).to_have_count(3)
 assert not errors,errors
 assert not [r for r in requests if r.startswith(('https:','http:'))],requests


def free_build(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 # v31 (E-4): one add path — the device tray (search + tiles); the dock's duplicate type/model form is gone
 for q,tile in [('Precision','Add Precision 5680 Laptop'),('C9300','Add Catalyst C9300-48P'),('R760','Add PowerEdge R760 (2U)')]:
  page.get_by_label('Search equipment').fill(q);click(tile)
 page.get_by_label('Search equipment').fill('')
 w,s,z=[d['id'] for d in snap()['devices']]
 original=snap()['devices'][0]['x']
 nm={d['id']:d['name'] for d in snap()['devices']}  # tray devices take model-based hostnames (e.g. PC-1, C9300-48P-1)
 page.get_by_role('button',name=f'Select {nm[w]}',exact=True).press('ArrowRight')
 assert snap()['devices'][0]['x']==original+10
 step('Connect')
 for a,p,b,q in [(w,'Cu1',s,'Cu1'),(s,'Fo1',z,'Fo1')]:
  select('A device',a);select('A port',p);select('B device',b);select('B port',q);click('Create direct link')
 step('Verify');select('Source',w);select('Destination',z);click('Layer 2 (frame path)');click('Check Layer 2 path')
 expect(status).to_contain_text('through 2 cables')
 click('Data Center');step('Add');summary('Add a rack')
 page.get_by_label('Rack name').fill('Rack West');click('Add rack');r=snap()['racks'][0]['id']
 summary('Device details')
 select('Selected device',s);select('Rack',r);page.get_by_label('Starting rack unit').fill('12');click('Apply rack placement')
 expect(status).to_contain_text('Mounted')
 select('Selected device',z);select('Rack',r);page.get_by_label('Starting rack unit').fill('12');click('Apply rack placement')
 expect(status).to_contain_text('overlap')
 page.get_by_label('Starting rack unit').fill('6');click('Apply rack placement')
 assert next(d for d in snap()['devices'] if d['id']==z)['unit']==6
 expect(page.locator(f'[data-device="{z}"] .dev-name')).to_contain_text(nm[z])
 select('Workspace view','3d');expect(page.locator('.rack-webgl canvas')).to_be_visible()
 assert page.locator('.rack-webgl canvas').evaluate('e => !!e.getContext("webgl2")')
 summary('More tools');summary('Sample, save and import')
 with_file=page.get_by_label('Open layout JSON')
 with_file.set_input_files({'name':'invalid.json','mimeType':'application/json','buffer':b'{"version":99}'})
 expect(page.get_by_text('Unsupported layout version 99',exact=False).first).to_be_visible()
 with page.expect_download() as item:click('Download layout')
 snapshot=item.value.path().read_bytes();assert len(json.loads(snapshot)['board']['cables'])==2
 with_file.set_input_files({'name':'layout.json','mimeType':'application/json','buffer':snapshot});click('Apply imported layout')
 assert len(snap()['devices'])==3
 assert not errors,errors


def dac_link(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 page.get_by_label('Search equipment').fill('R760');click('Add PowerEdge R760 (2U)');click('Add PowerEdge R760 (2U)');page.get_by_label('Search equipment').fill('')
 a,b=[d['id'] for d in snap()['devices']]
 step('Configure')
 for device in (a,b):
  select('Selected device',device);select('Configure port','Fo1');select('Port optic','DAC')
 step('Connect')
 port(a,'Fo1').click();port(b,'Fo1').click()
 expect(page.get_by_label('Cable type')).to_have_value('sfp28-dac')
 expect(page.get_by_label('Cable type').locator('option')).to_have_count(1)
 click('Create direct link')
 assert snap()['cables'][0]['type']=='sfp28-dac'
 expect(page.locator('.cable-route.cable-dac')).to_be_visible()
 page.locator('g.direct-link').first.press('Enter')
 expect(page.locator('.inspect-result')).to_contain_text('SFP28 passive DAC twinax · Carrier up')
 port(a,'Fo1').press('Enter');select('Card port optic','SR')
 expect(page.locator('.map-card-status')).to_contain_text('Select DAC at both ends')
 page.reload()
 assert snap()['cables'][0]['type']=='sfp28-dac'
 expect(page.locator('.cable-route.cable-dac.down-cable')).to_be_visible()
 assert not errors,errors


def direct_build(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 svg=page.locator('svg.builder-diagram').bounding_box()
 def drop(name,x,y):
  page.get_by_label('Search equipment').fill(name[4:])
  tile=page.get_by_role('button',name=name,exact=True).bounding_box()
  page.mouse.move(tile['x']+tile['width']/2,tile['y']+tile['height']/2);page.mouse.down()
  page.mouse.move(svg['x']+x,svg['y']+y,steps=8)
  expect(page.locator('.palette-ghost')).to_be_visible()
  page.mouse.up()
 drop('Add Catalyst C9300-48P',560,250);drop('Add Precision 5680 Laptop',330,380)
 sw,ws=[d['id'] for d in snap()['devices']];nm={d['id']:d['name'] for d in snap()['devices']}
 assert nm[sw]=='C9300-48P-1' and nm[ws]=='PC-1',nm  # model-based hostnames
 assert abs(snap()['devices'][0]['x']-snap()['devices'][1]['x'])>150
 def drag_cable(a,b):
  s1=port(*a).locator('.port-hit').bounding_box();s2=port(*b).locator('.port-hit').bounding_box()
  page.mouse.move(s1['x']+s1['width']/2,s1['y']+s1['height']/2);page.mouse.down()
  page.mouse.move(s2['x']+s2['width']/2,s2['y']+s2['height']/2-25,steps=6)
  return s2
 s2=drag_cable((ws,'Cu1'),(sw,'Fo1'))
 expect(page.locator('.wire-rubber')).to_be_visible()
 expect(port(sw,'Cu1')).to_have_class('diagram-port port-copper port-match')
 page.mouse.move(s2['x']+s2['width']/2,s2['y']+s2['height']/2,steps=3);page.mouse.up()
 assert snap()['cables']==[];expect(status).to_contain_text('do not mate',ignore_case=True)
 s2=drag_cable((ws,'Cu1'),(sw,'Cu1'));page.mouse.move(s2['x']+s2['width']/2,s2['y']+s2['height']/2,steps=3);page.mouse.up()
 assert snap()['cables'][0]['type']=='cat6-ethernet'
 card=page.get_by_role('dialog',name='Port settings')
 expect(card).to_contain_text('Carrier up · Cat6 Ethernet');expect(card).to_contain_text('matches what this link needs')
 page.screenshot(path=str(ART/'atlas-v13-direct.png'))
 card.get_by_role('button',name=f'Back to {nm[sw]}').click()
 dev=page.get_by_role('dialog',name='Device settings');expect(dev).to_contain_text(f'Up → {nm[ws]}')
 dev.locator('.all-ports summary').click();dev.get_by_role('button',name='Te1/1/1',exact=True).click()
 page.get_by_role('dialog',name='Port settings').get_by_label('Card port optic').select_option('LR')
 assert snap()['devices'][0]['optics']['Fo1']=='LR'
 page.keyboard.press('Escape');expect(page.get_by_role('dialog')).to_have_count(0)
 port(sw,'Cu1').click();page.get_by_role('button',name='Unplug cable').click();assert snap()['cables']==[]
 # a device drag must not open a card; a plain click does
 body=page.get_by_role('button',name=f'Select {nm[ws]}',exact=True).bounding_box()
 page.mouse.move(body['x']+body['width']/2,body['y']+body['height']/2);page.mouse.down();page.mouse.move(body['x']+body['width']/2+60,body['y']+body['height']/2+40,steps=5);page.mouse.up()
 expect(page.get_by_role('dialog')).to_have_count(0)
 page.get_by_label('Search equipment').fill('C8300');page.get_by_role('button',name='Add Catalyst C8300-2N2S-4T2X',exact=True).click();page.get_by_label('Search equipment').fill('');assert len(snap()['devices'])==3
 assert not errors,errors


def datacenter(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Start wiring practice')
 for _ in range(2): click('Use this port pair');click('Create direct link')
 click('Data Center');click('Hide tools');click('+ Rack');click('Fit map')
 rack=snap()['racks'][0]
 # drag the staged access switch into the rack
 dev=page.locator('[data-device="practice-access"] [role=button]').first.bounding_box()
 frame=page.locator('.rack-bay').bounding_box()
 page.mouse.move(dev['x']+5,dev['y']+dev['height']/2);page.mouse.down()
 page.mouse.move(frame['x']+frame['width']*.1,frame['y']+frame['height']/rack['units']*.5,steps=10);page.mouse.up()  # middle of the top U (default rack is now 42U)
 acc=next(d for d in snap()['devices'] if d['id']=='practice-access')
 assert acc['rack']==rack['id'] and acc['unit']==rack['units'],acc
 expect(status).to_contain_text('Mounted Access switch')
 click('Auto-rack')
 placed={d['id']:(d['rack'],d['unit']) for d in snap()['devices']}
 assert placed['practice-distribution'][0]==rack['id'] and placed['practice-server'][0]==rack['id'] and placed['practice-workstation'][0]==''
 # same ports, cables and settings as the builder, configured inside the rack
 expect(page.locator('.dc-cables g.direct-link')).to_have_count(2)
 port('practice-access','Fo1').click()
 card=page.get_by_role('dialog',name='Port settings');expect(card).to_contain_text('Carrier up · OM4 multimode duplex')
 card.get_by_role('button',name='Set trunk · allow 20').click()
 assert next(d for d in snap()['devices'] if d['id']=='practice-access')['portProfiles']['Fo1'] in ({'mode':'trunk','allowed':[20]},{'mode':'trunk','allowed':'20'})
 page.keyboard.press('Escape')
 # a palette drop into an occupied slot is refused; into a free one it mounts
 page.get_by_label('Search equipment').fill('FPR-1140')
 tile=page.get_by_role('button',name='Add Secure Firewall FPR-1140',exact=True).bounding_box()
 page.mouse.move(tile['x']+20,tile['y']+20);page.mouse.down();page.mouse.move(frame['x']+frame['width']/2,frame['y']+frame['height']*.6,steps=8);page.mouse.up()
 fw=[d for d in snap()['devices'] if d['kind']=='firewall'][0];assert fw['rack']==rack['id'],fw
 page.screenshot(path=str(ART/'atlas-v14-datacenter.png'))
 click('Network Builder');expect(page.locator('g.direct-link')).to_have_count(2)
 assert not errors,errors


def three_d_ports(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Start wiring practice');click('Use this port pair');click('Create direct link')
 for view,scene in [('network','network'),('dc','rack')]:
  if view=='dc':
   click('Data Center');click('+ Rack');click('Auto-rack')
  select('Workspace view','3d');page.wait_for_function('() => window.__atlas3dPorts && window.__atlas3dPorts().some(p=>p.visible)',timeout=15000)
  target=next((p for p in page.evaluate('window.__atlas3dPorts()') if p['visible'] and p['device']=='practice-access' and p['port']=='Cu1'),None)
  if not target: target=next(p for p in page.evaluate('window.__atlas3dPorts()') if p['visible'])
  page.mouse.click(target['x'],target['y'])
  card=page.get_by_role('dialog',name='Port settings');expect(card).to_be_visible()
  page.screenshot(path=str(ART/f'atlas-v14-3d-{scene}.png'))
  if target['device']=='practice-access' and target['port']=='Cu1' and card.get_by_role('button',name='Apply access VLAN 20').count():
   card.get_by_role('button',name='Apply access VLAN 20').click()
   assert next(d for d in snap()['devices'] if d['id']=='practice-access')['portProfiles']['Cu1']=={'mode':'access','vlan':20}
  page.keyboard.press('Escape');expect(page.get_by_role('dialog')).to_have_count(0)
  select('Workspace view','2d')
 assert not errors,errors


def library(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 page.set_default_timeout(25000)  # 35 devices incl. 128-port chassis: software WebGL is slow
 click('Hide tools')
 cats=page.get_by_role('tablist',name='Device categories').get_by_role('tab');n=0
 for c in range(cats.count()):
  if cats.nth(c).get_attribute('aria-label') in ('Connections','Modules','Labs'):continue
  cats.nth(c).click();tiles=page.locator('.dtray-tile:not(.dtray-cable)')
  for i in range(tiles.count()):tiles.nth(i).click();n+=1
 assert n>=20,n
 # After more than 4 saves a second the next board change is saved 500 ms later (Builder auto-save), so wait for the last add to reach storage.
 try:page.wait_for_function(f'(JSON.parse(localStorage.getItem("network-atlas-builder-v1"))?.devices?.length||0)>={n}',timeout=3000)
 except Exception:pass  # the assertion below reports the real count
 devs=snap()['devices'];assert len(devs)==n,(len(devs),n,page.locator('.hud-status').last.inner_text(),sorted(d.get('modelKey') or d.get('reference') or '' for d in devs))
 assert len({(d['kind'],d.get('modelKey') or d.get('reference')) for d in devs})==n
 expect(page.locator('[data-device]')).to_have_count(n)
 # rendered gear never overlaps on the map
 boxes=page.locator('[data-device] > [role=button][aria-label^="Select "]').evaluate_all('els=>els.map(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,e.getAttribute("aria-label")]})')
 for a in range(len(boxes)):
  for b in range(a+1,len(boxes)):
   p,q=boxes[a],boxes[b];assert p[2]<=q[0]+1 or q[2]<=p[0]+1 or p[3]<=q[1]+1 or q[3]<=p[1]+1,(p,q,[(d['name'],d.get('modelKey'),d['x'],d['y']) for d in snap()['devices'] if d['name'] in (p[4][7:],q[4][7:])])
 click('Fit map');page.screenshot(path=str(ART/'atlas-v15-library.png'))
 # v32: big boards cull off-screen gear (a lightweight placeholder keeps its slot) and draw a far-LOD chassis
 # outline when the whole map is in view; every device is either drawn or a culled placeholder
 page.wait_for_timeout(600);expect(page.locator('[data-device]:has(.faceplate, .far-face), [data-device].culled')).to_have_count(n)
 assert page.locator('[data-device]:has(.faceplate, .far-face)').count()>=min(n,40)
 page.get_by_label('Search equipment').fill('25G');expect(page.locator('.dtray-tile:not(.dtray-cable)').first).to_be_visible();assert page.locator('.dtray-tile:not(.dtray-cable)').count()<n
 page.get_by_label('Search equipment').fill('')
 click('Data Center');click('+ Rack');click('+ Rack');click('Auto-rack')
 racked=[d for d in snap()['devices'] if d['rack']];assert len(racked)>=12,len(racked)
 assert all(d['kind'] not in ('ap','phone','workstation') for d in racked)
 click('Fit map');page.screenshot(path=str(ART/'atlas-v15-racks.png'))
 select('Workspace view','3d');page.wait_for_function('() => window.__atlas3dPorts && window.__atlas3dPorts().length>0',timeout=90000)
 click('Network Builder');select('Workspace view','3d');page.wait_for_function('() => window.__atlas3dPorts && window.__atlas3dPorts().length>0',timeout=90000)
 page.wait_for_timeout(500);page.screenshot(path=str(ART/'atlas-v15-3d.png'))
 sockets={(p['device'],p['port']) for p in page.evaluate('window.__atlas3dPorts()') if p['scene']=='network'}
 for d in snap()['devices']:
  if d['kind']=='power' or d.get('modelKey') in ('mpo-2u-adapter','hcm-1u','hcm-2u','vcm-6in','vcm-10in','blank-1u-toolless','blank-2u-toolless','shelf-1u-cantilever'):continue  # passive: no simulated ports
  assert any(dev==d['id'] for dev,_ in sockets),(d['kind'],d.get('modelKey'))
  if d['kind']=='patch':assert any(dev==d['id'] for dev,_ in sockets)
 assert not errors,errors


def arrange_and_inspect(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Start wiring practice')
 for _ in range(3): click('Use this port pair');click('Create direct link')
 click('Hide tools');expect(page.get_by_role('complementary',name='Build workflow')).to_have_count(0)
 # inspector docks beside the map (never on top of it) and goes away again
 port('practice-access','Cu1').click()
 ins=page.get_by_role('dialog',name='Port settings');expect(ins).to_be_visible()
 m=page.locator('svg.builder-diagram').bounding_box();b=ins.bounding_box();assert b['x']>=m['x']+m['width']-1,(m,b)
 page.locator('.dock-inspector').get_by_role('tab',name='CLI').click()
 cli=page.get_by_role('region',name='Device CLI');expect(cli).to_be_visible()
 box=cli.locator('.live-cli-form input');box.fill('show interfaces status');box.press('Enter')
 expect(cli.locator('.live-cli-log')).to_contain_text('Gi1/0/1')
 page.screenshot(path=str(ART/'atlas-v16-cli.png'))
 click('Close inspector');expect(page.get_by_role('complementary',name='Build workflow')).to_have_count(0)
 # tidy layout: rows by role, no overlaps, undo restores
 before={d['id']:(d['x'],d['y']) for d in snap()['devices']}
 click('Tidy layout');page.wait_for_timeout(700)
 after={d['id']:(d['x'],d['y']) for d in snap()['devices']}
 assert after['practice-distribution'][1]<after['practice-access'][1]<after['practice-workstation'][1],after
 assert after['practice-server'][1]<after['practice-workstation'][1]
 page.screenshot(path=str(ART/'atlas-v16-tidy.png'))
 click('Undo layout');assert {d['id']:(d['x'],d['y']) for d in snap()['devices']}==before
 click('Tidy layout');page.wait_for_timeout(700)
 # dragging shows alignment guides and snaps
 body=page.get_by_role('button',name='Select Workstation',exact=True).bounding_box()
 page.mouse.move(body['x']+body['width']/2,body['y']+body['height']/2);page.mouse.down()
 acc=page.get_by_role('button',name='Select Access switch',exact=True).bounding_box()
 page.mouse.move(acc['x']+acc['width']/2+3,body['y']+body['height']/2-6,steps=8)
 expect(page.locator('.snap-guide').first).to_be_attached();page.mouse.up()
 d={x['id']:x for x in snap()['devices']};assert d['practice-workstation']['x']==d['practice-access']['x'],(d['practice-workstation']['x'],d['practice-access']['x'])
 # shift-click multi-select then align tops
 for name in ['Select Access switch','Select Application server']:
  bb=page.get_by_role('button',name=name,exact=True).bounding_box();page.keyboard.down('Shift');page.mouse.click(bb['x']+8,bb['y']+bb['height']/2);page.keyboard.up('Shift')  # chassis edge: faceplates now put jacks near x+30
 expect(page.get_by_role('toolbar',name='Arrange selection')).to_contain_text('3 selected')
 click('Align tops');page.wait_for_timeout(600)
 d={x['id']:x for x in snap()['devices']};a,sv=d['practice-access'],d['practice-server']
 assert abs((a['y']-22)-(sv['y']-44))<=1,(a['y'],sv['y'])
 # group drag moves both
 bb=page.get_by_role('button',name='Select Access switch',exact=True).bounding_box()
 page.mouse.move(bb['x']+30,bb['y']+bb['height']/2);page.mouse.down();page.mouse.move(bb['x']+30,bb['y']+bb['height']/2+60,steps=6);page.mouse.up()
 d2={x['id']:x for x in snap()['devices']};assert d2['practice-access']['y']>a['y'] and d2['practice-server']['y']>sv['y']
 page.keyboard.press('Escape');expect(page.get_by_role('toolbar',name='Arrange selection')).to_have_count(0)
 # Data Center: live slot preview, green when free and red when taken
 click('Data Center');click('+ Rack');click('Auto-rack');click('Fit map')
 frame=page.locator('.rack-bay').bounding_box()
 dev=page.locator('[data-device="practice-access"] [role=button]').first.bounding_box()
 page.mouse.move(dev['x']+5,dev['y']+dev['height']/2);page.mouse.down()
 page.mouse.move(frame['x']+frame['width']*.1,frame['y']+frame['height']*.8,steps=10)
 expect(page.locator('.slot-preview:not(.blocked)')).to_be_visible();page.screenshot(path=str(ART/'atlas-v16-slot.png'))
 srv=page.locator('[data-device="practice-server"] [role=button]').first.bounding_box()
 page.mouse.move(frame['x']+frame['width']*.1,srv['y']+4,steps=6)
 expect(page.locator('.slot-preview.blocked')).to_contain_text('overlap');page.mouse.up()
 assert not errors,errors


def guide_and_tray(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Hide tools')
 guide=page.get_by_role('region',name='Live guide')
 # One guidance surface at a time (coach mark > teaching message > Live guide): dismiss the others before reading the Live guide.
 def only_guide():
  for name in ('Got it','Close explanation'):
   bt=page.get_by_role('button',name=name,exact=True)
   for i in range(bt.count()):
    if bt.nth(i).is_visible():bt.nth(i).click()
  return guide
 # v46 calm mode: on an empty map the centre empty state is the one guide (the floating card would repeat it)
 expect(page.locator('.empty-workbench-html')).to_contain_text('Add your first device')
 page.get_by_label('Search equipment').fill('C9300');click('Add Catalyst C9300-48P')
 page.get_by_label('Search equipment').fill('Precision');click('Add Precision 5680 Laptop');page.get_by_label('Search equipment').fill('')
 sw,ws=[d['id'] for d in snap()['devices']];nm={d['id']:d['name'] for d in snap()['devices']};click('Tidy layout');page.wait_for_timeout(600)
 expect(only_guide()).to_contain_text("isn't connected")
 # hover shows a read-only status summary; it disappears on leave
 body=page.get_by_role('button',name=f'Select {nm[sw]}',exact=True).bounding_box()
 page.mouse.move(body['x']+8,body['y']+body['height']/2)
 tip=page.get_by_role('tooltip');expect(tip).to_contain_text('Cisco Catalyst C9300-48P');expect(tip).to_contain_text('Links');expect(tip).to_contain_text('Click to configure')
 page.mouse.move(5,5);expect(tip).to_have_count(0)
 # drag a Cat6 from the cable tray onto the workstation, then click the switch port
 page.get_by_role('tab',name='Connections').click()
 tile=page.get_by_role('button',name='Cable Cat6 Ethernet',exact=True).bounding_box();dst=port(ws,'Cu1').locator('.port-hit').bounding_box()
 page.mouse.move(tile['x']+20,tile['y']+15);page.mouse.down();page.mouse.move(dst['x']+dst['width']/2,dst['y']+dst['height']/2,steps=10)
 expect(page.locator('.cable-ghost')).to_be_visible()
 page.mouse.up();expect(only_guide()).to_contain_text('Holding Cat6 Ethernet from')
 port(sw,'Cu1').click()
 c=snap()['cables'];assert len(c)==1 and c[0]['type']=='cat6-ethernet',c
 # put the workstation in VLAN 20 from its port card, then open the switch port
 port(ws,'Cu1').click();vl=page.get_by_label('Device VLAN');vl.fill('20');vl.press('Tab')
 assert next(d for d in snap()['devices'] if d['id']==ws)['vlan']==20
 port(sw,'Cu1').click()
 # the inspector opens on the switch port; its Next step card suggests the VLAN fix with the exact commands
 ns=page.get_by_label('Suggested next step');expect(ns).to_contain_text('VLAN 20')
 expect(ns.get_by_role('button',name='Do it in the CLI').first).to_have_attribute('title',re.compile('switchport access vlan 20'))
 ns.get_by_role('button',name='Do it in the CLI').first.click()
 cli=page.get_by_role('region',name='Device CLI');expect(cli.locator('.live-cli-log')).to_contain_text('switchport access vlan')
 sp=next(d for d in snap()['devices'] if d['id']==sw)['portProfiles']['Cu1'];ws_v=next(d for d in snap()['devices'] if d['id']==ws)['vlan'];assert sp=={'mode':'access','vlan':ws_v},sp
 page.screenshot(path=str(ART/'atlas-v17-cli.png'))
 # clicking a device shows a setup checklist with one-click fixes
 page.wait_for_timeout(1500)  # let the queued CLI lines finish typing (they re-open the console)
 page.get_by_role('tab',name='Physical').click();page.wait_for_timeout(200);page.keyboard.press('Escape')
 b2=page.get_by_role('button',name=f'Select {nm[sw]}',exact=True).bounding_box();page.mouse.click(b2['x']+8,b2['y']+b2['height']/2)
 page.wait_for_timeout(300)
 if not page.get_by_role('region',name='Setup checklist').is_visible():
  if not page.get_by_role('tab',name='Physical').count():page.locator('.sel-toolbar button',has_text='Configure').first.click()  # v77: the CLI is at the bottom, the Configure panel is closed
  page.get_by_role('tab',name='Physical').click();page.wait_for_timeout(300)
 chk=page.get_by_role('region',name='Setup checklist')
 try: expect(chk).to_contain_text(f'Set up {nm[sw]}')
 except Exception:
  page.screenshot(path='/tmp/atlas/qa/fail-guide.png');raise
 nxt=next(d for d in snap()['devices'] if d['id']==sw);assert nxt['power']
 page.get_by_role('dialog',name='Device settings').get_by_role('button',name='Power off').click()
 expect(chk.get_by_role('button',name='Power on')).to_be_visible();page.screenshot(path=str(ART/'atlas-v17-setup.png'))
 chk.get_by_role('button',name='Power on').click();assert next(d for d in snap()['devices'] if d['id']==sw)['power']
 page.keyboard.press('Escape')
 # click-click an OS2 fiber between two switches: LR optics are seated automatically
 page.get_by_label('Search equipment').fill('C9300');click('Add Catalyst C9300-48P');page.get_by_label('Search equipment').fill('')
 sw2=snap()['devices'][-1]['id'];click('Fit map');page.wait_for_timeout(400)
 click('Cable OS2 single-mode duplex');port(sw,'Cu2').click();expect(status).to_contain_text('is a copper RJ-45 jack');
 page.keyboard.press('Escape');click('Cable OS2 single-mode duplex')
 port(sw,'Fo1').click();port(sw2,'Fo1').click()
 c=[x for x in snap()['cables'] if x['type']=='os2-lc-lc'];assert len(c)==1
 d={x['id']:x for x in snap()['devices']};assert d[sw]['optics']['Fo1']=='LR' and d[sw2]['optics']['Fo1']=='LR'
 expect(status).to_contain_text('Seated LR optic')
 # 3D: hover summary and the guide stay available
 select('Workspace view','3d');page.wait_for_function('() => window.__atlas3dPorts && window.__atlas3dPorts().some(p=>p.visible)',timeout=20000)
 expect(only_guide().or_(page.locator('.guide-pill')).or_(page.get_by_label('Suggested next step')).first).to_be_visible()
 t3=next(p for p in page.evaluate('window.__atlas3dPorts()') if p['visible'])
 page.mouse.move(t3['x'],t3['y']-6);page.mouse.move(t3['x']+2,t3['y']-8)
 page.wait_for_timeout(300);page.screenshot(path=str(ART/'atlas-v17-3d.png'))
 page.mouse.click(t3['x'],t3['y']);expect(only_guide().or_(page.get_by_label('Suggested next step')).first).to_be_visible()
 assert not errors,errors


def deep_ports(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Start wiring practice')
 for _ in range(3): click('Use this port pair');click('Create direct link')
 click('Hide tools');click('Tidy layout');page.wait_for_timeout(600)
 # port numbers are hidden at overview zoom and appear when zoomed to a device
 expect(page.locator('[data-device="practice-access"] .fp-portno')).to_have_count(0)
 dev_click(page,page.locator('[data-device="practice-access"] [role=button]').first)
 page.keyboard.press('Alt+f');page.wait_for_timeout(500)
 assert page.locator('[data-device="practice-access"] .fp-portno').count()>=56
 # v33: faceplate micro-text renders only once it would be ≥ 8 px on screen — zoom in further to read the legends
 for _ in range(6):
  if page.locator('[data-device="practice-access"] .fp-legend').first.is_visible():break
  click('Zoom in');page.wait_for_timeout(250)
 expect(page.locator('[data-device="practice-access"] .fp-legend').first).to_be_visible()
 page.screenshot(path=str(ART/'atlas-v18-zoom.png'))
 # hovering a port shows live telemetry
 click('Fit map');page.wait_for_timeout(500)  # that close up, the uplinks are off the edge of the map
 port('practice-access','Fo1').hover()
 tip=page.locator('.port-card.pc-tip');expect(tip).to_contain_text('TenGigabitEthernet1/1/1');expect(tip).to_contain_text('10 Gb/s');expect(tip).to_contain_text('Rx')  # v40 PortCard: status line + DOM bars
 page.screenshot(path=str(ART/'atlas-v18-porttip.png'))
 # clicking it opens the deep dive: link, optics with DOM meters, traffic, neighbors
 port('practice-access','Fo1').click()
 deep=page.get_by_role('region',name='Port details');expect(deep).to_contain_text('10 Gb/s · full-duplex')
 deep.get_by_role('tab',name='Optics').click();expect(deep).to_contain_text('850 nm');expect(deep).to_contain_text('SFP-10G-SR')
 deep.get_by_role('tab',name='Counters').click();expect(deep).to_contain_text('Distribution switch');expect(deep.locator('.pc-macs tbody tr').first).to_be_visible()
 page.screenshot(path=str(ART/'atlas-v18-deep.png'))
 expect(deep).to_contain_text('Packets')
 # unplugging the far optic turns DOM into loss of signal
 d=next(x for x in snap()['devices'] if x['id']=='practice-distribution')
 page.evaluate("""()=>{const k='network-atlas-builder-v1',b=JSON.parse(localStorage.getItem(k));b.devices.find(d=>d.id==='practice-distribution').optics={Fo1:'LR'};localStorage.setItem(k,JSON.stringify(b));}""")
 page.reload();click('Hide tools');port('practice-access','Fo1').click()
 deep=page.get_by_role('region',name='Port details');deep.get_by_role('tab',name='Optics').click();expect(deep).to_contain_text('Loss of signal')
 # CLI detail commands
 page.locator('.dock-inspector').get_by_role('tab',name='CLI').click();cli=page.get_by_role('region',name='Device CLI')
 box=cli.locator('.live-cli-form input')
 for c,want in [('show interfaces Gi1/0/1','GigabitEthernet1/0/1 is up'),('show interfaces Te1/1/1 transceiver detail','High Alarm'),('show mac address-table','Mac Address Table'),('show power inline','Available')]:
  box.fill(c);box.press('Enter');expect(cli.locator('.live-cli-log')).to_contain_text(want)
 page.keyboard.press('Escape')
 # device health matrix in the device card
 page.get_by_role('button',name='Select Access switch',exact=True).click(position={'x':40,'y':20})
 page.get_by_role('tab',name='Physical',exact=True).click()  # the panel stays on the tab the learner was using
 h=page.get_by_role('region',name='Device health');expect(h).to_contain_text('up');expect(h.locator('.dh-jack')).to_have_count(58)  # C9300 front: 52 sim ports + console + mgmt + 2 USB (v30)
 h.locator('.dh-jack.sim').first.click();expect(page.get_by_role('region',name='Port details')).to_be_visible()
 page.keyboard.press('Escape')
 # command palette jumps to any port
 page.keyboard.press('Control+k');pal=page.get_by_role('dialog',name='Command palette');expect(pal).to_be_visible()
 pal.get_by_label('Search commands').fill('server lom 1');page.keyboard.press('Enter')
 expect(page.get_by_role('dialog',name='Port settings')).to_contain_text('eno1')  # v38: LOM port 1 = eno1 (faceplate = CLI)
 page.screenshot(path=str(ART/'atlas-v18-palette-result.png'))
 page.keyboard.press('Control+k');pal.get_by_label('Search commands').fill('tidy');expect(pal.get_by_role('option').first).to_contain_text('Tidy layout');page.keyboard.press('Escape');expect(pal).to_have_count(0)
 page.keyboard.press('?');expect(page.get_by_role('dialog',name='Keyboard shortcuts')).to_be_visible();page.keyboard.press('?')
 assert not errors,errors


def pt_workflow(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Hide tools')
 page.get_by_role('menubar',name='Builder menu').get_by_role('menuitem',name='Labs',exact=True).click();page.get_by_role('menuitem',name='Load lab',exact=True).click();page.get_by_role('menuitem',name='Inter-VLAN routing',exact=True).click();page.wait_for_timeout(900)
 ids={d['name']:d['id'] for d in snap()['devices']}
 # Send test ping in realtime: first try may lose a packet to router ARP; second succeeds
 page.keyboard.press('Alt+p')
 for _ in range(2):
  dev_click(page,page.locator(f'[data-device="{ids["PC1"]}"] [role=button]').first);dev_click(page,page.locator(f'[data-device="{ids["PC2"]}"] [role=button]').first)
 expect(status).to_contain_text('Successful')
 # simulation mode steps through frames with OSI details
 page.get_by_role('button',name='Simulation',exact=True).click()
 dev_click(page,page.locator(f'[data-device="{ids["PC1"]}"] [role=button]').first);dev_click(page,page.locator(f'[data-device="{ids["PC2"]}"] [role=button]').first)
 sim=page.get_by_role('region',name='Simulation panel');expect(sim.locator('.sim-events tbody tr').first).to_be_visible()
 sim.get_by_role('button',name='Pause').click() if sim.get_by_role('button',name='Pause').count() else None
 sim.locator('.sim-events tbody tr button').first.click()
 det=page.get_by_role('dialog',name='PDU information');expect(det).to_contain_text('Layer');page.screenshot(path=str(ART/'atlas-v19-sim.png'));det.get_by_role('button',name='Close PDU information').click()
 page.get_by_role('button',name='Realtime',exact=True).click();page.keyboard.press('Alt+v')
 # Desktop: Windows command prompt on PC1
 dev_click(page,page.locator(f'[data-device="{ids["PC1"]}"] [role=button]').first)
 page.get_by_role('tab',name='Desktop').click();page.get_by_role('tab',name='Command Prompt').click()
 cmd=page.locator('.desktop-tab').get_by_label('Command prompt input');cmd.fill('ipconfig');cmd.press('Enter');cmd.fill('ping 10.0.20.12');cmd.press('Enter')
 log=page.locator('.desktop-tab').get_by_role('log',name='Command output');expect(log).to_contain_text('10.0.10.11');expect(log).to_contain_text('Reply from 10.0.20.12')
 page.screenshot(path=str(ART/'atlas-v19-desktop.png'))
 # Config tab on the switch: add a VLAN, see the IOS equivalent
 page.keyboard.press('Escape')
 dev_click(page,page.locator(f'[data-device="{ids["SW1"]}"] [role=button]').first);page.get_by_role('tab',name='Config').click()
 cfg=page.get_by_role('region',name='Device configuration');cfg.get_by_role('button',name='VLAN database').click()
 cfg.get_by_label('VLAN number').fill('30') if cfg.get_by_label('VLAN number').count() else cfg.locator('input').first.fill('30')
 cfg.get_by_role('button',name='Add',exact=True).click();expect(cfg.get_by_label('Equivalent IOS commands')).to_contain_text('vlan 30')
 assert '30' in next(d for d in snap()['devices'] if d['id']==ids['SW1'])['net']['vlans']
 # CLI sees it
 page.locator('.dock-inspector').get_by_role('tab',name='CLI').click();cli=page.get_by_role('region',name='Device CLI');box=cli.locator('.live-cli-form input')
 box.fill('show vlan brief');box.press('Enter')
 for _ in range(6):  # page through --More-- like a user (Space), as on a real console
  if '--More--' not in (cli.locator('.live-cli-form label').inner_text() or ''):break
  box.press(' ');page.wait_for_timeout(50)
 expect(cli.locator('.live-cli-log')).to_contain_text('VLAN0030')
 page.keyboard.press('Escape')
 # Inspect tool shows ARP/MAC tables learned from the pings
 page.keyboard.press('Alt+i');dev_click(page,page.locator(f'[data-device="{ids["SW1"]}"] [role=button]').first)
 ins=page.get_by_role('dialog',name=re.compile('Inspect'));expect(ins).to_contain_text('MAC table');expect(ins.locator('td.mono').first).to_be_visible()
 page.keyboard.press('Alt+v')
 # OCP pod: SONiC CLI on a rack switch
 page.get_by_role('menubar',name='Builder menu').get_by_role('menuitem',name='Labs',exact=True).click();page.get_by_role('menuitem',name='Load lab',exact=True).click();page.get_by_role('menuitem',name='OCP 4-plane Clos pod',exact=True).click();page.wait_for_timeout(900)
 rsw=next(d for d in snap()['devices'] if d['name'].startswith('rsw001'))
 dev_click(page,page.locator(f'[data-device="{rsw["id"]}"] [role=button]').first);page.locator('.dock-inspector').get_by_role('tab',name='CLI').click()
 cli=page.get_by_role('region',name='Device CLI');box=cli.locator('.live-cli-form input');box.fill('show interfaces status');box.press('Enter')
 expect(cli.locator('.live-cli-log')).to_contain_text('Ethernet0');page.screenshot(path=str(ART/'atlas-v19-sonic.png'))
 assert not errors,errors


def exercises_flow(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 page.get_by_role('navigation',name='Lab workspaces').get_by_role('button',name='Learn ▾').click();page.get_by_role('menuitem',name='Guided exercises').click()
 cat=page.get_by_role('region',name='Guided exercise catalog');expect(cat).to_be_visible()
 assert cat.locator('.ex-card').count()>=16
 cat.get_by_role('button',name='Open VLANs and access ports in Network Builder').click()
 panel=page.get_by_role('dialog',name='Exercise panel');expect(panel).to_contain_text('VLANs and access ports')
 expect(panel.locator('.lg-progress')).to_contain_text('0%')
 page.get_by_role('button',name='Hide tools').click() if page.get_by_role('button',name='Hide tools').count() else None
 panel.get_by_role('button',name='Show answer').click();panel.get_by_role('button',name='Run it').first.click()
 expect(panel.locator('.lg-tasks li.ok')).to_have_count(1,timeout=8000)
 page.keyboard.press('Escape')
 page.screenshot(path=str(ART/'atlas-v20-exercise.png'))
 panel.get_by_role('button',name='Minimize exercise panel').click();expect(page.get_by_role('button',name='Open exercise panel')).to_contain_text('%')
 page.get_by_role('button',name='Open exercise panel').click()
 panel.get_by_role('button',name='All exercises').click();expect(panel.locator('.lg-catalog li').first).to_be_visible()
 assert not errors,errors


def menus_and_context(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Start wiring practice')
 for _ in range(3): click('Use this port pair');click('Create direct link')
 click('Hide tools')
 bar=page.get_by_role('menubar',name='Builder menu')
 for m in ['File','Edit','View','Insert','Simulate','Analyze','Labs','Help']: expect(bar.get_by_role('menuitem',name=m,exact=True)).to_be_visible()
 # every rail tool is also in the top menu (v34 IA: pointer modes in Edit, note in Insert, ping in Simulate, analysis in Analyze)
 for menu,items in [('Edit',['Select / move','Pan','Delete tool']),('Insert',['Place note']),('Simulate',['Send test ping','Complex PDU…']),('Analyze',['Inspect tables','Traffic generator','Health check'])]:
  bar.get_by_role('menuitem',name=menu,exact=True).click()
  for t in items: expect(page.get_by_role('menuitem',name=t)).to_be_visible()
  page.keyboard.press('Escape')
 bar.get_by_role('menuitem',name='Analyze',exact=True).click()
 page.get_by_role('menuitem',name='Traffic generator').click();expect(page.get_by_role('dialog',name='Traffic generator')).to_be_visible();page.get_by_role('button',name='Close traffic generator').click()
 # Insert > Device > Switches > model adds a device
 n=len(snap()['devices']);bar.get_by_role('menuitem',name='Insert',exact=True).click();page.get_by_role('menuitem',name='Device').click();page.get_by_role('menuitem',name='Switches').click();page.get_by_role('menuitem',name='Cisco Catalyst C9200L-24P-4X').click()
 assert len(snap()['devices'])==n+1
 # right-click a device: duplicate
 dev=page.locator('[data-device="practice-access"] [role=button]').first.bounding_box()
 page.mouse.click(dev['x']+20,dev['y']+dev['height']*.85,button='right')
 cm=page.get_by_role('dialog',name='Access switch actions');expect(cm).to_be_visible();cm.get_by_role('menuitem',name='Duplicate').click()
 assert any(d['name']=='Access switch copy' for d in snap()['devices'])
 # right-click a cabled port: explain the connection
 pb=port('practice-access','Fo1').bounding_box();page.mouse.click(pb['x']+pb['width']/2,pb['y']+pb['height']/2,button='right')
 page.get_by_role('menuitem',name='Explain this port & connection').click()
 ex=page.get_by_role('dialog',name='Connection explainer');expect(ex).to_contain_text('Why it')
 expect(ex.locator('svg.connector-art')).to_be_visible();ex.get_by_role('tab',name='Module').click();expect(ex).to_contain_text('850')
 page.screenshot(path=str(ART/'atlas-v21-explain.png'));ex.get_by_role('button',name='Close connection explainer').click()
 # right-click the cable: explain the cable
 cab=page.locator('g.direct-link').first;cb=cab.locator('path.cable-route').bounding_box()
 page.mouse.move(5,5);cab.dispatch_event('contextmenu',{'clientX':cb['x']+cb['width']/2,'clientY':cb['y']+cb['height']/2,'button':2})
 page.get_by_role('menuitem',name='Explain this cable').click();expect(page.get_by_role('dialog',name='Connection explainer')).to_contain_text('Why it')
 page.get_by_role('button',name='Close connection explainer').click()
 # hover pop-ups disappear after a couple of seconds (the light's own explainer stays: it has a button to reach)
 tips=page.locator('[role=tooltip]:not(.led-tip),.port-card.pc-tip')
 pb=port('practice-access','Cu5').bounding_box();page.mouse.move(pb['x']+pb['width']/2,pb['y']+pb['height']/2)
 expect(tips.first).to_be_visible();page.wait_for_timeout(2900);expect(tips).to_have_count(0)
 assert not errors,errors


def colors_and_3d_exercise(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 page.set_default_timeout(30000)
 click('Start wiring practice')
 for _ in range(3): click('Use this port pair');click('Create direct link')
 click('Hide tools')
 # every device has a role badge; cables follow the colour mode and a legend explains them
 assert page.locator('.schematic-device .role-badge').count()==4
 page.get_by_role('button',name='Show cable color legend').click()  # v31: the legend is a pill until opened
 leg=page.get_by_role('group',name='Cable color legend');expect(leg).to_contain_text('OM4 multimode (aqua')
 col=page.locator('g.direct-link path.cable-route').first.evaluate('e=>getComputedStyle(e).stroke')
 page.get_by_label('Color cables by').select_option('status');expect(leg).to_contain_text('Link up')
 assert page.locator('g.direct-link path.cable-route').first.evaluate('e=>getComputedStyle(e).stroke')!=col
 # exercise: focus ring + ghost in 2D, camera focus in 3D
 page.get_by_role('navigation',name='Lab workspaces').get_by_role('button',name='Learn ▾').click();page.get_by_role('menuitem',name='Guided exercises').click()
 page.locator('.ex-card').filter(has_text='Optics 101').first.click()
 expect(page.locator('.ghost-cable')).to_be_visible();expect(page.locator('.ex-focus')).to_be_visible()
 page.get_by_role('dialog',name='Exercise panel').get_by_role('button',name='Show in 3D').first.click()
 page.wait_for_function('() => window.__atlas3dFocus && window.__atlas3dFocus() && window.__atlas3dFocus().visible')
 f=page.evaluate('window.__atlas3dFocus()');assert f['device']=='sw1',f
 page.wait_for_timeout(1500);page.screenshot(path=str(ART/'atlas-v22-ex3d.png'))
 assert not errors,errors


def assistant_health(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Hide tools')
 page.get_by_role('menubar',name='Builder menu').get_by_role('menuitem',name='Labs',exact=True).click();page.get_by_role('menuitem',name='Load lab',exact=True).click();page.get_by_role('menuitem',name='Inter-VLAN routing',exact=True).click();page.wait_for_timeout(800)
 # break it: shut the router uplink, then let the health check find and fix it
 r=next(d for d in snap()['devices'] if d['kind']=='router')
 page.evaluate("""id=>{const k='network-atlas-builder-v1',b=JSON.parse(localStorage.getItem(k));const d=b.devices.find(x=>x.id===id);d.disabled=['Cu1'];localStorage.setItem(k,JSON.stringify(b));}""",r['id']);page.reload()
 page.get_by_role('button',name='Hide tools').click() if page.get_by_role('button',name='Hide tools').count() else None;page.mouse.click(700,500);page.keyboard.press('Alt+k');a=page.get_by_role('region',name='Check my setup');expect(a.locator('.health-head')).to_be_visible()
 expect(a.locator('.findings li.sev-err').first).to_be_visible()
 a.locator('.findings li.sev-err .f-head').first.click();a.locator('.f-body .primary').first.click()
 # v36: the fix is applied by the engine worker (async, a few ms): wait for the board to change
 for _ in range(40):
  if 'Cu1' not in next(d for d in snap()['devices'] if d['id']==r['id'])['disabled']:break
  page.wait_for_timeout(100)
 assert 'Cu1' not in next(d for d in snap()['devices'] if d['id']==r['id'])['disabled']
 page.screenshot(path=str(ART/'atlas-v23-health.png'))
 page.keyboard.press('Alt+l');a=page.get_by_role('dialog',name='Assistant');a.get_by_role('tab',name='My skills').click();expect(a.locator('.sk-recs li').first).to_be_visible()
 assert not errors,errors


def anatomy_osi_export(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 page.set_default_timeout(30000)
 click('Hide tools')
 page.get_by_role('menubar',name='Builder menu').get_by_role('menuitem',name='Labs',exact=True).click();page.get_by_role('menuitem',name='Load lab',exact=True).click();page.get_by_role('menuitem',name='Inter-VLAN routing',exact=True).click();page.wait_for_timeout(800)
 sw=next(d for d in snap()['devices'] if d['kind']=='switch')
 bb=page.locator(f'[data-device="{sw['id']}"] [role=button]').first.bounding_box();page.mouse.click(bb['x']+6,bb['y']+bb['height']/2)
 an=page.get_by_label('Device anatomy');expect(an).to_be_visible()
 an.get_by_role('button',name='Beacon',exact=True).click();assert next(d for d in snap()['devices'] if d['id']==sw['id']).get('hw',{}).get('beacon')
 an.get_by_role('button',name='Enlarge').click();page.locator('.an-stage.big .an-hot').first.click();expect(page.locator('.an-big-detail')).to_be_visible()
 page.screenshot(path=str(ART/'atlas-v24-anatomy.png'));page.get_by_role('button',name='Close large view').click()
 # OSI lens for PC1 -> PC2 over ICMP shows all seven layers
 page.keyboard.press('Escape')
 if page.get_by_role('button',name='More map tools').get_attribute('aria-expanded')=='false':page.get_by_role('button',name='More map tools').click()  # v31 folded rail
 page.get_by_role('button',name='OSI layers').first.click()
 osi=page.get_by_role('dialog',name='OSI layers');expect(osi.locator('.osi-row')).to_have_count(7)
 page.screenshot(path=str(ART/'atlas-v24-osi.png'));osi.get_by_role('button',name='Close OSI layers').click()
 # design export: project name flows into BOM/export tabs
 page.keyboard.press('Control+e');dl=page.get_by_role('dialog',name='Project details & export')
 dl.locator('label:has-text("Company") input').fill('Acme Corp');dl.locator('label:has-text("Site") input').click()
 assert snap().get('project',{}).get('company')=='Acme Corp'
 dl.get_by_role('tab',name='Bill of materials').click();expect(dl.locator('table tbody tr').first).to_be_visible()
 page.screenshot(path=str(ART/'atlas-v24-bom.png'))
 dl.get_by_role('tab',name='Export').click()
 with page.expect_download() as dlw: dl.get_by_role('button',name='Download design pack (.zip)').click()
 assert dlw.value.suggested_filename.startswith('acme-corp'),dlw.value.suggested_filename
 page.get_by_role('button',name='Close project export').click()
 assert not errors,errors


def configuring(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 page.set_default_timeout(30000)
 click('Hide tools')
 page.get_by_role('menubar',name='Builder menu').get_by_role('menuitem',name='Labs',exact=True).click();page.get_by_role('menuitem',name='Load lab',exact=True).click();page.get_by_role('menuitem',name='Inter-VLAN routing',exact=True).click();page.wait_for_timeout(800)
 dv=snap()['devices'];sw=next(d for d in dv if d['kind']=='switch');r=next(d for d in dv if d['kind']=='router')
 # Shift-click several ports -> bulk panel -> commands run in the CLI and land on the board
 ps=page.locator(f'[data-port^="{sw['id']}:"]');ps.nth(4).click()
 for i in (5,6,7): ps.nth(i).click(modifiers=['Shift'])
 bp=page.get_by_label('Configure selected ports');expect(bp.locator('header strong')).to_have_text('4 ports selected')
 bp.locator('label:has-text("Mode") select').select_option('access');bp.locator('label:has-text("Access VLAN") input').fill('20')
 bp.get_by_role('button',name='Apply to 4 ports').click();page.wait_for_timeout(1500)
 prof=next(d for d in snap()['devices'] if d['id']==sw['id']).get('portProfiles',{})
 assert sum(1 for v in prof.values() if v.get('mode')=='access' and v.get('vlan')==20)>=4,prof
 # unsaved changes bar -> review diff -> save clears it
 expect(page.locator('.unsaved-bar')).to_be_visible();page.locator('.unsaved-bar').get_by_role('button',name='Review').click()
 dlg=page.get_by_role('dialog',name='Unsaved configuration changes');expect(dlg.locator('.diff-body .d-add').first).to_be_visible()
 dlg.get_by_role('button',name='Save to startup-config').click();page.wait_for_timeout(1500);expect(page.locator('.unsaved-bar')).to_have_count(0)
 # undo reverts the last board change and redo restores it
 page.mouse.click(300,650);before=snap();page.keyboard.press('Control+z');page.wait_for_timeout(300);assert snap()!=before;page.keyboard.press('Control+Shift+z');page.wait_for_timeout(300)
 # router port admin state from the Config tab (GUI) really toggles shutdown
 bb=page.locator(f'[data-device="{r['id']}"] [role=button]').first.bounding_box();page.mouse.click(bb['x']+6,bb['y']+bb['height']/2)
 page.locator('.inspector-bar').get_by_role('tab',name='Config').click();page.locator('button:has-text("All interfaces")').first.click()
 expect(page.locator('.if-grid tbody tr').first).to_be_visible();page.locator('.if-grid .if-link').first.click()
 cb=page.locator('.cfg-form label.cfg-check:has-text("Port status") input').first;was=cb.is_checked();cb.click();page.wait_for_timeout(300)
 rd=next(d for d in snap()['devices'] if d['id']==r['id']);assert (len(rd['disabled'])>0)==was,rd['disabled']
 # templates preview the exact commands
 page.get_by_role('button',name='Quick setup (templates)').click();page.locator('.tpl-card').first.click();expect(page.locator('.tpl-form .f-cli')).to_contain_text('configure terminal')
 page.screenshot(path=str(ART/'atlas-v25-configuring.png'))
 assert not errors,errors


def guidance(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 page.set_default_timeout(30000)
 click('Hide tools')
 page.get_by_role('menubar',name='Builder menu').get_by_role('menuitem',name='Labs',exact=True).click();page.get_by_role('menuitem',name='Load lab',exact=True).click();page.get_by_role('menuitem',name='Inter-VLAN routing',exact=True).click();page.wait_for_timeout(800)
 dv=snap()['devices'];pc=next(d for d in dv if d['kind'] in ('workstation','laptop'))
 # break PC1's gateway: the advisor badges it, the next-step card fixes it in one click
 page.evaluate("""id=>{const k='network-atlas-builder-v1',b=JSON.parse(localStorage.getItem(k));const d=b.devices.find(x=>x.id===id);d.net.host.gateway='';localStorage.setItem(k,JSON.stringify(b));}""",pc['id']);page.reload();page.mouse.click(300,885)
 if page.get_by_role('button',name='Hide tools').count(): click('Hide tools')
 expect(page.locator(f'[data-advice="{pc['id']}"]')).to_be_visible()
 page.locator(f'[data-advice="{pc['id']}"]').click()
 card=page.get_by_label('Suggested next step');expect(card).to_be_visible()
 expect(page.get_by_role('toolbar',name=f"{pc['name']} quick actions")).to_be_visible()
 card.get_by_role('button',name='Apply for me').first.click();page.wait_for_timeout(400)
 assert next(d for d in snap()['devices'] if d['id']==pc['id'])['net']['host'].get('gateway'),'gateway not set'
 # teaching moment explains the change; quick check opens a question
 tt=page.get_by_label('What just happened');expect(tt).to_be_visible()
 tt.get_by_role('button',name=re.compile('Quick check')).click();expect(tt.locator('.tt-choices button').first).to_be_visible()
 page.screenshot(path=str(ART/'atlas-v26-guidance.png'))
 # welcome back after reload offers to continue on the same device
 page.wait_for_timeout(1000);page.evaluate("()=>{const k='network-atlas-ui-v1',m=JSON.parse(localStorage.getItem(k));m.at-=600000;localStorage.setItem(k,JSON.stringify(m));}");page.reload();wb=page.get_by_role('dialog',name='Welcome back');expect(wb).to_be_visible()
 wb.get_by_role('button',name=re.compile('Continue on')).click();expect(page.locator('.dock-inspector')).to_be_visible()
 # guided tour from the Learn menu
 page.get_by_role('menubar',name='Builder menu').get_by_role('menuitem',name='Help',exact=True).click();page.get_by_role('menuitem',name='Take the guided tour').click()
 tour=page.get_by_role('dialog',name='Guided tour');expect(tour).to_be_visible();tour.get_by_role('button',name='Next').click();tour.get_by_role('button',name='Skip tour').click();expect(tour).to_have_count(0)
 assert not errors,errors


def mobile(page):
 button,click,step,select,snap,port,summary,status,errors,_=run(page)
 click('Start wiring practice');click('Use this port pair');click('Create direct link')
 step('Configure')
 select('Selected device','practice-access');select('Configure port','Cu1')
 click('Apply access VLAN 20')
 assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
 expect(page.locator('.builder-diagram')).to_be_in_viewport()
 page.screenshot(path=str(ART/'atlas-v12-mobile.png'))
 assert not errors,errors

ONLY=os.environ.get('ONLY','').split(',') if os.environ.get('ONLY') else []
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_EXECUTABLE'],args=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 if not ONLY or 'practice' in ONLY: practice(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'free_build' in ONLY: free_build(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'direct_build' in ONLY: direct_build(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'datacenter' in ONLY: datacenter(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'three_d_ports' in ONLY: three_d_ports(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'dac_link' in ONLY: dac_link(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'arrange_and_inspect' in ONLY: arrange_and_inspect(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'guide_and_tray' in ONLY: guide_and_tray(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'deep_ports' in ONLY: deep_ports(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'pt_workflow' in ONLY: pt_workflow(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'exercises_flow' in ONLY: exercises_flow(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'menus_and_context' in ONLY: menus_and_context(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'colors_and_3d_exercise' in ONLY: colors_and_3d_exercise(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'assistant_health' in ONLY: assistant_health(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'anatomy_osi_export' in ONLY: anatomy_osi_export(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce',accept_downloads=True))
 if not ONLY or 'configuring' in ONLY: configuring(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'guidance' in ONLY: guidance(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'library' in ONLY: library(b.new_page(viewport={'width':1440,'height':900},reduced_motion='reduce'))
 if not ONLY or 'toolbar_clear' in ONLY: toolbar_clear(b)
 if not ONLY or 'mobile' in ONLY: mobile(b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,reduced_motion='reduce'))
 b.close()
print('Offline builder: practice, mismatch/occupied ports, true 2D anchors, VLAN/access/trunk, racks/3D, import/export, persistence, mobile: passed')
