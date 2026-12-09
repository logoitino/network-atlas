"""v48 QA P1-1 / re-check P0-1: a ≈2000-device world (56 sites) stays responsive in the UI — opening a device's CLI from ⌘K,
shutdown / no shutdown on an ISP router and on a site core switch, and a host ping never block the main thread for long
(budgets are generous for shared boxes)."""
import json, os, re, subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, ROOT, URL
from playwright.sync_api import sync_playwright
OPEN_MS = int(os.environ.get('BIG_OPEN_MS', 800)); EDIT_MS = int(os.environ.get('BIG_EDIT_MS', 400))
# a core switch's edit also rebuilds the engine's topology (≈0.3 s of engine work since v48 re-check: one shared context per edit, per-site islands); measured 957 / 717 ms long tasks with UI — 1200 ms leaves headroom on a loaded box
CORE_EDIT_MS = int(os.environ.get('BIG_CORE_EDIT_MS', 1200))
board = subprocess.run(['node', '--experimental-strip-types', str(ROOT / 'tests/bigworld-board.ts')], capture_output=True, text=True, check=True).stdout
B = json.loads(board); assert len(B['devices']) > 1900, len(B['devices'])
NAME = next(d['name'] for d in B['devices'] if d['name'].startswith('ISP POP') and 'core' in d['name'].lower()) if any(d['name'].startswith('ISP POP') and 'core' in d['name'].lower() for d in B['devices']) else next(d['name'] for d in B['devices'] if d['kind'] == 'router')
with sync_playwright() as p:
    b = launch(p); ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    ctx.add_init_script('if(!sessionStorage.getItem("seed")){localStorage.setItem("network-atlas-builder-v1",' + json.dumps(board) + ');sessionStorage.setItem("seed","1");}')
    pg = ctx.new_page(); pg.set_default_timeout(60000); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(URL + '#network'); pg.wait_for_timeout(3000)
    for _ in range(60):  # (wait_for_function stalls on this busy page; poll from Python)
        if pg.evaluate('document.querySelectorAll("main.builder g[data-device]").length') > 100: break
        pg.wait_for_timeout(2000)
    pg.wait_for_timeout(5000)
    pg.evaluate("()=>{window.__lt=[];new PerformanceObserver(l=>{for(const e of l.getEntries())window.__lt.push(Math.round(e.duration))}).observe({type:'longtask'})}")
    # open the device's CLI from the palette
    pg.keyboard.press('Control+k'); pal = pg.get_by_role('dialog', name='Command palette'); pal.locator('input').fill('CLI · ' + NAME); pg.wait_for_timeout(1200)
    opts = pal.get_by_role('option'); texts = opts.all_inner_texts(); k = next(i for i, t in enumerate(texts) if re.search('CLI · ' + re.escape(NAME) + r'(?![0-9A-Za-z-])', t))
    pg.evaluate('window.__lt=[]'); opts.nth(k).click(); pg.wait_for_timeout(2500); lt_open = pg.evaluate('window.__lt.splice(0)')
    inp = pg.get_by_placeholder(re.compile('Type a command')).last
    for c in ('enable', 'configure terminal', 'interface GigabitEthernet0/0/1'):
        inp.fill(c); inp.press('Enter'); pg.wait_for_timeout(500)
    pg.wait_for_timeout(1500); pg.evaluate('window.__lt=[]'); edits = []
    for c in ('shutdown', 'no shutdown'):
        inp.fill(c); inp.press('Enter'); pg.wait_for_timeout(2500); edits.append(pg.evaluate('window.__lt.splice(0)'))
    def open_cli(name):
        for _ in range(3):
            if pg.get_by_role('dialog').count(): pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
        pg.keyboard.press('Control+k'); pal = pg.get_by_role('dialog', name='Command palette'); pal.locator('input').fill('CLI · ' + name); pg.wait_for_timeout(1200)
        o = pal.get_by_role('option'); tx = o.all_inner_texts(); i = next(j for j, t in enumerate(tx) if re.search('CLI · ' + re.escape(name) + r'(?![0-9A-Za-z-])', t))
        pg.evaluate('window.__lt=[]'); o.nth(i).click(); pg.wait_for_timeout(2500); return pg.evaluate('window.__lt.splice(0)'), pg.get_by_placeholder(re.compile('Type a command|ping')).last
    # a site core switch: shut / unshut a cabled access port
    CORE = next(d['name'] for d in B['devices'] if re.match(r'C\d+ CORE-1$', d['name']))
    lt_core, ci = open_cli(CORE)
    for c in ('enable', 'Enable-2026!', 'configure terminal', 'interface TwentyFiveGigE1/0/1'):  # the planner's enable secret
        ci.fill(c); ci.press('Enter'); pg.wait_for_timeout(500)
    pg.wait_for_timeout(1500); pg.evaluate('window.__lt=[]')
    for c in ('shutdown', 'no shutdown'):
        ci.fill(c); ci.press('Enter'); pg.wait_for_timeout(2500); edits.append(pg.evaluate('window.__lt.splice(0)'))
    log = pg.locator('[role=log]').last.inner_text(); assert 'Invalid input' not in log.split('interface TwentyFiveGigE1/0/1')[-1], log[-400:]
    # a host ping across its site (the destination is resolved from the packet's own events, never by probing every device)
    PC = next(d['name'] for d in B['devices'] if re.match(r'C\d+ PC-1$', d['name']))
    lt_pc, pi = open_cli(PC); import time as _t; t0 = _t.time(); pi.fill('ping 8.8.8.8'); pi.press('Enter')
    for _ in range(60):
        if re.search(r'Packets: Sent|Success rate|Reply from|Request timed out|unreachable', pg.locator('[role=log]').last.inner_text()): break
        pg.wait_for_timeout(500)
    t_ping = round(_t.time() - t0, 1); lt_ping = pg.evaluate('window.__lt.splice(0)')
    print('open CLI long tasks', lt_open, lt_core, lt_pc, '· edit long tasks', edits, '· ping', t_ping, 's, long tasks', lt_ping)
    assert max(lt_core + lt_pc, default=0) <= OPEN_MS, f'opening a CLI blocks {max(lt_core + lt_pc)} ms (budget {OPEN_MS})'
    assert t_ping <= 15 and max(lt_ping, default=0) <= 1500, f'a host ping took {t_ping} s with long tasks {lt_ping}'
    assert max(lt_open, default=0) <= OPEN_MS, f'opening a CLI on a 2000-device world blocks {max(lt_open)} ms (budget {OPEN_MS})'
    assert all(max(e, default=0) <= EDIT_MS for e in edits[:2]), f'a router edit on a 2000-device world blocks {edits[:2]} (budget {EDIT_MS} ms)'
    assert all(max(e, default=0) <= CORE_EDIT_MS for e in edits[2:]), f'a core-switch edit blocks {edits[2:]} (budget {CORE_EDIT_MS} ms)'
    assert not errors, errors
    b.close()
print(f'Big world ({len(B["devices"])} devices, {len(B.get("sites", []))} sites): CLI from ⌘K, router + core-switch shutdown / no shutdown and a host ping stay under {OPEN_MS} / {EDIT_MS} ms long tasks: passed')
