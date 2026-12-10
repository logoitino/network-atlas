"""v49 workspace reachability (browser): at the "I know some" tier ('more') every workspace — World included — is in the top
bar; at the first-day tier ('basic') a visible "Show everything" control sits next to the workspace buttons and reveals them
all; World is always reachable from ⌘K."""
import json, os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, URL
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    b = launch(p)
    for tier in ('more', 'basic', 'all'):
        ctx = b.new_context(viewport={'width': 1440, 'height': 900})
        ctx.add_init_script("if(%r!=='basic'&&!sessionStorage.getItem('s')){" % tier + "localStorage.setItem('atlas.onboarding.v1',JSON.stringify({tier:'%s',experience:'%s',firstRun:{step:0,done:true}}));localStorage.setItem('network-atlas-first-run','1');sessionStorage.setItem('s','1');}" % (tier, {'basic':'new','more':'some','all':'engineer'}[tier]))
        pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        if tier == 'basic':  # the real first-day path: the start screen's "I'm new to networking"
            ctx.clear_cookies(); pg.goto(URL + '#start'); pg.evaluate('localStorage.clear()'); pg.goto(URL + '#start'); pg.wait_for_timeout(500)
            import re as _re; pg.get_by_role('dialog', name='Welcome to Network Atlas').get_by_role('button', name=_re.compile("^I'm new to networking")).click(); pg.wait_for_timeout(1200)
        else:
            pg.goto(URL + '#network')
        pg.wait_for_selector('main.builder'); pg.wait_for_timeout(600)
        nav = pg.get_by_role('navigation', name='Lab workspaces'); world = nav.get_by_role('button', name='World', exact=True); more = nav.get_by_role('button', name='Show everything')
        if tier in ('more', 'all'):
            expect(world).to_be_visible(); assert more.count() == 0, f'{tier}: nothing is tucked away'
        else:
            assert world.count() == 0, 'basic keeps the top bar minimal'
            expect(more).to_be_visible(); more.click(); pg.wait_for_timeout(300)
            expect(world).to_be_visible(); assert more.count() == 0
            assert json.loads(pg.evaluate("localStorage.getItem('atlas.onboarding.v1')"))['tier'] == 'all'
        # World from ⌘K at any tier
        pg.keyboard.press('Control+k'); pal = pg.get_by_role('dialog', name='Command palette'); pal.locator('input').fill('World'); pg.wait_for_timeout(300)
        pal.get_by_role('option').filter(has_text='World — the 3D city').first.click(); pg.wait_for_function("()=>location.hash==='#world'"); pg.wait_for_selector('.world-view')
        assert not errs, errs
        ctx.close()
    b.close()
print('v49 workspaces: World in the top bar at "I know some", a visible "Show everything" at the first-day tier that reveals every workspace, World always in ⌘K: passed')
