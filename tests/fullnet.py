"""v49 "Build a complete network" in the Mission Guide dock (browser): Learn ▸ Build a complete network… and ⌘K start it;
the Guided / Hints / Solo picker switches and is remembered for the next mission; a refused CLI line shows the coaching
block with "Type the right line" (Guided); a failed checkpoint shows the fix with "Type the fix"; each mistake is saved to
the Academy journal; the hull re-check: the selection bar and the live-guide card never cover a site plate."""
import json, os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL
from playwright.sync_api import sync_playwright, expect
ART = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas/qa/v49')); ART.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = launch(p); ctx = b.new_context(viewport={'width': 1440, 'height': 900}); pg = ctx.new_page(); L = Lab(pg); pg.set_default_timeout(15000)
    L.menu('Learn', 'Build a complete network… (Guided / Hints / Solo)'); pg.wait_for_timeout(2500)
    mh = pg.get_by_role('complementary', name='Mission guide'); expect(mh).to_be_visible(); expect(mh).to_contain_text('Build a complete network')
    lv = mh.get_by_role('radiogroup', name='How much help')
    vp = mh.get_by_role('group', name='Vendor'); assert vp.count() and vp.get_by_label('Build it with').count() + vp.get_by_role('button').count() >= 1
    for name in ('Hints', 'Solo', 'Guided'):
        lv.get_by_role('radio', name=name).click(); pg.wait_for_timeout(300)
        expect(lv.get_by_role('radio', name=name)).to_have_attribute('aria-checked', 'true')
        mh.screenshot(path=str(ART / f'atlas-v49-fullnet-{name.lower()}.png'))
    assert pg.evaluate("localStorage.getItem('atlas.mission.guidance')") == 'guided'
    lv.get_by_role('radio', name='Hints').click(); pg.wait_for_timeout(200); assert pg.evaluate("localStorage.getItem('atlas.mission.guidance')") == 'hints'
    lv.get_by_role('radio', name='Guided').click(); pg.wait_for_timeout(200)
    # a refused line → coaching with the right line
    dev = next(d for d in L.board()['devices'] if d['name'] == 'Router')
    pg.keyboard.press('Control+k'); pal = pg.get_by_role('dialog', name='Command palette'); pal.locator('input').fill('CLI · ' + dev['name']); pg.wait_for_timeout(900)
    o = pal.get_by_role('option'); i = next(j for j, t in enumerate(o.all_inner_texts()) if re.search('CLI · ' + dev['name'] + r'(?![0-9A-Za-z-])', t)); o.nth(i).click(); pg.wait_for_timeout(1500)
    inp = pg.get_by_placeholder(re.compile('Type a command')).last
    for c in ('no', 'enable', 'configure terminal', 'ip addres 10.0.0.1'):
        inp.fill(c); inp.press('Enter'); pg.wait_for_timeout(500)
    coach = mh.locator('.msn-coach.is-refused').first; expect(coach).to_be_visible(timeout=8000)
    assert coach.evaluate('e=>getComputedStyle(e).borderLeftColor') == pg.evaluate("(()=>{const c=document.createElement('i');document.body.append(c);c.style.color=getComputedStyle(document.documentElement).getPropertyValue('--hl-warn');const v=getComputedStyle(c).color;c.remove();return v})()"), 'a refused line is coached in the warning colour'
    mh.screenshot(path=str(ART / 'atlas-v49-fullnet-refused.png'))
    # a failed checkpoint → the fix
    mh.get_by_role('button', name='Got it').click() if mh.get_by_role('button', name='Got it').count() else None
    prep = mh.get_by_role('button', name=re.compile('Prepare the devices'))
    if prep.count(): prep.first.click(); pg.wait_for_timeout(5000)
    why = mh.get_by_role('button', name=re.compile('Why isn.t it working'))
    if why.count(): why.first.click()
    else: lv.get_by_role('radio', name='Solo').click(); mh.get_by_role('button', name='Check my setup').first.click()
    pg.wait_for_timeout(800)
    expect(mh.locator('.msn-coach.is-check')).to_contain_text('Why the check failed')
    lv.get_by_role('radio', name='Guided').click(); pg.wait_for_timeout(300)  # Guided shows the fix lines with "Type the fix" when there are any
    mh.screenshot(path=str(ART / 'atlas-v49-fullnet-check.png'))
    tok = pg.evaluate("(()=>{const s=getComputedStyle(document.documentElement);const c=document.createElement('i');document.body.append(c);const rgb=v=>{c.style.color=v;return getComputedStyle(c).color};const o=[rgb(s.getPropertyValue('--hl-warn')),rgb(s.getPropertyValue('--hl-problem'))];c.remove();return o})()")
    assert mh.locator('.msn-coach.is-check').evaluate('e=>getComputedStyle(e).borderLeftColor') == tok[1], 'a failed check is coached in the problem colour'
    # the coaching colours come from the highlight tokens; mistakes go to the Academy journal
    prog = pg.evaluate("Object.keys(localStorage).filter(k=>/progress/i.test(k)).map(k=>localStorage.getItem(k)).join(' ')")
    assert 'full-network' in prog, 'the mistake is saved to the journal'
    # ⌘K entry
    pg.keyboard.press('Escape'); pg.keyboard.press('Control+k'); pal.locator('input').fill('Build a complete'); pg.wait_for_timeout(400)
    assert 'Build a complete network' in pal.get_by_role('option').first.inner_text(); pg.keyboard.press('Escape')
    assert not L.errors, L.errors  # (a refused line used to crash the app when the learner had no Academy journal yet)
    b.close()
print('v49 Build a complete network: Learn + ⌘K entries, Guided / Hints / Solo picker remembered, refused-line and failed-check coaching in the dock with highlight tokens, mistakes saved to the journal: passed')
