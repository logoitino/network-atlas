"""v52: Project Studio shows floor area in ft² for a US reader and m² for a UK reader."""
import os, re, sys
from playwright.sync_api import sync_playwright
HTML = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'network-atlas-uplink-pilot.html'))
EXE = os.environ.get('CHROMIUM_EXECUTABLE')

def run(locale):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=EXE, args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}, locale=locale)
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('file://' + HTML + '#studio'); pg.wait_for_timeout(2500)
        # pick Branch office, then go to the Design step
        pg.get_by_text('Branch', exact=False).first.click(); pg.wait_for_timeout(400)
        pg.get_by_role('button', name=re.compile('Design it')).click(); pg.wait_for_timeout(1500)
        btn = pg.get_by_role('button', name=re.compile('passing checks'))
        if btn.count(): btn.first.click(); pg.wait_for_timeout(400)
        text = pg.inner_text('main.studio')
        b.close()
        return text, errs

us, e1 = run('en-US')
gb, e2 = run('en-GB')
m_us = re.search(r'([\d,]+) ft² per AP', us)
m_gb = re.search(r'([\d,]+) m² per AP', gb)
assert m_us, 'US reader should see ft² in the Wi-Fi AP materials reason: ' + us[:400]
assert 'm² per AP' not in us, 'US reader must not see mixed units'
assert m_gb and 'ft² per AP' not in gb, 'UK reader should see m²'
assert not e1 and not e2, f'page errors: {e1+e2}'
print(f'Studio units: en-US "{m_us.group(0)}", en-GB "{m_gb.group(0)}": passed')
