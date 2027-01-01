"""v85: every action has one home (docs/UI-STRUCTURE.md). Presses every entry of the menu bar, Learn ▾ and the top bar, and every
button of the map's own frame, on a working board, and compares what each one did. Two that did the same thing fail, and so do two
buttons with the same name in the frame of one screen. ATLAS_HTML tests another build; ATLAS_JOBS sets how many browsers run."""
import collections, importlib.util, json, os, pathlib, sys
from concurrent.futures import ProcessPoolExecutor
from playwright.sync_api import sync_playwright
H = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('readable', H / 'readable-text.py'); R = importlib.util.module_from_spec(spec); sys.path.insert(0, str(H)); spec.loader.exec_module(R)

# A repeat that is meant to be there needs its reason here.
SAME_ACTION = [
    ({'File ▸ New project… (Project Studio)', 'Project Studio'}, 'one starts a new project, the other goes back to the one you have'),
    ({'File ▸ Save & recent projects…', 'Projects'}, 'people look for Save in the File menu'),
    ({'Playback', 'Simulation'}, 'switching to Simulation opens its controls; the tab only shows them'),
    ({'Labs ▸ Guide me through a difficult setup…', 'Search'}, 'the same search box, opened on the guided setups'),
]
SAME_NAME = {}
SKIP = ('New workspace', 'Save to file', 'Open project file', 'Restore previous', 'Undo', 'Redo', 'Delete', 'Back', 'Forward', 'Discover')   # change or replace the board, or open a file window
LOOK = """()=>{const vis=e=>{const q=e.getBoundingClientRect();return q.width>2&&q.height>2&&getComputedStyle(e).visibility==='visible'};
 const panels=[...document.querySelectorAll('[role=dialog],[role=region],[role=alertdialog],main[aria-label],section[aria-label],aside[aria-label]')].filter(vis);
 return {hash:location.hash,panels:panels.map(e=>e.getAttribute('aria-label')||'').filter(x=>x&&!/Welcome back|Live guide|What just happened/.test(x)).sort(),
  tab:[...document.querySelectorAll('[role=tab][aria-selected=true]')].filter(vis).map(e=>e.innerText.trim()).sort(),
  text:Object.fromEntries(panels.filter(e=>e.getAttribute('aria-label')).map(e=>[e.getAttribute('aria-label'),e.innerText.replace(/\\d+/g,'#').slice(0,160)])),
  held:[...document.querySelectorAll('[aria-pressed=true]')].filter(vis).map(e=>(e.getAttribute('aria-label')||e.innerText).trim().slice(0,40)).sort()}}"""
FRAME = 'nav.workspaces button:visible, .v31-hud > :not(.menu-bar) button:visible, .tool-rail button:visible, .ws-grip button:visible, .tray-side button:visible, .bd-tabs button:visible, .map-stage > button:visible'
NAME = "e=>(e.getAttribute('aria-label')||e.innerText||e.title||'').trim().replace(/\\s+/g,' ')"

def did(a, b):
    """what a press changed: a place, a panel, a tab or a tool. '' when nothing a reader would notice"""
    out = []
    if a['hash'] != b['hash']: out.append('go ' + b['hash'])
    new = sorted((collections.Counter(b['panels']) - collections.Counter(a['panels'])).elements()); gone = sorted((collections.Counter(a['panels']) - collections.Counter(b['panels'])).elements())
    out += [f'open {x}: ' + b['text'].get(x, '') for x in new] + [f'close {x}' for x in gone]
    out += ['tab ' + x for x in sorted((collections.Counter(b['tab']) - collections.Counter(a['tab'])).elements())]
    if not out: out += ['hold ' + x for x in sorted(set(b['held']) - set(a['held']))]
    return ' | '.join(out)

def job(a):
    kind, where, part, of, store = a; out = []
    with sync_playwright() as p:
        b = R.launch(p); c = R.Crawl(b, 'desktop', 1440, 900); pg = None
        def start():
            nonlocal pg
            pg = c.fresh('network', store); pg.wait_for_timeout(250)
            if pg.locator('.welcome-back').count(): pg.mouse.click(700, 860); pg.wait_for_timeout(150)
            if kind == 'menu': c.top(where)
            if kind == 'learn': pg.get_by_role('button', name='Learn ▾', exact=True).click(); pg.wait_for_timeout(200)
        loc = {'menu': lambda: c.items(), 'learn': lambda: pg.locator('.learn-pop button'), 'frame': lambda: pg.locator(FRAME)}[kind]
        start(); n = loc().count()
        for i in range(part, n, of):
            if i != part: start()
            e = loc().nth(i); name = e.evaluate(NAME) if kind == 'frame' else e.locator('.mi-label').inner_text() if kind == 'menu' else e.inner_text()
            full = name if kind == 'frame' else ('Learn ▾' if kind == 'learn' else where) + ' ▸ ' + name
            if name.startswith(SKIP) or e.is_disabled() or e.get_attribute('aria-haspopup'): continue
            s0 = pg.evaluate(LOOK)
            try: e.click(timeout=3000)
            except Exception: continue   # covered by another panel
            pg.wait_for_timeout(700); d = did(s0, pg.evaluate(LOOK)); out.append((kind, full, d))
        b.close()
    return out

def names(a):
    screen, store = a
    with sync_playwright() as p:
        b = R.launch(p); c = R.Crawl(b, 'desktop', 1440, 900); c.fresh(screen, store); c.pg.wait_for_timeout(500)
        l = c.pg.locator(FRAME).evaluate_all('(l)=>l.map(' + NAME + ')'); b.close()
    return [f'{screen}: “{n}” is there {k} times' for n, k in collections.Counter(x for x in l if x).items() if k > 1 and n not in SAME_NAME]

if __name__ == '__main__':
    with sync_playwright() as p:
        b = R.launch(p); c = R.Crawl(b, 'desktop', 1440, 900); c.fresh('network')
        top = 'Labs' if c.pg.get_by_role('menuitem', name='Help', exact=True).count() else 'File'   # builds before v85 keep Load lab in File
        c.top(top); c.pg.locator('.menu-list').last.get_by_role('menuitem', name='Load lab', exact=True).click(); c.pg.wait_for_timeout(250); c.pg.locator('.menu-list').last.get_by_role('menuitem', name=R.CAMPUS, exact=True).click()
        c.pg.wait_for_function("()=>(localStorage.getItem('network-atlas-builder-v1')??'').includes('core-1')"); store = c.store(); c.fresh('network', store)
        tops = c.pg.locator('[role=menubar] > .menu-top > [role=menuitem]').all_inner_texts(); b.close()
    jobs = [('menu', t, k, 3, store) for t in tops for k in range(3)] + [('learn', '', k, 4, store) for k in range(4)] + [('frame', '', k, 6, store) for k in range(6)]
    with ProcessPoolExecutor(int(os.environ.get('ATLAS_JOBS', 6))) as ex:
        res = [x for o in ex.map(job, jobs) for x in o]; bad = [x for o in ex.map(names, [(s, store) for s in ('network', 'datacenter', 'world', 'plans')]) for x in o]
    assert len(res) > 80, f'only {len(res)} entries were pressed'
    for group in (('menu', 'learn'), ('frame',), ('menu', 'learn', 'nav')):   # a menu entry may repeat a tool button (the menu bar lists every tool, for the keyboard), never a top-bar button
        by = collections.defaultdict(list)
        bar = ('Home', 'Network Builder', 'Data Center', 'World', 'Project Studio', 'Exam Center', 'Search', 'Projects', 'Feedback')
        for kind, full, d in res:
            if d and (kind in group or 'nav' in group and full.split(':')[0] in bar): by[d].append(full)
        for d, l in by.items():
            l = sorted(set(l))
            if len(l) > 1 and not any(set(l) <= s for s, _ in SAME_ACTION): bad.append('same result: ' + ', '.join(f'“{x}”' for x in l) + f'  ({d[:110]})')
    bad = list(dict.fromkeys(bad))
    print('\n'.join(bad)); print(f'{len(res)} entries and buttons pressed: ' + ('each action has one home' if not bad else f'{len(bad)} repeats')); sys.exit(bool(bad))
