/* Open-UV5R-Mini: the settings and the power-on picture over the remote link, for the web page's Tools tab
 * (web/lib/settings.js). The radio says itself what it has: the rows are the menu's own (app.c SECTIONS), so a row
 * added to the menu shows up on the page, and one that isn't in the build, or whose app isn't in the radio, doesn't.
 * Commands of app/monitor.h ('!' lines, '@' answers):
 *
 *   !set                      @conf save=0|1 boot=BYTES, then @sec N ROWS NAME for each section with settings
 *   !set sec N [FROM]         its rows from the FROMth: @set ID KIND A B NAME|VALUE; @more: there are more
 *   !set opt ID [FROM]        the choices of a list row: @opt a|b|c; @more
 *   !set put ID VALUE         changes it and answers with the row as it is now (kept like a change on the radio)
 *   !boot r OFF [LINES]       96 bytes of the power-on picture a line: @d OFF base64
 *   !boot w OFF base64        up to 96 bytes of it
 *   !boot end                 writes what is still in memory
 *   !font r SLOT OFF [LINES]  96 bytes of a channel-name font (ui/userfont.h), slot 1 or 2: @d OFF base64
 *   !font w SLOT OFF base64   up to 96 bytes of it
 *   !font x SLOT              the slot blank again, 0xFF
 *   !font use N               the channel name's font: 0 the built-in one, 1 or 2 a slot
 *   !font use N [sys]         the menus' and settings' font, a slot of 6 x 8 at most
 *   !font get                 @font ACTIVE NAME1|NAME2 SYS, '-' for an empty slot, a space as '_'
 *   !font end                 writes what is still in memory, then checks both fonts' slots
 *
 *   KIND  list (A choices, B the one set, -1 = none of them; VALUE in put: its number), text (A the longest),
 *         num (whole, A to B; a unit may follow in VALUE), dec (with a point, A to B), step (put + or -)
 */
#ifndef APP_REMSET_H
#define APP_REMSET_H

#include <stdbool.h>
#include <stdint.h>
#include "app/menu.h"

/* 0 = done, else why not (after "@err ") */
const char *REMSET_Command(const char *args);
const char *REMSET_Boot(const char *args);
const char *REMSET_Font(const char *args);
bool        REMSET_Busy(void);           /* a picture is coming in: read the link faster */

/* ---- what the radio has (app.c) */
int         SETLIST_Sections(void);
const char *SETLIST_Section(int sec);
int         SETLIST_Row(int sec, int r);     /* the id of its r-th setting; -1 after the last */
bool        SETLIST_Get(int id, SetRow_t *o);
const char *SETLIST_Option(int id, int k, char b[24]);
const char *SETLIST_Put(int id, const char *v);   /* 0, or why not */

#endif
