// The page: pick the radio and files, the switches, build, check, flash. See docs/WEB-FLASHER.md.
import { KINDS, sha256, prepareImage, needsRescueWarning, RESCUE_WARNING, ufwcheck, applyPatch, checkImage } from './lib/ufw.js';
import { PROG_BAUD, writePicture, readPicture, pictureFrom, drawRgb565, BLANK_PICTURE } from './lib/radio.js';
import { buildFirmware } from './lib/build.js';
import { fetchStock, fetchPatch, SOURCES } from './lib/fetchstock.js';
import { loadIndex, loadVersion, defaultSha, buildName } from './lib/versions.js';
import { cfgCode } from './lib/cfg.js';
import { remember } from './lib/buildcache.js';
import { roomOfVersion, appBySwitch, appPicture, appText, modulesOfVersion } from './lib/appinfo.js';
import { working } from './lib/working.js';
import { flashRadio, WebSerialLink, APP_BAUD } from './lib/flasher.js';
import { initI18n, isZh, t, tr, trCat, trApp, trFeatName, trFeatGroup, trFeatHelp, trFeatVal, onLangChange } from './lib/i18n.js';

initI18n();
const $ = id => document.getElementById(id);
const BASE = new URL('.', import.meta.url).href;
const state = { variant: null, stock: null, patch: null, bin: null, img: null, checks: null, building: false,
  flashing: false, cancel: false, trace: [], source: 'build', own: null, ownName: '', appCheck: null };
let meta, index, version = null, feats = [];   // feats: this version's switches (features.mk)

function msg(el, text, kind = '') { el.textContent = text; el.className = 'msg ' + kind; }
function logTo(el) { return s => { el.textContent += s + '\n'; el.scrollTop = el.scrollHeight; }; }
function download(bytes, name, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// --- 1. radio and files
// Browsers put back ticks from the last visit without telling the page. The radio kind and the risk ticks must be
// chosen on each visit (never NRF by accident, AGENTS rule 4), so clear them all.
for (const e of document.querySelectorAll('input[name=hw], input[name=fwv], input[name=rkind], #ack, #ack-nrfb, #confirm')) e.checked = false;
// The flasher can't read a radio's hardware version, so the person says it before Flash turns on. A radio that is not
// V1.7 may be flashed, after being told that the stock file is V1.7's and the PTT buttons are swapped (issue 62).
const hwOk = () => !!document.querySelector('input[name=hw]:checked');
document.querySelectorAll('input[name=hw]').forEach(r => r.addEventListener('change', async () => {
  // a version from before the switch cannot swap the buttons: take the newest one, as for NRFB below
  if (r.value === 'other' && version && !feats.some(f => f.name === SWAP) && index.head !== version.sha) {
    movedFrom = index.releases.find(x => x.sha === version.sha)?.tag || version.sha.slice(0, 7);
    await pickVersion(index.head);
  }
  applyHw();
  askFirmware();
  refresh();
}));
// Step 1 asks one thing at a time: hardware, then firmware version, then NRF or NRFB. Changing an answer takes back
// the ones after it, so the kind is always chosen on purpose.
const picked = name => document.querySelector(`input[name=${name}]:checked`)?.value;
const untick = name => { for (const e of document.querySelectorAll(`input[name=${name}]`)) e.checked = false; };
function askFirmware() {
  const hw = picked('hw');
  $('q-fw').hidden = false;
  $('o-fw26').hidden = hw === '17';
  // V1.0 radios have been seen with V0.26 and V0.27
  for (const v of ['04', '05']) $('o-fw' + v).hidden = hw === 'other';
  untick('fwv'); untick('rkind');
  $('q-kind').hidden = true;
  clearVariant();
}
document.querySelectorAll('input[name=fwv]').forEach(r => r.addEventListener('change', () => {
  untick('rkind');
  $('q-kind').hidden = false;
  clearVariant();
}));
document.querySelectorAll('input[name=rkind]').forEach(r => r.addEventListener('change', () => {
  const fw = picked('fwv'), nrf = r.value === 'nrf';
  if (nrf === (fw === '27' || fw === '26')) setVariant(nrf ? (fw === '26' ? 'nrfhw10' : 'nrf') : fw === '05' ? 'nrfb05' : 'nrfb');
  else {
    clearVariant();
    msg($('variant-msg'), isZh()
      ? `V0.${fw} 与 ${nrf ? 'NRF' : 'NRFB'} 不匹配。请先在对讲机上核对这两项再继续。`
      : `V0.${fw} and ${nrf ? 'NRF' : 'NRFB'} don't go together. Check both on the radio before going on.`, 'bad');
  }
}));
const SWAP = 'ENABLE_SWAP_PTT';
let movedFrom = '';   // the version left for one that has the switch
// V1.0 turns the PTT swap on and V1.7 turns it off. A radio already on ours keeps the person's own setting.
function applyHw() {
  const hw = document.querySelector('input[name=hw]:checked')?.value, box = $('ft-' + SWAP);
  // a V1.0 radio's update mode is on the other button: the core, which looks for it, never swaps
  for (const e of document.querySelectorAll('.upd-key')) e.textContent = hw === 'other' ? 'PTT-B' : 'PTT-A';
  if (box && (hw === '17' || hw === 'other') && box.checked !== (hw === 'other')) {
    box.checked = hw === 'other';
    saveFeatures(); state.bin = null; state.img = null; state.checks = null; showChecks(); featureHints();
  }
  msg($('hw-msg'), hw !== 'other' ? '' : isZh()
    ? '硬件 V1.0 为实验性支持：我们没有 V1.0 实机可测试，刷写风险自负。如条件允许请保留闪存转储。这类机器的升级模式是 PTT-B + =。'
      + (box ? '' : '此版本不支持交换 PTT-A 和 PTT-B，请选择更新的版本。')
      + (movedFrom ? `已自动切换到最新版本，因为 ${movedFrom} 不支持交换这两个按键。` : '')
    : 'Hardware V1.0 is experimental: we have no V1.0 radio to test on, so you flash at your own risk. '
      + 'Keep a flash dump if you can. Update mode on these radios is PTT-B + =. '
      + (box ? '' : 'This version cannot swap PTT-A and PTT-B; pick a newer one. ')
      + (movedFrom ? 'The newest version is picked, because ' + movedFrom + ' cannot swap them.' : ''), 'warn');
}
// nothing of one kind may be left over for the other: files, build and ticks all start again
function dropKind(v) {
  Object.assign(state, { variant: v, stock: null, patch: null, bin: null, img: null, checks: null, own: null, ownName: '', appCheck: null });
  for (const id of ['f-stock', 'f-patch', 'f-own']) $(id).value = '';
  for (const id of ['m-stock', 'm-patch', 'm-own', 'src-msg']) msg($(id), '');
  $('ack').checked = $('confirm').checked = $('ack-nrfb').checked = false;
}
function clearVariant() {
  msg($('variant-msg'), '');
  if (!state.variant) return;
  dropKind(null);
  $('files').hidden = true;
  $('nrfb-risk').hidden = true;
  showChecks(); refresh();
}
function updateVariantTexts(extra = '') {
  const v = state.variant;
  if (!v) return;
  const k = kind();
  const baseMsg = {
    nrf: 'NRF (V0.27): the kind our firmware runs on. Many people have flashed it successfully, but we cannot guarantee it will work perfectly the first time.',
    nrfb: 'NRFB (V0.04): our firmware has been run on this kind by a few people. Only for a radio that shipped with V0.04: a V0.05 radio would not start. We cannot guarantee it will work perfectly the first time.',
    nrfb05: 'NRFB (V0.05): several people have flashed a V0.05 radio successfully, but some radios failed. We cannot guarantee it will work perfectly the first time.',
    nrfhw10: 'NRF (V0.26, hardware V1.0): people report successful flashes of V0.26 radios, but we cannot guarantee it will work perfectly the first time.',
  }[v];
  msg($('variant-msg'), t(baseMsg) + extra, v === 'nrf' && !extra ? 'good' : 'warn');
  const v10 = picked('hw') === 'other';   // a V1.0 radio gets its own words, not V1.7's
  if (v10) msg($('variant-msg'), t(k.v026
    ? 'V1.0 with V0.26: people report successful flashes, but we have not tried it ourselves and cannot guarantee it will work perfectly the first time. It uses the V0.26 file, and PTT-A and PTT-B are swapped. '
      + 'Going back to stock writes a V0.26 file we assembled from another radio\'s flash dump. If what you flash '
      + 'does not start, the cable may not bring the radio back: you would have to open it and use USB rescue mode.'
    : 'V1.0 with V0.27: others report that it flashes; we have not tried it. Swap PTT-A and PTT-B is ticked under Features: an owner '
      + 'reported that this puts the buttons right (issue 62). Going back to stock writes a V0.27 file made for V1.7, which is expected to leave '
      + 'A and B reversed.') + extra, 'warn');
  $('stock-text').textContent = isZh()
    ? `${k.v026 ? `我们由另一台机器闪存转储拼装的 ${k.stockName} 升级文件` : `宝锋原厂 ${k.stockName} 升级文件`}${SOURCES[v].stock ? '（MEGA 上的非官方副本）。' : '（请使用您自己的副本，在下方选择）。'}`
    : `${k.v026 ? `A ${k.stockName} update file we assembled from a flash dump` : `Baofeng's ${k.stockName} update file`}` + (SOURCES[v].stock ? ' (an unofficial copy on MEGA).' : ' (your own copy: load it below).');
  $('n-stock').textContent = k.stockFile;
  $('n-patch').textContent = SOURCES[v].patch;
  $('stock-sub').textContent = isZh()
    ? `恢复${k.v026 ? '原厂' : '宝锋原厂'} ${k.stockName}${picked('hw') !== 'other' ? '' : k.v026 ? '（由我们拼装，未实测）' : '（V1.7 文件，A/B 键预期相反）'}`
    : `back to ${k.v026 ? 'stock' : "Baofeng's"} ${k.stockName}`
      + (picked('hw') !== 'other' ? '' : k.v026 ? ': assembled by us, untried' : ': the V1.7 file, A and B will likely be reversed');
}
function setVariant(v) {
  if (state.variant !== v) dropKind(v);
  const k = kind();
  updateVariantTexts();
  $('files').hidden = false;
  $('nrfb-risk').hidden = k.label === 'NRF';
  fetchBoth();
  if (version && !buildsKind(version)) {       // and back again for the other kind
    state.before = version.sha;
    updateVariantTexts(isZh() ? ' 您之前选中的版本不支持此机型，已在下方自动切换为最新版本。' : ' The version you had can\'t be built for it, so the newest one is picked below.');
    pickVersion(index.head);
  } else if (state.before && v === 'nrf') { pickVersion(state.before); state.before = null; }
  showChecks(); refresh();
}
const kind = () => KINDS[state.variant];
const buildsKind = v => kind()?.goal !== 'nrfb' || /^nrfb:/m.test(v.files.Makefile);   // the Makefile's nrfb target

// both outside files, fetched by this browser from where the README links them, then checked like loaded ones
async function fetchBoth() {
  const v = state.variant, still = () => state.variant === v;   // the other kind may be picked meanwhile
  $('b-fetch').disabled = true;
  const jobs = [];
  if (!state.stock && !SOURCES[v].stock) msg($('m-stock'), isZh() ? `请在下方选择您自己的 ${KINDS[v].stockFile}。` : `Load your own ${KINDS[v].stockFile} below.`, 'warn');
  else if (!state.stock) jobs.push((async () => {
    msg($('m-stock'), t('Downloading from MEGA...'));
    try {
      const b = await fetchStock(v, (g, tot) => still() && msg($('m-stock'), tr(`Downloading from MEGA... ${Math.floor(100 * g / (tot || g))} %`)));
      if (still()) await setStock(b);
    } catch (e) { if (still()) msg($('m-stock'), tr('Could not fetch it: ' + e.message + '. Load the file by hand below.'), 'bad'); }
  })());
  if (!state.patch) jobs.push((async () => {
    msg($('m-patch'), t('Downloading...'));
    try { const p = await fetchPatch(v, BASE); if (still()) setPatch(p); } catch (e) { if (still()) msg($('m-patch'), tr('Could not fetch it: ' + e.message + '. Load the file by hand below.'), 'bad'); }
  })());
  await Promise.all(jobs);
  $('b-fetch').disabled = false;
  await combine(); refresh();
}
$('b-fetch').addEventListener('click', () => { state.stock = null; state.patch = null; state.img = null; fetchBoth(); });

$('f-stock').addEventListener('change', async e => {
  state.stock = null; state.img = null;
  const f = e.target.files[0]; if (!f) return refresh();
  await setStock(new Uint8Array(await f.arrayBuffer()));
  await combine(); refresh();
});
async function setStock(b) {
  const s = await sha256(b);
  const k = kind(), o = Object.values(KINDS).find(x => x !== k && x.stockSha === s);
  if (s === k.stockSha) { state.stock = b; msg($('m-stock'), tr(`ok: ${k.stockFile} (SHA-256 matches)`), 'good'); }
  else if (o) msg($('m-stock'), tr(`This is the stock file for ${o.label} ${o.stockName} radios. You picked ${k.label} ${k.stockName}.`), 'bad');
  else msg($('m-stock'), tr(`Not ${k.stockFile} (SHA-256 ${s.slice(0, 16)}…). Use the unchanged stock file.`), 'bad');
}

$('f-patch').addEventListener('change', async e => {
  state.patch = null; state.img = null;
  const f = e.target.files[0]; if (!f) return refresh();
  try { setPatch(JSON.parse(await f.text())); } catch (err) { msg($('m-patch'), err.message, 'bad'); }
  await combine(); refresh();
});
function setPatch(p) {
  try {
    if (p.name !== 'baofeng-uv5rmini-firmware' || p.format !== 1) throw new Error('not a baofeng-uv5rmini-firmware patch');
    const k = kind();
    if (p.base !== k.base) throw new Error(`this patch is for base ${p.base}, not ${k.base}`);
    // V0.26 takes the V0.27 patch (lib/ufw.js applyPatch)
    if (p.stock?.['.ufw']?.sha256 !== (k.v026 ? KINDS.nrf : k).stockSha) throw new Error('this patch is not made from ' + k.stockFile);
    state.patch = p;
    msg($("m-patch"), tr(`ok: ${p.build?.name || p.version || "patch"} (adds the loader to ${k.base})`), "good");
  } catch (err) {
    msg($('m-patch'), tr(err.message), 'bad');
  }
}

// --- 2. version and features
function short(c) { return c.sha.slice(0, 7); }
function trim(t, n) { return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function renderVersions(selected) {
  const sel = $('ver'); sel.textContent = '';
  const group = (label, rows) => {
    if (!rows.length) return;
    const g = document.createElement('optgroup'); g.label = label;
    for (const [value, text] of rows) g.append(new Option(text, value));
    sel.append(g);
  };
  const bySha = Object.fromEntries(index.commits.map(c => [c.sha, c]));
  group(t('Releases'), index.releases.map(r => [r.sha, `${r.tag} · ${r.date}`]));
  group(t('Branches'), index.branches.map(b => index.commits.find(c => (c.tips || []).includes(b)))
    .filter(Boolean).map(c => [c.sha, `${c.tips.join(', ')} · ${short(c)} · ${c.date}`]));
  group(t('Recent commits'), index.commits.map(c => [c.sha, `${short(c)} · ${c.date} · ${trim(c.subject, 60)}`]));
  if (selected && !bySha[selected]) group(t('From GitHub'), [[selected, `${selected.slice(0, 7)} · ${version ? version.date + ' · ' + trim(version.subject, 60) : ''}`]]);
  sel.value = selected || '';
}
function showVersionMsg() {
  if (!version) return;
  const v = version;
  const rel = index.releases.find(r => r.sha === v.sha);
  const tips = (index.commits.find(c => c.sha === v.sha)?.tips || []);
  msg($('ver-msg'), [rel ? (isZh() ? '发布版 ' + rel.tag : 'Release ' + rel.tag) : tips.length ? (isZh() ? tips.join(', ') + ' 最新提交' : 'Newest on ' + tips.join(', ')) : (isZh() ? '提交' : 'Commit'),
    v.sha.slice(0, 10), v.date, v.subject].filter(Boolean).join(' · ') +
    (v.from === 'github' ? (isZh() ? '（来自 GitHub）' : ' (fetched from GitHub)') : '') +
    ('src/module/map.h' in v.files ? (isZh() ? '。后续可在线增删应用，无需重新刷机。' : '. Apps can be changed later without flashing.') : '') +
    (feats.length ? '' : (isZh() ? '。此版本无 features.mk，将按原样使用其 Makefile 编译。' : '. This version has no features.mk: it builds with its Makefile as it is.')), feats.length ? '' : 'warn');
}
async function pickVersion(ref) {
  msg($('ver-msg'), tr('Loading ' + ref.slice(0, 40) + '...'));
  $('st-ver').textContent = t('loading'); $('st-ver').className = 'v';
  try {
    const v = await loadVersion(BASE, index, ref, s => msg($('ver-msg'), tr(s)));
    version = v; feats = v.features;
    try { localStorage.setItem('uv5r-version', defaultSha(index) + ' ' + v.sha); } catch { /* private window */ }
    renderVersions(v.sha);
    showVersionMsg();
  } catch (e) {
    msg($('ver-msg'), tr(e.message), 'bad');
    if (version) renderVersions(version.sha);
  }
  state.bin = null; state.img = null; state.checks = null;
  renderFeatures(); applyHw(); showChecks(); refresh();
}
$('ver').addEventListener('change', e => pickVersion(e.target.value));
$('ver-form').addEventListener('submit', e => { e.preventDefault(); const r = $('ver-ref').value.trim(); if (r) pickVersion(r); });

const DEPS = {     // shown as hints; the Makefile's own overrides apply in the build (make.js)
  ENABLE_SCREEN_TEST: [['ENABLE_CHIRP', 1]],
  ENABLE_BT_LE: [['ENABLE_APP_FM', 1]],
  ENABLE_APP_BTCHIRP: [['ENABLE_CHIRP', 1], ['ENABLE_BT_LE', 1]],
  ENABLE_BT_PAIRED_ONLY: [['ENABLE_BT_LE', 1]],
  REGION: [['ENABLE_REGIONS', 1]],
};
// Off on this page unless ticked, and marked experimental (not yet working reliably on a radio), whatever
// features.mk says; the build then passes them as =0, as the shown make command does.
const EXPERIMENTAL = new Set(['ENABLE_APP_BTSCAN', 'ENABLE_APP_BTINFO',
  'ENABLE_APP_BTBEACON', 'ENABLE_APP_FINDHUB', 'ENABLE_APP_BTSERIAL', 'ENABLE_APP_BTCHIRP', 'ENABLE_APP_SUBGHZ', 'ENABLE_APP_APRS',
  'ENABLE_APP_TEXT']);
const pageDefault = f => (EXPERIMENTAL.has(f.name) ? 0 : f.default);
const STORE = 'uv5r-features-3';   // new key: defaults changed (Bluetooth and paired-only are on), so older saved settings are not reused
// Plain names and groups for the switches; anything new in features.mk lands in "Other" with its own name.
const NAMES = {
  ENABLE_TX: 'Transmit', ENABLE_REGIONS: 'Region transmit modes', REGION: 'Region', ENABLE_TX_UNLOCK: 'UNLOCKED transmit mode',
  ENABLE_CHIRP: 'CHIRP over the cable', ENABLE_SAVE: 'Save channels and settings', ENABLE_SCREEN_TEST: 'Cable set-up test at start-up',
  ENABLE_APP_SPECTRUM: 'Spectrum', ENABLE_APP_METER: 'Signal meter', ENABLE_APP_CHANNELS: 'Channel book',
  ENABLE_APP_SYSINFO: 'System info', ENABLE_APP_APRS: 'APRS', ENABLE_APP_SUBGHZ: 'Sub-GHz receive (315/433 MHz)',
  ENABLE_APP_FM: 'FM broadcast radio', ENABLE_APP_SNAKE: 'Snake', ENABLE_APP_FMTX: 'FM broadcast transmit',
  ENABLE_REMOTE: 'Remote control and updates', ENABLE_RX_PRIORITY: 'Calls come before apps', ENABLE_CW_DECODE: 'Morse on the main screen',
  ENABLE_FAST_SCAN: 'Fast scanning',
  ENABLE_CHANNEL_NAMES16: '16-character names · 9×12 scrolling',
  ENABLE_BT_LE: 'Bluetooth LE', ENABLE_BT_PAIRED_ONLY: 'Paired devices only', ENABLE_APP_BTSCAN: 'BLE scan',
  ENABLE_APP_BTINFO: 'BT info', ENABLE_APP_BTBEACON: 'BT beacon', ENABLE_APP_FINDHUB: 'Find Hub tracker', ENABLE_APP_TEXT: 'Text messages', ENABLE_APP_BTSERIAL: 'BT serial terminal',
  ENABLE_APP_BTCHIRP: 'CHIRP over Bluetooth',
  ENABLE_SWAP_PTT: 'Swap PTT-A and PTT-B', ENABLE_LCD_SPI: 'Fast screen and flash (SPI1 hardware)', ENABLE_KEYTEST: 'Key test', ENABLE_DEBUGGING: 'Debug output',
  UI_LANG: 'Language',
};
const GROUPS = [
  ['Language', ['UI_LANG']],
  ['Transmit', ['ENABLE_TX', 'ENABLE_REGIONS', 'REGION', 'ENABLE_TX_UNLOCK']],
  ['Programming and memory', ['ENABLE_CHIRP', 'ENABLE_SAVE', 'ENABLE_CHANNEL_NAMES16', 'ENABLE_SCREEN_TEST']],
  ['Receive', ['ENABLE_RX_PRIORITY', 'ENABLE_FAST_SCAN', 'ENABLE_CW_DECODE']],
  ['Remote and Bluetooth', ['ENABLE_REMOTE', 'ENABLE_BT_LE', 'ENABLE_BT_PAIRED_ONLY']],
  ['Hardware and debugging', ['ENABLE_SWAP_PTT', 'ENABLE_LCD_SPI', 'ENABLE_KEYTEST', 'ENABLE_DEBUGGING']],
];
// one line of help: drop a leading "Name: " and the source file references, keep the first sentence
function firstSentence(t) {
  t = t.replace(/^[A-Za-z][\w -]{0,24}: /, '').replace(/\s*\((src|tools)\/[^)]*\)/g, '');
  const m = t.match(/^.*?\.(\s|$)/);
  const one = (m ? m[0] : t).trim();
  return one.charAt(0).toUpperCase() + one.slice(1);
}
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function cardText(cls, text) { const p = el('p', cls); p.append(...appText(text)); return p; }
function features() {
  const out = {};
  for (const f of feats) {
    const e = $('ft-' + f.name);
    out[f.name] = f.values ? +e.value : (e.checked ? 1 : 0);
  }
  return out;
}
// kept across versions: a switch keeps its setting in every version that has it
function saveFeatures() { try { localStorage.setItem(STORE, JSON.stringify({ ...savedFeatures(), ...features() })); } catch { /* private window */ } }
function savedFeatures() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } }
function renderFeatures() {
  const saved = savedFeatures();
  const byName = Object.fromEntries(feats.map(f => [f.name, f]));
  renderApps(saved, byName);
  const known = new Set([...GROUPS.flatMap(g => g[1]), ...feats.filter(isApp).map(f => f.name)]);
  const groups = [...GROUPS, ['Other', feats.map(f => f.name).filter(n => !known.has(n))]];
  const box = $('features'); box.textContent = '';
  for (const [title, names] of groups) {
    const items = names.filter(n => byName[n]);
    if (!items.length) continue;
    const g = el('div', 'group'); g.append(el('h3', null, trFeatGroup(title)));
    for (const n of items) {
      const f = byName[n];
      const v = n in saved ? saved[n] : pageDefault(f);
      const row = el('div', 'feat' + (f.values ? ' select' : '')); row.id = 'fd-' + n;
      const lab = el('label'); lab.htmlFor = 'ft-' + n;
      lab.append(el('span', 'name', trFeatName(n, NAMES[n] || n)), el('span', 'sw', n));
      if (EXPERIMENTAL.has(n)) lab.append(el('span', 'exp', t('experimental')));
      if (f.values) {
        const sel = el('select'); sel.id = 'ft-' + n;
        for (const [k, txt] of Object.entries(f.values)) sel.add(new Option(trFeatVal(n, k, txt), k));
        sel.value = String(v);
        const ctl = el('div', 'ctl'); ctl.append(lab, document.createTextNode(' '), sel);
        row.append(ctl);
      } else {
        const c = el('input', 'toggle'); c.type = 'checkbox'; c.id = 'ft-' + n; c.checked = !!+v;
        const ctl = el('div', 'ctl'); ctl.append(c);
        row.append(ctl, lab);
      }
      const help = el('div', 'help', trFeatHelp(n, firstSentence(f.help))); help.title = trFeatHelp(n, f.help);
      row.append(help, el('div', 'needs'));
      g.append(row);
    }
    box.append(g);
  }
}
// the apps: cards to pick from, in the order of the Apps page
const isApp = f => /^ENABLE_APP_/.test(f.name) && f.name !== 'ENABLE_APP_FMTX' && !f.values;
function renderApps(saved, byName) {
  const box = $('app-picker'); box.textContent = '';
  const mods = version ? modulesOfVersion(version.files) : {};
  const list = feats.filter(isApp).map(f => ({ f, a: trApp(appBySwitch(f.name) || { title: NAMES[f.name] || f.name, cat: 'Other', text: firstSentence(f.help), img: null }) }));
  for (const cat of ['Tools', 'Listen', 'Digital', 'Games', 'Bluetooth', 'Other']) {
    const rows = list.filter(x => x.a.cat === cat);
    if (!rows.length) continue;
    box.append(el('h3', 'sub-h', trCat(cat)));
    const g = el('div', 'app-grid');
    for (const { f, a } of rows) {
      const c = el('article', 'app-card'), b = el('div', 'app-body'), head = el('div', 'app-head');
      c.id = 'fd-' + f.name;
      head.append(el('h3', null, a.title));
      if (EXPERIMENTAL.has(f.name)) head.append(el('span', 'exp', t('experimental')));
      const lab = el('label', 'add'), i = el('input');
      i.type = 'checkbox'; i.id = 'ft-' + f.name; i.checked = !!+(f.name in saved ? saved[f.name] : pageDefault(f));
      lab.append(i, document.createTextNode(t('In this build')));
      const acts = el('div', 'app-acts'); acts.append(lab);
      const m = mods[f.name];
      b.append(head, ...(a.warn ? [cardText('app-warn', a.warn)] : []), cardText('app-text', a.text),
        el('p', 'app-meta', m ? (isZh() ? `占用 ${m.kb} KB` : `takes ${m.kb} KB`) : a.builtin ? t('in the system') : ''),
        el('div', 'needs'), acts);
      c.append(appPicture(a), b);
      g.append(c);
    }
    box.append(g);
  }
  $('apps-h').hidden = !list.length;
}
function appRoom() {
  const f = features(), mods = version ? modulesOfVersion(version.files) : {};
  const on = feats.filter(x => isApp(x) && f[x.name]);
  const n = on.reduce((t, x) => t + (mods[x.name]?.kb || 0), 0);
  $('app-room').textContent = !Object.keys(mods).length
    ? tr(`${on.length} apps picked. In this version apps can't be changed after flashing.`)
    : tr(`${on.length} apps picked, ${n} of ${roomOfVersion(version.files)} KB of the main flash. More apps are on the Apps page: they go into the external flash later, without flashing again.`);
}
$('app-picker').addEventListener('change', e => {
  const sw = e.target.id.replace(/^ft-/, ''), a = appBySwitch(sw);
  if (a?.bt && e.target.checked) for (const n of ['ENABLE_BT_LE', 'ENABLE_APP_FM']) if ($('ft-' + n)) $('ft-' + n).checked = true;   // they need it
  saveFeatures(); state.bin = null; state.img = null; state.checks = null; showChecks(); refresh();
});
for (const [id, pick] of [['b-apps-all', () => 1], ['b-apps-none', () => 0], ['b-apps-def', f => pageDefault(f)]]) $(id).addEventListener('click', () => {
  for (const f of feats.filter(isApp)) $('ft-' + f.name).checked = !!pick(f);
  if (id === 'b-apps-all' && $('ft-ENABLE_BT_LE')) $('ft-ENABLE_BT_LE').checked = true;
  saveFeatures(); state.bin = null; state.img = null; state.checks = null; showChecks(); refresh();
});
$('features').addEventListener('change', () => { saveFeatures(); state.bin = null; state.img = null; state.checks = null; showChecks(); refresh(); });
// the switches set away from this version's defaults (what `make X=...` gets)
function changed() {
  const f = features();
  return Object.fromEntries(feats.filter(x => f[x.name] !== x.default).map(x => [x.name, f[x.name]]));
}
function featureHints() {
  const f = features();
  for (const x of feats) {
    const blocked = (DEPS[x.name] || []).filter(([dep, want]) => dep in f && f[dep] !== want).map(([dep]) => trFeatName(dep, NAMES[dep] || dep));
    const needs = document.querySelector('#fd-' + x.name + ' .needs');
    if (needs) needs.textContent = blocked.length && f[x.name]
      ? (isZh() ? '需要同时启用：' + blocked.join('、') + '，否则此开关不生效。' : 'Has no effect without ' + blocked.join(' and ') + '.')
      : '';
  }
  appRoom();
  $('make-cmd').textContent = (version ? `git checkout ${version.sha.slice(0, 7)} && ` : '') +
    [`make ${state.variant === 'nrfb05' ? 'ufw-nrfb05' : state.variant === 'nrfhw10' ? 'ufw-nrfhw10' : kind()?.goal === 'nrfb' ? 'ufw-nrfb' : 'ufw'} TOOLCHAIN=…`, ...Object.entries(changed()).map(([k, v]) => `${k}=${v}`)].join(' ');
}
$('b-defaults').addEventListener('click', () => {
  const saved = savedFeatures();
  for (const f of feats) delete saved[f.name];
  try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* */ }
  renderFeatures(); applyHw(); state.bin = null; state.img = null; state.checks = null; showChecks(); refresh();
});

// --- 3. build and combine
$('b-build').addEventListener('click', async () => {
  const log = logTo($('build-log'));
  $('build-log').textContent = '';
  $('build-details').open = true;
  state.building = true; state.bin = null; state.img = null; showChecks(); refresh();
  try {
    if (!version) throw new Error(t('no version loaded'));
    if (!state.variant) throw new Error(t('pick your radio in step 1 first: the two kinds get different builds'));
    const v = version, k = kind();
    if (!buildsKind(v)) throw new Error(t('this version cannot be built for NRFB radios; pick a newer one'));
    log(`Version ${v.sha.slice(0, 10)} (${v.date}): ${v.subject}`);
    const r = await buildFirmware(BASE, v, changed(), buildName(index, v, cfgCode(feats, features())), log, k.goal);
    if (k !== kind()) throw new Error(t('the radio kind changed during the build; build again'));
    if (v !== version) throw new Error(t('the version changed during the build; build again'));
    state.bin = r.bin; state.build = r.build;
    remember(r.bin, changed(), v.sha);               // a later update then sends only what changed (remote.html)
    await combine(log);
  } catch (e) {
    log(tr('FAILED: ' + e.message));
  }
  state.building = false; refresh();
});

// What step 4 flashes (state.source): the page's build, the user's own .ufw or firmware.bin, or stock V0.27 with
// the loader added (the to-stock patch alone). Each gets the same checks; every one needs the user's stock file,
// which is what proves the radio kind and that only the app window differs.
async function combine(log = logTo($('build-log'))) {
  state.img = null; state.checks = null; state.appCheck = null;
  const srcLog = s => { log(s); msg($('src-msg'), s); };
  if (!state.stock || !state.patch) { showChecks(); return; }
  try {
    if (state.source === 'build') {
      if (!state.bin) { showChecks(); return; }
      const { img, crcs, checks, slot } = await prepareImage(state.stock, state.patch, state.bin, state.variant);
      state.img = img; state.checks = checks; state.crcs = crcs; state.slot = slot; state.appCheck = state.bin;
      log(tr(`Combined with your stock file and loader: ${img.length} bytes, every CRC checked.`));
      msg($('src-msg'), '');
    } else if (state.source === 'stock') {
      const img = await applyPatch(state.patch, state.stock);
      state.img = img; state.crcs = ufwcheck(img); state.checks = await checkImage(img, state.stock, state.variant);
      state.build = `stock-${kind().base}-with-loader`;
      srcLog(isZh()
        ? `原厂 ${kind().stockName}（已加入升级引导器）：${img.length} 字节。将恢复宝锋原厂固件；信道、设置与校准保持不变。`
        : `Stock ${kind().stockName} with the update loader added: ${img.length} bytes. It puts Baofeng's firmware back; ` +
          'your channels, settings and calibration stay as they are.');
    } else if (state.own) {
      const b = state.own;
      if (/\.bin$/i.test(state.ownName)) {
        const { img, crcs, checks, slot } = await prepareImage(state.stock, state.patch, b, state.variant);
        state.img = img; state.checks = checks; state.crcs = crcs; state.slot = slot; state.appCheck = b;
        state.build = state.ownName.replace(/\.bin$/i, '');
        srcLog(isZh() ? `${state.ownName}：${b.length} 字节，已与原厂文件和引导器合并。` : `${state.ownName}: ${b.length} bytes, combined with your stock file and loader.`);
      } else {
        state.crcs = ufwcheck(b); state.checks = await checkImage(b, state.stock, state.variant); state.img = b;
        state.build = state.ownName.replace(/\.ufw$/i, '');
        srcLog(isZh() ? `${state.ownName}：${b.length} 字节，已与原厂文件比对校验。` : `${state.ownName}: ${b.length} bytes, checked against your stock file.`);
      }
    } else {
      msg($('src-msg'), t('Load your file above.'));
    }
  } catch (e) {
    state.img = null; state.checks = null;
    srcLog(tr('Not flashable: ' + e.message));
    if (state.source !== 'build') msg($('src-msg'), tr('Not flashable: ' + e.message), 'bad');
  }
  showChecks();
}

document.querySelectorAll('input[name=source]').forEach(r => r.addEventListener('change', async () => {
  state.source = r.value;
  $('own').hidden = r.value !== 'file';
  await combine(); refresh();
}));
$('f-own').addEventListener('change', async e => {
  state.own = null; state.ownName = '';
  const f = e.target.files[0];
  if (f) {
    const b = new Uint8Array(await f.arrayBuffer());
    if (!/\.(ufw|bin)$/i.test(f.name)) msg($('m-own'), t('Pick a .ufw or a .bin file.'), 'bad');
    else if (/\.bin$/i.test(f.name) && b.length > 0x80000) msg($('m-own'), t('Too big for a firmware.bin: is this a whole flash dump? Those are not flashed from here.'), 'bad');
    else { state.own = b; state.ownName = f.name; msg($('m-own'), `${f.name}: ${b.length.toLocaleString('en')} ${isZh() ? '字节' : 'bytes'}`, 'good'); }
  }
  await combine(); refresh();
});

function showChecks() {
  $('checks').textContent = ''; $('src-checks').textContent = '';
  const t_ = state.source === 'build' ? $('checks') : $('src-checks');
  $('slot').hidden = !state.bin;
  if (state.bin) {
    const slot = state.slot, n = state.bin.length;
    $('slot-fill').style.width = slot ? (100 * n / slot).toFixed(1) + '%' : '0';
    $('slot-text').textContent = slot
      ? (isZh()
        ? `firmware.bin 占用应用槽 ${n.toLocaleString('en')} / ${slot.toLocaleString('en')} 字节（${(100 * n / slot).toFixed(0)}%）`
        : `firmware.bin ${n.toLocaleString('en')} B of the ${slot.toLocaleString('en')} B app slot (${(100 * n / slot).toFixed(0)} %)`)
      : (isZh()
        ? `firmware.bin 共 ${n.toLocaleString('en')} 字节。加载原厂文件后可查看应用槽占用比例。`
        : `firmware.bin ${n.toLocaleString('en')} B. Load your stock file to see how much of the app slot it fills.`);
  }
  if (!state.checks) { $('rescue').hidden = true; return; }
  const rows = [...state.crcs.res.map(([w, ok]) => [w, ok, '']), ...state.checks];
  for (const [what, ok, detail] of rows) {
    const li = el('li');
    li.append(el('span', 'r ' + (ok ? 'ok' : 'bad'), ok ? t('OK') : t('FAIL')));
    const d = el('span', null, tr(what));
    if (detail) d.append(el('span', 'd', ' · ' + tr(detail)));
    li.append(d);
    t_.append(li);
  }
  $('rescue').hidden = !needsRescueWarning(state.checks);
  $('rescue-text').textContent = tr(RESCUE_WARNING);
}

const suffix = () => (kind()?.goal === 'nrfb' ? '-nrfb' : '');
$('b-dl-bin').addEventListener('click', () => download(state.bin, `firmware${suffix()}.bin`));
$('b-dl-ufw').addEventListener('click', () => download(state.img, `open-uv5r-mini${suffix()}-${state.build}.ufw`));

// --- 4. flash
function flashAllowed() {
  if (!state.img || !state.variant || !hwOk() || state.flashing || !('serial' in navigator)) return false;
  if (!state.checks.every(c => c[1]) || !state.crcs.ok || !ufwcheck(state.img, state.appCheck).ok) return false;
  if (needsRescueWarning(state.checks) && !$('confirm').checked) return false;
  if (kind().label !== 'NRF' && !$('ack-nrfb').checked) return false;   // the box is only shown for NRFB
  return $('ack').checked;
}
$('ack-nrfb').addEventListener('change', refresh);
$('ack').addEventListener('change', refresh);
$('confirm').addEventListener('change', refresh);

$('b-flash').addEventListener('click', async () => {
  if (!flashAllowed()) return;
  const log = logTo($('flash-log'));
  $('flash-log').textContent = '';
  state.trace = []; state.cancel = false; state.flashing = true; refresh();
  working.begin(t('Flashing the radio'), t('Starting. Keep the radio connected and switched on.'));
  const log0 = log, show = line => { const s = tr(line); log0(s); working.line(s); };
  let link, last = [t('Stopped.'), 'bad'];
  try {
    const port = await navigator.serial.requestPort();
    link = new WebSerialLink(port);
    await link.open(APP_BAUD);
    const [ok, text] = await flashRadio(link, state.img, {
      log: show, progress: p => { $('progress').value = p; working.progress(p, 1); }, cancelled: () => state.cancel,
      trace: l => state.trace.push(l),
      updateKey: document.querySelector('input[name=hw]:checked')?.value === 'other' ? 'PTT-B' : 'PTT-A',
    });
    const out = tr((ok ? 'OK: ' : 'NOT DONE: ') + text);
    log(out);
    last = [out, ok ? 'good' : 'bad'];
  } catch (e) {
    const out = tr('Stopped: ' + e.message);
    log(out);
    last = [out, 'bad'];
    if (/open/i.test(e.message)) log(t('Another program probably has the cable port open (CHIRP, a serial monitor, another flasher, or this page in a second tab). Close it and press Flash again.'));
  }
  if (link) await link.close();
  working.end(...last);
  state.flashing = false; refresh();
});
$('b-cancel').addEventListener('click', () => { state.cancel = true; });
$('b-dl-trace').addEventListener('click', () => download(state.trace.join('\n') + '\n', 'flash-log.txt', 'text/plain'));

// --- 5. radio tools: the power-on picture (lib/radio.js, program.c "P"/"Q")
let pic = null;
async function withProgLink(job) {
  if (!('serial' in navigator)) throw new Error(t('This browser has no Web Serial (use Chrome or Edge on a computer).'));
  const port = await navigator.serial.requestPort();
  const link = new WebSerialLink(port);
  await link.open(PROG_BAUD);
  try { return await job(link); } finally { await link.close(); }
}
async function showPic() {
  const f = $('f-pic').files[0];
  pic = f ? await pictureFrom(f, $('pic-fit').checked ? 'contain' : 'cover') : null;
  if (pic) drawRgb565($('pic'), pic);
  $('b-pic-up').disabled = !pic; $('b-pic-dl').disabled = !pic;
}
$('f-pic').addEventListener('change', () => showPic().catch(e => msg($('pic-msg'), tr('Not a picture: ' + e.message), 'bad')));
$('pic-fit').addEventListener('change', () => showPic().catch(() => {}));
async function picJob(what, job, writing = false) {
  for (const b of ['b-pic-up', 'b-pic-read', 'b-pic-off']) $(b).disabled = true;
  const label = t(what);
  msg($('pic-msg'), label + '...');
  if (writing) working.begin(label, t('The radio is receiving it.'));
  try { await withProgLink(job); if (writing) working.end($('pic-msg').textContent, 'good'); }
  catch (e) { msg($('pic-msg'), tr(e.message), 'bad'); if (writing) working.end(tr('Not done: ' + e.message), 'bad'); }
  $('b-pic-up').disabled = !pic; $('b-pic-read').disabled = false; $('b-pic-off').disabled = false;
}
const picProgress = p => { $('pic-progress').value = p; working.progress(p, 1); };
$('b-pic-up').addEventListener('click', () => picJob('Uploading', async link => {
  await writePicture(link, pic, { progress: picProgress });
  msg($('pic-msg'), t('Done and read back. Switch the radio off and on to see it.'), 'good');
}, true));
$('b-pic-off').addEventListener('click', () => picJob('Removing the picture', async link => {
  if (!confirm(t('Remove the power-on picture from the radio? Its own boot picture is gone after this unless you have a copy (Read from radio first).'))) {
    msg($('pic-msg'), t('Nothing removed.'));
    return;
  }
  await writePicture(link, BLANK_PICTURE(), { progress: picProgress });
  msg($('pic-msg'), t('Removed: the radio starts straight on its main screen.'), 'good');
}, true));
$('b-pic-read').addEventListener('click', () => picJob('Reading', async link => {
  pic = await readPicture(link, { progress: picProgress });
  drawRgb565($('pic'), pic);
  $('b-pic-dl').disabled = false; $('b-pic-up').disabled = false;
  msg($('pic-msg'), pic.every(x => x === 0xFF) ? t('The radio has no picture.') : t('Read the picture from the radio.'), 'good');
}));
$('b-pic-dl').addEventListener('click', () => download(pic, 'power-on-picture-128x128-rgb565.bin'));

function refresh() {
  if (!meta) return;
  featureHints();
  $('b-build').disabled = state.building || !version || !state.variant;
  for (const e of document.querySelectorAll('input[name=hw], input[name=fwv], input[name=rkind]')) e.disabled = state.building || state.flashing;
  $('ver').disabled = state.building;
  $('b-dl-bin').disabled = !state.bin;
  $('b-dl-ufw').disabled = !state.img || state.source !== 'build';
  $('b-flash').disabled = !flashAllowed();
  $('b-cancel').disabled = !state.flashing;
  $('b-dl-trace').disabled = !state.trace.length;
  const s = $('serial-msg');
  if (!('serial' in navigator)) msg(s, t('This browser has no Web Serial: flashing needs Chrome or Edge on a desktop computer. You can still build and download the .ufw.'), 'bad');
  else if (!state.img) msg(s, t(state.source === 'build' ? 'Flash unlocks once there is a build combined with your stock files (steps 1 and 3).'
    : 'Flash unlocks once your stock files (step 1) and the file to flash are loaded and pass every check.'));
  else if (!state.checks.every(c => c[1])) msg(s, t('A check failed: this image will not be flashed.'), 'bad');
  else msg(s, '');
  status();
}

// the strip at the top: where each step stands
function status() {
  const set = (id, text, kind = '') => { $(id).textContent = text; $(id).className = 'v ' + kind; };
  set('st-radio', state.variant ? `${kind().label} ${kind().stockName}` : t('not chosen'), state.variant ? 'ok' : '');
  set('st-stock', state.stock ? tr(kind().stockName + ', checked') : t('not loaded'), state.stock ? 'ok' : '');
  set('st-patch', state.patch ? kind().loaderText : t('not loaded'), state.patch ? 'ok' : '');
  const rel = version && index.releases.find(r => r.sha === version.sha);
  set('st-ver', version ? (rel ? rel.tag : version.sha.slice(0, 7)) : t('none'), version ? 'ok' : 'bad');
  set('st-fw', state.building ? t('building...') : state.bin ? state.bin.length.toLocaleString('en') + ' B' : t('not built'),
    state.bin ? 'ok' : '');
  if (!state.checks) set('st-checks', '–');
  else {
    const all = [...state.crcs.res, ...state.checks], bad = all.filter(c => !c[1]).length;
    set('st-checks', tr(bad ? bad + ' failed' : all.length + ' passed'), bad ? 'bad' : 'ok');
  }
}

onLangChange(() => {
  if (picked('hw')) applyHw();
  if (state.variant) updateVariantTexts();
  if (index) renderVersions(version?.sha);
  if (version) showVersionMsg();
  if (feats.length) renderFeatures();
  showChecks();
  refresh();
});

(async () => {
  meta = await fetch(BASE + 'meta.json').then(r => r.json());
  $('build-id').textContent = meta.build;
  index = await loadIndex(BASE);
  let start = defaultSha(index);
  // the version chosen last time, unless a newer release came out since: then the newest
  try { const [newest, s] = (localStorage.getItem('uv5r-version') || '').split(' '); if (s && newest === start) start = s; } catch { /* */ }
  const asked = new URLSearchParams(location.search).get('version');   // ?version=<hash, branch or tag>
  await pickVersion(asked || start);
  if (!version && (asked || start) !== defaultSha(index)) await pickVersion(defaultSha(index));
})();

$('phone-note').hidden = 'serial' in navigator;
if (matchMedia('(max-width: 44rem)').matches) $('feat-fold').open = false;   // a long list: folded on a phone
