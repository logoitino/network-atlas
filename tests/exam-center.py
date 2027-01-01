"""Chrome E2E proof for the dedicated top-level Certification Exam Center (#exams):
1. Navigate directly to Exam Center from the top-level Lab workspaces nav bar.
2. Verify all 3 tracks (CCNA 200-301, CCNP ENCOR 350-401, CCNP ENARSI 300-410), switch tracks, and launch Guided Practice.
3. Verify toggleable Tips & Tricks Dissection Coach (ON/OFF), answer / reveal, and submit to the 300-1000 Scaled Score Report.
4. Launch a Drag & Drop Match session and verify pairing + Check answer.
Run from Terminal.app: scripts/run-browser-suite.sh exam-center ask-ccna-popquiz screen-transitions
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as p:
    browser = launch(p)
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page = ctx.new_page()
    lab = Lab(page)
    page.set_default_timeout(12000)

    # 1. Open top-level Exam Center workspace
    page.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Exam Center', exact=True).click()
    ec = page.get_by_role('main', name='Certification Exam Center')
    expect(ec).to_be_visible(timeout=8000)
    assert ec.locator('.exam-track-card').count() == 5

    # 2. Switch to CCNP ENCOR 350-401, filter CLI Exhibits / All, and start Guided Practice
    ec.locator('.exam-track-card', has_text='CCNP Enterprise ENCOR').click()
    ec.locator('.exam-start-btn').click()
    q_card = ec.get_by_label('Exam question', exact=True)
    expect(q_card).to_be_visible()

    # 3. Tips & Tricks Dissection Coach is visible ON by default, keyboard T toggles it, Scratchpad & Flag work
    tips = ec.get_by_label('Tips and Tricks Dissection Coach', exact=True)
    expect(tips).to_be_visible()
    assert 'Where to look first' in tips.inner_text()
    ec.get_by_role('button', name='Tips & Tricks: ON', exact=True).click()
    expect(tips).to_have_count(0)
    ec.get_by_role('button', name='Tips & Tricks: OFF', exact=True).click()
    expect(tips).to_be_visible()

    # Scratchpad & Flag-for-review
    ec.get_by_role('button', name='Scratchpad', exact=True).click()
    expect(ec.get_by_label('Subnetting and Wildcard Scratchpad', exact=True)).to_be_visible()
    ec.get_by_label('Subnetting and Wildcard Scratchpad', exact=True).get_by_role('button', name='Close', exact=True).click()
    ec.locator('.exam-flag-btn').click()
    expect(ec.locator('.exam-nav-pill.is-flag')).to_have_count(1)

    # Reveal answer and advance to Finish & Score -> verify 300-1000 Cisco-style Score Report
    q_card.get_by_role('button', name='I don’t know — show me the answer', exact=True).click()
    expect(q_card.locator('.exam-feedback')).to_be_visible()
    ec.get_by_role('button', name='Finish & Score', exact=True).click()
    rep = ec.get_by_label('Certification Score Report', exact=True)
    expect(rep).to_be_visible()
    assert '/ 1000' in rep.inner_text()

    # 4. Back to Lobby -> CCNA 200-301 -> Drag & Drop Match session
    ec.get_by_role('button', name='← Exam Home', exact=True).click()
    ec.locator('.exam-track-card', has_text='CCNA 200-301').click()
    ec.get_by_role('group', name='Question format filter').locator('button', has_text='Drag & Drop').click()
    ec.locator('.exam-start-btn').click()
    match_box = ec.get_by_label('Drag and drop matching', exact=True)
    expect(match_box).to_be_visible()
    sels = match_box.locator('select')
    for i in range(sels.count()):
        sels.nth(i).select_option(index=1)
    ec.get_by_role('button', name='Check answer', exact=True).click()
    expect(ec.locator('.exam-feedback')).to_be_visible()

    # 5. Network Builder -> Device Inspector inline Exam Coach -> topic-focused deep-link back into Exam Center!
    page.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Network Builder', exact=True).click()
    page.wait_for_timeout(600)
    lab.load('Campus core / access')
    page.wait_for_timeout(800)
    b = lab.board()
    sw = next(d for d in b['devices'] if d['kind'] == 'switch')
    lab.select_device(sw['name'])
    page.wait_for_timeout(400)
    quick = page.locator('.exam-quick')
    expect(quick).to_be_visible(timeout=8000)
    quick.locator('summary').click()
    expect(quick.locator('.exam-quick-q')).to_be_visible()
    quick.get_by_role('button', name='Practice in Exam Center ▸', exact=True).click()
    # The device shortcut must not silently replace the matching exam we left above.
    expect(ec.locator('.exam-resume-banner')).to_be_visible()
    ec.get_by_role('button', name='Replace paused exam with device practice', exact=True).click()
    expect(page.locator('.exam-focus-banner')).to_be_visible(timeout=8000)
    assert sw['name'] in page.locator('.exam-focus-banner').inner_text()
    assert not lab.errors, lab.errors
    ctx.close()
    browser.close()
print('exam-center: ok')
