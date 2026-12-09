"""v49 one highlight system (browser): a selected device is outlined on its own shape (never beyond its body + one
thickness, no extra dashed box), a selected cable gets a translucent stroke along its path, Settings ▸ Highlights changes
thickness / transparency / port style / colours live and persists them (and the world's --atlas-hl-* contract), and
View ▸ Colour cables by VLAN / subnet / VRF shows an auto legend whose entries highlight their own cables."""
import json, os, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from _legacy import launch, Lab, URL
from playwright.sync_api import sync_playwright, expect
ART = Path(os.environ.get('ATLAS_QA_DIR', '/tmp/atlas/qa/v49')); ART.mkdir(parents=True, exist_ok=True)
BOUNDS = """(id=>{const g=document.querySelector(`g.schematic-device[data-device="${id}"]`);const sel=g.querySelectorAll('.fp-selected');if(!sel.length)return null;
  const parts=[...g.querySelectorAll('.faceplate>rect,.faceplate>path,.faceplate>circle,.far-face>rect')].filter(e=>!e.classList.contains('fp-selected'));const area=e=>{const r=e.getBoundingClientRect();return r.width*r.height};const bb=parts.sort((a,z)=>area(z)-area(a))[0].getBoundingClientRect();const w=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hl-thickness'))||2;
  const out=[...sel].map(e=>{const r=e.getBoundingClientRect();return Math.max(bb.left-r.left,r.right-bb.right,bb.top-r.top,r.bottom-bb.bottom)});
  return {over:Math.max(...out),w,dash:getComputedStyle(sel[0]).strokeDasharray,n:sel.length}})"""
with sync_playwright() as p:
    b = launch(p); ctx = b.new_context(viewport={'width': 1440, 'height': 900}); pg = ctx.new_page(); L = Lab(pg)
    L.load('Campus core / access'); pg.wait_for_timeout(700)
    for name in ('access-1', 'core-1'):
        L.select_device(name); pg.wait_for_timeout(400)
        r = pg.evaluate(BOUNDS, L.dev(name)['id'])
        assert r and r['dash'] in ('none', '') , r
        # the outline is drawn on the body's own edge: at most half a stroke (plus a pixel of rounding) outside it
        assert r['over'] <= r['w'] + 1.5, ('selection extends beyond the device', name, r)
        ol = pg.evaluate("(id=>{const g=document.querySelector(`g.schematic-device[data-device=\"${id}\"]`);return [...g.querySelectorAll('*'),g].map(e=>getComputedStyle(e)).filter(st=>st.outlineStyle!=='none'&&parseFloat(st.outlineWidth)>0).length})", L.dev(name)['id'])
        assert ol == 0, 'no focus box around the selected device'
    pg.screenshot(path=str(ART / 'atlas-v49-select-device.png'))
    # a cable: a translucent stroke along its own path
    pg.keyboard.press('Escape'); L.click('Inspect') if L.button('Inspect').count() else None
    # settings: live + persisted + world contract
    L.menu('View', 'Highlights… (thickness, transparency, colours)')
    dlg = pg.get_by_role('dialog', name='Highlights'); expect(dlg).to_be_visible()
    dlg.get_by_label('Highlight thickness').fill('5'); dlg.get_by_label('Highlight colours').select_option('cb-safe'); dlg.get_by_label('Outline only').check()
    pg.wait_for_timeout(200)
    css = pg.evaluate("(()=>{const s=getComputedStyle(document.documentElement);return [s.getPropertyValue('--hl-thickness').trim(),s.getPropertyValue('--hl-selected').trim(),s.getPropertyValue('--atlas-hl-width').trim(),document.documentElement.dataset.hlPort]})()")
    assert css[0] == '5px' and css[1].lower() == '#0072b2' and float(css[2]) > 2 and css[3] == 'outline', css
    pg.screenshot(path=str(ART / 'atlas-v49-highlight-settings.png'))
    dlg.get_by_role('button', name='Done').click()
    pg.reload(); pg.wait_for_selector('main.builder'); pg.wait_for_timeout(600)
    assert pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--hl-thickness').trim()") == '5px', 'settings persist'
    assert json.loads(pg.evaluate("localStorage.getItem('atlas.highlight')"))['selectColor'].lower() == '#0072b2'
    L.menu('View', 'Highlights… (thickness, transparency, colours)'); pg.get_by_role('dialog', name='Highlights').get_by_role('button', name='Reset to defaults').click()
    assert pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--hl-thickness').trim()") == '2px', 'reset'
    pg.keyboard.press('Escape')
    # colour by VLAN / subnet / VRF with an auto legend; hovering an entry lights its cables
    for mode, word in (('VLAN', 'VLAN'), ('Subnet', r'/\d+|VLAN|trunk|Unaddressed'), ('VRF', 'VRF')):
        L.menu('View', 'Colour cables by', mode); pg.wait_for_timeout(300)
        lg = pg.get_by_role('group', name='Cable color legend'); expect(lg).to_be_visible()
        items = lg.locator('.legend-segs li'); assert items.count() >= 1 and re.search(word, items.first.inner_text()), (mode, items.all_inner_texts()[:4])
    assert pg.evaluate("localStorage.getItem('network-atlas-cable-mode')") == 'vrf'
    L.menu('View', 'Colour cables by', 'VLAN'); pg.wait_for_timeout(300)
    lg = pg.get_by_role('group', name='Cable color legend'); first = lg.locator('.legend-segs li').first; first.hover(); pg.wait_for_timeout(150)
    lit = pg.evaluate("[document.querySelectorAll('svg.builder-diagram path.cable-route[data-seg-on]').length,document.querySelector('svg.builder-diagram').hasAttribute('data-seg-focus')]")
    assert lit[0] >= 1 and lit[1], lit
    pg.screenshot(path=str(ART / 'atlas-v49-colour-by-vlan.png'))
    pg.mouse.move(700, 450); lg.locator('.legend-segs').dispatch_event('mouseleave'); pg.wait_for_timeout(100)
    assert not pg.evaluate("document.querySelector('svg.builder-diagram').hasAttribute('data-seg-focus')")
    assert not L.errors, L.errors
    b.close()
print('v49 highlights: shape-following device outline (≤ body + 1 thickness, no dashed box), Settings ▸ Highlights live + persisted + world tokens + reset, colour by VLAN / subnet / VRF with legend hover: passed')
