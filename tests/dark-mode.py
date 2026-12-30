"""Dark mode (v82): the choice in Settings, the Learn menu and the command palette; kept after a reload with no light flash; "Same as my
computer" follows the computer; the 3D views and the diagram follow; exported drawings stay on white paper; and the light look is the
default and measures the same as the stylesheets say."""
import json, os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL
from playwright.sync_api import sync_playwright, expect
ART = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas-qa')); ART.mkdir(parents=True, exist_ok=True)
LOOK = "()=>document.documentElement.dataset.look"
BG = "s=>{const e=document.querySelector(s);return getComputedStyle(e).backgroundColor}"
lum = lambda c: sum(k * v for k, v in zip((.2126, .7152, .0722), map(float, re.findall(r'[\d.]+', c)[:3]))) / 255

with sync_playwright() as p:
    b = launch(p); ctx = b.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True); pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(12000)
    # 1. light unless chosen, even on a computer set to dark
    assert pg.evaluate(LOOK) == 'light'
    pg.emulate_media(color_scheme='dark'); pg.reload(); pg.wait_for_selector('main.builder'); assert pg.evaluate(LOOK) == 'light', 'the default never changes by itself'
    pg.emulate_media(color_scheme='light'); L.load('Campus core / access'); pg.wait_for_timeout(600)
    # 2. Settings: three choices, the change is at once
    light = pg.evaluate(BG, '.device-tray'); assert lum(light) > .85, light
    L.menu('File', 'Settings…'); g = pg.get_by_role('radiogroup', name='Appearance'); expect(g.get_by_role('radio', name='Light')).to_have_attribute('aria-checked', 'true')
    g.get_by_role('radio', name='Dark').click(); assert pg.evaluate(LOOK) == 'dark'; expect(g.get_by_role('radio', name='Dark')).to_have_attribute('aria-checked', 'true')
    pg.screenshot(path=str(ART / 'dark-settings.png')); pg.keyboard.press('Escape')
    dark = pg.evaluate(BG, '.device-tray'); assert lum(dark) < .2, dark
    # 3. kept after a reload, and set before anything is painted
    pg.add_init_script("new MutationObserver(()=>{if(document.body&&!window.__first)window.__first=document.documentElement.dataset.look}).observe(document,{childList:true,subtree:true})")
    pg.reload(); pg.wait_for_selector('main.builder'); assert pg.evaluate(LOOK) == 'dark' and pg.evaluate('()=>window.__first') == 'dark', 'dark before the first paint'
    # 4. same as my computer
    pg.wait_for_timeout(400); L.menu('File', 'Settings…'); pg.get_by_role('radio', name='Same as my computer').click(); assert pg.evaluate(LOOK) == 'light'
    pg.emulate_media(color_scheme='dark'); pg.wait_for_function("()=>document.documentElement.dataset.look==='dark'"); pg.emulate_media(color_scheme='light'); pg.wait_for_function("()=>document.documentElement.dataset.look==='light'"); pg.keyboard.press('Escape')
    # 5. from any screen: Learn menu; and the command palette
    pg.get_by_role('button', name='Learn ▾', exact=True).click(); pg.get_by_role('menuitem', name='Appearance: switch light / dark').click(); assert pg.evaluate(LOOK) == 'dark'
    pg.keyboard.press('Control+k'); pg.locator('.cmd-palette input').fill('light mode'); pg.locator('.cmd-palette [role=option]', has_text='Light mode').first.click(); assert pg.evaluate(LOOK) == 'light'
    pg.keyboard.press('Control+k'); pg.locator('.cmd-palette input').fill('dark mode'); pg.locator('.cmd-palette [role=option]', has_text='Dark mode').first.click(); assert pg.evaluate(LOOK) == 'dark'
    # 6. drawings that leave the app are on white paper: no names, no filter, the same file as in the light look
    pg.locator('.v31-hud select').first.select_option(label='Diagram'); pg.wait_for_selector('svg.diagram-svg'); pg.wait_for_timeout(900)
    def svg():
        with pg.expect_download() as d: pg.get_by_role('button', name='Export SVG', exact=True).click()
        return Path(d.value.path()).read_text()
    a = svg(); assert 'var(--d-' not in a and 'filter' not in a, 'plain colours'
    pg.evaluate("()=>{localStorage.setItem('atlas.theme','light')}"); pg.reload(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(500)
    if not pg.locator('svg.diagram-svg').count(): pg.locator('.v31-hud select').first.select_option(label='Diagram'); pg.wait_for_selector('svg.diagram-svg')
    pg.wait_for_timeout(900); assert sorted(set(re.findall(r'#[0-9a-fA-F]{6}\b', a))) == sorted(set(re.findall(r'#[0-9a-fA-F]{6}\b', svg()))), 'the same colours in both looks'
    pg.evaluate("()=>{document.documentElement.dataset.look='dark'}"); pg.emulate_media(media='print'); assert lum(pg.evaluate(BG, '.device-tray')) > .85, 'a printed page is on white paper'; pg.emulate_media(media='screen'); pg.evaluate("()=>{document.documentElement.dataset.look='light'}")
    # 7. the 3D bench follows at once, without a reload
    pg.locator('.v31-hud select').first.select_option(label='3D bench'); pg.wait_for_selector('canvas'); pg.wait_for_timeout(2500)
    corner = lambda: pg.evaluate("""()=>{const c=[...document.querySelectorAll('.map-stage canvas,.scene canvas')].find(e=>e.offsetWidth>400),r=c.getBoundingClientRect();return [r.left+r.width*.55,r.top+r.height*.3]}""")
    def shade():
        from PIL import Image; import io
        x, y = corner(); im = Image.open(io.BytesIO(pg.screenshot())).convert('L'); return im.getpixel((int(x), int(y)))
    s1 = shade(); pg.get_by_role('button', name='Learn ▾', exact=True).click(); pg.get_by_role('menuitem', name='Appearance: switch light / dark').click(); pg.wait_for_timeout(1500); s2 = shade()
    assert s1 - s2 > 60, ('the 3D studio dims with the page', s1, s2)
    # 8. phone
    p2 = b.new_context(viewport={'width': 390, 'height': 844}).new_page(); p2.add_init_script("localStorage.setItem('atlas.theme','dark')"); L2 = Lab(p2); p2.wait_for_timeout(500); assert p2.evaluate(LOOK) == 'dark' and L2.no_hscroll(); p2.screenshot(path=str(ART / 'dark-phone.png'))
    # 9. as the live app runs: a sandboxed frame without storage, on a page that marks itself dark. Light until asked, then dark, and nothing breaks
    host = ART / 'host.html'; host.write_text(f'<!doctype html><html><body style="margin:0"><iframe sandbox="allow-scripts" style="border:0;width:1440px;height:900px" src="{URL}#network"></iframe></body></html>')
    p3 = b.new_context(viewport={'width': 1440, 'height': 900}, color_scheme='dark').new_page(); bad = []; p3.on('pageerror', lambda e: bad.append(str(e))); p3.goto(host.as_uri()); fr = p3.frame_locator('iframe'); fr.locator('main.builder').wait_for(timeout=60000); f3 = p3.frames[-1]
    assert f3.evaluate("()=>{try{localStorage.length;return 'open'}catch{return 'blocked'}}") == 'blocked'
    f3.evaluate("()=>{document.documentElement.dataset.theme='dark'}"); assert f3.evaluate(LOOK) == 'light' and lum(f3.evaluate(BG, '.device-tray')) > .85, 'the host page being dark is not a choice'
    fr.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='File', exact=True).click(); fr.locator('.menu-list button', has_text='Settings').first.click(); expect(fr.locator('.settings-dlg')).to_contain_text('opens in light each time')
    fr.get_by_role('radio', name='Dark').click(); assert f3.evaluate(LOOK) == 'dark' and lum(f3.evaluate(BG, '.device-tray')) < .2; assert not bad, bad
    # 10. no glaring patches: hardly anything on a dark screen is near white
    from PIL import Image; import io
    def bright(q, over=215): im = Image.open(io.BytesIO(q.screenshot())).convert('L').resize((480, 300)); h = im.histogram(); return sum(h[over:]) / sum(h)
    p4 = b.new_context(viewport={'width': 1440, 'height': 900}).new_page(); p4.add_init_script("localStorage.setItem('atlas.theme','dark')"); L4 = Lab(p4); L4.load('Campus core / access'); p4.wait_for_timeout(700); L4.menu('Insert', 'Optics tray (drag an optic into a cage)'); p4.wait_for_selector('.dnd-optics-tray'); p4.wait_for_timeout(400)
    seen = {'optics tray': bright(p4)}; p4.wait_for_timeout(700); p4.evaluate("location.hash='datacenter'"); p4.wait_for_timeout(1500); slab = p4.locator('.staging-area').first.evaluate('e=>getComputedStyle(e).fill'); assert lum(slab) < .4, ('the staging bench is a dark surface', slab)
    for h in ('datacenter', 'world', 'plans', 'studio', 'studio/materials', 'exams', 'exercises', 'arcade', 'optics', 'career', 'network/path', 'network/academy'):
        p4.goto('about:blank'); p4.goto(URL + '#' + h); p4.wait_for_timeout(1500); seen[h] = bright(p4)
    assert max(seen.values()) < .045, {k: round(v, 3) for k, v in seen.items() if v >= .045}
    p4.goto('about:blank'); p4.goto(URL + '#network/path'); p4.wait_for_selector('progress'); t = p4.locator('progress').first.evaluate("e=>getComputedStyle(e).backgroundColor"); assert lum(t) < .35, ('an empty bar looks empty', t)
    assert not L.errors and not L2.errors, (L.errors, L2.errors)
    b.close()
print('dark mode: Settings, Learn menu, command palette, kept after reload before first paint, follows the computer, 3D follows, exports on white paper, phone: passed')
