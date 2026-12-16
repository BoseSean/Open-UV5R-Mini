#!/usr/bin/env python3
"""Writes docs/app_api.h: everything an app can use, in one file, taken from the headers.

    python tools/mkappapi.py            writes it
    python tools/mkappapi.py --check    fails if it is out of date (make check)

The names come from src/module/modules.def, the feature tables from tools/mkapi.py, the declarations and their comments
from the headers under src/. Edit those, not the file.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'app_api.h')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import mkapi  # noqa: E402  (ABI and TABLES: the feature tables)


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read().replace('\r\n', '\n')


def exported():
    out = {'fn': [], 'var': []}
    for ln in read('src', 'module', 'modules.def').split('\n'):
        w = ln.split('#')[0].split()
        if w and w[0] in out:
            out[w[0]].append(w[1].partition('=')[0])
    return out['fn'], out['var']


def frozen():
    doc = read('docs', 'MAKE-APPS.md')
    names = set()
    if '## Frozen calls' in doc:
        for ln in doc.split('## Frozen calls', 1)[1].split('\n'):
            if ln.startswith('- '):
                names.update(re.findall(r'`([A-Za-z_]\w*)`', ln))
    return names


def headers():
    found = []
    for d, _, files in os.walk(os.path.join(ROOT, 'src')):
        found += [os.path.relpath(os.path.join(d, n), os.path.join(ROOT, 'src')).replace(os.sep, '/')
                  for n in files if n.endswith('.h')]
    # userapp.h's own prototypes (memcpy, memset) come last: a module's header says more
    return sorted(found, key=lambda n: (n == 'app/userapp.h', n))


def items(text):
    """(kind, source) in order: 'comment', 'blank', 'code' (a line of the preprocessor, or a statement)."""
    i, n = 0, len(text)
    while i < n:
        j = text.find('\n', i)
        j = n if j < 0 else j
        line = text[i:j]
        s = line.strip()
        if not s:
            yield 'blank', ''
        elif s.startswith('//'):
            yield 'comment', line
        elif s.startswith('/*'):
            k = text.find('*/', i)
            j = text.find('\n', k)
            j = n if j < 0 else j
            yield 'comment', text[i:j]
        elif s.startswith('#'):
            while text[i:j].rstrip().endswith('\\'):
                j = text.find('\n', j + 1)
            yield 'code', text[i:j]
        elif s.startswith('extern "C"') or s == '}':
            pass
        else:
            depth, k = 0, i
            while k < n:
                two = text[k:k + 2]
                if two == '/*':
                    k = text.find('*/', k) + 2
                    continue
                if two == '//':
                    k = text.find('\n', k)
                    continue
                c = text[k]
                if c in '{(':
                    depth += 1
                elif c in '})':
                    depth -= 1
                    if c == '}' and depth == 0 and not text[i:k].lstrip().startswith(('typedef', 'enum', 'struct')):
                        break                       # a function with its body
                elif c == ';' and depth == 0:
                    break
                k += 1
            j = text.find('\n', k)
            j = n if j < 0 else j
            while text[i:j].rfind('/*') > text[i:j].rfind('*/'):   # a comment after it goes on
                j = text.find('\n', text.find('*/', j))
                j = n if j < 0 else j
            yield 'code', text[i:j]
        i = j + 1


def bare(code):
    return re.sub(r'//[^\n]*|/\*.*?\*/', ' ', code, flags=re.S)


def build():
    fns, variables = exported()
    old = frozen()
    left_fn, left_var = set(fns), set(variables)
    tables = {t[2] for t in mkapi.TABLES} | {'InputEdge_t'}
    sections, table_text = [], []
    for h in headers():
        got, notes, shown, defines = [], [], False, []
        for kind, src in items(read('src', *h.split('/'))):
            if kind == 'blank':
                notes, shown = [], False
            elif kind == 'comment':
                if shown:
                    notes, shown = [], False
                notes.append(src)
            else:
                b = bare(src).strip()
                td = re.match(r'typedef\b.*\}\s*(\w+)\s*;', b, re.S)
                if td and td.group(1) in tables:
                    table_text.append((h, defines, notes + [src]))
                    defines, notes = [], []
                    continue
                if re.match(r'#define\s+(\w+_(REV|MAX|LEN)|LIGHT_[A-Z]+)\b', b):
                    defines.append(src)
                name = None
                if b.startswith('extern'):
                    for v in left_var:
                        if re.search(r'\b%s\b' % v, b):
                            name, pool = v, left_var
                            break
                elif not b.startswith(('#', 'typedef', 'static')):
                    m = re.search(r'\b([A-Za-z_]\w*)\s*\(', b)
                    if m and m.group(1) in left_fn:
                        name, pool = m.group(1), left_fn
                if name:
                    pool.discard(name)
                    if not shown:
                        got += notes
                    mark = '   /* frozen */' if name in old else ''
                    got.append(src.rstrip() + mark)
                    shown = True
                else:
                    notes, shown = [], False
        if got:
            sections.append((h, got))

    s = ['/* Open-UV5R-Mini: what an app can use, in one file.',
         ' *',
         ' * GENERATED by tools/mkappapi.py from the headers under src/ and src/module/modules.def. Do not edit it.',
         ' * It is for reading: an app includes "app/userapp.h", not this file. docs/MAKE-APPS.md is the guide.',
         ' *',
         ' * Part 1: the feature tables, asked for with SYS_Feature(id, rev). A system without one answers 0.',
         ' * Part 2: the system\'s functions and variables, by header. "frozen": usable, but its behaviour is not',
         ' *         promised across a major version of the interface.',
         ' */', '', '/* ---- 1. Feature tables ---- */', '']
    ids = [ln for ln in read('src', 'module', 'feature.h').split('\n') if ln.startswith('#define SYS_FEATURE_')]
    s += ids + ['']
    for h, defines, body in table_text:
        s += ['/* %s */' % h] + defines + body + ['']
    s += ['/* ---- 2. Functions and variables ---- */', '']
    for h, got in sections:
        s += ['/* ==== %s ==== */' % h] + got + ['']
    ua = read('src', 'app', 'userapp.h')
    s += ['/* ---- 3. The helpers of app/userapp.h ---- */', '', ua[ua.index('/* The app itself'):ua.rindex('#endif')].rstrip(), '']
    missing = sorted(left_fn | left_var)
    if missing:
        s += ['/* Exported, with no declaration in a header (used by the apps that were once part of the system):']
        s += [' *   %s' % m for m in missing] + [' */', '']
    return '\n'.join(s).rstrip() + '\n', missing


def main():
    text, missing = build()
    if '--check' in sys.argv:
        have = read('docs', 'app_api.h') if os.path.exists(OUT) else ''
        if have != text:
            print('FAIL docs/app_api.h is out of date: run python tools/mkappapi.py')
            return 1
        print('ok   docs/app_api.h matches the headers')
        return 0
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    print('wrote docs/app_api.h (%d lines, %d without a declaration)' % (text.count('\n'), len(missing)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
