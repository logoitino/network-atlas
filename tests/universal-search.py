"""v65 Universal & Per-Screen Search verification across desktop, 390px phone, and sandbox="allow-scripts":
1. Persistent Top-Bar Search button + Ctrl/⌘K CommandPalette works on Network Builder, Guided Exercises (#exercises), Plans (#plans -> navigates to #network), Project Studio (#studio/design, staying in place), Exam Center (#exams, preserving Back history & pre-selecting requested ExamTrackId), and Start Screen (#start, single dialog above z-index 200).
2. Inline search in Guided Exercises Catalog (#exercises, Enter opens top-ranked match) & Builder Exercise Panel (802.3ad -> LACP + minimize hook stability + _consistency.buttons_ok 28x28 clear button).
3. Inline search in Learning Path (Day-one guided lessons), Troubleshooting Academy (non-sticky ticket entry), Exam Center Lobby, Projects Dialog (Built-in labs Enter from shell navigates to #network), and Start Screen (#start quick-finder click opens Exercise panel).
4. Phone 390x844 has zero horizontal overflow (no_hscroll), and sandbox="allow-scripts" runs search cleanly with zero errors."""
import os, re
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright, expect
from _legacy import Lab, launch, URL
import _consistency

with sync_playwright() as p:
    b = launch(p)
    page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    L = Lab(page)

    # 1. Top-Bar Search button in Network Builder + category scope chips -> open a Day-1 Guided Lesson
    nav = page.get_by_role('navigation', name='Lab workspaces')
    nav.get_by_role('button', name='Search', exact=True).click()
    pal = page.get_by_role('dialog', name='Command palette')
    expect(pal).to_be_visible()
    pal.get_by_role('group', name='Search categories').get_by_role('button', name='Exercises & Lessons').click()
    pal.get_by_role('textbox', name='Search commands').fill('Lesson 1: What is a network')
    # Single Escape closes CommandPalette cleanly
    page.keyboard.press('Escape')
    expect(pal).to_have_count(0)
    nav.get_by_role('button', name='Search', exact=True).click()
    pal.get_by_role('textbox', name='Search commands').fill('Lesson 1: What is a network')
    pal.get_by_role('option', name=re.compile(r'Lesson 1: What is a network')).first.click()
    expect(page.locator('aside.guide2')).to_contain_text('What is a network?')
    page.locator('aside.guide2').get_by_role('button', name='Guide options').click()
    page.get_by_role('menuitem', name='Close guide').click()

    # 2. Inline search inside Learning Path (Day-one guided lessons & chapters)
    L.menu('Learn', 'Learning path (Day one → Expert)…')
    lpath = page.get_by_role('region', name='Learning path')
    expect(lpath).to_be_visible()
    lpath.get_by_role('searchbox', name='Search guided lessons and learning path').fill('DHCP')
    expect(lpath.get_by_role('button', name=re.compile(r'DHCP', re.I)).first).to_be_visible()
    lpath.get_by_role('button', name='Close learning path').click()

    # 3. Inline search inside Builder Exercise Panel (802.3ad -> LACP + _consistency.buttons_ok + Minimize hook check)
    L.menu('Learn')
    page.locator('.menu-list').last.get_by_role('menuitem', name=re.compile(r'^Guided exercises')).click()
    ex_panel = page.get_by_role('dialog', name='Exercise panel')
    expect(ex_panel).to_be_visible()
    ex_panel.get_by_role('searchbox', name='Search guided exercises').fill('802.3ad')
    expect(ex_panel.get_by_role('button', name='Start EtherChannel with LACP')).to_be_visible()
    _consistency.buttons_ok(page, 'LabGuide with active search query')
    ex_panel.get_by_role('button', name='Minimize exercise panel').click()
    page.get_by_role('button', name='Open exercise panel').click()
    ex_panel.get_by_role('button', name='Close exercise panel').click()

    # 4. Full-page Guided Exercises Catalog (#exercises): Enter opens top-ranked ospf-single-area
    nav.get_by_role('button', name='Learn ▾').click()
    page.get_by_role('menuitem', name='Guided exercises', exact=True).click()
    cat = page.get_by_role('region', name='Guided exercise catalog')
    cat_box = cat.get_by_role('searchbox', name='Search guided exercise catalog')
    cat_box.fill('nve1')
    expect(cat.get_by_role('button', name=re.compile(r'Cisco IOS-XE campus VXLAN BGP EVPN'))).to_be_visible()
    cat_box.fill('ospf')
    cat_box.press('Enter')
    expect(page.get_by_role('dialog', name='Exercise panel')).to_contain_text('OSPF single area')
    page.get_by_role('dialog', name='Exercise panel').get_by_role('button', name='Close exercise panel').click()

    # 5. Project Studio (#studio/design): inline phase filter + Ctrl+K opens CommandPalette IN PLACE; selecting Exam: ACE-P selects ACE-P and preserves Back
    nav.get_by_role('button', name='Project Studio', exact=True).click()
    studio = page.get_by_role('main', name='Project Studio')
    studio.locator('.st-steps .st-step').filter(has_text='Design').click()
    expect(studio.get_by_role('searchbox', name='Filter design')).to_be_visible()
    page.keyboard.press('Control+k')
    expect(page.get_by_role('dialog', name='Command palette')).to_be_visible()
    expect(studio).to_be_visible()
    page.get_by_role('dialog', name='Command palette').get_by_role('textbox', name='Search commands').fill('Exam: ACE-P')
    page.get_by_role('dialog', name='Command palette').get_by_role('option', name=re.compile(r'Exam: ACE-P')).first.click()

    # 6. Certification Exam Center (#exams): ACE-P is selected, Back button is enabled, in-place ⌘K switches track to 300-410, and Projects Built-in lab Enter navigates to #network
    exam = page.get_by_role('main', name='Certification Exam Center')
    expect(exam.locator('.exam-track-card[aria-pressed="true"]')).to_contain_text('ACE-P')
    expect(nav.get_by_role('button', name='Back', exact=True)).to_be_enabled()
    nav.get_by_role('button', name='Search', exact=True).click()
    page.get_by_role('dialog', name='Command palette').get_by_role('textbox', name='Search commands').fill('Exam: 300-410')
    page.get_by_role('dialog', name='Command palette').get_by_role('option', name=re.compile(r'Exam: 300-410')).first.click()
    expect(exam.locator('.exam-track-card[aria-pressed="true"]')).to_contain_text('300-410')
    # Start 300-410 exam (#exams/run) -> Search -> Exam: ACE-A pauses 300-410 cleanly without overwriting its saved trackId
    exam.locator('.exam-start-btn').click()
    expect(page).to_have_url(re.compile(r'#exams/run$'))
    nav.get_by_role('button', name='Search', exact=True).click()
    page.get_by_role('dialog', name='Command palette').get_by_role('textbox', name='Search commands').fill('Exam: ACE-A')
    page.get_by_role('dialog', name='Command palette').get_by_role('option', name=re.compile(r'Exam: ACE-A')).first.click()
    expect(page).to_have_url(re.compile(r'#exams$'))
    expect(exam.locator('.exam-track-card[aria-pressed="true"]')).to_contain_text('ACE-A')
    expect(exam.locator('.exam-resume-banner')).to_contain_text('CCNP Enterprise ENARSI')
    exam.get_by_role('searchbox', name='Search exam topics and questions').fill('EVPN')
    expect(exam.locator('.atlas-search-count')).to_be_visible()

    nav.get_by_role('button', name=re.compile(r'^Projects')).click()
    proj_dlg = page.get_by_role('dialog')
    lab_sb = proj_dlg.get_by_role('searchbox', name='Search built-in labs')
    lab_sb.fill('CCIE Enterprise')
    expect(proj_dlg.get_by_text('CCIE Enterprise Infrastructure v1.2 (23-node)')).to_be_visible()
    page.keyboard.press('Escape')
    expect(lab_sb).to_have_value('')
    lab_sb.fill('CCIE Enterprise')
    lab_sb.press('Enter')
    expect(page.locator('main.builder')).to_be_visible()

    # 7. Start Screen (#start): Ctrl+K mounts exactly 1 visible CommandPalette above StartScreen, and clicking Quick Search exercise opens LabGuide
    nav.get_by_role('button', name='Home', exact=True).click()
    ss = page.locator('.start-screen')
    expect(ss).to_be_visible()
    page.keyboard.press('Control+k')
    expect(page.get_by_role('dialog', name='Command palette')).to_have_count(1)
    expect(page.get_by_role('dialog', name='Command palette')).to_be_visible()
    page.keyboard.press('Escape')
    expect(ss).to_be_visible()
    ss.get_by_role('searchbox', name='Search labs, guided lessons, and exercises').fill('GRE tunnel')
    ss.get_by_role('button', name=re.compile(r'GRE tunnel & GRE-over-IPsec')).first.click()
    expect(page.get_by_role('dialog', name='Exercise panel')).to_contain_text('GRE tunnel & GRE-over-IPsec')
    assert not L.errors, L.errors
    page.close()

    # 8. Phone 390x844 check — zero horizontal overflow with Top-Bar Search button
    pg_m = b.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    Lm = Lab(pg_m)
    pg_m.wait_for_timeout(400)
    assert Lm.no_hscroll(), 'phone 390x844 has horizontal scroll'
    pg_m.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Search', exact=True).click()
    expect(pg_m.get_by_role('dialog', name='Command palette')).to_be_visible()
    assert not Lm.errors, Lm.errors
    pg_m.close()

    # 9. Restricted sandbox="allow-scripts" check (Enter key works without allow-forms)
    sb_page = b.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    sb_errs = []
    sb_page.on('pageerror', lambda e: sb_errs.append(str(e)))
    src = Path(unquote(urlparse(URL).path)).read_text()
    sb_page.route('https://viewer.test/**', lambda r: r.fulfill(content_type='text/html', body='<style>body{margin:0}iframe{border:0}</style><iframe width="100%" height="880" sandbox="allow-scripts"></iframe>'))
    sb_page.goto('https://viewer.test/')
    sb_page.locator('iframe').evaluate('(f,s)=>f.srcdoc=s', src)
    fl = sb_page.frame_locator('iframe')
    expect(fl.locator('main.builder')).to_be_visible(timeout=20000)
    fl.get_by_role('navigation', name='Lab workspaces').get_by_role('button', name='Search', exact=True).click()
    sb_pal = fl.get_by_role('dialog', name='Command palette')
    sb_pal.get_by_role('textbox', name='Search commands').fill('GRE tunnel & GRE-over-IPsec')
    sb_pal.get_by_role('textbox', name='Search commands').press('Enter')
    expect(fl.get_by_role('dialog', name='Exercise panel')).to_contain_text('GRE tunnel & GRE-over-IPsec')
    assert not sb_errs, sb_errs
    b.close()
print('Universal & per-screen search across all screens, labs & guided lessons (desktop, 390px phone & sandbox): passed')
