#!/usr/bin/env python3
"""Temporary skip state and production app integration; --sanitize enables ASan/UBSan."""
from pathlib import Path
import os
import subprocess
import sys
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/scanskip-host'
OUT.mkdir(parents=True, exist_ok=True)
flags = ['-fsanitize=address,undefined'] if '--sanitize' in sys.argv else []
exe = OUT / ('scanskip.exe' if os.name == 'nt' else 'scanskip')
subprocess.run([os.environ.get('CC', 'gcc'), '-std=c11', '-O1', '-g', '-Wall', '-Wextra', '-Werror',
                *flags, '-I', str(ROOT / 'src'), str(ROOT / 'tests/scanskip_host.c'),
                str(ROOT / 'src/radio/scanskip.c'), '-o', str(exe)], check=True)
subprocess.run([str(exe)], check=True)
subprocess.run([sys.executable, str(ROOT / 'tests/scanskip_app_host.py'), *sys.argv[1:]], check=True)
