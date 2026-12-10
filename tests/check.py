"""v41 Check my setup (browser): the toolbar button, Analyze ▸ Check my setup and the C key open the docked Check panel;
a healthy lab shows the success state; a broken access VLAN shows the failing expectations with the first cause
highlighted, rings it, draws the failing hop red on the 2D map and the Diagram, offers the vendor-correct fix (Type it /
Do it for me) and Re-check ends green; "I expect…" goals live in board.goals; inside a guide the results sit in the guide
panel; "Do the rest for me" explains the real-gear steps it leaves."""
import os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import Lab
from playwright.sync_api import sync_playwright, expect

CHROME = os.environ.get('CHROMIUM_EXECUTABLE', '/usr/lib64/chromium-browser/chromium-browser')
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))
BREAK = "(()=>{const k='network-atlas-builder-v1',b=JSON.parse(localStorage.getItem(k));const d=b.devices.find(x=>x.name==='SW1');const c=b.cables.find(c=>[c.a,c.b].some(e=>e.device===d.id)&&[c.a,c.b].some(e=>b.devices.find(x=>x.id===e.device).name==='PC1'));const p=(c.a.device===d.id?c.a:c.b).port;d.portProfiles={...(d.portProfiles||{}),[p]:{mode:'access',vlan:30}};localStorage.setItem(k,JSON.stringify(b));return c.id;})()"

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = b.new_page(viewport={'width': 1440, 'height': 900}); L = Lab(pg); pg.set_default_timeout(8000)
        L.load('Inter-VLAN routing'); pg.wait_for_timeout(800)
        btn = pg.get_by_role('button', name=re.compile('Check my setup')); expect(btn).to_be_visible()
        # three ways in: toolbar, Analyze menu, C
        btn.click(); cp = pg.get_by_role('region', name='Check my setup'); expect(cp).to_be_visible()
        expect(cp.locator('.ck-success')).to_contain_text('Everything you expect works', timeout=6000)
        cp.get_by_role('button', name='Close Check').click(); expect(cp).to_have_count(0)
        pg.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='Analyze', exact=True).click(); pg.locator('.menu-list').last.get_by_role('menuitem', name=re.compile('^Check my setup')).click()
        expect(cp).to_be_visible(); cp.get_by_role('button', name='Close Check').click()
        pg.locator('body').click(position={'x': 300, 'y': 700}); pg.keyboard.press('Alt+c'); expect(cp).to_be_visible(); cp.get_by_role('button', name='Close Check').click()
        # a broken access VLAN: failing list, first cause, ring, red hop
        cid = pg.evaluate(BREAK); pg.reload(); pg.wait_for_timeout(1500)
        pg.get_by_role('button', name=re.compile('Check my setup')).click(); cp = pg.get_by_role('region', name='Check my setup')
        expect(cp.locator('.ck-score')).to_contain_text('failing', timeout=6000)
        first = cp.locator('.ck-fault.first').first; expect(first).to_contain_text('First cause'); expect(first).to_contain_text('VLAN')
        expect(pg.locator('.hl-ring')).to_have_count(1, timeout=3000)
        assert 'down-cable' in (pg.locator(f'[data-cable="{cid}"] path.cable-route, path.cable-route.down-cable').first.get_attribute('class') or ''), 'failing hop drawn red'
        pre = first.locator('pre').first.inner_text(); assert 'switchport access vlan 10' in pre, pre   # vendor-correct fix (commandsFor)
        pg.screenshot(path=str(ART / 'atlas-v41-check-fail.png'))
        # the Diagram shows the failing hop red too
        L.view('diagram'); pg.wait_for_timeout(900); first.get_by_role('button', name='Show me').click(); pg.wait_for_timeout(400)
        assert pg.locator('svg.diagram-svg [data-check="fail"]').count() >= 1, 'diagram fail hop'
        # 3D: the scene gets the Check path, with the failing cable (hardware's checkPath prop)
        L.view('3d'); pg.wait_for_timeout(2500)
        cp3 = pg.evaluate("window.__atlas3dCables.check()")
        assert cp3 and cid in (cp3.get('cables') or []) and cp3.get('fail') == cid, cp3
        pg.screenshot(path=str(ART / 'atlas-v41-check-3d.png'))
        L.view('2d'); pg.wait_for_timeout(600)
        # closing Check clears the 3D path
        cp.get_by_role('button', name='Close Check').click(); L.view('3d'); pg.wait_for_timeout(1500)
        assert pg.evaluate("window.__atlas3dCables.check()") is None, 'path cleared when Check closes'
        L.view('2d'); pg.wait_for_timeout(500); pg.get_by_role('button', name=re.compile('Check my setup')).click(); cp = pg.get_by_role('region', name='Check my setup')
        first = cp.locator('.ck-fault.first').first; expect(first).to_be_visible(timeout=6000)
        # Type it: the lines go to the device's console
        first.get_by_role('button', name='Type it').click(); pg.wait_for_timeout(1200)
        expect(pg.locator('.terminal, .cli-term, [aria-label*="console" i]').first).to_be_visible()
        # Do it for me → Re-check → success
        first.get_by_role('button', name='Do it for me').click(); pg.wait_for_timeout(900)
        cp.get_by_role('button', name='Re-check everything').click(); expect(cp.locator('.ck-success')).to_contain_text('Everything you expect works', timeout=6000)
        pg.screenshot(path=str(ART / 'atlas-v41-check-ok.png'))
        # "I expect…": the learner's own goal (PC1 must NOT reach PC2) is stored in board.goals and checked instead
        cp.get_by_role('button', name='I expect…').click(); bl = cp.locator('.ck-builder')
        bl.get_by_label('Expectation').select_option('reach'); bl.get_by_label('From').select_option(label='PC1'); bl.get_by_label('To').select_option(label='PC2'); bl.get_by_label('should NOT work').check(); bl.get_by_role('button', name='Add').click(); pg.wait_for_timeout(1200)
        gs = L.board().get('goals') or []; assert len(gs) == 1 and gs[0]['goal']['kind'] == 'reach' and gs[0]['goal'].get('expect') == 'block', gs
        expect(cp.locator('.ck-score')).to_contain_text('failing', timeout=6000); expect(cp.locator('.ck-fail').first).to_contain_text('cannot reach PC2')
        cp.get_by_role('button', name=re.compile('^Remove:')).click(); pg.wait_for_timeout(1200); assert not L.board().get('goals')
        cp.get_by_role('button', name='Close Check').click()
        # inside a guide, the results sit in the guide panel
        L.menu('Learn', 'How-to guides…'); pg.get_by_role('button', name=re.compile('^Start Small office')).first.click(); pg.wait_for_timeout(1500)
        pg.locator('body').click(position={'x': 300, 'y': 700}); pg.keyboard.press('Alt+c'); pg.wait_for_timeout(1200)
        expect(pg.locator('aside.guide2 .check-panel.compact')).to_be_visible()
        # "Do the rest for me" says which real-gear steps are left
        g2 = pg.locator('aside.guide2'); g2.get_by_role('button', name='Guide options').click(); g2.get_by_role('menuitem', name='Do the rest for me').click()
        expect(L.status).to_contain_text('On real gear', timeout=20000)
        # v41 QA: a failed step the engine can't diagnose (Labeling) still explains why it failed; hosts have a shell entry
        L.menu('Learn', 'How-to guides…'); pg.get_by_role('button', name=re.compile('^Start Small office')).first.click(); pg.wait_for_timeout(1500)
        g2 = pg.locator('aside.guide2')
        if not g2.locator('.g2-step').filter(has_text='Label racks').count(): g2.get_by_role('button', name=re.compile('Labeling')).first.click(); pg.wait_for_timeout(300)
        g2.locator('.g2-step').filter(has_text='Label racks').first.click(); pg.wait_for_timeout(300)
        g2.get_by_role('button', name='Check', exact=True).click(); pg.wait_for_timeout(600)
        why = g2.get_by_role('region', name='Why it failed'); expect(why).to_be_visible(); expect(why).to_contain_text('label')
        pb = g2.locator('.g2-phases').bounding_box(); cb = g2.locator('.g2-card').bounding_box(); assert cb['y'] >= pb['y'] + pb['height'] - 1, ('step list and card overlap', pb, cb)
        t3 = g2.locator('.g2-card > h3').first.bounding_box(); assert t3['y'] >= cb['y'] - 1, 'the step title heads its detail'
        g2.get_by_role('button', name='Guide options').click(); g2.get_by_role('menuitem', name='Close guide').click(); pg.wait_for_timeout(300)
        host = next(d for d in L.board()['devices'] if d['kind'] in ('workstation', 'server'))
        pg.locator(f'[data-device="{host["id"]}"]').first.click(button='right'); pg.wait_for_timeout(300)
        expect(pg.locator('.context-menu').get_by_role('menuitem', name=re.compile('^Open (terminal|Command Prompt)'))).to_be_visible(); pg.keyboard.press('Escape')
        # v41 QA (2): the inspector fits the viewport (Why? chips row, no tall clipped column) at 1440×900 and 1280×720
        for vw, vh in ((1440, 900), (1280, 720)):
            pi = b.new_page(viewport={'width': vw, 'height': vh}); LI = Lab(pi); pi.set_default_timeout(8000)
            LI.load('Dual ISP · HSRP · EtherChannel campus'); pi.wait_for_timeout(700); sw = next(d for d in LI.board()['devices'] if d['name'] == 'A-SW1')
            pi.locator(f'[data-device="{sw["id"]}"]').first.click(button='right'); pi.wait_for_timeout(300); pi.locator('.context-menu').get_by_role('menuitem', name='Configure…').click(); pi.wait_for_timeout(700)
            bar = pi.locator('.dock-inspector .inspector-bar').bounding_box(); assert bar['height'] < 120, ('inspector tab bar too tall', bar)
            ins = pi.locator('.dock-inspector').bounding_box(); assert ins['x'] + ins['width'] <= vw + 1, ins
            assert pi.locator('.dock-inspector .inspector-body').bounding_box()['height'] > 200, 'the configure pane has room'
            pi.close()
        # "Open terminal (shell)" on a Linux host lands on the Terminal tab of its Desktop
        p5 = b.new_page(viewport={'width': 1440, 'height': 900}); L5 = Lab(p5); p5.set_default_timeout(8000); L5.load('Dual ISP · HSRP · EtherChannel campus'); p5.wait_for_timeout(700)
        srv = next(d for d in L5.board()['devices'] if d['kind'] == 'server')
        p5.locator(f'[data-device="{srv["id"]}"]').first.click(button='right'); p5.wait_for_timeout(300)
        p5.locator('.context-menu').get_by_role('menuitem', name=re.compile('^Open (terminal|Command Prompt)')).click(); p5.wait_for_timeout(700)
        expect(p5.get_by_role('tab', name=re.compile('Terminal|Command Prompt'))).to_have_attribute('aria-selected', 'true'); p5.close()
        # v45 QA P1-3/P1-4: the first cause is the protocol fault that explains the rest — never an unused BMC cable, never a CE static route
        def first_cause(page):
            page.locator('.check-btn').first.click(); page.wait_for_timeout(2500)
            t = page.locator('.check-panel .ck-fault.first h4').first.inner_text() if page.locator('.check-panel .ck-fault.first h4').count() else ''
            page.keyboard.press('Escape'); page.wait_for_timeout(200); return t
        KEY = "Object.keys(localStorage).find(k=>k.startsWith('network-atlas-bu'))"
        for lab, dev, js, bad in (('Service provider MPLS L3VPN', 'PE-2', "d.net.vrfs.RED.rtImport=[]", re.compile(r'idrac|bmc|no cable|static route', re.I)),
                                  ('Live multicast video', 'R2', "delete d.net.ifaces.Cu1.pim", re.compile(r'idrac|bmc|no cable', re.I))):
            pq = b.new_page(viewport={'width': 1440, 'height': 900}); LQ = Lab(pq); pq.set_default_timeout(10000); LQ.load(lab); pq.wait_for_timeout(1200)
            pq.evaluate(f"(()=>{{const k={KEY};const b=JSON.parse(localStorage.getItem(k));const d=b.devices.find(x=>x.name==='{dev}');{js};localStorage.setItem(k,JSON.stringify(b));}})()"); pq.reload(); pq.wait_for_selector('main.builder'); pq.wait_for_timeout(1500)
            fc = first_cause(pq); assert fc and not bad.search(fc), (lab, fc)
            pq.screenshot(path=str(ART / f"atlas-v45qa-first-cause-{dev}.png")); pq.close()
        # v45 QA P2-13: an idle Builder has no recurring long task
        pi = b.new_page(viewport={'width': 1440, 'height': 900}); Lab(pi); pi.wait_for_timeout(2000)
        pi.evaluate("window.__lag=[];(()=>{let last=performance.now();const t=()=>{const n=performance.now(),d=n-last-16;if(d>90)window.__lag.push(Math.round(d));last=n;setTimeout(t,16);};setTimeout(t,16);})()")
        pi.wait_for_timeout(4000); lag = pi.evaluate('window.__lag'); assert len(lag) <= 1, ('idle long tasks', lag); pi.close()
        # v41 QA: on a 390×844 phone, Check is a bottom sheet above the other chrome; peek shows the first cause; it expands and scrolls
        ph = b.new_page(viewport={'width': 390, 'height': 844}); LP = Lab(ph); ph.set_default_timeout(8000)
        ph.set_viewport_size({'width': 1200, 'height': 844}); LP.load('Inter-VLAN routing'); ph.wait_for_timeout(600); ph.evaluate(BREAK); ph.set_viewport_size({'width': 390, 'height': 844}); ph.reload(); ph.wait_for_timeout(1500)
        ph.get_by_role('button', name=re.compile('Check my setup')).click(); sheet = ph.locator('.check-panel.sheet'); expect(sheet).to_be_visible()
        expect(sheet).to_have_class(re.compile('peek')); expect(sheet.locator('.ck-peek')).to_contain_text('First cause', timeout=6000)
        hb = sheet.locator('.ck-head').bounding_box(); top = ph.evaluate(f"document.elementFromPoint({hb['x']+hb['width']/2},{hb['y']+hb['height']/2})?.closest('.check-panel')!==null")
        assert top, 'nothing covers the sheet header'
        sheet.locator('.ck-peek').click(); ph.wait_for_timeout(300); expect(sheet).not_to_have_class(re.compile('peek'))
        assert ph.evaluate("(()=>{const s=document.querySelector('.check-panel.sheet');return s.scrollHeight>=s.clientHeight&&getComputedStyle(s).overflowY==='auto'})()")
        fb = sheet.locator('.ck-fault.first pre').first.bounding_box(); assert ph.evaluate(f"document.elementFromPoint({fb['x']+20},{fb['y']+8})?.closest('.check-panel')!==null"), 'fix commands not covered'
        ph.screenshot(path=str(ART / 'atlas-v41-phone-check.png')); ph.close()
        assert not L.errors, L.errors
        b.close()
    print('Check my setup: toolbar/menu/C, success state, failing list + first cause + ring + red hop (2D + Diagram), vendor fix, Type it, Do it for me, Re-check, I expect… (board.goals), guide-panel placement, real-gear status: passed')

if __name__ == '__main__':
    main()
