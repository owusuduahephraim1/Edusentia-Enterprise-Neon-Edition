"""Run the checked-in academic surface against synthetic records without network access."""
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

source = Path('qa/shs/academic.html').read_text()
styles = re.findall(r'href="([^"?]*\.css)', Path('frontend/index.html').read_text())
links = ''.join(f'<link rel="stylesheet" href="frontend/{file}">' for file in styles)
with TemporaryDirectory(dir='.') as tmp:
    root = Path(tmp).resolve()
    (root/'frontend').symlink_to(Path('frontend').resolve(), target_is_directory=True)
    page = root/'academic.html'
    page.write_text(source.replace('<!-- styles -->', links))
    for width in (390, 1440):
        frame = root/'viewport.html'
        frame.write_text(f'<body><iframe width="{width}" height="900" src="academic.html"></iframe>'
                         '<script>const child=document.querySelector("iframe").contentWindow;'
                         'setInterval(()=>{if(child.document.body?.dataset.result==="passed"'
                         f'&&child.innerWidth==={width})document.body.dataset.result="passed"'
                         '},100)</script>')
        result = subprocess.run(['google-chrome','--headless','--disable-background-networking',
            '--disable-gpu','--allow-file-access-from-files',f'--user-data-dir={root}/profile-{width}',
            f'--window-size={width},900','--virtual-time-budget=20000','--dump-dom',frame.as_uri()],
            capture_output=True,text=True,timeout=60,check=True)
        if 'data-result="passed"' not in result.stdout:
            print(result.stdout[:800])
            raise RuntimeError(f'Academic simulation failed for {width}px')
        print(f'PASS Basic, stale profile denial and SHS academic placement, elective, schedule, CASS submission, principal review, correction, MFA denial and stale response at {width}px')
