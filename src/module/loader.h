/* Open-UV5R-Mini: the apps there are (docs/PATCH-UPDATE.md). Each app is a module of its own in flash, found at
 * power-on by its header (module/map.h), so one can be put in, replaced or taken out without touching the rest. The FM
 * radio is part of the system. The system knows an app only by its id (modules.h MOD_*). */
#ifndef MODULE_LOADER_H
#define MODULE_LOADER_H

#include <stdbool.h>
#include "app/apps.h"
#include "module/map.h"
#include "module/modules.h"

#define MODULES_MAX (51 + 64)          /* 51 of the main flash, 64 of the external one (module/shelf.h SHELF_MAX) */

typedef struct {
	const AppDef_t *def;                    /* an app of the shelf: only its name is there, until MODULES_Ready */
	const char *name;
	uint16_t    ver, size;
	uint8_t     id, flags;                  /* MOD_F_* */
	bool        shelf;                      /* kept in the external flash (shelf.h) */
} ModRow_t;

void             MODULES_Init(void);            /* at power-on: finds them and sets up their RAM */
bool             MODULES_Good(const ModHead_t *h);
int              MODULES_Count(bool bt);        /* shown under APPS (false) or BLUETOOTH (true) */
const AppDef_t  *MODULES_At(bool bt, int i);
const AppDef_t  *MODULES_Find(uint8_t id);      /* 0: not there */
void             MODULES_Open(const AppDef_t *def);   /* before an app opens: the shared RAM is its own now */
uint8_t          MODULES_Id(const AppDef_t *def);
const ModHead_t *MODULES_HeadOf(const AppDef_t *def);   /* 0: part of the system, or not there */
bool             MODULES_RfAllowed(const AppDef_t *def);   /* its image declares APP_RF (app/rf.c) */
void             MODULES_Drop(const ModHead_t *h);      /* it was taken out of the flash: out of the list too */
const char      *MODULES_Name(const ModHead_t *h);
const ModHead_t *MODULES_Head(int i);           /* the i-th module, 0 after the last */

/* Apps of the shelf (module/shelf.h). The functions above give one's stand-in, and the real AppDef_t while it is in the run slot. */
bool             MODULES_Row(int i, ModRow_t *r);       /* the i-th app that isn't part of the system, wherever it is; false after the last */
bool             MODULES_RowOf(const AppDef_t *def, ModRow_t *r);
/* A mode app's modes (map.h ModHead_t modes): their names, each ended by a 0, "" after the last; out[0] 0: it gives none */
void             MODULES_ModeNames(uint8_t id, char out[20]);
/* How many BUTTON MAP shortcuts the app of that id has (0 to 4); out gets their names, each ended by a 0. The count
 * is ModHead_t's zero byte and the names are in its modes (#define APP_SHORTCUTS; not with MOD_F_MODE). */
#define MOD_ZERO_HOME    0x80u
bool             MODULES_Home(uint8_t id);      /* it can be the home app (#define APP_HOME 1): ModHead_t zero bit 7 */
unsigned         MODULES_Shortcuts(uint8_t id, char out[20]);
/* What can be run: def itself, or the app copied into the run slot, which takes up to a second. 0: it can't, *why says so */
const AppDef_t  *MODULES_Ready(const AppDef_t *def, const char **why);
void             MODULES_Evict(void);           /* the run slot is about to be written */
void             MODULES_Reshelve(void);        /* the shelf changed: the list again */

#endif
