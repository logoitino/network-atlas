"""Switching / VLAN trunk lab (ported to the v31 UI): blocked frame on a trunk that prunes VLAN 10, a port repair in the
port card with input validation, then the recovered 3-cable 802.1Q path in Verify. Mobile width has no horizontal scroll."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=launch(p);page=b.new_page(viewport={'width':1360,'height':900},reduced_motion='reduce');L=Lab(page)
 L.load('VLAN trunk challenge')
 assert [d['name'] for d in L.board()['devices']]==['Workstation 1','Ethernet switch 2','Ethernet switch 4','Rack server 6']
 res=L.path_check('Workstation 1','Rack server 6')
 assert 'Receiving trunk does not allow VLAN 10' in res,res
 assert page.get_by_role('list',name='Frame path').get_by_role('listitem').count()==2
 # repair the far switch's trunk in its port card (Data Center elevation shows the same gear)
 sw=L.dev('Ethernet switch 4')
 page.locator(f'[data-port="{sw["id"]}:Fo1"]').click()
 card=page.get_by_role('dialog',name='Port settings');expect(card).to_be_visible()
 card.locator('summary').filter(has_text='Port mode').click()
 allowed=card.get_by_label('Allowed VLANs',exact=True).first
 allowed.fill('0');card.get_by_role('button',name='Apply port VLAN').click();page.wait_for_timeout(200)
 assert str(L.dev('Ethernet switch 4')['portProfiles']['Fo1'].get('allowed'))!='0','VLAN 0 must be rejected'
 expect(L.status).to_contain_text('1–4094')
 allowed.fill('10, 20');card.get_by_role('button',name='Apply port VLAN').click();page.wait_for_timeout(200)
 expect(L.status).to_contain_text('10, 20')
 al=L.dev('Ethernet switch 4')['portProfiles']['Fo1']['allowed'];al=[int(x) for x in (al.split(',') if isinstance(al,str) else al)]  # saved compactly as '10,20'
 assert al==[10,20],al
 page.keyboard.press('Escape')
 res=L.path_check('Workstation 1','Rack server 6')
 assert 'through 3 cables' in res,res
 ledger=page.get_by_role('list',name='Frame path').inner_text()
 assert '802.1Q VLAN 10' in ledger and ledger.count('Passed')==3,ledger
 vc=page.locator('.verified-cable').count();assert vc==3,(vc,page.locator('.down-cable').count(),len(L.board()['cables']))
 page.set_viewport_size({'width':390,'height':844});page.wait_for_timeout(300);assert L.no_hscroll()
 assert not L.errors,L.errors;b.close()
print('Trunk challenge, blocked frame, port-card trunk repair with validation, and recovered 802.1Q path passed')
