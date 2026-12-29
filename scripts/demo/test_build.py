import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from build import ASSETS, build

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    for name in ['index.html','assets/edusentia-mark.svg','school-admin.css',*ASSETS['include'],*ASSETS['styles']]:
        if name == 'native-smart-push-optin.css':
            continue
        (root/name).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(Path(sys.argv[1])/name,root/name)
    for name in ['school-admin.js','school-admin.css']:
        with (root/name).open('a') as f:
            f.write('\n/* sync-test-'+name+' */\n')
    result=build(root)
    assert all('sync-test-'+n in result for n in ['school-admin.js','school-admin.css'])
    module=root/'school-admin.js'
    saved=module.read_text()
    module.write_text(saved+'\ncertified("unreviewed_operation");')
    try:
        build(root)
    except ValueError as error:
        assert 'unreviewed_operation' in str(error)
    else:
        raise AssertionError('Unreviewed RPC accepted')
    module.write_text(saved)
    index=root/'index.html'
    original=index.read_text()
    index.write_text(original+'<script src="new-service.js"></script>')
    try:
        build(root)
    except ValueError as error:
        assert 'dependencies' in str(error)
    else:
        raise AssertionError('Unreviewed module accepted')
    index.write_text(original)
    (root/'checkout.js').write_text('/* incompatible checkout */')
    try:
        build(root)
    except subprocess.CalledProcessError:
        pass
    else:
        raise AssertionError('Missing simulated checkout accepted')
    print('Source propagation, dependency gate and checkout conflict checks passed')
