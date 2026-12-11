"""Unified Apple screen transitions & procedural Skill Drills studio (browser proof):
1. Each workspace tab click triggers exactly one shared view transition (no hashchange double-fire).
2. Jumping from Project Studio (Builder unmounted) into Skill Drills opens DrillStudio cleanly with zero dropped clicks.
3. DrillStudio meets Apple button/header rules, shows Why + Verify CLI + Common trap on answer, generates fresh reps,
   and transitions straight into live Protocol Lab / hands-on labs.
Run from Terminal.app: scripts/run-browser-suite.sh screen-transitions uiaudit guidedcurriculum studio
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from _consistency import buttons_ok
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = launch(p)
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page = ctx.new_page()
    lab = Lab(page, 'network')
    page.wait_for_selector('main.builder', timeout=15000)

    vt = lambda: page.evaluate('(window.__atlasViewChanges || {n: 0}).n')

    # 1. Workspace buttons trigger exactly ONE view transition per click (no double transition from hashchange)
    n0 = vt()
    nav = page.get_by_role('navigation', name='Lab workspaces')
    nav.get_by_role('button', name='Project Studio', exact=True).click()
    expect(page.locator('main.studio')).to_be_visible(timeout=10000)
    page.wait_for_timeout(200)
    assert vt() == n0 + 1, f'expected 1 view transition to Project Studio, got {vt() - n0}'

    # 2. From Project Studio Design step -> click a protocol Skill Drill button (Builder was unmounted!)
    page.get_by_role('button', name='Design it →', exact=True).click()
    expect(page.locator('.st-drills')).to_be_visible(timeout=8000)
    page.locator('.st-drills button').first.click()
    expect(page.locator('.drill-studio')).to_be_visible(timeout=10000)
    page.wait_for_timeout(250)

    # 3. Verify Apple button & panel header consistency inside DrillStudio
    hdr = page.locator('.drill-studio header h3').first
    assert hdr.evaluate('e => [getComputedStyle(e).fontSize, getComputedStyle(e).fontWeight]') == ['15px', '650']
    buttons_ok(page, 'Skill drills')

    # 4. Complete a rep -> switch CLI vendor -> verify multi-angle feedback -> Next rep generates fresh variation
    p1 = page.locator('.drill-prompt').inner_text()
    page.get_by_label('CLI vendor syntax', exact=True).select_option('juniper')
    page.locator('.drill-choices button').first.click()
    fb = page.locator('.drill-feedback')
    expect(fb).to_be_visible()
    fb_text = fb.inner_text()
    assert 'Why:' in fb_text and 'Verify on real gear (Junos):' in fb_text and 'Common field trap:' in fb_text, fb_text

    n1 = vt()
    page.get_by_role('button', name='Next rep ↻', exact=True).click()
    page.wait_for_timeout(200)
    assert vt() > n1, 'Next rep uses shared view transition'
    p2 = page.locator('.drill-prompt').inner_text()
    assert p2 != p1, ('Next rep should generate a fresh question', p1, p2)

    # 4b. Keyboard rapid repetition in adaptive Mixed review (press '1' then 'Enter')
    page.locator('.drill-decks button', has_text='Mixed review').click()
    page.wait_for_timeout(200)
    p3 = page.locator('.drill-prompt').inner_text()
    page.keyboard.press('1')
    expect(page.locator('.drill-feedback')).to_be_visible()
    assert page.locator('.drill-prompt').inner_text() == p3, 'answering in Mixed review keeps the current question on screen while reading feedback'
    page.keyboard.press('Enter')
    page.wait_for_timeout(200)
    assert page.locator('.drill-prompt').inner_text() != p3, 'Enter advances to next rep cleanly'

    # 5. Switch to Routing deck and launch its matching live lab smoothly
    page.locator('.drill-decks button', has_text='Routing:').click()
    page.wait_for_timeout(200)
    page.get_by_role('button', name='Compare routing protocols ▸', exact=True).click()
    expect(page.locator('.plab')).to_be_visible(timeout=8000)
    assert not lab.errors, lab.errors
    ctx.close()
    browser.close()
print('screen-transitions: ok')
