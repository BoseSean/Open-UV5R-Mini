#!/usr/bin/env python3
r"""Build and run tests/userfont_host.c: the channel name's font (src/ui/userfont.c), the theme record's slot, and
the remote link's font upload (src/app/remset.c, src/app/program.c) against a fake external flash and LCD.

    python tests/userfont_host.py

Needs a host gcc (MSYS2 mingw64 on Windows: put C:\msys64\mingw64\bin on PATH).
"""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')


def build():
    """The test's executable, or None when it does not build. tests/fontpack_c_host.py uses the same one."""
    out = os.path.join(ROOT, 'build', 'host')
    os.makedirs(out, exist_ok=True)
    exe = os.path.join(out, 'userfont_host.exe' if os.name == 'nt' else 'userfont_host')
    env = dict(os.environ, TMPDIR=out, TEMP=out, TMP=out)
    # -DTHEME_DYNAMIC: the system's own build, where COLOR_* read gTheme; -DDEBUGGING: the monitors, so MON_Char is
    # called too; -DPROGRAM_HOST_TEST: program.c without the UART and the pins.
    r = subprocess.run(['gcc', '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror',
                        '-DTHEME_DYNAMIC', '-DPROGRAM_ENABLE=1', '-DSETTINGS_ENABLE_SAVE=1', '-DDEBUGGING=1',
                        '-DPROGRAM_HOST_TEST', '-I', SRC,
                        os.path.join(ROOT, 'tests', 'userfont_host.c'),
                        os.path.join(SRC, 'ui', 'theme.c'), os.path.join(SRC, 'ui', 'userfont.c'),
                        os.path.join(SRC, 'ui', 'helper.c'), os.path.join(SRC, 'ui', 'font.c'),
                        os.path.join(SRC, 'app', 'remset.c'), os.path.join(SRC, 'app', 'program.c'),
                        os.path.join(SRC, 'app', 'serial.c'), os.path.join(SRC, 'app', 'serialguard.c'),
                        os.path.join(SRC, 'store', 'settings.c'), os.path.join(SRC, 'radio', 'tones.c'),
                        os.path.join(SRC, 'radio', 'txlock.c'), '-o', exe],
                       env=env, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout + r.stderr)
        return None
    return exe


def main():
    exe = build()
    if not exe:
        print('FAIL: userfont_host.c did not build')
        return 1
    rc = subprocess.run([exe], env=dict(os.environ, TEMP=os.path.join(ROOT, 'build', 'host'))).returncode

    def read(*p):
        with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
            return f.read().replace('\r\n', '\n')

    def ok(cond, what):
        print('%s %s' % ('ok  ' if cond else 'FAIL', what))
        return 0 if cond else 1

    # the files, the table and the switches the build needs
    rc |= ok('src/ui/userfont.c' in read('sources.mk'), 'sources.mk: userfont.c is in the system')
    rc |= ok('EXTFLASH_FONT_LO' in read('src', 'driver', 'extflash_map.h')
             and 'EXTFLASH_FONT_LO' in read('src', 'driver', 'extflash.c'),
             'extflash: the font sector is one of the areas it writes')
    rc |= ok('table SYS_FEATURE_THEME 11 3 8 36 size rev get set reset font_get font_set font_info sysfont_get sysfont_set'
             in read('tools', 'api.baseline'), 'api.baseline: the table at revision 3')
    rc |= ok('sysfont_get' in read('src', 'module', 'abi.h') and 'sizeof(ThemeFeature_t) == 36'
             in read('src', 'module', 'abi.h'), 'abi.h: the table\'s new layout')
    rc |= ok('sysfont_set' in read('docs', 'app_api.h'), 'docs/app_api.h: the new members')
    rc |= ok('c.font' in read('web', 'lib', 'settings.js'), 'web/lib/settings.js: readConf reads font')
    settings = read('web', 'lib', 'settings.js')
    rc |= ok(all(n in settings for n in ('readFonts', 'writeFont', 'useFont')),
             'web/lib/settings.js: the page\'s font slot helpers')
    rc |= ok('font use' in read('src', 'app', 'remset.c') and 'font use N' in read('src', 'app', 'remset.h'),
             'remset: font use and font get are the link\'s commands')
    rc |= ok('font use N [sys]' in read('src', 'app', 'remset.h'), 'remset.h: the menus\' font is a command too')
    rc |= ok('UFONT_Init()' in read('src', 'ui', 'theme.c') and 'UFONT_SysInit()' in read('src', 'ui', 'theme.c'),
             'theme.c: both fonts are set up at power-on')
    rc |= ok('UFONT_SysGlyph' in read('src', 'ui', 'helper.c'),
             'helper.c: UI_PrintString draws the system font when there is one')

    if rc:
        print('FAIL')
    return 1 if rc else 0


if __name__ == '__main__':
    sys.exit(main())
