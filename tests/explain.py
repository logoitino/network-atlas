"""v43 Explain this + Events view (browser): a console line shows a "?" on hover that opens the Explain card (title,
severity, meaning at the learner's level, causes, next commands with Type it, Fix when there is one); Alt+E explains the
hovered line; the Events dock tab lists the engine's vendor-formatted events (time, device, severity chip, kind) with
filters, a click shows the device / port on the map, and each line has Explain."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        L.load('Campus core / access'); pg.wait_for_timeout(900)
        sw = next(d for d in L.board()['devices'] if d['name'] == 'access-1')
        # right-click the chassis edge: the middle of a 48-port switch is a port, which opens the port menu instead
        bb = pg.get_by_role('button', name='Select access-1', exact=True).bounding_box()
        pg.mouse.click(bb['x'] + 6, bb['y'] + bb['height'] / 2, button='right'); pg.wait_for_timeout(300)
        pg.locator('.context-menu').get_by_role('menuitem', name='Open CLI').click(); pg.wait_for_timeout(1000)
        inp = pg.get_by_placeholder(re.compile('Type a command'))
        for c in ['enable', 'configure terminal', 'interface Gi1/0/1', 'shutdown', 'end']:
            inp.fill(c); inp.press('Enter'); pg.wait_for_timeout(300)
        pg.wait_for_timeout(1200)
        line = pg.locator('.cli-log-wrap .hl-line', has_text=re.compile('%LINK|%LINEPROTO|changed state')).last
        expect(line).to_be_visible()
        line.hover(); pg.wait_for_timeout(250); hot = pg.locator('.explain-hot'); expect(hot).to_be_visible()
        hot.click(); card = pg.get_by_role('dialog', name='Explain this'); expect(card).to_be_visible()
        expect(card.locator('.ex-sev')).to_contain_text(re.compile('notice|error|warning|informational'))
        expect(card.locator('.ex-meaning')).not_to_be_empty()
        pg.screenshot(path=str(ART / 'atlas-v43-explain-console.png'))
        nxt = card.locator('.ex-next button')
        if nxt.count(): nxt.first.click(); pg.wait_for_timeout(600)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(150); expect(card).to_have_count(0)
        # Alt+E on the hovered line
        line.hover(); pg.wait_for_timeout(200); pg.keyboard.press('Alt+e'); expect(pg.get_by_role('dialog', name='Explain this')).to_be_visible(); pg.keyboard.press('Escape')
        # v43 QA: status chips explain their state; toasts with nothing to explain get no "?"
        pg.keyboard.press('Escape')
        shut = pg.locator('.port-chip', has_text=re.compile(r'\bshut\b')).first
        if shut.count() and shut.is_visible():
            shut.hover(); pg.wait_for_timeout(250); expect(pg.locator('.explain-hot')).to_be_visible(); pg.locator('.explain-hot').click()
            expect(pg.get_by_role('dialog', name='Explain this')).to_contain_text(re.compile('Administratively down', re.I)); pg.keyboard.press('Escape')
        st = pg.locator('.hud-status').first
        if st.is_visible() and re.search(r'^Live CLI', st.inner_text()):
            st.hover(); pg.wait_for_timeout(250); expect(pg.locator('.explain-hot')).to_have_count(0)
        # v43 QA P2-10/11: 3D bar has Duplicate/Copy/Paste; B works without clicking the canvas
        L.view('2d'); pg.wait_for_timeout(500); pg.evaluate('document.activeElement && document.activeElement.blur()'); pg.keyboard.press('Control+a'); pg.wait_for_timeout(200); L.view('3d'); pg.wait_for_timeout(1500)
        bar3 = pg.get_by_role('toolbar', name='Arrange selection')
        for nm in ('Duplicate', 'Copy', 'Paste', 'Delete'): expect(bar3.get_by_role('button', name=nm, exact=True)).to_be_visible()
        expect(bar3).to_contain_text('bench'); pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        boxb = pg.locator('button[title^="Box select (Alt+B"]').first
        if boxb.count():
            was = boxb.get_attribute('aria-pressed'); pg.keyboard.press('Alt+b'); pg.wait_for_timeout(200); assert boxb.get_attribute('aria-pressed') != was, 'B toggles box mode without a click'
            pg.keyboard.press('Alt+b'); pg.locator('.workspaces').first.click(position={'x': 5, 'y': 5}) if False else None
        L.view('2d'); pg.wait_for_timeout(500)
        # Events view: the engine's events with severity chips, filters, click → map, Explain per line
        L.menu('View', 'Event log') if False else None
        pg.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='Simulate', exact=True).click()
        pg.locator('.menu-list').last.get_by_role('menuitem', name=re.compile('^Event log')).click(); pg.wait_for_timeout(600)
        rows = pg.locator('.ev-list tbody tr'); expect(rows.first).to_be_visible(timeout=6000)
        expect(pg.locator('.ev-list .ev-sev').first).to_be_visible()
        pg.get_by_label('Severity').select_option('3'); pg.wait_for_timeout(200); n3 = rows.count(); pg.get_by_label('Severity').select_option('7'); assert rows.count() >= n3
        r0 = rows.filter(has_text=re.compile('Gi1/0/1|GigabitEthernet1/0/1')).first
        r0.click(); pg.wait_for_timeout(700); expect(pg.locator('.hl-ring')).to_have_count(1)
        r0.get_by_role('button', name=re.compile('^Explain')).click(); expect(pg.get_by_role('dialog', name='Explain this')).to_be_visible()
        pg.screenshot(path=str(ART / 'atlas-v43-events-explain.png'))
        # LEDs: "This light means…" on hover (2D faceplate), full card on Alt+E, and from 3D via the atlas-led event
        pg.keyboard.press('Escape'); pg.locator('.bottom-dock button[aria-label^="Close"]').first.click() if pg.locator('.bottom-dock button[aria-label^="Close"]').count() else None
        r = pg.evaluate("""(()=>{for(const e of document.querySelectorAll('[data-led^="led:"],[data-led^="port:"]')){const r=e.getBoundingClientRect();if(r.width<1||r.left<300||r.right>1000||r.top<150||r.bottom>650)continue;const x=r.left+r.width/2,y=r.top+r.height/2;if(document.elementFromPoint(x,y)?.closest('[data-led]')!==e)continue;return {x,y,led:e.getAttribute('data-led')}}return null})()""")
        assert r, 'a visible faceplate LED'
        pg.mouse.move(r['x'], r['y']); tip = pg.get_by_role('tooltip').filter(has_text='This light means'); expect(tip).to_be_visible()
        expect(tip.locator('.lt-title')).not_to_be_empty()
        pg.keyboard.press('Alt+e'); led_card = pg.get_by_role('dialog', name='Explain this'); expect(led_card).to_be_visible(); expect(led_card.locator('.ex-led')).to_be_visible(); expect(led_card.locator('.ex-meaning')).not_to_be_empty()
        pg.screenshot(path=str(ART / 'atlas-v43-led-explain.png')); pg.keyboard.press('Escape')
        L.view('3d'); pg.wait_for_timeout(2000)
        pg.evaluate(f"window.dispatchEvent(new CustomEvent('atlas-led',{{detail:{{led:'led:SYST',device:'{sw['id']}',look:'solid green',x:700,y:400}}}}))"); pg.wait_for_timeout(200)
        expect(pg.get_by_role('tooltip').filter(has_text='This light means')).to_contain_text('SYST')
        pg.evaluate("window.dispatchEvent(new CustomEvent('atlas-led',{detail:null}))"); pg.wait_for_timeout(150); expect(pg.locator('.led-tip')).to_have_count(0)
        # 3D: the shared multi-selection shows the selection bar (count, bench hint), Delete removes, Esc clears
        L.view('2d'); pg.wait_for_timeout(600); pg.keyboard.press('Control+a'); pg.wait_for_timeout(200); L.view('3d'); pg.wait_for_timeout(1500)
        bar = pg.get_by_role('toolbar', name='Arrange selection'); expect(bar).to_be_visible(); expect(bar).to_contain_text('bench')
        pg.keyboard.press('Escape'); pg.wait_for_timeout(200); expect(bar).to_have_count(0); L.view('2d'); pg.wait_for_timeout(500)
        n0 = len(L.board()['devices']); pg.keyboard.press('Control+a'); pg.wait_for_timeout(200); L.view('3d'); pg.wait_for_timeout(1500); expect(bar).to_be_visible()
        pg.locator('canvas').first.click(position={'x': 5, 'y': 5}) if False else None
        pg.keyboard.press('Delete'); pg.wait_for_timeout(500); assert len(L.board()['devices']) < n0, '3D Delete removes the selection'
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(500); assert len(L.board()['devices']) == n0, 'undo restores'; L.view('2d'); pg.wait_for_timeout(500)
        # v41 QA P2 (1280×720): live-management port strip + quick commands keep their height; inspector tabs wrap inside the panel
        p2 = b.new_page(viewport={'width': 1280, 'height': 720}); L2 = Lab(p2); p2.set_default_timeout(8000); L2.load('Dual ISP · HSRP · EtherChannel campus'); p2.wait_for_timeout(700)
        a1 = next(d for d in L2.board()['devices'] if d['name'] == 'A-SW1'); p2.locator(f'[data-device="{a1["id"]}"]').first.click(button='right'); p2.wait_for_timeout(300)
        p2.locator('.context-menu').get_by_role('menuitem', name='Open CLI').click(); p2.wait_for_timeout(1000)
        for tool, sel, hmin in (('Ports', '.live-port-strip', 30), ('Quick commands', '.live-cli-chips', 26)):
            p2.locator('.cd-tools').get_by_role('button', name=tool, exact=True).click(); assert p2.locator(sel).bounding_box()['height'] >= hmin
        assert p2.evaluate("Math.max(...[...document.querySelectorAll('.dock-inspector .inspector-bar > *')].map(e=>e.getBoundingClientRect().right))") <= 1280
        p2.close()
        # v43 QA P2-15: on a phone the floating coach / live-guide card stacks above the device tray
        p3 = b.new_page(viewport={'width': 390, 'height': 844}); L3 = Lab(p3); p3.set_default_timeout(8000); p3.wait_for_timeout(1200)
        lg = p3.locator('section.live-guide').first; tray = p3.locator('.device-tray').first
        if lg.count() and lg.is_visible() and tray.count():
            assert lg.bounding_box()['y'] + lg.bounding_box()['height'] <= tray.bounding_box()['y'] + 1, ('coach card over the tray', lg.bounding_box(), tray.bounding_box())
        p3.screenshot(path=str(ART / 'atlas-v43qa-phone.png')); p3.close()
        # v46 QA P1-7: every map label stays with its own device (Dual ISP map: nudged names never drift onto a neighbour)
        pl = b.new_page(viewport={'width': 1440, 'height': 900}); LL = Lab(pl); LL.load('Dual ISP · HSRP · EtherChannel campus'); pl.wait_for_timeout(1500)
        far = pl.evaluate("""(()=>{const out=[];const faces=[...document.querySelectorAll('svg.builder-diagram [data-device]')].map(g=>({id:g.getAttribute('data-device'),r:(g.querySelector('.faceplate,.far-face')||g).getBoundingClientRect()})).filter(f=>f.r.width);
          for(const t of document.querySelectorAll('svg.builder-diagram text.dev-name[data-dev]')){const tr=t.getBoundingClientRect();if(!tr.width)continue;const id=t.dataset.dev,own=faces.find(f=>f.id===id);if(!own)continue;
           const d=r=>Math.hypot(Math.max(r.left-tr.right,0,tr.left-r.right),Math.max(r.top-tr.bottom,0,tr.top-r.bottom));const mine=d(own.r),near=faces.filter(f=>f.id!==id).some(f=>d(f.r)<mine-1);if(near||mine>40)out.push([t.textContent.slice(0,16),Math.round(mine)]);}return out})()""")
        assert not far, ('label stays with its device', far); pl.close()
        assert not L.errors, L.errors
        b.close()
    print('Explain this + Events: console hover ? → card (severity, meaning, next commands), Alt+E, Events view (engine events, severity filter, click → map ring, Explain), LED This light means (2D hover, Alt+E card, 3D event), 3D selection bar + Esc/Delete/undo, 1280 live strips: passed')

if __name__ == '__main__':
    main()
