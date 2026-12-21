#!/usr/bin/env python3
"""Check the production display selection/formatting functions with receiver/zone stand-ins."""
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/display-host'
OUT.mkdir(parents=True, exist_ok=True)
app = (ROOT / 'src/app/app.c').read_text()
helper = (ROOT / 'src/ui/helper.c').read_text()


def function(source, name):
    # These functions end with a brace at column zero; nested blocks are indented.
    start = re.search(r'^.*\b' + name + r'\([^\n]*\)\s*(?:/\*.*\*/)?\n\{', source, re.M)
    if not start:
        raise ValueError('function not found: ' + name)
    end = source.index('\n}', start.end()) + 2
    return source[start.start():end] + '\n'


start = app.index('enum { SET_CHOICES')
end = app.index('static bool mode_save', start)
items = app[start:end]
for name in ['L_DISP']:
    items += next(line + '\n' for line in app.splitlines() if re.match(r'^static .*\b' + name + r'\b', line))
# Compile the same function bodies used by firmware, without the unrelated application/hardware loop.
(OUT / 'app_display.inc').write_text(
    items + function(helper, 'UI_FormatDec') +
    ''.join(function(app, n) for n in ['display_set', 'put_num', 'copy_text', 'bc_mode', 'side_view', 'display_order', 'set_index', 'set_to']))
exe = OUT / 'display_host'
subprocess.run(['gcc', '-std=c11', '-Wall', '-Wextra', '-Werror', '-DAPP_FM_ENABLE=0', '-DCHANNEL_NAMES16=%d' % ('--names16' in sys.argv), '-I', str(ROOT / 'src'), '-I', str(OUT),
                str(ROOT / 'tests/display_host.c'), str(ROOT / 'src/radio/tones.c'), '-o', str(exe)], check=True)
subprocess.run([str(exe)], check=True)
