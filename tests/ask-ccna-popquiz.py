"""End-to-end Chrome proof for Ask Network Atlas (BGP + alternatives, Home network device-benefit builder),
CCNA 200-301 Study Plan, and live inline Pop Quizzes with "Show me the answer" inside GuidePanel2.
Run from Terminal.app: scripts/run-browser-suite.sh ask-ccna-popquiz uiaudit guide guidedcurriculum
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

    # 1. Open Ask Network Atlas from top Learn menu and ask the BGP + alternatives question
    page.get_by_role('button', name='Learn ▾', exact=True).click()
    page.get_by_role('menuitem', name='Ask Network Atlas — BGP, Home build & Q&A', exact=True).click()
    coach = page.locator('.coach-panel')
    expect(coach).to_be_visible(timeout=8000)
    hdr = coach.locator('header h3').first
    assert hdr.evaluate('e => [getComputedStyle(e).fontSize, getComputedStyle(e).fontWeight]') == ['15px', '650']
    buttons_ok(page, 'Ask Coach')

    inp = coach.get_by_label('Ask a networking question', exact=True)
    inp.fill('what is bgp, how do i set it up, when do i need it, why would a company need it? difference between bgp and alternatives')
    coach.get_by_role('button', name='Ask', exact=True).click()
    card_txt = coach.locator('.coach-card').inner_text()
    assert 'Border Gateway Protocol' in card_txt and 'OSPF' in card_txt and 'Static' in card_txt, card_txt[:300]

    # 2. Ask to build a home network -> compare device tiers & benefits -> build unconfigured with step-by-step guide
    inp.fill("let's build a home network and tell me why you chose those protocols and options of devices. what benefit do i get?")
    coach.get_by_role('button', name='Ask', exact=True).click()
    expect(coach.locator('.coach-home-tiers')).to_be_visible()
    coach.get_by_role('radio', name='Essential Home', exact=True).click()
    assert 'Fastest 5-minute setup' in coach.locator('.coach-tier-detail').inner_text()
    coach.get_by_role('radio', name='Managed Home', exact=True).click()
    assert 'Whole-home roaming coverage' in coach.locator('.coach-tier-detail').inner_text()
    coach.get_by_role('button', name='Build unconfigured & guide me step-by-step', exact=True).click()

    # 3. Verify Home network built on map + GuidePanel2 opens with live inline Pop Quiz & "Show me the answer"
    guide = page.locator('aside.guide2')
    expect(guide).to_be_visible(timeout=10000)
    pop = guide.locator('.g2-popquiz')
    expect(pop).to_be_visible()
    q1 = pop.locator('.g2-popquiz-q').inner_text()
    pop.get_by_role('button', name='Reveal answer', exact=True).click()
    expect(pop.locator('.g2-popquiz-ans')).to_be_visible()
    pop.get_by_role('button', name='Next question ↻', exact=True).click()
    assert pop.locator('.g2-popquiz-q').inner_text() != q1

    # 4. Open CCNA 200-301 Study Plan -> verify 6 domains, readiness update, & 10-Q Mock Quiz
    page.get_by_role('button', name='Learn ▾', exact=True).click()
    page.get_by_role('menuitem', name='CCNA 200-301 Study Plan (Labs + Pop Quizzes)', exact=True).click()
    expect(coach).to_be_visible(timeout=8000)
    assert coach.locator('.drill-decks button').count() == 6
    coach.get_by_role('button', name='I don’t know — show me the answer', exact=True).click()
    expect(coach.locator('.drill-feedback')).to_be_visible()
    assert 'Answer revealed' in coach.locator('.drill-feedback').inner_text()
    assert '1/60 questions checked' in coach.locator('.coach-readiness').inner_text()

    # 4b. Day-by-Day CCNA Journey (Lesson 1 -> Complete & Next -> Lesson 2) + Anki Flashcards flip/rate
    coach.get_by_role('tab', name='Day-by-Day Journey (0/20)', exact=True).click()
    journey_card = coach.get_by_label('CCNA Day-by-Day Bootcamp Journey', exact=True)
    expect(journey_card).to_be_visible()
    assert 'Lesson 1 of 20' in journey_card.inner_text()
    journey_card.get_by_role('button', name='Complete & Next lesson ▸', exact=True).click()
    assert 'Lesson 2 of 20' in journey_card.inner_text()

    coach.get_by_role('tab', name='Anki Flashcards (0/48)', exact=True).click()
    fc_card = coach.get_by_label('CCNA Spaced-Repetition Flashcards', exact=True)
    expect(fc_card).to_be_visible()
    fc_card.get_by_role('button', name='Show answer', exact=True).click()
    expect(fc_card.locator('.coach-flash-back')).to_be_visible()
    fc_card.get_by_role('button', name='Easy (Mastered) ✓', exact=True).click()
    assert '1/48 mastered' in fc_card.inner_text()

    # 5. Start 10-question cross-domain CCNA Mock Quiz -> reveal answer -> advance to Q2
    coach.get_by_role('button', name='Take 10-Q CCNA Mock', exact=True).click()
    mock_card = coach.get_by_label('CCNA Mock Quiz', exact=True)
    expect(mock_card).to_be_visible()
    assert 'Question 1 of 10' in mock_card.inner_text()
    mock_card.get_by_role('button', name='I don’t know — show me the answer', exact=True).click()
    expect(mock_card.locator('.drill-feedback')).to_be_visible()
    mock_card.get_by_role('button', name='Next mock question ▸', exact=True).click()
    assert 'Question 2 of 10' in mock_card.inner_text()
    assert not lab.errors, lab.errors
    ctx.close()
    browser.close()
print('ask-ccna-popquiz: ok')
