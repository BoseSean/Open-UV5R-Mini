/* Open-UV5R-Mini: compile-time UI language selection (assets/i18n/, tools/mki18n.py). */
#ifndef UI_I18N_H
#define UI_I18N_H

#define UI_LANG_EN    0
#define UI_LANG_ZH_CN 1

#ifndef UI_LANG
#define UI_LANG UI_LANG_EN
#endif

#if UI_LANG == UI_LANG_ZH_CN
#define UI_FONT_CJK 1
#include "ui/i18n_zh_cn.h"
#else
#define UI_FONT_CJK 0
#include "ui/i18n_en.h"
#endif

#define TR(id) I18N_##id

#endif
