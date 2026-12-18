/* Full names preserve the legacy ABI and stock records; suffix damage must fail closed. */
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "store/channels.h"
static unsigned char flash[0x200000];
static int fail_write, cut_program = -1;
void EXTFLASH_Read(uint32_t a, uint8_t *b, uint32_t n) { assert(a + n <= sizeof flash); memcpy(b, flash + a, n); }
static void allowed(uint32_t a, uint32_t n) {
 assert((a < 0x8000 && n <= 0x8000 - a) || (a >= CHANNEL_NAMES_ADDR && a < CHANNEL_NAMES_END && n <= CHANNEL_NAMES_END - a));
}
int EXTFLASH_Erase4K(uint32_t a) { allowed(a,4096); assert(!(a & 4095)); if (fail_write) return -1; memset(flash+a,255,4096); return 0; }
int EXTFLASH_Program(uint32_t a, const uint8_t *b, uint32_t n) {
 allowed(a,n); if (fail_write) return -1;
 if(cut_program>=0 && a>=CHANNEL_NAMES_ADDR) {
  unsigned stop=(unsigned)cut_program<n?(unsigned)cut_program:n;
  for(unsigned i=0;i<stop;i++) flash[a+i]&=b[i];
  return -1;
 }
 for (unsigned i=0;i<n;i++) { assert((flash[a+i]&b[i])==b[i]); flash[a+i]=b[i]; } return 0;
}
static void expect(unsigned n, const char *want) { char got[17]; assert(CHANNEL_LoadName(n,got)); assert(!strcmp(got,want)); }
int main(void) {
 memset(flash,255,sizeof flash); memset(flash+0xF000,0x5A,4096);
 Channel_t c={.rx=14652000,.tx=14652000,.scan=true,.has_ext=true,.squelch=3};
 strcpy(c.name,"TWELVE CHARS"); assert(sizeof c==36);
 const unsigned slots[]={0,1,3,4,511,512,998};
 for (unsigned i=0;i<sizeof slots/sizeof *slots;i++) {
  unsigned n=slots[i]; assert(!CHANNEL_Save(n,&c));
  expect(n,"TWELVE CHARS"); assert(!CHANNEL_Rename(n,"LONG CHANNEL ABC")); expect(n,"LONG CHANNEL ABC");
  Channel_t old; assert(CHANNEL_Load(n,&old)); assert(!strcmp(old.name,"LONG CHANNEL"));
  old.rx+=100; old.narrow=true; assert(!CHANNEL_Save(n,&old)); expect(n,"LONG CHANNEL ABC");
 }
 assert(CHANNEL_Rename(0,"SEVENTEEN CHARS!!X")); expect(0,"LONG CHANNEL ABC");
 assert(CHANNEL_Rename(999,"INVALID"));
 assert(!CHANNEL_Rename(0,"ABCDEFGHIJK LMNO")); expect(0,"ABCDEFGHIJK LMNO");
 Channel_t spaced; assert(CHANNEL_Load(0,&spaced)); spaced.low_power=true; assert(!CHANNEL_Save(0,&spaced)); expect(0,"ABCDEFGHIJK LMNO");
 assert(!CHANNEL_Rename(0,"ABCDEFGHIJKL")); expect(0,"ABCDEFGHIJKL");
 for(unsigned len=13;len<=16;len++) { char name[17]="ABCDEFGHIJKLMNOP";name[len]=0; assert(!CHANNEL_Rename(0,name));expect(0,name); }
 /* A legacy edit of the prefix or RX invalidates the suffix, without damaging the legacy record. */
 flash[20]='Z'; expect(0,"ZBCDEFGHIJKL"); flash[20]='A'; expect(0,"ABCDEFGHIJKLMNOP");
 unsigned char saved[8];memcpy(saved,flash+CHANNEL_NAMES_ADDR,8);
 for(unsigned i=0;i<64;i++){ flash[CHANNEL_NAMES_ADDR+i/8]^=1u<<(i%8); expect(0,"ABCDEFGHIJKL");memcpy(flash+CHANNEL_NAMES_ADDR,saved,8); }
 fail_write=1;assert(CHANNEL_Rename(0,"CHANGED NAME XYZ"));fail_write=0;expect(0,"ABCDEFGHIJKLMNOP");
 assert(!CHANNEL_Delete(0)); assert(!CHANNEL_Save(0,&c));expect(0,"TWELVE CHARS");expect(1,"LONG CHANNEL ABC");
 assert(!CHANNEL_Rename(0,"ABCDEFGHIJKLMNOP"));
 const unsigned char vector[40] = {0x00, 0x20, 0x65, 0x14, 0x00, 0x20, 0x65, 0x14, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x03, 0x59, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x4f, 0x50, 0xa8, 0x68, 0x5f, 0x08};
 assert(!memcmp(flash,vector,32) && !memcmp(flash+CHANNEL_NAMES_ADDR,vector+32,8));
 /* Interrupt an erase/rewrite at every byte of its first record and the sector boundaries.
  * The prefix survives; CRC-invalid suffixes fall back. Other suffixes may be lost: not atomic. */
 unsigned char snapshot[8192];memcpy(snapshot,flash+CHANNEL_NAMES_ADDR,sizeof snapshot);
 for(unsigned cut=0;cut<=4096;cut+=(cut<40?1:4056)) {
  memcpy(flash+CHANNEL_NAMES_ADDR,snapshot,sizeof snapshot);cut_program=(int)cut;
  assert(CHANNEL_Rename(0,"ABCDEFGHIJKLZZZZ"));cut_program=-1;
  char back[17];assert(CHANNEL_LoadName(0,back));
  assert(!strcmp(back,"ABCDEFGHIJKL")||!strcmp(back,"ABCDEFGHIJKLZZZZ"));
  Channel_t legacy;assert(CHANNEL_Load(0,&legacy));assert(!strcmp(legacy.name,"ABCDEFGHIJKL"));
 }
 memcpy(flash+CHANNEL_NAMES_ADDR,snapshot,sizeof snapshot);
 for(unsigned i=0xF000;i<0x10000;i++) assert(flash[i]==0x5A);
 puts("channel_names_host: boundaries, ABI, persistence, rename, legacy edits, 64 bit corruptions, failed writes and calibration passed");
}
