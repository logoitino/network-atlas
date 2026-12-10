"""Task 0 (Ian, 2026-12-10): "i open up the cable tester toolbox and i then later choose to open up an exercise, it … keeps the screen
on the toolbox". A context switch puts every open tool away (src/ui/contextSwitch.ts):
A) cable certifier open → Learn ▸ Guided exercises → start the first one: the exercise panel is in front, no dock, nothing covers it;
A2) the same with the dock popped out; A3) the same with Path, lengths & budgets open;
B) the top-bar Learn ▾ ▸ Guided exercises catalog: the exercise opens with no dock (a dock saved on Test & tools comes back closed);
C) File ▸ New workspace clears the dock and the armed Automatic cable; D) File ▸ New project… and back: no dock;
E) Data Center view: armed tools and the Path panel go, the dock may stay (a view switch is light);
F) guard: in Simulation mode, loading a lab keeps the Simulation dock."""
import re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

DOCK = 'main.builder .bottom-dock'

def certifier(L):
    L.menu('Analyze', 'Test & tools', 'Cable certifier'); L.page.wait_for_timeout(300)
    expect(L.page.get_by_role('region', name='Cable certifier')).to_be_visible()

def auto_checked(L):
    """Insert ▸ Automatic cable's check mark (the tray tile is only shown on the Cables shelf)"""
    L.page.get_by_role('menubar', name='Builder menu').get_by_role('menuitem', name='Insert', exact=True).click()
    v = L.page.locator('.menu-list').last.get_by_role('menuitem', name='Automatic cable', exact=True).get_attribute('aria-checked')
    L.page.keyboard.press('Escape'); L.page.wait_for_timeout(150); return v

def exercise_in_front(pg, why):
    panel = pg.get_by_role('dialog', name='Exercise panel'); expect(panel.locator('.lg-tasks')).to_be_visible()
    assert pg.get_by_role('region', name='Cable certifier').count() == 0, (why, 'the certifier is put away')
    assert pg.locator(DOCK).count() == 0, (why, 'the dock is closed')
    assert pg.locator('main.builder .path-host').count() == 0, (why, 'no right-side panel covers the exercise')
    hits = pg.evaluate("""()=>{const g=document.querySelector('.lab-guide');if(!g)return ['no panel'];const bad=[];
      for(const sel of ['header','.lg-body']){const e=g.querySelector(sel);if(!e){bad.push('missing '+sel);continue;}const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+Math.min(r.height/2,200);
        const at=document.elementFromPoint(x,y);if(!at||!g.contains(at))bad.push(sel+' covered by '+(at?at.className||at.tagName:'nothing'));}return bad}""")
    assert not hits, (why, hits)

def open_panel(L):
    L.menu('Learn'); L.page.locator('.menu-list').last.get_by_role('menuitem', name=re.compile(r'^Guided exercises')).click(); L.page.wait_for_timeout(400)
    expect(L.page.get_by_role('dialog', name='Exercise panel')).to_be_visible()

def start_first_exercise(L):
    # the item carries its ⌥G shortcut in a <kbd>, so its accessible name is "Guided exercises⌥G": L.menu matches exactly, use a prefix
    L.menu('Learn'); L.page.locator('.menu-list').last.get_by_role('menuitem', name=re.compile(r'^Guided exercises')).click(); L.page.wait_for_timeout(300)
    panel = L.page.get_by_role('dialog', name='Exercise panel'); expect(panel).to_be_visible()
    panel.locator('.lg-catalog li button').first.click(); L.page.wait_for_timeout(700)

with sync_playwright() as p:
    b = launch(p)
    def fresh():
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce'); pg = ctx.new_page(); pg.set_default_timeout(10000)
        L = Lab(pg); L.load('Campus core / access'); pg.wait_for_timeout(800); return ctx, pg, L
    errors = []

    # A) certifier → start an exercise from the Builder's Learn menu
    ctx, pg, L = fresh(); certifier(L); start_first_exercise(L); exercise_in_front(pg, 'A'); errors += L.errors; ctx.close()

    # A2) the same with the dock popped out (a floating dock sits above the exercise panel)
    ctx, pg, L = fresh(); certifier(L)
    pg.locator(DOCK).get_by_role('button', name='Pop out the bottom dock').click(); pg.wait_for_timeout(300)
    assert pg.locator(DOCK).get_attribute('data-dock-mode') == 'floating'
    start_first_exercise(L); exercise_in_front(pg, 'A2'); errors += L.errors; ctx.close()

    # A3) the same with Path, lengths & budgets open (the right-side panel hides the exercise panel)
    ctx, pg, L = fresh(); certifier(L); L.menu('Analyze', 'Path, lengths & budgets…'); pg.wait_for_timeout(400)
    assert pg.locator('main.builder .path-host').count() == 1, 'the Path panel opened'
    start_first_exercise(L); exercise_in_front(pg, 'A3'); errors += L.errors; ctx.close()

    # A4) checker finding: the How-to library shares the right-side host (z 12) that covers the exercise panel (z 8)
    ctx, pg, L = fresh(); L.menu('Learn', 'How-to guides…'); pg.wait_for_timeout(400)
    expect(pg.get_by_role('region', name='How-to guides')).to_be_visible()
    start_first_exercise(L); exercise_in_front(pg, 'A4')
    assert pg.get_by_role('region', name='How-to guides').count() == 0, 'A4: starting an exercise closes the How-to library'
    errors += L.errors; ctx.close()

    # A5) checker re-check: the saved exercise state outlives the exercise. Start one, leave it by loading a lab, open the certifier
    #     in a popped-out dock (z 40, above the panel), reopen the exercise panel: this is a new context, so the certifier goes
    ctx, pg, L = fresh(); start_first_exercise(L); L.load('Campus core / access'); pg.wait_for_timeout(600)
    assert pg.get_by_role('dialog', name='Exercise panel').count() == 0, "A5: loading another lab closes the old exercise's panel"
    certifier(L)
    pg.locator(DOCK).get_by_role('button', name='Pop out the bottom dock').click(); pg.wait_for_timeout(300)
    open_panel(L)
    assert pg.get_by_role('region', name='Cable certifier').count() == 0, 'A5: an exercise left behind is not resumed: the certifier goes'
    assert pg.locator(DOCK).count() == 0, 'A5: the floating dock no longer covers the exercise panel'
    errors += L.errors; ctx.close()

    # A6) reopening the panel during a running exercise only uncovers it: the learner's certifier stays
    ctx, pg, L = fresh(); start_first_exercise(L); certifier(L)
    pg.get_by_role('dialog', name='Exercise panel').get_by_role('button', name='Close exercise panel').click(); pg.wait_for_timeout(300)
    open_panel(L)
    expect(pg.get_by_role('region', name='Cable certifier')).to_be_visible()
    errors += L.errors; ctx.close()

    # B) top-bar Learn ▾ ▸ Guided exercises (the Builder unmounts, then restores the dock from localStorage)
    ctx, pg, L = fresh(); certifier(L)
    pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Learn ▾').click(); pg.get_by_role('menuitem', name='Guided exercises').click()
    cat = pg.get_by_role('region', name='Guided exercise catalog'); expect(cat).to_be_visible()
    cat.get_by_role('button', name=re.compile(r'^Open .+ in Network Builder$')).first.click(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(900)
    exercise_in_front(pg, 'B'); errors += L.errors; ctx.close()

    # C) certifier + Automatic cable armed → File ▸ New workspace
    ctx, pg, L = fresh(); certifier(L); L.menu('Insert', 'Automatic cable'); pg.wait_for_timeout(200)
    assert auto_checked(L) == 'true', 'Automatic cable is armed'
    L.menu('File', 'New workspace'); pg.wait_for_timeout(400)
    assert pg.locator(DOCK).count() == 0, 'C: New workspace closes the dock'
    assert auto_checked(L) == 'false', 'C: New workspace disarms Automatic cable'
    errors += L.errors; ctx.close()

    # D) certifier → File ▸ New project… → back to the Network Builder
    ctx, pg, L = fresh(); certifier(L); L.menu('File', 'New project… (Project Studio)'); pg.wait_for_timeout(800)
    assert pg.locator('main.builder').count() == 0, 'D: Project Studio is showing'
    pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Network Builder', exact=True).click(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(700)
    assert pg.locator(DOCK).count() == 0, 'D: the Builder comes back without the old toolbox'
    errors += L.errors; ctx.close()

    # E) certifier + Path panel + Automatic cable → Data Center: armed tools and the covering panel go; the dock may stay (light switch)
    ctx, pg, L = fresh(); certifier(L); L.menu('Analyze', 'Path, lengths & budgets…'); L.menu('Insert', 'Automatic cable'); pg.wait_for_timeout(300)
    assert pg.locator('main.builder .path-host').count() == 1 and auto_checked(L) == 'true'
    pg.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Data Center', exact=True).click(); pg.wait_for_timeout(1200)
    assert pg.locator('main.builder .path-host').count() == 0, 'E: the Path panel is put away'
    assert auto_checked(L) == 'false', 'E: Automatic cable is disarmed'
    errors += L.errors; ctx.close()

    # F guard) Simulation mode: loading a lab keeps the Simulation dock
    ctx, pg, L = fresh(); pg.get_by_role('button', name='Simulation', exact=True).last.click(); pg.wait_for_timeout(500)
    sel = f'{DOCK} [role=tab][aria-selected=true]'
    assert pg.locator(sel).inner_text().startswith('Simulation')
    L.load('Campus core / access'); pg.wait_for_timeout(600)
    assert pg.locator(DOCK).count() == 1 and pg.locator(sel).inner_text().startswith('Simulation'), 'F: the Simulation dock stays'
    errors += L.errors; ctx.close()

    assert not errors, errors
    b.close()
print('Context switch: exercise (docked, floating, Path open, catalog), New workspace, New project, Data Center, Simulation guard: passed')
