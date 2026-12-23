// Lightweight, zero-dependency, Node-safe Web UI localization runtime (en / zh-CN).
import { ZH } from './i18n-zh.js';

const STORE = 'uv5r-web-lang';

function normalizeLang(value) {
  if (!value) return '';
  const s = String(value).trim().toLowerCase();
  if (s === 'zh' || s === 'zh-cn' || s === 'zh-hans' || s.startsWith('zh-')) return 'zh-CN';
  if (s === 'en' || s.startsWith('en-')) return 'en';
  return '';
}

function detectLang() {
  if (typeof location !== 'undefined') {
    try {
      const q = normalizeLang(new URLSearchParams(location.search).get('lang'));
      if (q) return q;
    } catch { /* ignore */ }
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = normalizeLang(localStorage.getItem(STORE));
      if (saved) return saved;
    } catch { /* private window */ }
  }
  if (typeof navigator !== 'undefined') {
    const nav = normalizeLang(navigator.language || (navigator.languages && navigator.languages[0]) || '');
    if (nav === 'zh-CN') return 'zh-CN';
  }
  return 'en';
}

let lang = detectLang();
const listeners = new Set();
const origText = new WeakMap();
const origHtml = new WeakMap();
const origAttr = new WeakMap();
let origTitle = null;
let initialized = false;
let zhToEnSetting = null;

function settingReverseMap() {
  if (!zhToEnSetting) {
    zhToEnSetting = new Map();
    for (const [en, zh] of Object.entries(ZH.settings)) zhToEnSetting.set(zh, en);
  }
  return zhToEnSetting;
}

export function getLang() { return lang; }
export function isZh() { return lang === 'zh-CN'; }

export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function fmt(tpl, vars) {
  if (!vars) return tpl;
  return String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export function t(en, vars) {
  const s = isZh() ? (Object.prototype.hasOwnProperty.call(ZH.text, en) ? ZH.text[en] : en) : en;
  return vars ? fmt(s, vars) : s;
}

export function tr(text) {
  if (!isZh() || text == null || text === '') return text;
  const s = String(text);
  if (Object.prototype.hasOwnProperty.call(ZH.text, s)) return ZH.text[s];
  for (const [re, rep] of ZH.patterns) {
    if (re.test(s)) return typeof rep === 'function' ? s.replace(re, rep) : s.replace(re, rep);
  }
  return s;
}

export function trCat(cat) {
  return isZh() ? (ZH.cats[cat] || cat) : cat;
}

export function trApp(a) {
  if (!a) return a;
  if (!isZh()) return a;
  const z = (a.sw && ZH.apps[a.sw]) || (a.name && ZH.apps[a.name]) || null;
  return {
    ...a,
    title: z?.title || a.title,
    text: z?.text || tr(a.text),
    catLabel: trCat(a.cat),
    warn: a.warn ? tr(a.warn) : a.warn,
  };
}

export function trFeatName(sw, fallback) {
  return isZh() ? (ZH.featNames[sw] || fallback) : fallback;
}

export function trFeatGroup(group) {
  return isZh() ? (ZH.featGroups[group] || group) : group;
}

export function trFeatHelp(sw, fallback) {
  return isZh() ? (ZH.featHelps[sw] || fallback) : fallback;
}

export function trFeatVal(sw, key, fallback) {
  return isZh() ? (ZH.featVals[sw]?.[String(key)] || fallback) : fallback;
}

export function trSettingName(name, fallback) {
  return isZh() ? (ZH.settings[name] || fallback) : fallback;
}

export function trSettingHelp(name, fallback) {
  const enName = Object.prototype.hasOwnProperty.call(ZH.settings, name) ? name : (settingReverseMap().get(name) || name);
  return isZh() ? (ZH.settingHelps[enName] || fallback) : fallback;
}

export function trSettingSection(name, fallback) {
  return isZh() ? (ZH.settingSections[name] || fallback) : fallback;
}

export function trCpsSetting(name) {
  return isZh() ? (ZH.cpsSettings[name] || name) : name;
}

export function trCpsOption(opt) {
  return isZh() ? (ZH.cpsOptions[opt] || opt) : opt;
}

export function trCpsPreset(preset) {
  if (!isZh()) return { name: preset.name, note: preset.note };
  return ZH.cpsPresets[preset.id] || { name: preset.name, note: preset.note };
}

export function trExample(key, fallback) {
  return isZh() ? (ZH.examples[key] || fallback) : fallback;
}

const ATTR_SPECS = [
  ['data-i18n-placeholder', 'placeholder'],
  ['data-i18n-aria', 'aria-label'],
  ['data-i18n-title', 'title'],
];

function cacheAttr(el, attr) {
  let map = origAttr.get(el);
  if (!map) {
    map = new Map();
    origAttr.set(el, map);
  }
  if (!map.has(attr)) map.set(attr, el.getAttribute(attr) ?? '');
  return map.get(attr);
}

function updateToggleButtons() {
  if (typeof document === 'undefined') return;
  for (const b of document.querySelectorAll('.lang-btn')) {
    if (b.classList.contains('lang-btn-menu')) {
      b.textContent = isZh() ? 'Language: English' : '语言：简体中文';
    } else {
      b.textContent = isZh() ? 'EN' : '中文';
    }
    b.setAttribute('aria-label', isZh() ? 'Switch to English' : '切换到中文');
  }
}

export function applyDom(root) {
  if (typeof document === 'undefined') return;
  const scope = root || document;
  document.documentElement.lang = lang;

  if (scope === document) {
    if (origTitle === null) origTitle = document.title;
    document.title = isZh() ? (ZH.text[origTitle] || origTitle) : origTitle;
  }

  for (const el of scope.querySelectorAll('[data-i18n]')) {
    if (!origText.has(el)) origText.set(el, el.textContent);
    const key = el.getAttribute('data-i18n');
    const orig = origText.get(el);
    el.textContent = isZh() ? (Object.prototype.hasOwnProperty.call(ZH.dom, key) ? ZH.dom[key] : orig) : orig;
  }

  for (const el of scope.querySelectorAll('[data-i18n-html]')) {
    if (!origHtml.has(el)) origHtml.set(el, el.innerHTML);
    const key = el.getAttribute('data-i18n-html');
    const orig = origHtml.get(el);
    el.innerHTML = isZh() ? (Object.prototype.hasOwnProperty.call(ZH.domHtml, key) ? ZH.domHtml[key] : orig) : orig;
  }

  for (const [dataAttr, targetAttr] of ATTR_SPECS) {
    for (const el of scope.querySelectorAll(`[${dataAttr}]`)) {
      const orig = cacheAttr(el, targetAttr);
      const key = el.getAttribute(dataAttr);
      const next = isZh()
        ? (Object.prototype.hasOwnProperty.call(ZH.dom, key) ? ZH.dom[key]
          : Object.prototype.hasOwnProperty.call(ZH.text, orig) ? ZH.text[orig] : orig)
        : orig;
      el.setAttribute(targetAttr, next);
    }
  }

  updateToggleButtons();
}

export function setLang(next) {
  lang = normalizeLang(next) === 'zh-CN' ? 'zh-CN' : 'en';
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(STORE, lang); } catch { /* private window */ }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    applyDom(document);
  }
  for (const fn of listeners) {
    try { fn(lang); } catch (e) { console.error(e); }
  }
}

export function toggleLang() {
  setLang(isZh() ? 'en' : 'zh-CN');
}

function makeToggleBtn(cls) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.addEventListener('click', toggleLang);
  return b;
}

export function initI18n() {
  if (typeof document === 'undefined') return;
  if (initialized) {
    applyDom(document);
    return;
  }
  initialized = true;

  const nav = document.querySelector('.site-nav');
  if (nav && !nav.querySelector('.lang-btn')) {
    nav.append(makeToggleBtn('lang-btn'));
  }

  const connBar = document.querySelector('.conn-bar');
  const bOne = document.getElementById('b-one');
  if (connBar && !connBar.querySelector('.lang-btn')) {
    const b = makeToggleBtn('lang-btn lang-btn-sm');
    if (bOne && bOne.parentElement === connBar) connBar.insertBefore(b, bOne);
    else connBar.append(b);
  }

  const moreSheet = document.getElementById('more-sheet');
  if (moreSheet && !moreSheet.querySelector('.lang-btn-menu')) {
    moreSheet.append(makeToggleBtn('lang-btn lang-btn-menu'));
  }

  applyDom(document);
}
