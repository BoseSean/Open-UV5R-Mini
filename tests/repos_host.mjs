import './apptext_host.mjs';
// Apps from other repositories (web/lib/repos.js), with a made-up GitHub; nothing is fetched.
//   node tests/repos_host.mjs
import { newerOurs, entry as cardOf } from '../web/lib/ours.js';
import { parseRepo, repoName, repoUrl, sameRepo, fetchRepo, stateOf, aboutOf } from '../web/lib/repos.js';
import { splitFiles } from '../web/lib/appfiles.js';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const throws = t => { try { parseRepo(t); return ''; } catch (e) { return e.message; } };

for (const t of ['some-one/my.apps', 'https://github.com/some-one/my.apps', 'http://www.github.com/some-one/my.apps/', ' github.com/some-one/my.apps.git ',
  'git@github.com:some-one/my.apps.git', 'https://github.com/some-one/my.apps?tab=readme#x'])
  check(repoUrl(parseRepo(t)) === 'https://github.com/some-one/my.apps', t);
check(repoName(parseRepo('https://github.com/a/b/tree/dev/radio/apps')) === 'a/b (dev, radio/apps)', 'a folder of a branch');
check(sameRepo(parseRepo('A/B'), parseRepo('https://github.com/a/b')), 'the same one, other letters');
for (const t of ['', 'x', 'https://gitlab.com/a/b', 'ftp://github.com/a/b', 'a/..', 'a/b/issues', 'a b/c', 'https://github.com/a/b/tree/dev/../..', '-a/b', 'a/b/tree/x%2Fy'])
  check(throws(t) !== '', `refused: "${t}": ${throws(t)}`);

const app = (name, ver, first = '') => `${first}#include "app/userapp.h"\n#define APP_VERSION "${ver}"\nUSER_APP("${name}", enter, key, tick, leave, "");\n`;
const FILES = {
  'README.md': '# apps', 'one.c': app('ONE', '1.2', '// ONE: does one thing.\n'), 'more/two.c': app('TWO', '1.0', '/* Two things.\n * And more. */\r\n').replace(/\n/g, '\r\n'),
  'lib/other.c': 'int x;', 'more/one.c': app('ONE', '9.0'), 'bad.c': app('BAD', '300.1'), 'a b/three.c': app('THREE', '0.1'),
};
const asked = [];
const reply = (status, body) => ({ status, ok: status === 200, headers: new Map(), json: async () => body, text: async () => body });
const github = (over = {}) => async u => {
  asked.push(u);
  if (over.status) return reply(over.status, {});
  if (u.includes('/commits/')) return reply(200, { sha: 'c'.repeat(40), commit: { committer: { date: '2026-11-29T01:02:03Z' } } });
  if (u.includes('/git/trees/')) return reply(200, { truncated: false, tree: [...Object.keys(FILES).map(path => ({ path, type: 'blob', mode: '100644', size: FILES[path].length })),
    { path: 'huge.c', type: 'blob', mode: '100644', size: 9e6 }, { path: 'link.c', type: 'blob', mode: '120000', size: 5 }, { path: 'dir.c', type: 'tree', mode: '040000' }] });
  const p = decodeURIComponent(u.split('c'.repeat(40) + '/')[1]);
  return p in FILES ? reply(200, FILES[p]) : reply(404, '');
};
let r = await fetchRepo(parseRepo('me/apps'), github());
check(r.apps.map(a => a.name).join() === 'ONE,THREE,TWO' && r.date === '2026-11-29', 'the apps: ' + r.apps.map(a => a.name));
check(r.apps[0].ver === 0x102 && r.apps[0].about === 'does one thing.' && r.apps[2].about === 'Two things. And more.' && !r.apps[2].code.includes('\r'), 'version and what it is: ' + JSON.stringify(r.apps.map(a => a.about)));
check(r.skipped.map(s => s.path).sort().join() === 'bad.c,huge.c,more/one.c', 'left out: ' + JSON.stringify(r.skipped));
check(!asked.some(u => /huge|link\.c|dir\.c/.test(u)) && asked.filter(u => u.includes('api.github.com')).length === 2 && asked.filter(u => u.startsWith('https://raw.')).every(u => u.includes('c'.repeat(40))), 'two counted requests, the files at that commit');
r = await fetchRepo(parseRepo('https://github.com/me/apps/tree/main/more'), github());
check(r.apps.map(a => a.path).join() === 'more/one.c,more/two.c', 'only that folder');
for (const s of [404, 403, 500]) check(await fetchRepo(parseRepo('a/b'), github({ status: s })).then(() => false, e => e.message), `${s} is said`);

// folders with a manifest.json
const plain = n => `#include "app/userapp.h"\nUSER_APP("${n}", enter, key, tick, leave, "");\n`;
for (const k of Object.keys(FILES)) delete FILES[k];
Object.assign(FILES, {
  'four/four.c': plain('FOUR'), 'four/manifest.json': JSON.stringify({ name: 'FOUR', title: 'Four', version: '2.3', category: 'Games', description: 'Says "four"\\\n.', quiet: true, author: '@octo-cat' }),
  'five/five.c': plain('FIVE'), 'five/manifest.json': JSON.stringify({ name: 'OTHER', version: '1.0' }), 'six/six.c': plain('SIX'), 'six/manifest.json': '{', 'seven/seven.c': app('SEVEN', '1.0'), 'lib/x.c': 'int x;', 'lib/manifest.json': '{',
  'eight/eight.c': plain('EIGHT'), 'eight/manifest.json': JSON.stringify({ name: 'EIGHT', version: '1.0', author: 'octocat' }),
  'nine/nine.c': plain('NINE'), 'nine/manifest.json': JSON.stringify({ name: 'NINE', version: '1.0', author: '@octocat/../x' }),
});
r = await fetchRepo(parseRepo('me/apps'), github());
check(r.apps.map(a => a.name).join() === 'FOUR,SEVEN' && r.apps[0].ver === 0x203 && r.apps[0].about.startsWith("Says 'four'"), 'with a manifest: ' + JSON.stringify(r.apps.map(a => [a.name, a.ver, a.about])));
check(r.apps[0].code.startsWith(plain('FOUR')) && /APP_TITLE "Four"\n/.test(r.apps[0].code) && /APP_CATEGORY "Games"\n/.test(r.apps[0].code) && /APP_QUIET 1\n/.test(r.apps[0].code), 'its lines are after the source');
check(r.apps[0].author === '@octo-cat' && cardOf(r.apps[0].code, 'four/four.c').author === '@octo-cat' && r.apps[1].author === '' && cardOf(r.apps[1].code, 'seven/seven.c').author === '', 'the author, for the card; none without one');
check(r.skipped.map(s => s.path).sort().join() === 'eight/eight.c,five/five.c,huge.c,nine/nine.c,six/six.c', 'a wrong name or author, damaged JSON: left out: ' + JSON.stringify(r.skipped));

// folders of several files, C++
for (const k of Object.keys(FILES)) delete FILES[k];
const man = (name, sources) => JSON.stringify({ name, version: '1.1', description: 'It is ' + name + '.', sources });
Object.assign(FILES, {
  'big/big.cpp': '// BIG: many files.\n' + plain('BIG'), 'big/part.cpp': 'int part;\r\n', 'big/part.hpp': 'extern int part;\n', 'big/notes.cpp': plain('NOTES'), 'big/manifest.json': man('BIG', ['big.cpp', 'part.cpp', 'part.hpp']),
  'gone/gone.c': plain('GONE'), 'gone/manifest.json': man('GONE', ['gone.c', 'not.c']), 'out/out.c': plain('OUT'), 'out/manifest.json': man('OUT', ['out.c', '../big/part.cpp']),
  'one.cpp': '// LONE: one C++ file.\n' + plain('LONE'), 'solo/solo.cpp': plain('SOLO'), 'solo/manifest.json': JSON.stringify({ name: 'SOLO', version: '2.0' }),
});
r = await fetchRepo(parseRepo('me/apps'), github());
check(r.apps.map(a => a.name).join() === 'BIG,LONE,SOLO', 'several files, C++: ' + r.apps.map(a => a.name) + ' ' + JSON.stringify(r.skipped));
const big = splitFiles(r.apps[0].code);
check(big.map(f => f.name).join() === 'big.cpp,part.cpp,part.hpp' && big[1].text === 'int part;\n' && /APP_VERSION "1.1"/.test(big[0].text) && r.apps[0].path === 'big/big.cpp' && r.apps[0].ver === 0x101 && r.apps[0].about === 'It is BIG.', 'its files, the manifest in the main one');
check(splitFiles(r.apps[1].code)[0].name === 'one.cpp' && r.apps[1].about === 'one C++ file.' && splitFiles(r.apps[2].code)[0].name === 'solo.cpp' && r.apps[2].ver === 0x200, 'a single C++ file');
check(r.skipped.map(s => s.path).sort().join() === 'gone/gone.c,huge.c,out/out.c', 'a missing file, one of another folder: left out: ' + JSON.stringify(r.skipped));
for (const k of Object.keys(FILES)) delete FILES[k];
Object.assign(FILES, { 'four/four.c': app('FOUR', '1.0'), 'seven/seven.c': app('SEVEN', '1.0') });

const site = { sha: 's'.repeat(40), time: Date.parse('2026-11-29T01:00:00Z') / 1000, pictures: [] };
let n = await newerOurs(site, 1e12, github());
check(n?.sha === 'c'.repeat(40) && n.apps.map(a => a.name).join() === 'FOUR,SEVEN', 'our repository has a newer commit than the site');
check(await newerOurs({ ...site, time: site.time + 3600 }, 1e12, github()) === null, 'an older one than the site\'s is left alone');
check(await newerOurs({ ...site, sha: 'c'.repeat(40) }, 1e12, github()) === null && await newerOurs(site, 1e12, github({ status: 403 })) === null, 'the same commit, no answer');

const mods = [{ id: 30, name: 'ONE', ver: 0x101, at: 1, size: 1 }, { id: 5, name: 'TWO', ver: 1 }];
check(stateOf({ name: 'ONE', ver: 0x102 }, mods, []).state === 'update', 'a higher version: update');
check(stateOf({ name: 'ONE', ver: 0x101 }, mods, []).state === 'installed', 'the same: installed');
check(stateOf({ name: 'ONE', ver: 0x100 }, mods, []).state === 'installed', 'a lower one: no update');
check(stateOf({ name: 'TWO', ver: 0x100 }, mods, []).state === 'available', 'not one of the site\'s');
check(stateOf({ name: 'SNAKE', ver: 1 }, mods, ['SNAKE']).state === 'taken', 'a site app\'s name');
check(stateOf({ name: 'ONE', ver: 1 }, null, []).state === 'available', 'no radio');
{
  const { entry, HW, ourRows } = await import('../web/lib/ours.js');
  const m = app('WIRE', '1.0', '#define APP_MOD "a wire to PC6"\n#define APP_CATEGORY "Listen"\n'), e = entry(m, 'wire/wire.c'), t = entry(m + '#define APP_MOD_TRIED "a radio, 2026-12"\n', 'wire/wire.c');
  check(e.cat === HW && !e.hidden && e.warn === 'Hardware mod: it needs a wire to PC6. Not yet tried with the change on a radio.', 'a hardware mod: its own section, said first on the card: ' + e.warn);
  check(t.cat === HW && !t.hidden && t.warn === 'Hardware mod: it needs a wire to PC6.', 'tried with it: no "not yet tried"');
  const p = entry(app('PLAIN', '1.0', '#define APP_CATEGORY "Hardware mod"\n'), 'p.c');
  check(!p.hidden && p.cat === 'Other', 'the section only by APP_MOD');
  check(ourRows([e], null, null)[0].cat === HW, 'the page gets the section');
}
check(aboutOf('#include <x>\n// no', 'A') === '' && aboutOf('// ' + 'x'.repeat(700), 'A').length === 600, 'no comment, a long one');
console.log(bad ? bad + ' FAILED' : 'repos_host: all passed');
process.exit(bad ? 1 : 0);
