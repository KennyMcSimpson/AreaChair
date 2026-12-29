import { renderSafeMarkdown } from './markdown.js';
import * as i18n from './i18n.js';

const { normalizeLang, translate, translateVerdict, translateEnum, translateDimension } = i18n;

const SVG_NS = 'http://www.w3.org/2000/svg';

const FALLBACK_API_PRESETS = Object.freeze([
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'], envKey: 'DEEPSEEK_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
  { id: 'qwen', name: 'Qwen', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', defaultModel: 'qwen-plus', models: ['qwen-plus', 'qwen-max', 'qwen3-235b-a22b'], envKey: 'DASHSCOPE_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
  { id: 'kimi', name: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', defaultModel: 'kimi-k2-0711-preview', models: ['kimi-k2-0711-preview', 'moonshot-v1-128k'], envKey: 'MOONSHOT_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
  { id: 'zhipu', name: 'GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', defaultModel: 'glm-4-plus', models: ['glm-4-plus', 'glm-4.5'], envKey: 'ZHIPU_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
  { id: 'siliconflow', name: 'SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', defaultModel: 'deepseek-ai/DeepSeek-V3', models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'], envKey: 'SILICONFLOW_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
  { id: 'minimax', name: 'MiniMax', baseUrl: 'https://api.minimax.chat/v1', defaultModel: 'MiniMax-M1', models: ['MiniMax-M1', 'MiniMax-Text-01'], envKey: 'MINIMAX_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
  { id: 'doubao', name: 'Doubao', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', defaultModel: 'doubao-1-5-pro-256k', models: ['doubao-1-5-pro-256k'], envKey: 'ARK_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'anthropic/claude-sonnet-4.6', models: ['anthropic/claude-sonnet-4.6', 'openai/gpt-4.1-mini', 'deepseek/deepseek-chat'], envKey: 'OPENROUTER_API_KEY', hasEnvKey: false, kind: 'openrouter' },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4.1-mini', models: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'], envKey: 'OPENAI_API_KEY', hasEnvKey: false, kind: 'openai' },
  { id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-sonnet-4.6', models: ['claude-sonnet-4.6', 'claude-opus-4.6'], envKey: 'ANTHROPIC_API_KEY', hasEnvKey: false, kind: 'anthropic' },
  { id: 'gemini', name: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.5-pro'], envKey: 'GEMINI_API_KEY', hasEnvKey: false, kind: 'gemini' },
  { id: 'ollama', name: 'Ollama Local', baseUrl: 'http://127.0.0.1:11434', defaultModel: 'qwen2.5:14b', models: [], envKey: null, hasEnvKey: false, kind: 'ollama', local: true },
  { id: 'custom', name: 'Custom OpenAI-Compatible', baseUrl: '', defaultModel: '', models: [], envKey: 'CUSTOM_OPENAI_API_KEY', hasEnvKey: false, kind: 'openai-compatible' },
]);

const DEFAULT_SEAT_SLOTS = Object.freeze([
  { id: 'empirical-skeptic', label: 'Empirical Skeptic' },
  { id: 'methods-rigor', label: 'Methods Rigor' },
  { id: 'senior-area-veteran', label: 'Area Veteran' },
  { id: 'domain-specialist', label: 'Domain Specialist' },
  { id: 'systems-artifact', label: 'Systems & Artifact' },
]);

const state = {
  lang: 'en',
  theme: 'light',
  token: null,
  activeTab: 'start',
  rtMode: 'chat',
  scoreViewMode: 'denoised',
  engineTab: 'none',
  hostPacketAutoCopied: false,
  hostPacketSuspicious: false,
  selectedCliModel: null,
  selectedPresetId: 'deepseek',
  apiModel: 'deepseek-chat',
  apiBaseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  customCliPaths: {},
  seatModels: {},
  localAgents: [],
  ollamaModels: [],
  apiPresets: [...FALLBACK_API_PRESETS],
  venues: [],
  venueSearchQuery: '',
  methodsData: null,
  methodsTierFilter: '',
  methodsQuery: '',
  revFilter: 'all',
  checkedRevisionIds: new Set(),
  rebuttalGlobalDraft: '',
  rebuttalDraftsBySeat: {},
  currentManuscript: null,
  currentVenueMatches: null,
  currentReport: null,
  preflightForCurrentPaper: false,
  reviewForCurrentPaper: false,
  currentDiff: null,
  currentHostPacket: null,
  currentHostSessionId: null,
  hostImportBusy: false,
  sseState: 'connecting',
  isBusy: false,
};

function t(key, vars) {
  return translate(state.lang, key, vars);
}

function tv(code) {
  return translateVerdict(state.lang, code);
}

function te(code) {
  return translateEnum(state.lang, code);
}

function tDim(dimKey) {
  return translateDimension(state.lang, dimKey);
}

function localizeTier0(f) {
  if (typeof i18n.localizeTier0Finding !== 'function') {
    return { title: '', message: f?.message || '', remediation: f?.remediation || '' };
  }
  const res = i18n.localizeTier0Finding(state.lang, f);
  if (typeof res === 'string') {
    return { title: '', message: res || f?.message || '', remediation: f?.remediation || '' };
  }
  if (res && typeof res === 'object') {
    return {
      title: res.title || res.label || '',
      message: res.message || f?.message || '',
      remediation: res.remediation || res.fix || f?.remediation || '',
    };
  }
  return { title: '', message: f?.message || '', remediation: f?.remediation || '' };
}

function localizeDeAi(f) {
  const fallbackGuidance = f?.rewriteGuidance || t('preflight.deaiGenericGuidanceFallback');
  if (typeof i18n.localizeDeAiSignal !== 'function') {
    return {
      name: f?.signalName || '',
      why: f?.whyReviewersNotice || '',
      how: fallbackGuidance,
    };
  }
  const res = i18n.localizeDeAiSignal(state.lang, f);
  if (res && typeof res === 'object') {
    return {
      name: res.name || res.signalName || f?.signalName || '',
      why: res.why || res.whyReviewersNotice || f?.whyReviewersNotice || '',
      how: res.how || res.rewriteGuidance || res.guidance || fallbackGuidance,
    };
  }
  return {
    name: f?.signalName || '',
    why: f?.whyReviewersNotice || '',
    how: fallbackGuidance,
  };
}

function localizeMethod(m) {
  const fallbackRating = m?.academic_integrity_rating ? tv(m.academic_integrity_rating) : '';
  if (typeof i18n.localizeDeAiMethod !== 'function') {
    return {
      name: m?.name || '',
      mechanism: m?.mechanism || '',
      impact: m?.human_reviewer_impact || '',
      verdict: m?.why_it_works_or_fails || '',
      integrityLabel: fallbackRating,
    };
  }
  const res = i18n.localizeDeAiMethod(state.lang, m);
  if (res && typeof res === 'object') {
    return {
      name: res.name || m?.name || '',
      mechanism: res.mechanism || m?.mechanism || '',
      impact: res.impact || res.human_reviewer_impact || m?.human_reviewer_impact || '',
      verdict: res.verdict || res.why_it_works_or_fails || m?.why_it_works_or_fails || '',
      integrityLabel: res.integrityLabel || fallbackRating,
    };
  }
  return {
    name: m?.name || '',
    mechanism: m?.mechanism || '',
    impact: m?.human_reviewer_impact || '',
    verdict: m?.why_it_works_or_fails || '',
    integrityLabel: fallbackRating,
  };
}

function localizeStory(kind, rawText, extra) {
  if (typeof i18n.localizeStoryText !== 'function') {
    return rawText || '';
  }
  const res = i18n.localizeStoryText(state.lang, kind, rawText, extra);
  return (typeof res === 'string' && res.trim()) ? res : (rawText || '');
}

function getSeatLabel(seatId, fallbackTitle) {
  if (seatId) {
    const localized = t(`seats.${seatId}`);
    if (localized && !localized.startsWith('seats.')) return localized;
  }
  return fallbackTitle || seatId || 'Reviewer';
}

function getSeatMonogram(seatId, roleTitle) {
  const map = {
    'empirical-skeptic': 'ES',
    'methods-rigor': 'MR',
    'senior-area-veteran': 'SV',
    'domain-specialist': 'DS',
    'systems-artifact': 'SA',
    'area-chair': 'AC',
  };
  if (map[seatId]) return map[seatId];
  const words = String(roleTitle || seatId || 'RV').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return String(words[0] || 'RV').slice(0, 2).toUpperCase();
}

function parseAnchorLabel(ratingVal, venueSpec) {
  const spec = venueSpec?.reviewForm?.primaryRating;
  if (!spec || ratingVal === undefined || ratingVal === null) return '';
  const targetStr = String(ratingVal).trim();
  const anchors = Array.isArray(spec.anchors) ? spec.anchors : [];
  for (const a of anchors) {
    const m = /^([^:]+):\s*(.+)$/.exec(String(a || '').trim());
    if (m && m[1].trim() === targetStr) {
      return m[2].trim();
    }
  }
  return '';
}

function describeRatingBand(ratingVal, venueSpec) {
  const spec = venueSpec?.reviewForm?.primaryRating;
  if (!spec || ratingVal === undefined || ratingVal === null) return '';
  const rawAnchor = parseAnchorLabel(ratingVal, venueSpec);
  const low = rawAnchor.toLowerCase();
  if (state.lang === 'zh-CN') {
    if (low.includes('strong accept') || low.includes('award')) return t('review.ratingBandStrongAccept');
    if (low.includes('marginally above') || low.includes('weak accept') || low.includes('borderline accept')) return t('review.ratingBandWeakAccept');
    if (low.includes('marginally below') || low.includes('weak reject') || low.includes('borderline reject')) return t('review.ratingBandWeakReject');
    if (low.includes('strong reject')) return t('review.ratingBandStrongReject');
    if (low.includes('clear accept') || low.includes('accept')) return t('review.ratingBandAccept');
    if (low.includes('reject')) return t('review.ratingBandReject');
    if (low.includes('borderline')) return t('review.ratingBandBorderline');
  }
  return rawAnchor ? rawAnchor.split(',')[0].slice(0, 32) : '';
}

function formatNativeRating(ratingVal, venueSpec, fallbackGateScore) {
  const spec = venueSpec?.reviewForm?.primaryRating;
  const scale = Array.isArray(spec?.scale) ? spec.scale : [];
  const acceptThreshold = spec?.acceptThreshold;
  if (ratingVal !== undefined && ratingVal !== null && scale.length > 0) {
    const isNumeric = scale.every((x) => typeof x === 'number');
    const maxScale = isNumeric ? Math.max(...scale) : scale[0];
    const valueText = isNumeric ? `${ratingVal} / ${maxScale}` : String(ratingVal);
    const labelText = describeRatingBand(ratingVal, venueSpec);
    let toneClass = 'or-rating-warn';
    if (isNumeric && Number.isFinite(Number(acceptThreshold))) {
      const rNum = Number(ratingVal);
      const tNum = Number(acceptThreshold);
      toneClass = rNum >= tNum ? 'or-rating-good' : (rNum >= tNum - 1 ? 'or-rating-warn' : 'or-rating-bad');
    } else if (Number.isFinite(Number(fallbackGateScore))) {
      toneClass = Number(fallbackGateScore) >= 1 ? 'or-rating-good' : (Number(fallbackGateScore) === -1 ? 'or-rating-warn' : 'or-rating-bad');
    }
    return { valueText, labelText, toneClass, fullText: labelText ? `${valueText} · ${labelText}` : valueText };
  }
  const g = Number(fallbackGateScore);
  const toneClass = g >= 1 ? 'or-rating-good' : (g === -1 ? 'or-rating-warn' : 'or-rating-bad');
  return { valueText: fmtSigned(g), labelText: '', toneClass, fullText: fmtSigned(g) };
}

function classifyFindingRoute(finding) {
  const explicit = String(finding?.route || '').trim();
  if (explicit === 'author-required' || explicit === 'valid-fixable' || explicit === 'storytelling-upgrade' || explicit === 'deai-calibration') {
    return explicit;
  }
  const cat = String(finding?.category || '').toLowerCase();
  const txt = `${finding?.summary || ''} ${finding?.remediation || ''}`.toLowerCase();
  if (cat === 'baseline' || cat === 'ablation') return 'author-required';
  if (/\b(experiment|ablation|baseline|seed|leakage|proof|theorem|hardware|workload|user study|adaptive attack|retrain|re-run)\b/.test(txt)) {
    return 'author-required';
  }
  return 'valid-fixable';
}

function formatDiffCap(raw) {
  return String(raw || '')
    .replace(/\b(body_only|all_inclusive|no_strict_limit)\b/g, (m) => te(m));
}

function updateManualImportLinkVisibility() {
  const wrap = document.getElementById('start-manual-import-wrap');
  const card = document.getElementById('single-agent-handoff');
  if (!wrap) return;
  const show = state.engineTab === 'none' && (!card || card.classList.contains('is-hidden'));
  wrap.classList.toggle('is-hidden', !show);
}

function getStudioDisplayUrl() {
  return state.currentHostPacket?.studioBaseUrl || window.location.origin || 'http://127.0.0.1';
}

function renderHostPacketHint() {
  const hint = document.getElementById('host-packet-hint');
  if (!hint || !state.currentHostPacket) return;
  const covPct = state.currentHostPacket.coverage?.mainBodyCoveragePct ?? 100;
  if (state.hostPacketSuspicious) {
    hint.className = 'txt-bad';
    hint.textContent = t('start.noneHostWarnHint', { cov: covPct });
  } else if (state.hostPacketAutoCopied) {
    hint.className = 'txt-good';
    hint.textContent = t('start.handoffStep1Copied');
  } else {
    hint.className = 'txt-warn';
    hint.textContent = t('start.handoffStep1CopyFallback');
  }
}

function clearHostPacketBox(hideCard = true) {
  state.currentHostPacket = null;
  state.currentHostSessionId = null;
  state.hostPacketAutoCopied = false;
  state.hostPacketSuspicious = false;
  const box = document.getElementById('host-packet-box');
  const out = document.getElementById('host-packet-output');
  const hint = document.getElementById('host-packet-hint');
  const card = document.getElementById('single-agent-handoff');
  if (box) box.classList.add('is-hidden');
  if (out) out.value = '';
  if (hint) hint.textContent = '';
  if (hideCard && card) card.classList.add('is-hidden');
  updateManualImportLinkVisibility();
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function createBarSvg(value, max = 100, tone = 'accent', tall = false) {
  const pct = Math.max(0, Math.min(100, Math.round(((Number(value) || 0) / Math.max(1, max)) * 100)));
  const colorMap = {
    good: '#1f6f43',
    warn: '#9a5b13',
    bad: '#9b1c1c',
    accent: '#8c1b13',
    info: '#1b5e9c',
  };
  const h = tall ? 11 : 7;
  const r = tall ? 3 : 2;
  const svg = svgEl('svg', {
    class: tall ? 'bar-svg-tall' : 'bar-svg',
    viewBox: `0 0 100 ${h}`,
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: 100, height: h, rx: r, fill: 'currentColor', opacity: '0.12' }));
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: pct, height: h, rx: r, fill: colorMap[tone] || colorMap.accent }));
  return svg;
}

function createComparisonSvg(manuscriptVal, preVal, postVal, maxScale) {
  const maxV = Math.max(maxScale || 1, Number(manuscriptVal) || 0, Number(preVal) || 0, Number(postVal) || 0, 0.001) * 1.15;
  const toX = (v) => Math.max(2, Math.min(98, Math.round(((Number(v) || 0) / maxV) * 100)));
  const msX = toX(manuscriptVal);
  const preX = toX(preVal);
  const postX = Number.isFinite(Number(postVal)) ? toX(postVal) : null;

  const svg = svgEl('svg', {
    class: 'bar-svg-tall',
    viewBox: '0 0 100 16',
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('rect', { x: 0, y: 4, width: 100, height: 8, rx: 2, fill: 'currentColor', opacity: '0.12' }));
  svg.appendChild(svgEl('rect', { x: 0, y: 4, width: msX, height: 8, rx: 2, fill: '#1b5e9c', opacity: '0.88' }));
  svg.appendChild(svgEl('rect', { x: preX - 1, y: 1, width: 2.2, height: 14, rx: 0.8, fill: '#1f6f43' }));
  if (postX !== null) {
    svg.appendChild(svgEl('rect', { x: postX - 0.8, y: 2, width: 1.8, height: 12, rx: 0.6, fill: '#9a5b13' }));
  }
  return svg;
}

function fmtSigned(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 'n/a';
  return v > 0 ? `+${v}` : String(v);
}

function fmtSignedFixed(n, digits = 2) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 'n/a';
  const s = v.toFixed(digits);
  return v > 0 ? `+${s}` : s;
}

function fmtProbPct(prob, digits = 1) {
  const v = Number(prob);
  if (!Number.isFinite(v)) return 'n/a';
  const pct = v >= 0 && v <= 1.0001 ? v * 100 : v;
  return `${pct.toFixed(digits)}%`;
}

function verdictToneClass(verdict) {
  const v = String(verdict || '').toUpperCase();
  if ([
    'ACCEPT', 'PASS', 'PASSED', 'LOW', 'STRONG', 'STRONG_FIT', 'CHAMPION_READY',
    'EVIDENCED', 'IN_BAND', 'WITHIN_BAND', 'NORMAL', 'RESOLVED', 'CLEAR',
    'TIER_A_PROVEN_SUBSTANTIVE', 'ETHICAL_BEST_PRACTICE', 'HEALTHY',
    'COMPETITIVE', 'WINNABLE', 'HIGH_WINNABLE', 'ORAL', 'SPOTLIGHT', 'POSTER',
    'ORAL_SPOTLIGHT_CONTENDER', 'POSTER_COMPETITIVE', 'OPTIMAL',
  ].includes(v)) {
    return 'pill-good';
  }
  if ([
    'MINOR_REVISION', 'WARN', 'WARNING', 'MODERATE', 'MODERATE_FIT', 'PARTIAL',
    'SOLID_NEEDS_SHARPENING', 'INFO', 'WEAK', 'PARTIALLY_ADDRESSED',
    'TIER_B_USEFUL_TACTICAL', 'PERMITTED_WITH_DISCLOSURE', 'ACCEPTABLE_WITH_CAVEATS',
    'UNDETERMINED', 'HIGH_VARIANCE', 'LOW_VARIANCE', 'ABOVE_BAND', 'BELOW_BAND', 'ELEVATED',
    'STANDARD', 'ADEQUATE', 'BORDERLINE', 'BORDERLINE_RISK', 'MODERATE_WINNABLE',
    'NOT_APPLICABLE', 'LONG', 'TOO_SHORT',
  ].includes(v)) {
    return 'pill-warn';
  }
  return 'pill-bad';
}

function showToast(message, kind = 'accent') {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const node = el('div', `toast toast-${kind}`, message);
  region.appendChild(node);
  setTimeout(() => node.remove(), 4200);
}

function scrubAndExtractToken() {
  const rawHash = window.location.hash || '';
  const match = /(?:^#|&)token=([a-fA-F0-9]{16,128})(?:&|$)/.exec(rawHash);
  if (match && match[1]) {
    state.token = match[1];
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    } catch {
      // Ignore history restriction
    }
  }
}

async function apiGet(url) {
  const res = await fetch(url, { method: 'GET', credentials: 'same-origin' });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

async function apiPost(url, payload, expectText = false) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) {
    headers['X-AreaChair-Token'] = state.token;
  }
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(payload || {}),
  });
  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      errMsg = errJson?.error || errMsg;
    } catch {
      // Keep status text
    }
    throw new Error(errMsg);
  }
  return expectText ? res.text() : res.json();
}

function initPreferences() {
  let queryLang = null;
  try {
    const params = new URLSearchParams(window.location.search || '');
    const raw = params.get('lang');
    if (raw && raw.trim()) queryLang = normalizeLang(raw);
  } catch {
    queryLang = null;
  }

  let savedLang = null;
  let savedTheme = null;
  try {
    savedLang = window.localStorage.getItem('areachair-lang');
    savedTheme = window.localStorage.getItem('areachair-theme');
  } catch {
    savedLang = null;
    savedTheme = null;
  }
  state.lang = queryLang || (savedLang ? normalizeLang(savedLang) : 'en');
  const defaultTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  state.theme = savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : defaultTheme;
  applyTheme(state.theme);
  applyLanguage(state.lang, false);
}

function applyTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.textContent = state.theme === 'dark' ? t('header.themeToLight') : t('header.themeToDark');
    btn.setAttribute('aria-label', t('header.themeAria'));
  }
  try {
    window.localStorage.setItem('areachair-theme', state.theme);
  } catch {
    // Ignore storage error
  }
}

function applyStaticI18n() {
  document.documentElement.lang = state.lang;
  document.title = t('meta.pageTitle');

  for (const node of document.querySelectorAll('[data-i18n]')) {
    const key = node.getAttribute('data-i18n');
    if (key) node.textContent = t(key);
  }
  for (const node of document.querySelectorAll('[data-i18n-placeholder]')) {
    const key = node.getAttribute('data-i18n-placeholder');
    if (key) node.setAttribute('placeholder', t(key));
  }

  const langBtn = document.getElementById('lang-toggle');
  if (langBtn) langBtn.setAttribute('aria-label', t('header.langAria'));

  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.textContent = state.theme === 'dark' ? t('header.themeToLight') : t('header.themeToDark');
    themeBtn.setAttribute('aria-label', t('header.themeAria'));
  }

  const exportBtn = document.getElementById('export-menu-btn');
  if (exportBtn) exportBtn.setAttribute('aria-label', t('header.exportAria'));

  const brandBtn = document.getElementById('brand-home-btn');
  if (brandBtn) brandBtn.setAttribute('aria-label', t('meta.brandName'));

  const guideBtn = document.getElementById('guide-open-btn');
  if (guideBtn) guideBtn.setAttribute('aria-label', t('header.guideAria'));

  const closeBtn = document.getElementById('settings-close-btn');
  if (closeBtn) closeBtn.setAttribute('aria-label', t('inspector.close'));

  const guideCloseBtn = document.getElementById('guide-close-btn');
  if (guideCloseBtn) guideCloseBtn.setAttribute('aria-label', t('inspector.close'));

  const dropzoneEl = document.getElementById('dropzone');
  if (dropzoneEl) dropzoneEl.setAttribute('aria-label', t('start.dropAria'));

  document.querySelector('.nav-steps')?.setAttribute('aria-label', t('aria.navSteps'));
  document.querySelector('.segmented-tabs')?.setAttribute('aria-label', t('aria.engineMode'));
  document.querySelector('.quick-mode-bar')?.setAttribute('aria-label', t('aria.engineMode'));
}

function applyLanguage(lang, persist = true) {
  state.lang = normalizeLang(lang);
  if (persist) {
    try {
      window.localStorage.setItem('areachair-lang', state.lang);
    } catch {
      // Ignore storage error
    }
  }
  applyStaticI18n();
  refreshAllDynamicViews();
}

function hasPreflight(report) {
  return Boolean(report && (report.tier0 || report.deai));
}

function hasFullReview(report) {
  return Boolean(report && (report.mathGate || (Array.isArray(report.r1BlindBallots) && report.r1BlindBallots.length > 0)));
}

function updateContextTopbars() {
  const title = state.currentManuscript?.title
    || state.currentReport?.manuscript?.title
    || state.currentManuscript?.rootFile
    || t('topbar.untitledPaper');
  const sel = document.getElementById('venue-select');
  const venueId = sel?.value || state.currentReport?.venue?.id || '';
  const venueObj = state.venues.find((v) => v.id === venueId);
  const venueName = venueObj?.name || state.currentReport?.venue?.name || (venueId ? venueId.toUpperCase() : 'ICLR');

  for (const node of document.querySelectorAll('[data-context-paper]')) {
    node.textContent = title;
    node.title = title;
  }
  for (const node of document.querySelectorAll('[data-context-venue]')) {
    node.textContent = venueName;
  }

  const hasRev = hasFullReview(state.currentReport);
  const hasPf = hasPreflight(state.currentReport);
  document.getElementById('story-back-review-btn')?.classList.toggle('is-hidden', !hasRev);
  document.getElementById('retarget-back-review-btn')?.classList.toggle('is-hidden', !hasRev);
  document.getElementById('review-to-preflight-btn')?.classList.toggle('is-hidden', !hasPf);
  document.getElementById('revise-to-preflight-btn')?.classList.toggle('is-hidden', !hasPf);
}

function renderExistingReviewLink() {
  const wrap = document.getElementById('start-existing-review-wrap');
  if (!wrap) return;
  const showPf = Boolean(state.preflightForCurrentPaper && hasPreflight(state.currentReport));
  const showRev = Boolean(state.reviewForCurrentPaper && hasFullReview(state.currentReport));
  document.getElementById('start-shortcut-preflight')?.classList.toggle('is-hidden', !showPf);
  document.getElementById('start-shortcut-sep-1')?.classList.toggle('is-hidden', !(showPf && showRev));
  document.getElementById('start-shortcut-review')?.classList.toggle('is-hidden', !showRev);
  document.getElementById('start-shortcut-sep-2')?.classList.toggle('is-hidden', !showRev);
  document.getElementById('start-shortcut-revise')?.classList.toggle('is-hidden', !showRev);
  wrap.classList.toggle('is-hidden', !(showPf || showRev));
}

function refreshAllDynamicViews() {
  updateEngineStatusUi();
  updatePrimaryCtaLabel();
  renderLoadedPaperBar();
  if (state.venues.length > 0) populateVenueSelects(true);
  renderVenueSuggestions();
  renderSelectedVenuePreview();
  renderLocalAgentsUi();
  renderApiPresetsUi();
  renderSseStatusTag();
  renderHostPacketHint();
  updateManualImportLinkVisibility();
  updateContextTopbars();
  renderExistingReviewLink();
  if (state.methodsData) renderMethodsTable(state.methodsData);
  if (state.currentReport) {
    renderPreflightTab(state.currentReport);
    renderReviewTab(state.currentReport);
    renderRevisionChecklist();
    renderStoryCoachPanel(state.currentReport.storyAudit);
    renderRebuttalThreads(state.currentReport, state.currentReport.rebuttalSimulation || null);
    renderRebuttalResults(state.currentReport.rebuttalSimulation || null);
  } else {
    renderRevisionChecklist();
    renderStoryCoachPanel(null);
    renderRebuttalThreads(null, null);
    renderExportPlaceholderIfEmpty();
  }
  if (state.currentDiff) renderDiffResult(state.currentDiff);
}

function syncBodyModalLock() {
  const settingsHidden = document.getElementById('settings-modal')?.classList.contains('is-hidden') ?? true;
  const guideHidden = document.getElementById('guide-modal')?.classList.contains('is-hidden') ?? true;
  document.body.classList.toggle('modal-open', !(settingsHidden && guideHidden));
}

function openSettingsModal(targetEngineTab = null) {
  const modal = document.getElementById('settings-modal');
  if (!modal) return;
  closeExportMenu();
  closeGuideModal();
  if (targetEngineTab) switchEngineTab(targetEngineTab, true);
  modal.classList.remove('is-hidden');
  syncBodyModalLock();
  document.getElementById('settings-close-btn')?.focus();
}

function closeSettingsModal() {
  const modal = document.getElementById('settings-modal');
  if (!modal) return;
  modal.classList.add('is-hidden');
  syncBodyModalLock();
  updateEngineStatusUi();
}

function openGuideModal() {
  const modal = document.getElementById('guide-modal');
  if (!modal) return;
  closeExportMenu();
  closeSettingsModal();
  modal.classList.remove('is-hidden');
  syncBodyModalLock();
  document.getElementById('guide-close-btn')?.focus();
}

function closeGuideModal() {
  const modal = document.getElementById('guide-modal');
  if (!modal) return;
  modal.classList.add('is-hidden');
  syncBodyModalLock();
}

function closeExportMenu() {
  const pop = document.getElementById('export-popover');
  const btn = document.getElementById('export-menu-btn');
  if (pop) pop.classList.add('is-hidden');
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

function toggleExportMenu() {
  const pop = document.getElementById('export-popover');
  const btn = document.getElementById('export-menu-btn');
  if (!pop || !btn) return;
  const hidden = pop.classList.toggle('is-hidden');
  btn.setAttribute('aria-expanded', String(!hidden));
  if (!hidden) {
    refreshExportPreviews();
  }
}

function switchTab(tabId) {
  const allowed = ['start', 'preflight', 'review', 'revise', 'story', 'retarget'];
  const next = allowed.includes(tabId) ? tabId : 'start';
  state.activeTab = next;
  closeExportMenu();
  const navHighlight = (next === 'preflight' || next === 'review' || next === 'revise') ? 'start' : next;
  for (const btn of document.querySelectorAll('.nav-btn')) {
    const active = btn.dataset.tab === navHighlight;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.classList.toggle('is-active', panel.id === `panel-${next}`);
  }
  updateContextTopbars();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function switchRtMode(mode) {
  state.rtMode = ['chat', 'arena', 'log'].includes(mode) ? mode : 'chat';
  for (const btn of document.querySelectorAll('.rt-mode-btn')) {
    const active = btn.dataset.rtMode === state.rtMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  document.getElementById('rt-view-chat')?.classList.toggle('is-hidden', state.rtMode !== 'chat');
  document.getElementById('rt-view-arena')?.classList.toggle('is-hidden', state.rtMode !== 'arena');
  document.getElementById('rt-view-log')?.classList.toggle('is-hidden', state.rtMode !== 'log');
}

function switchEngineTab(tabId, persist = true) {
  state.engineTab = ['cli', 'api', 'none'].includes(tabId) ? tabId : 'none';
  if (persist) {
    try {
      window.localStorage.setItem('areachair-engine-tab', state.engineTab);
    } catch {
      // Ignore storage error
    }
  }
  for (const btn of document.querySelectorAll('.seg-btn')) {
    const active = btn.dataset.engineTab === state.engineTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const btn of document.querySelectorAll('[data-quick-engine]')) {
    const active = btn.dataset.quickEngine === state.engineTab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const id of ['cli', 'api', 'none']) {
    document.getElementById(`engine-panel-${id}`)?.classList.toggle('is-hidden', id !== state.engineTab);
  }
  const handoffCard = document.getElementById('single-agent-handoff');
  if (handoffCard) {
    if (state.engineTab !== 'none') {
      handoffCard.classList.add('is-hidden');
    } else if (state.currentHostPacket) {
      handoffCard.classList.remove('is-hidden');
    }
  }
  updateManualImportLinkVisibility();
  updateEngineStatusUi();
  updatePrimaryCtaLabel();
}

function getActiveEngineDescriptor() {
  if (state.engineTab === 'cli') {
    if (state.selectedCliModel) {
      if (state.selectedCliModel.startsWith('ollama/')) {
        return {
          modeLabel: `${t('header.modeOllama')}`,
          tagText: state.selectedCliModel,
          dotTone: 'good',
          model: state.selectedCliModel,
        };
      }
      const agentId = state.selectedCliModel.replace(/^cli\//, '');
      const ag = state.localAgents.find((a) => a.id === agentId);
      return {
        modeLabel: ag ? ag.label : t('header.modeCli'),
        tagText: ag ? ag.label : state.selectedCliModel,
        dotTone: ag?.available ? 'good' : 'warn',
        model: state.selectedCliModel,
      };
    }
    return {
      modeLabel: t('header.modeCli'),
      tagText: t('start.cliStatusMissing'),
      dotTone: 'warn',
      model: 'mock/deterministic',
    };
  }

  if (state.engineTab === 'api') {
    const preset = state.apiPresets.find((p) => p.id === state.selectedPresetId);
    const label = preset?.id === 'custom'
      ? t('start.apiCustomName')
      : (preset?.label || preset?.name || t('header.modeApi'));
    const rawModel = (state.apiModel || preset?.defaultModel || '').trim();
    const fullModel = buildApiModelSpec(preset, rawModel);
    const hasKey = !preset?.envKey || Boolean(state.apiKey.trim()) || Boolean(preset?.hasEnvKey);
    return {
      modeLabel: preset?.id === 'ollama' ? label : `${label} API`,
      tagText: rawModel || label,
      dotTone: hasKey ? 'good' : 'warn',
      model: fullModel,
    };
  }

  return {
    modeLabel: t('header.modeHost'),
    tagText: t('header.modeHost'),
    dotTone: 'info',
    model: 'host/packet',
  };
}

function buildApiModelSpec(preset, modelInput) {
  const cleanModel = String(modelInput || '').trim();
  if (!preset) return cleanModel || 'openai/gpt-4.1-mini';
  const id = preset.id || 'openai';
  if (cleanModel.startsWith(`${id}/`)) return cleanModel;
  return `${id}/${cleanModel || preset.defaultModel || 'default'}`;
}

function renderStartEngineSummary() {
  const sumEl = document.getElementById('start-engine-summary');
  const dotEl = document.getElementById('start-engine-dot');
  const configBtn = document.getElementById('start-mode-config-btn');
  const cliCountEl = document.getElementById('quick-cli-count');
  const readyCliCount = (state.localAgents || []).filter((a) => (
    (a.kind === 'ollama-http' || a.id === 'ollama')
      ? state.ollamaModels.length > 0
      : Boolean(a.available)
  )).length;

  if (cliCountEl) {
    if (readyCliCount > 0) {
      cliCountEl.textContent = String(readyCliCount);
      cliCountEl.classList.remove('is-hidden');
    } else {
      cliCountEl.textContent = '';
      cliCountEl.classList.add('is-hidden');
    }
  }

  if (!sumEl) return;
  const desc = getActiveEngineDescriptor();
  let tone = desc.dotTone;

  if (state.engineTab === 'none') {
    tone = 'info';
    sumEl.textContent = t('start.modeHintSingle');
    configBtn?.classList.add('is-hidden');
  } else if (state.engineTab === 'cli') {
    if (readyCliCount > 0) {
      tone = 'good';
      sumEl.textContent = t('start.modeHintCliReady', { count: readyCliCount, active: desc.modeLabel });
    } else {
      tone = 'warn';
      sumEl.textContent = t('start.modeHintCliMissing');
    }
    if (configBtn) {
      configBtn.textContent = t('start.configCliLink');
      configBtn.classList.remove('is-hidden');
    }
  } else {
    if (desc.dotTone === 'good') {
      tone = 'good';
      sumEl.textContent = t('start.modeHintApiReady', { model: desc.tagText });
    } else {
      tone = 'warn';
      sumEl.textContent = t('start.modeHintApiMissing', { model: desc.tagText });
    }
    if (configBtn) {
      configBtn.textContent = t('start.configApiLink');
      configBtn.classList.remove('is-hidden');
    }
  }

  if (dotEl) {
    dotEl.className = `status-dot${tone === 'good' ? '' : ` is-${tone}`}`;
  }
}

function updateEngineStatusUi() {
  const desc = getActiveEngineDescriptor();
  const labelEl = document.getElementById('engine-status-label');
  const dotEl = document.getElementById('engine-status-dot');
  const tagEl = document.getElementById('engine-active-tag');

  if (labelEl) labelEl.textContent = desc.modeLabel;
  if (tagEl) tagEl.textContent = desc.tagText;
  if (dotEl) {
    dotEl.className = `status-dot${desc.dotTone === 'good' ? '' : ` is-${desc.dotTone}`}`;
  }
  renderStartEngineSummary();
}

function updatePrimaryCtaLabel() {
  const btn = document.getElementById('run-primary-btn');
  if (!btn) return;
  if (state.isBusy) {
    btn.textContent = t('start.ctaWorking');
    return;
  }
  btn.textContent = state.engineTab === 'none'
    ? t('start.ctaPrimaryHost')
    : t('start.ctaPrimaryReview');
}

function setBusy(busy) {
  state.isBusy = busy;
  const primary = document.getElementById('run-primary-btn');
  const secondary = document.getElementById('run-check-btn');
  if (primary) primary.disabled = busy;
  if (secondary) secondary.disabled = busy;
  updatePrimaryCtaLabel();
}

function renderSseStatusTag() {
  const tag = document.getElementById('sse-state-tag');
  const syncBadge = document.getElementById('host-sync-badge');
  const syncPill = document.getElementById('host-sync-pill');
  const syncDot = document.getElementById('host-sync-dot');
  const text = state.sseState === 'live'
    ? t('header.streamLive')
    : state.sseState === 'reconnecting'
      ? t('header.streamReconnecting')
      : t('header.streamOffline');
  if (tag) tag.textContent = text;
  if (syncBadge) {
    if (state.sseState === 'live') {
      syncBadge.textContent = t('start.handoffLiveWaitUrl', { url: getStudioDisplayUrl() });
    } else {
      syncBadge.textContent = text;
    }
  }
  if (syncPill) syncPill.classList.toggle('is-offline', state.sseState !== 'live');
  if (syncDot) syncDot.classList.toggle('is-paused', state.sseState !== 'live');
}

function connectSse() {
  const feed = document.getElementById('activity-feed');
  const appendFeed = (eventName, detail) => {
    if (!feed) return;
    const row = el('div', 'activity-entry');
    const ts = new Date().toLocaleTimeString();
    const summary = typeof detail === 'string' ? detail : JSON.stringify(detail);
    row.textContent = `[${ts}] ${eventName}: ${summary}`;
    feed.prepend(row);
    while (feed.children.length > 36) feed.lastElementChild.remove();
  };

  try {
    const es = new EventSource('/api/stream');
    es.addEventListener('connected', () => {
      state.sseState = 'live';
      renderSseStatusTag();
      appendFeed('connected', '127.0.0.1 stream ready');
    });
    const events = [
      'agents_probed', 'demo_started', 'ingest_complete', 'check_complete',
      'host_packet_ready', 'host_review_imported', 'review_started', 'tier0_complete', 'deai_complete',
      'roundtable_event', 'review_complete', 'rebuttal_complete',
    ];
    for (const evName of events) {
      es.addEventListener(evName, (evt) => {
        let parsed = evt.data;
        try {
          parsed = JSON.parse(evt.data);
        } catch {
          // Keep raw text
        }
        appendFeed(evName, parsed);
        if (evName === 'host_review_imported') {
          pullLatestImportedReport(parsed).catch((err) => {
            appendFeed('host_import_sync_error', err?.message || 'Unknown error');
            showToast(t('toasts.hostImportSyncError', { error: err?.message || 'Unknown error' }), 'warn');
          });
        }
      });
    }
    es.onerror = () => {
      state.sseState = 'reconnecting';
      renderSseStatusTag();
    };
  } catch {
    state.sseState = 'offline';
    renderSseStatusTag();
  }
}

function makeAnchorButton(anchor) {
  const btn = el('button', 'anchor-btn', anchor || '[SEC:1]');
  btn.type = 'button';
  btn.addEventListener('click', () => openAnchorInspector(anchor || '[SEC:1]'));
  return btn;
}

function openAnchorInspector(anchor) {
  const drawer = document.getElementById('anchor-inspector');
  const ancEl = document.getElementById('inspector-anchor');
  const titleEl = document.getElementById('inspector-title');
  const bodyEl = document.getElementById('inspector-body');
  if (!drawer) return;

  ancEl.textContent = anchor;
  const excerpts = state.currentReport?.manuscript?.sectionExcerpts
    || state.currentManuscript?.sectionExcerpts
    || {};

  if (anchor === '[TIER0]') {
    titleEl.textContent = t('inspector.tier0Title');
    const findings = state.currentReport?.tier0?.findings || [];
    bodyEl.textContent = findings.length > 0
      ? findings.map((f) => `[${f.severity}] ${f.code} (${f.anchor}): ${f.message}\n  ${t('preflight.fixLabel')}${f.remediation}`).join('\n\n')
      : t('inspector.noTier0Findings');
  } else if (excerpts[anchor]) {
    titleEl.textContent = excerpts[anchor].title || anchor;
    bodyEl.textContent = excerpts[anchor].excerpt || t('inspector.noExcerpt');
  } else {
    titleEl.textContent = t('inspector.titleDefault');
    bodyEl.textContent = t('inspector.locatorFallback', { anchor });
  }
  drawer.classList.remove('is-hidden');
}

/* ===========================
   TAB 1: MANUSCRIPT, VENUES & ENGINE
   =========================== */

function renderLoadedPaperBar() {
  const dropzone = document.getElementById('dropzone');
  const bar = document.getElementById('loaded-paper-bar');
  const titleEl = document.getElementById('loaded-paper-title');
  const metaEl = document.getElementById('loaded-paper-meta');
  if (!dropzone || !bar) return;

  const ms = state.currentManuscript;
  if (!ms) {
    dropzone.classList.remove('is-hidden');
    bar.classList.add('is-hidden');
    return;
  }

  dropzone.classList.add('is-hidden');
  bar.classList.remove('is-hidden');
  const m = ms.metrics || {};
  const pageLabel = (m.exactPdfPages && m.exactPdfPages > (m.estimatedBodyPages || 0) + 0.5)
    ? `${m.estimatedBodyPages} / ${m.exactPdfPages}`
    : `${m.estimatedBodyPages ?? 'n/a'}`;
  titleEl.textContent = ms.title || ms.rootFile || 'Manuscript';
  metaEl.textContent = t('start.loadedMeta', {
    format: ms.sourceFormat || 'text',
    pages: pageLabel,
    words: m.bodyWords ?? 0,
    sections: ms.sections?.length || 0,
    refs: m.bibEntryCount ?? 0,
  });
}

function populateVenueSelects(forceRebuildDiff = false) {
  const mainSel = document.getElementById('venue-select');
  const diffFrom = document.getElementById('diff-from-select');
  const diffTo = document.getElementById('diff-to-select');
  const prevMain = mainSel?.value || 'iclr';
  const prevFrom = diffFrom?.value || 'neurips';
  const prevTo = diffTo?.value || 'tpami';

  const q = state.venueSearchQuery.trim().toLowerCase();
  const filteredMain = q
    ? state.venues.filter((v) =>
      `${v.id} ${v.name} ${v.fullName} ${v.subfield} ${v.subfieldDisplayName || ''}`.toLowerCase().includes(q)
    )
    : state.venues;

  const fillSelect = (sel, list, preferred) => {
    if (!sel) return;
    sel.replaceChildren();
    const bySubfield = new Map();
    for (const v of list) {
      const sfKey = v.subfield || '';
      const sfLocalized = sfKey ? t(`subfields.${sfKey}`) : '';
      const key = (sfLocalized && !sfLocalized.startsWith('subfields.'))
        ? sfLocalized
        : (v.subfieldDisplayName || v.subfield);
      if (!bySubfield.has(key)) bySubfield.set(key, []);
      bySubfield.get(key).push(v);
    }
    for (const [sfName, groupList] of bySubfield.entries()) {
      const group = document.createElement('optgroup');
      group.label = sfName;
      for (const v of groupList) {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = `${v.name} (CORE ${v.rankings?.core || 'A'} · ${te(v.kind || 'conference')})`;
        group.appendChild(opt);
      }
      sel.appendChild(group);
    }
    if (list.some((v) => v.id === preferred)) {
      sel.value = preferred;
    } else if (list.length > 0) {
      sel.value = list[0].id;
    }
  };

  fillSelect(mainSel, filteredMain.length > 0 ? filteredMain : state.venues, prevMain);
  if (diffFrom && (forceRebuildDiff || diffFrom.options.length === 0)) fillSelect(diffFrom, state.venues, prevFrom);
  if (diffTo && (forceRebuildDiff || diffTo.options.length === 0)) fillSelect(diffTo, state.venues, prevTo);
  renderSelectedVenuePreview();
}

function renderVenueSuggestions() {
  const wrap = document.getElementById('venue-suggestions');
  if (!wrap) return;
  const top3 = (state.currentVenueMatches?.matches || []).slice(0, 3);
  if (top3.length === 0) {
    wrap.classList.add('is-hidden');
    wrap.replaceChildren();
    return;
  }

  wrap.classList.remove('is-hidden');
  wrap.replaceChildren();
  wrap.appendChild(el('span', 'txt-muted', t('start.venueRecommendedPrefix')));
  const activeVenue = document.getElementById('venue-select')?.value;

  for (const m of top3) {
    const btn = el('button', `suggestion-pill${activeVenue === m.venueId ? ' is-active' : ''}`, `${m.name} (${m.fitScore})`);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const sel = document.getElementById('venue-select');
      if (sel) {
        state.venueSearchQuery = '';
        const searchEl = document.getElementById('venue-search');
        if (searchEl) searchEl.value = '';
        populateVenueSelects();
        sel.value = m.venueId;
        clearHostPacketBox();
        renderSelectedVenuePreview();
        renderVenueSuggestions();
        updateContextTopbars();
        showToast(t('toasts.venuePicked', { venue: m.name }), 'good');
      }
    });
    wrap.appendChild(btn);
  }
}

function renderSelectedVenuePreview() {
  const box = document.getElementById('venue-preview');
  const sel = document.getElementById('venue-select');
  if (!box || !sel) return;
  const v = state.venues.find((x) => x.id === sel.value);
  box.replaceChildren();

  if (!v) {
    box.appendChild(el('div', 'txt-muted', t('start.venueEmptyPreview')));
    return;
  }

  box.appendChild(el('div', 'venue-preview-name', `${v.name} — ${v.fullName}`));
  const scale = v.reviewForm?.primaryRating;
  const hg = v.hardGates || {};
  const limit = hg.maxBodyPages
    ? `${hg.maxBodyPages}p`
    : hg.maxWords
      ? `${hg.maxWords}w`
      : t('start.venueArchival');
  const scaleText = scale ? `[${(scale.scale || []).join(', ')}]` : '[-3..+3]';
  box.appendChild(el('div', 'txt-muted', t('start.venueMetaLine', {
    scale: scaleText,
    blinding: te(hg.blinding || 'double-blind'),
    limit,
    rebuttal: te(hg.rebuttalModel || 'standard'),
  })));
}

function renderLocalAgentsUi() {
  const grid = document.getElementById('cli-agent-grid');
  const summaryEl = document.getElementById('cli-summary-text');
  const ollamaWrap = document.getElementById('cli-ollama-wrap');
  const ollamaPills = document.getElementById('cli-ollama-pills');
  const customPathsList = document.getElementById('cli-custom-paths-list');
  const seatMixList = document.getElementById('cli-seat-mix-list');
  if (!grid) return;

  const agents = state.localAgents || [];
  const availableCliAgents = agents.filter((a) => a.available && a.kind !== 'ollama-http');
  const availableTotal = agents.filter((a) => a.available).length;

  if (!state.selectedCliModel) {
    if (availableCliAgents.length > 0) {
      state.selectedCliModel = `cli/${availableCliAgents[0].id}`;
    } else if (state.ollamaModels.length > 0) {
      state.selectedCliModel = `ollama/${state.ollamaModels[0]}`;
    }
  }

  if (summaryEl) {
    summaryEl.textContent = availableTotal > 0
      ? t('start.cliFoundSummary', { count: availableTotal })
      : t('start.cliNoneFound');
  }

  grid.replaceChildren();
  grid.className = 'agent-grid';

  const isAgentReady = (ag) => {
    const isOllama = ag.kind === 'ollama-http' || ag.id === 'ollama';
    return isOllama ? state.ollamaModels.length > 0 : Boolean(ag.available);
  };

  // Single unified flat grid with available CLIs sorted first (preserving order within groups)
  const sortedAgents = agents
    .map((ag, idx) => ({ ag, idx, ready: isAgentReady(ag) }))
    .sort((a, b) => (Number(b.ready) - Number(a.ready)) || (a.idx - b.idx))
    .map((x) => x.ag);

  for (const ag of sortedAgents) {
    const isOllama = ag.kind === 'ollama-http' || ag.id === 'ollama';
    const modelKey = isOllama
      ? (state.ollamaModels[0] ? `ollama/${state.ollamaModels[0]}` : null)
      : `cli/${ag.id}`;
    const isSel = isOllama
      ? Boolean(state.selectedCliModel && state.selectedCliModel.startsWith('ollama/'))
      : state.selectedCliModel === modelKey;
    const isSelectable = isOllama ? state.ollamaModels.length > 0 : Boolean(ag.available);

    const tile = el('button', `agent-tile${isSelectable ? '' : ' is-unavailable'}${isSel ? ' is-selected' : ''}`);
    tile.type = 'button';
    tile.disabled = !isSelectable;

    const displayName = ag.id === 'custom' ? t('start.cliCustomLabel') : (ag.label || ag.id);
    const head = el('div', 'agent-tile-head');
    head.appendChild(el('span', `status-dot${isSelectable ? '' : ' is-muted'}`));
    head.appendChild(el('span', '', displayName));
    tile.appendChild(head);

    const metaText = isOllama
      ? (state.ollamaModels.length > 0 ? `${state.ollamaModels.length} model(s)` : (ag.note || t('start.cliStatusMissing')))
      : (ag.available ? (ag.version || t('start.cliStatusReady')) : (ag.note || t('start.cliStatusMissing')));
    tile.appendChild(el('div', 'agent-tile-meta', metaText));

    if (isSelectable && modelKey) {
      tile.addEventListener('click', () => {
        state.selectedCliModel = modelKey;
        renderLocalAgentsUi();
        updateEngineStatusUi();
      });
    }
    grid.appendChild(tile);
  }

  if (ollamaWrap && ollamaPills) {
    ollamaPills.replaceChildren();
    if (state.ollamaModels.length > 0) {
      ollamaWrap.classList.remove('is-hidden');
      for (const mName of state.ollamaModels) {
        const key = `ollama/${mName}`;
        const pill = el('button', `model-chip${state.selectedCliModel === key ? ' is-active' : ''}`, mName);
        pill.type = 'button';
        pill.addEventListener('click', () => {
          state.selectedCliModel = key;
          renderLocalAgentsUi();
          updateEngineStatusUi();
        });
        ollamaPills.appendChild(pill);
      }
    } else {
      ollamaWrap.classList.add('is-hidden');
    }
  }

  if (customPathsList) {
    customPathsList.replaceChildren();
    for (const ag of agents) {
      const row = el('div', 'kv-row');
      row.appendChild(el('label', 'kv-label', ag.id === 'custom' ? t('start.cliCustomLabel') : (ag.label || ag.id)));
      const inp = el('input', 'input input-sm');
      inp.type = 'text';
      inp.value = state.customCliPaths[ag.id] || '';
      inp.placeholder = t('start.cliCustomPathPlaceholder');
      inp.dataset.agentId = ag.id;
      inp.addEventListener('input', () => {
        const val = inp.value.trim();
        if (val) state.customCliPaths[ag.id] = val;
        else delete state.customCliPaths[ag.id];
      });
      row.appendChild(inp);
      customPathsList.appendChild(row);
    }
  }

  if (seatMixList) {
    seatMixList.replaceChildren();
    const apiOptions = state.apiPresets
      .filter((p) => p.id !== 'custom' && p.id !== 'ollama' && !p.local)
      .map((p) => ({
        value: buildApiModelSpec(p, p.defaultModel),
        label: `${p.label || p.name}: ${p.defaultModel}`,
      }));
    const availableOptions = [
      ...availableCliAgents.map((a) => ({ value: `cli/${a.id}`, label: `${a.label} (CLI)` })),
      ...state.ollamaModels.map((m) => ({ value: `ollama/${m}`, label: `Ollama: ${m}` })),
      ...apiOptions,
    ];

    for (const slot of DEFAULT_SEAT_SLOTS) {
      const row = el('div', 'kv-row');
      const seatLabel = t(`seats.${slot.id}`);
      row.appendChild(el('label', 'kv-label', seatLabel.startsWith('seats.') ? slot.label : seatLabel));
      const sel = el('select', 'select input-sm');
      const defOpt = document.createElement('option');
      defOpt.value = '';
      defOpt.textContent = t('start.cliSeatFollowMain');
      sel.appendChild(defOpt);
      for (const optItem of availableOptions) {
        const opt = document.createElement('option');
        opt.value = optItem.value;
        opt.textContent = optItem.label;
        sel.appendChild(opt);
      }
      sel.value = state.seatModels[slot.id] || '';
      sel.addEventListener('change', () => {
        if (sel.value) state.seatModels[slot.id] = sel.value;
        else delete state.seatModels[slot.id];
      });
      row.appendChild(sel);
      seatMixList.appendChild(row);
    }
  }

  updateEngineStatusUi();
}

function renderApiPresetsUi() {
  const pillsWrap = document.getElementById('api-preset-pills');
  const modelInput = document.getElementById('api-model-input');
  const modelChips = document.getElementById('api-model-chips');
  const baseUrlInput = document.getElementById('api-base-url-input');
  const envNote = document.getElementById('api-env-note');
  const freeRow = document.getElementById('api-free-privacy-row');
  if (!pillsWrap) return;

  // Render all API presets in one flat pill wrap with Custom OpenAI-Compatible strictly last
  const visibleApiPresets = state.apiPresets
    .map((p, idx) => ({ p, idx }))
    .sort((a, b) => {
      const aCustom = a.p.id === 'custom' ? 1 : 0;
      const bCustom = b.p.id === 'custom' ? 1 : 0;
      return (aCustom - bCustom) || (a.idx - b.idx);
    })
    .map((x) => x.p);
  pillsWrap.replaceChildren();
  for (const preset of visibleApiPresets) {
    const label = preset.id === 'custom' ? t('start.apiCustomName') : (preset.label || preset.name || preset.id);
    const btn = el('button', `preset-pill${state.selectedPresetId === preset.id ? ' is-active' : ''}`, label);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      state.selectedPresetId = preset.id;
      state.apiModel = preset.defaultModel || '';
      state.apiBaseUrl = preset.baseUrl || '';
      renderApiPresetsUi();
      updateEngineStatusUi();
    });
    pillsWrap.appendChild(btn);
  }

  const activePreset = visibleApiPresets.find((p) => p.id === state.selectedPresetId) || visibleApiPresets[0];
  if (modelInput && modelInput.value !== state.apiModel) {
    modelInput.value = state.apiModel;
  }
  if (baseUrlInput && baseUrlInput.value !== state.apiBaseUrl) {
    baseUrlInput.value = state.apiBaseUrl;
  }

  if (modelChips) {
    modelChips.replaceChildren();
    const chipModels = activePreset?.id === 'ollama'
      ? (state.ollamaModels.length > 0 ? state.ollamaModels : (activePreset?.models || []))
      : (activePreset?.models || []);
    for (const m of chipModels) {
      const chip = el('button', `model-chip${state.apiModel === m ? ' is-active' : ''}`, m);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        state.apiModel = m;
        if (modelInput) modelInput.value = m;
        renderApiPresetsUi();
        updateEngineStatusUi();
      });
      modelChips.appendChild(chip);
    }
  }

  if (envNote) {
    if (activePreset?.local && !activePreset?.envKey) {
      envNote.className = 'env-status-note txt-good';
      envNote.textContent = t('start.apiEnvNone');
    } else if (activePreset?.envKey) {
      envNote.className = `env-status-note ${activePreset.hasEnvKey ? 'txt-good' : 'txt-muted'}`;
      envNote.textContent = activePreset.hasEnvKey
        ? t('start.apiEnvReady', { envKey: activePreset.envKey })
        : t('start.apiEnvMissing', { envKey: activePreset.envKey });
    } else {
      envNote.className = 'env-status-note txt-muted';
      envNote.textContent = t('start.apiKeyLabel');
    }
  }

  if (freeRow) {
    const isFree = String(state.apiModel || '').toLowerCase().includes(':free');
    freeRow.classList.toggle('is-hidden', !isFree);
  }
}

/* ===========================
   TAB 2: PREFLIGHT & DE-AI
   =========================== */

function renderPost2023TrendCard(deai) {
  const slot = document.getElementById('deai-trend-slot');
  if (!slot) return;
  slot.replaceChildren();
  const bc = deai?.baselineComparison || {};
  const trend = deai?.post2023TrendSummary || null;

  const preN = trend?.pre2023PaperCount ?? bc.corpusSizePre2023 ?? 656;
  const postN = trend?.post2023PaperCount ?? bc.corpusSizePost2023 ?? 424;
  const preWin = trend?.pre2023Window || '2019–2022';
  const postWin = trend?.post2023Window || '2024–2025';
  const scopeRaw = trend?.scope || bc.comparisonScope || trend?.subfield || bc.baselineSubfield || 'CS CORE A/A*';
  const scope = te(scopeRaw);

  const metricMeta = {
    aiLexicalRatePer10k: { labelKey: 'preflight.styloMarkers', readingKey: 'preflight.trendReadingMarkers' },
    ai_markers: { labelKey: 'preflight.styloMarkers', readingKey: 'preflight.trendReadingMarkers' },
    firstPersonWePer1k: { labelKey: 'preflight.styloWe', readingKey: 'preflight.trendReadingWe' },
    first_person_we: { labelKey: 'preflight.styloWe', readingKey: 'preflight.trendReadingWe' },
    emDashPer1kWords: { labelKey: 'preflight.styloEmDash', readingKey: 'preflight.trendReadingEmDashUp', downReadingKey: 'preflight.trendReadingEmDashDown' },
    em_dash: { labelKey: 'preflight.styloEmDash', readingKey: 'preflight.trendReadingEmDashUp', downReadingKey: 'preflight.trendReadingEmDashDown' },
    claimToHedgeRatio: { labelKey: 'preflight.styloClaimHedge', readingKey: 'preflight.trendReadingClaimHedge' },
    claim_hedge: { labelKey: 'preflight.styloClaimHedge', readingKey: 'preflight.trendReadingClaimHedge' },
    lexicalDiversityGuiraud: { labelKey: 'preflight.styloGuiraud', readingKey: 'preflight.trendReadingGuiraud' },
    guiraud: { labelKey: 'preflight.styloGuiraud', readingKey: 'preflight.trendReadingGuiraud' },
    sentenceLengthBurstinessCv: { labelKey: 'preflight.styloBurstiness', readingKey: 'preflight.trendReadingBurstiness' },
    burstiness: { labelKey: 'preflight.styloBurstiness', readingKey: 'preflight.trendReadingBurstiness' },
  };

  let rows = [];
  if (trend && Array.isArray(trend.shifts) && trend.shifts.length > 0) {
    rows = trend.shifts.map((s) => ({
      metricId: s.metricId,
      pre: s.pre2023,
      post: s.post2023,
      paper: s.manuscript,
      direction: s.direction,
    }));
  } else {
    for (const metricId of [
      'aiLexicalRatePer10k', 'firstPersonWePer1k', 'emDashPer1kWords',
      'claimToHedgeRatio', 'lexicalDiversityGuiraud', 'sentenceLengthBurstinessCv',
    ]) {
      const m = bc[metricId];
      if (!m || m.pre2023Mean === undefined || m.post2023Mean === undefined) continue;
      rows.push({
        metricId,
        pre: m.pre2023Mean,
        post: m.post2023Mean,
        paper: m.manuscript,
        direction: null,
      });
    }
  }

  if (rows.length === 0) return;

  const card = el('div', 'trend-card');
  const head = el('div', 'trend-card-head');
  head.appendChild(el('h3', '', t('preflight.trendCardTitle', { preN, postN })));
  head.appendChild(el('p', 'trend-card-sub', t('preflight.trendCardSub', { scope, preWin, postWin })));
  card.appendChild(head);

  const tableWrap = el('div', 'table-wrap');
  const table = el('table', 'data-table');
  const thead = document.createElement('thead');
  const trH = document.createElement('tr');
  for (const hKey of ['preflight.trendColMetric', 'preflight.trendColPre', 'preflight.trendColPost', 'preflight.trendColPaper', 'preflight.trendColReading']) {
    trH.appendChild(el('th', '', t(hKey)));
  }
  thead.appendChild(trH);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const r of rows) {
    const meta = metricMeta[r.metricId] || { labelKey: r.metricId, readingKey: '' };
    const tr = document.createElement('tr');

    const tdLabel = el('td');
    tdLabel.appendChild(el('strong', '', t(meta.labelKey)));
    tr.appendChild(tdLabel);

    tr.appendChild(el('td', '', r.pre !== undefined && r.pre !== null ? String(r.pre) : 'n/a'));

    const tdPost = el('td');
    tdPost.appendChild(document.createTextNode(r.post !== undefined && r.post !== null ? String(r.post) : 'n/a'));
    const preNum = Number(r.pre);
    const postNum = Number(r.post);
    if (Number.isFinite(preNum) && preNum > 0 && Number.isFinite(postNum)) {
      const pct = Math.round(((postNum - preNum) / preNum) * 100);
      const cls = pct >= 8 ? 'shift-up' : (pct <= -8 ? 'shift-down' : 'shift-flat');
      const txt = pct >= 8
        ? t('preflight.trendShiftNoteUp', { pct })
        : (pct <= -8 ? t('preflight.trendShiftNoteDown', { pct }) : t('preflight.trendShiftNoteFlat', { pct }));
      tdPost.appendChild(el('span', `trend-shift-pill ${cls}`, txt));
    }
    tr.appendChild(tdPost);

    tr.appendChild(el('td', '', r.paper !== undefined && r.paper !== null ? String(r.paper) : 'n/a'));
    const readingKey = (Number.isFinite(preNum) && Number.isFinite(postNum) && postNum < preNum && meta.downReadingKey)
      ? meta.downReadingKey
      : meta.readingKey;
    tr.appendChild(el('td', 'txt-muted', readingKey ? t(readingKey) : (r.direction || '')));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  tableWrap.appendChild(table);
  card.appendChild(tableWrap);
  card.appendChild(el('div', 'trend-takeaway', t('preflight.trendTakeaway')));
  slot.appendChild(card);
}

function renderReadinessSignalsCard(report) {
  const card = document.getElementById('readiness-card');
  if (!card) return;
  const rdy = report?.tier0?.readinessSignals || report?.readinessSignals || null;
  if (!rdy || !Array.isArray(rdy.signals) || rdy.signals.length === 0) {
    card.classList.add('is-hidden');
    card.replaceChildren();
    return;
  }

  card.classList.remove('is-hidden');
  card.replaceChildren();

  const overall = Number.isFinite(Number(rdy.overallScore))
    ? Number(rdy.overallScore)
    : (Number.isFinite(Number(rdy.readinessScore)) ? Number(rdy.readinessScore) : 0);
  const head = el('div', 'card-head');
  const titleWrap = el('div');
  titleWrap.appendChild(el('h2', '', t('preflight.readinessTitle')));
  const scopeLabel = rdy.inputScope === 'abstract_only'
    ? t('preflight.readinessScopeAbstract')
    : t('preflight.readinessScopeFull');
  const subParts = [
    scopeLabel,
    rdy.tierHint || '',
  ].filter(Boolean);
  titleWrap.appendChild(el('p', 'card-sub', subParts.join(' · ')));
  head.appendChild(titleWrap);

  const badges = el('div', 'readiness-head-badges');
  badges.appendChild(el('span', `pill ${verdictToneClass(rdy.readinessBand)}`, `${tv(rdy.readinessBand)} · ${overall.toFixed(1)}/100`));
  badges.appendChild(el('span', 'subtle-tag', t('preflight.readinessTag')));
  head.appendChild(badges);
  card.appendChild(head);

  // Top Positive Signals vs Top Rejection-Risk Gaps
  const topStrengths = Array.isArray(rdy.topStrengths) ? rdy.topStrengths.slice(0, 3) : [];
  const topRisks = Array.isArray(rdy.topRisks) ? rdy.topRisks.slice(0, 3) : [];
  if (topStrengths.length > 0 || topRisks.length > 0) {
    const lists = el('div', 'two-col-lists');
    const sBox = el('div', 'list-panel');
    sBox.appendChild(el('h3', '', t('preflight.readinessStrengthsTitle')));
    if (topStrengths.length > 0) {
      const ul = el('ul', 'clean-list');
      for (const it of topStrengths) {
        const li = document.createElement('li');
        li.appendChild(el('strong', '', `${it.name || it.signalId}: `));
        li.appendChild(document.createTextNode(it.summary || ''));
        if (it.anchor) {
          li.appendChild(document.createTextNode(' '));
          li.appendChild(makeAnchorButton(it.anchor));
        }
        ul.appendChild(li);
      }
      sBox.appendChild(ul);
    } else {
      sBox.appendChild(el('div', 'txt-muted', t('preflight.readinessNoStrengths')));
    }
    lists.appendChild(sBox);

    const rBox = el('div', 'list-panel');
    rBox.appendChild(el('h3', '', t('preflight.readinessRisksTitle')));
    if (topRisks.length > 0) {
      const ul = el('ul', 'clean-list');
      for (const it of topRisks) {
        const li = document.createElement('li');
        li.appendChild(el('strong', '', `${it.name || it.signalId}: `));
        li.appendChild(document.createTextNode(it.summary || ''));
        if (it.anchor) {
          li.appendChild(document.createTextNode(' '));
          li.appendChild(makeAnchorButton(it.anchor));
        }
        ul.appendChild(li);
      }
      rBox.appendChild(ul);
    } else {
      rBox.appendChild(el('div', 'txt-muted', t('preflight.readinessNoRisks')));
    }
    lists.appendChild(rBox);
    card.appendChild(lists);
  }

  // Compact Signal Grid
  const grid = el('div', 'readiness-signal-grid');
  for (const sig of rdy.signals) {
    const sCard = el('div', 'stylo-card');
    const sHead = el('div', 'stylo-head');
    sHead.appendChild(el('strong', '', sig.name || sig.id));
    sHead.appendChild(el('span', `pill ${verdictToneClass(sig.status)}`, tv(sig.status)));
    sCard.appendChild(sHead);

    const scoreNum = sig.applicable === false ? 0 : (Number(sig.score) || 0);
    const tone = sig.applicable === false
      ? 'info'
      : (scoreNum >= 75 ? 'good' : scoreNum >= 45 ? 'warn' : 'bad');
    sCard.appendChild(createBarSvg(scoreNum, 100, tone));

    const meta = el('div', 'stylo-meta');
    meta.appendChild(el('span', '', sig.applicable === false ? tv('NOT_APPLICABLE') : `${scoreNum}/100`));
    if (sig.anchor) meta.appendChild(makeAnchorButton(sig.anchor));
    sCard.appendChild(meta);

    if (sig.evidenceFound) {
      sCard.appendChild(el('p', 'stylo-desc', sig.evidenceFound));
    }
    if (sig.advice && sig.status !== 'STRONG' && sig.applicable !== false) {
      sCard.appendChild(el('p', 'stylo-desc', sig.advice));
    }
    grid.appendChild(sCard);
  }
  card.appendChild(grid);

  card.appendChild(el('p', 'readiness-caveat', rdy.calibrationNote || t('preflight.readinessCaveatDefault')));
}

function renderPreflightTab(report) {
  const empty = document.getElementById('preflight-empty');
  const content = document.getElementById('preflight-content');
  if (!empty || !content) return;

  if (!report || (!report.tier0 && !report.deai)) {
    empty.classList.remove('is-hidden');
    content.classList.add('is-hidden');
    return;
  }

  empty.classList.add('is-hidden');
  content.classList.remove('is-hidden');

  const tier0 = report.tier0;
  const deai = report.deai;

  renderReadinessSignalsCard(report);

  // Top Summary Pair with robust fallback counts
  const t0Pill = document.getElementById('t0-verdict-pill');
  const t0Line = document.getElementById('t0-summary-line');
  if (tier0 && t0Pill && t0Line) {
    t0Pill.className = `pill ${verdictToneClass(tier0.verdict)}`;
    t0Pill.textContent = tv(tier0.verdict);
    const s = tier0.summary || {};
    const t0Findings = Array.isArray(tier0.findings) ? tier0.findings : [];
    const msMetrics = report.manuscript?.metrics || {};
    const blockers = s.blockers ?? t0Findings.filter((f) => String(f.severity || '').toUpperCase() === 'BLOCKER').length;
    const warnings = s.warnings ?? t0Findings.filter((f) => String(f.severity || '').toUpperCase() === 'WARNING').length;
    const estPages = s.estimatedBodyPages ?? msMetrics.estimatedBodyPages ?? 'n/a';
    const bodyWords = s.bodyWords ?? msMetrics.bodyWords ?? 0;
    t0Line.textContent = t('preflight.tier0Summary', {
      blockers,
      warnings,
      pages: estPages,
      words: bodyWords,
    });
  }

  const deaiPill = document.getElementById('deai-verdict-pill');
  const deaiLine = document.getElementById('deai-summary-line');
  if (deai && deaiPill && deaiLine) {
    deaiPill.className = `pill ${verdictToneClass(deai.riskBand)}`;
    deaiPill.textContent = `${tv(deai.riskBand)} · ${deai.overallFlavorIndex ?? 0}/100`;
    deaiLine.textContent = t('preflight.deaiSummary', { score: deai.overallFlavorIndex ?? 0 });
  }

  // Snake-oil warning if present
  const snakeSlot = document.getElementById('deai-snakeoil-slot');
  if (snakeSlot) {
    snakeSlot.replaceChildren();
    const warnings = deai?.blockedSnakeOilWarnings || [];
    if (warnings.length > 0) {
      const banner = el('div', 'calm-banner calm-banner-bad');
      banner.appendChild(el('strong', '', t('preflight.deaiSnakeOilPrefix')));
      banner.appendChild(document.createTextNode(warnings.map((w) => `${w.methodId}: ${w.warning}`).join(' | ')));
      snakeSlot.appendChild(banner);
    }
  }

  // Tier-0 actual findings only
  const t0Slot = document.getElementById('t0-findings-slot');
  if (t0Slot) {
    t0Slot.replaceChildren();
    const findings = tier0?.findings || [];
    if (findings.length === 0) {
      t0Slot.appendChild(el('div', 'calm-banner', t('preflight.tier0AllClear')));
    } else {
      t0Slot.appendChild(el('h3', '', t('preflight.tier0FindingsHeading', { count: findings.length })));
      for (const f of findings) {
        const loc = localizeTier0(f);
        const sevCls = f.severity === 'BLOCKER' ? ' is-blocker' : f.severity === 'WARNING' ? ' is-warning' : '';
        const row = el('div', `finding-row${sevCls}`);
        const head = el('div', 'finding-head');
        head.appendChild(el('span', `pill ${f.severity === 'BLOCKER' ? 'pill-bad' : f.severity === 'WARNING' ? 'pill-warn' : 'pill-info'}`, tv(f.severity)));
        if (loc.title) head.appendChild(el('span', 'finding-title-text', loc.title));
        head.appendChild(el('code', '', f.code));
        head.appendChild(makeAnchorButton(f.anchor));
        row.appendChild(head);
        row.appendChild(el('div', '', loc.message));
        row.appendChild(el('div', 'txt-muted', `${t('preflight.fixLabel')}${loc.remediation}`));
        t0Slot.appendChild(row);
      }
    }
  }

  // De-AI reviewer-visible signals (localized; zero unrelated generic style examples)
  const deaiSlot = document.getElementById('deai-findings-slot');
  if (deaiSlot) {
    deaiSlot.replaceChildren();
    const findings = deai?.findings || [];
    if (findings.length === 0) {
      deaiSlot.appendChild(el('div', 'calm-banner', t('preflight.deaiAllClear')));
    } else {
      deaiSlot.appendChild(el('h3', '', t('preflight.deaiFindingsHeading', { count: findings.length })));
      for (const f of findings) {
        const loc = localizeDeAi(f);
        const row = el('div', `finding-row${f.severity === 'P1' ? ' is-blocker' : ' is-warning'}`);
        const head = el('div', 'finding-head');
        head.appendChild(el('span', `pill ${f.severity === 'P1' ? 'pill-bad' : 'pill-warn'}`, f.severity));
        if (loc.name) head.appendChild(el('strong', 'finding-title-text', loc.name));
        head.appendChild(el('code', '', f.signalId));
        head.appendChild(makeAnchorButton(f.anchor));
        row.appendChild(head);

        if (f.excerpt) {
          const ex = el('div', 'deai-excerpt');
          ex.appendChild(el('span', 'deai-field-label', t('preflight.deaiExcerptLabel')));
          ex.appendChild(document.createTextNode(`"${f.excerpt}"`));
          row.appendChild(ex);
        }

        const why = el('div', '');
        why.appendChild(el('span', 'deai-field-label', t('preflight.deaiWhyLabel')));
        why.appendChild(document.createTextNode(loc.why));
        row.appendChild(why);

        const gBox = el('div', 'deai-guidance-box');
        gBox.appendChild(el('span', 'deai-field-label', t('preflight.deaiGuidanceLabel')));
        gBox.appendChild(document.createTextNode(loc.how));
        row.appendChild(gBox);

        const locks = f.fidelityLocks;
        if (locks && ((locks.preservedNumbers?.length || 0) > 0 || (locks.preservedCitations?.length || 0) > 0)) {
          const lockStr = [
            locks.preservedNumbers?.length ? locks.preservedNumbers.join(', ') : null,
            locks.preservedCitations?.length ? locks.preservedCitations.join(', ') : null,
          ].filter(Boolean).join(' · ');
          row.appendChild(el('div', 'txt-muted', `${t('preflight.deaiLocksPrefix')}${lockStr}`));
        }

        const testBtn = el('button', 'btn-link', t('preflight.deaiTestFidelityBtn'));
        testBtn.type = 'button';
        testBtn.addEventListener('click', () => {
          const origInput = document.getElementById('fidelity-orig');
          const rewInput = document.getElementById('fidelity-rew');
          const drawer = document.getElementById('drawer-fidelity');
          if (origInput) origInput.value = f.excerpt || '';
          if (rewInput) {
            rewInput.value = '';
            rewInput.focus();
          }
          if (drawer) {
            drawer.open = true;
            drawer.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          showToast(t('toasts.fidelityLoaded'), 'accent');
        });
        row.appendChild(testBtn);
        deaiSlot.appendChild(row);
      }
    }
  }

  // Stylometry Drawer: 4 layers + 6 metrics + plain-language explanations + Post-2023 trend card
  const layerEl = document.getElementById('deai-layer-bars');
  const styloEl = document.getElementById('deai-stylo-bars');
  const cavEl = document.getElementById('deai-caveat-slot');
  if (layerEl && styloEl && deai) {
    layerEl.replaceChildren();
    styloEl.replaceChildren();

    const layers = deai.layerScores || {};
    for (const [lbl, desc, val] of [
      [t('preflight.layerLexical'), t('preflight.layerLexicalDesc'), layers.lexical ?? 0],
      [t('preflight.layerSyntactic'), t('preflight.layerSyntacticDesc'), layers.syntacticCadence ?? 0],
      [t('preflight.layerDiscourse'), t('preflight.layerDiscourseDesc'), layers.discourseRhetorical ?? 0],
      [t('preflight.layerSubstance'), t('preflight.layerSubstanceDesc'), layers.scientificSubstance ?? 0],
    ]) {
      const box = el('div', 'stylo-card');
      const head = el('div', 'stylo-head');
      head.appendChild(el('span', '', lbl));
      head.appendChild(el('strong', '', `${val}/100`));
      box.appendChild(head);
      box.appendChild(createBarSvg(val, 100, val >= 55 ? 'bad' : val >= 25 ? 'warn' : 'good'));
      box.appendChild(el('p', 'stylo-desc', desc));
      layerEl.appendChild(box);
    }

    const bc = deai.baselineComparison || {};
    const specs = [
      [t('preflight.styloBurstiness'), t('preflight.styloBurstinessDesc'), bc.sentenceLengthBurstinessCv?.manuscript, bc.sentenceLengthBurstinessCv?.pre2023Mean, bc.sentenceLengthBurstinessCv?.post2023Mean ?? null, bc.sentenceLengthBurstinessCv?.status, 0.85],
      [t('preflight.styloGuiraud'), t('preflight.styloGuiraudDesc'), bc.lexicalDiversityGuiraud?.manuscript, bc.lexicalDiversityGuiraud?.pre2023Mean, bc.lexicalDiversityGuiraud?.post2023Mean, bc.lexicalDiversityGuiraud?.status, 16],
      [t('preflight.styloMarkers'), t('preflight.styloMarkersDesc'), bc.aiLexicalRatePer10k?.manuscript, bc.aiLexicalRatePer10k?.pre2023Mean, bc.aiLexicalRatePer10k?.post2023Mean, bc.aiLexicalRatePer10k?.status, 120],
      [t('preflight.styloEmDash'), t('preflight.styloEmDashDesc'), bc.emDashPer1kWords?.manuscript, bc.emDashPer1kWords?.pre2023Mean, bc.emDashPer1kWords?.post2023Mean, bc.emDashPer1kWords?.status, 8],
      [t('preflight.styloClaimHedge'), t('preflight.styloClaimHedgeDesc'), bc.claimToHedgeRatio?.manuscript, bc.claimToHedgeRatio?.pre2023Mean, bc.claimToHedgeRatio?.post2023Mean, bc.claimToHedgeRatio?.status, 5],
      [t('preflight.styloWe'), t('preflight.styloWeDesc'), bc.firstPersonWePer1k?.manuscript, bc.firstPersonWePer1k?.pre2023Mean, bc.firstPersonWePer1k?.post2023Mean, bc.firstPersonWePer1k?.status, 40],
    ];
    for (const [lbl, desc, msV, preV, postV, status, maxS] of specs) {
      const card = el('div', 'stylo-card');
      const head = el('div', 'stylo-head');
      head.appendChild(el('strong', '', lbl));
      head.appendChild(el('span', `pill ${status === 'IN_BAND' || status === 'WITHIN_BAND' ? 'pill-good' : 'pill-warn'}`, tv(status || 'N/A')));
      card.appendChild(head);
      card.appendChild(createComparisonSvg(msV, preV, postV, maxS));
      const meta = el('div', 'stylo-meta');
      meta.appendChild(el('span', '', `${t('preflight.styloPaper')}: ${msV ?? 'n/a'}`));
      meta.appendChild(el('span', 'txt-good', `${t('preflight.styloPre')}: ${preV ?? 'n/a'}`));
      if (postV !== null && postV !== undefined) {
        meta.appendChild(el('span', 'txt-warn', `${t('preflight.styloPost')}: ${postV}`));
      }
      card.appendChild(meta);
      card.appendChild(el('p', 'stylo-desc', desc));
      styloEl.appendChild(card);
    }

    renderPost2023TrendCard(deai);

    if (cavEl) {
      if (Array.isArray(deai.empiricalCaveats) && deai.empiricalCaveats.length > 0) {
        cavEl.classList.remove('is-hidden');
        cavEl.replaceChildren();
        cavEl.appendChild(el('strong', '', t('preflight.caveatPrefix')));
        cavEl.appendChild(document.createTextNode(localizeStory('caveat', deai.empiricalCaveats[0])));
      } else {
        cavEl.classList.add('is-hidden');
      }
    }
  }
}

async function loadMethodsMatrix() {
  const params = new URLSearchParams();
  if (state.methodsTierFilter) params.set('tier', state.methodsTierFilter);
  if (state.methodsQuery) params.set('q', state.methodsQuery);
  const qs = params.toString();
  const data = await apiGet(`/api/deai/methods${qs ? `?${qs}` : ''}`);
  state.methodsData = data;
  renderMethodsTable(data);
}

function renderMethodsTable(data) {
  const tbody = document.getElementById('methods-table-body');
  const countTag = document.getElementById('methods-count-tag');
  if (!tbody) return;
  tbody.replaceChildren();
  const list = data?.methods || [];
  if (countTag) {
    countTag.textContent = t('preflight.methodsCount', {
      shown: list.length,
      total: data?.totalAvailable ?? 28,
    });
  }

  if (list.length === 0) {
    const tr = document.createElement('tr');
    const td = el('td', 'txt-muted', t('preflight.methodsEmpty'));
    td.colSpan = 4;
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const m of list) {
    const loc = localizeMethod(m);
    const tr = document.createElement('tr');
    const tdTier = document.createElement('td');
    tdTier.appendChild(el('span', `pill ${verdictToneClass(m.tier)}`, tv(m.tier)));
    tr.appendChild(tdTier);

    const tdName = document.createElement('td');
    tdName.appendChild(el('strong', '', loc.name));
    tdName.appendChild(el('div', 'txt-muted', loc.mechanism));
    tr.appendChild(tdName);

    const tdImpact = document.createElement('td');
    tdImpact.appendChild(el('div', '', loc.impact));
    const ratingCode = String(m.academic_integrity_rating || '').trim();
    if (ratingCode) {
      const badgeWrap = el('div', 'pill-wrap method-rating-badges');
      badgeWrap.appendChild(el('span', `pill ${verdictToneClass(ratingCode)}`, loc.integrityLabel || tv(ratingCode)));
      tdImpact.appendChild(badgeWrap);
    }
    tr.appendChild(tdImpact);

    const tdWhy = document.createElement('td');
    tdWhy.appendChild(el('div', '', loc.verdict));
    if (Array.isArray(m.evidence_citations) && m.evidence_citations.length > 0) {
      tdWhy.appendChild(el('div', 'txt-muted', m.evidence_citations.slice(0, 2).join('; ')));
    }
    tr.appendChild(tdWhy);
    tbody.appendChild(tr);
  }
}

/* ===========================
   TAB 3: REVIEW & VERDICT
   =========================== */

function renderRoundtableViews(report, r1Ballots, r3BySeat, venueSpec) {
  const trace = report.roundtableTrace || { eventsCount: 0, killCamStrikes: 0, positionFlips: [], events: [] };
  const events = Array.isArray(trace.events) ? trace.events : [];
  const flips = Array.isArray(trace.positionFlips) ? trace.positionFlips : [];
  const flipBySeat = new Map();
  for (const fl of flips) {
    flipBySeat.set(fl.seatId, fl);
  }

  const rtMeta = document.getElementById('drawer-roundtable-meta');
  if (rtMeta) {
    rtMeta.textContent = t('review.roundtableMeta', {
      events: trace.eventsCount ?? events.length,
      strikes: trace.killCamStrikes ?? 0,
      flips: flips.length,
    });
  }

  // Seat roster status chips beside mode bar
  const roster = document.getElementById('rt-roster-strip');
  if (roster) {
    roster.replaceChildren();
    for (const b of r1Ballots) {
      const b3 = r3BySeat.get(b.seatId);
      const hasFlip = flipBySeat.has(b.seatId)
        || (Number.isInteger(b3?.mathGateBallot?.overallScore) && b3.mathGateBallot.overallScore !== b.mathGateBallot?.overallScore);
      const activeRating = b3?.venueNative?.primaryRating ?? b.venueNative?.primaryRating;
      const activeGate = b3?.mathGateBallot?.overallScore ?? b.mathGateBallot?.overallScore;
      const rInfo = formatNativeRating(activeRating, venueSpec, activeGate);
      const chip = el('span', `rt-roster-chip${hasFlip ? ' is-flipped' : ''}`);
      chip.appendChild(el('span', 'rt-avatar sm', getSeatMonogram(b.seatId, b.roleTitle)));
      chip.appendChild(el('span', '', `${rInfo.valueText}${hasFlip ? ' *' : ''}`));
      roster.appendChild(chip);
    }
  }

  // Flip callout strip
  const r1BySeat = new Map(r1Ballots.map((b) => [b.seatId, b]));
  const formatFlipTransition = (seatId, fromScore, toScore) => {
    const b1 = r1BySeat.get(seatId);
    const b3 = r3BySeat.get(seatId);
    const n1 = b1?.venueNative?.primaryRating;
    const n3 = b3?.venueNative?.primaryRating;
    if (n1 !== undefined && n1 !== null && n3 !== undefined && n3 !== null) {
      return `${formatNativeRating(n1, venueSpec, fromScore).valueText} \u2192 ${formatNativeRating(n3, venueSpec, toScore).valueText}`;
    }
    return `${fmtSigned(fromScore)} \u2192 ${fmtSigned(toScore)}`;
  };

  const flipsEl = document.getElementById('flip-callouts');
  if (flipsEl) {
    flipsEl.replaceChildren();
    for (const fl of flips) {
      const fb = el('div', 'flip-banner');
      fb.appendChild(el('span', 'pill pill-good', t('review.flipTag')));
      const roleName = getSeatLabel(fl.seatId, fl.seatId);
      fb.appendChild(el('strong', '', `${roleName}: ${formatFlipTransition(fl.seatId, fl.fromScore, fl.toScore)}`));
      if (fl.triggerSeq) {
        const jBtn = el('button', 'quote-jump-btn', t('review.triggerSeqBtn', { seq: fl.triggerSeq }));
        jBtn.type = 'button';
        jBtn.addEventListener('click', () => jumpToRoundtableSeq(fl.triggerSeq));
        fb.appendChild(jBtn);
      }
      fb.appendChild(el('span', '', fl.triggerReason || ''));
      flipsEl.appendChild(fb);
    }
  }

  // View 1: room-dev Editorial Discussion Stream
  const chatEl = document.getElementById('roundtable-chat');
  if (chatEl) {
    chatEl.replaceChildren();
    const r1Subs = events.filter((e) => e.type === 'submission' && e.phase === 'r1_blind');
    const sealEv = events.find((e) => e.type === 'r1_sealed');
    const r2Events = events.filter((e) =>
      e.type === 'gate_blocked' || (e.type === 'submission' && e.phase === 'r2_cross_exam')
    );
    const r3FlipEvents = events.filter((e) => e.type === 'position_flipped' && e.positionFlip);
    const acEv = events.find((e) => e.type === 'submission' && e.phase === 'ac_meta');

    if (!sealEv && r2Events.length === 0 && r3FlipEvents.length === 0 && r1Subs.length === 0) {
      chatEl.appendChild(el('div', 'txt-muted', t('review.roundtableEmpty')));
    } else {
      // Round 1: Compact Seal Strip with collapsible one-line summaries
      const sep1 = el('div', 'rt-round-sep');
      sep1.appendChild(el('span', 'rt-round-badge', t('review.rtRound1Sep')));
      chatEl.appendChild(sep1);

      const sealStrip = el('div', 'rt-seal-strip');
      if (sealEv) sealStrip.id = `rt-seq-${sealEv.seq}`;
      const hashShort = String(sealEv?.sealSha256 || report.seal?.sealSha256 || 'sealed').slice(0, 16);
      sealStrip.appendChild(el('div', 'rt-seal-summary', t('review.rtSealCompact', {
        count: sealEv?.seatCount ?? r1Ballots.length,
        hash: hashShort,
      })));

      if (r1Ballots.length > 0) {
        const det = el('details', 'quiet-details');
        det.appendChild(el('summary', '', t('review.rtToggleR1Ballots', { count: r1Ballots.length })));
        const list = el('div', 'rt-r1-mini-list');
        r1Ballots.forEach((b, idx) => {
          const rInfo = formatNativeRating(b.venueNative?.primaryRating, venueSpec, b.mathGateBallot?.overallScore);
          const row = el('div', 'rt-r1-mini-row');
          row.appendChild(el('span', 'rt-avatar sm', getSeatMonogram(b.seatId, b.roleTitle)));
          row.appendChild(el('strong', '', `#${idx + 1} ${getSeatLabel(b.seatId, b.roleTitle)}`));
          row.appendChild(el('span', `or-rating-badge ${rInfo.toneClass}`, rInfo.valueText));
          const oneLiner = b.mathGateBallot?.findings?.[0]?.summary || b.venueNative?.sections?.Summary || '';
          if (oneLiner) row.appendChild(el('span', 'txt-muted', oneLiner.slice(0, 140)));
          list.appendChild(row);
        });
        det.appendChild(list);
        sealStrip.appendChild(det);
      }
      chatEl.appendChild(sealStrip);

      // Round 2: Cross-Examination Protagonist Stream
      if (r2Events.length > 0) {
        const sep2 = el('div', 'rt-round-sep');
        sep2.appendChild(el('span', 'rt-round-badge', t('review.rtRound2Sep')));
        chatEl.appendChild(sep2);

        for (const ev of r2Events) {
          const roleName = getSeatLabel(ev.seatId, ev.seatId);
          if (ev.type === 'gate_blocked') {
            const row = el('div', 'rt-row is-killcam');
            row.id = `rt-seq-${ev.seq}`;
            row.appendChild(el('div', 'rt-avatar', getSeatMonogram(ev.seatId, roleName)));
            const col = el('div', 'rt-col');
            const meta = el('div', 'rt-meta');
            const gatesLabel = (ev.killCam?.gates || []).map((g) => g.toUpperCase()).join(' · ') || 'FLUFF';
            meta.appendChild(el('span', 'killcam-stamp', `${t('review.killCamStamp')} · ${gatesLabel}`));
            meta.appendChild(el('span', 'rt-seat-name', roleName));
            meta.appendChild(el('span', 'rt-seq-tag', `#${ev.seq}`));
            col.appendChild(meta);

            const struckWrap = el('div', 'struck-draft md-body');
            struckWrap.appendChild(renderSafeMarkdown(ev.killCam?.attemptedText || ev.body || '', {
              onAnchorClick: (anc) => openAnchorInspector(anc),
              onQuoteJump: (seq) => jumpToRoundtableSeq(seq),
              formatJumpLabel: (seq) => t('review.jumpToSeq', { seq }),
            }));
            col.appendChild(struckWrap);
            if (Array.isArray(ev.violations) && ev.violations.length > 0) {
              col.appendChild(el('div', 'txt-bad', `${t('review.killCamReasonPrefix')}${ev.violations.map((v) => v.message).join(' | ')}`));
            }
            row.appendChild(col);
            chatEl.appendChild(row);
            continue;
          }

          const row = el('div', 'rt-row');
          row.id = `rt-seq-${ev.seq}`;
          row.appendChild(el('div', 'rt-avatar', getSeatMonogram(ev.seatId, roleName)));
          const col = el('div', 'rt-col');
          const meta = el('div', 'rt-meta');
          meta.appendChild(el('span', 'rt-seat-name', roleName));
          meta.appendChild(el('span', 'subtle-tag', te(ev.phase)));
          meta.appendChild(el('span', 'rt-seq-tag', `#${ev.seq}`));
          for (const q of ev.verifiedQuotes || []) {
            const qBtn = el('button', 'quote-jump-btn', `${t('review.quoteSeqBtn', { seq: q.seq })} ${q.verified ? 'OK' : 'WARN'}`);
            qBtn.type = 'button';
            qBtn.addEventListener('click', () => jumpToRoundtableSeq(q.seq));
            meta.appendChild(qBtn);
          }
          col.appendChild(meta);

          const body = el('div', 'rt-body md-body');
          body.appendChild(renderSafeMarkdown(ev.body || '', {
            onAnchorClick: (anc) => openAnchorInspector(anc),
            onQuoteJump: (seq) => jumpToRoundtableSeq(seq),
            formatJumpLabel: (seq) => t('review.jumpToSeq', { seq }),
          }));
          col.appendChild(body);
          row.appendChild(col);
          chatEl.appendChild(row);
        }
      }

      // Round 3: Position Flips & Final Votes
      if (r3FlipEvents.length > 0) {
        const sep3 = el('div', 'rt-round-sep');
        sep3.appendChild(el('span', 'rt-round-badge', t('review.rtRound3Sep')));
        chatEl.appendChild(sep3);

        for (const ev of r3FlipEvents) {
          const fl = ev.positionFlip;
          const roleName = getSeatLabel(fl.seatId, fl.seatId);
          const row = el('div', 'rt-row is-flip');
          row.id = `rt-seq-${ev.seq}`;
          row.appendChild(el('div', 'rt-avatar', getSeatMonogram(fl.seatId, roleName)));
          const col = el('div', 'rt-col');
          const meta = el('div', 'rt-meta');
          meta.appendChild(el('span', 'pill pill-accent', t('review.flipTag')));
          meta.appendChild(el('span', 'rt-seat-name', `${roleName} (${formatFlipTransition(fl.seatId, fl.fromScore, fl.toScore)})`));
          meta.appendChild(el('span', 'rt-seq-tag', `#${ev.seq}`));
          if (fl.triggerSeq) {
            const jBtn = el('button', 'quote-jump-btn', t('review.triggerSeqBtn', { seq: fl.triggerSeq }));
            jBtn.type = 'button';
            jBtn.addEventListener('click', () => jumpToRoundtableSeq(fl.triggerSeq));
            meta.appendChild(jBtn);
          }
          col.appendChild(meta);
          col.appendChild(el('div', 'rt-body', fl.triggerReason || ''));
          row.appendChild(col);
          chatEl.appendChild(row);
        }
      }

      // AC Closing Meta Summary
      if (acEv) {
        const sep4 = el('div', 'rt-round-sep');
        sep4.appendChild(el('span', 'rt-round-badge', t('review.rtRoundMetaSep')));
        chatEl.appendChild(sep4);

        const sumCard = el('div', 'rt-summary-card');
        sumCard.id = `rt-seq-${acEv.seq}`;
        const head = el('div', 'rt-meta');
        head.appendChild(el('span', 'rt-avatar sm', 'AC'));
        head.appendChild(el('span', 'rt-seat-name', 'Area Chair'));
        head.appendChild(el('span', 'pill pill-info', tv(report.mathGate?.verdict || report.status)));
        head.appendChild(el('span', 'rt-seq-tag', `#${acEv.seq}`));
        sumCard.appendChild(head);
        const body = el('div', 'rt-body md-body');
        body.appendChild(renderSafeMarkdown(acEv.body || report.acMetaReview?.summary || '', {
          onAnchorClick: (anc) => openAnchorInspector(anc),
          onQuoteJump: (seq) => jumpToRoundtableSeq(seq),
          formatJumpLabel: (seq) => t('review.jumpToSeq', { seq }),
        }));
        sumCard.appendChild(body);
        chatEl.appendChild(sumCard);
      }
    }
  }

  // View 2: Side-by-Side Arena Comparison
  const arenaEl = document.getElementById('roundtable-arena');
  if (arenaEl) {
    arenaEl.replaceChildren();
    for (let i = 0; i < r1Ballots.length; i += 1) {
      const b = r1Ballots[i];
      const b3 = r3BySeat.get(b.seatId);
      const roleName = getSeatLabel(b.seatId, b.roleTitle);
      const r1Info = formatNativeRating(b.venueNative?.primaryRating, venueSpec, b.mathGateBallot?.overallScore);
      const finalRating = b3?.venueNative?.primaryRating ?? b.venueNative?.primaryRating;
      const finalGate = b3?.mathGateBallot?.overallScore ?? b.mathGateBallot?.overallScore;
      const r3Info = formatNativeRating(finalRating, venueSpec, finalGate);
      const flipped = finalGate !== b.mathGateBallot?.overallScore || finalRating !== b.venueNative?.primaryRating;
      const findings = b.mathGateBallot?.findings || [];
      const r2Msgs = events.filter((e) => e.type === 'submission' && e.phase === 'r2_cross_exam' && e.seatId === b.seatId);

      const col = el('article', 'rt-arena-col');
      const head = el('div', 'rt-arena-col-head');
      head.appendChild(el('div', 'rt-avatar', getSeatMonogram(b.seatId, roleName)));
      const titleBox = el('div', 'rt-arena-col-title');
      titleBox.appendChild(el('strong', '', `#${i + 1} ${roleName}`));
      titleBox.appendChild(el('span', 'txt-muted', flipped ? t('review.flipTag') : t('review.rtNoFlipShort')));
      head.appendChild(titleBox);
      col.appendChild(head);

      const body = el('div', 'rt-arena-col-body');
      const sRow1 = el('div', 'rt-arena-stat-row');
      sRow1.appendChild(el('span', 'txt-muted', `${t('review.rtArenaInitial')} / ${t('review.rtArenaFinal')}`));
      sRow1.appendChild(el('span', `or-rating-badge ${r3Info.toneClass}`, flipped ? `${r1Info.valueText} \u2192 ${r3Info.valueText}` : r3Info.valueText));
      body.appendChild(sRow1);

      const sRow2 = el('div', 'rt-arena-stat-row');
      sRow2.appendChild(el('span', 'txt-muted', t('review.rtArenaConcerns')));
      sRow2.appendChild(el('strong', '', `${findings.length}`));
      body.appendChild(sRow2);

      if (findings.length > 0) {
        body.appendChild(el('div', '', findings[0].summary));
      } else {
        body.appendChild(el('div', 'txt-good', t('review.noDefectsNote')));
      }

      const cxWrap = el('div', '');
      cxWrap.appendChild(el('div', 'or-section-label', t('review.rtArenaCrossExam')));
      if (r2Msgs.length > 0) {
        cxWrap.appendChild(el('div', 'txt-muted', String(r2Msgs[0].body || '').replace(/<<ROOM:[^>]+>>/g, '').trim().slice(0, 220)));
      } else {
        cxWrap.appendChild(el('div', 'txt-muted', t('review.rtArenaNoCross')));
      }
      body.appendChild(cxWrap);

      body.appendChild(el('div', 'or-flip-box', `${t('review.flipIfLabel')}${b.mathGateBallot?.flipIf || 'n/a'}`));
      col.appendChild(body);
      arenaEl.appendChild(col);
    }
  }

  // View 3: Complete Raw Audit Log
  const timelineEl = document.getElementById('roundtable-timeline');
  if (timelineEl) {
    timelineEl.replaceChildren();
    if (events.length === 0) {
      timelineEl.appendChild(el('div', 'txt-muted', t('review.roundtableEmpty')));
    }
    for (const ev of events) {
      const card = el('div', `tl-card${ev.type === 'gate_blocked' ? ' tl-card-killcam' : ev.type === 'position_flipped' ? ' tl-card-flip' : ev.type === 'r1_sealed' ? ' tl-card-seal' : ''}`);
      card.id = `rt-log-seq-${ev.seq}`;
      const head = el('div', 'tl-head');
      head.appendChild(el('span', 'subtle-tag', `#${ev.seq}`));
      head.appendChild(el('code', '', ev.type || 'event'));
      if (ev.phase) head.appendChild(el('span', 'pill pill-accent', te(ev.phase)));
      if (ev.seatId) head.appendChild(el('strong', '', getSeatLabel(ev.seatId, ev.seatId)));
      card.appendChild(head);

      if (ev.type === 'r1_sealed') {
        card.appendChild(el('div', 'txt-muted', t('review.r1SealBody', {
          count: ev.seatCount,
          hash: String(ev.sealSha256 || '').slice(0, 20),
        })));
      } else if (ev.type === 'room_created') {
        card.appendChild(el('div', 'txt-muted', t('review.rtRoomCreated')));
      } else if (ev.type === 'phase_changed') {
        card.appendChild(el('div', 'txt-muted', t('review.rtPhaseChanged', { phase: te(ev.phase || ev.toPhase || '') })));
      } else if (ev.type === 'ac_gate_computed') {
        card.appendChild(el('div', 'txt-muted', t('review.rtAcGateComputed', { verdict: tv(ev.verdict || report.mathGate?.verdict || '') })));
      } else if (ev.type === 'room_closed') {
        card.appendChild(el('div', 'txt-muted', t('review.rtRoomClosed')));
      } else if (ev.type === 'position_flipped' && ev.positionFlip) {
        card.appendChild(el('div', '', `${fmtSigned(ev.positionFlip.fromScore)} \u2192 ${fmtSigned(ev.positionFlip.toScore)}: ${ev.positionFlip.triggerReason}`));
      } else if (ev.type === 'gate_blocked') {
        card.appendChild(el('div', 'txt-bad', (ev.violations || []).map((v) => v.message).join(' | ') || ev.body || ''));
      } else if (ev.body) {
        card.appendChild(el('div', 'txt-muted', String(ev.body).slice(0, 280)));
      }
      timelineEl.appendChild(card);
    }
  }
}

function renderReviewTab(report) {
  const empty = document.getElementById('review-empty');
  const content = document.getElementById('review-content');
  const hero = document.getElementById('verdict-hero');
  if (!empty || !content || !hero) return;

  if (!report || (!report.mathGate && !report.r1BlindBallots?.length)) {
    empty.classList.remove('is-hidden');
    content.classList.add('is-hidden');
    return;
  }

  empty.classList.add('is-hidden');
  content.classList.remove('is-hidden');

  const mg = report.mathGate;
  const ac = report.acMetaReview;
  const venueSpec = report.venueSpec || state.venues.find((v) => v.id === report.venue?.id) || null;
  const venueName = report.venue?.name || venueSpec?.name || 'CS CORE A*';
  const subfieldRaw = report.venue?.subfield || venueSpec?.subfield || '';
  const subfieldLoc = subfieldRaw ? t(`subfields.${subfieldRaw}`) : '';
  const subfieldLabel = subfieldLoc && !subfieldLoc.startsWith('subfields.') ? subfieldLoc : (subfieldRaw || 'CS');
  const verdict = mg?.verdict || report.status;
  const nativeDec = mg?.venueNativeDecision || ac?.venueNativeDecision || report.status;
  const r1Ballots = report.r1BlindBallots || [];
  const r3BySeat = new Map((report.r3FinalBallots || []).map((b) => [b.seatId, b]));
  const flipCount = (report.roundtableTrace?.positionFlips || []).length;
  const msMetrics = report.manuscript?.metrics || {};
  const blindingText = te(venueSpec?.hardGates?.blinding || 'double-blind');
  const pagesLabel = (msMetrics.exactPdfPages && msMetrics.exactPdfPages > (msMetrics.estimatedBodyPages || 0) + 0.5)
    ? `${msMetrics.estimatedBodyPages} / ${msMetrics.exactPdfPages}p`
    : (msMetrics.estimatedBodyPages ? `${msMetrics.estimatedBodyPages}p` : '');

  hero.replaceChildren();

  // OpenReview Paper Forum Header
  const forumHeader = el('div', 'or-forum-header');
  const top = el('div', 'or-forum-title-row');
  top.appendChild(el('h2', 'or-paper-title', report.manuscript?.title || report.dossier?.title || 'Reviewed Manuscript'));

  const decWrap = el('div', 'or-decision-wrap');
  decWrap.appendChild(el('span', `pill pill-lg ${verdictToneClass(verdict)}`, tv(verdict)));
  if (nativeDec && nativeDec !== verdict) {
    decWrap.appendChild(el('span', 'subtle-tag', nativeDec));
  }
  top.appendChild(decWrap);
  forumHeader.appendChild(top);

  const metaBar = el('div', 'or-forum-meta-bar');
  const reviewersCountText = state.lang === 'zh-CN'
    ? t('review.reviewersDrawerTitle', { count: r1Ballots.length })
    : `${r1Ballots.length} reviewer${r1Ballots.length === 1 ? '' : 's'}`;
  const metaItems = [
    `${venueName} · ${subfieldLabel}`,
    blindingText,
    pagesLabel,
    reviewersCountText,
  ].filter(Boolean);
  metaItems.forEach((txt, idx) => {
    if (idx > 0) metaBar.appendChild(el('span', 'or-meta-sep', '·'));
    metaBar.appendChild(el('span', 'or-meta-item', txt));
  });
  forumHeader.appendChild(metaBar);
  hero.appendChild(forumHeader);

  if (report.demoMeta?.forcedPastTier0ForShowcase) {
    const fWrap = el('div', 'or-forced-wrap');
    fWrap.appendChild(el('div', 'calm-banner calm-banner-warn', t('review.forcedNotice')));
    hero.appendChild(fWrap);
  }

  const evalBySeatGlobal = new Map((mg?.seatEvaluations || []).map((s) => [s.seatId, s]));
  const auditBySeatGlobal = mg?.qualityAudit?.bySeatId || {};

  if (mg) {
    const effectiveBallots = (Array.isArray(report.r3FinalBallots) && report.r3FinalBallots.length > 0)
      ? report.r3FinalBallots
      : r1Ballots;
    const scaleSpec = Array.isArray(venueSpec?.reviewForm?.primaryRating?.scale)
      ? venueSpec.reviewForm.primaryRating.scale
      : [];
    const isNumericVenueScale = scaleSpec.length > 0 && scaleSpec.every((x) => typeof x === 'number');
    const nativeMax = isNumericVenueScale ? Math.max(...scaleSpec) : null;
    const evalBySeat = evalBySeatGlobal;

    const hasDenoising = Number.isFinite(Number(mg.qualityWeightedMean)) && Boolean(mg.qualityAudit);
    const hasCalibration = Number.isFinite(Number(mg.acceptProbability));
    const useDenoised = hasDenoising && state.scoreViewMode !== 'raw';

    const seatStats = effectiveBallots.map((b, idx) => {
      const mb = b.mathGateBallot || {};
      const seatEval = evalBySeat.get(b.seatId);
      const rawConf = Number(seatEval?.confidence ?? mb.confidence ?? b.venueNative?.confidence ?? 3);
      const conf = Number.isFinite(rawConf) ? Math.max(1, Math.min(5, Math.round(rawConf))) : 3;
      const calScore = Number.isFinite(Number(seatEval?.effectiveScore))
        ? Number(seatEval.effectiveScore)
        : Number(mb.overallScore);
      const rawNative = b.venueNative?.primaryRating;
      const nativeNum = (isNumericVenueScale && rawNative !== undefined && rawNative !== null && Number.isFinite(Number(rawNative)))
        ? Number(rawNative)
        : null;
      const effWeight = Number.isFinite(Number(seatEval?.effectiveWeight)) && Number(seatEval.effectiveWeight) > 0
        ? Number(seatEval.effectiveWeight)
        : conf;
      const qScore = Number.isFinite(Number(seatEval?.qualityScore)) ? Number(seatEval.qualityScore) : 1;
      return {
        label: `#${idx + 1}`,
        seatId: b.seatId,
        conf,
        effWeight,
        qScore,
        calScore: Number.isFinite(calScore) ? calScore : 0,
        nativeNum,
      };
    });

    const hasAllNative = isNumericVenueScale
      && seatStats.length > 0
      && seatStats.every((s) => s.nativeNum !== null);

    let confSum = 0;
    let calWeightedSum = 0;
    let nativeWeightedSum = 0;
    let effWeightSum = 0;
    let calDenoisedSum = 0;
    let nativeDenoisedSum = 0;
    let minNative = Infinity;
    let maxNative = -Infinity;
    for (const s of seatStats) {
      confSum += s.conf;
      calWeightedSum += s.calScore * s.conf;
      effWeightSum += s.effWeight;
      calDenoisedSum += s.calScore * s.effWeight;
      if (s.nativeNum !== null) {
        nativeWeightedSum += s.nativeNum * s.conf;
        nativeDenoisedSum += s.nativeNum * s.effWeight;
        if (s.nativeNum < minNative) minNative = s.nativeNum;
        if (s.nativeNum > maxNative) maxNative = s.nativeNum;
      }
    }
    const rawCalVal = Number.isFinite(Number(mg.confidenceWeightedMean))
      ? Number(mg.confidenceWeightedMean)
      : (confSum > 0 ? calWeightedSum / confSum : 0);
    const denCalVal = Number.isFinite(Number(mg.qualityWeightedMean))
      ? Number(mg.qualityWeightedMean)
      : rawCalVal;
    const activeCalVal = useDenoised ? denCalVal : rawCalVal;
    const calRounded = Number(activeCalVal.toFixed(1)) || 0;
    const calStr = `${calRounded > 0 ? '+' : ''}${calRounded.toFixed(1)}`;
    const nativeRawVal = (hasAllNative && confSum > 0) ? (nativeWeightedSum / confSum) : null;
    const nativeDenVal = (hasAllNative && effWeightSum > 0) ? (nativeDenoisedSum / effWeightSum) : nativeRawVal;
    const activeNativeVal = useDenoised ? nativeDenVal : nativeRawVal;
    const nativeSpread = hasAllNative ? Number((maxNative - minNative).toFixed(1)) : null;
    const flaggedCount = mg.qualityAudit?.flaggedSeatCount ?? 0;

    // Slim Denoising Toggle + Calibrated P(Accept) / Tier Strip
    if (hasDenoising || hasCalibration) {
      const toolbar = el('div', 'or-gate-toolbar');
      if (hasDenoising) {
        const seg = el('div', 'topbar-seg');
        seg.setAttribute('role', 'tablist');
        const btnDen = el('button', `topbar-seg-btn${useDenoised ? ' is-active' : ''}`, t('review.scoreModeDenoised'));
        btnDen.type = 'button';
        btnDen.setAttribute('role', 'tab');
        btnDen.setAttribute('aria-selected', String(useDenoised));
        btnDen.addEventListener('click', () => {
          state.scoreViewMode = 'denoised';
          renderReviewTab(state.currentReport);
        });
        const btnRaw = el('button', `topbar-seg-btn${!useDenoised ? ' is-active' : ''}`, t('review.scoreModeRaw'));
        btnRaw.type = 'button';
        btnRaw.setAttribute('role', 'tab');
        btnRaw.setAttribute('aria-selected', String(!useDenoised));
        btnRaw.addEventListener('click', () => {
          state.scoreViewMode = 'raw';
          renderReviewTab(state.currentReport);
        });
        seg.appendChild(btnDen);
        seg.appendChild(btnRaw);
        toolbar.appendChild(seg);
      }

      if (hasCalibration) {
        const calStrip = el('div', 'or-cal-strip');
        const pAcc = Number(mg.acceptProbability);
        const pTone = pAcc >= 0.6 ? 'pill-good' : (pAcc >= 0.35 ? 'pill-warn' : 'pill-bad');
        calStrip.appendChild(el('span', `pill ${pTone}`, t('review.acceptProbLabel', { pct: fmtProbPct(pAcc) })));
        if (mg.tierPrediction) {
          calStrip.appendChild(el('span', `pill ${verdictToneClass(mg.tierPrediction)}`, `${t('review.predictedTierPrefix')}${tv(mg.tierPrediction)}`));
        }
        const tp = mg.tierProbabilities;
        if (tp && typeof tp === 'object') {
          calStrip.appendChild(el('span', 'subtle-tag', t('review.tierProbLine', {
            oral: fmtProbPct(tp.oral, 0),
            spot: fmtProbPct(tp.spotlight, 0),
            poster: fmtProbPct(tp.poster, 0),
            reject: fmtProbPct(tp.reject, 0),
          })));
        }
        toolbar.appendChild(calStrip);
      }
      hero.appendChild(toolbar);
    }

    // Collect exact rubric dimension names hitting globalDMin
    const dMin = Number.isFinite(Number(mg.globalDMin)) ? Number(mg.globalDMin) : 0;
    const dimFloorMap = new Map();
    if (mg.dimensionFloors && typeof mg.dimensionFloors === 'object') {
      for (const [k, v] of Object.entries(mg.dimensionFloors)) {
        if (Number.isFinite(Number(v))) dimFloorMap.set(k, Number(v));
      }
    } else {
      for (const b of effectiveBallots) {
        for (const [k, v] of Object.entries(b.mathGateBallot?.dimensions || {})) {
          const num = Number(v);
          if (!Number.isFinite(num)) continue;
          if (!dimFloorMap.has(k) || num < dimFloorMap.get(k)) dimFloorMap.set(k, num);
        }
      }
    }
    const lowestDimKeys = [...dimFloorMap.entries()]
      .filter(([, v]) => v === dMin)
      .map(([k]) => k);
    const lowestDimNames = lowestDimKeys.map((k) => tDim(k));
    const listSep = state.lang === 'zh-CN' ? ' / ' : ', ';
    let dimsDisplay = t('review.metricDMinAllHigh');
    if (lowestDimNames.length > 0 && dMin < 3) {
      const shown = lowestDimNames.slice(0, 3).join(listSep);
      const extraCount = lowestDimNames.length - 3;
      dimsDisplay = extraCount > 0 ? `${shown}${t('review.metricDMinMore', { count: extraCount })}` : shown;
    }

    const metricsBar = el('div', 'verdict-metrics');

    const m1Label = hasDenoising
      ? (useDenoised ? t('review.metricMeanDenoised') : t('review.metricMeanRaw'))
      : t('review.metricMean');
    const m1Val = hasAllNative && activeNativeVal !== null
      ? `${activeNativeVal.toFixed(1)} / ${nativeMax}`
      : calStr;
    let m1Sub;
    if (hasDenoising && useDenoised && flaggedCount > 0) {
      const rawRef = hasAllNative && nativeRawVal !== null ? `${nativeRawVal.toFixed(1)}/${nativeMax}` : fmtSignedFixed(rawCalVal, 2);
      const deltaRef = hasAllNative && nativeDenVal !== null && nativeRawVal !== null
        ? fmtSignedFixed(nativeDenVal - nativeRawVal, 2)
        : fmtSignedFixed(mg.meanDeltaFromDenoising ?? (denCalVal - rawCalVal), 2);
      m1Sub = t('review.metricDenoisedDelta', { raw: rawRef, delta: deltaRef, flagged: flaggedCount });
    } else if (hasDenoising && !useDenoised) {
      const denRef = hasAllNative && nativeDenVal !== null ? `${nativeDenVal.toFixed(1)}/${nativeMax}` : fmtSignedFixed(denCalVal, 2);
      m1Sub = t('review.metricRawVsDenoised', { denoised: denRef, cal: calStr });
    } else {
      m1Sub = hasAllNative
        ? t('review.metricMeanSubNative', { cal: calStr })
        : t('review.metricMeanSubCal');
    }

    const m2Val = hasAllNative && nativeSpread !== null
      ? t('review.metricSpreadPts', { spread: nativeSpread })
      : String(mg.scoreSpread ?? 0);
    const m2Tag = hasAllNative
      ? (minNative === maxNative
        ? t('review.metricSpreadAllSame', { score: `${minNative}/${nativeMax}` })
        : t('review.metricSpreadRange', { min: `${minNative}/${nativeMax}`, max: `${maxNative}/${nativeMax}` }))
      : '';

    const metricDefs = [
      {
        label: m1Label,
        value: m1Val,
        tag: '',
        cls: activeCalVal >= 0.5 ? 'txt-good' : 'txt-bad',
        sub: m1Sub,
      },
      {
        label: t('review.metricSpread'),
        value: m2Val,
        tag: m2Tag,
        cls: mg.arbitrationTriggered ? 'txt-warn' : '',
        sub: t('review.metricSpreadSub'),
      },
      {
        label: t('review.metricDMin'),
        value: `${dMin} / 3`,
        tag: '',
        cls: dMin < 1 ? 'txt-bad' : 'txt-good',
        sub: t('review.metricDMinSub', { dims: dimsDisplay }),
      },
      {
        label: t('review.metricVeto'),
        value: mg.highConfidenceRejectVeto ? t('review.vetoActive') : t('review.vetoNone'),
        tag: '',
        cls: mg.highConfidenceRejectVeto ? 'txt-bad' : 'txt-good',
        sub: t('review.metricVetoSub'),
      },
    ];

    for (const def of metricDefs) {
      const m = el('div', 'metric-item');
      m.appendChild(el('span', 'metric-label', def.label));
      const vRow = el('div', 'metric-value-row');
      vRow.appendChild(el('span', `metric-value ${def.cls}`, def.value));
      if (def.tag) vRow.appendChild(el('span', 'metric-range-tag', def.tag));
      m.appendChild(vRow);
      m.appendChild(el('span', 'metric-sub', def.sub));
      metricsBar.appendChild(m);
    }
    hero.appendChild(metricsBar);

    // Collapsible live formula & explanation breakdown
    if (seatStats.length > 0 && confSum > 0) {
      const details = el('details', 'score-formula-details');
      details.appendChild(el('summary', '', t('review.scoreFormulaToggle')));
      const fBody = el('div', 'score-formula-body');
      const fBox = el('div', 'score-formula-box');
      const weightsExpr = seatStats.map((s) => String(s.conf)).join('+');

      if (hasAllNative && nativeRawVal !== null) {
        const nativeTerms = seatStats.map((s) => `${s.nativeNum}\u00d7${s.conf}`).join(' + ');
        const nativeSumText = Number.isInteger(nativeWeightedSum) ? String(nativeWeightedSum) : nativeWeightedSum.toFixed(1);
        fBox.appendChild(el('div', '', t('review.scoreFormulaNative', {
          venue: venueName,
          terms: nativeTerms,
          weights: weightsExpr,
          num: nativeSumText,
          den: confSum,
          result: nativeRawVal.toFixed(2),
          max: nativeMax,
        })));
      }
      const calTerms = seatStats.map((s) => `${fmtSigned(s.calScore)}\u00d7${s.conf}`).join(' + ');
      const calSumText = Number.isInteger(calWeightedSum) ? String(calWeightedSum) : calWeightedSum.toFixed(1);
      fBox.appendChild(el('div', '', t('review.scoreFormulaCalibrated', {
        terms: calTerms,
        weights: weightsExpr,
        num: calSumText,
        den: confSum,
        result: rawCalVal.toFixed(2),
      })));
      if (hasDenoising && effWeightSum > 0) {
        const denTerms = seatStats.map((s) => `${fmtSigned(s.calScore)}\u00d7${s.effWeight.toFixed(2)}`).join(' + ');
        const denWeights = seatStats.map((s) => s.effWeight.toFixed(2)).join('+');
        fBox.appendChild(el('div', '', t('review.scoreFormulaDenoised', {
          terms: denTerms,
          weights: denWeights,
          result: denCalVal.toFixed(3),
          delta: fmtSignedFixed(mg.meanDeltaFromDenoising ?? (denCalVal - rawCalVal), 3),
        })));
        if (Number.isFinite(Number(mg.denoisedMeanEffectiveScore))) {
          fBox.appendChild(el('div', '', t('review.scoreFormulaCleanMean', {
            clean: fmtSignedFixed(mg.denoisedMeanEffectiveScore, 3),
            eq10: Number.isFinite(Number(mg.denoisedEquivalentRating10)) ? Number(mg.denoisedEquivalentRating10).toFixed(2) : 'n/a',
          })));
        }
      }
      fBody.appendChild(fBox);

      const notes = el('div', 'score-formula-notes');
      if (Array.isArray(mg.capViolations) && mg.capViolations.length > 0) {
        notes.appendChild(el('div', 'txt-warn', t('review.scoreFormulaClampedNote', { count: mg.capViolations.length })));
      }
      for (const k of ['review.scoreFormulaExplain1', 'review.scoreFormulaExplain2', 'review.scoreFormulaExplain3', 'review.scoreFormulaExplain4']) {
        notes.appendChild(el('div', '', t(k)));
      }
      fBody.appendChild(notes);
      details.appendChild(fBody);
      hero.appendChild(details);
    }
  }

  // OpenReview Meta Review by Area Chair Block
  const metaBlock = el('div', 'or-meta-block');
  const mbHead = el('div', 'or-meta-block-head');
  mbHead.appendChild(el('span', 'or-meta-block-title', t('review.forumMetaLine', { venue: venueName, subfield: subfieldLabel })));
  mbHead.appendChild(el('span', `pill ${verdictToneClass(verdict)}`, tv(verdict)));
  metaBlock.appendChild(mbHead);

  const mbBody = el('div', 'or-meta-block-body');
  if (ac?.summary) {
    const sumField = el('div', 'or-kv-field');
    sumField.appendChild(el('div', 'or-kv-key', 'Meta-Review'));
    sumField.appendChild(el('p', 'ac-summary-text', ac.summary));
    mbBody.appendChild(sumField);
  }
  if (ac?.qualityDenoisingNote) {
    const qNoteField = el('div', 'or-kv-field');
    qNoteField.appendChild(el('div', 'or-kv-key', t('review.denoisingAuditLabel')));
    qNoteField.appendChild(el('div', 'txt-muted', ac.qualityDenoisingNote));
    mbBody.appendChild(qNoteField);
  }
  if (ac?.disagreementResolution) {
    const disField = el('div', 'or-kv-field');
    disField.appendChild(el('div', 'or-kv-key', t('review.disagreementPrefix').replace(/[:\s]+$/, '')));
    disField.appendChild(el('div', 'txt-muted', ac.disagreementResolution));
    mbBody.appendChild(disField);
  }

  const lists = el('div', 'two-col-lists');
  const issuesBox = el('div', 'list-panel');
  issuesBox.appendChild(el('h3', '', t('review.keyIssuesTitle')));
  const weaknesses = ac?.decisiveWeaknesses || [];
  if (weaknesses.length > 0) {
    const ul = el('ul', 'clean-list');
    for (const w of weaknesses) ul.appendChild(el('li', '', w));
    issuesBox.appendChild(ul);
  } else {
    issuesBox.appendChild(el('div', 'txt-muted', t('review.noKeyIssues')));
  }
  lists.appendChild(issuesBox);

  const flipBox = el('div', 'list-panel');
  flipBox.appendChild(el('h3', '', t('review.howToFlipTitle')));
  const flipsAdvice = ac?.whatWouldFlipDecision || [];
  if (flipsAdvice.length > 0) {
    const ul = el('ul', 'clean-list');
    for (const w of flipsAdvice) ul.appendChild(el('li', '', w));
    flipBox.appendChild(ul);
  } else {
    flipBox.appendChild(el('div', 'txt-muted', t('review.noFlipAdvice')));
  }
  lists.appendChild(flipBox);
  mbBody.appendChild(lists);

  const actionRow = el('div', 'row-actions');
  const goReviseBtn = el('button', 'btn btn-secondary', t('review.goToReviseBtn'));
  goReviseBtn.type = 'button';
  goReviseBtn.addEventListener('click', () => {
    switchTab('revise');
  });
  actionRow.appendChild(goReviseBtn);
  mbBody.appendChild(actionRow);
  metaBlock.appendChild(mbBody);
  hero.appendChild(metaBlock);

  // OpenReview Official Single-Column Thread
  const revTitle = document.getElementById('drawer-reviewers-title');
  const revMeta = document.getElementById('drawer-reviewers-meta');
  if (revTitle) revTitle.textContent = t('review.reviewersDrawerTitle', { count: r1Ballots.length });
  if (revMeta) {
    if (flipCount > 0) {
      revMeta.classList.remove('is-hidden');
      revMeta.textContent = t('review.reviewersFlipBadge', { count: flipCount });
    } else {
      revMeta.classList.add('is-hidden');
    }
  }

  const rGrid = document.getElementById('reviewers-grid');
  if (rGrid) {
    rGrid.replaceChildren();
    if (r1Ballots.length === 0) {
      rGrid.appendChild(el('div', 'txt-muted', t('review.reviewersEmpty', { status: report.status })));
    } else {
      r1Ballots.forEach((b, idx) => {
        const bmg = b.mathGateBallot || {};
        const vn = b.venueNative || {};
        const b3 = r3BySeat.get(b.seatId);
        const r3Gate = b3?.mathGateBallot?.overallScore;
        const r3Native = b3?.venueNative?.primaryRating ?? vn.primaryRating;
        const flipped = Number.isInteger(r3Gate) && r3Gate !== bmg.overallScore;
        const roleLabel = getSeatLabel(b.seatId, b.roleTitle);

        const r1Info = formatNativeRating(vn.primaryRating, venueSpec, bmg.overallScore);
        const r3Info = formatNativeRating(r3Native, venueSpec, r3Gate ?? bmg.overallScore);
        const activeInfo = flipped ? r3Info : r1Info;

        const card = el('article', `or-review-card${flipped ? ' is-flipped' : ''}`);
        const head = el('div', 'or-review-head');
        const titleRow = el('div', 'or-review-title-row');
        titleRow.appendChild(el('div', 'or-review-title', t('review.officialReviewBy', { num: idx + 1, role: roleLabel })));
        titleRow.appendChild(el('div', 'or-engine-meta', `${t('review.modelMetaPrefix')}${b.model || 'offline'}`));
        head.appendChild(titleRow);

        const metaBadges = el('div', 'or-meta-badges');
        metaBadges.appendChild(el('span', `or-rating-badge ${activeInfo.toneClass}`, `${t('review.venueRatingLabel', { venue: venueName })}: ${activeInfo.fullText}`));
        metaBadges.appendChild(el('span', 'subtle-tag', `${t('review.confidenceLabel')}: ${bmg.confidence ?? '?'} / 5`));

        const seatEval = evalBySeatGlobal.get(b.seatId) || null;
        const seatAudit = auditBySeatGlobal[b.seatId] || null;
        const qScore = seatEval?.qualityScore ?? seatAudit?.qualityScore ?? null;
        const qTier = seatEval?.qualityTier || seatAudit?.qualityTier || null;
        const qFlags = Array.isArray(seatEval?.qualityFlags)
          ? seatEval.qualityFlags
          : (Array.isArray(seatAudit?.flags) ? seatAudit.flags : []);
        const qReasons = Array.isArray(seatEval?.qualityReasons)
          ? seatEval.qualityReasons
          : (Array.isArray(seatAudit?.reasons) ? seatAudit.reasons : []);
        const lwProtected = Boolean(seatEval?.loneWolfProtected || seatAudit?.loneWolfProtected);
        const lwReason = seatEval?.loneWolfProtectionReason || seatAudit?.loneWolfProtectionReason || '';
        const aiSlop = seatEval?.aiSlopScore ?? seatAudit?.signals?.aiSlopReview?.aiSlopScore ?? null;
        const downweighted = Boolean(seatEval?.downweighted || seatAudit?.downweighted);
        const excludedClean = Boolean(seatEval?.excludedFromClean || seatAudit?.excludedFromClean || qTier === 'EXCLUDED');

        if (qScore !== null && Number.isFinite(Number(qScore))) {
          const qStr = Number(qScore).toFixed(2);
          if (lwProtected) {
            metaBadges.appendChild(el('span', 'pill pill-info', t('review.seatLoneWolfProtected', { score: qStr })));
          } else if (excludedClean) {
            metaBadges.appendChild(el('span', 'pill pill-bad', t('review.seatQualityExcluded', { score: qStr })));
          } else if (downweighted || qTier === 'LOW_QUALITY' || qFlags.length > 0) {
            metaBadges.appendChild(el('span', 'pill pill-warn', t('review.seatQualityLow', { score: qStr })));
          } else {
            metaBadges.appendChild(el('span', 'subtle-tag', t('review.seatQualityClean', { score: qStr })));
          }
        }

        if (flipped) {
          const fromTxt = vn.primaryRating !== undefined && vn.primaryRating !== null ? r1Info.valueText : fmtSigned(bmg.overallScore);
          const toTxt = r3Native !== undefined && r3Native !== null ? r3Info.valueText : fmtSigned(r3Gate);
          metaBadges.appendChild(el('span', 'pill pill-accent', t('review.flippedScoreLabel', { before: fromTxt, after: toTxt })));
        }
        head.appendChild(metaBadges);
        card.appendChild(head);

        if (lwProtected || excludedClean || downweighted || qFlags.length > 0 || (Number.isFinite(Number(aiSlop)) && Number(aiSlop) >= 25)) {
          const bannerCls = lwProtected
            ? 'or-quality-banner is-lonewolf'
            : (excludedClean ? 'or-quality-banner is-excluded' : 'or-quality-banner');
          const qBanner = el('div', bannerCls);
          const qRow = el('div', 'or-quality-row');
          for (const fl of qFlags) {
            qRow.appendChild(el('span', `pill ${excludedClean ? 'pill-bad' : 'pill-warn'}`, tv(fl)));
          }
          if (Number.isFinite(Number(aiSlop)) && Number(aiSlop) >= 25) {
            qRow.appendChild(el('span', 'pill pill-warn', t('review.seatAiSlopTag', { score: Math.round(Number(aiSlop)) })));
          }
          if (Number.isFinite(Number(seatEval?.qualityWeightMultiplier)) && Number.isFinite(Number(seatEval?.effectiveWeight))) {
            qRow.appendChild(el('span', 'subtle-tag', t('review.seatWeightNote', {
              mult: Number(seatEval.qualityWeightMultiplier).toFixed(2),
              eff: Number(seatEval.effectiveWeight).toFixed(2),
            })));
          }
          if (qRow.childNodes.length > 0) qBanner.appendChild(qRow);
          const detailText = lwProtected && lwReason
            ? lwReason
            : qReasons.slice(0, 2).join(' · ');
          if (detailText) {
            qBanner.appendChild(el('div', 'txt-muted', detailText));
          }
          card.appendChild(qBanner);
        }

        const body = el('div', 'or-review-body');
        const summaryText = vn.sections?.Summary || '';
        if (summaryText) {
          const sSec = el('div', 'or-section');
          sSec.appendChild(el('div', 'or-section-label', t('review.summaryLabel')));
          sSec.appendChild(el('p', 'or-summary-prose', summaryText));
          body.appendChild(sSec);
        }

        const strengths = vn.sections?.Strengths || [];
        if (Array.isArray(strengths) && strengths.length > 0) {
          const stSec = el('div', 'or-section');
          stSec.appendChild(el('div', 'or-section-label', t('review.strengthsLabel')));
          const ul = el('ul', 'clean-list');
          for (const st of strengths) ul.appendChild(el('li', '', st));
          stSec.appendChild(ul);
          body.appendChild(stSec);
        }

        const wSec = el('div', 'or-section');
        wSec.appendChild(el('div', 'or-section-label', t('review.weaknessesLabel')));
        const findings = bmg.findings || [];
        if (findings.length > 0) {
          for (const f of findings) {
            const route = classifyFindingRoute(f);
            const item = el('div', 'or-finding-item');
            const fTop = el('div', 'or-finding-top');
            fTop.appendChild(el('span', `pill ${f.severity === 'P0' ? 'pill-bad' : f.severity === 'P1' ? 'pill-warn' : 'pill-info'}`, f.severity));
            fTop.appendChild(el('span', `pill ${route === 'author-required' ? 'pill-bad' : 'pill-good'}`, route === 'author-required' ? t('review.findingRouteAuthor') : t('review.findingRouteProse')));
            fTop.appendChild(makeAnchorButton(f.evidenceAnchor || f.anchor));
            item.appendChild(fTop);
            item.appendChild(el('div', 'or-finding-summary', f.summary));
            if (f.remediation) {
              item.appendChild(el('div', 'or-finding-fix', `${t('review.findingFixHint')}${f.remediation}`));
            }
            wSec.appendChild(item);
          }
        } else {
          wSec.appendChild(el('div', 'txt-good', t('review.noDefectsNote')));
        }
        body.appendChild(wSec);

        const qSec = el('div', 'or-section');
        qSec.appendChild(el('div', 'or-section-label', t('review.questionsLabel')));
        const questions = vn.sections?.Questions || [];
        if (Array.isArray(questions) && questions.length > 0) {
          const ul = el('ul', 'clean-list');
          for (const q of questions) ul.appendChild(el('li', '', q));
          qSec.appendChild(ul);
        }
        qSec.appendChild(el('div', 'or-flip-box', `${t('review.flipIfLabel')}${bmg.flipIf || 'n/a'}`));
        body.appendChild(qSec);

        const dimDetails = el('details', 'quiet-details');
        dimDetails.appendChild(el('summary', '', t('review.dimDrawerLabel')));
        const dimList = el('div', 'dim-list');
        for (const [dimKey, dimVal] of Object.entries(bmg.dimensions || {})) {
          const row = el('div', 'dim-row');
          row.appendChild(el('span', 'dim-name', tDim(dimKey)));
          row.appendChild(createBarSvg(dimVal, 3, dimVal === 0 ? 'bad' : dimVal === 1 ? 'warn' : 'good'));
          row.appendChild(el('span', `dim-val ${dimVal === 0 ? 'txt-bad' : ''}`, `${dimVal}/3`));
          dimList.appendChild(row);
        }
        dimDetails.appendChild(dimList);
        dimDetails.appendChild(el('div', 'dim-gate-note', `${t('review.gateScoreLabel')}: ${fmtSigned(flipped ? r3Gate : bmg.overallScore)}`));
        body.appendChild(dimDetails);

        card.appendChild(body);
        rGrid.appendChild(card);
      });
    }
  }

  // Roundtable room (Discussion / Arena / Audit Log)
  renderRoundtableViews(report, r1Ballots, r3BySeat, venueSpec);

  // AC Math Gate Comparison & Calibrated Probability Strip
  const compareSlot = document.getElementById('mathgate-compare-slot');
  if (compareSlot) {
    compareSlot.replaceChildren();
    if (mg && (Number.isFinite(Number(mg.qualityWeightedMean)) || Number.isFinite(Number(mg.acceptProbability)))) {
      const panel = el('div', 'gate-compare-panel');
      const kGrid = el('div', 'diff-summary-grid');
      const rawVal = mg.confidenceWeightedMean ?? mg.rawMeanEffectiveScore ?? 0;
      const qwVal = mg.qualityWeightedMean ?? mg.meanEffectiveScore ?? 0;
      const cleanVal = mg.denoisedMeanEffectiveScore ?? qwVal;
      const deltaVal = mg.meanDeltaFromDenoising ?? (qwVal - rawVal);
      const qa = mg.qualityAudit || null;

      const kpiDefs = [
        [t('review.mathGateCompareRaw'), fmtSignedFixed(rawVal, 3), Number.isFinite(Number(mg.rawEquivalentRating10)) ? `${Number(mg.rawEquivalentRating10).toFixed(2)} / 10` : ''],
        [t('review.mathGateCompareDenoised'), fmtSignedFixed(qwVal, 3), `Δ ${fmtSignedFixed(deltaVal, 3)}`],
        [t('review.mathGateCompareClean'), fmtSignedFixed(cleanVal, 3), Number.isFinite(Number(mg.denoisedEquivalentRating10)) ? `${Number(mg.denoisedEquivalentRating10).toFixed(2)} / 10` : ''],
        [t('review.mathGateCompareQuality'), qa ? `${qa.flaggedSeatCount ?? 0} / ${qa.seatCount ?? 0}` : '0', qa ? t('review.mathGateQualitySummary', { clean: qa.cleanSeatCount ?? 0, total: qa.seatCount ?? 0, flagged: qa.flaggedSeatCount ?? 0, lw: qa.loneWolfProtectedCount ?? 0 }) : ''],
      ];
      for (const [lbl, val, sub] of kpiDefs) {
        const box = el('div', 'diff-stat');
        box.appendChild(el('span', 'metric-label', lbl));
        box.appendChild(el('strong', '', val));
        if (sub) box.appendChild(el('span', 'txt-muted', sub));
        kGrid.appendChild(box);
      }
      panel.appendChild(kGrid);

      if (mg.tierProbabilities && typeof mg.tierProbabilities === 'object') {
        const tp = mg.tierProbabilities;
        const headRow = el('div', 'finding-head');
        headRow.appendChild(el('strong', '', t('review.mathGateCalTitle')));
        if (Number.isFinite(Number(mg.acceptProbability))) {
          const pAcc = Number(mg.acceptProbability);
          headRow.appendChild(el('span', `pill ${pAcc >= 0.6 ? 'pill-good' : (pAcc >= 0.35 ? 'pill-warn' : 'pill-bad')}`, t('review.acceptProbLabel', { pct: fmtProbPct(pAcc) })));
        }
        panel.appendChild(headRow);

        const tGrid = el('div', 'tier-prob-grid');
        for (const [tk, tone] of [['oral', 'good'], ['spotlight', 'good'], ['poster', 'info'], ['reject', 'bad']]) {
          const prob = Number(tp[tk]) || 0;
          const item = el('div', 'tier-prob-item');
          const tHead = el('div', 'tier-prob-head');
          tHead.appendChild(el('span', '', tv(tk.toUpperCase())));
          tHead.appendChild(el('strong', '', fmtProbPct(prob)));
          item.appendChild(tHead);
          item.appendChild(createBarSvg(Math.round(prob * 100), 100, tone));
          tGrid.appendChild(item);
        }
        panel.appendChild(tGrid);
        panel.appendChild(el('div', 'txt-muted', t('review.mathGateCalNote')));
      }
      compareSlot.appendChild(panel);
    }
  }

  // AC Math Gate Table (preserved intact)
  const tbody = document.getElementById('mathgate-tbody');
  const footer = document.getElementById('mathgate-meta-footer');
  if (tbody) {
    tbody.replaceChildren();
    if (!mg) {
      const tr = document.createElement('tr');
      const td = el('td', 'txt-muted', t('review.mathGateEmpty'));
      td.colSpan = 4;
      tr.appendChild(td);
      tbody.appendChild(tr);
    } else {
      for (const rule of mg.ruleTrace || []) {
        const tr = document.createElement('tr');
        const tdId = document.createElement('td');
        tdId.appendChild(el('code', '', rule.id));
        tr.appendChild(tdId);
        tr.appendChild(el('td', '', rule.name));
        const tdSt = document.createElement('td');
        tdSt.appendChild(el('span', `pill ${rule.status === 'PASS' ? 'pill-good' : rule.status === 'INFO' ? 'pill-info' : 'pill-bad'}`, tv(rule.status)));
        tr.appendChild(tdSt);
        tr.appendChild(el('td', '', rule.summary));
        tbody.appendChild(tr);
      }
    }
  }
  if (footer) {
    const parts = [];
    if (report.rubberStampHealth?.status) {
      parts.push(`${t('review.rubberStampPrefix')}${tv(report.rubberStampHealth.status)}`);
    }
    if (report.seal?.sealSha256) {
      parts.push(`${t('review.sealHashPrefix')}${report.seal.sealSha256.slice(0, 20)}...`);
    }
    footer.textContent = parts.join('  ·  ');
  }
}

function jumpToRoundtableSeq(seqNum) {
  const drawer = document.getElementById('drawer-roundtable');
  if (drawer) drawer.open = true;
  if (state.rtMode === 'arena') switchRtMode('chat');
  const target = document.getElementById(`rt-seq-${seqNum}`) || document.getElementById(`rt-log-seq-${seqNum}`);
  if (!target) {
    switchRtMode('log');
    const logTarget = document.getElementById(`rt-log-seq-${seqNum}`);
    if (!logTarget) {
      showToast(t('toasts.seqNotFound', { seq: seqNum }), 'accent');
      return;
    }
    logTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
    logTarget.classList.add('is-flash');
    setTimeout(() => logTarget.classList.remove('is-flash'), 1600);
    return;
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('is-flash');
  setTimeout(() => target.classList.remove('is-flash'), 1600);
}

/* ===========================
   TAB 4: REVISE & RETARGET
   =========================== */

function renderRevisionChecklist() {
  const container = document.getElementById('rev-checklist-container');
  const progPill = document.getElementById('rev-progress-pill');
  if (!container) return;

  const allItems = state.currentReport?.revisionPlan?.items || [];
  const authorItems = allItems.filter((it) => it.route === 'author-required');
  const proseItems = allItems.filter((it) => it.route !== 'author-required');

  // Update filter chips with live counts
  const filterBtns = document.querySelectorAll('#rev-route-filters .filter-chip');
  for (const btn of filterBtns) {
    const key = btn.dataset.revFilter;
    if (key === 'all') btn.textContent = t('revise.filterAllCount', { count: allItems.length });
    else if (key === 'author') btn.textContent = t('revise.filterAuthorCount', { count: authorItems.length });
    else if (key === 'prose') btn.textContent = t('revise.filterProseCount', { count: proseItems.length });
  }

  const doneCount = allItems.filter((it) => state.checkedRevisionIds.has(it.id)).length;
  if (progPill) progPill.textContent = t('revise.checklistProgress', { done: doneCount, total: allItems.length });
  const jumpCountEl = document.getElementById('rev-jump-count');
  if (jumpCountEl) jumpCountEl.textContent = String(allItems.length);

  container.replaceChildren();
  if (allItems.length === 0) {
    container.appendChild(el('div', 'txt-muted', t('revise.checklistEmpty')));
    return;
  }

  const renderGroup = (title, subtitle, items) => {
    const grp = el('section', 'rev-group');
    const head = el('div', 'rev-group-head');
    head.appendChild(el('h3', '', `${title} (${items.length})`));
    head.appendChild(el('div', 'txt-muted', subtitle));
    grp.appendChild(head);

    if (items.length === 0) {
      grp.appendChild(el('div', 'txt-muted', t('revise.groupEmpty')));
      return grp;
    }

    for (const item of items) {
      const isChecked = state.checkedRevisionIds.has(item.id);
      const routeCls = item.route === 'author-required' ? ' is-author' : ' is-prose';
      const card = el('div', `rev-card${routeCls}${isChecked ? ' is-done' : ''}`);
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'rev-check';
      cb.checked = isChecked;
      cb.addEventListener('change', () => {
        if (cb.checked) state.checkedRevisionIds.add(item.id);
        else state.checkedRevisionIds.delete(item.id);
        renderRevisionChecklist();
      });
      card.appendChild(cb);

      const body = el('div');
      const meta = el('div', 'finding-head');
      meta.appendChild(el('span', `pill ${item.priority === 'P0' ? 'pill-bad' : item.priority === 'P1' ? 'pill-warn' : 'pill-info'}`, item.priority));
      meta.appendChild(el('span', `pill ${item.route === 'author-required' ? 'pill-bad' : 'pill-good'}`, tv(item.route)));
      meta.appendChild(makeAnchorButton(item.anchor));
      if (Array.isArray(item.raisedBySeats) && item.raisedBySeats.length > 0) {
        const seatNames = item.raisedBySeats.map((s) => getSeatLabel(s, s)).join(', ');
        meta.appendChild(el('span', 'subtle-tag', `${t('revise.sourceSeatPrefix')}${seatNames}`));
      }
      body.appendChild(meta);

      body.appendChild(el('div', 'rev-issue', item.issue));
      body.appendChild(el('div', '', `${t('revise.fixPrefix')}${item.howToFix}`));

      let closeText = String(item.closeCriterion || '').trim();
      let flipCond = String(item.flipCondition || '').trim();
      if (!flipCond && closeText.includes('Seat flip condition:')) {
        const idx = closeText.indexOf('Seat flip condition:');
        flipCond = closeText.slice(idx + 'Seat flip condition:'.length).trim();
        closeText = closeText.slice(0, idx).trim();
      }
      if (closeText) {
        const revVenueExtra = {
          venueName: state.currentReport?.venue?.name || '',
          venueId: state.currentReport?.venue?.id || '',
          subfield: state.currentReport?.venue?.subfield || '',
        };
        body.appendChild(el('div', 'txt-muted', `${t('revise.closePrefix')}${localizeStory('closeCriterion', closeText, revVenueExtra)}`));
      }
      if (flipCond) {
        body.appendChild(el('div', 'rev-flip-line', `${t('revise.flipCondPrefix')}${flipCond}`));
      }
      card.appendChild(body);
      grp.appendChild(card);
    }
    return grp;
  };

  // Show Experiments / Proofs Needed FIRST when present
  if (state.revFilter === 'author') {
    container.appendChild(renderGroup(t('revise.groupAuthorTitle'), t('revise.groupAuthorSub'), authorItems));
  } else if (state.revFilter === 'prose') {
    container.appendChild(renderGroup(t('revise.groupProseTitle'), t('revise.groupProseSub'), proseItems));
  } else {
    if (authorItems.length > 0) {
      container.appendChild(renderGroup(t('revise.groupAuthorTitle'), t('revise.groupAuthorSub'), authorItems));
      container.appendChild(renderGroup(t('revise.groupProseTitle'), t('revise.groupProseSub'), proseItems));
    } else {
      container.appendChild(renderGroup(t('revise.groupProseTitle'), t('revise.groupProseSub'), proseItems));
    }
  }
}

function deriveFallbackStoryArc(story, report) {
  const beats = Array.isArray(story?.narrativeBeatAudits) ? story.narrativeBeatAudits : [];
  const excerpts = report?.manuscript?.sectionExcerpts || state.currentManuscript?.sectionExcerpts || {};
  const absText = String(report?.manuscript?.abstract || state.currentManuscript?.abstract || excerpts['[SEC:0]']?.excerpt || '').trim();
  const findExcerpt = (kwRe, fallbackIdx) => {
    for (const [anc, obj] of Object.entries(excerpts)) {
      if (kwRe.test(String(obj?.title || ''))) {
        return { anchor: anc, snippet: String(obj?.excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 180) };
      }
    }
    if (fallbackIdx && excerpts[fallbackIdx]) {
      return { anchor: fallbackIdx, snippet: String(excerpts[fallbackIdx].excerpt || '').replace(/\s+/g, ' ').trim().slice(0, 180) };
    }
    return { anchor: '[SEC:1]', snippet: absText.replace(/\s+/g, ' ').trim().slice(0, 180) };
  };
  const mapStatus = (raw) => {
    const u = String(raw || '').toUpperCase();
    if (u === 'STRONG' || u === 'CLEAR') return 'CLEAR';
    if (u === 'PARTIAL' || u === 'WEAK') return 'WEAK';
    return 'MISSING';
  };
  const pickBeat = (re, idx) => beats.find((b) => re.test(String(b.beat || ''))) || beats[idx] || null;
  const hookB = pickBeat(/opening|problem|stake/i, 0);
  const gapB = pickBeat(/fail|gap|tension|barrier|threat/i, 1);
  const mechB = pickBeat(/method|insight|design|formulation|algorithm/i, 3);
  const evalB = pickBeat(/eval|ablation|result|proof|workload/i, 4);
  const limB = pickBeat(/limit|scope|ethics|threat/i, beats.length - 1);

  const hookEx = findExcerpt(/intro|abstract/i, '[SEC:0]');
  const mechEx = findExcerpt(/method|design|approach|system|algorithm/i, '[SEC:3]');
  const evalEx = findExcerpt(/eval|experiment|result/i, '[SEC:4]');
  const limEx = findExcerpt(/limit|conclusion|discussion|ethics/i, '[SEC:5]');

  return [
    {
      stage: 'hook_problem',
      anchor: hookB?.anchor || hookEx.anchor,
      extractedSummary: hookB?.evidenceFound || hookEx.snippet || '',
      status: mapStatus(story?.openingMoveAudit?.fitsVenueNorms ? 'CLEAR' : (hookB?.status || 'WEAK')),
    },
    {
      stage: 'gap_paradox',
      anchor: gapB?.anchor || hookEx.anchor,
      extractedSummary: gapB?.evidenceFound || hookEx.snippet || '',
      status: mapStatus(gapB?.status || 'WEAK'),
    },
    {
      stage: 'core_mechanism',
      anchor: mechB?.anchor || mechEx.anchor,
      extractedSummary: mechB?.evidenceFound || mechEx.snippet || '',
      status: mapStatus(mechB?.status || 'WEAK'),
    },
    {
      stage: 'empirical_proof',
      anchor: evalB?.anchor || evalEx.anchor,
      extractedSummary: evalB?.evidenceFound || evalEx.snippet || '',
      status: mapStatus(evalB?.status || 'WEAK'),
    },
    {
      stage: 'scope_boundaries',
      anchor: limB?.anchor || limEx.anchor,
      extractedSummary: limB?.evidenceFound || limEx.snippet || '',
      status: mapStatus(limB?.status || 'MISSING'),
    },
  ];
}

function deriveFallbackStoryRewritePlan(story, venueName) {
  const out = [];
  if (story?.subfieldMismatch?.detected) {
    out.push({
      priority: 'P1',
      anchor: '[SEC:1]',
      stage: 'hook_problem',
      currentIssue: story.subfieldMismatch.diagnosis,
      howToRevise: story.openingMoveAudit?.venueOpeningAdvice || story.winningStoryBlueprint?.coreCommunityRule || '',
      whyItMattersForVenue: story.winningStoryBlueprint?.coreCommunityRule || `${venueName} reviewers expect subfield-native problem framing.`,
    });
  } else if (story?.openingMoveAudit && !story.openingMoveAudit.fitsVenueNorms) {
    out.push({
      priority: 'P1',
      anchor: '[SEC:1]',
      stage: 'hook_problem',
      currentIssue: `${t('revise.storyOpeningPrefix')}${te(story.openingMoveAudit.detectedMove || '')}`,
      howToRevise: story.openingMoveAudit.venueOpeningAdvice || '',
      whyItMattersForVenue: story.winningStoryBlueprint?.coreCommunityRule || '',
    });
  }
  for (const b of story?.narrativeBeatAudits || []) {
    if (String(b.status || '').toUpperCase() === 'STRONG') continue;
    out.push({
      priority: String(b.status || '').toUpperCase() === 'MISSING' ? 'P1' : 'P2',
      anchor: b.anchor || '[SEC:1]',
      stage: b.beat || '',
      currentIssue: b.evidenceFound || '',
      howToRevise: b.coachingAction || '',
      whyItMattersForVenue: story?.winningStoryBlueprint?.coreCommunityRule || `${venueName} decision committees weigh this narrative beat heavily.`,
    });
  }
  return out;
}

function renderStoryCoachPanel(story) {
  const emptyCard = document.getElementById('story-empty');
  const contentCard = document.getElementById('story-content');
  const pill = document.getElementById('story-score-pill');
  const body = document.getElementById('story-coach-body');
  if (!pill || !body) return;
  body.replaceChildren();

  if (!story) {
    pill.classList.add('is-hidden');
    if (emptyCard) emptyCard.classList.remove('is-hidden');
    if (contentCard) contentCard.classList.add('is-hidden');
    return;
  }

  if (emptyCard) emptyCard.classList.add('is-hidden');
  if (contentCard) contentCard.classList.remove('is-hidden');

  const venueName = state.currentReport?.venue?.name || story.venue?.name || 'Target Venue';
  const storyExtra = {
    venueName,
    venueId: state.currentReport?.venue?.id || story.venue?.id || '',
    subfield: state.currentReport?.venue?.subfield || story.venue?.subfield || '',
  };
  pill.classList.remove('is-hidden');
  pill.className = `pill ${verdictToneClass(story.readinessBand)}`;
  pill.textContent = `${tv(story.readinessBand)} · ${story.overallNarrativeScore}/100`;

  if (story.oralSpotlightAudit && typeof story.oralSpotlightAudit === 'object') {
    const osa = story.oralSpotlightAudit;
    const tierBar = el('div', 'story-tier-bar');
    const left = el('div', 'finding-head');
    left.appendChild(el('strong', '', t('revise.storyOralAuditLabel')));
    left.appendChild(el('span', `pill ${verdictToneClass(osa.predictedNarrativeTier)}`, `${tv(osa.predictedNarrativeTier)} · ${osa.score ?? 0}/100`));
    tierBar.appendChild(left);
    if (Array.isArray(osa.missingOralPillars) && osa.missingOralPillars.length > 0) {
      tierBar.appendChild(el('span', 'txt-muted', `${t('revise.storyOralMissingPrefix')} ${osa.missingOralPillars.length}`));
    }
    body.appendChild(tierBar);
  }

  if (story.subfieldMismatch?.detected) {
    const warn = el('div', 'calm-banner calm-banner-warn');
    warn.appendChild(el('strong', '', t('revise.storyMismatchPrefix')));
    warn.appendChild(document.createTextNode(localizeStory('rewriteIssue', story.subfieldMismatch.diagnosis, storyExtra)));
    body.appendChild(warn);
  }

  // Section 1: Current 5-Step Story Arc
  const arc = Array.isArray(story.currentStoryArc) && story.currentStoryArc.length > 0
    ? story.currentStoryArc
    : deriveFallbackStoryArc(story, state.currentReport);

  const stageLabels = {
    hook_problem: t('revise.storyStageHook'),
    gap_paradox: t('revise.storyStageGap'),
    core_mechanism: t('revise.storyStageMech'),
    empirical_proof: t('revise.storyStageProof'),
    scope_boundaries: t('revise.storyStageScope'),
  };

  const sec1 = el('section', 'story-section');
  sec1.appendChild(el('h3', '', t('revise.storySec1Title')));
  sec1.appendChild(el('p', 'card-sub', t('revise.storySec1Sub')));
  const arcBox = el('div', 'story-arc');
  arc.forEach((step, idx) => {
    const stUpper = String(step.status || 'WEAK').toUpperCase();
    const stCls = stUpper === 'CLEAR' || stUpper === 'STRONG' ? 'is-clear' : (stUpper === 'MISSING' ? 'is-missing' : 'is-weak');
    const row = el('div', `story-step ${stCls}`);
    row.appendChild(el('div', 'story-step-num', String(idx + 1)));
    const content = el('div', 'story-step-content');
    const head = el('div', 'finding-head');
    head.appendChild(el('strong', '', stageLabels[step.stage] || te(step.stage || '')));
    head.appendChild(el('span', `pill ${verdictToneClass(stUpper)}`, tv(stUpper)));
    head.appendChild(makeAnchorButton(step.anchor || '[SEC:1]'));
    content.appendChild(head);
    content.appendChild(el('div', 'story-step-summary', localizeStory('beatEvidence', step.extractedSummary || '', storyExtra)));
    row.appendChild(content);
    arcBox.appendChild(row);
  });
  sec1.appendChild(arcBox);
  body.appendChild(sec1);

  // Section 2: How to Revise & Why Venue Cares
  const rewritePlan = Array.isArray(story.storyRewritePlan) && story.storyRewritePlan.length > 0
    ? story.storyRewritePlan
    : deriveFallbackStoryRewritePlan(story, venueName);

  const sec2 = el('section', 'story-section');
  sec2.appendChild(el('h3', '', t('revise.storySec2Title', { venue: venueName })));
  sec2.appendChild(el('p', 'card-sub', t('revise.storySec2Sub')));
  if (rewritePlan.length === 0) {
    sec2.appendChild(el('div', 'calm-banner', t('revise.storyFits')));
  } else {
    for (const plan of rewritePlan) {
      const card = el('div', 'story-rewrite-card');
      const head = el('div', 'finding-head');
      head.appendChild(el('span', `pill ${plan.priority === 'P1' ? 'pill-warn' : 'pill-info'}`, plan.priority || 'P2'));
      if (plan.stage) head.appendChild(el('span', 'subtle-tag', stageLabels[plan.stage] || te(plan.stage)));
      head.appendChild(makeAnchorButton(plan.anchor || '[SEC:1]'));
      card.appendChild(head);

      const r1 = el('div', 'story-rewrite-row');
      r1.appendChild(el('strong', '', t('revise.storyIssueLabel')));
      r1.appendChild(document.createTextNode(localizeStory('rewriteIssue', plan.currentIssue || '', storyExtra)));
      card.appendChild(r1);

      const r2 = el('div', 'story-rewrite-row');
      r2.appendChild(el('strong', '', t('revise.storyReviseLabel')));
      r2.appendChild(document.createTextNode(localizeStory('rewriteHow', plan.howToRevise || '', storyExtra)));
      card.appendChild(r2);

      const r3 = el('div', 'story-rewrite-row');
      r3.appendChild(el('strong', '', t('revise.storyWhyLabel', { venue: venueName })));
      r3.appendChild(document.createTextNode(localizeStory('rewriteWhy', plan.whyItMattersForVenue || '', storyExtra)));
      card.appendChild(r3);
      sec2.appendChild(card);
    }
  }
  body.appendChild(sec2);

  // Section 3: Collapsible Drawers for Fatal Triggers & Detailed Beat Audits
  const triggers = (story.fatalRejectionTriggerAudit || []).filter((tr) => tr.riskTriggered);
  const fatalDet = el('details', 'card-drawer');
  fatalDet.open = triggers.length > 0;
  const fSum = document.createElement('summary');
  fSum.appendChild(el('span', '', t('revise.storySec3FatalTitle', { count: triggers.length })));
  fatalDet.appendChild(fSum);
  const fBody = el('div', 'drawer-body stack-sm');
  if (triggers.length === 0) {
    fBody.appendChild(el('div', 'calm-banner', t('revise.storySec3FatalEmpty')));
  } else {
    const ul = el('ul', 'clean-list');
    for (const tr of triggers) {
      const trigTitle = localizeStory('trigger', tr.trigger, storyExtra);
      const trigDiag = localizeStory('triggerDiagnostic', tr.diagnostic, storyExtra);
      ul.appendChild(el('li', 'txt-bad', `${trigTitle} — ${trigDiag}`));
    }
    fBody.appendChild(ul);
  }
  fatalDet.appendChild(fBody);
  body.appendChild(fatalDet);

  const beats = story.narrativeBeatAudits || [];
  const beatsDet = el('details', 'card-drawer');
  const bSum = document.createElement('summary');
  bSum.appendChild(el('span', '', t('revise.storySec3BeatsTitle', { count: beats.length })));
  beatsDet.appendChild(bSum);
  const bBody = el('div', 'drawer-body stack-sm');
  if (story.winningStoryBlueprint?.coreCommunityRule) {
    bBody.appendChild(el('div', 'guide-banner', localizeStory('venueCulture', story.winningStoryBlueprint.coreCommunityRule, storyExtra)));
  }
  const openBox = el('div', 'finding-row');
  const openHead = el('div', 'finding-head');
  openHead.appendChild(el('strong', '', `${t('revise.storyOpeningPrefix')}${te(story.openingMoveAudit?.detectedMove || 'n/a')}`));
  openHead.appendChild(el('span', `pill ${story.openingMoveAudit?.fitsVenueNorms ? 'pill-good' : 'pill-warn'}`, story.openingMoveAudit?.fitsVenueNorms ? t('revise.storyFits') : t('revise.storyNeedsWork')));
  openBox.appendChild(openHead);
  if (story.openingMoveAudit?.venueOpeningAdvice) {
    openBox.appendChild(el('div', 'txt-muted', localizeStory('openingAdvice', story.openingMoveAudit.venueOpeningAdvice, storyExtra)));
  }
  bBody.appendChild(openBox);
  for (const b of beats) {
    const row = el('div', 'finding-row');
    const head = el('div', 'finding-head');
    head.appendChild(el('strong', '', localizeStory('beatLabel', b.beat, storyExtra)));
    head.appendChild(el('span', `pill ${verdictToneClass(b.status)}`, tv(b.status)));
    head.appendChild(makeAnchorButton(b.anchor));
    row.appendChild(head);
    row.appendChild(el('div', 'txt-muted', localizeStory('beatEvidence', b.evidenceFound, storyExtra)));
    row.appendChild(el('div', '', `${t('revise.storyCoachPrefix')}${localizeStory('beatAction', b.coachingAction, storyExtra)}`));
    bBody.appendChild(row);
  }
  beatsDet.appendChild(bBody);
  body.appendChild(beatsDet);
}

function getReviewBallots(report) {
  if (!report) return [];
  if (Array.isArray(report.r3FinalBallots) && report.r3FinalBallots.length > 0) return report.r3FinalBallots;
  if (Array.isArray(report.r1BlindBallots) && report.r1BlindBallots.length > 0) return report.r1BlindBallots;
  return [];
}

function normalizeRebuttalSimBySeat(sim, report) {
  const bySeat = new Map();
  if (!sim) return bySeat;
  const audits = Array.isArray(sim.concernAudits) ? sim.concernAudits : [];
  const venueSpec = report?.venueSpec || null;
  if (Array.isArray(sim.seatSimulations) && sim.seatSimulations.length > 0) {
    for (const s of sim.seatSimulations) {
      const seatAudits = Array.isArray(s.concernEvaluations)
        ? s.concernEvaluations
        : audits.filter((a) => a.seatId === s.seatId);
      bySeat.set(s.seatId, {
        seatId: s.seatId,
        roleTitle: s.roleTitle || s.seatId,
        beforeScore: s.beforeScore,
        afterScore: s.afterScore ?? s.predictedAfterScore ?? s.beforeScore,
        beforeNativeRating: s.beforeNativeRating ?? s.beforeVenueRating ?? s.beforePrimaryRating ?? null,
        afterNativeRating: s.afterNativeRating ?? s.predictedVenueRating ?? s.predictedAfterPrimaryRating ?? null,
        confidence: s.confidence ?? null,
        deltaSteps: s.deltaSteps ?? s.scoreStepsMoved ?? 0,
        resolvedCount: s.resolvedCount ?? seatAudits.filter((a) => a.resolutionStatus === 'RESOLVED').length,
        totalConcerns: s.totalConcerns ?? seatAudits.length,
        simulatedReply: s.simulatedReply || s.rationale || '',
        expectedScoreDelta10pt: s.expectedScoreDelta10pt ?? null,
        winnability: s.winnability || null,
        archetype: s.archetype || null,
        engagementRisk: s.engagementRisk || null,
        concernEvaluations: seatAudits,
        venueSpec,
      });
    }
    return bySeat;
  }
  // Backwards-compatible fallback from seatMovements + concernAudits
  for (const sm of sim.seatMovements || []) {
    const seatAudits = audits.filter((a) => a.seatId === sm.seatId);
    const resolvedCount = seatAudits.filter((a) => a.resolutionStatus === 'RESOLVED').length;
    bySeat.set(sm.seatId, {
      seatId: sm.seatId,
      roleTitle: sm.roleTitle || sm.seatId,
      beforeScore: sm.beforeScore,
      afterScore: sm.predictedAfterScore ?? sm.afterScore ?? sm.beforeScore,
      beforeNativeRating: sm.beforePrimaryRating ?? sm.beforeVenueRating ?? null,
      afterNativeRating: sm.predictedAfterPrimaryRating ?? sm.predictedVenueRating ?? null,
      confidence: sm.confidence ?? null,
      deltaSteps: sm.scoreStepsMoved ?? sm.deltaSteps ?? 0,
      resolvedCount: sm.resolvedCount ?? resolvedCount,
      totalConcerns: sm.totalConcerns ?? seatAudits.length,
      simulatedReply: sm.simulatedReply || sm.rationale || '',
      expectedScoreDelta10pt: sm.expectedScoreDelta10pt ?? null,
      winnability: sm.winnability || null,
      archetype: sm.archetype || null,
      engagementRisk: sm.engagementRisk || null,
      concernEvaluations: seatAudits,
      venueSpec,
    });
  }
  return bySeat;
}

function renderRebuttalThreads(report, sim = null) {
  const wrap = document.getElementById('rebuttal-threads');
  if (!wrap) return;
  wrap.replaceChildren();

  const ballots = getReviewBallots(report);
  if (!report || ballots.length === 0) {
    wrap.appendChild(el('div', 'txt-muted', t('review.emptyDesc')));
    return;
  }

  const venueSpec = report.venueSpec || state.venues.find((v) => v.id === report.venue?.id) || null;
  const venueName = report.venue?.name || venueSpec?.name || 'Venue';
  const simBySeat = normalizeRebuttalSimBySeat(sim, report);

  ballots.forEach((b, idx) => {
    const bmg = b.mathGateBallot || {};
    const vn = b.venueNative || {};
    const roleLabel = getSeatLabel(b.seatId, b.roleTitle);
    const rInfo = formatNativeRating(vn.primaryRating, venueSpec, bmg.overallScore);

    const card = el('article', 'or-review-card');
    const head = el('div', 'or-review-head');
    const titleRow = el('div', 'or-review-title-row');
    titleRow.appendChild(el('div', 'or-review-title', t('review.officialReviewBy', { num: idx + 1, role: roleLabel })));
    const metaBadges = el('div', 'or-meta-badges');
    metaBadges.appendChild(el('span', `or-rating-badge ${rInfo.toneClass}`, `${t('review.venueRatingLabel', { venue: venueName })}: ${rInfo.valueText}`));
    metaBadges.appendChild(el('span', 'subtle-tag', `${t('review.confidenceLabel')}: ${bmg.confidence ?? '?'} / 5`));
    titleRow.appendChild(metaBadges);
    head.appendChild(titleRow);
    card.appendChild(head);

    const body = el('div', 'or-review-body');
    const findings = bmg.findings || [];
    if (findings.length > 0) {
      for (const f of findings) {
        const fItem = el('div', 'or-finding-item');
        const fTop = el('div', 'or-finding-top');
        fTop.appendChild(el('span', `pill ${f.severity === 'P0' ? 'pill-bad' : f.severity === 'P1' ? 'pill-warn' : 'pill-info'}`, f.severity));
        fTop.appendChild(makeAnchorButton(f.evidenceAnchor || f.anchor));
        fTop.appendChild(el('span', 'or-finding-summary', f.summary));
        fItem.appendChild(fTop);
        body.appendChild(fItem);
      }
    } else {
      body.appendChild(el('div', 'txt-good', t('review.noDefectsNote')));
    }
    if (bmg.flipIf) {
      body.appendChild(el('div', 'or-flip-box', `${t('review.flipIfLabel')}${bmg.flipIf}`));
    }
    card.appendChild(body);

    // Indented OpenReview author reply box
    const replyBox = el('div', 'or-reply-box');
    const lbl = el('label', 'field-label', t('revise.rebuttalSeatReplyLabel', { num: idx + 1 }));
    const taId = `rebuttal-seat-${idx}`;
    lbl.setAttribute('for', taId);
    const ta = el('textarea', 'textarea');
    ta.id = taId;
    ta.rows = 4;
    ta.dataset.seatId = b.seatId;
    ta.placeholder = t('revise.rebuttalSeatReplyPlaceholder');
    ta.value = state.rebuttalDraftsBySeat[b.seatId] || '';
    ta.addEventListener('input', () => {
      state.rebuttalDraftsBySeat[b.seatId] = ta.value;
    });
    replyBox.appendChild(lbl);
    replyBox.appendChild(ta);
    card.appendChild(replyBox);

    // Simulated Follow-up by Reviewer #k
    const seatSim = simBySeat.get(b.seatId);
    if (seatSim) {
      const delta = Number(seatSim.deltaSteps ?? 0);
      const fu = el('div', `or-followup-card${delta > 0 ? '' : delta < 0 ? ' is-drop' : ' is-held'}`);
      const fuHead = el('div', 'or-followup-head');
      fuHead.appendChild(el('strong', '', t('revise.rebuttalFollowupTitle', { num: idx + 1 })));
      const badgeGroup = el('div', 'pill-wrap');
      const beforeTxt = seatSim.beforeNativeRating !== null && seatSim.beforeNativeRating !== undefined
        ? formatNativeRating(seatSim.beforeNativeRating, venueSpec, seatSim.beforeScore).valueText
        : fmtSigned(seatSim.beforeScore);
      const afterTxt = seatSim.afterNativeRating !== null && seatSim.afterNativeRating !== undefined
        ? formatNativeRating(seatSim.afterNativeRating, venueSpec, seatSim.afterScore).valueText
        : fmtSigned(seatSim.afterScore);
      badgeGroup.appendChild(el('span', `pill ${delta > 0 ? 'pill-good' : delta < 0 ? 'pill-bad' : 'pill-info'}`, t('revise.rebuttalScoreShift', { before: beforeTxt, after: afterTxt })));
      if (Number.isFinite(Number(seatSim.expectedScoreDelta10pt))) {
        const d10 = Number(seatSim.expectedScoreDelta10pt);
        badgeGroup.appendChild(el('span', `pill ${d10 > 0.15 ? 'pill-good' : d10 < 0 ? 'pill-bad' : 'pill-info'}`, t('revise.rebuttalSeatDelta', { delta: fmtSignedFixed(d10, 2) })));
      }
      if (seatSim.winnability) {
        badgeGroup.appendChild(el('span', `pill ${verdictToneClass(seatSim.winnability)}`, tv(seatSim.winnability)));
      }
      if (seatSim.engagementRisk === 'HIGH') {
        badgeGroup.appendChild(el('span', 'pill pill-warn', t('revise.rebuttalSeatGhostRisk', { risk: tv('HIGH') })));
      }
      badgeGroup.appendChild(el('span', 'subtle-tag', t('revise.rebuttalResolvedCount', {
        resolved: seatSim.resolvedCount ?? 0,
        total: seatSim.totalConcerns ?? 0,
      })));
      fuHead.appendChild(badgeGroup);
      fu.appendChild(fuHead);

      if (seatSim.simulatedReply) {
        fu.appendChild(el('div', 'or-summary-prose', seatSim.simulatedReply));
      }

      const evals = Array.isArray(seatSim.concernEvaluations) ? seatSim.concernEvaluations : [];
      if (evals.length > 0) {
        const det = el('details', 'quiet-details');
        det.appendChild(el('summary', '', t('revise.rebuttalConcernsDetail')));
        const inner = el('div', 'details-inner stack-xs');
        for (const ev of evals) {
          const item = el('div', 'or-finding-item');
          const topRow = el('div', 'or-finding-top');
          topRow.appendChild(el('span', `pill ${verdictToneClass(ev.resolutionStatus)}`, tv(ev.resolutionStatus)));
          if (ev.anchor) topRow.appendChild(makeAnchorButton(ev.anchor));
          const ax = ev.axes || {};
          topRow.appendChild(el('span', 'subtle-tag', `${t('revise.axisDirectness')} ${ax.directness ?? '-'} · ${t('revise.axisEvidence')} ${ax.evidenceGrounding ?? '-'} · ${t('revise.axisTone')} ${ax.toneCalibration ?? '-'} · ${t('revise.axisScope')} ${ax.scopeHonesty ?? '-'}`));
          item.appendChild(topRow);
          if (ev.suggestedWordingUpgrade) {
            item.appendChild(el('div', 'or-finding-fix', ev.suggestedWordingUpgrade));
          }
          inner.appendChild(item);
        }
        det.appendChild(inner);
        fu.appendChild(det);
      }

      card.appendChild(fu);
    }

    wrap.appendChild(card);
  });
}

function buildDynamicRebuttalDraft(report) {
  const ballots = getReviewBallots(report);
  const title = report?.manuscript?.title || 'our manuscript';
  const general = `We thank the Area Chair and all ${ballots.length} reviewers for their constructive, concrete evaluation of "${title}". Below we address every P0/P1/P2 concern point-by-point and summarize completed evidence and bounded claim revisions:\n- [Summary of new experiment / ablation / proof results with exact numbers and table IDs]\n- [Summary of prose, scope, and reproducibility revisions with section anchors]`;
  const perSeat = {};
  ballots.forEach((b) => {
    const findings = b.mathGateBallot?.findings || [];
    const lines = [];
    if (findings.length === 0) {
      lines.push('Thank you for your supportive assessment. We tightened claim scope and updated reproducibility details in the revised manuscript.');
    } else {
      findings.forEach((f, fIdx) => {
        const anc = f.evidenceAnchor || f.anchor || '[SEC:4]';
        const route = classifyFindingRoute(f);
        lines.push(`**W${fIdx + 1} (${f.severity}, ${anc}) — ${f.summary}**`);
        if (route === 'author-required') {
          lines.push(`We ran the requested controlled check (replace with exact measurements, e.g., Table R${fIdx + 1}: 5 random seeds, metric delta +/- std, p < 0.05) and added the updated table at ${anc}.`);
        } else {
          lines.push(`We directly revised ${anc} to address this point and narrowed the claim scope to match our tested setting.`);
        }
        lines.push('');
      });
    }
    if (b.mathGateBallot?.flipIf) {
      lines.push(`*Flip condition addressed:* ${b.mathGateBallot.flipIf}`);
    }
    perSeat[b.seatId] = lines.join('\n').trim();
  });
  return { general, perSeat };
}

function renderRebuttalResults(sim) {
  const pill = document.getElementById('rebuttal-flip-pill');
  const box = document.getElementById('rebuttal-results');
  if (!pill || !box) return;
  box.replaceChildren();

  if (!sim || !sim.overallRebuttalScores) {
    pill.classList.add('is-hidden');
    return;
  }

  const flipPct = Math.round((sim.flipProbability || 0) * 100);
  pill.classList.remove('is-hidden');
  pill.className = `pill ${sim.decisionFlipped ? 'pill-good' : 'pill-warn'}`;
  pill.textContent = `${sim.decisionFlipped ? t('revise.rebuttalFlipped') : t('revise.rebuttalHeld')} · ${t('revise.rebuttalProb', { pct: flipPct })}`;

  const summary = el('div', `calm-banner ${sim.decisionFlipped ? '' : 'calm-banner-warn'}`);
  summary.appendChild(el('strong', '', t('revise.rebuttalForecast', {
    before: tv(sim.beforeDecision?.verdict || 'n/a'),
    after: tv(sim.predictedAfterDecision?.verdict || 'n/a'),
    native: sim.predictedAfterDecision?.venueNativeDecision || 'n/a',
  })));
  summary.appendChild(createBarSvg(flipPct, 100, sim.decisionFlipped ? 'good' : 'warn', true));
  box.appendChild(summary);

  // Empirical Expected Score-Delta, Accept Prob Shift & Winnability Strip
  const delta10 = sim.expectedScoreDelta10pt ?? sim.expectedNativeDelta ?? null;
  const deltaRange = Array.isArray(sim.expectedScoreDeltaRange10pt)
    ? sim.expectedScoreDeltaRange10pt
    : (Array.isArray(sim.expectedDeltaRange) ? sim.expectedDeltaRange : null);
  const hasProbShift = Number.isFinite(Number(sim.beforeAcceptProb)) && Number.isFinite(Number(sim.afterAcceptProb));
  const winSum = sim.winnabilitySummary && typeof sim.winnabilitySummary === 'object' ? sim.winnabilitySummary : null;
  if (delta10 !== null || hasProbShift || sim.winnability) {
    const empGrid = el('div', 'diff-summary-grid');
    if (delta10 !== null && Number.isFinite(Number(delta10))) {
      const dCard = el('div', 'diff-stat');
      dCard.appendChild(el('span', 'metric-label', t('revise.rebuttalDeltaLabel')));
      const dVal = Number(delta10);
      dCard.appendChild(el('span', `metric-value ${dVal > 0.1 ? 'txt-good' : dVal < 0 ? 'txt-bad' : ''}`, `${fmtSignedFixed(dVal, 2)} pts`));
      if (deltaRange && deltaRange.length >= 2) {
        dCard.appendChild(el('span', 'txt-muted', t('revise.rebuttalDeltaSub', {
          lo: fmtSignedFixed(deltaRange[0], 2),
          hi: fmtSignedFixed(deltaRange[1], 2),
          cal: fmtSignedFixed(sim.expectedScoreDelta ?? 0, 2),
        })));
      }
      empGrid.appendChild(dCard);
    }
    if (hasProbShift) {
      const pCard = el('div', 'diff-stat');
      pCard.appendChild(el('span', 'metric-label', t('revise.rebuttalProbShiftLabel')));
      pCard.appendChild(el('span', 'metric-value', t('revise.rebuttalProbShiftVal', {
        before: fmtProbPct(sim.beforeAcceptProb),
        after: fmtProbPct(sim.afterAcceptProb),
      })));
      if (Number.isFinite(Number(sim.conditionalAcceptLiftPct))) {
        pCard.appendChild(el('span', 'txt-muted', t('revise.rebuttalLiftSub', {
          lift: `${fmtSignedFixed(sim.conditionalAcceptLiftPct, 1)} pp`,
        })));
      }
      empGrid.appendChild(pCard);
    }
    if (sim.winnability) {
      const wCard = el('div', 'diff-stat');
      wCard.appendChild(el('span', 'metric-label', t('revise.rebuttalWinnabilityLabel')));
      const wVal = el('span', `pill ${verdictToneClass(sim.winnability)}`, tv(sim.winnability));
      wCard.appendChild(wVal);
      if (winSum) {
        wCard.appendChild(el('span', 'txt-muted', t('revise.rebuttalWinnabilitySub', {
          winnable: winSum.winnableCount ?? 0,
          moderate: winSum.moderateCount ?? 0,
          hard: winSum.unwinnableCount ?? 0,
        })));
      }
      empGrid.appendChild(wCard);
    }
    if (winSum && Number.isFinite(Number(sim.overallRebuttalScores.composite))) {
      const cCard = el('div', 'diff-stat');
      cCard.appendChild(el('span', 'metric-label', t('revise.rebuttalCompositeLabel')));
      cCard.appendChild(el('span', 'metric-value', `${sim.overallRebuttalScores.composite}/100`));
      if (Number.isFinite(Number(winSum.rebuttalWordCount)) && winSum.lengthSweetSpotStatus) {
        cCard.appendChild(el('span', 'txt-muted', t('revise.rebuttalLengthStatus', {
          words: winSum.rebuttalWordCount,
          status: tv(winSum.lengthSweetSpotStatus),
        })));
      }
      empGrid.appendChild(cCard);
    }
    box.appendChild(empGrid);
  }

  const axes = sim.overallRebuttalScores;
  const axisGrid = el('div', 'diff-summary-grid');
  for (const [lbl, val] of [
    [t('revise.axisDirectness'), axes.directness],
    [t('revise.axisEvidence'), axes.evidenceGrounding],
    [t('revise.axisTone'), axes.toneCalibration],
    [t('revise.axisScope'), axes.scopeHonesty],
  ]) {
    const k = el('div', 'diff-stat');
    k.appendChild(el('span', 'metric-label', lbl));
    k.appendChild(el('span', 'metric-value', `${val}/100`));
    axisGrid.appendChild(k);
  }
  box.appendChild(axisGrid);

  // Empirical Tactic Breakdown
  const tactics = Array.isArray(sim.tacticBreakdown) ? sim.tacticBreakdown : [];
  if (tactics.length > 0) {
    const detectedTactics = tactics.filter((tk) => tk && tk.detected);
    const missingHighLift = tactics
      .filter((tk) => tk && !tk.detected && !tk.isNegative && Number(tk.empiricalDelta10pt ?? tk.expectedLift ?? 0) > 0.05)
      .sort((a, b) => Number(b.empiricalDelta10pt ?? b.expectedLift ?? 0) - Number(a.empiricalDelta10pt ?? a.expectedLift ?? 0))
      .slice(0, 3);
    if (detectedTactics.length > 0 || missingHighLift.length > 0) {
      const tBox = el('div', 'rebuttal-tactics-box');
      tBox.appendChild(el('strong', '', t('revise.rebuttalTacticsTitle')));
      if (detectedTactics.length > 0) {
        const hitWrap = el('div', 'pill-wrap');
        for (const tk of detectedTactics) {
          const lift = Number(tk.empiricalDelta10pt ?? tk.expectedLift ?? 0);
          const neg = Boolean(tk.isNegative) || lift < 0;
          const chip = el('span', `tactic-chip ${neg ? 'tactic-chip-neg' : 'tactic-chip-hit'}`, `${tk.label || tk.name || tk.tacticId} (${fmtSignedFixed(lift, 2)})`);
          hitWrap.appendChild(chip);
        }
        tBox.appendChild(hitWrap);
      }
      if (missingHighLift.length > 0) {
        tBox.appendChild(el('span', 'txt-muted', t('revise.rebuttalTacticsMissing')));
        const missWrap = el('div', 'pill-wrap');
        for (const tk of missingHighLift) {
          const lift = Number(tk.empiricalDelta10pt ?? tk.expectedLift ?? 0);
          missWrap.appendChild(el('span', 'tactic-chip tactic-chip-miss', `+ ${tk.label || tk.name || tk.tacticId} (${fmtSignedFixed(lift, 2)})`));
        }
        tBox.appendChild(missWrap);
      }
      box.appendChild(tBox);
    }
  }

  // Unwinnable Structural Objections Alert
  const unwFlags = Array.isArray(sim.unwinnableFlags) ? sim.unwinnableFlags : [];
  if (unwFlags.length > 0) {
    const uBox = el('div', 'calm-banner calm-banner-bad');
    uBox.appendChild(el('strong', '', t('revise.rebuttalUnwinnableTitle')));
    const ul = el('ul', 'clean-list');
    for (const u of unwFlags) ul.appendChild(el('li', '', u));
    uBox.appendChild(ul);
    box.appendChild(uBox);
  }

  if (Array.isArray(sim.highLeverageNextSteps) && sim.highLeverageNextSteps.length > 0) {
    box.appendChild(el('h3', '', t('revise.rebuttalTipsTitle')));
    const ul = el('ul', 'clean-list');
    for (const tip of sim.highLeverageNextSteps) ul.appendChild(el('li', '', tip));
    box.appendChild(ul);
  }
}

function renderDiffResult(diff) {
  const box = document.getElementById('diff-results');
  if (!box || !diff) return;
  box.replaceChildren();

  const grid = el('div', 'diff-summary-grid');
  for (const [lbl, val] of [
    [t('revise.diffTransition'), `${diff.from.name} \u2192 ${diff.to.name}`],
    [t('revise.diffLength'), `${formatDiffCap(diff.lengthDelta.fromCap)} \u2192 ${formatDiffCap(diff.lengthDelta.toCap)}`],
    [t('revise.diffLayout'), `${diff.formatShift.fromColumns}-col \u2192 ${diff.formatShift.toColumns}-col`],
    [t('revise.diffBlinding'), `${te(diff.blindingFlip.from)} \u2192 ${te(diff.blindingFlip.to)}`],
    [t('revise.diffRebuttal'), `${te(diff.workflowAndReviewShift.fromRebuttalModel)} \u2192 ${te(diff.workflowAndReviewShift.toRebuttalModel)}`],
  ]) {
    const card = el('div', 'diff-stat');
    card.appendChild(el('span', 'metric-label', lbl));
    card.appendChild(el('strong', '', val));
    grid.appendChild(card);
  }
  box.appendChild(grid);

  if (diff.kindTransition?.extensionRequirement?.required || diff.kindTransition?.extensionRequirement?.prohibited) {
    box.appendChild(el('div', 'calm-banner calm-banner-warn', diff.kindTransition.extensionRequirement.note));
  }

  const list = diff.migrationChecklist || [];
  box.appendChild(el('h3', '', t('revise.diffChecklistTitle', { count: list.length })));
  for (const step of list) {
    const row = el('div', 'finding-row');
    const head = el('div', 'finding-head');
    head.appendChild(el('span', `pill ${step.priority === 'P0' ? 'pill-bad' : step.priority === 'P1' ? 'pill-warn' : 'pill-info'}`, step.priority));
    head.appendChild(el('span', 'subtle-tag', te(step.category)));
    head.appendChild(el('strong', '', step.action));
    row.appendChild(head);
    row.appendChild(el('div', 'txt-muted', step.detail));
    box.appendChild(row);
  }
}

function renderExportPlaceholderIfEmpty() {
  const preview = document.getElementById('export-badge-preview');
  if (!preview || state.currentReport) return;
  preview.replaceChildren(el('span', 'txt-muted', t('revise.exportBadgeEmpty')));
}

async function refreshExportPreviews() {
  const preview = document.getElementById('export-badge-preview');
  if (!preview) return;
  if (!state.currentReport) {
    renderExportPlaceholderIfEmpty();
    return;
  }
  try {
    const [readinessSvg, deaiSvg] = await Promise.all([
      apiPost('/api/export/badge', { report: state.currentReport, kind: 'readiness' }, true),
      apiPost('/api/export/badge', { report: state.currentReport, kind: 'deai' }, true),
    ]);
    preview.replaceChildren();
    const img1 = document.createElement('img');
    img1.className = 'badge-img';
    img1.alt = 'Readiness Badge';
    img1.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(readinessSvg)}`;
    preview.appendChild(img1);

    const img2 = document.createElement('img');
    img2.className = 'badge-img';
    img2.alt = 'Pre-2023 De-AI Badge';
    img2.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(deaiSvg)}`;
    preview.appendChild(img2);
  } catch {
    renderExportPlaceholderIfEmpty();
  }
}

function buildMarkdownSummaryExport(report) {
  const mg = report.mathGate || {};
  const ac = report.acMetaReview || {};
  const rdy = report.tier0?.readinessSignals || report.readinessSignals || null;
  const reb = report.rebuttalSimulation || null;
  const items = report.revisionPlan?.items || [];
  const lines = [
    `# AreaChair Report — ${report.manuscript?.title || 'Manuscript'}`,
    '',
    `- **Venue**: ${report.venue?.name || 'n/a'} (${report.venue?.subfield || 'cs'})`,
    `- **Verdict**: ${mg.verdict || report.status} (${mg.venueNativeDecision || 'n/a'})`,
    ...(Number.isFinite(Number(mg.qualityWeightedMean))
      ? [`- **Raw vs Denoised Mean**: ${fmtSignedFixed(mg.confidenceWeightedMean ?? mg.rawMeanEffectiveScore ?? 0, 3)} -> ${fmtSignedFixed(mg.qualityWeightedMean, 3)} (Delta ${fmtSignedFixed(mg.meanDeltaFromDenoising ?? 0, 3)})`]
      : []),
    ...(Number.isFinite(Number(mg.acceptProbability))
      ? [`- **Calibrated P(Accept) / Tier**: ${fmtProbPct(mg.acceptProbability)} (${String(mg.tierPrediction || 'n/a').toUpperCase()})`]
      : []),
    `- **Tier-0**: ${report.tier0?.verdict || 'n/a'} (${report.tier0?.summary?.blockers ?? 0} blockers, ${report.tier0?.summary?.warnings ?? 0} warnings)`,
    ...(rdy
      ? [`- **Manuscript Readiness ($0)**: ${rdy.overallScore ?? rdy.readinessScore ?? 'n/a'}/100 (${rdy.readinessBand || 'n/a'})`]
      : []),
    `- **Pre-2023 De-AI**: ${report.deai?.overallFlavorIndex ?? 'n/a'}/100 (${report.deai?.riskBand || 'n/a'})`,
    ...(reb && Number.isFinite(Number(reb.expectedScoreDelta10pt ?? reb.expectedNativeDelta))
      ? [`- **Rebuttal Forecast**: Expected Delta ${fmtSignedFixed(reb.expectedScoreDelta10pt ?? reb.expectedNativeDelta, 2)} pts (10-pt) · Winnability ${reb.winnability || 'n/a'}`]
      : []),
    '',
    '## Area Chair Meta-Review',
    '',
    ac.summary || '(No meta-review summary)',
    ...(ac.qualityDenoisingNote ? ['', `> **Quality & Denoising**: ${ac.qualityDenoisingNote}`] : []),
    '',
    '## Revision Checklist',
    '',
  ];
  for (const it of items) {
    lines.push(`- [${it.priority}] (${it.route}, ${it.anchor}) **${it.issue}** — ${it.howToFix}`);
  }
  lines.push('');
  return lines.join('\n');
}

function applyFullReportToUi(report) {
  state.currentReport = report;
  state.preflightForCurrentPaper = hasPreflight(report);
  state.reviewForCurrentPaper = hasFullReview(report);
  clearHostPacketBox();
  if (report.manuscript) {
    state.currentManuscript = report.manuscript;
    renderLoadedPaperBar();
  }
  if (report.venueMatches) {
    state.currentVenueMatches = report.venueMatches;
    renderVenueSuggestions();
  }
  const sel = document.getElementById('venue-select');
  if (sel && report.venue?.id) {
    sel.value = report.venue.id;
    renderSelectedVenuePreview();
    renderVenueSuggestions();
  }
  const diffFrom = document.getElementById('diff-from-select');
  const diffTo = document.getElementById('diff-to-select');
  if (diffFrom && report.venue?.id && Array.from(diffFrom.options).some((o) => o.value === report.venue.id)) {
    diffFrom.value = report.venue.id;
    if (diffTo && diffTo.value && diffTo.value !== diffFrom.value && state.token) {
      apiPost('/api/diff', { fromVenueId: diffFrom.value, toVenueId: diffTo.value })
        .then((d) => {
          state.currentDiff = d;
          renderDiffResult(d);
        })
        .catch(() => {});
    }
  }

  state.checkedRevisionIds.clear();
  state.rebuttalDraftsBySeat = {};
  state.rebuttalGlobalDraft = report.sampleRebuttalDraft || '';
  renderPreflightTab(report);
  renderReviewTab(report);
  renderRevisionChecklist();
  renderStoryCoachPanel(report.storyAudit);
  updateContextTopbars();
  renderExistingReviewLink();

  const rebBox = document.getElementById('rebuttal-textarea');
  if (rebBox) {
    rebBox.value = state.rebuttalGlobalDraft;
  }
  renderRebuttalThreads(report, report.rebuttalSimulation || null);
  renderRebuttalResults(report.rebuttalSimulation || null);
  refreshExportPreviews();
}

/* ===========================
   ACTIONS & API CALLS
   =========================== */

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function triggerBlobDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
}

async function ingestSelectedFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  showToast(t('toasts.readingFiles', { count: fileList.length }), 'accent');
  try {
    const files = [];
    for (const file of fileList) {
      const ab = await file.arrayBuffer();
      files.push({ filename: file.name, contentBase64: arrayBufferToBase64(ab) });
    }
    const payload = files.length === 1 ? files[0] : { files };
    const res = await apiPost('/api/ingest', payload);
    clearHostPacketBox();
    state.currentManuscript = res.manuscript;
    state.currentVenueMatches = res.venueMatches;
    state.preflightForCurrentPaper = false;
    state.reviewForCurrentPaper = false;
    renderLoadedPaperBar();
    const topVenue = res.venueMatches?.matches?.[0]?.venueId;
    const sel = document.getElementById('venue-select');
    if (sel && topVenue) {
      sel.value = topVenue;
      renderSelectedVenuePreview();
    }
    renderVenueSuggestions();
    updateContextTopbars();
    renderExistingReviewLink();
    showToast(t('toasts.ingestedOk', {
      title: res.manuscript.title || res.manuscript.rootFile,
      venue: res.venueMatches?.matches?.[0]?.name || topVenue || '',
    }), 'good');
  } catch (err) {
    showToast(t('toasts.ingestFailed', { error: err.message }), 'bad');
  }
}

async function probeLocalAgents(useCustomPaths = false) {
  const btn = document.getElementById('cli-rescan-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = t('start.cliScanning');
  }
  try {
    const data = useCustomPaths && state.token
      ? await apiPost('/api/agents/probe', { customPaths: state.customCliPaths })
      : await apiGet('/api/agents');
    state.localAgents = data.agents || [];
    state.ollamaModels = data.ollamaModels || [];
    if (Array.isArray(data.apiPresets) && data.apiPresets.length > 0) {
      state.apiPresets = data.apiPresets;
    }
    renderLocalAgentsUi();
    renderApiPresetsUi();
    if (useCustomPaths) {
      showToast(t('toasts.agentsRefreshed', { count: data.availableCount ?? 0 }), 'good');
    }
  } catch (err) {
    if (useCustomPaths) {
      showToast(t('toasts.agentsProbeFailed', { error: err.message }), 'bad');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = t('start.cliRescan');
    }
  }
}

function buildReviewRequestPayload({ dryRun = false } = {}) {
  const venueId = document.getElementById('venue-select')?.value || 'iclr';
  const tier = document.getElementById('tier-select')?.value || 'standard';
  const roundtableMode = document.getElementById('roundtable-select')?.value || 'api';
  const forcePastTier0 = Boolean(document.getElementById('force-past-tier0')?.checked);
  const desc = getActiveEngineDescriptor();

  const payload = {
    manuscript: state.currentManuscript,
    venueId,
    tier,
    roundtableMode,
    model: desc.model,
    forcePastTier0,
    dryRun,
  };

  if (state.engineTab === 'api') {
    const apiConfig = {};
    if (state.apiBaseUrl.trim()) apiConfig.baseUrl = state.apiBaseUrl.trim();
    if (state.apiKey.trim()) apiConfig.apiKey = state.apiKey.trim();
    if (Object.keys(apiConfig).length > 0) payload.apiConfig = apiConfig;
    const budget = Number(document.getElementById('api-budget-input')?.value);
    if (Number.isFinite(budget) && budget > 0) payload.maxBudgetUsd = budget;
    if (document.getElementById('api-free-privacy-check')?.checked) {
      payload.confirmNonConfidential = true;
    }
  } else if (state.engineTab === 'cli') {
    if (Object.keys(state.customCliPaths).length > 0) {
      payload.apiConfig = { customCliPaths: { ...state.customCliPaths } };
    }
    if (Object.keys(state.seatModels).length > 0) {
      payload.seatModels = { ...state.seatModels };
    }
  }

  return payload;
}

async function runHostPacketAction() {
  if (!state.currentManuscript) {
    showToast(t('toasts.needPaper'), 'bad');
    return;
  }
  const venueId = document.getElementById('venue-select')?.value || 'iclr';
  const tier = document.getElementById('tier-select')?.value || 'standard';
  setBusy(true);
  try {
    const res = await apiPost('/api/host-packet', {
      manuscript: state.currentManuscript,
      venueId,
      tier,
      lang: state.lang,
    });
    state.currentHostPacket = res;
    state.currentHostSessionId = res.sessionId || null;
    state.currentManuscript = res.manuscript || state.currentManuscript;
    state.currentReport = {
      ...(state.currentReport || {}),
      venue: { id: res.venueSpec.id, name: res.venueSpec.name, subfield: res.venueSpec.subfield },
      venueSpec: res.venueSpec,
      manuscript: res.manuscript,
      tier0: res.tier0,
      deai: res.deai,
      deaiRewritePlan: res.deaiRewritePlan,
      storyAudit: res.storyAudit,
    };
    state.preflightForCurrentPaper = hasPreflight(state.currentReport);
    renderPreflightTab(state.currentReport);
    renderStoryCoachPanel(res.storyAudit);
    updateContextTopbars();
    renderExistingReviewLink();

    const covPct = res.coverage?.mainBodyCoveragePct ?? 100;
    const suspicious = Boolean(res.coverage?.extractionSuspicious || covPct < 95);
    const markdown = res.markdown || '';
    let copied = false;
    if (markdown && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(markdown);
        copied = true;
      } catch {
        copied = false;
      }
    }
    state.hostPacketAutoCopied = copied;
    state.hostPacketSuspicious = suspicious;

    const handoffCard = document.getElementById('single-agent-handoff');
    const box = document.getElementById('host-packet-box');
    const out = document.getElementById('host-packet-output');
    const previewDetails = document.getElementById('host-packet-preview-details');
    if (handoffCard) handoffCard.classList.remove('is-hidden');
    if (box && out) {
      box.classList.remove('is-hidden');
      out.value = markdown;
    }
    if (previewDetails) previewDetails.open = false;
    renderHostPacketHint();
    renderSseStatusTag();
    updateManualImportLinkVisibility();
    handoffCard?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    if (suspicious) {
      showToast(t('toasts.hostPacketWarn', { cov: covPct }), 'bad');
    } else if (copied) {
      showToast(t('toasts.hostPacketAutoCopied', { cov: covPct }), 'good');
    } else {
      showToast(t('toasts.hostPacketReady', { cov: covPct }), 'good');
    }
  } catch (err) {
    showToast(t('toasts.hostPacketFailed', { error: err.message }), 'bad');
  } finally {
    setBusy(false);
  }
}

async function runDemoAction(caseId = 'ml-iclr') {
  showToast(t('toasts.loadingDemo', { label: 'ICLR ML' }), 'accent');
  setBusy(true);
  try {
    const data = await apiGet(`/api/demo/${encodeURIComponent(caseId)}`);
    closeGuideModal();
    closeSettingsModal();
    applyFullReportToUi(data);
    switchTab('review');
    showToast(t('toasts.demoLoaded', {
      venue: data.venue?.name || 'ICLR',
      verdict: tv(data.mathGate?.verdict || data.status),
    }), 'good');
  } catch (err) {
    showToast(t('toasts.demoFailed', { error: err.message }), 'bad');
  } finally {
    setBusy(false);
  }
}

async function runClipboardImportAction() {
  const manualDetails = document.getElementById('host-manual-import-details');
  const ta = document.getElementById('host-import-input');
  if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
    if (manualDetails) manualDetails.open = true;
    ta?.focus();
    showToast(t('toasts.clipboardReadBlocked'), 'warn');
    return;
  }
  try {
    const clipText = await navigator.clipboard.readText();
    if (!String(clipText || '').trim()) {
      showToast(t('toasts.clipboardImportEmpty'), 'warn');
      return;
    }
    if (ta) ta.value = clipText;
    await runHostImportAction(clipText);
  } catch {
    if (manualDetails) manualDetails.open = true;
    ta?.focus();
    showToast(t('toasts.clipboardReadBlocked'), 'warn');
  }
}

async function pullLatestImportedReport(evMeta) {
  if (evMeta?.sessionId && state.currentHostSessionId && evMeta.sessionId !== state.currentHostSessionId) {
    showToast(t('toasts.hostImportStaleSkipped'), 'warn');
    return;
  }
  if (evMeta?.isCurrentSession === false) {
    showToast(t('toasts.hostImportStaleSkipped'), 'warn');
    return;
  }
  const latest = await apiGet('/api/report/latest');
  if (!latest?.hasReport || !latest.report) return;
  if (state.currentReport?.runId && state.currentReport.runId === latest.report.runId) {
    return;
  }
  const settingsOpen = !document.getElementById('settings-modal')?.classList.contains('is-hidden');
  applyFullReportToUi(latest.report);
  if (settingsOpen && state.engineTab !== 'none') {
    showToast(t('toasts.hostImportAutoSync', {
      venue: evMeta?.venueName || latest.report.venue?.name || '',
      verdict: tv(latest.report.mathGate?.verdict || latest.report.status),
    }), 'good');
    return;
  }
  closeSettingsModal();
  closeGuideModal();
  switchTab('review');
  showToast(t('toasts.hostImportAutoSync', {
    venue: evMeta?.venueName || latest.report.venue?.name || '',
    verdict: tv(latest.report.mathGate?.verdict || latest.report.status),
  }), 'good');
}

async function runHostImportAction(rawTextOverride = null) {
  if (state.hostImportBusy) return;
  const inp = document.getElementById('host-import-input');
  const rawText = rawTextOverride !== null ? String(rawTextOverride) : (inp?.value || '');
  if (!rawText.trim()) {
    showToast(t('toasts.hostImportEmpty'), 'bad');
    return;
  }
  state.hostImportBusy = true;
  const btn = document.getElementById('host-import-btn');
  const clipBtn = document.getElementById('host-clipboard-import-btn');
  const fileBtn = document.getElementById('host-import-file-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = t('start.noneImportWorking');
  }
  if (clipBtn) clipBtn.disabled = true;
  if (fileBtn) fileBtn.disabled = true;
  try {
    const venueId = document.getElementById('venue-select')?.value || 'iclr';
    const data = await apiPost('/api/host-import', {
      sessionId: state.currentHostSessionId || undefined,
      venueId,
      manuscript: state.currentManuscript || undefined,
      rawText,
    });
    applyFullReportToUi(data);
    closeSettingsModal();
    closeGuideModal();
    switchTab('review');
    showToast(t('toasts.hostImportOk', {
      venue: data.venue?.name || venueId,
      verdict: tv(data.mathGate?.verdict || data.status),
    }), 'good');
  } catch (err) {
    showToast(t('toasts.hostImportFailed', { error: err.message }), 'bad');
  } finally {
    state.hostImportBusy = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = t('start.noneImportBtn');
    }
    if (clipBtn) clipBtn.disabled = false;
    if (fileBtn) fileBtn.disabled = false;
  }
}

async function runCheckAction() {
  if (!state.currentManuscript) {
    showToast(t('toasts.needPaper'), 'bad');
    return;
  }
  const venueId = document.getElementById('venue-select')?.value || 'iclr';
  setBusy(true);
  showToast(t('toasts.runningCheck', { venue: venueId.toUpperCase() }), 'accent');
  try {
    const data = await apiPost('/api/check', {
      manuscript: state.currentManuscript,
      venueId,
    });
    state.currentManuscript = data.manuscript;
    state.currentReport = {
      ...(state.currentReport || {}),
      venue: { id: data.venueSpec.id, name: data.venueSpec.name, subfield: data.venueSpec.subfield },
      venueSpec: data.venueSpec,
      manuscript: data.manuscript,
      tier0: data.tier0,
      deai: data.deai,
      deaiRewritePlan: data.deaiRewritePlan,
      storyAudit: data.storyAudit,
    };
    state.preflightForCurrentPaper = hasPreflight(state.currentReport);
    renderPreflightTab(state.currentReport);
    renderStoryCoachPanel(data.storyAudit);
    updateContextTopbars();
    renderExistingReviewLink();
    switchTab('preflight');
    showToast(t('toasts.checkDone', {
      tier0: tv(data.tier0.verdict),
      deai: data.deai.overallFlavorIndex,
    }), 'good');
  } catch (err) {
    showToast(t('toasts.checkFailed', { error: err.message }), 'bad');
  } finally {
    setBusy(false);
  }
}

async function runPrimaryAction() {
  if (!state.currentManuscript) {
    showToast(t('toasts.needPaper'), 'bad');
    return;
  }

  if (state.engineTab === 'none') {
    await runHostPacketAction();
    return;
  }

  const desc = getActiveEngineDescriptor();
  const payload = buildReviewRequestPayload({ dryRun: false });
  setBusy(true);
  showToast(t('toasts.runningReview', { venue: payload.venueId.toUpperCase(), engine: desc.modeLabel }), 'accent');
  try {
    const data = await apiPost('/api/review', payload);
    applyFullReportToUi(data);
    switchTab('review');
    showToast(t('toasts.reviewDone', { verdict: tv(data.mathGate?.verdict || data.status) }), 'good');
  } catch (err) {
    showToast(t('toasts.reviewFailed', { error: err.message }), 'bad');
  } finally {
    setBusy(false);
  }
}

async function runCostEstimateAction() {
  if (!state.currentManuscript) {
    showToast(t('toasts.needPaper'), 'bad');
    return;
  }
  const btn = document.getElementById('api-estimate-btn');
  const out = document.getElementById('api-estimate-output');
  if (btn) {
    btn.disabled = true;
    btn.textContent = t('start.apiEstimating');
  }
  try {
    const payload = buildReviewRequestPayload({ dryRun: true });
    const data = await apiPost('/api/review', payload);
    const est = data.budgetEstimate || data.budget || {};
    const tokens = est.estimatedTotalTokens ?? est.totalInputTokens ?? est.tokens ?? 'n/a';
    const usd = Number(est.worstCaseCapUsd ?? est.estimatedWorstCaseUsd ?? est.actualCostUsd ?? 0).toFixed(4);
    const calls = est.maxCallsDag ?? est.totalCalls ?? est.callsMade ?? 'n/a';
    if (out) {
      out.classList.remove('is-hidden');
      out.textContent = t('start.apiEstimateSummary', { tokens, usd, calls });
    }
  } catch (err) {
    showToast(t('toasts.estimateFailed', { error: err.message }), 'bad');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = t('start.apiEstimateBtn');
    }
  }
}

/* ===========================
   EVENT BINDING & BOOTSTRAP
   =========================== */

function bindEvents() {
  // Brand home button
  document.getElementById('brand-home-btn')?.addEventListener('click', () => switchTab('start'));

  // Primary nav tabs (3 top-level tabs: Start, Storytelling, Retarget)
  for (const btn of document.querySelectorAll('.nav-btn')) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }

  // Contextual navigation buttons across per-page topbars, footers & start shortcuts
  for (const btn of document.querySelectorAll('[data-goto-tab]')) {
    btn.addEventListener('click', () => switchTab(btn.dataset.gotoTab));
  }

  // Preflight contextual continue button
  document.getElementById('preflight-continue-btn')?.addEventListener('click', () => {
    if (state.reviewForCurrentPaper && hasFullReview(state.currentReport)) {
      switchTab('review');
    } else {
      runPrimaryAction();
    }
  });

  // Revise & Rebuttal 2-pill jump bar
  for (const pill of document.querySelectorAll('.rev-jump-pill')) {
    pill.addEventListener('click', () => {
      for (const p of document.querySelectorAll('.rev-jump-pill')) {
        p.classList.toggle('is-active', p === pill);
      }
      const target = document.getElementById(pill.dataset.jumpTarget);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // Roundtable mode switcher (Discussion / Arena / Audit Log)
  for (const btn of document.querySelectorAll('.rt-mode-btn')) {
    btn.addEventListener('click', () => switchRtMode(btn.dataset.rtMode));
  }

  // Header controls
  document.getElementById('guide-open-btn')?.addEventListener('click', openGuideModal);
  document.getElementById('start-quick-guide-btn')?.addEventListener('click', openGuideModal);
  document.getElementById('guide-close-btn')?.addEventListener('click', closeGuideModal);
  document.getElementById('guide-done-btn')?.addEventListener('click', closeGuideModal);
  document.getElementById('guide-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeGuideModal();
  });
  document.getElementById('guide-demo-btn')?.addEventListener('click', () => runDemoAction('ml-iclr'));
  document.getElementById('start-quick-demo-btn')?.addEventListener('click', () => runDemoAction('ml-iclr'));

  document.getElementById('lang-toggle')?.addEventListener('click', () => {
    applyLanguage(state.lang === 'zh-CN' ? 'en' : 'zh-CN');
  });
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  // Settings Modal triggers & dismissal
  document.getElementById('engine-settings-btn')?.addEventListener('click', () => openSettingsModal());
  document.getElementById('open-settings-btn')?.addEventListener('click', () => openSettingsModal());
  document.getElementById('start-mode-config-btn')?.addEventListener('click', () => {
    openSettingsModal(state.engineTab === 'api' ? 'api' : 'cli');
  });
  document.getElementById('settings-goto-single-agent-btn')?.addEventListener('click', () => {
    closeSettingsModal();
    switchEngineTab('none', true);
    switchTab('start');
    document.getElementById('run-primary-btn')?.focus();
  });
  document.getElementById('settings-close-btn')?.addEventListener('click', closeSettingsModal);
  document.getElementById('settings-done-btn')?.addEventListener('click', closeSettingsModal);
  document.getElementById('settings-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSettingsModal();
  });

  // Panel size & roundtable selects update Start summary live
  document.getElementById('tier-select')?.addEventListener('change', renderStartEngineSummary);
  document.getElementById('roundtable-select')?.addEventListener('change', renderStartEngineSummary);

  // Activity stream drawer inside Settings modal
  const actBtn = document.getElementById('activity-toggle-btn');
  const activityDrawer = document.getElementById('activity-drawer');
  actBtn?.addEventListener('click', () => {
    const hidden = activityDrawer.classList.toggle('is-hidden');
    actBtn.setAttribute('aria-expanded', String(!hidden));
  });
  document.getElementById('activity-clear-btn')?.addEventListener('click', () => {
    document.getElementById('activity-feed')?.replaceChildren();
  });

  // Navbar Export popover dropdown
  document.getElementById('export-menu-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleExportMenu();
  });
  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('export-menu-wrap');
    if (wrap && !wrap.contains(e.target)) {
      closeExportMenu();
    }
  });

  // Escape key closes topmost overlay
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const pop = document.getElementById('export-popover');
    if (pop && !pop.classList.contains('is-hidden')) {
      closeExportMenu();
      return;
    }
    const guideModal = document.getElementById('guide-modal');
    if (guideModal && !guideModal.classList.contains('is-hidden')) {
      closeGuideModal();
      return;
    }
    const modal = document.getElementById('settings-modal');
    if (modal && !modal.classList.contains('is-hidden')) {
      closeSettingsModal();
      return;
    }
    const inspector = document.getElementById('anchor-inspector');
    if (inspector && !inspector.classList.contains('is-hidden')) {
      inspector.classList.add('is-hidden');
    }
  });

  // Inspector close
  document.getElementById('inspector-close')?.addEventListener('click', () => {
    document.getElementById('anchor-inspector')?.classList.add('is-hidden');
  });

  // Dropzone & file input
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('file-input');
  document.getElementById('browse-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput?.click();
  });
  dropzone?.addEventListener('click', () => fileInput?.click());
  dropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput?.click();
    }
  });
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) ingestSelectedFiles(e.dataTransfer.files);
  });
  fileInput?.addEventListener('change', () => {
    if (fileInput.files?.length) ingestSelectedFiles(fileInput.files);
  });
  document.getElementById('change-paper-btn')?.addEventListener('click', () => {
    document.getElementById('dropzone')?.classList.remove('is-hidden');
    document.getElementById('loaded-paper-bar')?.classList.add('is-hidden');
    const pasteBox = document.getElementById('paste-box');
    const toggleBtn = document.getElementById('toggle-paste-btn');
    if (pasteBox && toggleBtn) {
      pasteBox.classList.add('is-hidden');
      toggleBtn.textContent = t('start.pasteToggle');
    }
  });

  // Paste toggle & ingest
  document.getElementById('toggle-paste-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const box = document.getElementById('paste-box');
    const hidden = box.classList.toggle('is-hidden');
    e.currentTarget.textContent = hidden ? t('start.pasteToggle') : t('start.pasteHide');
  });
  document.getElementById('ingest-paste-btn')?.addEventListener('click', async () => {
    const text = document.getElementById('paste-text')?.value || '';
    const filename = document.getElementById('paste-filename')?.value || 'draft.tex';
    if (!text.trim()) {
      showToast(t('toasts.pasteEmpty'), 'bad');
      return;
    }
    try {
      const res = await apiPost('/api/ingest', { filename, text });
      clearHostPacketBox();
      state.currentManuscript = res.manuscript;
      state.currentVenueMatches = res.venueMatches;
      state.preflightForCurrentPaper = false;
      state.reviewForCurrentPaper = false;
      document.getElementById('paste-box')?.classList.add('is-hidden');
      const togglePasteBtn = document.getElementById('toggle-paste-btn');
      if (togglePasteBtn) togglePasteBtn.textContent = t('start.pasteToggle');
      renderLoadedPaperBar();
      const topVenue = res.venueMatches?.matches?.[0]?.venueId;
      const sel = document.getElementById('venue-select');
      if (sel && topVenue) {
        sel.value = topVenue;
        renderSelectedVenuePreview();
      }
      renderVenueSuggestions();
      updateContextTopbars();
      renderExistingReviewLink();
      showToast(t('toasts.ingestedOk', {
        title: res.manuscript.title || filename,
        venue: res.venueMatches?.matches?.[0]?.name || topVenue || '',
      }), 'good');
    } catch (err) {
      showToast(t('toasts.ingestFailed', { error: err.message }), 'bad');
    }
  });

  // Venue search & selection
  document.getElementById('venue-search')?.addEventListener('input', (e) => {
    state.venueSearchQuery = e.target.value;
    populateVenueSelects();
    updateContextTopbars();
  });
  document.getElementById('venue-select')?.addEventListener('change', () => {
    clearHostPacketBox();
    renderSelectedVenuePreview();
    renderVenueSuggestions();
    updateContextTopbars();
  });

  // Engine tabs (Settings modal + Start inline 3-mode quick switcher)
  for (const btn of document.querySelectorAll('.seg-btn')) {
    btn.addEventListener('click', () => switchEngineTab(btn.dataset.engineTab, true));
  }
  for (const btn of document.querySelectorAll('[data-quick-engine]')) {
    btn.addEventListener('click', () => switchEngineTab(btn.dataset.quickEngine, true));
  }
  document.getElementById('cli-rescan-btn')?.addEventListener('click', () => probeLocalAgents(true));
  document.getElementById('cli-apply-paths-btn')?.addEventListener('click', () => {
    const otherId = (document.getElementById('cli-other-id')?.value || '').trim();
    const otherPath = (document.getElementById('cli-other-path')?.value || '').trim();
    if (otherId && otherPath) {
      state.customCliPaths[otherId] = otherPath;
    }
    probeLocalAgents(true);
  });

  // API inputs
  document.getElementById('api-model-input')?.addEventListener('input', (e) => {
    state.apiModel = e.target.value;
    renderApiPresetsUi();
    updateEngineStatusUi();
  });
  document.getElementById('api-base-url-input')?.addEventListener('input', (e) => {
    state.apiBaseUrl = e.target.value;
  });
  document.getElementById('api-key-input')?.addEventListener('input', (e) => {
    state.apiKey = e.target.value;
    updateEngineStatusUi();
  });
  document.getElementById('api-estimate-btn')?.addEventListener('click', runCostEstimateAction);

  // Single-Agent Live Handoff & import controls on Start
  document.getElementById('start-manual-import-link')?.addEventListener('click', () => {
    const handoffCard = document.getElementById('single-agent-handoff');
    const manualDetails = document.getElementById('host-manual-import-details');
    if (handoffCard) handoffCard.classList.remove('is-hidden');
    if (manualDetails) manualDetails.open = true;
    renderSseStatusTag();
    updateManualImportLinkVisibility();
    handoffCard?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    document.getElementById('host-import-input')?.focus();
  });
  document.getElementById('host-clipboard-import-btn')?.addEventListener('click', runClipboardImportAction);
  document.getElementById('copy-host-packet-btn')?.addEventListener('click', async () => {
    const txt = document.getElementById('host-packet-output')?.value || '';
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      state.hostPacketAutoCopied = true;
      renderHostPacketHint();
      showToast(t('toasts.hostPacketCopied'), 'good');
    } catch {
      showToast(t('toasts.hostPacketCopyFailed'), 'warn');
    }
  });
  document.getElementById('download-host-packet-btn')?.addEventListener('click', () => {
    const txt = document.getElementById('host-packet-output')?.value || '';
    if (!txt) return;
    const fname = state.currentHostPacket?.filename || 'areachair-host-packet.md';
    triggerBlobDownload(txt, fname, 'text/markdown;charset=utf-8');
    showToast(t('toasts.exportDone', { file: fname }), 'good');
  });
  document.getElementById('host-import-btn')?.addEventListener('click', () => runHostImportAction());
  const importFileInput = document.getElementById('host-import-file');
  document.getElementById('host-import-file-btn')?.addEventListener('click', () => importFileInput?.click());
  importFileInput?.addEventListener('change', async () => {
    const file = importFileInput.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const ta = document.getElementById('host-import-input');
      if (ta) ta.value = txt;
      await runHostImportAction(txt);
    } catch (err) {
      showToast(t('toasts.hostImportFailed', { error: err.message }), 'bad');
    } finally {
      importFileInput.value = '';
    }
  });

  // Primary & secondary CTAs
  document.getElementById('run-primary-btn')?.addEventListener('click', runPrimaryAction);
  document.getElementById('run-check-btn')?.addEventListener('click', runCheckAction);

  // De-AI Fidelity verifier & sample test filler
  document.getElementById('fidelity-sample-btn')?.addEventListener('click', () => {
    const orig = document.getElementById('fidelity-orig');
    const rew = document.getElementById('fidelity-rew');
    if (orig) {
      orig.value = 'In recent years, our pivotal framework leverages a comprehensive loss L = \\sum_i w_i \\ell_i and achieves 94.2% accuracy (p < 0.01) on ImageNet [12], underscoring superior generalization.';
    }
    if (rew) {
      rew.value = 'Our weighted loss L = \\sum_i w_i \\ell_i reaches 95.2% accuracy (p < 0.01) on ImageNet [12], reducing variance across five seeds.';
    }
    showToast(t('toasts.fidelitySampleLoaded'), 'accent');
  });
  document.getElementById('verify-fidelity-btn')?.addEventListener('click', async () => {
    const originalText = document.getElementById('fidelity-orig')?.value || '';
    const rewrittenText = document.getElementById('fidelity-rew')?.value || '';
    const outBox = document.getElementById('fidelity-result');
    if (!originalText.trim() || !rewrittenText.trim()) {
      showToast(t('toasts.fidelityNeedBoth'), 'bad');
      return;
    }
    try {
      const res = await apiPost('/api/deai/verify', { originalText, rewrittenText });
      outBox.replaceChildren();
      if (res.passed) {
        const s = res.preservedStats || {};
        outBox.appendChild(el('div', 'calm-banner', t('preflight.fidelityPass', {
          numOk: s.numbersPreserved ?? 0,
          numAll: s.numbersOriginal ?? 0,
          citOk: s.citationsPreserved ?? 0,
          citAll: s.citationsOriginal ?? 0,
          eqOk: s.equationsPreserved ?? 0,
          eqAll: s.equationsOriginal ?? 0,
          entOk: s.entitiesPreserved ?? 0,
          entAll: s.entitiesOriginal ?? 0,
        })));
      } else {
        const wrap = el('div', 'calm-banner calm-banner-bad');
        wrap.appendChild(el('strong', '', t('preflight.fidelityFail', { count: (res.violations || []).length })));
        const ul = el('ul', 'clean-list');
        for (const v of res.violations || []) {
          ul.appendChild(el('li', '', `[${v.severity}] ${v.category}: ${v.message}`));
        }
        wrap.appendChild(ul);
        outBox.appendChild(wrap);
      }
    } catch (err) {
      showToast(err.message, 'bad');
    }
  });

  // Methods search & filter
  let searchTimer = null;
  document.getElementById('methods-search')?.addEventListener('input', (e) => {
    state.methodsQuery = e.target.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadMethodsMatrix().catch(() => {}), 180);
  });
  for (const btn of document.querySelectorAll('#methods-tier-filters .filter-chip')) {
    btn.addEventListener('click', () => {
      state.methodsTierFilter = btn.dataset.tier || '';
      for (const b of document.querySelectorAll('#methods-tier-filters .filter-chip')) {
        b.classList.toggle('is-active', b === btn);
      }
      loadMethodsMatrix().catch(() => {});
    });
  }

  // Revision route filters
  for (const btn of document.querySelectorAll('#rev-route-filters .filter-chip')) {
    btn.addEventListener('click', () => {
      state.revFilter = btn.dataset.revFilter || 'all';
      for (const b of document.querySelectorAll('#rev-route-filters .filter-chip')) {
        b.classList.toggle('is-active', b === btn);
      }
      renderRevisionChecklist();
    });
  }

  // Rebuttal OpenReview discussion thread simulator
  document.getElementById('rebuttal-textarea')?.addEventListener('input', (e) => {
    state.rebuttalGlobalDraft = e.target.value;
  });
  document.getElementById('load-sample-rebuttal-btn')?.addEventListener('click', () => {
    if (!state.currentReport) {
      showToast(t('toasts.rebuttalNoSample'), 'warn');
      return;
    }
    const generated = buildDynamicRebuttalDraft(state.currentReport);
    state.rebuttalGlobalDraft = generated.general;
    state.rebuttalDraftsBySeat = { ...generated.perSeat };
    const ta = document.getElementById('rebuttal-textarea');
    if (ta) ta.value = generated.general;
    renderRebuttalThreads(state.currentReport, state.currentReport.rebuttalSimulation || null);
    showToast(t('toasts.rebuttalSampleLoaded'), 'accent');
  });
  document.getElementById('run-rebuttal-btn')?.addEventListener('click', async () => {
    if (!state.currentReport) {
      showToast(t('toasts.rebuttalNeedReport'), 'bad');
      return;
    }
    const globalResponse = String(document.getElementById('rebuttal-textarea')?.value || '').trim();
    const perSeatDrafts = {};
    for (const [sid, val] of Object.entries(state.rebuttalDraftsBySeat || {})) {
      const clean = String(val || '').trim();
      if (clean) perSeatDrafts[sid] = clean;
    }
    const combinedParts = [];
    if (globalResponse) combinedParts.push(`## General Response\n${globalResponse}`);
    for (const [sid, val] of Object.entries(perSeatDrafts)) {
      combinedParts.push(`## To Reviewer (${sid})\n${val}`);
    }
    const rebuttalDraft = combinedParts.join('\n\n');
    if (!rebuttalDraft.trim()) {
      showToast(t('toasts.rebuttalEmpty'), 'bad');
      return;
    }
    try {
      const sim = await apiPost('/api/rebuttal', {
        manuscript: state.currentManuscript,
        report: state.currentReport,
        reviewReport: state.currentReport,
        globalResponse,
        perSeatDrafts,
        rebuttalDraft,
        venueId: state.currentReport.venue?.id,
      });
      state.currentReport.rebuttalSimulation = sim;
      renderRebuttalResults(sim);
      renderRebuttalThreads(state.currentReport, sim);
      showToast(t('toasts.rebuttalDone', {
        before: tv(sim.beforeDecision?.verdict || 'n/a'),
        after: tv(sim.predictedAfterDecision?.verdict || 'n/a'),
      }), sim.decisionFlipped ? 'good' : 'accent');
    } catch (err) {
      showToast(t('toasts.rebuttalFailed', { error: err.message }), 'bad');
    }
  });

  // Retarget Diff
  const runDiff = async () => {
    const fromVenueId = document.getElementById('diff-from-select')?.value;
    const toVenueId = document.getElementById('diff-to-select')?.value;
    if (!fromVenueId || !toVenueId) return;
    try {
      const diff = await apiPost('/api/diff', { fromVenueId, toVenueId });
      state.currentDiff = diff;
      renderDiffResult(diff);
    } catch (err) {
      showToast(t('toasts.diffFailed', { error: err.message }), 'bad');
    }
  };
  document.getElementById('run-diff-btn')?.addEventListener('click', runDiff);
  document.getElementById('diff-swap-btn')?.addEventListener('click', () => {
    const a = document.getElementById('diff-from-select');
    const b = document.getElementById('diff-to-select');
    if (a && b) {
      const tmp = a.value;
      a.value = b.value;
      b.value = tmp;
      runDiff();
    }
  });
  for (const btn of document.querySelectorAll('#diff-presets .filter-chip')) {
    btn.addEventListener('click', () => {
      const a = document.getElementById('diff-from-select');
      const b = document.getElementById('diff-to-select');
      if (a && b) {
        a.value = btn.dataset.from;
        b.value = btn.dataset.to;
        runDiff();
      }
    });
  }

  // Export Popover actions
  document.getElementById('export-html-btn')?.addEventListener('click', async () => {
    closeExportMenu();
    if (!state.currentReport) {
      showToast(t('toasts.exportNeedReport'), 'bad');
      return;
    }
    try {
      const html = await apiPost('/api/export/html', { report: state.currentReport }, true);
      const fname = `areachair-${state.currentReport.venue?.id || 'report'}.html`;
      triggerBlobDownload(html, fname, 'text/html;charset=utf-8');
      showToast(t('toasts.exportDone', { file: fname }), 'good');
    } catch (err) {
      showToast(t('toasts.exportFailed', { error: err.message }), 'bad');
    }
  });
  document.getElementById('export-md-btn')?.addEventListener('click', () => {
    closeExportMenu();
    if (!state.currentReport) {
      showToast(t('toasts.exportNeedReport'), 'bad');
      return;
    }
    const fname = `areachair-${state.currentReport.venue?.id || 'report'}.md`;
    triggerBlobDownload(buildMarkdownSummaryExport(state.currentReport), fname, 'text/markdown;charset=utf-8');
    showToast(t('toasts.exportDone', { file: fname }), 'good');
  });
  document.getElementById('export-readiness-svg-btn')?.addEventListener('click', async () => {
    closeExportMenu();
    if (!state.currentReport) {
      showToast(t('toasts.exportNeedReport'), 'bad');
      return;
    }
    try {
      const svg = await apiPost('/api/export/badge', { report: state.currentReport, kind: 'readiness' }, true);
      const fname = `areachair-${state.currentReport.venue?.id || 'venue'}-readiness.svg`;
      triggerBlobDownload(svg, fname, 'image/svg+xml;charset=utf-8');
      showToast(t('toasts.exportDone', { file: fname }), 'good');
    } catch (err) {
      showToast(t('toasts.exportFailed', { error: err.message }), 'bad');
    }
  });
  document.getElementById('export-deai-svg-btn')?.addEventListener('click', async () => {
    closeExportMenu();
    if (!state.currentReport) {
      showToast(t('toasts.exportNeedReport'), 'bad');
      return;
    }
    try {
      const svg = await apiPost('/api/export/badge', { report: state.currentReport, kind: 'deai' }, true);
      const fname = 'areachair-deai-badge.svg';
      triggerBlobDownload(svg, fname, 'image/svg+xml;charset=utf-8');
      showToast(t('toasts.exportDone', { file: fname }), 'good');
    } catch (err) {
      showToast(t('toasts.exportFailed', { error: err.message }), 'bad');
    }
  });
  document.getElementById('export-json-btn')?.addEventListener('click', () => {
    closeExportMenu();
    if (!state.currentReport) {
      showToast(t('toasts.exportNeedReport'), 'bad');
      return;
    }
    const fname = `areachair-${state.currentReport.venue?.id || 'report'}.json`;
    triggerBlobDownload(`${JSON.stringify(state.currentReport, null, 2)}\n`, fname, 'application/json;charset=utf-8');
    showToast(t('toasts.exportDone', { file: fname }), 'good');
  });
}

async function bootstrap() {
  scrubAndExtractToken();
  initPreferences();
  bindEvents();
  connectSse();

  try {
    const [venuesRes, agentsRes] = await Promise.all([
      apiGet('/api/venues'),
      apiGet('/api/agents').catch(() => null),
    ]);
    state.venues = venuesRes.venues || [];

    if (agentsRes) {
      state.localAgents = agentsRes.agents || [];
      state.ollamaModels = agentsRes.ollamaModels || [];
      if (Array.isArray(agentsRes.apiPresets) && agentsRes.apiPresets.length > 0) {
        state.apiPresets = agentsRes.apiPresets;
      }
      const envPreset = state.apiPresets.find((p) => p.hasEnvKey && !p.local);
      if (envPreset) {
        state.selectedPresetId = envPreset.id;
        state.apiModel = envPreset.defaultModel || '';
        state.apiBaseUrl = envPreset.baseUrl || '';
      }
    }

    let savedEngine = null;
    try {
      savedEngine = window.localStorage.getItem('areachair-engine-tab');
    } catch {
      savedEngine = null;
    }
    const initialEngine = ['none', 'cli', 'api'].includes(savedEngine) ? savedEngine : 'none';
    switchEngineTab(initialEngine, false);

    populateVenueSelects();
    renderLocalAgentsUi();
    renderApiPresetsUi();
    renderRevisionChecklist();
    renderStoryCoachPanel(null);
    renderRebuttalThreads(null, null);
    renderExportPlaceholderIfEmpty();
    updateContextTopbars();
    renderExistingReviewLink();
    await loadMethodsMatrix();

    // Hydrate latest in-memory review report on page load / reload so pushed reviews persist across refreshes
    const latestRes = await apiGet('/api/report/latest').catch(() => null);
    if (latestRes?.hasReport && latestRes.report && !state.currentReport) {
      applyFullReportToUi(latestRes.report);
    }

    if (state.token) {
      const initialDiff = await apiPost('/api/diff', { fromVenueId: 'neurips', toVenueId: 'tpami' });
      state.currentDiff = initialDiff;
      renderDiffResult(initialDiff);
    }
  } catch (err) {
    showToast(t('toasts.bootstrapFailed', { error: err.message }), 'bad');
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
