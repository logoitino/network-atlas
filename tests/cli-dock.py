"""v77 (Ian, Dec 27): "the cli is by default pinned down at the bottom and opened to cli when the user clicks on different network devices",
"make sure we're not removing functionality". A) first visit: a slim CLI bar across the whole window; B) a click opens that device's CLI there,
the map keeps the keyboard, the next click changes the device; C) tabs, sessions and half-typed lines are kept; D) a computer gets its Command
Prompt, shared with its Desktop tab; E) everything the side CLI has is in the tools (quick commands, ports, paste, device); F) a drag, a
double-click, Simulation mode and the switched-off setting do not open it; G) blank click and Esc go back to the bar, reload keeps it closed;
H) View ▸ CLI ▸ In the side panel is the old arrangement, whole; I) a phone keeps its full-screen CLI and has no bar."""
import json, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL as L_URL
from playwright.sync_api import sync_playwright, expect

DOCK = 'main.builder .bottom-dock'
def mode(pg): return pg.locator(DOCK).get_attribute('data-dock-mode')
def settle(pg, ms=900): pg.wait_for_timeout(ms); pg.wait_for_function("()=>!document.querySelector('.builder-diagram.cam-live')", timeout=20000)
def active(pg): return pg.locator('.cd-tab.on [role=tab]').inner_text()
def cli(pg): return pg.locator('#live-cli-input')
def body(pg, name, dbl=False):
    """press the device's own plate, not one of its ports (a port opens its settings)"""
    pt = pg.evaluate("""n=>{const g=document.querySelector(`svg.builder-diagram [aria-label="Select ${n}"]`),r=g.getBoundingClientRect();
      for(let y=r.top+2;y<r.bottom-2;y+=2)for(let x=r.left+3;x<r.right-3;x+=5){const e=document.elementFromPoint(x,y);if(e&&g.contains(e)&&!e.closest('[data-port],[data-service-port]'))return [x,y];}return null}""", name)
    assert pt, name
    (pg.mouse.dblclick if dbl else pg.mouse.click)(*pt); return pt

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg)
    # A) pinned, slim, edge to edge
    settle(pg)
    box = pg.locator(DOCK).bounding_box(); assert mode(pg) == 'minimized' and box['height'] < 48 and box['x'] == 0 and abs(box['width'] - 1440) < 2 and abs(box['y'] + box['height'] - 900) < 2, box
    expect(pg.locator(DOCK)).to_contain_text('Click a device to open its CLI')
    assert pg.locator(f'{DOCK} .bd-tabs [role=tab]').all_inner_texts()[0] == 'CLI'
    L.load('Campus core / access'); settle(pg, 1500); assert mode(pg) == 'minimized', 'loading a lab leaves the bar'
    # B) click → CLI, without taking the keyboard
    body(pg, 'access-1'); settle(pg, 1200)
    assert mode(pg) == 'docked' and active(pg) == 'access-1'; box = pg.locator(DOCK).bounding_box()
    assert box['x'] == 0 and abs(box['width'] - 1440) < 2 and 225 <= box['height'] <= 300, box
    assert not pg.evaluate("document.activeElement.matches('input,textarea')"), 'the map keeps the keyboard'
    assert pg.evaluate("""()=>{const m=document.querySelector('.map-stage').getBoundingClientRect();return [...document.querySelectorAll('svg.builder-diagram [data-device] > [role=button]')].every(e=>{const r=e.getBoundingClientRect();return r.top>=m.top-2&&r.bottom<=m.bottom+2})}"""), 'the map refits: every device is still in view'
    body(pg, 'core-1'); settle(pg, 700); assert active(pg) == 'core-1' and pg.locator('.cd-tab').count() == 1, 'a clicked device is a preview'
    expect(pg.locator(f'{DOCK} .bd-link .link-chip')).to_have_text('core-1')
    # Enter on the selected device types into its CLI
    pg.get_by_role('button', name='Select core-1', exact=True).focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    assert pg.evaluate("document.activeElement.id") == 'live-cli-input'
    pg.keyboard.type('enable'); pg.keyboard.press('Enter'); pg.keyboard.type('show vlan br')
    expect(pg.locator('.in-dock .live-cli-log')).to_contain_text('core-1#')
    # C) another device and back: session and draft kept
    body(pg, 'access-2'); settle(pg, 700); assert active(pg) == 'access-2' and pg.locator('.cd-tab').count() == 2; expect(cli(pg)).to_have_value('')
    assert not pg.evaluate("document.activeElement.matches('input,textarea')"), 'an earlier typed-in CLI does not hand the keyboard to the next device'
    pg.locator('.cd-tab [role=tab]').filter(has_text='core-1').click(); pg.wait_for_timeout(400); expect(cli(pg)).to_have_value('show vlan br'); expect(pg.locator('.live-cli-form label')).to_have_text('core-1#')
    # the Configure panel opens and closes beside it: a fitted map stays whole
    allin = "()=>{const m=document.querySelector('.map-stage').getBoundingClientRect();return [...document.querySelectorAll('svg.builder-diagram g.schematic-device > [role=button]')].every(e=>{const r=e.getBoundingClientRect();return r.top>=m.top-2&&r.bottom<=m.bottom+2&&r.left>=m.left-2&&r.right<=m.right+2})}"
    pg.locator('.sel-toolbar button', has_text='Configure').first.click(); settle(pg, 1200); assert pg.evaluate(allin), 'Configure open'
    pg.locator('.dock-inspector').get_by_role('button', name='Close inspector').click(); settle(pg, 1200); assert pg.evaluate(allin), 'Configure closed'
    # E) the tools
    tools = pg.locator('.cd-tools')
    tools.get_by_role('button', name='Quick commands').click(); assert pg.locator('.live-cli-chips button').count() >= 6
    pg.locator('.live-cli-chips button').first.click(); pg.wait_for_timeout(300); pg.keyboard.press('q')
    tools.get_by_role('button', name='Ports', exact=True).click(); assert pg.locator('.live-port-strip .port-chip').count() > 20 and pg.locator('.live-cli-chips').count() == 0, 'one tool at a time'
    tools.get_by_role('button', name='Paste config').click(); ta = pg.get_by_label('Paste commands, one per line'); ta.fill('configure terminal\nvlan 77\n name DOCK\nend'); pg.get_by_role('button', name='Run lines').click(); pg.wait_for_timeout(500)
    assert '77' in json.dumps(L.dev('core-1').get('net', {})), 'pasted config reached the board'; assert ta.count() == 0
    tools.get_by_role('button', name='Device', exact=True).click(); d = pg.locator('.cd-device')
    for n in ('3D & Teardown', 'Delete device', 'Move the CLI to the side panel'): expect(d.get_by_role('button', name=n)).to_be_visible()
    expect(d).to_contain_text('Online'); tools.get_by_role('button', name='Device', exact=True).click()
    pg.get_by_label('Managed device').select_option(label=next(o for o in pg.get_by_label('Managed device').locator('option').all_inner_texts() if o.startswith('access-1'))); pg.wait_for_timeout(400); assert active(pg) == 'access-1'
    h = pg.evaluate("()=>{const l=document.querySelector('.in-dock .live-cli-log');return l.clientHeight/parseFloat(getComputedStyle(l).lineHeight)}"); assert h >= 7, ('lines of terminal', h)
    # D) a computer
    body(pg, 'pc-1f-01'); settle(pg, 700); term = pg.locator('.host-cli'); expect(term).to_be_visible()
    assert not pg.evaluate("document.activeElement.matches('input,textarea')"), 'nor to a computer'
    term.locator('.term-row input').fill('ipconfig'); term.locator('.term-row input').press('Enter'); expect(term.locator('.term-log')).to_contain_text('IPv4 Address')
    term.get_by_role('button', name='IP Configuration').click(); pg.wait_for_timeout(400); desk = pg.locator('.desktop-tab'); expect(desk.get_by_label('IPv4 Address')).to_be_visible()
    desk.get_by_role('tab', name='Command Prompt').click(); expect(desk.locator('.term-log')).to_contain_text('IPv4 Address')
    desk.locator('.term-row input').fill('ping 10.10.10.1'); desk.locator('.term-row input').press('Enter'); expect(term.locator('.term-log')).to_contain_text('Pinging 10.10.10.1'), 'one session, two windows'
    # …for --More--, a login and Ctrl+C too; the half-typed line stays where it was typed
    bot = term.locator('.term-row input'); top = desk.locator('.term-row input'); pl, dl = term.locator('.term-row label'), desk.locator('.term-row label')
    bot.fill('half'); top.fill('ipconfig /all'); top.press('Enter'); expect(term.locator('.term-log')).to_contain_text('Physical Address'); expect(bot).to_have_value('half'); bot.fill('')
    bot.fill('ssh -l admin 10.10.10.1'); bot.press('Enter'); pg.wait_for_timeout(400); assert pl.inner_text() == dl.inner_text(), (pl.inner_text(), dl.inner_text())
    bot.press('Control+c'); pg.wait_for_timeout(300); assert pl.inner_text() == dl.inner_text() and pl.inner_text().startswith('C:'), (pl.inner_text(), dl.inner_text())
    # Configure scrolls as a whole, and nothing shows through its device header
    pg.locator('.dock-inspector').get_by_role('tab', name='Physical').click(); pg.wait_for_timeout(300)
    for dy in (150, 330, 600):
        pg.evaluate("y=>{document.querySelector('.dock-inspector').scrollTop=y}", dy); pg.wait_for_timeout(120)
        bad = pg.evaluate("()=>{const h=document.querySelector('.dock-inspector .di-head'),r=h.getBoundingClientRect(),o=[];for(let x=r.left+6;x<r.right-6;x+=24)for(let y=r.top+3;y<r.bottom-3;y+=8){const e=document.elementFromPoint(x,y);if(!h.contains(e))o.push(e&&e.className)}return [o.length,getComputedStyle(h).backgroundColor]}"); assert bad == [0, 'rgb(255, 255, 255)'], (dy, bad)
    # a PDU has no CLI: the terminal stays on the computer
    pg.keyboard.press('Escape')
    # G) blank click → bar; ⌘J opens it again on the same device; Esc → bar
    if pg.locator('.dock-inspector').count(): pg.locator('.dock-inspector').get_by_role('button', name='Close inspector').click()
    settle(pg, 600); pt = pg.evaluate('''()=>{const s=document.querySelector('svg.builder-diagram'),r=document.querySelector('.map-stage').getBoundingClientRect();for(let y=r.top+90;y<r.bottom-60;y+=12)for(let x=r.right-120;x>r.left+120;x-=12){const e=document.elementFromPoint(x,y);if(e===s||e?.dataset.bg)return [x,y]}return null}''')
    assert pt, 'a blank spot on the map'
    if pt:
        pg.mouse.click(*pt); pg.wait_for_timeout(500); assert mode(pg) == 'minimized', 'a blank click tucks the CLI away'
        expect(pg.locator('.bd-slim')).to_have_text(re.compile('pc-1f-01')); pg.locator('.bd-slim').click(); pg.wait_for_timeout(500); assert mode(pg) == 'docked'
    pg.locator('.host-cli .term-log').click(); pg.keyboard.press('Control+j'); pg.wait_for_timeout(300); assert mode(pg) == 'minimized'
    pg.keyboard.press('Control+j'); pg.wait_for_timeout(300); assert mode(pg) == 'docked'; pg.keyboard.press('Control+j'); settle(pg, 500)
    # F) not a click: a drag, a double-click, Simulation
    pt = body(pg, 'access-1', True); pg.wait_for_timeout(900); assert pg.locator('.lab-stage.is-chassis').count() == 1, 'a double-click still opens the hardware view'
    pg.get_by_role('button', name='Back to workspace').first.click(); settle(pg, 900); assert mode(pg) == 'minimized', 'and not the CLI'
    r = pg.get_by_role('button', name='Select core-1', exact=True).bounding_box(); x0 = L.dev('core-1')['x']; pt = [r['x'] + 4, r['y'] + 4]
    pg.mouse.move(*pt); pg.mouse.down(); pg.wait_for_timeout(260); pg.mouse.move(pt[0] + 60, pt[1] + 20, steps=8); pg.mouse.up(); settle(pg, 900)
    assert mode(pg) == 'minimized', 'moving a device does not open its CLI'
    pg.get_by_role('button', name='Simulation', exact=True).last.click(); settle(pg, 700); body(pg, 'access-1'); settle(pg, 700)
    assert pg.locator(f'{DOCK} [role=tab][aria-selected=true]').inner_text().startswith('Simulation'), 'the playback stays'
    pg.get_by_role('button', name='Realtime', exact=True).last.click(); settle(pg, 700); assert mode(pg) == 'minimized', 'Realtime puts the bar back'
    L.menu('View', 'CLI', 'Open the CLI when I click a device'); pg.wait_for_timeout(300); body(pg, 'access-2'); settle(pg, 900); assert mode(pg) == 'minimized', 'switched off'
    L.menu('View', 'CLI', 'Open the CLI when I click a device'); pg.wait_for_timeout(300); body(pg, 'access-1'); settle(pg, 900); assert mode(pg) == 'docked'
    # reload: the bar, not a half-open panel over a map with nothing selected; closed with × stays closed
    pg.reload(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(1200); assert mode(pg) == 'minimized'
    pg.get_by_role('button', name='Close the bottom dock').click(); pg.wait_for_timeout(200); settle(pg); body(pg, 'access-2'); settle(pg, 900); assert pg.locator(DOCK).count() == 0, 'closed on purpose'
    pg.locator('.sel-toolbar button', has_text='CLI').first.click(); pg.wait_for_timeout(500); assert mode(pg) == 'docked' and active(pg) == 'access-2' and pg.evaluate("document.activeElement.id") == 'live-cli-input'
    # H) the side panel, whole
    settle(pg, 900)
    L.menu('View', 'CLI', 'In the side panel'); pg.wait_for_timeout(600)
    side = pg.get_by_role('region', name='Live device management'); expect(side).to_be_visible(); assert mode(pg) == 'minimized'
    pg.keyboard.press('Control+j'); pg.locator(DOCK).get_by_role('tab', name='Console', exact=True).click(); expect(pg.locator(f'{DOCK} .dock-console')).to_be_visible()
    side.get_by_role('button', name='Move to the bottom').click(); pg.wait_for_timeout(500); assert pg.locator('.in-dock').count() == 1 and side.count() == 0 and active(pg) == 'access-2'
    # popped out, it is the same CLI in a window
    pg.locator(DOCK).get_by_role('button', name='Pop out the bottom dock').click(); pg.wait_for_timeout(300); assert mode(pg) == 'floating' and pg.locator('.in-dock').count() == 1
    board = L.board(); assert not L.errors, L.errors; pg.close()
    # E2) the command line is never cut off, whatever tool is open (a fresh start at each size: a height carried over from a taller window hid this)
    for vw, vh in ((1440, 900), (1280, 720), (1024, 768), (820, 1100)):
        c = b.new_context(viewport={'width': vw, 'height': vh}); q = c.new_page(); L = Lab(q); L.load('Campus core / access'); settle(q, 1500); body(q, 'core-1'); settle(q, 900)
        for t in ('', 'Quick commands', 'Ports', 'Paste config', 'Device'):
            if t: q.locator('.cd-tools').get_by_role('button', name=t, exact=True).click(); q.wait_for_timeout(200)
            f = q.locator('.cd-foot').bounding_box(); lg = q.locator('.in-dock .live-cli-log').bounding_box(); assert f['y'] + f['height'] <= vh + 1 and f['x'] + f['width'] <= vw and lg['height'] >= 46, (vw, vh, t, f, lg)
        c.close()
    # J0) a lab opens whole, every time: the fit used to frame the spots the gear was sliding away from
    for _ in range(4):
        c = b.new_context(viewport={'width': 1440, 'height': 900}); q = c.new_page(); L = Lab(q); L.load('Campus core / access'); settle(q, 3000)
        assert q.evaluate("()=>{const m=document.querySelector('.map-stage').getBoundingClientRect();return [...document.querySelectorAll('svg.builder-diagram g.schematic-device > [role=button]')].every(e=>{const r=e.getBoundingClientRect();return r.top>=m.top-2&&r.bottom<=m.bottom+2})}"), q.locator('svg.builder-diagram').get_attribute('viewBox')
        c.close()
    # J1) a password half typed in a prompt that is then closed goes away with the login
    q = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(q); L.load('Campus core / access'); settle(q, 1500); body(q, 'core-1'); settle(q, 900)
    q.locator('.cd-tools').get_by_role('button', name='Paste config').click(); q.get_by_label('Paste commands, one per line').fill('enable\nconfigure terminal\nip domain-name lab.test\ncrypto key generate rsa modulus 2048\nusername admin privilege 15 secret Cisco123\nline vty 0 4\nlogin local\ntransport input ssh\nend'); q.get_by_role('button', name='Run lines').click(); q.wait_for_timeout(600)
    body(q, 'pc-1f-01'); settle(q, 900); bot = q.locator('.host-cli .term-row input'); bot.fill('ssh -l admin 10.10.10.1'); bot.press('Enter'); q.wait_for_timeout(500); assert bot.get_attribute('type') == 'password', q.locator('.host-cli .term-log').inner_text()[-300:]
    bot.fill('Cis'); q.locator('.host-cli').get_by_role('button', name='IP Configuration').click(); q.wait_for_timeout(400); q.locator('.desktop-tab').get_by_role('tab', name='Command Prompt').click(); q.wait_for_timeout(300)
    q.get_by_role('button', name='Minimize the bottom dock').click(); q.wait_for_timeout(200); top = q.locator('.desktop-tab .term-row input'); top.click(); top.press('Control+c'); q.wait_for_timeout(300)
    q.locator('.bd-slim').click(); q.wait_for_timeout(500); assert q.locator('.host-cli .term-row input').input_value() == '' and q.locator('.host-cli .term-row input').get_attribute('type') == 'text'
    assert not L.errors, L.errors; q.close()
    # J2) the bar the learner closed stays closed when a page loaded narrow is widened
    c = b.new_context(viewport={'width': 390, 'height': 844}); q = c.new_page(); q.add_init_script("localStorage.setItem('atlas.dock.open'," + json.dumps('{"open":false,"tab":"console","v":2}') + ")"); q.goto(L_URL + '#network'); q.wait_for_selector('main.builder'); q.wait_for_timeout(1000)
    q.set_viewport_size({'width': 1440, 'height': 900}); q.wait_for_timeout(900); assert q.locator(DOCK).count() == 0; c.close()
    # J) Configure open, over to the Data Center and back: the device being worked on is still on the map
    q = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(q); L.load('Campus core / access'); settle(q, 1500); body(q, 'core-1'); settle(q, 1200)
    q.mouse.move(1000, 500); q.wait_for_timeout(600)  # off the device: its tip hides the toolbar
    q.locator('.sel-toolbar button', has_text='Configure').first.click(); settle(q, 1200); nav = q.get_by_role('navigation', name='Lab workspaces')
    for ws in ('Data Center', 'World', 'Project Studio'):
        nav.get_by_role('button', name=ws, exact=True).click(); q.wait_for_timeout(1800); nav.get_by_role('button', name='Network Builder', exact=True).click(); settle(q, 1800); assert q.evaluate(allin), ws
    # …and a camera the learner chose is theirs: the CLI, Configure and a trip to the Data Center leave it alone
    vb = lambda: q.locator('svg.builder-diagram').get_attribute('viewBox')
    q.locator('.bottom-dock').get_by_role('button', name='Minimize the bottom dock').click(); settle(q, 700); q.mouse.move(700, 400)
    for _ in range(4): q.mouse.wheel(0, 240); q.wait_for_timeout(60)  # out, so every device stays in view
    settle(q, 1200); v0 = vb(); q.keyboard.press('Control+j'); settle(q, 900); q.keyboard.press('Control+j'); settle(q, 900); assert vb() == v0, 'CLI'
    nav.get_by_role('button', name='Data Center', exact=True).click(); q.wait_for_timeout(1500); nav.get_by_role('button', name='Network Builder', exact=True).click(); settle(q, 1500); assert vb() == v0, 'Data Center'
    # …nor after the Project Studio, which mounts the builder anew: the first click there opens the CLI and leaves the camera
    for _ in range(3): q.mouse.move(700, 400); q.mouse.wheel(0, -300); q.wait_for_timeout(60)
    settle(q, 1200); v0 = vb(); nav.get_by_role('button', name='Project Studio', exact=True).click(); q.wait_for_timeout(1200); nav.get_by_role('button', name='Network Builder', exact=True).click(); settle(q, 1500); assert vb() == v0, 'Project Studio'
    n = q.evaluate("()=>{const m=document.querySelector('.map-stage').getBoundingClientRect();for(const e of document.querySelectorAll('svg.builder-diagram g.schematic-device > [role=button]')){const r=e.getBoundingClientRect();if(r.top>m.top+110&&r.bottom<m.bottom-290&&r.left>m.left+70&&r.right<m.right-20)return e.getAttribute('aria-label').slice(7)}return null}")
    assert n, 'a device well inside the map'; body(q, n); settle(q, 1200); v1 = vb(); assert mode(q) == 'docked' and v1.split()[2:] == v0.split()[2:], ('the first click after it keeps the zoom; the map only slides to keep the device in view', n, v1, v0)
    assert not L.errors, L.errors; q.close()
    # K) saves from before v77 with a popped-out dock come back as the bar, not as an empty window over the map
    for old in ('{"open":false,"tab":"events"}', '{"open":true,"tab":"tools"}'):
        c = b.new_context(viewport={'width': 1440, 'height': 900}); q = c.new_page()
        q.add_init_script("if(!sessionStorage.s){sessionStorage.s=1;localStorage.setItem('atlas.dock.open'," + json.dumps(old) + ");localStorage.setItem(`atlas.dock.win.${Math.round(innerWidth/320)}x${Math.round(innerHeight/240)}`,JSON.stringify({mode:'floating',x:400,y:300,w:640,h:320}))}"); L = Lab(q); q.wait_for_timeout(1200)
        assert mode(q) == 'minimized' and q.locator(DOCK).bounding_box()['height'] < 48, old; c.close()
    # I) phone
    ph = b.new_page(viewport={'width': 390, 'height': 844}, has_touch=True)
    ph.add_init_script("if(!sessionStorage.s){sessionStorage.s=1;localStorage.setItem('network-atlas-builder-v1'," + json.dumps(json.dumps(board)) + ")}"); L = Lab(ph); settle(ph, 1200)
    assert ph.locator(DOCK).count() == 0, 'no bar on a phone'
    ph.get_by_role('button', name='Menu', exact=True).click(); ph.get_by_role('menuitem', name='View', exact=True).click(); ph.locator('.menu-list').last.get_by_role('menuitem', name='Bottom dock', exact=True).click(); ph.wait_for_timeout(500)
    tabs = ph.locator(f'{DOCK} .bd-tabs [role=tab]'); assert tabs.count() == 6, 'a phone still has every tab'
    for t in ('Events', 'Console'): tabs.filter(has_text=t).click(); ph.wait_for_timeout(200); assert ph.locator(f'{DOCK} .bd-body').count() == 1, t
    ph.screenshot(path='/tmp/phone-dock.png'); ph.get_by_role('button', name='Close the bottom dock').click(); ph.wait_for_timeout(200)
    ph.evaluate("document.querySelector('[aria-label=\"Select core-1\"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))"); ph.wait_for_timeout(700)
    # the guide card makes room for the device's toolbar and its pill can be tapped (it used to lie behind the device tray)
    if ph.locator('.guide-pill').count():
        g, tb = ph.locator('.guide-pill').bounding_box(), ph.locator('.sel-toolbar').bounding_box()
        assert ph.evaluate("()=>{const e=document.querySelector('.guide-pill'),r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"), g
        assert g['x'] >= tb['x'] + tb['width'] or tb['x'] >= g['x'] + g['width'] or g['y'] >= tb['y'] + tb['height'] or tb['y'] >= g['y'] + g['height'], (g, tb)
    else: assert ph.locator('.live-guide').count() == 0 or ph.evaluate("()=>{const a=document.querySelector('.live-guide').getBoundingClientRect(),b=document.querySelector('.sel-toolbar').getBoundingClientRect();return a.bottom<=b.top||b.bottom<=a.top||a.right<=b.left||b.right<=a.left}")
    ph.locator('.sel-toolbar button', has_text='CLI').first.click(); ph.wait_for_timeout(700)
    s = ph.locator('.dock-inspector.is-cli').bounding_box(); assert s and s['height'] > 700, s
    assert not L.errors, L.errors; b.close()
print('cli-dock: pinned bar, click to open, tabs, tools, computers, side panel and phone: passed')
