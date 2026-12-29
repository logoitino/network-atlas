"""Browser proof for exam situations, worked examples, reasons per choice, practise-again and the exercise check (v80).
Desktop and 390 px. Usage: python3 tests/exam-situations.py [screenshot-dir]"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab
from playwright.sync_api import sync_playwright, expect

SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None

def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.wait_for_timeout(250)
        page.screenshot(path=str(SHOTS / f'{name}.png'), full_page=True)

def no_side_scroll(page, where):
    over = page.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
    assert over <= 1, f'{where}: page scrolls sideways by {over}px'

def figure_ok(page, where):
    """Every name in the drawing is readable and no two labels cover each other."""
    r = page.evaluate("""()=>{const f=document.querySelector('.exam-sit-fig');const t=[...f.querySelectorAll('text')].map(e=>{const b=e.getBoundingClientRect();return{s:e.textContent,x:b.left,y:b.top,r:b.right,b:b.bottom,n:e.classList.contains('n'),p:e.classList.contains('p')}});
      const s=f.getBoundingClientRect(),hit=[];const boxes=[...f.querySelectorAll('rect')].map(e=>e.getBoundingClientRect());for(const l of t.filter(x=>x.p))for(const b of boxes)if(Math.min(l.r,b.right)-Math.max(l.x,b.left)>1&&Math.min(l.b,b.bottom)-Math.max(l.y,b.top)>3)hit.push(l.s+' on a device');for(let i=0;i<t.length;i++)for(let j=i+1;j<t.length;j++){const a=t[i],c=t[j],w=Math.min(a.r,c.r)-Math.max(a.x,c.x),h=Math.min(a.b,c.b)-Math.max(a.y,c.y);if(w>-2&&h>4)hit.push(a.s+' / '+c.s);}
      return {hit,small:Math.min(...t.filter(x=>x.n).map(x=>x.b-x.y)),out:t.filter(x=>x.x<s.left-1||x.r>s.right+1).map(x=>x.s)}}""")
    assert not r['hit'], f"{where}: labels overlap: {r['hit']}"
    assert not r['out'], f"{where}: labels cut off: {r['out']}"
    assert r['small'] >= 11, f"{where}: names are only {r['small']:.0f}px high"

with sync_playwright() as p:
    browser = launch(p)
    for width, height in ((1440, 900), (390, 844)):
        phone = width == 390
        tag = 'phone' if phone else 'desktop'
        ctx = browser.new_context(viewport={'width': width, 'height': height}, reduced_motion='reduce')
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        lab = Lab(page)
        page.set_default_timeout(12000)
        page.evaluate("location.hash='exams'")
        ec = page.get_by_role('main', name='Certification Exam Center')
        expect(ec).to_be_visible(timeout=8000)
        shot(page, f'{tag}-lobby')
        no_side_scroll(page, 'lobby')

        # every situation question of every track: story, picture, example, answer, reasons
        seen = set()
        for track in ('CCNA 200-301', 'CCNP Enterprise ENCOR', 'CCNP Enterprise ENARSI', 'ACE-A', 'ACE-P'):
            ec.locator('.exam-track-card', has_text=track).first.click()
            ec.get_by_role('group', name='Question format filter').locator('button', has_text='With a situation').click()
            ec.get_by_role('group', name='Question count').locator('button').last.click()
            ec.locator('.exam-start-btn').click()
            card = ec.get_by_label('Exam question', exact=True)
            expect(card).to_be_visible()
            total = int(ec.locator('.exam-counter').inner_text().split(' of ')[1])
            for i in range(total):
                expect(ec.locator('.exam-counter')).to_have_text(f'Question {i+1} of {total}')
                title = card.locator('.exam-sit h3').inner_text()
                figure_ok(page, f'{tag} {title}')
                no_side_scroll(page, f'{tag} {title}')
                ex = card.locator('.exam-example')
                expect(ex).to_have_count(1)
                assert ex.get_attribute('open') is None, 'the example is offered, not forced'
                if title not in seen:
                    seen.add(title)
                    ex.locator('summary').click()
                    expect(ex.locator('ol li').first).to_be_visible()
                    shot(page, f'{tag}-{len(seen):02d}')
                if card.locator('.exam-choice').count():
                    n = 2 if 'Choose' in card.locator('.exam-badge').first.inner_text() else 1
                    for k in range(n):
                        card.locator('.exam-choice').nth(k).click()
                    card.get_by_role('button', name='Check answer', exact=True).click()
                    fb = card.locator('.exam-feedback')
                    expect(fb).to_be_visible()
                    if 'Not quite' in fb.inner_text():
                        expect(fb.locator('.exam-whynot').first).to_contain_text('You chose')
                    if i == 0:
                        if fb.locator('.exam-others').count():
                            fb.locator('.exam-others summary').click()
                        shot(page, f'{tag}-answer-{track.split()[0]}-{track.split()[-1]}')
                    expect(ex).to_have_count(0)
                else:
                    card.get_by_role('button', name='I don’t know — show me the answer', exact=True).click()
                if i + 1 < total:
                    card.get_by_role('button', name='Next question ▸').click()
            ec.get_by_role('button', name='Finish & Score', exact=True).click()
            rep = ec.get_by_label('Certification Score Report', exact=True)
            expect(rep).to_be_visible()
            if track == 'CCNA 200-301':
                shot(page, f'{tag}-report')
                no_side_scroll(page, 'report')
            ec.get_by_role('button', name='← Exam Home', exact=True).click()
        assert len(seen) == 20, f'{len(seen)} situations shown'

        # what was missed comes back, and leaves when answered right
        ec.locator('.exam-track-card', has_text='CCNA 200-301').click()
        banner = ec.get_by_label('Practise what you missed', exact=True)
        expect(banner).to_be_visible()
        before = int(banner.locator('strong').inner_text().split()[0])
        shot(page, f'{tag}-missed')
        banner.get_by_role('button').click()
        card = ec.get_by_label('Exam question', exact=True)
        expect(ec.locator('.exam-counter')).to_have_text(f'Question 1 of {before}')
        # find the right answer by looking it up, then answer it in a second round
        card.get_by_role('button', name='I don’t know — show me the answer', exact=True).click()
        right = card.locator('.exam-choice.ok span:last-child').first.inner_text()
        q = card.locator('.exam-prompt').inner_text()
        ec.get_by_role('button', name='Finish & Score', exact=True).click()
        ec.get_by_role('button', name='← Exam Home', exact=True).click()
        expect(banner.locator('strong')).to_contain_text(str(before))
        banner.get_by_role('button').click()
        for i in range(before):
            if card.locator('.exam-prompt').inner_text() == q:
                card.locator('.exam-choice', has_text=right).first.click()
                card.get_by_role('button', name='Check answer', exact=True).click()
                expect(card.locator('.exam-feedback')).to_contain_text('Correct')
                break
            card.get_by_role('button', name='Next question ▸').click()
        ec.get_by_role('button', name='Finish & Score', exact=True).click()
        ec.get_by_role('button', name='← Exam Home', exact=True).click()
        expect(banner.locator('strong')).to_contain_text(str(before - 1))

        # open the network of a question in the builder, and come back to the paused exam
        ec.get_by_role('group', name='Question format filter').locator('button', has_text='With a situation').click()
        ec.locator('.exam-start-btn').click()
        card.get_by_role('button', name='I don’t know — show me the answer', exact=True).click()
        names = card.locator('.exam-sit-fig text.n').all_text_contents()
        card.get_by_role('button', name='Open this network and try it').click()
        page.wait_for_timeout(1500)
        assert sorted(d['name'] for d in lab.board()['devices']) == sorted(names)
        shot(page, f'{tag}-lab')
        page.evaluate("location.hash='exams'")
        ec.get_by_role('button', name='Resume Exam ▸').click()
        expect(card.locator('.exam-feedback')).to_be_visible()

        # timed mode shows the situation but no example
        ec.get_by_role('button', name='← Exam Home (Pause)').click()
        ec.get_by_role('button', name='Cancel Exam', exact=True).click()
        ec.get_by_role('button', name='Confirm Cancel', exact=True).click()
        ec.get_by_role('radio', name='Timed Simulation').click()
        ec.get_by_role('group', name='Question format filter').locator('button', has_text='With a situation').click()
        ec.locator('.exam-start-btn').click()
        expect(card.locator('.exam-sit')).to_be_visible()
        expect(card.locator('.exam-example')).to_have_count(0)
        assert not errors, errors
        print(f'{tag}: ok, {len(seen)} situations')
        ctx.close()

    # an exercise ends with five questions about it
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    page = ctx.new_page()
    lab = Lab(page)
    page.evaluate("localStorage.setItem('network-atlas-exercise-v1',JSON.stringify({id:'switch-basics',startedAt:Date.now(),fresh:true,open:true}))")
    page.reload()
    guide = page.get_by_role('dialog', name='Exercise panel')
    expect(guide).to_be_visible(timeout=15000)
    for _ in range(12):
        if guide.locator('.lg-done').count():
            break
        if guide.get_by_role('button', name='Show answer').count():
            guide.get_by_role('button', name='Show answer').first.click()
        runs = guide.get_by_role('button', name='Run it')
        for k in range(runs.count()):
            if runs.count():
                runs.first.click()
                page.wait_for_timeout(500)
    expect(guide.locator('.lg-done')).to_be_visible()
    if SHOTS:
        guide.screenshot(path=str(SHOTS / 'exercise-done.png'))
    guide.get_by_role('button', name='Check yourself').click()
    expect(page.locator('.exam-counter')).to_contain_text('Question 1 of ')
    expect(page.locator('.exam-focus-banner')).to_contain_text('After the exercise')
    print('exercise check: ok')
    browser.close()
