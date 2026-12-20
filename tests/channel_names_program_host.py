"""Use real program.c to verify the virtual suffix window and physical flash boundaries."""
import ctypes
import threading
import time
from chirp_host import Pipe, FLASH
from pathlib import Path
import subprocess
import sys

def build(link,enabled):
 root=Path(__file__).resolve().parents[1];out=root/"build/host";out.mkdir(exist_ok=True)
 guard=root/"src/app/serialguard.c"
 if sys.platform == "darwin":
  host_guard=out/"names_serialguard.c"
  host_guard.write_text(guard.read_text().replace('section(".ram2.serialguard")','section("__DATA,__serialguard")'))
  guard=host_guard
 lib=out/("names_program_"+str(enabled)+link+".so")
 sources=["tests/chirp_host.c","src/app/program.c","src/app/serial.c",str(guard),"src/store/settings.c","src/radio/tones.c","src/radio/txlock.c"]
 subprocess.run(["gcc","-std=gnu11",f"-DCHANNEL_NAMES16={enabled}","-O1","-Wall","-Wextra","-Werror","-shared","-fPIC","-DPROGRAM_HOST_TEST","-DCHANNELS_HOST_TEST","-DSETTINGS_ENABLE_SAVE=1",f"-DPROGRAM_BT={int(link == 'bt')}","-Isrc",*sources,"-o",str(lib)],cwd=root,check=True)
 return ctypes.CDLL(str(lib))

def crypt(data):
 return bytes(x if k == 32 or x in (0,255,k,k^255) else x^k for i,x in enumerate(data) for k in [b'CO 7'[i%4]])
for link,enabled in [(link,enabled) for enabled in (0,1) for link in ('cable','bt')]:
 lib=build(link,enabled);lib.test_flash.restype=ctypes.POINTER(ctypes.c_uint8*FLASH)
 flash=lib.test_flash().contents;ctypes.memset(flash,255,FLASH)
 assert lib.test_seed()==0 and lib.test_load()
 before=bytes(flash);stop=threading.Event()
 def loop():
  while not stop.is_set(): lib.test_poll();time.sleep(.001)
 t=threading.Thread(target=loop,daemon=True);t.start();p=Pipe(lib,link=='bt')
 try:
  p.write(b'PROGRAMCOLORPROU');assert p.read(1)==b'\x06'
  def read(a,n):
   head=bytes([82,a>>8,a&255,n]);p.write(head);reply=p.read(n+4);assert reply[:4]==head;return crypt(reply[4:])
  def write(a,data):
   p.write(bytes([87,a>>8,a&255,len(data)])+crypt(data));return p.read(1)
  if not enabled:
   assert read(0x9044,4)==b'\xff'*4
   for a in [0xD000,0xDFC0,0xE000,0xEFC0]:
    assert read(a,64)==b'\xff'*64
    assert write(a,bytes(64))!=b'\x06'
   p.write(b'E');time.sleep(.1)
   assert bytes(flash)==before
   print('default-off protocol:',link,'no capability, suffix reads or writes')
   continue
  assert read(0x9044,4)==b'UIN1'
  chunks={0xD000:bytes(range(64)),0xDFC0:bytes(range(64,128)),0xE000:bytes(range(128,192)),0xEFC0:bytes(range(192,256))}
  for a,data in chunks.items(): assert write(a,data)==b'\x06';assert read(a,64)==data
  for a in [0xB000,0xF000,0xEFC0]:
   assert write(a,bytes(128))!=b'\x06'
  p.write(b'E');time.sleep(.1)
  assert bytes(flash)[:0xBE000]==before[:0xBE000]
  assert bytes(flash)[0xC0000:]==before[0xC0000:]
  for a,data in chunks.items(): assert bytes(flash)[0xBE000+a-0xD000:0xBE000+a-0xD000+64]==data
  assert lib.test_count(2)==0 and lib.test_count(3)==0
  # Capability probing applies only to its session. A legacy identity edit clears
  # one byte without erasing the suffix sector; tones leave names alone.
  for slot in (0, 511, 512, 998):
   addr=slot*32;tail=0xBE000+slot*8
   flash[addr:addr+32]=bytes(32);flash[tail:tail+8]=b'ABCD1234'
   p.write(b'PROGRAMCOLORPROU');assert p.read(1)==b'\x06'
   assert read(0x9044,4)==b'UIN1'
   assert write(addr,bytes([1])+bytes(31))==b'\x06'
   p.write(b'E');time.sleep(.1)
   assert bytes(flash)[tail:tail+8]==b'ABCD1234'
   p.write(b'PROGRAMCOLORPROU');assert p.read(1)==b'\x06'
   rec=bytearray(read(addr,32));rec[8]=1
   assert write(addr,rec)==b'\x06'
   assert bytes(flash)[tail:tail+8]==b'ABCD1234'
   erases=lib.test_count(0)
   rec[20]=65
   assert write(addr,rec)==b'\x06'
   assert lib.test_count(0)==erases
   assert bytes(flash)[tail:tail+8]==b'\x00BCD1234'
   p.write(b'E');time.sleep(.1)
   p.write(b'PROGRAMCOLORPROU');assert p.read(1)==b'\x06'
   rec[20]=0;assert write(addr,rec)==b'\x06'
   p.write(b'E');time.sleep(.1)
   assert bytes(flash)[tail:tail+8]==b'\x00BCD1234'
  # A failed invalidation refuses the identity edit and subsequent writes.
  flash[0:32]=bytes(32);flash[0xBE000:0xBE008]=b'ABCD1234'
  before_failure=bytes(flash);lib.test_fail_tail(1)
  p.write(b'PROGRAMCOLORPROU');assert p.read(1)==b'\x06'
  assert write(0,bytes([1])+bytes(31))!=b'\x06'
  assert write(32,bytes(32))!=b'\x06'
  p.write(b'E');time.sleep(.1);lib.test_fail_tail(0)
  assert bytes(flash)==before_failure
 finally: p.write(b'E');stop.set();t.join(4)
 print('channel_names_program_host:',link,'capability, first/last blocks, buffered readback, physical mapping and rejected boundaries passed')
