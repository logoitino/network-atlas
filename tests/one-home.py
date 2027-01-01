"""v85: every action has one home (docs/UI-STRUCTURE.md). Presses every entry of the menu bar, Learn ▾ and the top bar, and every
button of the map's own frame, on a working board, and compares what each one did. Two that did the same thing fail, and so do two
buttons with the same name in the frame of one screen, and two buttons of one page that save the same file or go to the same place.
Then the other half: nothing may be merged out of reach. At every level, on a desktop and on a phone, the build tools, the health
check, the lessons, the exams and the floor plans must open. ATLAS_HTML tests another build; ATLAS_JOBS sets how many browsers run."""
import collections, importlib.util, json, os, pathlib, re, sys
from concurrent.futures import ProcessPoolExecutor
from playwright.sync_api import sync_playwright
H = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('readable', H / 'readable-text.py'); R = importlib.util.module_from_spec(spec); sys.path.insert(0, str(H)); spec.loader.exec_module(R)

# A repeat that is meant to be there needs its reason here.
SAME_ACTION = [
    ({'File ▸ Export ▸ Packet Tracer file (.pkt) (turn on in Settings)', 'File ▸ Settings…'}, 'the file type is off until you turn it on there; the entry says so'),
    ({'View ▸ Build tools', 'View ▸ Workspace ▸ Float configure', 'View ▸ Workspace ▸ Maximize configure'}, 'moving the panel opens it first, so you see it move'),
    ({'Labs ▸ Activities ▸ Open activity…', 'Labs ▸ Activities ▸ Create / import activity (author)…'}, 'the author view adds Create and Export'),
    ({'File ▸ New project… (Project Studio)', 'Project Studio'}, 'one starts a new project, the other goes back to the one you have'),
    ({'File ▸ Save & recent projects…', 'Projects'}, 'people look for Save in the File menu'),
    ({'Playback', 'Simulation'}, 'switching to Simulation opens its controls; the tab only shows them'),
    ({'Labs ▸ Guide me through a difficult setup…', 'Search'}, 'the same search box, opened on the guided setups'),
]
SAME_NAME = {}
CATALOG = ('Device', 'Cable', 'Load lab', 'Build a real place', 'Scenario', 'Walk me through it')   # lists of gear, labs and lessons: each line is a different thing. Every other submenu is opened and pressed
PAGES = ('studio/plan', 'studio/design', 'studio/materials', 'studio/build', 'studio/handover', 'plans', 'exams', 'arcade', 'optics', 'visuals', 'exercises')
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

def opened(c, screen, store):
    """the screen as it is after the first click: a saved lab a few minutes old is greeted by a Welcome back card, which the first press closes. What a press did must not include that"""
    pg = c.fresh(screen, store); pg.wait_for_timeout(250)
    if pg.locator('.welcome-back').count(): pg.evaluate("()=>window.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))"); pg.wait_for_timeout(200)
    return pg

def job(a):
    kind, where, part, of, store = a; out = []
    with sync_playwright() as p:
        b = R.launch(p); c = R.Crawl(b, 'desktop', 1440, 900); pg = None
        def start():
            nonlocal pg
            pg = opened(c, 'network', store)
            if kind == 'menu': c.top(where)
            if kind == 'learn': pg.get_by_role('button', name='Learn ▾', exact=True).click(); pg.wait_for_timeout(200)
        loc = {'menu': lambda: c.items(), 'learn': lambda: pg.locator('.learn-pop button'), 'frame': lambda: pg.locator(FRAME)}[kind]
        start(); n = loc().count()
        for i in range(part, n, of):
            if i != part: start()
            e = loc().nth(i); name = e.evaluate(NAME) if kind == 'frame' else e.locator('.mi-label').inner_text() if kind == 'menu' else e.inner_text()
            full = name if kind == 'frame' else ('Learn ▾' if kind == 'learn' else where) + ' ▸ ' + name
            if name.startswith(SKIP) or e.is_disabled(): continue
            if e.get_attribute('aria-haspopup'):
                if kind != 'menu' or name.startswith(CATALOG): continue
                e.click(); pg.wait_for_timeout(200); k = pg.locator('.menu-list').last.locator(':scope > li > button').count()
                for j in range(k):
                    if j: start(); loc().nth(i).click(); pg.wait_for_timeout(200)
                    x = pg.locator('.menu-list').last.locator(':scope > li > button').nth(j); sub = x.locator('.mi-label').inner_text()
                    if x.is_disabled() or x.get_attribute('aria-checked') == 'true' or sub.startswith(SKIP): continue
                    s0 = pg.evaluate(LOOK); got = []; pg.on('download', lambda f: got.append(f.suggested_filename)); x.click(); pg.wait_for_timeout(700)
                    out.append((kind, f'{full} ▸ {sub}', ' | '.join(['save ' + f for f in got] + [d for d in [did(s0, pg.evaluate(LOOK))] if d])))
                continue
            s0 = pg.evaluate(LOOK)
            try: e.click(timeout=3000)
            except Exception: continue   # covered by another panel
            pg.wait_for_timeout(700); d = did(s0, pg.evaluate(LOOK)); out.append((kind, full, d))
        b.close()
    return out

def page(a):
    """one page: two of its buttons that save the same file, or lead to the same place (its step list and its Back / Next row may)"""
    where, store = a; by = collections.defaultdict(set)
    with sync_playwright() as p:
        b = R.launch(p); c = R.Crawl(b, 'desktop', 1440, 900); q = '#root button:not(nav.workspaces *):not(.menu-bar *):not(.v31-hud *):not(.bd-tabs *):not(.st-nav *):not(.st-steps *):not(header.pl-tools *):visible'
        pg = opened(c, where, store); pg.wait_for_timeout(500); n = min(pg.locator(q).count(), 60)
        for i in range(n):
            e = pg.locator(q).nth(i)
            try: name = e.evaluate(NAME)
            except Exception: break
            if not re.search(r'export|download|save|open|back|→|←|▸|plans?$|studio|builder|build|go to|center', name, re.I) or e.is_disabled(): continue
            got = []; pg.on('download', lambda f: got.append(f.suggested_filename)); h = pg.evaluate('location.hash')
            try: e.click(timeout=2500)
            except Exception: continue
            pg.wait_for_timeout(900); h2 = pg.evaluate('location.hash')
            for f in got: by['saves ' + f].add(name)
            if h2 != h and not re.search(r'^(Practice|Open|Start) ', name) and h2 != '#network': by['goes to ' + h2].add(name)   # the map opens on a different lesson or lab each time
            pg = opened(c, where, store); pg.wait_for_timeout(300)
        b.close()
    return [f'{where}: ' + ', '.join(f'“{x}”' for x in sorted(l)) + ' ' + d for d, l in by.items() if len(l) > 1]

def reach(a):
    """what every learner must be able to open, whatever their level and screen"""
    tag, size, tier, store = a; bad = []; store = json.dumps({**json.loads(store), 'atlas.onboarding.v1': json.dumps({'tier': tier, 'experience': {'basic': 'new', 'more': 'some', 'all': 'engineer'}[tier]})})
    with sync_playwright() as p:
        b = R.launch(p); c = R.Crawl(b, tag, *size); at = f'{tag}, level {tier}'
        def check(what, f):
            try: f()
            except Exception as e: bad.append(f'{at}: {what} cannot be opened ({str(e).splitlines()[0][:90]})')
        def tools():
            pg = opened(c, 'network', store); pg.locator('.tools-open:visible, .hud-stepper button:visible, .v31-hud button:visible:text-is("Show tools")').first.click(timeout=15000); pg.get_by_role('complementary', name='Build workflow').wait_for(timeout=15000)
            hide = pg.get_by_role('button', name='Hide tools', exact=True)
            if tag == 'desktop' and hide.count(): hide.click(); pg.wait_for_timeout(400); assert pg.evaluate("()=>document.activeElement!==document.body"), 'the focus is lost when the tools close'
        def health(screen, view=None):
            def go():
                pg = opened(c, screen, store); pg.wait_for_timeout(300)
                if view: pg.get_by_label('Workspace view', exact=True).select_option(view); pg.wait_for_timeout(700)
                pg.evaluate("()=>document.activeElement?.blur()"); pg.keyboard.press('Alt+k'); h = pg.locator('.check-panel .health-head'); h.wait_for(timeout=15000); q = h.bounding_box(); assert q and q['height'] > 30 and q['y'] + q['height'] <= size[1], f'not in view: {q}'
            return go
        def learn(words, sel):
            def go(): pg = opened(c, 'network', store); pg.get_by_role('button', name='Learn ▾', exact=True).click(timeout=15000); pg.locator('.learn-pop button').filter(has_text=re.compile('^' + words)).first.click(timeout=15000); pg.locator(sel).first.wait_for(timeout=15000)
            return go
        def exams():
            pg = opened(c, 'network', store); t = pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Exam Center', exact=True)
            if t.count() and t.is_visible(): t.click()
            elif pg.get_by_label('Workspace', exact=True).is_visible(): pg.get_by_label('Workspace', exact=True).select_option('exams')
            else: learn('Certification Exam Center', '[aria-label="Certification Exam Center"]')(); return
            pg.get_by_label('Certification Exam Center').first.wait_for(timeout=15000)
        def plans(): pg = opened(c, 'studio/plan', store); pg.get_by_role('group', name='Studio workspace').get_by_role('button', name='Floor Plans').click(timeout=15000); pg.locator('.plans').wait_for(timeout=15000)
        check('the build tools', tools); check('the lessons', learn('Learning path', '[aria-label="Learning path"]')); check('the exams', exams); check('the floor plans from Project Studio', plans)
        for s, v in (('network', None), ('network', '3d'), ('datacenter', None), ('datacenter', 'floor'), ('world', None)): check(f'the health check in {s}{" " + v if v else ""}', health(s, v))
        b.close()
    return bad

def names(a):
    screen, store = a
    with sync_playwright() as p:
        b = R.launch(p); c = R.Crawl(b, 'desktop', 1440, 900); opened(c, screen, store); c.pg.wait_for_timeout(300)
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
        bad += [x for o in ex.map(page, [(s, store) for s in PAGES]) for x in o]
        bad += [x for o in ex.map(reach, [(t, z, l, store) for t, z in (('desktop', (1440, 900)), ('phone', (390, 844))) for l in ('basic', 'more', 'all')]) for x in o]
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
    print('\n'.join(bad)); print(f'{len(res)} entries and buttons pressed: ' + ('each action has one home, and every level and screen reaches it' if not bad else f'{len(bad)} problems')); sys.exit(bool(bad))
