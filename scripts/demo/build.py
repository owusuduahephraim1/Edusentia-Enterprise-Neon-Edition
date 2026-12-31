"""Build the offline public demo from a verified frontend checkout, never its API client."""
import base64
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ASSETS = json.loads((HERE / 'assets.json').read_text())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(script):
    return "'sha256-" + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode() + "'"


def operations(scripts):
    # A newly introduced backend operation needs a reviewed mock even if
    # the corresponding route is not one of the browser smoke journeys.
    names = re.findall(r"""\b(?:certified(?:Rpc)?|rpc|featureEnabled)\s*\(\s*['"`]([a-zA-Z0-9_.:-]+)['"`]""",scripts)
    endpoints = re.findall(r"""['"`](/api/[a-zA-Z0-9_./-]+)""",scripts)
    return set(names + endpoints)


def build(frontend):
    def read(name):
        path = frontend / name
        require(path.resolve().is_relative_to(frontend.resolve()), 'Unexpected source path')
        return path.read_text(encoding='utf-8')

    source = read('index.html')
    # Changes to dependencies need review so an API, SDK or push client cannot silently enter.
    for tag, attr, key in [('script', 'src', 'scripts'), ('link', 'href', 'styles')]:
        refs = re.findall(fr'<{tag}\b[^>]*?\b{attr}=["\x27]([^"?\x27]+)', source, re.I)
        if key == 'styles':
            refs = [ref for ref in refs if ref.endswith('.css')]
            # The school stylesheet is already embedded last, including for older releases.
            if refs[-1:] == ['school-admin.css']:
                refs.pop()
        require(refs == ASSETS[key], 'Review changed demo dependencies: ' + key + ' ' + str(set(refs)^set(ASSETS[key])))
    css = ''.join(read(n) for n in ASSETS['styles'] if n != 'native-smart-push-optin.css') + read('school-admin.css')
    css = re.sub(r'url\([^)]*\)', 'none', css)
    css = re.sub(r'@import[^;]+;', '', css)
    require('</style' not in css.lower(), 'Unexpected stylesheet terminator')
    body = source[source.index('<body'):source.index('</body>')]
    body = re.sub(r'<script.*?</script>', '', body, flags=re.S)
    # The splash is visible before the offline simulator finishes parsing.
    # Embed the verified mark before removing network-dependent asset URLs.
    mark = base64.b64encode(read('assets/edusentia-mark.svg').encode()).decode()
    mark_url = 'data:image/svg+xml;base64,' + mark
    body = body.replace(' src="assets/edusentia-mark.svg"', f' src="{mark_url}"')
    require(any(f'src="{mark_url}"' in tag for tag in re.findall(r'<img\b[^>]*class="loader-mark"[^>]*>', body)),
            'Missing embedded demo loading logo')
    body = re.sub(' src="assets/[^"]+"', '', body)
    # Offline CSS strips background and mask URLs. Draw the bell independently
    # of those styles and preserve the original button, listener and badge.
    bell = ('<svg class="demo-bell" aria-hidden="true" focusable="false" width="22" height="22" '
            'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" '
            'stroke-linejoin="round" stroke-linecap="round">'
            '<path d="M4 17h16l-2-3V9a6 6 0 0 0-12 0v5l-2 3Zm6 3q2 3 4 0M12 3V2"/></svg>')
    placeholder = '<span aria-hidden="true">◆</span><b id="notificationBadge"'
    require(body.count(placeholder) == 1, 'Review demo notification button markup')
    body = body.replace(placeholder, bell + '<b id="notificationBadge"')
    css += """
    #appShell #notificationButton>.demo-bell{display:block;flex:none;width:22px;height:22px}
    #appShell.accounts-portal [data-view="notifications"] .nav-icon::before{content:none}
    #mainNav [data-view="notifications"] .demo-bell{display:block;width:18px;height:18px}
    """
    require('<script' not in body.lower(), 'Unexpected body script')
    # Apply reviewed simulator substitutions with exact context, never fuzzy matches.
    with tempfile.TemporaryDirectory() as temp:
        files = []
        for name in ASSETS['include']:
            require(re.fullmatch(r'(assets/vendor/)?[\w.-]+\.js', name), name)
            dest = Path(temp) / Path(name).name
            require(not dest.exists(), name)
            dest.write_text(read(name).replace('</script', r'<\/script') + '\n')
            files.append(dest)
        # Normalize the old loader for the same offline patch during rollout.
        loader = Path(temp) / 'enterprise-sticky-headers-v8.js'
        loader.write_text(loader.read_text().replace(
            '    if(!document.getElementById("schoolWorkspaceStyles"))document.head.append(css);\n    document.head.append(js);',
            '    document.head.append(css,js);'))
        try:
            # During rollout the public workflow also tests the last verified app.
            # Only that pre-fix build needs the old family adapter.
            if hashlib.sha256(read('guardian-workspace.js').encode()).hexdigest() == '0ca29392187fe44cf3670bbb53a09ec73833efe83d33403de6c1b080c3fb5503':
                subprocess.run(['git', 'apply', str(HERE / 'legacy-family.patch')], cwd=temp, check=True, stderr=subprocess.PIPE, text=True)
            # Also build the previous verified shell during a rolling release.
            if hashlib.sha256(read('tenant-accountant-student-submit-v3.js').encode()).hexdigest() == '9798e24d35919b1cac3c320f05b4ce16dab43fa32b3d9fd321445703d389211c':
                subprocess.run(['git', 'apply', str(HERE / 'legacy-directory.patch')], cwd=temp, check=True, stderr=subprocess.PIPE, text=True)
            subprocess.run(['git', 'apply', '--whitespace=nowarn', str(HERE / 'offline.patch')], cwd=temp, check=True, stderr=subprocess.PIPE, text=True)
        except subprocess.CalledProcessError as error:
            error.add_note(error.stderr)
            raise
        scripts = ''.join('<script>' + f.read_text().removesuffix('\n') + '</script>\n' for f in files)
    # The default navigation glyph also depended on the accountant CSS mask.
    glyph = 'id:"notifications",label:"Notifications",icon:"◆"'
    scripts = scripts.replace(glyph, 'id:"notifications",label:"Notifications",icon:' + json.dumps(bell))
    require(not re.search(r'</script(?!>\n)',scripts,re.I), 'Unexpected script terminator')
    if "window.EdusentiaLearner=" in scripts:
        start = scripts.index("  const path=directory?")
        end = scripts.index("  return res.json();", start) + len("  return res.json();")
        scripts = scripts[:start] + "  throw Error('Demo offline');" + scripts[end:]
    added = operations(scripts) - set((HERE / 'services.txt').read_text().splitlines())
    require(not added, 'Review new demo service dependencies: ' + ', '.join(sorted(added)))
    for marker in ['window.previewEnter=enter','await window.previewCheckout(chosen)','Continue to Paystack (simulation)',
                   'DEMO ONLY   •   NOT A VALID CREDENTIAL','DEMO - NOT VALID']:
        require(marker in scripts, 'Missing offline adapter: ' + marker)
    page = (HERE / 'shell.html').read_text().replace('@@MARK@@',mark).replace('@@CSS@@',css).replace('@@BODY@@',body).replace('@@SCRIPTS@@',scripts)
    page = page.replace('@@STUDENT@@', 'true' if 'window.EdusentiaLearner=' in scripts else 'false')
    for name in ('profiles.js','paths.js','funds.js','picker.js','picker.css'):
        slot = '@@' + name + '@@'
        require(page.count(slot)==1, 'Missing demo module '+name)
        page = page.replace(slot,(HERE/name).read_text())
    inline = re.findall('<script>(.*?)</script>',page,re.S)
    require(len(inline)==len(files)+4,'Unexpected script count')
    hashes = ' '.join(dict.fromkeys(map(digest,inline)))+" 'unsafe-hashes' "+digest('window.print()')
    page = page.replace('@@HASHES@@',hashes,1)
    require("connect-src 'none'" in page and "form-action 'none'" in page and "default-src 'none'" in page,'Demo must remain offline')
    return page


if __name__ == '__main__':
    src, out = map(Path,sys.argv[1:])
    page = build(src)
    out.write_text(page,encoding='utf-8')
    print('Demo built from',len(ASSETS['include']),'scripts, SHA-256',hashlib.sha256(page.encode()).hexdigest())
