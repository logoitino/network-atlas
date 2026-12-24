"""Device quality, days 1 and 4 and the ASR 9902 (Dec 23, 2026), as a learner sees them: each changed device in 360°, front and rear,
at 1440 and 390 px; the C9200 and C9300X uplink modules seated through the swap bench; an ASR 9902 board saved by an earlier release opens.
Run: CHROMIUM_EXECUTABLE=/usr/bin/chromium-browser python3 tests/device-quality-day4.py"""
import json,os,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from _legacy import launch,Lab,URL
from playwright.sync_api import sync_playwright
OUT=Path(os.environ.get('ATLAS_QA_DIR','/tmp/atlas-qa'))/'day4';OUT.mkdir(parents=True,exist_ok=True)
K='network-atlas-builder-v1'
DEV=[('c9800-40','switch','9800-40'),('c9500-32c','switch','C9500-32C'),('fpr-1140','firewall','1140'),('cradlepoint-e3000','router','E3000'),('asr9902','router','ASR 9902'),('c9200-48p','switch','C9200-48P'),('c9300x-48hx','switch','C9300X-48HX')]
def d(i,k,m,x=300,y=200,**o):return {'id':i,'kind':k,'name':i.upper(),'x':x,'y':y,'power':True,'vlan':1,'rack':'','unit':1,'disabled':[],'modelKey':m,**o}
def board(devs,cables=(),**o):return {'version':1,'racks':[],'devices':devs,'cables':list(cables),**o}
def open_(b,store,vw=1440,vh=900):
 c=b.new_context(viewport={'width':vw,'height':vh},reduced_motion='reduce');q=c.new_page();q.add_init_script(f"if(!sessionStorage.s){{sessionStorage.s=1;localStorage.setItem('{K}',JSON.stringify({json.dumps(store)}));}}")
 L=Lab(q);q.wait_for_timeout(700);return c,q,L
with sync_playwright() as p:
 b=launch(p)
 for m,k,head in DEV:
  c,q,L=open_(b,board([d('dut',k,m)],layoutRev=2))
  L.select_device('DUT');q.wait_for_timeout(300);q.screenshot(path=str(OUT/f'{m}-2d.png'))
  q.get_by_role('dialog',name='Device settings').get_by_role('button',name='360°').first.click()
  cv=q.locator('.chassis-canvas canvas, .scene canvas').first;cv.wait_for();assert head in q.locator('main.builder').inner_text(),m
  for tag,(w,h) in [('desktop',(1440,900)),('390',(390,844))]:
   q.set_viewport_size({'width':w,'height':h});q.wait_for_timeout(400)
   for v in ['Front','Rear']:
    q.get_by_role('button',name=v,exact=True).last.click();q.wait_for_timeout(500);q.screenshot(path=str(OUT/f'{m}-{v.lower()}-{tag}.png'))
   assert L.no_hscroll(),(m,tag)
  assert not L.errors,(m,L.errors);c.close()
 for m,pid in [('c9200-48p','C9200-NM-4G'),('c9300x-48hx','C9300X-NM-4C')]:
  c,q,L=open_(b,board([d('dut','switch',m)],layoutRev=2));L.select_device('DUT')
  an=q.get_by_role('dialog',name='Device settings').get_by_label('Device anatomy');an.locator('summary',has_text='All parts').click();an.locator('.an-group button').filter(has_text='NM ·').first.click()
  an.get_by_label('NM module',exact=True).select_option(pid);q.get_by_role('button',name='Slide it in',exact=True).click()
  q.wait_for_function('p=>JSON.parse(localStorage.getItem("network-atlas-builder-v1")).devices[0].hw?.modules?.some(m=>m.model===p&&m.installed)',arg=pid,timeout=9000)
  q.screenshot(path=str(OUT/f'{pid}.png'));assert not L.errors,L.errors;c.close()
 old=board([d('a','router','asr9902',200,optics={'Fo1':'SR'}),d('z','router','asr9902',600,optics={'Fo1':'SR'})],[{'id':'c1','a':{'device':'a','port':'Fo1'},'b':{'device':'z','port':'Fo1'},'media':'fiber','type':'om4-lc-lc'}],layoutRev=1)
 c,q,L=open_(b,old);assert q.get_by_role('button',name='Select A',exact=True).count() and 'could not be opened' not in q.locator('main.builder').inner_text()
 q.mouse.click(700,700);q.wait_for_timeout(700);s=q.evaluate(f'JSON.parse(localStorage.getItem("{K}"))');assert s['layoutRev']>=2 and len(s['cables'])==1 and any('ASR 9902' in n['text'] for n in s.get('notes',[])),s
 q.screenshot(path=str(OUT/'asr-old-save.png'));c.close();b.close()
print('Days 1 and 4 and ASR 9902: 360° front/rear at both widths, module swaps, old ASR save: passed')
