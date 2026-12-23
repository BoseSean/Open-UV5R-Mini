// Apps from other repositories, on the Apps tab of remote.html: paste a GitHub link, see its apps, install them, keep them in step.
// lib/repos.js reads the repositories, lib/ownbuild.js builds, apps.js sends. docs/MAKE-APPS.md.
import { parseRepo, repoName, repoUrl, sameRepo, fetchRepo, stateOf } from './lib/repos.js';
import { buildAll, versionHas } from './lib/ownbuild.js';
import { APPS, appPicture, appAuthor } from './lib/appinfo.js';
import { OURS, RF_WARN } from './lib/ours.js';
import { rfOf, warnOf } from './lib/userapp.js';
import { verText } from './lib/patch.js';
import { installOwn, removeOwn, radioApps, radioHave, ourNames, marketVersion, chooseNewer } from './apps.js';
import { isZh, t, tr, onLangChange } from './lib/i18n.js';

const $ = id => document.getElementById(id);
const STORE = 'uv5r-repos';                         // [{repo, sha, date, at, apps, skipped, error}]
const SITE = () => [...APPS.filter(a => !a.moved).map(a => a.name), ...ourNames()];
let busy = false;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const button = (text, cls, fn) => { const b = el('button', cls, text); b.type = 'button'; b.disabled = busy; b.onclick = fn; return b; };
const load = () => { try { const l = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(l) ? l.filter(s => !sameRepo(s.repo, OURS)) : []; } catch { return []; } };
let list = load();
function save() { try { localStorage.setItem(STORE, JSON.stringify(list)); return true; } catch { return false; } }
function msg(t, kind = '') { const m = $('sr-msg'); m.textContent = t; m.className = 'msg ' + kind; }
function log(t) { const l = $('alog'); l.textContent += t + '\n'; l.scrollTop = l.scrollHeight; }

async function run(fn) {
  if (busy) return;
  busy = true; render();
  try { await fn(); } catch (e) { msg(tr('Not done: ' + e.message), 'bad'); log(tr('Not done: ' + e.message)); }
  busy = false; $('sr-bar').hidden = true; render();
}

// --- the repositories
async function sync(s) {
  try {
    const r = await fetchRepo(s.repo);
    Object.assign(s, r, { at: Date.now(), error: '' });
  } catch (e) { s.error = e.message; throw e; }
}
const add = text => run(async () => {
  const repo = parseRepo(text);
  if (sameRepo(repo, OURS)) throw new Error(t('those apps are in the list above already'));
  if (list.some(x => sameRepo(x.repo, repo))) throw new Error(t('that one is here already'));
  if (list.length >= 20) throw new Error(t('20 repositories at most'));
  msg(tr('Looking at ' + repoName(repo) + '…'));
  const s = { repo };
  await sync(s);
  if (!s.apps.length) throw new Error(t('no apps there: an app is a .c file with a USER_APP line'));
  list.push(s);
  $('sr-link').value = '';
  const okSave = save();
  msg(isZh()
    ? `在 ${repoName(repo)} 中找到 ${s.apps.length} 个应用。${okSave ? '' : '当前浏览器没有空间保存此记录。'}`
    : `${s.apps.length} app${s.apps.length > 1 ? 's' : ''} in ${repoName(repo)}.` + (okSave ? '' : ' This browser has no room to remember it.'), 'good');
});
const syncAll = () => run(async () => {
  let bad = 0, news = 0;
  for (const s of list) {
    const was = s.sha;
    msg(tr('Looking at ' + repoName(s.repo) + '…'));
    try { await sync(s); news += s.sha !== was; } catch { bad++; }
  }
  save();
  const n = updates().length;
  msg(isZh()
    ? ([news ? `${list.length} 个仓库中有 ${news} 个已更新` : '无新变化', n ? `有 ${n} 个应用可更新` : '', bad ? `${bad} 个读取失败` : ''].filter(Boolean).join('，') + '。')
    : ([news ? `${news} of ${list.length} changed` : 'Nothing new', n ? `${n} update${n > 1 ? 's' : ''} for your radio` : '', bad ? `${bad} could not be read` : ''].filter(Boolean).join(', ') + '.'), bad ? 'bad' : 'good');
});
function drop(s) {
  if (!confirm(isZh() ? `确认从本页面移除 ${repoName(s.repo)} 吗？已装入对讲机的应用会保留。` : `Take ${repoName(s.repo)} off this page? Its apps stay in the radio.`)) return;
  list = list.filter(x => x !== s);
  save(); msg(''); render();
}

// --- the apps
// the first repository with a name has it: two apps of one name can't be told apart in the radio
function rows() {
  const seen = new Set(), out = [];
  for (const s of list) for (const a of s.apps || []) {
    const twice = seen.has(a.name);
    seen.add(a.name);
    out.push({ s, a, twice, ...stateOf(a, radioApps(), SITE()) });
  }
  return out;
}
const updates = () => rows().filter(x => x.state === 'update' && !x.twice);

const install = what => run(async () => {
  if (!$('sr-ok').checked) { msg(t('Tick the box first.'), 'bad'); $('src-box').open = true; $('sr-ok').scrollIntoView({ block: 'center' }); return; }
  const have = radioHave();
  if (!have) throw new Error(t('connect a radio first'));
  msg(t('Building. First time: 21 MB download.'));
  const made = await buildAll(what.map(x => x.a.code), marketVersion(), have, log, SITE()).catch(async e => {
    if (!e.needs) throw e;
    const name = await chooseNewer(sha => versionHas(sha, e.needs)).catch(() => '');
    throw new Error(e.message + (name
      ? (isZh() ? `。需要 ${name}（已在上方选中）：请先点击“全部更新”，再重新安装` : `. It needs ${name}, chosen above: press "Update all" there, then install again`)
      : (isZh() ? '。请先更新对讲机系统。' : '. Update the radio first.')));
  });
  msg(t('Press MENU on the radio to go ahead.'));
  const bar = $('sr-bar');
  await installOwn(made, msg, (a, b) => { bar.hidden = false; bar.max = b; bar.value = a; });
});
const remove = x => run(async () => {
  msg(isZh() ? `请在对讲机上按 MENU 以删除 ${x.a.name}。` : `Press MENU on the radio to delete ${x.a.name}.`);
  await removeOwn(x.mod, msg);
});

function card(x) {
  const c = el('article', 'app-card'), b = el('div', 'app-body'), head = el('div', 'app-head');
  head.append(el('h3', null, x.a.name));
  if (x.state === 'installed' || x.state === 'update') head.append(el('span', 'badge ' + x.state, t(x.state === 'update' ? 'Update' : 'Installed')));
  const warn = [warnOf(x.a.code), rfOf(x.a.code) && tr(RF_WARN)].filter(Boolean).join(' ');
  b.append(head, ...(warn ? [el('p', 'app-warn', warn)] : []), el('p', 'app-text', x.a.about.charAt(0).toUpperCase() + x.a.about.slice(1)));
  const bits = [x.state === 'update' ? `${verText(x.mod.ver)} → ${verText(x.a.ver)}` : (isZh() ? '版本 ' : 'version ') + verText(x.a.ver), ...(x.a.path ? [x.a.path] : [])];
  if (x.state === 'taken') bits.push(t("has the name of one of the site's apps, so it can't be installed"));
  if (x.twice) bits.push(t('another repository has an app of this name'));
  const meta = el('p', 'app-meta', bits.join(' · '));
  meta.append(...appAuthor(x.a.author));
  b.append(meta);
  const acts = el('div', 'app-acts');
  const put = (lbl, cls, fn) => { const e = button(t(lbl), cls, fn); if (!radioApps()) { e.disabled = true; e.title = t('Connect a radio first'); } e.setAttribute('aria-label', `${t(lbl)} ${x.a.name}`); acts.append(e); };
  if (!x.twice && x.state === 'available') put('Install', 'primary', () => install([x]));
  if (!x.twice && x.state === 'update') put('Update', 'primary', () => install([x]));
  if (!x.twice && x.mod) put('Delete', '', () => remove(x));
  const look = button(t('Look at the code'), '', () => { document.dispatchEvent(new CustomEvent('own-code', { detail: x.a.code })); });
  look.setAttribute('aria-label', isZh() ? `查看 ${x.a.name} 的代码` : `Look at the code of ${x.a.name}`);
  acts.append(look);
  b.append(acts);
  c.append(appPicture({ title: x.a.name, img: null }), b);
  return c;
}

export function render() {
  const all = rows(), box = $('sr-list');
  box.textContent = '';
  for (const s of list) {
    const h = el('div', 'src-head'), a = el('a', null, repoName(s.repo));
    a.href = repoUrl(s.repo); a.target = '_blank'; a.rel = 'noopener noreferrer';
    h.append(a, el('span', 'small', s.at ? (isZh() ? `${s.date}，${s.sha.slice(0, 7)}。检查于 ${new Date(s.at).toLocaleString()}。` : `${s.date}, ${s.sha.slice(0, 7)}. Looked at ${new Date(s.at).toLocaleString()}.`) : ''), button(t('Remove'), '', () => drop(s)));
    box.append(h);
    if (s.error) box.append(el('p', 'msg bad', s.error));
    const g = el('div', 'app-grid');
    g.append(...all.filter(x => x.s === s).map(card));
    box.append(g);
    if (s.skipped?.length) box.append(el('p', 'small', (isZh() ? '已忽略：' : 'Left out: ') + s.skipped.map(k => `${k.path} (${k.why})`).join(', ') + (isZh() ? '。' : '.')));
  }
  const up = updates();
  $('sr-sync').hidden = !list.length;
  $('sr-sync').disabled = $('sr-add').disabled = busy;
  $('sr-up').hidden = !up.length || !radioApps();
  $('sr-up').disabled = busy;
  $('sr-up').textContent = isZh() ? `更新 (${up.length})` : `Update (${up.length})`;
  $('sr-note').hidden = !list.length;
}
onLangChange(render);

$('sr-form').addEventListener('submit', e => { e.preventDefault(); if ($('sr-link').value.trim()) add($('sr-link').value); });
$('sr-sync').addEventListener('click', syncAll);
$('sr-up').addEventListener('click', () => install(updates()));
document.addEventListener('our-apps', render);

// ?add=owner/repo#apps: a link that fills in the box, nothing more
const want = new URLSearchParams(location.search).get('add');
if (want) $('sr-link').value = want.slice(0, 200);
render();
if (list.some(s => !(s.at > Date.now() - 86400e3))) syncAll();      // once a day by itself
