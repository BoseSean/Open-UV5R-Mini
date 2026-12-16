#!/usr/bin/env python3
"""Exercise battery learning and the actual app.c load/save code on the host."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build' / 'host'
OUT.mkdir(parents=True, exist_ok=True)
app = (ROOT / 'src/app/app.c').read_text()
start = app.index('#define BATT_REC ')
end = app.index('static void batcal_reset(', start)
(OUT / 'battery_full_store.h').write_text(app[start:end])
for save in (0, 1):
    exe = OUT / f'battery_full_host_{save}'
    subprocess.run(['gcc', '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror',
                    f'-DSETTINGS_ENABLE_SAVE={save}', '-I', str(ROOT / 'src'), '-I', str(OUT),
                    str(ROOT / 'tests/battery_full_host.c'), '-o', str(exe)], check=True)
    subprocess.run([str(exe)], check=True)
