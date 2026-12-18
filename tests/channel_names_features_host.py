"""Both feature parsers must expose the optional names checkbox, including its numeric suffix."""
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'web' / 'tools'))
from mksite import parse_features

python_features = parse_features(ROOT / 'features.mk')
script = """
import { readFileSync } from 'node:fs';
import { parseFeatures } from './web/lib/features.js';
console.log(JSON.stringify(parseFeatures(readFileSync('features.mk', 'utf8'))));
"""
page_features = json.loads(subprocess.check_output(
    ['node', '--input-type=module', '-e', script], cwd=ROOT, text=True))
assert page_features == python_features
feature = next(f for f in page_features if f['name'] == 'ENABLE_CHANNEL_NAMES16')
assert feature['default'] == 0 and '9x12' in feature['help']
print('channel names build option: present, default-off, both feature parsers agree')
