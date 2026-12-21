"""Fail if any declared external-flash region overlaps, including protected stock data."""
import itertools,re
from pathlib import Path
root=Path(__file__).resolve().parents[1]
s=(root/'src/driver/extflash_map.h').read_text()
ranges={}
for name,end,value in re.findall(r'^#define EXTFLASH_(\w+)_(LO|HI)\s+(0x[0-9a-fA-F]+)u',s,re.M):
 ranges.setdefault(name,{})[end]=int(value,16)
assert len(ranges)>=8
ranges.update(CALIBRATION={'LO':0xF000,'HI':0x10000},STOCK_RESOURCES={'LO':0x10000,'HI':0x8C000})
for name,r in ranges.items():
 assert set(r)=={'LO','HI'},name
 assert 0<=r['LO']<r['HI']<=0x200000 and not (r['LO']%4096 or r['HI']%4096),name
for (a,x),(b,y) in itertools.combinations(ranges.items(),2):
 assert x['HI']<=y['LO'] or y['HI']<=x['LO'],f'{a} overlaps {b}: migration required'
assert ranges['NAMES']['HI']-ranges['NAMES']['LO']>=999*8
print('external-flash map: all declared allocations aligned, bounded and disjoint; calibration and stock resources protected')
