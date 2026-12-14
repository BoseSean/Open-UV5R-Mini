#!/usr/bin/env python3
"""Real app list/cache/progress and display-cadence functions with counted flash stubs."""
from pathlib import Path
import os
import re
import subprocess
import sys
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/scan-view-host'
OUT.mkdir(parents=True, exist_ok=True)
app = (ROOT / 'src/app/app.c').read_text()
def function(name):
    m = re.search(r'^static [^\n]+\b' + name + r'\([^\n]*\)\n\{', app, re.M)
    assert m, name
    return app[m.start():app.index('\n}', m.end()) + 2]
(OUT / 'app_scan_view.inc').write_text('\n'.join(function(n) for n in ('scan_map', 'scan_next', 'scan_progress', 'main_draw_due')))
# Explicit edits/switches invalidate the snapshots; normal hops never rebuild them.
for name in ('zone_apply', 'memory_put', 'side_load'):
    assert 'if (s_mr && SCAN_Active()) scan_map();' in function(name), name
assert 'scan_map()' not in function('scan_next')
assert re.search(r'if \(p == PROGRAM_DONE_WRITTEN\) \{[^}]*scan_map\(\)', app)
flags = ['-fsanitize=address,undefined'] if '--sanitize' in sys.argv else []
exe = OUT / ('scan_view.exe' if os.name == 'nt' else 'scan_view')
subprocess.run([os.environ.get('CC', 'gcc'), '-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Werror', *flags,
                '-I', str(ROOT / 'src'), '-I', str(OUT), str(ROOT / 'tests/scan_view_host.c'),
                str(ROOT / 'src/radio/scan.c'), str(ROOT / 'src/radio/scanskip.c'), '-o', str(exe)], check=True)
subprocess.run([str(exe)], check=True)
