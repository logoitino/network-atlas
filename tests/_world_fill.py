"""v50 shared check: the 3D city fills the workspace — the canvas spans the scene and no empty dark region is left beside it —
at 1280, 1440 and 1840 wide, with the device tray docked bottom (default), left, right or top (the World does not show the
tray, so a docked tray's margin must not reserve space). Used by world-sites.py and world-zoom.py."""
import base64,json
DARK="""u=>new Promise(r=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=i.width/8|0;c.height=i.height/8|0;const g=c.getContext('2d');g.drawImage(i,0,0,c.width,c.height);const d=g.getImageData(0,0,c.width,c.height).data;
 const cols=[];for(let x=0;x<c.width;x++){let n=0;for(let y=0;y<c.height;y++){const k=(y*c.width+x)*4;if(.2126*d[k]+.7152*d[k+1]+.0722*d[k+2]<45)n++;}cols.push(n/c.height);}
 let run=0,best=0;for(const f of cols){if(f>.8){run++;best=Math.max(best,run);}else run=0;}r(best*8);};i.src='data:image/png;base64,'+u;})"""
def layout(edge,size=560):
 d={'v':2,'trayPlaced':True,'tray':{'mode':'dock','edge':edge,'size':size if edge!='bottom' else 78,'float':{'x':80,'y':120,'w':560,'h':300},'collapsed':False},
  'rail':{'mode':'dock','edge':'left','size':44,'float':{'x':24,'y':80,'w':44,'h':260},'collapsed':False},
  'inspector':{'mode':'dock','edge':'right','size':360,'float':{'x':640,'y':60,'w':420,'h':560},'collapsed':False,'maximized':False}}
 return json.dumps(d)
def check_world_fills(p,launch,url,board_json,widths=(1280,1440,1840),edges=('bottom','left','right','top'),shots=None):
 out=[]
 for edge in edges:
  for W in widths:
   b=launch(p);ctx=b.new_context(viewport={'width':W,'height':900})
   ctx.add_init_script('if(!sessionStorage.getItem("fill-seeded")){localStorage.setItem("network-atlas-builder-v1",'+json.dumps(board_json)+');localStorage.setItem("atlas.layout.v1",'+json.dumps(layout(edge))+');sessionStorage.setItem("fill-seeded","1");}')
   page=ctx.new_page();page.goto(url+'#network');page.wait_for_selector('main.builder',timeout=30000)
   page.get_by_role('button',name='World',exact=True).first.click();page.wait_for_selector('.world-view');page.get_by_role('button',name='3D city',exact=True).click()
   page.wait_for_selector('canvas.w3d-canvas');page.wait_for_timeout(1800)
   r=page.evaluate("()=>{const c=document.querySelector('canvas.w3d-canvas').getBoundingClientRect(),s=document.querySelector('.scene.full-canvas').getBoundingClientRect();return {c:[c.left,c.top,c.right,c.bottom],s:[s.left,s.top,s.right,s.bottom]}}")
   c,s=r['c'],r['s']
   assert abs(c[0]-s[0])<=2 and abs(c[2]-s[2])<=2,(f'tray {edge} @ {W}: the canvas does not span the workspace width',r)
   assert c[1]-s[1]<=60 and abs(c[3]-s[3])<=2,(f'tray {edge} @ {W}: the canvas does not reach the workspace top/bottom (only the World toolbar may sit above it)',r)
   png=page.screenshot(clip={'x':0,'y':s[1],'width':W,'height':s[3]-s[1]});dark=page.evaluate(DARK,base64.b64encode(png).decode())
   assert dark<64,(f'tray {edge} @ {W}: an empty dark column {dark}px wide beside the city',r)
   if shots and edge=='left' and W==1440:open(shots,'wb').write(png)
   out.append((edge,W,dark));b.close()
 return out
