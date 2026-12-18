from pathlib import Path
import re
import os
root=Path(__file__).resolve().parent.parent
# ATLAS_DIST / ATLAS_HTML let agents build into a private folder without touching the shared dist/ or the root page
out=Path(os.environ.get('ATLAS_DIST',root/'dist'))
page=(out/'index.html').read_text()
script=re.compile(r'<script type="module"[^>]*?src="([^"]+)"[^>]*></script>')
style=re.compile(r'<link rel="stylesheet"[^>]*?href="([^"]+)"[^>]*>')
def bundle(pattern,wrap):
 global page
 m=pattern.search(page)
 if not m: raise RuntimeError('Expected one bundled asset')
 asset=out/m[1].removeprefix('./').lstrip('/')
 data=asset.read_text()
 # JS may legitimately contain '</script>' / '</style>' (e.g. exported HTML reports): '<\/' is identical in JS strings, templates and regexes.
 if asset.suffix=='.js':
  import re as _re
  data=_re.sub(r'</(script|style)',lambda m:'<\\/'+m[1],data,flags=_re.I)
 if '</script' in data.lower() or '</style' in data.lower(): raise RuntimeError('Inline asset has an HTML closing tag')
 page=page[:m.start()]+wrap(data)+page[m.end():]
bundle(script,lambda v:'<script type="module">\n'+v+'\n</script>')
bundle(style,lambda v:'<style>\n'+v+'\n</style>')
notices='\n\n'.join(f'{name}\n'+(root/'node_modules'/name/'LICENSE').read_text() for name in ['react','react-dom','three','scheduler','pdfjs-dist'])
(out/'THIRD-PARTY-NOTICES.txt').write_text(notices)
_i=page.rfind('</body>');page=page[:_i]+'<!-- Third-party licenses\n'+notices.replace('--','—')+'\n-->\n'+page[_i:]
Path(os.environ.get('ATLAS_HTML',root/'network-atlas-uplink-pilot.html')).write_text(page)
