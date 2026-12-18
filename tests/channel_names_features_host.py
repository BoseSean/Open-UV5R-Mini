"""Both feature parsers must expose the optional names checkbox, including its numeric suffix."""
import json
import re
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
import { cfgCode } from './web/lib/cfg.js';
const features = parseFeatures(readFileSync('features.mk', 'utf8'));
console.log(JSON.stringify({features, cfgs: [0, 1].map(enabled => cfgCode(features, {ENABLE_CHANNEL_NAMES16: enabled}))}));
"""
page = json.loads(subprocess.check_output(
    ['node', '--input-type=module', '-e', script], cwd=ROOT, text=True))
page_features = page['features']
assert page_features == python_features
feature = next(f for f in page_features if f['name'] == 'ENABLE_CHANNEL_NAMES16')
assert feature['default'] == 0 and '9x12' in feature['help']
for enabled, expected in enumerate(page['cfgs']):
    result = subprocess.run(['make', '-p', '-n', 'FW_BUILD=web', f'ENABLE_CHANNEL_NAMES16={enabled}'],
                            cwd=ROOT, text=True, capture_output=True)
    actual = re.search(r'^CFG_HEX := (.*)$', result.stdout, re.M)
    assert actual and actual.group(1).strip() == expected, (enabled, expected)
assert page['cfgs'][0] != page['cfgs'][1]
print('channel names build option: exposed, default-off; both parsers and GNU make settings codes agree')
