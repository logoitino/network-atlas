"""v72 Optics & Fiber (#optics) and manual module fitting, in the browser:
1. The #optics page: menu entry, 12 lessons with a quick check, the module chooser, the catalogue search, devices by speed; phone width has no sideways scroll.
2. Manual fitting: a cable offered to an empty cage opens the module picker; module, cable, module, cable end links the ports and passes the exercise task.
3. The tray's Modules tab: click a module, then a cage. A port-to-port drag in Manual opens the picker; in Automatic it links and seats both ends as before.
4. A how-to guide: "Connect them myself" takes the guide's links apart, the list ticks as each part goes in, and "Do it for me" puts the rest back."""
import os, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL
ART = Path(os.environ.get('ATLAS_QA_DIR', str(Path(__file__).resolve().parents[1])))

def port(pg, e):
    r = pg.locator(f'[data-port="{e}"] .port-hit').first.bounding_box(); return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
def bench(pg):
    """Inspect, clean if dirty, mate; the bench then hands back to the picker on its own."""
    sw = pg.locator('.dnd-swap').first; mate = pg.get_by_role('button', name='Mate it'); expect(mate).to_be_visible()
    for _ in range(6):
        if mate.is_enabled(): break
        cl = pg.get_by_role('button', name='Clean', exact=True)
        (cl if cl.is_enabled() else pg.get_by_role('button', name=re.compile(r'^Inspect( again)?$'))).click(); pg.wait_for_timeout(1200)
    mate.click(); expect(mate).to_have_count(0); pg.wait_for_function("()=>!document.querySelector('[class*=dnd-swap]')", timeout=15000)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.set_default_timeout(10000)
    pg.goto(URL + '#network'); pg.wait_for_selector('main.builder')
    # 1. the page, from the Learn menu
    pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Learn ▾').click()
    pg.locator('.learn-pop').get_by_role('menuitem', name=re.compile('^Optics & Fiber')).click()
    m = pg.get_by_role('main', name='Optics and fiber'); expect(m).to_be_visible(); expect(pg).to_have_url(re.compile('#optics$'))
    expect(m.get_by_role('navigation', name='Optics lessons').locator('li')).to_have_count(12)
    q = m.get_by_role('region', name='Quick check'); q.get_by_role('button', name='The fiber cable').click(); expect(q).to_contain_text('Not quite')
    q.get_by_role('button', name='The module', exact=True).click(); expect(q).to_contain_text('Right.'); expect(m).to_contain_text('1 of 12 done')
    pg.screenshot(path=str(ART / 'atlas-v72-optics-lesson.png'))
    # hovering never hides a label (the app's global button:hover is dark)
    CONTRAST = """e=>{const p=c=>c.match(/[\d.]+/g).map(Number),l=c=>{const[r,g,b]=p(c).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};let n=e,bg='';while(n&&!bg){const c=getComputedStyle(n).backgroundColor;if((p(c)[3]??1)>.5)bg=c;n=n.parentElement}const a=l(getComputedStyle(e).color),z=l(bg||'rgb(255,255,255)');return (Math.max(a,z)+.05)/(Math.min(a,z)+.05)}"""
    def hover_ok(root):
        for i in range(root.locator('button').count()):
            x = root.locator('button').nth(i)
            if not x.is_visible() or not x.is_enabled(): continue
            x.hover(); pg.wait_for_timeout(180); r = x.evaluate(CONTRAST); assert r >= 4.5, (x.inner_text(), round(r, 2))
    hover_ok(m)
    m.get_by_role('tab', name='Lessons').focus(); pg.keyboard.press('ArrowRight'); expect(m.get_by_role('tab', name='Which module?')).to_be_focused(); expect(m.get_by_role('tabpanel')).to_contain_text('Suggested'); hover_ok(m); pg.keyboard.press('ArrowLeft')
    m.get_by_role('tab', name='Which module?').click(); c = m.get_by_role('region', name='Which module')
    c.get_by_role('button', name='100G', exact=True).click(); c.get_by_role('button', name='Same rack (2 m)').click(); expect(c.locator('.og-answer h2')).to_have_text('100G DAC')
    c.get_by_role('button', name='Campus (2 km)').click(); expect(c.locator('.og-answer h2')).to_have_text('100G CWDM4'); expect(c.get_by_role('region', name='Modules that do not reach')).to_contain_text('100GBASE-SR4')
    pg.screenshot(path=str(ART / 'atlas-v72-optics-chooser.png'))
    m.get_by_role('tab', name='Modules', exact=True).click(); m.get_by_role('searchbox', name='Search modules').fill('QSFP-100G-SR4-S'); expect(m.locator('.og-cards li')).to_have_count(1)
    m.get_by_role('tab', name='Devices by speed').click(); m.get_by_role('button', name='800G', exact=True).click(); expect(m).to_contain_text('SN5600')
    # 2. manual fitting through the exercise
    m.get_by_role('tab', name='Lessons').click(); m.get_by_role('button', name='What a module does').click(); m.get_by_role('button', name='Fit three links by hand').click()
    pg.wait_for_selector('main.builder'); pg.wait_for_timeout(2500)
    pk = pg.locator('.module-picker'); board = lambda: pg.evaluate('JSON.parse(localStorage.getItem("network-atlas-builder-v1"))')
    pg.get_by_role('tab', name='Connections').click(); pg.get_by_role('button', name='Cable OS2 single-mode duplex', exact=True).click()
    pg.mouse.click(*port(pg, 'sw1:Fo1')); expect(pk).to_contain_text('empty SFP+ cage'); assert not board()['cables'], 'no cable goes into an empty cage'
    expect(pk.get_by_role('button', name='Fit 10GBASE-LR')).to_be_focused(); hover_ok(pk)
    expect(pk.locator('.mp-best h4')).to_have_text('10GBASE-LR'); pg.screenshot(path=str(ART / 'atlas-v72-picker.png'))
    pk.get_by_role('button', name='Fit 10GBASE-LR').click(); bench(pg); expect(pk).to_contain_text('10GBASE-LR is in'); pk.get_by_role('button', name='Plug OS2 single-mode duplex').click()
    expect(pk).to_have_count(0); pg.mouse.click(*port(pg, 'sw2:Fo1')); expect(pk).to_contain_text('SW2'); pk.get_by_role('button', name='Fit 10GBASE-LR').click(); bench(pg)
    pk.get_by_role('button', name='Plug OS2 single-mode duplex').click(); expect(pk).to_have_count(0); pg.wait_for_timeout(700)
    bd = board(); assert len(bd['cables']) == 1 and bd['cables'][0]['type'] == 'os2-lc-lc', bd['cables']
    expect(pg.locator('.lg-tasks li').first).to_have_class(re.compile(r'\bok\b'))
    # 3. tray module → cage; the wrong cable asks for a change; drag in both modes
    pg.get_by_role('tab', name='Modules').click(); pg.screenshot(path=str(ART / 'atlas-v72-tray.png'))
    pg.get_by_role('button', name='Module SR (multimode)').click(); expect(pg.get_by_role('status', name='Held module')).to_be_visible(); pg.mouse.click(*port(pg, 'sw1:Fo2')); bench(pg); pg.wait_for_timeout(500)
    assert next(d for d in board()['devices'] if d['id'] == 'sw1')['optics']['Fo2'] == 'SR'
    pg.keyboard.press('Escape')
    def drag(a, z):
        (x, y), (u, v) = port(pg, a), port(pg, z); pg.mouse.move(x, y); pg.mouse.down(); pg.mouse.move(x + 20, y + 20, steps=4); pg.mouse.move(u, v, steps=12); pg.mouse.up(); pg.wait_for_timeout(700)
    n = len(board()['cables']); drag('leaf1:Fo5', 'srv1:Fo1'); expect(pk).to_be_visible(); assert len(board()['cables']) == n
    pk.locator('.mp-best').get_by_role('button').click(); pg.wait_for_timeout(700); assert len(board()['cables']) == n + 1 and board()['cables'][-1]['type'] == 'sfp28-dac', 'a DAC needs no module'
    pg.get_by_role('tab', name='Modules').click(); pg.locator('.tray-modules-head').get_by_role('radio', name='Automatic').click(); drag('sw1:Fo3', 'sw3:Fo3'); bd = board()
    assert len(bd['cables']) == n + 2, 'Automatic links in one drag'; assert next(d for d in bd['devices'] if d['id'] == 'sw3')['optics']['Fo3'] != 'empty', 'and seats the module'
    # 4. a guide's own links, by hand
    L = Lab(pg); L.menu('Learn', 'How-to guides…'); pg.wait_for_timeout(600)
    pg.locator('article, .howto-card').filter(has_text='Small office').first.get_by_role('button', name='Start').first.click(); pg.wait_for_timeout(2500)
    g = pg.locator('aside.guide2'); g.get_by_role('button', name='Connect it by hand').click(); mine = g.get_by_role('region', name='Connect it yourself'); expect(mine).to_be_visible()
    n = len(board()['cables']); pg.screenshot(path=str(ART / 'atlas-v72-guide-built.png')); mine.get_by_role('button').click(); pg.wait_for_timeout(900)
    lst = g.get_by_role('region', name='Modules and cable for this step'); expect(lst).to_be_visible(); left = n - len(board()['cables']); assert left >= 1
    pg.screenshot(path=str(ART / 'atlas-v72-guide-byhand.png'))
    # Ctrl+Z puts the links back without credit; a reload offers to put them back; "Do it for me" really connects them
    pg.keyboard.press('Control+z'); pg.wait_for_timeout(1200); assert len(board()['cables']) == n; expect(g).to_contain_text('0 by you'); expect(mine).to_be_visible()
    pg.keyboard.press('Control+y'); pg.wait_for_timeout(1200); assert len(board()['cables']) < n; expect(lst).to_be_visible(); pg.keyboard.press('Control+z'); pg.wait_for_timeout(1200); expect(mine).to_be_visible()
    mine.get_by_role('button').click(); pg.wait_for_timeout(900); g.get_by_role('button', name='Do it for me').first.click(); pg.wait_for_timeout(900); assert len(board()['cables']) == n, 'put back'
    st = g.get_by_role('button', name=re.compile('Patch 7 devices'))
    if not st.count(): g.get_by_role('button', name=re.compile('^Cabling')).click()
    st.click(); mine.get_by_role('button').click(); pg.wait_for_timeout(1500); assert len(board()['cables']) < n
    pg.reload(); pg.wait_for_selector('main.builder'); left = pg.get_by_role('region', name='Unfinished links'); expect(left).to_be_visible(); pg.screenshot(path=str(ART / 'atlas-v72-resume-links.png'))
    left.get_by_role('button', name='Put them back').click(); expect(left).to_have_count(0); pg.wait_for_timeout(700); assert len(board()['cables']) == n
    pg.keyboard.press('Control+z'); expect(left).to_be_visible(); left.get_by_role('button', name='Leave them out').click(); expect(left).to_have_count(0); assert len(board()['cables']) < n
    # starting the guide again starts clean, whatever was connected by hand or done before
    def start():
        L.menu('Learn', 'How-to guides…'); pg.wait_for_timeout(600); pg.locator('article, .howto-card').filter(has_text='Small office').first.get_by_role('button', name='Start').first.click(); pg.wait_for_timeout(2500)
    start(); first = g.locator('.g2-title small').inner_text(); g.get_by_role('button', name='Connect it by hand').click(); mine.get_by_role('button').click(); pg.wait_for_timeout(900)
    g.get_by_role('button', name='Do it for me').first.click(); pg.wait_for_timeout(900); g.get_by_role('button', name=re.compile('^Back to the current step')).click()
    g.get_by_role('button', name='Do it for me').first.click(); pg.wait_for_timeout(900)
    assert g.locator('.g2-title small').inner_text() != first; start(); assert g.locator('.g2-title small').inner_text() == first, (g.locator('.g2-title small').inner_text(), first)
    assert not errs, errs
    # phone
    ph = b.new_page(viewport={'width': 390, 'height': 844}); ph.goto(URL + '#optics'); ph.wait_for_timeout(1200)
    for t in ['Lessons', 'Which module?', 'Modules', 'Devices by speed']:
        ph.get_by_role('tab', name=t, exact=True).click(); ph.wait_for_timeout(200); assert ph.evaluate('document.documentElement.scrollWidth<=innerWidth'), t
    ph.screenshot(path=str(ART / 'atlas-v72-phone.png')); b.close()
print('v72 optics page, manual fitting, tray modules and guide links by hand: passed')
