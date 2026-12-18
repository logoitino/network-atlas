"""Stacking (ported to the v31 UI): the lab fills the viewport canvas-first; the stacked lab's L2 path crosses
2 cables and 2 stack-backplane hops; More tools ▸ Stack devices shows the tier order and stacks one more on top;
More tools ▸ Lab guide explains physical vs. logical stacking; the stack renders on the 3D bench and in 3D racks
(hot aisle); the tools panel hides/shows; mobile width has no horizontal scroll."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,ROOT
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1440,'height':920},reduced_motion='reduce');L=Lab(page);click=L.click
 assert page.evaluate('document.querySelector("main.builder.full-lab").clientWidth >= innerWidth - 20')
 cv=page.locator('svg.builder-diagram').bounding_box();assert cv['width']*cv['height']>=.7*1440*920,'canvas-first: the map takes most of the viewport'  # v56: the device library docks left on a wide desktop (Ian), the map keeps ~3/4 of the screen
 L.load('Stacked lab & rack')
 res=L.path_check('Admin Desk','App Node 2');assert '2 cables and 2 stack backplane hops' in res,res
 L.more('Stack devices')
 page.get_by_label('Device to stack',exact=True).select_option(label='Stack-3 · Top')
 expect(page.locator('.stack-order-card')).to_contain_text('Tier 3 · Stack-3 · Top')
 n0=len(L.board()['devices']);click('Create & stack +1 above')
 expect(page.locator('.stack-order-card')).to_contain_text('Tier 4');assert len(L.board()['devices'])==n0+1
 L.more('Lab guide');expect(page.locator('.guide-notes')).to_contain_text('Physical vs. logical stacking')
 L.tools(False);L.view('3d');page.locator('.network-webgl canvas').wait_for()
 assert page.locator('.network-webgl canvas').evaluate('e=>!!e.getContext("webgl2")')
 page.screenshot(path=str(ROOT/'pilot-stacked-3d.png'));L.view('2d')
 page.get_by_role('navigation',name='Lab workspaces').get_by_role('button',name='Data Center').click();page.wait_for_selector('main.builder');page.wait_for_timeout(600)
 L.view('3d');page.locator('.rack-webgl canvas').wait_for()
 if page.get_by_role('button',name='Hot aisle (rear)',exact=True).count():click('Hot aisle (rear)')
 else:page.locator('.viewcube').get_by_role('button',name='Rear view').evaluate('e=>e.click()')
 page.wait_for_timeout(600);page.screenshot(path=str(ROOT/'pilot-stacked-rack.png'))
 L.tools(True);expect(page.get_by_role('complementary',name='Build workflow')).to_be_visible()
 L.tools(False);expect(page.get_by_role('complementary',name='Build workflow')).to_have_count(0)
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(300);assert L.no_hscroll()
 assert not L.errors,L.errors;b.close()
print('Canvas-first lab, stack backplane path, stack order + stack +1, stacking guide, 3D bench/rack and tools toggle passed')
