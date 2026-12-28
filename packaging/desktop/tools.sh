#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import compileall

if not compileall.compile_dir('companion', quiet=1):
    raise SystemExit('Local Tools compilation failed')
with ZipFile('dist/monoCut-Local-Tools.zip','w',ZIP_DEFLATED) as archive:
    for path in sorted(Path('companion').iterdir()):
        if path.suffix in {'.py','.json','.md'}:
            archive.write(path,'monoCut/'+path.name)
    for path in sorted(Path('companion/extensions').glob('*.json')):
        archive.write(path,'monoCut/extensions/'+path.name)
    archive.write('dist/monoCut.html','monoCut/monoCut.html')
    archive.write('LICENSE','monoCut/LICENSE')
PY
