#include <assert.h>
#include <stdint.h>
#include <string.h>
#include <stdio.h>
#include "store/channels.h"
static uint8_t flash[0x200000];
void EXTFLASH_Read(uint32_t a,uint8_t *b,uint32_t n) { assert(a+n<=sizeof flash); memcpy(b,flash+a,n); }
int EXTFLASH_Erase4K(uint32_t a) { assert(a<0x8000);memset(flash+a,255,4096);return 0; }
int EXTFLASH_Program(uint32_t a,const uint8_t *b,uint32_t n) {assert(a+n<=0x8000);memcpy(flash+a,b,n);return 0;}
int main(void) {
 assert(CHANNEL_NAME_MAX==12 && sizeof(Channel_t)==36);
 memset(flash,255,sizeof flash);memset(flash+CHANNEL_NAMES_ADDR,0x5A,8192);
 Channel_t c={.rx=14652000,.tx=14652000};strcpy(c.name,"ABCDEFGHIJKL");
 assert(!CHANNEL_Save(0,&c));char name[13];assert(CHANNEL_LoadName(0,name)&&!strcmp(name,c.name));
 assert(CHANNEL_Rename(0,"ABCDEFGHIJKLM"));assert(!CHANNEL_Rename(0,"SHORT"));
 uint8_t block[32]={0};assert(STORE_Put(CHANNEL_NAMES_ADDR,block));assert(STORE_Put(CHANNEL_NAMES_END-32,block));
 assert(!CHANNEL_Delete(0));
 for(unsigned i=CHANNEL_NAMES_ADDR;i<CHANNEL_NAMES_END;i++)assert(flash[i]==0x5A);
 puts("default-off storage: 12-character limit, ABI and suffix preservation passed");
}
