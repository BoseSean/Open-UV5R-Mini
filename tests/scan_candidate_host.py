#!/usr/bin/env python3
"""Run the real app scan scheduler and scan timers with controlled receiver events."""
from pathlib import Path
import os
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/scan-candidate-host'
OUT.mkdir(parents=True, exist_ok=True)
app = (ROOT / 'src/app/app.c').read_text()

def function(name):
    match = re.search(r'^static void ' + name + r'\(void\)\n\{', app, re.M)
    assert match, name
    return app[match.start():app.index('\n}', match.end()) + 2]

# Exercise production hop eligibility and tone-delay integration, not a second model of them.
(OUT / 'app_scan.inc').write_text('\n'.join(function(n) for n in ('scan_hop', 'scan_tick')) + '\n')
flags = ['-fsanitize=address,undefined'] if '--sanitize' in sys.argv else []
for fast in (0, 1):
    exe = OUT / ('scan%d' % fast + ('.exe' if os.name == 'nt' else ''))
    subprocess.run([os.environ.get('CC', 'gcc'), '-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Werror',
                    *flags, '-DFAST_SCAN=%d' % fast, '-I', str(ROOT / 'src'), '-I', str(OUT),
                    str(ROOT / 'tests/scan_candidate_host.c'), str(ROOT / 'src/radio/scan.c'),
                    '-o', str(exe)], check=True)
    subprocess.run([str(exe)], check=True)
