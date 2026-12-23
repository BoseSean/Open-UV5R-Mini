// The CPS in remote.html's Tools tab: the radio's channels, its zone table, its setting bytes, DTMF and ANI, the VFOs,
// its own tools and files. The data and the cable session are lib/cps.js; this file is the page. There is one connection,
// the page's at the top: remote.js lends the CPS the cable's raw bytes while it reads or writes (usePort below).
//
// Writing is guarded (CPS_SPEC.md): only the five areas lib/cps.js knows are written, only 64-byte blocks that differ
// from a read taken just before, only after the page shows what will change and the user agrees, and every written
// block is read back and compared. Calibration (0xF000) is never in reach. The zone table at 0xC000 is the one area
// whose first block empties a whole sector on the radio, so lib/cps.js sends its blocks as a whole and last.

import * as Cps from './lib/cps.js';
import { working } from './lib/working.js';
import { isZh, t, tr, trCpsSetting, trCpsOption, trCpsPreset, onLangChange } from './lib/i18n.js';

const $ = id => document.getElementById(id);
const WORK = 'cps.work';
const PANES = ['channels', 'zones', 'settings', 'dtmf', 'vfo', 'radio', 'file'];
const ROW_LIMIT = 400;

const state = {
  cp: null,            // the working codeplug
  base: null,          // what the radio had, or the file that was opened
  ready: false,        // there is something to write: read this visit, opened, imported or restored
  fromRadio: false,
  busy: false,
  pane: 'channels',
  sel: new Set(),
  anchor: -1,          // the last row clicked, for Shift click
  cur: -1,
  shown: [],           // the channel rows the last filter kept
  zidx: new Map(),     // slot -> its zones, for the Zones column
  zoneNames: [],
  undo: [], redo: [],
  q: '', used: 'used', band: 'all', scan: 'all', zone: 'all',
  zoneSel: -1, zq: '',
  visible: false,
  restoredAt: 0,
};

/* ------------------------------------------------------------------------------------------------- helpers */

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function msg(t, kind = '') {
  const m = $('cps-msg');
  if (!m) return;
  m.textContent = t;
  m.className = 'msg ' + kind;
}
function paneMsg(t, kind = '', id = 'cps-pane-msg') {
  const m = $(id);
  if (!m) return;
  m.textContent = t;
  m.className = 'msg ' + kind;
}
function now() { return Date.now(); }

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function bandOf(f) {
  if (f >= 14400000 && f <= 14800000) return '2m';
  if (f >= 42000000 && f <= 45000000) return '70cm';
  if (f >= 10800000 && f < 13700000) return 'air';
  return 'other';
}

/* ----------------------------------------------------------------------------------------------- the working copy */

function saveWork() {
  if (!state.cp) return;
  try {
    localStorage.setItem(WORK, JSON.stringify({ at: now(), backup: Cps.toBackup(state.cp, 'unsaved') }));
  } catch { /* a private window, or full */ }
}

function restoreWork() {
  let raw = null;
  try { raw = localStorage.getItem(WORK); } catch { return false; }
  if (!raw) return false;
  try {
    const o = JSON.parse(raw);
    state.cp = Cps.fromBackup(o.backup);
    state.restoredAt = o.at || 0;
    // not ready to write: a draft counts once this visit read a radio again or a file was opened (CPS_SPEC.md)
    state.ready = false;
    return true;
  } catch { return false; }
}

// Changes worth warning about: a copy read or opened and since edited, or a draft this browser kept from before.
function dirty() {
  if (!state.cp) return false;
  if (state.base) return !Cps.sameCodeplug(state.cp, state.base);
  return Cps.channelList(state.cp).length > 0;
}

function snapshot() {
  state.undo.push(Cps.cloneCodeplug(state.cp));
  if (state.undo.length > 30) state.undo.shift();
  state.redo.length = 0;
}

function edit(fn) {
  snapshot();
  fn();
  changed();
}

function changed() {
  saveWork();
  render();
}

function undo() {
  if (!state.undo.length) return;
  state.redo.push(Cps.cloneCodeplug(state.cp));
  state.cp = state.undo.pop();
  changed();
}

function redo() {
  if (!state.redo.length) return;
  state.undo.push(Cps.cloneCodeplug(state.cp));
  state.cp = state.redo.pop();
  changed();
}

function selectedSlots() {
  return [...state.sel].filter(s => s >= 0 && s < Cps.CHANNEL_COUNT).sort((a, b) => a - b);
}

function currentSlot() {
  const s = selectedSlots();
  if (state.cur >= 0) return state.cur;
  return s.length === 1 ? s[0] : -1;
}

/* ----------------------------------------------------------------------------------------------------- build */

let built = false;

function build() {
  if (!document.getElementById('p-tools') || built) return;
  built = true;

  buildChannelsPane();
  buildZonesPane();
  buildSettingsPane();
  buildDtmfPane();
  buildVfoPane();
  buildFilePane();
  wireBar();

  for (const p of PANES) {
    $('ct-' + p).addEventListener('click', () => showPane(p));
  }
  showPane('channels');
  render();
}

function showPane(name) {
  if (!PANES.includes(name)) name = 'channels';
  state.pane = name;
  for (const p of PANES) {
    const on = p === name;
    $('cps-' + p).hidden = !on;
    $('ct-' + p).setAttribute('aria-selected', on ? 'true' : 'false');
    $('ct-' + p).tabIndex = on ? 0 : -1;
  }
  if (state.visible) render();
}

function rebuildPanes() {
  if (!built || state.busy) return;
  const qVal = $('cps-q')?.value ?? state.q;
  const usedVal = $('cps-used')?.value ?? state.used;
  const bandVal = $('cps-band')?.value ?? state.band;
  const scanVal = $('cps-scan')?.value ?? state.scan;
  buildChannelsPane();
  buildZonesPane();
  buildSettingsPane();
  buildDtmfPane();
  buildVfoPane();
  buildFilePane();
  if ($('cps-q')) $('cps-q').value = qVal;
  if ($('cps-used')) $('cps-used').value = usedVal;
  if ($('cps-band')) $('cps-band').value = bandVal;
  if ($('cps-scan')) $('cps-scan').value = scanVal;
  const ed = $('cps-editor'), zed = $('z-editor'), bulk = $('cps-bulk');
  if (ed) ed.dataset.slot = '';
  if (zed) zed.dataset.z = '';
  if (bulk) delete bulk.dataset.built;
  showPane(state.pane);
  render();
}
onLangChange(rebuildPanes);

function buildChannelsPane() {
  const z = isZh();
  $('cps-channels').innerHTML = `
    <div class="cps-toolbar" role="toolbar" aria-label="${z ? '信道' : 'Channels'}">
      <button id="cps-add" class="cps-btn primary" type="button">${z ? '新增' : 'Add'}</button>
      <button id="cps-dup" class="cps-btn" type="button" disabled>${z ? '复制' : 'Duplicate'}</button>
      <button id="cps-del" class="cps-btn" type="button" disabled>${z ? '删除' : 'Delete'}</button>
      <label class="ack cps-allbox"><input type="checkbox" id="cps-all"> ${z ? '全选当前' : 'All shown'}</label>
      <span id="cps-count" class="small"></span>
      <details class="cps-menu" id="cps-menu">
        <summary class="cps-btn">${z ? '更多' : 'More'}</summary>
        <div class="cps-menu-box">
          <button id="cps-up" type="button" disabled>${z ? '上移' : 'Move up'}</button>
          <button id="cps-down" type="button" disabled>${z ? '下移' : 'Move down'}</button>
          <button id="cps-move" type="button" disabled>${z ? '移至槽位' : 'Move to number'}</button>
          <button id="cps-gaps" type="button">${z ? '填充空位' : 'Fill gaps'}</button>
          <button id="cps-undo" type="button" disabled>${z ? '撤销' : 'Undo'}</button>
          <button id="cps-redo" type="button" disabled>${z ? '重做' : 'Redo'}</button>
          <div class="cps-preset">
            <label>${z ? '预置' : 'Insert'} <select id="cps-preset" aria-label="${z ? '预置信道' : 'Presets'}"></select></label>
            <label class="ack"><input type="checkbox" id="cps-rxonly"> ${z ? '仅接收' : 'Receive only'}</label>
            <button id="cps-insert" type="button">${z ? '插入' : 'Insert'}</button>
          </div>
          <p id="cps-preset-note" class="small"></p>
        </div>
      </details>
    </div>
    <div class="cps-findrow">
      <input id="cps-q" type="search" placeholder="${z ? '搜索名称、频率或信道号' : 'Search name, frequency or number'}" aria-label="${z ? '搜索信道' : 'Search channels'}">
      <select id="cps-used" aria-label="${z ? '筛选状态' : 'Which channels'}">
        <option value="used">${z ? '已用' : 'Used'}</option><option value="all">${z ? '全部' : 'All'}</option><option value="empty">${z ? '空闲' : 'Empty'}</option>
      </select>
      <select id="cps-band" aria-label="${z ? '频段' : 'Band'}">
        <option value="all">${z ? '全部频段' : 'All bands'}</option><option value="2m">2 m</option><option value="70cm">70 cm</option>
        <option value="air">${z ? '航空波段' : 'Airband'}</option><option value="other">${z ? '其他' : 'Other'}</option>
      </select>
      <select id="cps-scan" aria-label="${z ? '扫描' : 'Scan'}">
        <option value="all">${z ? '不限扫描' : 'Scan or not'}</option><option value="on">${z ? '参与扫描' : 'In the scan'}</option><option value="off">${z ? '跳过扫描' : 'Not in the scan'}</option>
      </select>
      <select id="cps-zone" aria-label="${z ? '区域' : 'Zone'}">
        <option value="all">${z ? '全部区域' : 'All zones'}</option>
      </select>
    </div>
    <div class="cps-main">
      <div class="cps-listbox">
        <div class="cps-tablebox" id="cps-tablebox">
          <table class="cps-table" id="cps-table">
            <thead><tr>
              <th class="c-num">#</th><th class="c-nm">${z ? '名称' : 'Name'}</th><th class="c-rx">${z ? '接收' : 'Receive'}</th>
              <th class="c-tx">${z ? '发射' : 'Transmit'}</th><th class="c-rt">${z ? '收亚音' : 'RX tone'}</th><th class="c-tt">${z ? '发亚音' : 'TX tone'}</th>
              <th class="c-pw">${z ? '功率' : 'Pwr'}</th><th class="c-bw">${z ? '带宽' : 'Width'}</th><th class="c-sc">${z ? '扫描' : 'Scan'}</th>
              <th class="c-zn">${z ? '区域' : 'Zones'}</th><th class="c-mk">${z ? '频差/亚音' : 'Shift / tone'}</th>
            </tr></thead>
            <tbody id="cps-rows"></tbody>
          </table>
        </div>
      </div>
      <div id="cps-editor" class="cps-editor" hidden></div>
      <div id="cps-backdrop" hidden></div>
    </div>
    <div id="cps-bulk" class="cps-bulk" hidden></div>
    <p id="cps-pane-msg" class="msg" aria-live="polite"></p>`;

  const preset = $('cps-preset');
  for (const p of Cps.PRESETS) preset.append(new Option(trCpsPreset(p).name, p.id));
  preset.addEventListener('change', presetChanged);
  presetChanged();
  $('cps-q').addEventListener('input', () => { state.q = $('cps-q').value; render(); });
  for (const k of ['used', 'band', 'scan']) {
    $('cps-' + k).addEventListener('change', () => { state[k] = $('cps-' + k).value; render(); });
  }
  $('cps-zone').addEventListener('change', () => { state.zone = $('cps-zone').value; render(); });
  $('cps-all').addEventListener('change', () => {
    state.sel.clear();
    if ($('cps-all').checked) for (const r of visibleRows()) if (r.ch) state.sel.add(r.slot);
    render();
  });

  $('cps-rows').addEventListener('click', e => {
    const tr = e.target.closest('tr.cps-tr');
    if (tr) selectRow(+tr.dataset.slot, e);
  });
  $('cps-rows').addEventListener('dblclick', e => {
    const tr = e.target.closest('tr.cps-tr');
    if (!tr) return;
    const k = e.target.closest('td')?.dataset.k;
    if ((k === 'nm' || k === 'rx' || k === 'tx') && Cps.getChannel(state.cp, +tr.dataset.slot)) startCellEdit(tr, k);
    else openEditor(+tr.dataset.slot);
  });
  $('cps-rows').addEventListener('keydown', e => {
    const tr = e.target.closest('tr.cps-tr');
    if (!tr) return;
    const slot = +tr.dataset.slot;
    if (e.key === 'Enter') { e.preventDefault(); openEditor(slot); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const at = state.shown.findIndex(r => r.slot === slot);
      const next = state.shown[at + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) moveCursor(next.slot, e);
    } else if (e.key === ' ') { e.preventDefault(); selectRow(slot, e); }
  });
  let scrollAt = 0;
  $('cps-tablebox').addEventListener('scroll', () => {
    if (editing || scrollAt) return;
    scrollAt = requestAnimationFrame(() => { scrollAt = 0; paintRows(); });
  });
  $('cps-backdrop').addEventListener('click', closeEditor);
  $('cps-menu').addEventListener('click', e => { if (e.target.closest('button')) $('cps-menu').open = false; });

  $('cps-add').addEventListener('click', () => {
    const at = Cps.firstFreeSlot(state.cp);
    if (at < 0) return paneMsg(t('All 999 places are taken.'), 'bad');
    edit(() => Cps.setChannel(state.cp, at, Cps.newChannel({ rx: 14550000, tx: 14550000, name: 'NEW', scan: true })));
    state.cur = at;
    state.sel.clear();
    render();
    openEditor(at);
  });
  $('cps-dup').addEventListener('click', () => {
    const from = currentSlot();
    if (from < 0) return paneMsg(t('Pick one channel first.'), 'bad');
    const ch = Cps.getChannel(state.cp, from);
    const at = Cps.firstFreeSlot(state.cp);
    if (!ch) return paneMsg(t('That place is empty.'), 'bad');
    if (at < 0) return paneMsg(t('All 999 places are taken.'), 'bad');
    edit(() => Cps.setChannel(state.cp, at, { ...ch, name: (ch.name + ' 2').slice(0, 16) }));
    state.cur = at;
    paneMsg(tr(`Copied to ${at + 1}.`), 'good');
    openEditor(at);
  });
  $('cps-del').addEventListener('click', deleteSelected);
  $('cps-up').addEventListener('click', () => moveOne(-1));
  $('cps-down').addEventListener('click', () => moveOne(1));
  $('cps-move').addEventListener('click', moveToNumber);
  $('cps-gaps').addEventListener('click', () => {
    const n = Cps.channelList(state.cp).length;
    edit(() => Cps.compact(state.cp));
    state.sel.clear();
    state.cur = -1;
    changed();
    paneMsg(tr(`${n} channel(s) moved to the first places.`), 'good');
  });
  $('cps-undo').addEventListener('click', undo);
  $('cps-redo').addEventListener('click', redo);
  $('cps-insert').addEventListener('click', () => {
    const p = Cps.PRESETS.find(x => x.id === $('cps-preset').value) || Cps.PRESETS[0];
    const rxOnly = $('cps-rxonly').checked;
    let n = 0;
    edit(() => { n = Cps.insertPreset(state.cp, p, rxOnly); });
    const zp = trCpsPreset(p);
    paneMsg(isZh() ? `${zp.name}：已插入 ${n} 个信道。` : `${p.name}: ${n} channel(s) inserted.`, n ? 'good' : 'bad');
  });
}

function presetChanged() {
  const p = Cps.PRESETS.find(x => x.id === $('cps-preset').value) || Cps.PRESETS[0];
  $('cps-rxonly').checked = p.rxOnly;
  $('cps-rxonly').disabled = p.id === 'noaa' || p.id === 'marine';
  $('cps-preset-note').textContent = trCpsPreset(p).note;
}

/* -------------------------------------------------------------------------------------- the channel table */

// Only the rows in view are in the page, between two filler rows, so all 999 slots scroll without a pause.
let rowH = 0, editing = null;

function openEditor(slot) {
  if (!Cps.getChannel(state.cp, slot)) return;
  state.cur = slot;
  state.sel.clear();
  state.sel.add(slot);
  state.anchor = slot;
  renderChannels();
}

function closeEditor() {
  state.cur = -1;
  hideEditor();
  paintSelection();
  syncToolbar();
}

function selectRow(slot, e) {
  const s = state.sel;
  if (e.shiftKey && state.anchor >= 0) {
    if (!(e.ctrlKey || e.metaKey)) s.clear();
    for (let i = Math.min(state.anchor, slot); i <= Math.max(state.anchor, slot); i++) s.add(i);
  } else if (e.ctrlKey || e.metaKey) {
    if (s.has(slot)) s.delete(slot); else s.add(slot);
    state.anchor = slot;
  } else {
    s.clear(); s.add(slot); state.anchor = slot;
  }
  state.cur = slot;
  paintSelection();
  syncToolbar();
  renderEditor();
  const tr = $('cps-rows')?.querySelector(`tr[data-slot="${slot}"]`);
  tr?.focus({ preventScroll: true });
}

function moveCursor(slot, e) {
  const box = $('cps-tablebox'), tr = $('cps-rows')?.querySelector(`tr[data-slot="${slot}"]`);
  if (!tr && box) {
    const head = $('cps-table').tHead.offsetHeight, at = state.shown.findIndex(r => r.slot === slot);
    if (at >= 0) { box.scrollTop = head + at * (rowH || 26) - box.clientHeight / 2; paintRows(); }
  }
  selectRow(slot, e);
}

function offText(ch) {
  if (!ch.tx) return t('RX');
  if (ch.tx === ch.rx) return '';
  return (ch.tx > ch.rx ? '+' : '-') + Cps.freqText(Math.abs(ch.tx - ch.rx));
}

function shiftMark(ch) {
  const shift = !ch.tx ? t('RX') : ch.tx === ch.rx ? '' : ch.tx > ch.rx ? '+' : '-';
  return [shift, ch.rxTone || ch.txTone ? 'T' : ''].filter(Boolean).join(' ');
}

function channelRow({ slot, ch }) {
  const trEl = el('tr', 'cps-tr' + (ch ? '' : ' empty') + (state.sel.has(slot) ? ' sel' : '') + (state.cur === slot ? ' cur' : ''));
  trEl.dataset.slot = slot;
  trEl.tabIndex = -1;
  const zones = ch ? (state.zidx.get(slot) || []).map(i => state.zoneNames[i] || (isZh() ? `区域 ${i + 1}` : `Zone ${i + 1}`)).join(', ') : '';
  const cells = [
    ['num', String(slot + 1)], ['nm', ch ? (ch.name || t('(no name)')) : ''],
    ['rx', ch ? Cps.freqText(ch.rx) : ''], ['tx', ch ? offText(ch) : ''],
    ['rt', ch && ch.rxTone ? Cps.toneText(ch.rxTone) : ''], ['tt', ch && ch.txTone ? Cps.toneText(ch.txTone) : ''],
    ['pw', ch ? (ch.lowPower ? (isZh() ? '低' : 'L') : (isZh() ? '高' : 'H')) : ''], ['bw', ch ? (ch.narrow ? (isZh() ? '窄' : 'N') : (isZh() ? '宽' : 'W')) : ''],
    ['sc', ch && !ch.scan ? t('skip') : ''], ['zn', zones], ['mk', ch ? shiftMark(ch) : ''],
  ];
  for (const [k, text] of cells) {
    const td = el('td', 'c-' + k, text);
    td.dataset.k = k;
    trEl.append(td);
  }
  return trEl;
}

function padRow(height) {
  const tr = el('tr', 'cps-pad');
  tr.setAttribute('aria-hidden', 'true');
  tr.style.height = height + 'px';
  const td = el('td');
  td.colSpan = 11;
  tr.append(td);
  return tr;
}

function paintRows() {
  const tb = $('cps-rows'), box = $('cps-tablebox');
  if (!tb || !box) return;
  const rows = state.shown, head = $('cps-table')?.tHead.offsetHeight || 0;
  const before = tb.querySelector('tr.cps-tr');
  if (before && before.offsetHeight) rowH = before.offsetHeight;
  const h = rowH || 26;
  const top = Math.max(0, box.scrollTop - head);
  const first = Math.min(rows.length, Math.max(0, Math.floor(top / h) - 4));
  const last = Math.min(rows.length, first + Math.ceil((box.clientHeight || 400) / h) + 9);
  const frag = document.createDocumentFragment();
  if (first) frag.append(padRow(first * h));
  for (let i = first; i < last; i++) frag.append(channelRow(rows[i]));
  if (last < rows.length) frag.append(padRow((rows.length - last) * h));
  tb.textContent = '';
  tb.append(frag);
}

function paintSelection() {
  const tb = $('cps-rows');
  if (!tb) return;
  for (const tr of tb.querySelectorAll('tr.cps-tr')) {
    const slot = +tr.dataset.slot;
    tr.classList.toggle('sel', state.sel.has(slot));
    tr.classList.toggle('cur', state.cur === slot);
  }
}

// A double click on the name, receive or transmit cell edits it there.
function startCellEdit(tr, key) {
  const slot = +tr.dataset.slot, ch = Cps.getChannel(state.cp, slot);
  const td = tr.querySelector(`td[data-k="${key}"]`);
  if (!ch || !td || editing) return;
  const input = el('input', 'cps-cellinput');
  input.type = 'text';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', key === 'nm' ? (isZh() ? '名称' : 'Name') : key === 'rx' ? (isZh() ? '接收频率' : 'Receive frequency') : (isZh() ? '发射频率' : 'Transmit frequency'));
  if (key === 'nm') input.maxLength = 12;
  input.value = key === 'nm' ? ch.name : Cps.freqText(key === 'rx' ? ch.rx : (ch.tx || ch.rx));
  td.textContent = '';
  td.append(input);
  editing = { input };
  input.focus();
  input.select();
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    editing = null;
    const text = input.value;
    if (save) commitCell(slot, key, text); else paintRows();
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

function commitCell(slot, key, text) {
  const old = Cps.getChannel(state.cp, slot);
  if (!old) return;
  const ch = { ...old };
  let problem = '';
  if (key === 'nm') ch.name = text.trim();
  else {
    const f = Cps.parseFreq(text);
    if (f <= 0) problem = t('Give a frequency, as MHz with a dot: 145.500.');
    else {
      problem = tr(Cps.freqProblem(f) || '');
      if (!problem) {
        if (key === 'rx') { if (old.tx === old.rx) ch.tx = f; ch.rx = f; }
        else ch.tx = f;
        const v = Cps.validateChannel(ch, txLock);
        if (v.errors.length) problem = v.errors.map(tr).join(' ');
      }
    }
  }
  if (problem) { paneMsg(problem, 'bad'); paintRows(); return; }
  edit(() => Cps.setChannel(state.cp, slot, ch));
  paneMsg(t('Saved.'), 'good');
}

function buildSettingsPane() {
  const z = isZh();
  $('cps-settings').innerHTML = `
    <p class="small hint">${z ? '以下为本页面已从固件确认的设置字节，设置块中的其他字节均保持原样。' : "These are the setting bytes this page can confirm from the firmware. Every other byte of the radio's setting block stays exactly as it is."}</p>
    <form id="cps-set" class="cps-form"></form>
    <p id="cps-pane-msg-set" class="msg" aria-live="polite"></p>`;
  const form = $('cps-set');
  for (const def of Cps.SETTINGS) {
    const l = el('label', 'cps-field');
    l.append(el('span', '', trCpsSetting(def.name)));
    if (def.kind === 'number') {
      const i = el('input');
      i.type = 'number'; i.min = def.min; i.max = def.max; i.dataset.off = def.off;
      i.addEventListener('change', () => putSetting(def, +i.value));
      l.append(i);
    } else {
      const s = el('select');
      s.dataset.off = def.off;
      (def.order || def.options.map((_, i) => i)).forEach(i => s.append(new Option(trCpsOption(def.options[i]), i)));
      s.addEventListener('change', () => putSetting(def, +s.value));
      l.append(s);
    }
    form.append(l);
  }
  form.addEventListener('submit', e => e.preventDefault());
}

function putSetting(def, value) {
  if (!Number.isFinite(value)) return;
  edit(() => Cps.setSetting(state.cp, def, value));
  paneMsg(`${trCpsSetting(def.name)}: ${tr(Cps.settingText(def, state.cp.settings[def.off]))}`, 'good', 'cps-pane-msg-set');
}

function buildDtmfPane() {
  const z = isZh();
  $('cps-dtmf').innerHTML = `
    <p class="small hint">${z ? '对讲机作为自身身份发送的 PTT ID 编码、间隔时间与两个码表。该块的第 5 字节未经确认，保持原样。' : "The codes the radio sends as its own ID (PTT ID), the times between them, and the two code lists. The block's byte 5 is not traced, so it is left as it is."}</p>
    <form id="cps-ani" class="cps-form">
      <label class="cps-field"><span>${z ? '本机 ID（最多 5 位）' : 'Your ID (up to 5 codes)'}</span><input id="dt-id" maxlength="5" spellcheck="false"></label>
      <label class="cps-check"><input id="dt-pttup" type="checkbox"> ${z ? '发射开始时发送上线码' : 'Send the up code at the start'}</label>
      <label class="cps-check"><input id="dt-pttdown" type="checkbox"> ${z ? '发射结束时发送下线码' : 'Send the down code at the end'}</label>
      <label class="cps-field"><span>${z ? '单码时长' : 'Code time'}</span><select id="dt-code"></select></label>
      <label class="cps-field"><span>${z ? '间隔时长' : 'Gap time'}</span><select id="dt-gap"></select></label>
      <label class="cps-field"><span>${z ? '分隔符' : 'Separator'}</span><select id="dt-sep"></select></label>
      <label class="cps-field"><span>${z ? '组呼码' : 'Group call'}</span><select id="dt-group"></select></label>
      <label class="cps-field"><span>${z ? '上线码（最多 16 位）' : 'Up code (up to 16)'}</span><input id="dt-up" maxlength="16" spellcheck="false"></label>
      <label class="cps-field"><span>${z ? '下线码（最多 16 位）' : 'Down code (up to 16)'}</span><input id="dt-down" maxlength="16" spellcheck="false"></label>
      <div class="actions"><button class="primary" type="submit">${z ? '保存' : 'Save'}</button></div>
    </form>
    <p id="cps-pane-msg-dtmf" class="msg" aria-live="polite"></p>`;
  const code = $('dt-code'), gap = $('dt-gap');
  Cps.DTMF_TIMES.forEach((txt, i) => { code.append(new Option(txt, i)); gap.append(new Option(txt, i)); });
  Cps.SEPARATORS.forEach((txt, i) => $('dt-sep').append(new Option(txt, i)));
  Cps.GROUP_CODES.forEach((txt, i) => $('dt-group').append(new Option(trCpsOption(txt), i)));
  $('cps-ani').addEventListener('submit', e => {
    e.preventDefault();
    const allowed = /^[0-9A-D*#]*$/;
    const id = $('dt-id').value.trim().toUpperCase();
    const up = $('dt-up').value.trim().toUpperCase();
    const down = $('dt-down').value.trim().toUpperCase();
    for (const [what, s] of [[isZh() ? 'ID' : 'ID', id], [isZh() ? '上线码' : 'up code', up], [isZh() ? '下线码' : 'down code', down]]) {
      if (!allowed.test(s)) return paneMsg(isZh() ? `${what} 仅支持 0-9、A-D、* 和 #。` : `The ${what} uses 0-9, A-D, * and # only.`, 'bad', 'cps-pane-msg-dtmf');
    }
    edit(() => {
      const ani = { ...Cps.decodeAni(state.cp.dtmf), id, up, down, pttUp: $('dt-pttup').checked,
        pttDown: $('dt-pttdown').checked, codeTime: +code.value, gapTime: +gap.value,
        separator: +$('dt-sep').value, group: +$('dt-group').value };
      state.cp.dtmf.set(Cps.encodeAni(ani, state.cp.dtmf));
    });
    paneMsg(t('Saved.'), 'good', 'cps-pane-msg-dtmf');
  });
}

function buildVfoPane() {
  const z = isZh();
  const fields = (side) => `
    <fieldset class="cps-side"><legend>VFO ${side}</legend>
      <label class="cps-field"><span>${z ? '频率 (MHz)' : 'Frequency (MHz)'}</span><input id="vfo-${side}-freq" inputmode="decimal"></label>
      <label class="cps-field"><span>${z ? '频差方向' : 'Shift'}</span><select id="vfo-${side}-shift">
        <option value="0">${z ? '单工' : 'Simplex'}</option><option value="1">+</option><option value="-1">-</option></select></label>
      <label class="cps-field"><span>${z ? '频差 (MHz)' : 'Offset (MHz)'}</span><input id="vfo-${side}-off" inputmode="decimal"></label>
      <label class="cps-field"><span>${z ? '接收亚音' : 'Receive tone'}</span><select id="vfo-${side}-rt"></select></label>
      <label class="cps-field"><span>${z ? '发射亚音' : 'Transmit tone'}</span><select id="vfo-${side}-tt"></select></label>
      <label class="cps-field"><span>${z ? '功率' : 'Power'}</span><select id="vfo-${side}-power">
        <option value="0">${z ? '高' : 'High'}</option><option value="1">${z ? '低' : 'Low'}</option></select></label>
      <label class="cps-field"><span>${z ? '带宽' : 'Bandwidth'}</span><select id="vfo-${side}-bw">
        <option value="0">${z ? '宽带' : 'Wide'}</option><option value="1">${z ? '窄带' : 'Narrow'}</option></select></label>
      <label class="cps-field"><span>${z ? '步进' : 'Step'}</span><select id="vfo-${side}-step"></select></label>
      <label class="cps-field"><span>${z ? '静噪' : 'Squelch'}</span><select id="vfo-${side}-sql"></select></label>
    </fieldset>`;
  $('cps-vfo').innerHTML = `
    <p class="small hint">${z ? '保存在 0x8000 的两个 VFO。仅在数据发生变化时以单个 64 字节块写入。' : 'The two VFOs as the radio keeps them at 0x8000. The page writes them in one 64-byte block, and only when one of these changed.'}</p>
    <form id="cps-vfos" class="cps-sides">${fields('A')}${fields('B')}
      <div class="actions"><button class="primary" type="submit">${z ? '保存' : 'Save'}</button></div>
    </form>
    <p id="cps-pane-msg-vfo" class="msg" aria-live="polite"></p>`;
  for (const side of ['A', 'B']) {
    const rt = $(`vfo-${side}-rt`), tt = $(`vfo-${side}-tt`);
    for (const o of Cps.toneOptions()) { const lbl = trCpsOption(o.label); rt.append(new Option(lbl, o.value)); tt.append(new Option(lbl, o.value)); }
    Cps.STEPS.forEach((s, i) => $(`vfo-${side}-step`).append(new Option((s / 100).toFixed(2) + ' kHz', i)));
    for (let i = 0; i <= 9; i++) $(`vfo-${side}-sql`).append(new Option(String(i), i));
    $(`vfo-${side}-sql`).append(new Option(z ? '未设置' : 'Not set', 0xFF));
  }
  $('cps-vfos').addEventListener('submit', e => {
    e.preventDefault();
    const v = {};
    for (const side of ['A', 'B']) {
      const freq = Cps.parseFreq($(`vfo-${side}-freq`).value);
      if (freq <= 0) return paneMsg(isZh() ? `VFO ${side}：请输入频率。` : `VFO ${side}: give a frequency.`, 'bad', 'cps-pane-msg-vfo');
      const p = Cps.freqProblem(freq);
      if (p) return paneMsg(`VFO ${side}: ${tr(p)}${isZh() ? '。' : '.'}`, 'bad', 'cps-pane-msg-vfo');
      v[side] = {
        freq,
        offset: Math.max(0, Cps.parseFreq($(`vfo-${side}-off`).value) || 0),
        shift: +$(`vfo-${side}-shift`).value,
        rxTone: +$(`vfo-${side}-rt`).value,
        txTone: +$(`vfo-${side}-tt`).value,
        power: +$(`vfo-${side}-power`).value,
        narrow: $(`vfo-${side}-bw`).value === '1',
        step: +$(`vfo-${side}-step`).value,
        squelch: +$(`vfo-${side}-sql`).value,
      };
    }
    edit(() => {
      state.cp.vfo.set(Cps.encodeVfo(state.cp.vfo.subarray(0, 32), v.A), 0);
      state.cp.vfo.set(Cps.encodeVfo(state.cp.vfo.subarray(32, 64), v.B), 32);
    });
    paneMsg(t('Saved.'), 'good', 'cps-pane-msg-vfo');
  });
}

function buildFilePane() {
  const z = isZh();
  $('cps-file').innerHTML = `
    <p class="small hint">${z ? 'CHIRP CSV 可与 CHIRP 及其他软件互通。备份文件保留全部五个区域的完整字节（含本页未显示内容）。除非手动保存，数据不会离开当前浏览器。' : 'A CHIRP CSV works both ways with CHIRP and other programs. A backup keeps every byte of the five areas, including what this page does not show. Nothing leaves this browser unless you save it.'}</p>
    <div class="actions">
      <button id="f-csv-in" type="button">${z ? '导入 CSV' : 'Import CSV'}</button>
      <button id="f-csv-out" type="button">${z ? '导出 CSV' : 'Export CSV'}</button>
      <button id="f-open" type="button">${z ? '打开备份' : 'Open backup'}</button>
      <button id="f-save" type="button">${z ? '保存备份' : 'Save backup'}</button>
      <button id="f-print" type="button">${z ? '打印' : 'Print'}</button>
      <button id="f-revert" type="button">${z ? '放弃更改' : 'Discard'}</button>
    </div>
    <input id="f-csv-file" type="file" accept=".csv,text/csv" hidden>
    <input id="f-json-file" type="file" accept=".json,application/json" hidden>
    <p class="small" id="f-where"></p>
    <p id="cps-pane-msg-file" class="msg" aria-live="polite"></p>`;
  $('f-csv-in').addEventListener('click', () => $('f-csv-file').click());
  $('f-json-file').addEventListener('change', async () => {
    const f = $('f-json-file').files[0];
    if (!f) return;
    try {
      const text = await f.text();
      const cp = Cps.fromBackup(JSON.parse(text));
      openCodeplug(cp, f.name);
      paneMsg(tr(`Opened ${f.name}.`), 'good', 'cps-pane-msg-file');
    } catch (e) {
      paneMsg(tr('That file was not opened: ' + e.message), 'bad', 'cps-pane-msg-file');
    }
    $('f-json-file').value = '';
  });
  $('f-open').addEventListener('click', () => $('f-json-file').click());
  $('f-csv-file').addEventListener('change', async () => {
    const f = $('f-csv-file').files[0];
    if (!f) return;
    try {
      const rows = Cps.channelsFromCsv(await f.text());
      if (!rows.length) throw new Error(isZh() ? '未找到信道行' : 'no channel rows in it');
      let placed = 0, moved = 0;
      snapshot();
      ({ placed, moved } = Cps.applyCsv(state.cp, rows));
      state.ready = true;
      changed();
      paneMsg(isZh()
        ? `已导入 ${placed} 个信道${moved ? `，其中 ${moved} 个放入首个空位` : ''}。`
        : `${placed} channel(s) imported${moved ? ', ' + moved + ' to the first free places' : ''}.`, 'good', 'cps-pane-msg-file');
    } catch (e) {
      paneMsg(tr('That file was not imported: ' + e.message), 'bad', 'cps-pane-msg-file');
    }
    $('f-csv-file').value = '';
  });
  $('f-csv-out').addEventListener('click', () => {
    download(`uv5r-mini-${stamp()}.csv`, Cps.csvFromCodeplug(state.cp), 'text/csv');
    paneMsg(t('Saved a CSV of the used channels.'), 'good', 'cps-pane-msg-file');
  });
  $('f-save').addEventListener('click', () => {
    download(`uv5r-mini-${stamp()}.json`, JSON.stringify(Cps.toBackup(state.cp, dirty() ? 'unsaved' : 'radio'), null, 1));
    paneMsg(t('Saved a backup of all five areas.'), 'good', 'cps-pane-msg-file');
  });
  $('f-print').addEventListener('click', printList);
  $('f-revert').addEventListener('click', () => {
    if (!state.base) return paneMsg(t('There is nothing to go back to yet: read the radio or open a file.'), 'bad', 'cps-pane-msg-file');
    if (!confirm(t('Throw away your changes and go back to what the radio had?'))) return;
    state.cp = Cps.cloneCodeplug(state.base);
    state.sel.clear();
    state.cur = -1;
    changed();
    paneMsg(t('Back to what was read.'), 'good', 'cps-pane-msg-file');
  });
}

function wireBar() {
  const has = !!navigator.serial;
  $('cps-noserial').hidden = has;
  $('cps-read').addEventListener('click', readRadio);
  $('cps-write').addEventListener('click', writeRadio);
  if (!has) $('cps-read').hidden = $('cps-write').hidden = $('cps-backup-row').hidden = true;
}

/* ---------------------------------------------------------------------------------------------------- render */

function visibleRows() {
  if (!state.cp) return [];
  const q = state.q.trim().toLowerCase();
  let inZone = null;
  if (state.zone !== 'all') {
    const index = Cps.zoneIndex(state.cp);
    inZone = state.zone === 'none' ? s => !index.has(s) : s => (index.get(s) || []).includes(+state.zone);
  }
  const out = [];
  for (let i = 0; i < Cps.CHANNEL_COUNT; i++) {
    const ch = Cps.getChannel(state.cp, i);
    if (inZone && !(ch && inZone(i))) continue;
    if (state.used === 'used' && !ch) continue;
    if (state.used === 'empty' && ch) continue;
    if (ch) {
      if (q && !(ch.name.toLowerCase().includes(q) || Cps.freqText(ch.rx).includes(q) || String(i + 1) === q)) continue;
      if (state.band !== 'all' && bandOf(ch.rx) !== state.band) continue;
      if (state.scan !== 'all' && (state.scan === 'on') !== ch.scan) continue;
    } else if (q) continue;
    out.push({ slot: i, ch });
  }
  return out;
}

function render() {
  if (!state.cp) {
    state.cp = Cps.blankCodeplug();
  }
  renderBar();
  if (state.pane === 'channels') renderChannels();
  else if (state.pane === 'zones') renderZones();
  else if (state.pane === 'settings') renderSettings();
  else if (state.pane === 'dtmf') renderDtmf();
  else if (state.pane === 'vfo') renderVfo();
  else if (state.pane === 'file') renderFile();
}

function renderBar() {
  if (!$('cps-write')) return;
  const cable = linkState() !== 'none';
  $('cps-read').disabled = !cable || state.busy;
  $('cps-write').disabled = !cable || state.busy || !state.cp || !state.ready;
  $('cps-write').title = !state.ready ? t('Read the radio or open a file first')
    : !cable ? t('Connect the cable at the top first') : '';
  const note = $('cps-link');
  if (!note) return;
  note.textContent = state.busy ? t('The cable is busy.')
    : linkState() === 'none' ? t('Connect at the top.')
    : linkState() === 'bluetooth' ? t('Bluetooth link. Slower than a cable.')
    : t('Cable link.');
  note.className = 'msg';
  note.hidden = !state.busy && linkState() === 'none';   // the top bar says so
}

// The list's zone filter: one entry a zone, and whether a channel is in none.
function refreshZoneFilter() {
  const sel = $('cps-zone');
  if (!sel) return;
  const zones = Cps.zonesOf(state.cp);
  const sig = zones.map(z => z.name).join('|') + '|' + (isZh() ? 'zh' : 'en');
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.textContent = '';
    sel.append(new Option(isZh() ? '全部区域' : 'All zones', 'all'));
    zones.forEach((z, i) => sel.append(new Option(z.name || (isZh() ? `区域 ${i + 1}` : `Zone ${i + 1}`), String(i))));
    sel.append(new Option(isZh() ? '未分组' : 'Not in a zone', 'none'));
  }
  if (![...sel.options].some(o => o.value === state.zone)) state.zone = 'all';
  sel.value = state.zone;
}

function renderChannels() {
  if (!$('cps-rows')) return;
  refreshZoneFilter();
  state.zidx = Cps.zoneIndex(state.cp);
  state.zoneNames = Cps.zonesOf(state.cp).map(z => z.name);
  if (state.cur >= 0 && !Cps.getChannel(state.cp, state.cur)) state.cur = -1;
  state.shown = visibleRows();
  paintRows();
  syncToolbar();
  if (state.cur >= 0) renderEditor(); else hideEditor();
}

function syncToolbar() {
  if (!$('cps-count')) return;
  const rows = state.shown;
  const total = Cps.channelList(state.cp).length;
  const shown = rows.filter(r => r.ch).length;
  $('cps-count').textContent = state.used === 'used'
    ? (isZh() ? `${total} 个信道` : `${total} channel(s)`)
    : (isZh() ? `显示 ${shown} / 已用 ${total}` : `${shown} shown of ${total} used`);
  $('cps-all').checked = rows.some(r => r.ch) && rows.filter(r => r.ch).every(r => state.sel.has(r.slot));

  const one = selectedSlots();
  const cur = currentSlot();
  $('cps-dup').disabled = cur < 0;
  $('cps-del').disabled = cur < 0 && !one.length;
  $('cps-up').disabled = !(cur >= 1);
  $('cps-down').disabled = !(cur >= 0 && cur < Cps.CHANNEL_COUNT - 1);
  $('cps-move').disabled = cur < 0;
  $('cps-undo').disabled = !state.undo.length;
  $('cps-redo').disabled = !state.redo.length;
  renderBulk();
}

function hideEditor() {
  const box = $('cps-editor');
  if (box) { box.hidden = true; box.dataset.slot = ''; }
  const backdrop = $('cps-backdrop');
  if (backdrop) backdrop.hidden = true;
}

function renderEditor() {
  const box = $('cps-editor');
  if (!box) return;
  const slot = state.cur;
  const ch = Cps.getChannel(state.cp, slot);
  if (!ch) { hideEditor(); return; }
  box.hidden = false;
  const backdrop = $('cps-backdrop');
  if (backdrop) backdrop.hidden = false;
  if (box.dataset.slot !== String(slot)) {
    box.dataset.slot = String(slot);
    const z = isZh();
    box.innerHTML = `
      <div class="cps-edit-head">
        <h3>${z ? `信道 ${slot + 1}` : `Channel ${slot + 1}`}</h3>
        <button id="ce-close" type="button">${z ? '关闭' : 'Close'}</button>
      </div>
      <div class="cps-grid">
        <label class="cps-field"><span>${z ? '名称 (16)' : 'Name (16)'}</span><input id="ce-name" maxlength="16" spellcheck="false"></label>
        <label class="cps-field"><span>${z ? '接收 (MHz)' : 'Receive (MHz)'}</span><input id="ce-rx" inputmode="decimal" autocomplete="off"></label>
        <label class="cps-field"><span>${z ? '发射 (MHz)' : 'Transmit (MHz)'}</span><input id="ce-tx" inputmode="decimal" autocomplete="off"></label>
        <label class="cps-field"><span>${z ? '频差方向' : 'Shift'}</span><select id="ce-shift">
          <option value="0">${z ? '单工' : 'Simplex'}</option><option value="1">+</option><option value="-1">-</option>
          <option value="off">${z ? '仅接收' : 'Receive only'}</option></select></label>
        <label class="cps-field"><span>${z ? '频差 (MHz)' : 'Offset (MHz)'}</span><input id="ce-off" inputmode="decimal" autocomplete="off"></label>
        <label class="cps-field"><span>${z ? '接收亚音' : 'Receive tone'}</span><select id="ce-rt"></select></label>
        <label class="cps-field"><span>${z ? '发射亚音' : 'Transmit tone'}</span><select id="ce-tt"></select></label>
        <label class="cps-field"><span>${z ? '功率' : 'Power'}</span><select id="ce-power">
          <option value="0">${z ? '高' : 'High'}</option><option value="1">${z ? '低' : 'Low'}</option></select></label>
        <label class="cps-field"><span>${z ? '带宽' : 'Bandwidth'}</span><select id="ce-bw">
          <option value="0">${z ? '宽带' : 'Wide'}</option><option value="1">${z ? '窄带' : 'Narrow'}</option></select></label>
        <label class="cps-field"><span>PTT ID</span><select id="ce-ptt"></select></label>
        <label class="cps-check"><input id="ce-scan" type="checkbox"> ${z ? '扫描时跳过此信道' : 'Skip this channel while scanning'}</label>
        <fieldset id="ce-zones" class="cps-zpick" hidden><legend>${z ? '区域' : 'Zones'}</legend></fieldset>
        <details class="cps-more"><summary>${z ? '扩展字段' : 'More of the channel record'}</summary>
          <label class="cps-field"><span>${z ? '调制模式' : 'Modulation'}</span><select id="ce-mod"></select></label>
          <label class="cps-field"><span>${z ? '步进' : 'Step'}</span><select id="ce-step"></select></label>
          <label class="cps-field"><span>${z ? '静噪' : 'Squelch'}</span><select id="ce-sql"></select></label>
          <p class="small">${z ? '以上三项位于字节 16–19（CHIRP 不会修改）。若信道未设置，修改前这些字节将保持原样。' : 'These three live in bytes 16 to 19, which CHIRP leaves alone. On a channel that has none of them the page keeps those bytes as they are until you change one.'}</p>
        </details>
      </div>
      <p id="ce-msg" class="msg" aria-live="polite"></p>
      <div class="actions">
        <button id="ce-save" type="button" class="primary">${z ? '保存信道' : 'Save channel'}</button>
        <button id="ce-dup" type="button">${z ? '复制' : 'Duplicate'}</button>
        <button id="ce-del" type="button">${z ? '删除' : 'Delete'}</button>
      </div>`;
    const rt = $('ce-rt'), tt = $('ce-tt');
    for (const o of Cps.toneOptions()) { const lbl = trCpsOption(o.label); rt.append(new Option(lbl, o.value)); tt.append(new Option(lbl, o.value)); }
    Cps.MODULATION.forEach((m, i) => $('ce-mod').append(new Option(trCpsOption(m), i)));
    Cps.STEPS.forEach((s, i) => $('ce-step').append(new Option((s / 100).toFixed(2) + ' kHz', i)));
    for (let i = 0; i <= 9; i++) $('ce-sql').append(new Option(String(i), i));
    Cps.PTT_ID.forEach((txt, i) => $('ce-ptt').append(new Option(trCpsOption(txt), i)));

    $('ce-close').addEventListener('click', closeEditor);
    $('ce-save').addEventListener('click', saveEditor);
    $('ce-dup').addEventListener('click', () => $('cps-dup').click());
    $('ce-del').addEventListener('click', deleteSelected);
    // the repeater helper: a changed shift or offset fills the transmit frequency, a typed one fills them back
    $('ce-shift').addEventListener('change', () => applyOffset());
    $('ce-off').addEventListener('change', () => applyOffset());
    $('ce-rx').addEventListener('change', () => applyOffset());
    $('ce-tx').addEventListener('input', () => {
      const rx = Cps.parseFreq($('ce-rx').value), tx = Cps.parseFreq($('ce-tx').value);
      if (rx <= 0 || tx <= 0) return;
      $('ce-shift').value = tx === rx ? '0' : tx > rx ? '1' : '-1';
      $('ce-off').value = Cps.freqText(Math.abs(tx - rx));
    });
    for (const id of ['ce-name', 'ce-rx', 'ce-tx', 'ce-off']) {
      $(id).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveEditor(); } });
    }
  }
  // the values, from the working copy
  $('ce-name').value = ch.name;
  $('ce-rx').value = Cps.freqText(ch.rx);
  $('ce-tx').value = ch.tx ? Cps.freqText(ch.tx) : '';
  $('ce-rt').value = ch.rxTone;
  $('ce-tt').value = ch.txTone;
  $('ce-power').value = ch.lowPower ? '1' : '0';
  $('ce-bw').value = ch.narrow ? '1' : '0';
  $('ce-scan').checked = !ch.scan;
  $('ce-ptt').value = ch.pttId;
  $('ce-mod').value = ch.mod;
  $('ce-step').value = ch.step;
  $('ce-sql').value = ch.squelch;
  const zones = Cps.zonesOf(state.cp), sig = zones.map(z => z.name).join('|');
  const zbox = $('ce-zones');
  zbox.hidden = !zones.length;
  if (zbox.dataset.sig !== sig) {
    zbox.dataset.sig = sig;
    zbox.textContent = '';
    zbox.append(el('legend', '', isZh() ? '区域' : 'Zones'));
    zones.forEach((z, i) => {
      const l = el('label', 'cps-check');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.dataset.zone = i;
      l.append(cb, document.createTextNode(z.name));
      zbox.append(l);
    });
  }
  for (const cb of zbox.querySelectorAll('input[data-zone]')) {
    const z = zones[+cb.dataset.zone];
    cb.checked = !!z && z.members.includes(slot);
  }
  const shift = ch.tx === 0 ? 'off' : ch.tx === ch.rx ? '0' : ch.tx > ch.rx ? '1' : '-1';
  $('ce-shift').value = shift;
  $('ce-off').value = ch.tx && ch.tx !== ch.rx ? Cps.freqText(Math.abs(ch.tx - ch.rx)) : '';
}

function applyOffset() {
  const rx = Cps.parseFreq($('ce-rx').value);
  const shift = $('ce-shift').value;
  const off = Cps.parseFreq($('ce-off').value) || 0;
  if (shift === 'off') { $('ce-tx').value = ''; return; }
  if (rx <= 0) return;
  if (shift === '0') { $('ce-tx').value = Cps.freqText(rx); return; }
  const tx = shift === '1' ? rx + off : rx - off;
  $('ce-tx').value = tx > 0 ? Cps.freqText(tx) : '';
}

function readEditor() {
  const old = Cps.getChannel(state.cp, state.cur) || Cps.newChannel();
  const rx = Cps.parseFreq($('ce-rx').value);
  const shift = $('ce-shift').value;
  let tx = Cps.parseFreq($('ce-tx').value);
  if (shift === 'off') tx = 0;
  else if (tx <= 0) {
    const off = Cps.parseFreq($('ce-off').value) || 0;
    tx = shift === '1' ? rx + off : shift === '-1' ? rx - off : rx;
  }
  const name = $('ce-name').value.trim();
  const touchedExt = +$('ce-mod').value !== old.mod || +$('ce-step').value !== old.step || +$('ce-sql').value !== old.squelch;
  return {
    ...old, rx, tx, name,
    rxTone: +$('ce-rt').value,
    txTone: +$('ce-tt').value,
    lowPower: $('ce-power').value === '1',
    narrow: $('ce-bw').value === '1',
    scan: !$('ce-scan').checked,
    pttId: +$('ce-ptt').value,
    mod: +$('ce-mod').value,
    step: +$('ce-step').value,
    squelch: +$('ce-sql').value,
    hasExt: old.hasExt || touchedExt,
  };
}

function saveEditor() {
  const ch = readEditor();
  if (ch.rx <= 0) return paneMsg(t('Give a receive frequency, as MHz with a dot: 145.500.'), 'bad', 'ce-msg');
  const v = Cps.validateChannel(ch, txLock);
  if (v.errors.length) return paneMsg(v.errors.map(tr).join(' '), 'bad', 'ce-msg');
  const zoneOn = [...document.querySelectorAll('#ce-zones input[data-zone]')]
    .map(cb => [+cb.dataset.zone, cb.checked]);
  edit(() => {
    Cps.setChannel(state.cp, state.cur, ch);
    for (const [z, on] of zoneOn) Cps.setZoneMember(state.cp, z, state.cur, on);
  });
  paneMsg(v.warnings.length ? v.warnings.map(tr).join(' ') : t('Saved.'), v.warnings.length ? 'warn' : 'good', 'ce-msg');
}

function deleteSelected() {
  const slots = selectedSlots();
  if (state.cur >= 0 && !slots.includes(state.cur)) slots.push(state.cur);
  if (!slots.length) return paneMsg(t('Pick a channel first.'), 'bad');
  if (!confirm(isZh() ? `确认删除 ${slots.length} 个信道吗？` : `Delete ${slots.length} channel(s)?`)) return;
  edit(() => slots.forEach(s => Cps.clearChannel(state.cp, s)));
  state.sel.clear();
  state.cur = -1;
  changed();
  paneMsg(tr(`${slots.length} channel(s) deleted.`), 'good');
}

function moveOne(dir) {
  const slot = currentSlot();
  if (slot < 0) return paneMsg(t('Pick one channel first.'), 'bad');
  const to = slot + dir;
  if (to < 0 || to >= Cps.CHANNEL_COUNT) return;
  edit(() => swapSlots(slot, to));
  state.cur = to;
  state.sel.clear();
  state.sel.add(to);
  changed();
}

function swapSlots(a, b) {
  const x = Cps.channelAt(state.cp, a).slice(), y = Cps.channelAt(state.cp, b).slice();
  state.cp.channels.set(y, a * Cps.CHANNEL_SIZE);
  state.cp.channels.set(x, b * Cps.CHANNEL_SIZE);
  const nx = state.cp.names.slice(a * 8, a * 8 + 8), ny = state.cp.names.slice(b * 8, b * 8 + 8);
  state.cp.names.set(ny, a * 8); state.cp.names.set(nx, b * 8);
  Cps.remapZones(state.cp, [[a, b], [b, a]]);            // the zones of each go with it
}

function moveToNumber() {
  const slot = currentSlot();
  if (slot < 0) return paneMsg(t('Pick one channel first.'), 'bad');
  const n = prompt(isZh() ? '将此信道移动到哪个槽位（1 至 999）？' : 'Move this channel to which number, 1 to 999?', String(slot + 1));
  if (n === null) return;
  const to = parseInt(n, 10) - 1;
  if (!Number.isFinite(to) || to < 0 || to >= Cps.CHANNEL_COUNT) return paneMsg(t('That is not a channel number.'), 'bad');
  if (to === slot) return;
  edit(() => swapSlots(slot, to));
  state.cur = to;
  state.sel.clear();
  state.sel.add(to);
  changed();
  paneMsg(isZh()
    ? `已移至 ${to + 1}${Cps.getChannel(state.cp, slot) ? `（原信道已互换至 ${slot + 1}）` : ''}。`
    : `Moved to ${to + 1}${Cps.getChannel(state.cp, slot) ? ' (the channel that was there is now at ' + (slot + 1) + ')' : ''}.`, 'good');
}

/* ---------------------------------------------------------------------------------------------------- zones */

// One edit of the zone table: the list is read, changed and written back, so the CRC is always the table's own.
function zonesEdit(fn) {
  snapshot();
  const list = Cps.zonesOf(state.cp);
  fn(list);
  Cps.setZones(state.cp, list);
  changed();
}

function buildZonesPane() {
  const z = isZh();
  $('cps-zones').innerHTML = `
    <p class="small">${z ? '区域功能需要较新固件支持；若对讲机暂不支持，请先在“应用”页更新系统。该表与 MM9PDY 固件格式兼容。' : "Zones need a radio with firmware that has them: update the system on the Apps page if this one has none. The table is in the same layout as MM9PDY's firmware, so both firmwares read the same zones."}</p>
    <p id="z-damaged" class="note" hidden>${z ? '当前副本中的区域表校验未通过，对讲机会忽略它。任意修改都会写入新表。' : 'The zone table in this copy does not check out, so the radio would ignore it. Any change here writes a new table.'}</p>
    <div class="actions">
      <button id="z-add" type="button">${z ? '新增区域' : 'Add zone'}</button>
      <span id="z-count" class="small"></span>
    </div>
    <p id="cps-pane-msg-zone" class="msg" aria-live="polite"></p>
    <div class="cps-zones">
      <div><ul id="z-list" class="cps-zlist"></ul></div>
      <div id="z-editor" class="cps-editor" hidden></div>
    </div>`;
  $('z-add').addEventListener('click', addZone);
  $('z-list').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const i = +b.dataset.z;
    if (b.dataset.a === 'open') { state.zoneSel = state.zoneSel === i ? -1 : i; render(); }
    else if (b.dataset.a === 'up') moveZone(i, -1);
    else if (b.dataset.a === 'down') moveZone(i, 1);
    else if (b.dataset.a === 'del') deleteZone(i);
  });
}

function addZone() {
  const zones = Cps.zonesOf(state.cp);
  if (zones.length >= Cps.ZONE_MAX) {
    return paneMsg(isZh() ? `最多支持 ${Cps.ZONE_MAX} 个区域。` : `The table holds ${Cps.ZONE_MAX} zones.`, 'bad', 'cps-pane-msg-zone');
  }
  let n = zones.length + 1, name = `ZONE ${n}`;
  while (zones.some(z => z.name === name)) { n++; name = `ZONE ${n}`; }
  zonesEdit(list => { list.push({ name, members: [] }); state.zoneSel = list.length - 1; });
  paneMsg(tr(`Added ${name}. Tick the channels it holds.`), 'good', 'cps-pane-msg-zone');
}

function moveZone(i, dir) {
  const zones = Cps.zonesOf(state.cp), to = i + dir;
  if (to < 0 || to >= zones.length) return;
  zonesEdit(list => { [list[i], list[to]] = [list[to], list[i]]; state.zoneSel = to; });
}

function deleteZone(i) {
  const z = Cps.zonesOf(state.cp)[i];
  if (!z) return;
  if (!confirm(isZh() ? `确认删除区域 ${z.name} 吗？信道本身不会被删除。` : `Delete the zone ${z.name}? The channels stay where they are.`)) return;
  zonesEdit(list => { list.splice(i, 1); state.zoneSel = -1; });
  paneMsg(tr(`Deleted ${z.name}.`), 'good', 'cps-pane-msg-zone');
}

function renameZone() {
  const i = state.zoneSel, name = $('z-name').value.trim();
  const problem = Cps.zoneNameProblem(name);
  if (problem) return paneMsg(isZh() ? `名称无效：${tr(problem)}。` : 'That name will not do: ' + problem + '.', 'bad', 'z-msg');
  const z = Cps.zonesOf(state.cp)[i];
  if (!z) return;
  if (z.name === name) return paneMsg(t('The name is already that.'), '', 'z-msg');
  zonesEdit(list => { list[i].name = name; });
  paneMsg(t('Renamed.'), 'good', 'z-msg');
}

// The filled channels the zone editor lists, after its search box.
function zoneChannelRows() {
  const q = state.zq.trim().toLowerCase();
  const out = [];
  for (let s = 0; s < Cps.CHANNEL_COUNT && out.length < ROW_LIMIT; s++) {
    const ch = Cps.getChannel(state.cp, s);
    if (!ch) continue;
    if (q && !(ch.name.toLowerCase().includes(q) || Cps.freqText(ch.rx).includes(q) || String(s + 1) === q)) continue;
    out.push({ slot: s, ch });
  }
  return out;
}

function toggleZoneMember(slot) {
  const i = state.zoneSel;
  const z = Cps.zonesOf(state.cp)[i];
  if (!z) return;
  const on = !z.members.includes(slot);
  edit(() => Cps.setZoneMember(state.cp, i, slot, on));
}

// Add or remove every channel the search box shows, in one write of the table.
function zoneShown(on) {
  const i = state.zoneSel;
  if (!Cps.zonesOf(state.cp)[i]) return;
  const slots = zoneChannelRows().map(r => r.slot);
  if (!slots.length) return paneMsg(t('No channel is shown.'), 'bad', 'z-msg');
  edit(() => {
    const list = Cps.zonesOf(state.cp), members = new Set(list[i].members);
    for (const s of slots) { if (on) members.add(s); else members.delete(s); }
    list[i] = { ...list[i], members: [...members] };
    Cps.setZones(state.cp, list);
  });
  paneMsg(isZh() ? `已${on ? '添加' : '移除'} ${slots.length} 个信道。` : `${slots.length} channel(s) ${on ? 'added' : 'removed'}.`, 'good', 'z-msg');
}

function renderZones() {
  if (!$('z-list')) return;
  const { zones, damaged } = Cps.decodeZones(state.cp.zones);
  $('z-count').textContent = isZh() ? `${zones.length} / ${Cps.ZONE_MAX} 个区域` : `${zones.length} of ${Cps.ZONE_MAX} zones`;
  $('z-add').disabled = zones.length >= Cps.ZONE_MAX;
  $('z-damaged').hidden = !damaged;
  if (state.zoneSel >= zones.length) state.zoneSel = -1;
  const list = $('z-list');
  list.textContent = '';
  if (!zones.length) list.append(el('li', 'small', isZh() ? '当前副本无区域。' : 'No zones in this copy.'));
  zones.forEach((z, i) => {
    const li = el('li', 'cps-zrow' + (i === state.zoneSel ? ' on' : ''));
    const open = el('button', 'z-open');
    open.type = 'button';
    open.dataset.a = 'open';
    open.dataset.z = i;
    open.setAttribute('aria-pressed', i === state.zoneSel ? 'true' : 'false');
    open.append(el('span', 'z-name', z.name));
    open.append(el('span', 'z-n', isZh() ? `${z.members.length} 个信道` : `${z.members.length} channel${z.members.length === 1 ? '' : 's'}`));
    const acts = el('div', 'z-acts');
    const mk = (a, text, off) => {
      const b = el('button', '', text);
      b.type = 'button';
      b.dataset.a = a;
      b.dataset.z = i;
      b.disabled = off;
      b.setAttribute('aria-label', isZh() ? `${text}区域 ${z.name}` : `${text} the zone ${z.name}`);
      return b;
    };
    acts.append(mk('up', isZh() ? '上移' : 'Up', i === 0), mk('down', isZh() ? '下移' : 'Down', i === zones.length - 1), mk('del', t('Delete'), false));
    li.append(open, acts);
    if (!z.members.length) {
      li.append(el('p', 'small z-empty', isZh() ? '空区域：对讲机不会列出无信道的区域。' : 'No channels: the radio does not offer a zone with none.'));
    }
    list.append(li);
  });
  renderZoneEditor(zones);
}

function renderZoneEditor(zones) {
  const box = $('z-editor');
  if (!box) return;
  const i = state.zoneSel, z = zones[i];
  if (!z) { box.hidden = true; box.dataset.z = ''; return; }
  box.hidden = false;
  if (box.dataset.z !== String(i)) {
    box.dataset.z = String(i);
    const zh = isZh();
    box.innerHTML = `
      <div class="cps-edit-head"><h3 id="z-head">${zh ? '区域' : 'Zone'}</h3><button id="z-close" type="button">${zh ? '关闭' : 'Close'}</button></div>
      <div class="cps-grid">
        <label class="cps-field"><span>${zh ? '名称 (12)' : 'Name (12)'}</span><input id="z-name" maxlength="12" spellcheck="false"></label>
      </div>
      <div class="actions"><button id="z-rename" type="button" class="primary">${zh ? '重命名' : 'Rename'}</button></div>
      <label class="cps-field"><span>${zh ? '查找信道' : 'Find a channel'}</span>
        <input id="z-q" type="search" placeholder="${zh ? '名称、信道号或频率' : 'Name, number or frequency'}"></label>
      <div class="actions">
        <button id="z-addall" type="button">${zh ? '添加筛选结果' : 'Add shown'}</button>
        <button id="z-remall" type="button">${zh ? '移除筛选结果' : 'Remove shown'}</button>
      </div>
      <p id="z-in" class="small"></p>
      <ul id="z-channels" class="cps-list cps-zch"></ul>
      <p id="z-msg" class="msg" aria-live="polite"></p>`;
    const rename = () => renameZone();
    $('z-close').addEventListener('click', () => {
      state.zoneSel = -1; box.dataset.z = ''; box.hidden = true; render();
    });
    $('z-rename').addEventListener('click', rename);
    $('z-name').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); rename(); } });
    $('z-q').addEventListener('input', () => { state.zq = $('z-q').value; renderZones(); });
    $('z-addall').addEventListener('click', () => zoneShown(true));
    $('z-remall').addEventListener('click', () => zoneShown(false));
    $('z-channels').addEventListener('change', e => {
      const cb = e.target.closest('input.cps-cb');
      if (cb) toggleZoneMember(+cb.dataset.slot);
    });
    $('z-channels').addEventListener('click', e => {
      const b = e.target.closest('button.cps-open');
      if (b) toggleZoneMember(+b.dataset.slot);
    });
    $('z-q').value = state.zq;
  }
  $('z-head').textContent = isZh() ? `区域 ${i + 1}` : `Zone ${i + 1}`;
  $('z-name').value = z.name;
  const rows = zoneChannelRows(), inz = new Set(z.members), ul = $('z-channels');
  ul.textContent = '';
  for (const { slot, ch } of rows) {
    const li = el('li', 'cps-row');
    const wrap = el('label', 'cps-cbwrap');
    const cb = el('input', 'cps-cb');
    cb.type = 'checkbox';
    cb.dataset.slot = slot;
    cb.checked = inz.has(slot);
    cb.setAttribute('aria-label', isZh() ? `将信道 ${slot + 1} 加入此区域` : `Channel ${slot + 1} in this zone`);
    wrap.append(cb);
    const b = el('button', 'cps-open');
    b.type = 'button';
    b.dataset.slot = slot;
    b.append(el('span', 'cps-n', String(slot + 1)), el('span', 'cps-nm', ch.name || t('(no name)')),
      el('span', 'cps-fq', Cps.freqText(ch.rx)));
    li.append(wrap, b);
    ul.append(li);
  }
  if (!rows.length) ul.append(el('li', 'small', isZh() ? '无匹配信道。' : 'No channel matches.'));
  $('z-in').textContent = (isZh() ? `此区域包含 ${z.members.length} 个信道。` : `${z.members.length} channel(s) in this zone.`)
    + (rows.length >= ROW_LIMIT ? (isZh() ? ` 仅显示前 ${ROW_LIMIT} 条，请缩小搜索范围。` : ` Only the first ${ROW_LIMIT} are listed: narrow the search.`) : '');
}

// Add or remove the selection in a zone, from the channel list's bulk bar.
function zoneSelection(on) {
  const z = +$('cb-zone').value;
  const zones = Cps.zonesOf(state.cp);
  if (!zones[z]) return paneMsg(t('Add a zone first, on the Zones tab.'), 'bad', 'cb-msg');
  const slots = selectedSlots().filter(s => Cps.getChannel(state.cp, s));
  if (!slots.length) return paneMsg(t('Pick a channel that is there.'), 'bad', 'cb-msg');
  edit(() => {
    const list = Cps.zonesOf(state.cp), members = new Set(list[z].members);
    for (const s of slots) { if (on) members.add(s); else members.delete(s); }
    list[z] = { ...list[z], members: [...members] };
    Cps.setZones(state.cp, list);
  });
  paneMsg(isZh() ? `已将 ${slots.length} 个信道${on ? '加入' : '移出'} ${zones[z].name}。` : `${slots.length} channel(s) ${on ? 'added to' : 'removed from'} ${zones[z].name}.`, 'good', 'cb-msg');
}

function renderBulk() {
  const box = $('cps-bulk');
  if (!box) return;
  const slots = selectedSlots();
  if (!slots.length) {
    box.hidden = true;
    box.innerHTML = '';
    delete box.dataset.built;
    return;
  }
  box.hidden = false;
  if (!box.dataset.built) {
    box.dataset.built = '1';
    const zh = isZh();
    box.innerHTML = `
      <h3 class="sub-h">${zh ? '已选' : 'Selected'}</h3>
      <div class="cps-grid">
        <label class="cps-field"><span>${zh ? '功率' : 'Power'}</span><select id="cb-power">
          <option value="">${zh ? '保持不变' : 'Keep'}</option><option value="0">${zh ? '高' : 'High'}</option><option value="1">${zh ? '低' : 'Low'}</option></select></label>
        <label class="cps-field"><span>${zh ? '带宽' : 'Bandwidth'}</span><select id="cb-bw">
          <option value="">${zh ? '保持不变' : 'Keep'}</option><option value="0">${zh ? '宽带' : 'Wide'}</option><option value="1">${zh ? '窄带' : 'Narrow'}</option></select></label>
        <label class="cps-field"><span>${zh ? '接收亚音' : 'Receive tone'}</span><select id="cb-rt"></select></label>
        <label class="cps-field"><span>${zh ? '发射亚音' : 'Transmit tone'}</span><select id="cb-tt"></select></label>
        <label class="cps-field"><span>${zh ? '扫描' : 'Scan'}</span><select id="cb-scan">
          <option value="">${zh ? '保持不变' : 'Keep'}</option><option value="1">${zh ? '参与扫描' : 'In the scan'}</option><option value="0">${zh ? '跳过扫描' : 'Not in the scan'}</option></select></label>
        <label class="cps-field"><span>${zh ? '步进' : 'Step'}</span><select id="cb-step"></select></label>
        <label class="cps-field"><span>${zh ? '区域' : 'Zone'}</span><select id="cb-zone"></select></label>
      </div>
      <div class="actions">
        <button id="cb-apply" type="button" class="primary">${zh ? '应用' : 'Apply'}</button>
        <button id="cb-zadd" type="button">${zh ? '加入区域' : 'Add to zone'}</button>
        <button id="cb-zrem" type="button">${zh ? '移出区域' : 'Remove from zone'}</button>
        <button id="cb-sortf" type="button">${zh ? '按频率排序' : 'Sort frequency'}</button>
        <button id="cb-sortn" type="button">${zh ? '按名称排序' : 'Sort name'}</button>
        <button id="cb-del" type="button">${zh ? '删除' : 'Delete'}</button>
        <button id="cb-clear" type="button">${zh ? '取消选择' : 'Clear'}</button>
      </div>
      <p id="cb-msg" class="msg" aria-live="polite"></p>`;
    for (const sel of ['cb-rt', 'cb-tt', 'cb-step']) $(sel).append(new Option(zh ? '保持不变' : 'Keep', ''));
    for (const o of Cps.toneOptions()) { const lbl = trCpsOption(o.label); $('cb-rt').append(new Option(lbl, o.value)); $('cb-tt').append(new Option(lbl, o.value)); }
    Cps.STEPS.forEach((s, i) => $('cb-step').append(new Option((s / 100).toFixed(2) + ' kHz', i)));
    $('cb-apply').addEventListener('click', () => {
      const power = $('cb-power').value, bw = $('cb-bw').value, rt = $('cb-rt').value, tt = $('cb-tt').value;
      const scan = $('cb-scan').value, step = $('cb-step').value;
      const list = selectedSlots();
      edit(() => {
        for (const slot of list) {
          const ch = Cps.getChannel(state.cp, slot);
          if (!ch) continue;
          if (power !== '') ch.lowPower = power === '1';
          if (bw !== '') ch.narrow = bw === '1';
          if (rt !== '') ch.rxTone = +rt;
          if (tt !== '') ch.txTone = +tt;
          if (scan !== '') ch.scan = scan === '1';
          if (step !== '') { ch.step = +step; ch.hasExt = true; }
          Cps.setChannel(state.cp, slot, ch);
        }
      });
      paneMsg(tr(`${list.length} channel(s) changed.`), 'good', 'cb-msg');
    });
    $('cb-sortf').addEventListener('click', () => {
      const list = selectedSlots();
      edit(() => Cps.sortSlots(state.cp, list, 'freq'));
      paneMsg(t('Sorted by frequency.'), 'good', 'cb-msg');
    });
    $('cb-sortn').addEventListener('click', () => {
      const list = selectedSlots();
      edit(() => Cps.sortSlots(state.cp, list, 'name'));
      paneMsg(t('Sorted by name.'), 'good', 'cb-msg');
    });
    $('cb-zadd').addEventListener('click', () => zoneSelection(true));
    $('cb-zrem').addEventListener('click', () => zoneSelection(false));
    $('cb-del').addEventListener('click', deleteSelected);
    $('cb-clear').addEventListener('click', () => { state.sel.clear(); render(); });
  }
  const zsel = $('cb-zone');
  if (zsel) {
    const zones = Cps.zonesOf(state.cp), keep = zsel.value;
    zsel.textContent = '';
    if (!zones.length) zsel.append(new Option(isZh() ? '无区域' : 'No zones', ''));
    zones.forEach((z, i) => zsel.append(new Option(z.name || (isZh() ? `区域 ${i + 1}` : `Zone ${i + 1}`), String(i))));
    if ([...zsel.options].some(o => o.value === keep)) zsel.value = keep;
    $('cb-zadd').disabled = $('cb-zrem').disabled = !zones.length;
  }
  box.querySelector('h3').textContent = isZh() ? `已选 ${slots.length} 项` : `${slots.length} selected`;
}

function renderSettings() {
  const form = $('cps-set');
  if (!form) return;
  for (const def of Cps.SETTINGS) {
    const ctl = form.querySelector(`[data-off="${def.off}"]`);
    if (!ctl) continue;
    if (def.kind === 'number') ctl.value = state.cp.settings[def.off];
    else {
      const v = state.cp.settings[def.off];
      if (v < def.options.length) {
        ctl.value = v;
        ctl.querySelector('option[value="keep"]')?.remove();
      } else {
        if (!ctl.querySelector('option[value="keep"]')) ctl.prepend(new Option(tr(`Unknown (${v})`), 'keep'));
        ctl.value = 'keep';
      }
    }
  }
}

function renderDtmf() {
  if (!$('dt-id')) return;
  const a = Cps.decodeAni(state.cp.dtmf);
  $('dt-id').value = a.id;
  $('dt-pttup').checked = a.pttUp;
  $('dt-pttdown').checked = a.pttDown;
  $('dt-code').value = a.codeTime;
  $('dt-gap').value = a.gapTime;
  $('dt-sep').value = a.separator;
  $('dt-group').value = a.group;
  $('dt-up').value = a.up;
  $('dt-down').value = a.down;
}

function renderVfo() {
  if (!$('vfo-A-freq')) return;
  for (const [side, off] of [['A', 0], ['B', 32]]) {
    const v = Cps.decodeVfo(state.cp.vfo.subarray(off, off + 32));
    $(`vfo-${side}-freq`).value = v ? Cps.freqText(v.freq) : '';
    $(`vfo-${side}-shift`).value = String(v ? v.shift : 0);
    $(`vfo-${side}-off`).value = v && v.offset ? Cps.freqText(v.offset) : '';
    $(`vfo-${side}-rt`).value = v ? v.rxTone : 0;
    $(`vfo-${side}-tt`).value = v ? v.txTone : 0;
    $(`vfo-${side}-power`).value = String(v ? v.power : 0);
    $(`vfo-${side}-bw`).value = v && v.narrow ? '1' : '0';
    $(`vfo-${side}-step`).value = String(v ? v.step : 4);
    $(`vfo-${side}-sql`).value = String(v ? v.squelch : 0xFF);
  }
}

function renderFile() {
  if (!$('f-where')) return;
  const where = t(state.fromRadio ? 'This copy was read from a radio'
    : state.base ? 'This copy came from a file' : 'This copy is a draft this browser kept');
  const n = Cps.channelList(state.cp).length;
  $('f-where').textContent = (isZh() ? `${where}，共 ${n} 个信道。` : `${where}, ${n} channel(s).`) +
    (dirty() ? t(' It has changes the radio or the file does not.') : '') +
    (state.restoredAt ? (isZh() ? ` 保存于 ${new Date(state.restoredAt).toLocaleString()}。` : ` Kept from ${new Date(state.restoredAt).toLocaleString()}.`) : '');
}

/* ------------------------------------------------------------------------------------------------ the cable */

// The page owns the one connection (remote.js). The CPS borrows the cable's raw bytes for a read or a write, and
// remote.js takes them back after it, also after an error or a cancel. No port is opened or closed here.
let port = null;

export function usePort(p) { port = p; renderBar(); }
export function linkChanged() { renderBar(); }

// The radio's TX lock and region, read with the codeplug. The last one read is kept, so that files edited with no
// radio attached are checked against it too.
const LOCK_KEY = 'cps-txlock';
let txLock = null;
try { txLock = JSON.parse(localStorage.getItem(LOCK_KEY)); } catch { /* */ }

async function readLock(raw) {
  txLock = await Cps.readTxLock(raw);
  try { localStorage.setItem(LOCK_KEY, JSON.stringify(txLock)); } catch { /* */ }
}

function linkState() { return port ? port.state() : 'none'; }
function flash(t) { msg(t); }

async function readFresh(link) {
  flash(t('Reading…'));
  $('cps-prog').hidden = false;
  $('cps-prog').value = 0;
  return Cps.readCodeplug(link, { progress: p => { $('cps-prog').value = p; } });
}

function resetSession() {
  state.sel.clear();
  state.anchor = -1;
  state.cur = -1;
  hideEditor();
}

async function readRadio() {
  if (state.busy) return;
  if (linkState() === 'none') return msg(t('Connect at the top.'), 'bad');
  state.busy = true;
  renderBar();
  let raw = null;
  try {
    raw = await port.borrow();
    const fresh = await readFresh(raw);
    await readLock(raw);
    // Read means what is on the radio now. Edits that were not written are only kept if the person says so.
    const draft = state.cp && Cps.channelList(state.cp).length && !Cps.sameCodeplug(state.cp, state.base || fresh);
    const keep = draft && !confirm(isZh()
      ? '您有尚未写入对讲机的修改。是否用对讲机当前数据替换？\n\n点击“确定”将替换；点击“取消”将保留修改并在写入前与对讲机对比。'
      : 'You have changes that are not on the radio. Replace them with what the radio has?\n\n' +
        'OK replaces them. Cancel keeps them, and they are compared with the radio before a write.');
    state.base = Cps.cloneCodeplug(fresh);
    if (!keep) state.cp = fresh;
    state.ready = true;
    state.fromRadio = true;
    resetSession();
    state.undo.length = state.redo.length = 0;
    changed();
    flash(isZh() ? `已读取 ${Cps.channelList(fresh).length} 个信道，未写入任何数据。` : `Read ${Cps.channelList(fresh).length} channel(s). Nothing was written.`, 'good');
  } catch (e) {
    msg(tr(e.message), 'bad');
  } finally {
    if (raw) { try { await Cps.end(raw); } catch { /* */ } }
    await port?.release();
    state.busy = false;
    $('cps-prog').hidden = true;
    renderBar();
  }
}

function formatSummary(s) {
  if (!isZh()) return Cps.summaryText(s);
  const parts = [`新增 ${s.added} 个信道`, `修改 ${s.changed} 个`, `删除 ${s.removed} 个`];
  if (s.zones) parts.push(`修改 ${s.zones} 个区域`);
  if (s.settings) parts.push(`修改 ${s.settings} 字节设置`);
  if (s.vfo) parts.push('VFO 已变更');
  if (s.dtmf) parts.push('DTMF 或 ANI 已变更');
  return `${parts.join('，')}。共写入 ${s.blocks} 个数据块。`;
}
async function writeRadio() {
  if (state.busy) return;
  if (!state.ready) return msg(t('Read the radio or open a file first.'), 'bad');
  if (linkState() === 'none') return msg(t('Connect at the top.'), 'bad');
  state.busy = true;
  renderBar();
  let raw = null;
  try {
    raw = await port.borrow();
    // Safety rule 1: a read taken here, then what would change, then the question.
    const fresh = await readFresh(raw);
    const changes = Cps.changedBlocks(fresh, state.cp);
    const summary = Cps.changeSummary(fresh, state.cp);
    await readLock(raw);
    state.base = Cps.cloneCodeplug(fresh);
    render();
    if (!changes.length) {
      flash(t('The radio already has this. Nothing written.'), 'good');
      return;
    }
    const had = Cps.channelList(fresh).length;
    if (!confirm(isZh()
      ? `确认写入对讲机？\n\n${formatSummary(summary)}\n\n对讲机当前有 ${had} 个信道。仅发送有差异的数据块，区域表会整体写入，并逐块回读校验。`
      : `Write to the radio?\n\n${Cps.summaryText(summary)}\n\nThe radio has ${had} channel(s) now. ` +
        'Only the blocks that differ are sent, the zone table as a whole, and each one is read back.')) {
      flash(t('Nothing written. The read above is the copy to compare with.'), '');
      return;
    }
    if ($('cps-backup').checked) {
      download(`uv5r-mini-before-${stamp()}.json`, JSON.stringify(Cps.toBackup(fresh, 'before the CPS wrote'), null, 1));
    }
    flash(t('Writing…'));
    working.begin(t('Saving to the radio'), t('Writing the channels and settings that changed.'));
    $('cps-prog').hidden = false;
    await Cps.writeChanges(raw, changes, {
      progress: p => { $('cps-prog').value = p; working.progress(p, 1); },
      log: txt => { flash(txt); working.line(txt); },
    });
    $('cps-prog').hidden = true;
    state.base = Cps.cloneCodeplug(state.cp);
    state.fromRadio = true;
    saveWork();
    render();
    const doneMsg = isZh() ? `已写入 ${changes.length} 个数据块，逐块回读校验一致。` : `Written: ${changes.length} block(s), each read back the same.`;
    flash(doneMsg, 'good');
    working.end(doneMsg, 'good');
  } catch (e) {
    flash(tr(e.message), 'bad');
    working.end(tr('Not done: ' + e.message), 'bad');
  } finally {
    if (raw) { try { await Cps.end(raw); } catch { /* */ } }
    await port?.release();
    state.busy = false;
    $('cps-prog').hidden = true;
    renderBar();
  }
}

/* ---------------------------------------------------------------------------------------------------- files */

function openCodeplug(cp, name) {
  state.cp = cp;
  state.base = Cps.cloneCodeplug(cp);
  state.ready = true;
  state.fromRadio = false;
  state.restoredAt = 0;
  resetSession();
  state.undo.length = state.redo.length = 0;
  changed();
  flash(tr(`Opened ${name}: ${Cps.channelList(cp).length} channel(s).`));
}

function printList() {
  let box = $('cps-print');
  if (!box) {
    box = el('div');
    box.id = 'cps-print';
    document.body.append(box);
  }
  const z = isZh();
  const rows = Cps.channelList(state.cp).map(({ slot, ch }) => `<tr><td>${slot + 1}</td><td>${esc(ch.name)}</td>` +
    `<td>${Cps.freqText(ch.rx)}</td><td>${ch.tx ? Cps.freqText(ch.tx) : t('RX only')}</td>` +
    `<td>${ch.rxTone ? esc(Cps.toneText(ch.rxTone)) : ''}</td>` +
    `<td>${ch.txTone ? esc(Cps.toneText(ch.txTone)) : ''}</td>` +
    `<td>${ch.narrow ? (z ? '窄' : 'N') : (z ? '宽' : 'W')}</td><td>${ch.lowPower ? (z ? '低' : 'L') : (z ? '高' : 'H')}</td><td>${ch.scan ? '' : (z ? '否' : 'no')}</td></tr>`);
  box.innerHTML = `<h1>${z ? '信道列表' : 'Channels'}</h1><p>${z ? `共 ${rows.length} 个信道。` : `${rows.length} channel(s).`}</p>
    <table><thead><tr><th>#</th><th>${z ? '名称' : 'Name'}</th><th>${z ? '接收' : 'Receive'}</th><th>${z ? '发射' : 'Transmit'}</th><th>${z ? '收亚音' : 'RX tone'}</th><th>${z ? '发亚音' : 'TX tone'}</th>
    <th>${z ? '带宽' : 'BW'}</th><th>${z ? '功率' : 'Pwr'}</th><th>${z ? '扫描' : 'Scan'}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
  window.print();
}

/* --------------------------------------------------------------------------------------------- the outside */

export function shown(on) {
  if (!on) { state.visible = false; return; }
  state.visible = true;
  render();
}

export function busy() { return state.busy; }

// keyboard: undo and redo on a desktop, and Escape closes the channel editor
document.addEventListener('keydown', e => {
  if (!$('p-tools') || $('p-tools').hidden) return;
  const t = e.target;
  const typing = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
  if (e.key === 'Escape' && state.cur >= 0 && !typing) {
    closeEditor();
    return;
  }
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
  }
});

window.addEventListener('beforeunload', e => {
  if (state.cp && state.base && dirty()) {
    e.preventDefault();
    e.returnValue = t('You have channel changes that are not written to the radio.');
    return e.returnValue;
  }
});

// start
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();

function start() {
  if (!document.getElementById('p-tools')) return;
  const restored = restoreWork();
  build();
  if (restored && state.restoredAt) {
    flash(isZh()
      ? `已保留 ${new Date(state.restoredAt).toLocaleString()} 的修改。请读取对讲机或打开文件以进行对比。`
      : `Kept the changes from ${new Date(state.restoredAt).toLocaleString()}. Read the radio or open a file to compare them.`);
  } else if (!restored) {
    flash(t('Connect at the top to read the radio, or open a file.'));
  }
  render();
}
