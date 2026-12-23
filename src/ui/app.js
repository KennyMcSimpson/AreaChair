import { renderSafeMarkdown } from './markdown.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const state = {
  token: null,
  venues: [],
  subfields: [],
  demoCases: [],
  methodsData: null,
  methodsTierFilter: '',
  methodsQuery: '',
  revisionRouteFilter: '',
  checkedRevisionIds: new Set(),
  currentManuscript: null,
  currentVenueMatches: null,
  currentReport: null,
  currentDiff: null,
  activeDemoId: null,
};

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
    good: '#266948',
    warn: '#b87a1c',
    bad: '#c93b3b',
    accent: '#b85a3a',
    info: '#2f5a8a',
  };
  const h = tall ? 12 : 8;
  const r = tall ? 6 : 4;
  const svg = svgEl('svg', {
    class: tall ? 'bar-svg-tall' : 'bar-svg',
    viewBox: `0 0 100 ${h}`,
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: 100, height: h, rx: r, fill: 'currentColor', opacity: '0.14' }));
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
  svg.appendChild(svgEl('rect', { x: 0, y: 4, width: 100, height: 8, rx: 4, fill: 'currentColor', opacity: '0.12' }));
  svg.appendChild(svgEl('rect', { x: 0, y: 4, width: msX, height: 8, rx: 4, fill: '#b85a3a', opacity: '0.85' }));
  svg.appendChild(svgEl('rect', { x: preX - 1, y: 1, width: 2.2, height: 14, rx: 1, fill: '#266948' }));
  if (postX !== null) {
    svg.appendChild(svgEl('rect', { x: postX - 0.8, y: 2, width: 1.6, height: 12, rx: 0.8, fill: '#b87a1c' }));
  }
  return svg;
}

function fmtSigned(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 'n/a';
  return v > 0 ? `+${v}` : String(v);
}

function verdictToneClass(verdict) {
  const v = String(verdict || '').toUpperCase();
  if (['ACCEPT', 'PASS', 'LOW', 'STRONG', 'CHAMPION_READY', 'EVIDENCED', 'IN_BAND', 'RESOLVED', 'TIER_A_PROVEN_SUBSTANTIVE', 'HEALTHY'].includes(v)) {
    return 'pill-good';
  }
  if (['MINOR_REVISION', 'WARN', 'MODERATE', 'PARTIAL', 'SOLID_NEEDS_SHARPENING', 'INFO', 'TIER_B_USEFUL_TACTICAL', 'UNDETERMINED', 'PARTIALLY_ADDRESSED'].includes(v)) {
    return 'pill-warn';
  }
  return 'pill-bad';
}

function showToast(message, kind = 'accent') {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const node = el('div', `toast toast-${kind}`, message);
  region.appendChild(node);
  setTimeout(() => {
    node.remove();
  }, 4200);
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
    titleEl.textContent = 'Tier-0 Deterministic Preflight Findings';
    const findings = state.currentReport?.tier0?.findings || [];
    bodyEl.textContent = findings.length > 0
      ? findings.map((f) => `[${f.severity}] ${f.code} (${f.anchor}): ${f.message}\n  Fix: ${f.remediation}`).join('\n\n')
      : 'No Tier-0 findings recorded.';
  } else if (excerpts[anchor]) {
    titleEl.textContent = excerpts[anchor].title || anchor;
    bodyEl.textContent = excerpts[anchor].excerpt || '(No excerpt captured)';
  } else {
    titleEl.textContent = 'Manuscript Locator';
    bodyEl.textContent = `Anchor ${anchor} referenced in current review dossier.`;
  }
  drawer.classList.remove('is-hidden');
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
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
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
      // Keep status
    }
    throw new Error(errMsg);
  }
  return expectText ? res.text() : res.json();
}

function initTheme() {
  let saved = null;
  try {
    saved = window.localStorage.getItem('areachair-theme');
  } catch {
    saved = null;
  }
  const initial = saved || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(initial);
}

function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = t === 'dark' ? 'Light Theme' : 'Dark Theme';
  try {
    window.localStorage.setItem('areachair-theme', t);
  } catch {
    // Ignore storage error
  }
}

function switchTab(tabId) {
  for (const btn of document.querySelectorAll('.tab-btn')) {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    panel.classList.toggle('is-active', panel.id === `panel-${tabId}`);
  }
}

function connectSse() {
  const dot = document.getElementById('sse-dot');
  const label = document.getElementById('sse-label');
  const feed = document.getElementById('sse-feed');

  const appendFeed = (eventName, detail) => {
    if (!feed) return;
    const row = el('div', 'sse-entry');
    const ts = new Date().toLocaleTimeString();
    row.textContent = `[${ts}] ${eventName}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
    feed.prepend(row);
    while (feed.children.length > 40) {
      feed.lastElementChild.remove();
    }
  };

  try {
    const es = new EventSource('/api/stream');
    es.addEventListener('connected', () => {
      if (dot) dot.className = 'sse-dot is-live';
      if (label) label.textContent = 'SSE Live';
      appendFeed('connected', 'Subscribed to local deliberation stream');
    });
    const events = [
      'demo_started', 'ingest_complete', 'check_complete', 'review_started',
      'tier0_complete', 'deai_complete', 'roundtable_event', 'review_complete', 'rebuttal_complete',
    ];
    for (const evName of events) {
      es.addEventListener(evName, (evt) => {
        try {
          const parsed = JSON.parse(evt.data);
          appendFeed(evName, parsed);
          if (label) label.textContent = `SSE: ${evName}`;
        } catch {
          appendFeed(evName, evt.data);
        }
      });
    }
    es.onerror = () => {
      if (dot) dot.className = 'sse-dot is-error';
      if (label) label.textContent = 'SSE Reconnecting';
    };
  } catch {
    if (label) label.textContent = 'SSE Offline';
  }
}

function populateVenueSelects() {
  const selects = [
    document.getElementById('venue-select'),
    document.getElementById('diff-from-select'),
    document.getElementById('diff-to-select'),
  ];
  const bySubfield = new Map();
  for (const v of state.venues) {
    const key = v.subfieldDisplayName || v.subfield;
    if (!bySubfield.has(key)) bySubfield.set(key, []);
    bySubfield.get(key).push(v);
  }

  for (const sel of selects) {
    if (!sel) continue;
    sel.replaceChildren();
    for (const [sfName, list] of bySubfield.entries()) {
      const group = document.createElement('optgroup');
      group.label = sfName;
      for (const v of list) {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = `${v.name} (${v.rankings?.core || 'A'} · ${v.kind})`;
        group.appendChild(opt);
      }
      sel.appendChild(group);
    }
  }

  const venueSel = document.getElementById('venue-select');
  const diffFrom = document.getElementById('diff-from-select');
  const diffTo = document.getElementById('diff-to-select');
  if (venueSel) venueSel.value = 'iclr';
  if (diffFrom) diffFrom.value = 'neurips';
  if (diffTo) diffTo.value = 'tpami';
  renderSelectedVenuePreview();
}

function renderSelectedVenuePreview() {
  const box = document.getElementById('venue-preview-box');
  const sel = document.getElementById('venue-select');
  if (!box || !sel) return;
  const v = state.venues.find((x) => x.id === sel.value);
  if (!v) {
    box.textContent = 'Select a venue to inspect native review form & hard gates.';
    return;
  }
  box.replaceChildren();
  const titleRow = el('div', 'finding-row-head');
  titleRow.appendChild(el('strong', '', `${v.name} — ${v.fullName}`));
  titleRow.appendChild(el('span', 'pill pill-accent', `CORE ${v.rankings?.core || 'A'}`));
  titleRow.appendChild(el('span', 'mono-pill', v.platform || v.publisherName));
  box.appendChild(titleRow);

  const scale = v.reviewForm?.primaryRating;
  const hg = v.hardGates || {};
  const meta = el(
    'div',
    'txt-muted',
    `Scale: ${scale?.name || 'Rating'} [${(scale?.scale || []).join(', ')}] · Blinding: ${hg.blinding} · Limit: ${hg.maxBodyPages ? `${hg.maxBodyPages}p` : hg.maxWords ? `${hg.maxWords}w` : 'Archival'} · Rebuttal: ${hg.rebuttalModel}`
  );
  box.appendChild(meta);
}

function renderDemoCards() {
  const container = document.getElementById('demo-cards');
  if (!container) return;
  container.replaceChildren();

  for (const demo of state.demoCases) {
    const card = el('article', `demo-card${state.activeDemoId === demo.id ? ' is-selected' : ''}`);
    const top = el('div', 'demo-card-top');
    top.appendChild(el('span', 'pill pill-accent', demo.shortLabel));
    top.appendChild(el('span', 'mono-pill', demo.venueId.toUpperCase()));
    card.appendChild(top);

    card.appendChild(el('h3', 'demo-card-title', demo.title));
    card.appendChild(el('p', 'demo-card-desc', demo.highlight));

    const badges = el('div', 'badge-row');
    for (const b of demo.badges || []) {
      badges.appendChild(el('span', 'mono-pill', b));
    }
    card.appendChild(badges);

    const btn = el('button', 'btn btn-primary', `Launch ${demo.shortLabel} Live Showcase`);
    btn.type = 'button';
    btn.addEventListener('click', () => loadDemoCase(demo.id));
    card.appendChild(btn);

    container.appendChild(card);
  }
}

async function loadDemoCase(caseId) {
  showToast(`Running live offline pipeline for ${caseId}...`, 'accent');
  try {
    const data = await apiGet(`/api/demo/${encodeURIComponent(caseId)}`);
    state.activeDemoId = caseId;
    applyFullReportToUi(data);
    renderDemoCards();
    switchTab('glassbox');
    showToast(`Loaded ${data.venue?.name || caseId} Glass Box (${data.mathGate?.verdict || data.status})`, 'good');
  } catch (err) {
    showToast(`Demo failed: ${err.message}`, 'bad');
  }
}

function renderIngestSummary(ms) {
  const box = document.getElementById('ingest-summary');
  if (!box || !ms) return;
  box.classList.remove('is-hidden');
  box.replaceChildren();
  box.appendChild(el('strong', '', ms.title || ms.rootFile || 'Ingested Manuscript'));
  const m = ms.metrics || {};
  box.appendChild(
    el('div', 'txt-muted', `Format: ${ms.sourceFormat} · Root: ${ms.rootFile} · ~${m.estimatedBodyPages ?? 'n/a'} pages · ${m.bodyWords ?? 0} words · ${m.bibEntryCount ?? 0} refs · ${ms.sections?.length || 0} sections`)
  );
}

function renderVenueMatches(matchesObj) {
  const grid = document.getElementById('matcher-grid');
  const sfRow = document.getElementById('detected-subfields');
  if (!grid || !sfRow) return;

  sfRow.replaceChildren();
  for (const sf of matchesObj?.detectedSubfields || []) {
    if (sf.score <= 0) continue;
    sfRow.appendChild(el('span', 'pill pill-info', `${sf.displayName} (${sf.score}%)`));
  }

  grid.replaceChildren();
  const list = matchesObj?.matches || [];
  if (list.length === 0) {
    grid.appendChild(el('div', 'empty-state', 'No matching venues computed yet.'));
    return;
  }

  for (const m of list) {
    const card = el('article', 'venue-card');
    const head = el('div', 'venue-card-head');
    const left = el('div');
    left.appendChild(el('div', 'venue-card-name', `#${m.rank} ${m.name}`));
    left.appendChild(el('div', 'txt-muted', `${m.subfieldDisplayName} · ${m.kind} · CORE ${m.rankings?.core || 'A'}`));
    head.appendChild(left);
    head.appendChild(el('span', `pill ${m.fitScore >= 75 ? 'pill-good' : m.fitScore >= 55 ? 'pill-warn' : 'pill-bad'}`, `Fit ${m.fitScore}/100`));
    card.appendChild(head);

    card.appendChild(createBarSvg(m.fitScore, 100, m.fitScore >= 75 ? 'good' : m.fitScore >= 55 ? 'warn' : 'bad'));

    const subRow = el('div', 'badge-row');
    const subs = m.subscores || {};
    subRow.appendChild(el('span', 'mono-pill', `Domain ${subs.domainFit ?? 0}`));
    subRow.appendChild(el('span', 'mono-pill', `Len ${subs.lengthReadiness ?? 0}`));
    subRow.appendChild(el('span', 'mono-pill', `Signals ${subs.artifactSignalFit ?? 0}`));
    subRow.appendChild(el('span', 'mono-pill', `Gates ${subs.gateReadiness ?? 0}`));
    card.appendChild(subRow);

    if (Array.isArray(m.whyItFits) && m.whyItFits.length > 0) {
      const ul = el('ul', 'mini-list');
      for (const reason of m.whyItFits.slice(0, 2)) {
        ul.appendChild(el('li', '', reason));
      }
      card.appendChild(ul);
    }

    if (Array.isArray(m.whatBlocksIt) && m.whatBlocksIt.length > 0) {
      card.appendChild(el('div', 'txt-bad', `Watch: ${m.whatBlocksIt[0]}`));
    }

    const actions = el('div', 'row-actions');
    const pickBtn = el('button', 'btn btn-xs btn-secondary', `Select ${m.name}`);
    pickBtn.type = 'button';
    pickBtn.addEventListener('click', () => {
      const sel = document.getElementById('venue-select');
      if (sel) {
        sel.value = m.venueId;
        renderSelectedVenuePreview();
        showToast(`Target venue set to ${m.name}`, 'good');
      }
    });
    actions.appendChild(pickBtn);
    card.appendChild(actions);

    grid.appendChild(card);
  }
}

function renderTier0Panel(tier0) {
  const pill = document.getElementById('tier0-verdict-pill');
  const kpis = document.getElementById('tier0-kpis');
  const groupsEl = document.getElementById('tier0-groups');
  if (!pill || !kpis || !groupsEl) return;

  if (!tier0) {
    pill.className = 'pill pill-info';
    pill.textContent = 'Awaiting Manuscript';
    kpis.replaceChildren();
    groupsEl.replaceChildren(el('div', 'empty-state', 'Run a demo case or check a manuscript to see Tier-0 results.'));
    return;
  }

  pill.className = `pill ${verdictToneClass(tier0.verdict)}`;
  pill.textContent = `${tier0.verdict} (${tier0.venueId})`;

  const s = tier0.summary || {};
  const tabBadge = document.getElementById('tab-badge-preflight');
  if (tabBadge) tabBadge.textContent = s.blockers > 0 ? `${s.blockers} BLOCKER` : tier0.verdict;

  kpis.replaceChildren();
  const kpiItems = [
    ['Blockers', s.blockers ?? 0, s.blockers > 0 ? 'txt-bad' : 'txt-good'],
    ['Warnings', s.warnings ?? 0, s.warnings > 0 ? 'txt-warn' : 'txt-good'],
    ['Est. Body Pages', s.estimatedBodyPages ?? 'n/a', ''],
    ['Body Words', s.bodyWords ?? 'n/a', ''],
    ['Statcheck Issues', s.statInconsistencies ?? 0, s.statInconsistencies > 0 ? 'txt-bad' : 'txt-good'],
    ['Code Leakage', s.codeLeakFindings ?? 0, s.codeLeakFindings > 0 ? 'txt-bad' : 'txt-good'],
  ];
  for (const [label, val, cls] of kpiItems) {
    const box = el('div', 'kpi-box');
    box.appendChild(el('div', 'kpi-label', label));
    box.appendChild(el('div', `kpi-value ${cls}`, String(val)));
    kpis.appendChild(box);
  }

  groupsEl.replaceChildren();
  const findings = Array.isArray(tier0.findings) ? tier0.findings : [];
  if (findings.length === 0) {
    groupsEl.appendChild(el('div', 'alert-banner alert-banner-good', 'All 10 deterministic Tier-0 desk-reject families passed with zero blockers or warnings.'));
    return;
  }

  const byFamily = new Map();
  for (const f of findings) {
    const fam = f.family || 'hygiene';
    if (!byFamily.has(fam)) byFamily.set(fam, []);
    byFamily.get(fam).push(f);
  }

  for (const [family, list] of byFamily.entries()) {
    const details = el('details', 't0-details');
    details.open = list.some((x) => x.severity === 'BLOCKER' || x.severity === 'WARNING');
    const summary = el('summary', 't0-summary');
    summary.appendChild(el('span', '', `Family: ${family.toUpperCase()} (${list.length} finding${list.length > 1 ? 's' : ''})`));
    const hasBlocker = list.some((x) => x.severity === 'BLOCKER');
    summary.appendChild(el('span', `pill ${hasBlocker ? 'pill-bad' : 'pill-warn'}`, hasBlocker ? 'BLOCKER' : 'WARNING'));
    details.appendChild(summary);

    const body = el('div', 't0-body');
    for (const f of list) {
      const row = el('div', 'finding-row');
      const head = el('div', 'finding-row-head');
      head.appendChild(el('span', `pill ${f.severity === 'BLOCKER' ? 'pill-bad' : f.severity === 'WARNING' ? 'pill-warn' : 'pill-info'}`, f.severity));
      head.appendChild(el('code', '', f.code));
      head.appendChild(makeAnchorButton(f.anchor));
      row.appendChild(head);
      row.appendChild(el('div', '', f.message));
      row.appendChild(el('div', 'txt-muted', `Fix: ${f.remediation}`));
      body.appendChild(row);
    }
    details.appendChild(body);
    groupsEl.appendChild(details);
  }
}

function renderDeAiPanel(deai) {
  const pill = document.getElementById('deai-verdict-pill');
  const snakeEl = document.getElementById('deai-snakeoil-banner');
  const layerEl = document.getElementById('deai-layer-cards');
  const styloEl = document.getElementById('deai-stylometry-bars');
  const cavEl = document.getElementById('deai-caveats');
  const listEl = document.getElementById('deai-findings-list');
  if (!pill || !layerEl || !styloEl) return;

  snakeEl.replaceChildren();
  layerEl.replaceChildren();
  styloEl.replaceChildren();
  listEl.replaceChildren();

  if (!deai) {
    pill.className = 'pill pill-info';
    pill.textContent = 'Awaiting Scan';
    return;
  }

  pill.className = `pill ${verdictToneClass(deai.riskBand)}`;
  pill.textContent = `${deai.riskBand} · ${deai.overallFlavorIndex ?? 0}/100`;

  const snakeWarnings = deai.blockedSnakeOilWarnings || [];
  if (snakeWarnings.length > 0) {
    const banner = el('div', 'alert-banner');
    banner.appendChild(el('strong', '', 'TIER-D SNAKE-OIL / INTEGRITY ALERT: '));
    banner.appendChild(document.createTextNode(snakeWarnings.map((w) => `${w.methodId}: ${w.warning}`).join(' | ')));
    snakeEl.appendChild(banner);
  }

  const layers = deai.layerScores || {};
  const layerSpecs = [
    ['Layer 1 · Lexical Excess', layers.lexical ?? 0],
    ['Layer 2 · Syntactic & Cadence', layers.syntacticCadence ?? 0],
    ['Layer 3 · Discourse & Rhetoric', layers.discourseRhetorical ?? 0],
    ['Layer 4 · Scientific Substance', layers.scientificSubstance ?? 0],
  ];
  for (const [label, score] of layerSpecs) {
    const box = el('div', 'kpi-box');
    const top = el('div', 'stylo-head');
    top.appendChild(el('span', '', label));
    top.appendChild(el('strong', '', `${score}/100`));
    box.appendChild(top);
    box.appendChild(createBarSvg(score, 100, score >= 55 ? 'bad' : score >= 25 ? 'warn' : 'good'));
    layerEl.appendChild(box);
  }

  const bc = deai.baselineComparison || {};
  const styloSpecs = [
    ['Sentence Burstiness CV', bc.sentenceLengthBurstinessCv?.manuscript, bc.sentenceLengthBurstinessCv?.pre2023Mean, null, bc.sentenceLengthBurstinessCv?.status, 0.85],
    ['Guiraud Lexical Diversity', bc.lexicalDiversityGuiraud?.manuscript, bc.lexicalDiversityGuiraud?.pre2023Mean, bc.lexicalDiversityGuiraud?.post2023Mean, bc.lexicalDiversityGuiraud?.status, 16],
    ['AI Markers / 10k Words', bc.aiLexicalRatePer10k?.manuscript, bc.aiLexicalRatePer10k?.pre2023Mean, bc.aiLexicalRatePer10k?.post2023Mean, bc.aiLexicalRatePer10k?.status, 120],
    ['Em-Dash / 1k Words', bc.emDashPer1kWords?.manuscript, bc.emDashPer1kWords?.pre2023Mean, bc.emDashPer1kWords?.post2023Mean, bc.emDashPer1kWords?.status, 8],
    ['Claim-to-Hedge Ratio', bc.claimToHedgeRatio?.manuscript, bc.claimToHedgeRatio?.pre2023Mean, bc.claimToHedgeRatio?.post2023Mean, bc.claimToHedgeRatio?.status, 5],
    ['First-Person We / 1k', bc.firstPersonWePer1k?.manuscript, bc.firstPersonWePer1k?.pre2023Mean, bc.firstPersonWePer1k?.post2023Mean, bc.firstPersonWePer1k?.status, 40],
  ];

  for (const [label, msVal, preVal, postVal, status, maxScale] of styloSpecs) {
    const card = el('div', 'stylo-card');
    const head = el('div', 'stylo-head');
    head.appendChild(el('strong', '', label));
    head.appendChild(el('span', `pill ${status === 'IN_BAND' ? 'pill-good' : 'pill-warn'}`, status || 'N/A'));
    card.appendChild(head);
    card.appendChild(createComparisonSvg(msVal, preVal, postVal, maxScale));
    const meta = el('div', 'stylo-meta');
    meta.appendChild(el('span', '', `Paper: ${msVal ?? 'n/a'}`));
    meta.appendChild(el('span', 'txt-good', `Pre-2023: ${preVal ?? 'n/a'}`));
    if (postVal !== null && postVal !== undefined) {
      meta.appendChild(el('span', 'txt-warn', `Post-2023: ${postVal}`));
    }
    card.appendChild(meta);
    styloEl.appendChild(card);
  }

  if (Array.isArray(deai.empiricalCaveats) && deai.empiricalCaveats.length > 0) {
    cavEl.classList.remove('is-hidden');
    cavEl.replaceChildren();
    cavEl.appendChild(el('strong', '', 'Empirical Ground-Truth Guardrail: '));
    cavEl.appendChild(document.createTextNode(deai.empiricalCaveats[0]));
  }

  const findings = deai.findings || [];
  if (findings.length > 0) {
    listEl.appendChild(el('h3', '', `Detected Reviewer-Visible Signals (${findings.length})`));
    for (const f of findings.slice(0, 14)) {
      const row = el('div', 'finding-row');
      const head = el('div', 'finding-row-head');
      head.appendChild(el('span', `pill ${f.severity === 'P1' ? 'pill-bad' : 'pill-warn'}`, f.severity));
      head.appendChild(el('span', 'mono-pill', f.layer));
      head.appendChild(el('code', '', f.signalId));
      head.appendChild(makeAnchorButton(f.anchor));
      row.appendChild(head);

      if (f.excerpt) {
        row.appendChild(el('div', 'txt-muted', `"${f.excerpt}"`));
      }
      row.appendChild(el('div', '', f.whyReviewersNotice));
      row.appendChild(el('div', 'txt-good', `Suggested calibration: ${f.suggestedRewrite}`));

      const locks = f.fidelityLocks;
      if (locks && ((locks.preservedNumbers?.length || 0) > 0 || (locks.preservedCitations?.length || 0) > 0)) {
        const lockText = [
          locks.preservedNumbers?.length ? `Numbers: ${locks.preservedNumbers.join(', ')}` : null,
          locks.preservedCitations?.length ? `Citations: ${locks.preservedCitations.join(', ')}` : null,
        ].filter(Boolean).join(' · ');
        row.appendChild(el('div', 'txt-muted', `Fidelity Locks: ${lockText}`));
      }

      // Quick button to load into Surgical Fidelity Verifier
      const loadBtn = el('button', 'btn btn-xs btn-ghost', 'Test Rewrite in Fidelity Lock Verifier');
      loadBtn.type = 'button';
      loadBtn.addEventListener('click', () => {
        const origInput = document.getElementById('fidelity-orig');
        const rewInput = document.getElementById('fidelity-rew');
        if (origInput) origInput.value = f.excerpt || '';
        if (rewInput) rewInput.value = f.suggestedRewrite || '';
        switchTab('coach');
        showToast('Loaded passage into Surgical De-AI Fidelity Verifier', 'accent');
      });
      const actRow = el('div', 'row-actions');
      actRow.appendChild(loadBtn);
      row.appendChild(actRow);

      listEl.appendChild(row);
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
  const countPill = document.getElementById('methods-count-pill');
  if (!tbody) return;
  tbody.replaceChildren();
  const list = data?.methods || [];
  if (countPill) countPill.textContent = `${list.length} / ${data?.totalAvailable ?? 28} Methods`;

  if (list.length === 0) {
    const tr = document.createElement('tr');
    const td = el('td', 'empty-state', 'No de-AI methods matched your filter.');
    td.colSpan = 4;
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  for (const m of list) {
    const tr = document.createElement('tr');

    const tdTier = document.createElement('td');
    const shortTier = String(m.tier || '').split('_').slice(0, 2).join(' ');
    tdTier.appendChild(el('span', `pill ${verdictToneClass(m.tier)}`, shortTier));
    tr.appendChild(tdTier);

    const tdName = document.createElement('td');
    tdName.appendChild(el('strong', '', m.name));
    tdName.appendChild(el('div', 'txt-muted', m.mechanism));
    tr.appendChild(tdName);

    const tdImpact = document.createElement('td');
    tdImpact.appendChild(el('div', '', m.human_reviewer_impact));
    tdImpact.appendChild(el('div', 'mono-pill', m.academic_integrity_rating));
    tr.appendChild(tdImpact);

    const tdWhy = document.createElement('td');
    tdWhy.appendChild(el('div', '', m.why_it_works_or_fails));
    if (Array.isArray(m.evidence_citations) && m.evidence_citations.length > 0) {
      tdWhy.appendChild(el('div', 'txt-muted', m.evidence_citations.slice(0, 2).join('; ')));
    }
    tr.appendChild(tdWhy);

    tbody.appendChild(tr);
  }
}

function renderGlassBoxPanel(report) {
  const hero = document.getElementById('glassbox-hero');
  const r1Grid = document.getElementById('r1-ballot-grid');
  const sealPill = document.getElementById('r1-seal-pill');
  const rtStatsPill = document.getElementById('roundtable-stats-pill');
  const flipBannersEl = document.getElementById('position-flip-banners');
  const timelineEl = document.getElementById('roundtable-timeline');
  const acKpis = document.getElementById('ac-gate-kpis');
  const acRulesTbody = document.getElementById('ac-rules-tbody');
  const acMetaBox = document.getElementById('ac-meta-box');

  if (!report) return;

  const verdict = report.mathGate?.verdict || report.status;
  const nativeDec = report.mathGate?.venueNativeDecision || report.status;
  const tabBadge = document.getElementById('tab-badge-glassbox');
  if (tabBadge) tabBadge.textContent = verdict;

  // Verdict Hero
  hero.replaceChildren();
  const top = el('div', 'verdict-top');
  const left = el('div');
  left.appendChild(el('div', 'eyebrow', `${report.venue?.name || 'CS CORE A*'} · ${report.venue?.subfield || 'cs'} · Run ${report.runId || 'local'}`));
  left.appendChild(el('h2', '', report.manuscript?.title || report.dossier?.title || 'Reviewed Manuscript'));
  if (report.demoMeta?.forcedPastTier0ForShowcase) {
    left.appendChild(el('div', 'txt-bad', 'Note: Tier-0 flagged a real double-blind BLOCKER; showcase continued past Tier-0 so you can inspect the full Glass Box & Rebuttal simulation.'));
  }
  top.appendChild(left);

  const right = el('div', 'badge-row');
  right.appendChild(el('span', `pill ${verdictToneClass(verdict)}`, `${verdict} · ${nativeDec}`));
  if (report.mathGate?.highConfidenceRejectVeto) {
    right.appendChild(el('span', 'pill pill-bad', 'HIGH-CONF REJECT VETO'));
  }
  if (report.mathGate?.arbitrationTriggered) {
    right.appendChild(el('span', 'pill pill-warn', `SPREAD ${report.mathGate.scoreSpread} ARBITRATION`));
  }
  top.appendChild(right);
  hero.appendChild(top);

  // Act 1: Blind R1 Ballots
  if (sealPill) {
    sealPill.textContent = report.seal?.sealSha256
      ? `SHA-256 Seal: ${report.seal.sealSha256.slice(0, 16)}... (${report.seal.seatCount} seats)`
      : 'Unsealed';
  }
  r1Grid.replaceChildren();
  const r1Ballots = report.r1BlindBallots || [];
  const r3BySeat = new Map((report.r3FinalBallots || []).map((b) => [b.seatId, b]));

  if (r1Ballots.length === 0) {
    r1Grid.appendChild(el('div', 'empty-state', `Panel halted at status: ${report.status}.`));
  } else {
    for (const b of r1Ballots) {
      const mg = b.mathGateBallot || {};
      const vn = b.venueNative || {};
      const b3 = r3BySeat.get(b.seatId);
      const r3Score = b3?.mathGateBallot?.overallScore;
      const flipped = Number.isInteger(r3Score) && r3Score !== mg.overallScore;

      const card = el('article', 'ballot-card');
      const head = el('div', 'ballot-head');
      const hLeft = el('div');
      hLeft.appendChild(el('div', 'ballot-role', b.roleTitle || b.seatId));
      hLeft.appendChild(el('div', 'txt-muted', `${b.seatId} · ${b.model || 'mock/deterministic'}`));
      head.appendChild(hLeft);

      const hRight = el('div', 'badge-row');
      hRight.appendChild(el('span', `pill ${mg.overallScore >= 1 ? 'pill-good' : 'pill-bad'}`, `R1 ${fmtSigned(mg.overallScore)}`));
      if (flipped) {
        hRight.appendChild(el('span', 'pill pill-good', `R3 ${fmtSigned(r3Score)} FLIP`));
      }
      hRight.appendChild(el('span', 'mono-pill', `Venue ${vn.primaryRating ?? 'n/a'} · Conf ${mg.confidence ?? '?'}/5`));
      head.appendChild(hRight);
      card.appendChild(head);

      // 10-Dimension Heatmap
      const dimGrid = el('div', 'dim-grid');
      for (const [dimKey, dimVal] of Object.entries(mg.dimensions || {})) {
        const row = el('div', 'dim-row');
        row.appendChild(el('span', 'dim-name', dimKey.replace(/_/g, ' ')));
        row.appendChild(createBarSvg(dimVal, 3, dimVal === 0 ? 'bad' : dimVal === 1 ? 'warn' : 'good'));
        row.appendChild(el('span', `dim-val ${dimVal === 0 ? 'txt-bad' : ''}`, `${dimVal}/3`));
        dimGrid.appendChild(row);
      }
      card.appendChild(dimGrid);

      // Findings
      const findings = mg.findings || [];
      if (findings.length > 0) {
        const fWrap = el('div', 'stack-sm');
        for (const f of findings) {
          const fRow = el('div', 'finding-row-head');
          fRow.appendChild(el('span', `pill ${f.severity === 'P0' ? 'pill-bad' : f.severity === 'P1' ? 'pill-warn' : 'pill-info'}`, f.severity));
          fRow.appendChild(makeAnchorButton(f.evidenceAnchor));
          fRow.appendChild(el('span', '', f.summary));
          fWrap.appendChild(fRow);
        }
        card.appendChild(fWrap);
      } else {
        card.appendChild(el('div', 'txt-good', 'No blocking defects raised (Champion advocacy candidate).'));
      }

      card.appendChild(el('div', 'flip-condition', `Flip If: ${mg.flipIf || 'n/a'}`));
      r1Grid.appendChild(card);
    }
  }

  // Act 2: Mini-Roundtable Cross-Exam Timeline
  const trace = report.roundtableTrace || { eventsCount: 0, killCamStrikes: 0, positionFlips: [], events: [] };
  if (rtStatsPill) {
    rtStatsPill.textContent = `${trace.eventsCount} Events · ${trace.killCamStrikes} Kill Cam Strikes · ${(trace.positionFlips || []).length} Flips`;
  }

  flipBannersEl.replaceChildren();
  for (const fl of trace.positionFlips || []) {
    const fb = el('div', 'flip-banner');
    fb.appendChild(el('span', 'pill pill-good', 'POSITION FLIP'));
    fb.appendChild(el('strong', '', `${fl.seatId}: ${fmtSigned(fl.fromScore)} -> ${fmtSigned(fl.toScore)}`));
    const jumpBtn = el('button', 'quote-jump-btn', `Trigger #${fl.triggerSeq}`);
    jumpBtn.type = 'button';
    jumpBtn.addEventListener('click', () => jumpToRoundtableSeq(fl.triggerSeq));
    fb.appendChild(jumpBtn);
    fb.appendChild(el('span', '', fl.triggerReason));
    flipBannersEl.appendChild(fb);
  }

  timelineEl.replaceChildren();
  const visibleEvents = (trace.events || []).filter((ev) =>
    ev.type === 'r1_sealed'
    || ev.type === 'gate_blocked'
    || ev.type === 'position_flipped'
    || (ev.type === 'submission' && (ev.phase === 'r1_blind' || ev.phase === 'r2_cross_exam' || ev.phase === 'ac_meta'))
  );

  if (visibleEvents.length === 0) {
    timelineEl.appendChild(el('div', 'empty-state', 'No Mini-Roundtable cross-examination events recorded for this run.'));
  }

  for (const ev of visibleEvents) {
    if (ev.type === 'submission' && ev.phase === 'r1_blind') {
      // Render compact sealed anchor node so byte-verified QUOTE seq=#N jumps always land on the exact turn!
      const compact = el('div', 'tl-card');
      compact.id = `rt-seq-${ev.seq}`;
      const head = el('div', 'tl-head');
      head.appendChild(el('span', 'mono-pill', `#${ev.seq}`));
      head.appendChild(el('strong', '', `${ev.seatId} · Blind R1 Ballot`));
      head.appendChild(el('span', 'pill pill-info', `Score ${fmtSigned(ev.ballot?.mathGateBallot?.overallScore)}`));
      compact.appendChild(head);
      const summary = ev.ballot?.mathGateBallot?.findings?.[0]?.summary
        || ev.ballot?.venueNative?.sections?.Summary
        || 'Sealed blind ballot recorded.';
      compact.appendChild(el('div', 'txt-muted', summary));
      timelineEl.appendChild(compact);
      continue;
    }

    if (ev.type === 'r1_sealed') {
      const card = el('div', 'tl-card tl-card-seal');
      card.id = `rt-seq-${ev.seq}`;
      card.appendChild(el('strong', '', `#${ev.seq} · Round-1 Cryptographic Seal Committed`));
      card.appendChild(el('div', 'txt-muted', `${ev.seatCount} blind ballots sealed with SHA-256 ${String(ev.sealSha256 || '').slice(0, 24)}... before opening cross-visibility.`));
      timelineEl.appendChild(card);
      continue;
    }

    if (ev.type === 'gate_blocked') {
      const card = el('div', 'tl-card tl-card-killcam');
      card.id = `rt-seq-${ev.seq}`;
      const head = el('div', 'tl-head');
      const gatesLabel = (ev.killCam?.gates || []).map((g) => g.toUpperCase()).join(' · ') || 'FLUFF_PLEASANTRY';
      head.appendChild(el('span', 'killcam-stamp', `STRUCK · ${gatesLabel}`));
      head.appendChild(el('strong', '', `#${ev.seq} · ${ev.seatId}`));
      head.appendChild(el('span', 'mono-pill', ev.phase));
      card.appendChild(head);

      const struckWrap = el('div', 'struck-draft md-body');
      struckWrap.appendChild(renderSafeMarkdown(ev.killCam?.attemptedText || ev.body || '', {
        onAnchorClick: (anc) => openAnchorInspector(anc),
        onQuoteJump: (seq) => jumpToRoundtableSeq(seq),
      }));
      card.appendChild(struckWrap);
      if (Array.isArray(ev.violations) && ev.violations.length > 0) {
        card.appendChild(el('div', 'txt-bad', `Kill Cam Reason: ${ev.violations.map((v) => v.message).join(' | ')}`));
      }
      timelineEl.appendChild(card);
      continue;
    }

    if (ev.type === 'position_flipped' && ev.positionFlip) {
      const fl = ev.positionFlip;
      const card = el('div', 'tl-card tl-card-flip');
      card.id = `rt-seq-${ev.seq}`;
      const head = el('div', 'tl-head');
      head.appendChild(el('span', 'pill pill-good', 'POSITION FLIP'));
      head.appendChild(el('strong', '', `#${ev.seq} · ${fl.seatId} (${fmtSigned(fl.fromScore)} -> ${fmtSigned(fl.toScore)})`));
      card.appendChild(head);
      card.appendChild(el('div', '', fl.triggerReason));
      timelineEl.appendChild(card);
      continue;
    }

    // Normal R2 cross-exam or AC Meta turn
    const card = el('div', 'tl-card');
    card.id = `rt-seq-${ev.seq}`;
    const head = el('div', 'tl-head');
    head.appendChild(el('span', 'mono-pill', `#${ev.seq}`));
    head.appendChild(el('strong', '', ev.seatId || 'seat'));
    head.appendChild(el('span', 'pill pill-accent', ev.phase));
    for (const q of ev.verifiedQuotes || []) {
      const qBtn = el('button', 'quote-jump-btn', `QUOTE #${q.seq} ${q.verified ? 'OK' : 'WARN'}`);
      qBtn.type = 'button';
      qBtn.addEventListener('click', () => jumpToRoundtableSeq(q.seq));
      head.appendChild(qBtn);
    }
    card.appendChild(head);

    const mdWrap = el('div', 'md-body');
    mdWrap.appendChild(renderSafeMarkdown(ev.body || '', {
      onAnchorClick: (anc) => openAnchorInspector(anc),
      onQuoteJump: (seq) => jumpToRoundtableSeq(seq),
    }));
    card.appendChild(mdWrap);
    timelineEl.appendChild(card);
  }

  // Act 3: AC Math Gate & Meta-Review
  acKpis.replaceChildren();
  acRulesTbody.replaceChildren();
  acMetaBox.replaceChildren();

  const mg = report.mathGate;
  if (!mg) {
    acMetaBox.appendChild(el('div', 'empty-state', 'Mathematical gate did not run (early exit or dry run).'));
    return;
  }

  const gateKpiData = [
    ['Binding Verdict', mg.verdict, mg.verdict === 'ACCEPT' ? 'txt-good' : mg.verdict === 'REJECT' ? 'txt-bad' : 'txt-warn'],
    ['Conf-Weighted Mean', fmtSigned(mg.meanEffectiveScore), mg.meanEffectiveScore >= 0.5 ? 'txt-good' : 'txt-bad'],
    ['Score Spread', String(mg.scoreSpread ?? 0), mg.arbitrationTriggered ? 'txt-warn' : ''],
    ['Global D_min', `${mg.globalDMin ?? 0}/3`, (mg.globalDMin ?? 0) < 1 ? 'txt-bad' : 'txt-good'],
    ['High-Conf Veto', mg.highConfidenceRejectVeto ? 'ACTIVE' : 'NONE', mg.highConfidenceRejectVeto ? 'txt-bad' : 'txt-good'],
    ['Rubber-Stamp Gate', report.rubberStampHealth?.status || 'UNDETERMINED', ''],
  ];
  for (const [label, val, cls] of gateKpiData) {
    const box = el('div', 'kpi-box');
    box.appendChild(el('div', 'kpi-label', label));
    box.appendChild(el('div', `kpi-value ${cls}`, val));
    acKpis.appendChild(box);
  }

  for (const rule of mg.ruleTrace || []) {
    const tr = document.createElement('tr');
    const tdId = document.createElement('td');
    tdId.appendChild(el('code', '', rule.id));
    tr.appendChild(tdId);
    tr.appendChild(el('td', '', rule.name));
    const tdSt = document.createElement('td');
    tdSt.appendChild(el('span', `pill ${rule.status === 'PASS' ? 'pill-good' : rule.status === 'INFO' ? 'pill-info' : 'pill-bad'}`, rule.status));
    tr.appendChild(tdSt);
    tr.appendChild(el('td', '', rule.summary));
    acRulesTbody.appendChild(tr);
  }

  const ac = report.acMetaReview;
  if (ac) {
    acMetaBox.appendChild(el('h3', '', `Area Chair Meta-Review — ${ac.venueNativeDecision || mg.venueNativeDecision}`));
    acMetaBox.appendChild(el('p', '', ac.summary));
    acMetaBox.appendChild(el('p', 'txt-muted', `Disagreement Resolution: ${ac.disagreementResolution}`));

    if (Array.isArray(ac.decisiveWeaknesses) && ac.decisiveWeaknesses.length > 0) {
      acMetaBox.appendChild(el('strong', '', 'Decisive Weaknesses'));
      const ul = el('ul', 'mini-list');
      for (const w of ac.decisiveWeaknesses) ul.appendChild(el('li', '', w));
      acMetaBox.appendChild(ul);
    }

    if (Array.isArray(ac.whatWouldFlipDecision) && ac.whatWouldFlipDecision.length > 0) {
      acMetaBox.appendChild(el('strong', '', 'What Would Flip This Decision'));
      const ul = el('ul', 'mini-list');
      for (const w of ac.whatWouldFlipDecision) ul.appendChild(el('li', '', w));
      acMetaBox.appendChild(ul);
    }
  }
}

function jumpToRoundtableSeq(seqNum) {
  const target = document.getElementById(`rt-seq-${seqNum}`);
  if (!target) {
    showToast(`Event #${seqNum} is not expanded in timeline.`, 'accent');
    return;
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('is-flash');
  setTimeout(() => target.classList.remove('is-flash'), 1600);
}

function renderRevisionList() {
  const listEl = document.getElementById('revision-list');
  const progPill = document.getElementById('revision-progress-pill');
  const tabBadge = document.getElementById('tab-badge-coach');
  if (!listEl) return;

  const allItems = state.currentReport?.revisionPlan?.items || [];
  const doneCount = allItems.filter((it) => state.checkedRevisionIds.has(it.id)).length;
  if (progPill) progPill.textContent = `${doneCount} / ${allItems.length} Done`;
  if (tabBadge && allItems.length > 0) tabBadge.textContent = `${allItems.length} Tasks`;

  const items = state.revisionRouteFilter
    ? allItems.filter((it) => it.route === state.revisionRouteFilter)
    : allItems;

  listEl.replaceChildren();
  if (items.length === 0) {
    listEl.appendChild(el('div', 'empty-state', allItems.length === 0 ? 'No revision items yet.' : `No items match route "${state.revisionRouteFilter}".`));
    return;
  }

  for (const item of items) {
    const isChecked = state.checkedRevisionIds.has(item.id);
    const card = el('div', `rev-card${isChecked ? ' is-done' : ''}`);
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'rev-check';
    cb.checked = isChecked;
    cb.setAttribute('aria-label', `Mark ${item.id} complete`);
    cb.addEventListener('change', () => {
      if (cb.checked) state.checkedRevisionIds.add(item.id);
      else state.checkedRevisionIds.delete(item.id);
      renderRevisionList();
    });
    card.appendChild(cb);

    const body = el('div');
    const meta = el('div', 'rev-meta');
    meta.appendChild(el('strong', '', item.id));
    meta.appendChild(el('span', `pill ${item.priority === 'P0' ? 'pill-bad' : item.priority === 'P1' ? 'pill-warn' : 'pill-info'}`, item.priority));
    meta.appendChild(el('span', `pill ${item.route === 'author-required' ? 'pill-bad' : item.route === 'storytelling-upgrade' ? 'pill-accent' : 'pill-good'}`, item.route));
    meta.appendChild(makeAnchorButton(item.anchor));
    for (const s of item.raisedBySeats || []) {
      meta.appendChild(el('span', 'mono-pill', s));
    }
    body.appendChild(meta);

    body.appendChild(el('div', 'rev-issue', item.issue));
    body.appendChild(el('div', '', `Fix: ${item.howToFix}`));
    if (item.closeCriterion) {
      body.appendChild(el('div', 'txt-muted', `Close Criterion: ${item.closeCriterion}`));
    }
    card.appendChild(body);
    listEl.appendChild(card);
  }
}

function renderStoryCoachPanel(story) {
  const pill = document.getElementById('story-score-pill');
  const body = document.getElementById('story-coach-body');
  if (!pill || !body) return;
  body.replaceChildren();

  if (!story) {
    pill.className = 'pill pill-info';
    pill.textContent = 'Awaiting Audit';
    body.appendChild(el('div', 'empty-state', 'Run a check or demo case to inspect venue-specific storytelling coaching.'));
    return;
  }

  pill.className = `pill ${verdictToneClass(story.readinessBand)}`;
  pill.textContent = `${story.readinessBand} · ${story.overallNarrativeScore}/100`;

  if (story.subfieldMismatch?.detected) {
    const warn = el('div', 'alert-banner');
    warn.appendChild(el('strong', '', 'Subfield Storytelling Mismatch: '));
    warn.appendChild(document.createTextNode(story.subfieldMismatch.diagnosis));
    body.appendChild(warn);
  }

  body.appendChild(el('h3', '', story.winningStoryBlueprint?.headline || 'Winning Story Blueprint'));
  body.appendChild(el('p', 'txt-muted', story.winningStoryBlueprint?.coreCommunityRule || ''));

  const openBox = el('div', 'finding-row');
  openBox.appendChild(el('strong', '', `Opening Move: ${story.openingMoveAudit?.detectedMove || 'unknown'} `));
  openBox.appendChild(el('span', `pill ${story.openingMoveAudit?.fitsVenueNorms ? 'pill-good' : 'pill-warn'}`, story.openingMoveAudit?.fitsVenueNorms ? 'Fits Venue' : 'Needs Reframing'));
  if (story.openingMoveAudit?.venueOpeningAdvice) {
    openBox.appendChild(el('div', 'txt-muted', story.openingMoveAudit.venueOpeningAdvice));
  }
  body.appendChild(openBox);

  const beatsWrap = el('div', 'stack-sm');
  beatsWrap.appendChild(el('h3', '', 'Narrative Beats Audit'));
  for (const b of story.narrativeBeatAudits || []) {
    const row = el('div', 'finding-row');
    const head = el('div', 'finding-row-head');
    head.appendChild(el('strong', '', b.beat));
    head.appendChild(el('span', `pill ${verdictToneClass(b.status)}`, b.status));
    head.appendChild(makeAnchorButton(b.anchor));
    row.appendChild(head);
    row.appendChild(el('div', 'txt-muted', b.evidenceFound));
    row.appendChild(el('div', '', `Coach: ${b.coachingAction}`));
    beatsWrap.appendChild(row);
  }
  body.appendChild(beatsWrap);

  const triggers = (story.fatalRejectionTriggerAudit || []).filter((t) => t.riskTriggered);
  if (triggers.length > 0) {
    body.appendChild(el('h3', '', `Active ${story.venueName} Fatal Rejection Risks (${triggers.length})`));
    const ul = el('ul', 'mini-list');
    for (const t of triggers) {
      ul.appendChild(el('li', 'txt-bad', `${t.trigger} — ${t.diagnostic}`));
    }
    body.appendChild(ul);
  }
}

function renderRebuttalResults(sim) {
  const pill = document.getElementById('rebuttal-flip-pill');
  const box = document.getElementById('rebuttal-results');
  if (!pill || !box) return;
  box.replaceChildren();

  if (!sim || !sim.overallRebuttalScores) {
    pill.className = 'pill pill-info';
    pill.textContent = 'Ready';
    return;
  }

  const flipPct = Math.round((sim.flipProbability || 0) * 100);
  pill.className = `pill ${sim.decisionFlipped ? 'pill-good' : 'pill-warn'}`;
  pill.textContent = `${sim.decisionFlipped ? 'DECISION FLIPPED' : 'VERDICT HELD'} · ${flipPct}% Flip Prob`;

  const summary = el('div', `alert-banner ${sim.decisionFlipped ? 'alert-banner-good' : ''}`);
  summary.appendChild(el('strong', '', `Gate Forecast: ${sim.beforeDecision?.verdict || 'n/a'} -> ${sim.predictedAfterDecision?.verdict || 'n/a'} (${sim.predictedAfterDecision?.venueNativeDecision || 'n/a'})`));
  summary.appendChild(createBarSvg(flipPct, 100, sim.decisionFlipped ? 'good' : 'warn', true));
  box.appendChild(summary);

  const axes = sim.overallRebuttalScores;
  const axisGrid = el('div', 'kpi-strip');
  for (const [lbl, val] of [
    ['Directness', axes.directness],
    ['Evidence Grounding', axes.evidenceGrounding],
    ['Tone Calibration', axes.toneCalibration],
    ['Scope Honesty', axes.scopeHonesty],
  ]) {
    const k = el('div', 'kpi-box');
    k.appendChild(el('div', 'kpi-label', lbl));
    k.appendChild(el('div', 'kpi-value', `${val}/100`));
    axisGrid.appendChild(k);
  }
  box.appendChild(axisGrid);

  for (const sm of sim.seatMovements || []) {
    const row = el('div', 'finding-row');
    const head = el('div', 'finding-row-head');
    head.appendChild(el('strong', '', sm.roleTitle || sm.seatId));
    head.appendChild(el('span', `pill ${sm.scoreStepsMoved > 0 ? 'pill-good' : sm.scoreStepsMoved < 0 ? 'pill-bad' : 'pill-info'}`, `${fmtSigned(sm.beforeScore)} -> ${fmtSigned(sm.predictedAfterScore)}`));
    if (sm.beforeVenueRating !== null && sm.predictedVenueRating !== null) {
      head.appendChild(el('span', 'mono-pill', `Venue: ${sm.beforeVenueRating} -> ${sm.predictedVenueRating}`));
    }
    row.appendChild(head);
    row.appendChild(el('div', 'txt-muted', sm.rationale));
    box.appendChild(row);
  }

  if (Array.isArray(sim.highLeverageNextSteps) && sim.highLeverageNextSteps.length > 0) {
    box.appendChild(el('h3', '', 'High-Leverage Rebuttal Wording Upgrades'));
    const ul = el('ul', 'mini-list');
    for (const tip of sim.highLeverageNextSteps) ul.appendChild(el('li', '', tip));
    box.appendChild(ul);
  }
}

async function refreshExportPreviews() {
  const preview = document.getElementById('export-badge-preview');
  if (!preview || !state.currentReport) return;
  preview.replaceChildren(el('span', 'txt-muted', 'Rendering live SVG badges...'));
  try {
    const [readinessSvg, deaiSvg] = await Promise.all([
      apiPost('/api/export/badge', { report: state.currentReport, kind: 'readiness' }, true),
      apiPost('/api/export/badge', { report: state.currentReport, kind: 'deai' }, true),
    ]);
    preview.replaceChildren();
    const img1 = document.createElement('img');
    img1.className = 'badge-img';
    img1.alt = 'AreaChair Readiness Badge';
    img1.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(readinessSvg)}`;
    preview.appendChild(img1);

    const img2 = document.createElement('img');
    img2.className = 'badge-img';
    img2.alt = 'Pre-2023 De-AI Badge';
    img2.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(deaiSvg)}`;
    preview.appendChild(img2);
  } catch (err) {
    preview.replaceChildren(el('span', 'txt-bad', `Badge preview unavailable: ${err.message}`));
  }
}

function renderDiffResult(diff) {
  const box = document.getElementById('diff-results');
  if (!box || !diff) return;
  box.replaceChildren();

  const kpis = el('div', 'kpi-strip');
  const cards = [
    ['Transition', `${diff.from.name} -> ${diff.to.name}`],
    ['Length Cap', `${diff.lengthDelta.fromCap} -> ${diff.lengthDelta.toCap}`],
    ['Layout', `${diff.formatShift.fromColumns}-col -> ${diff.formatShift.toColumns}-col`],
    ['Blinding', `${diff.blindingFlip.from} -> ${diff.blindingFlip.to}`],
    ['Rebuttal Model', `${diff.workflowAndReviewShift.fromRebuttalModel} -> ${diff.workflowAndReviewShift.toRebuttalModel}`],
  ];
  for (const [label, val] of cards) {
    const k = el('div', 'kpi-box');
    k.appendChild(el('div', 'kpi-label', label));
    k.appendChild(el('div', '', val));
    kpis.appendChild(k);
  }
  box.appendChild(kpis);

  if (diff.kindTransition?.extensionRequirement?.required || diff.kindTransition?.extensionRequirement?.prohibited) {
    const ext = diff.kindTransition.extensionRequirement;
    box.appendChild(el('div', 'alert-banner', ext.note));
  }

  const list = diff.migrationChecklist || [];
  box.appendChild(el('h3', '', `Prioritized Migration Checklist (${list.length} Steps)`));
  for (const step of list) {
    const row = el('div', 'finding-row');
    const head = el('div', 'finding-row-head');
    head.appendChild(el('span', `pill ${step.priority === 'P0' ? 'pill-bad' : step.priority === 'P1' ? 'pill-warn' : 'pill-info'}`, step.priority));
    head.appendChild(el('span', 'mono-pill', step.category));
    head.appendChild(el('strong', '', step.action));
    row.appendChild(head);
    row.appendChild(el('div', 'txt-muted', step.detail));
    box.appendChild(row);
  }
}

function applyFullReportToUi(report) {
  state.currentReport = report;
  if (report.manuscript) {
    state.currentManuscript = report.manuscript;
    renderIngestSummary(report.manuscript);
  }
  if (report.venueMatches) {
    state.currentVenueMatches = report.venueMatches;
    renderVenueMatches(report.venueMatches);
  }
  const sel = document.getElementById('venue-select');
  if (sel && report.venue?.id) {
    sel.value = report.venue.id;
    renderSelectedVenuePreview();
  }

  const runPill = document.getElementById('active-run-pill');
  if (runPill) {
    runPill.textContent = `${report.venue?.name || 'Venue'} · ${report.mathGate?.verdict || report.status}`;
  }

  state.checkedRevisionIds.clear();
  renderTier0Panel(report.tier0);
  renderDeAiPanel(report.deai);
  renderGlassBoxPanel(report);
  renderRevisionList();
  renderStoryCoachPanel(report.storyAudit);

  const rebBox = document.getElementById('rebuttal-textarea');
  if (rebBox && report.sampleRebuttalDraft) {
    rebBox.value = report.sampleRebuttalDraft;
  }
  renderRebuttalResults(report.rebuttalSimulation || null);
  refreshExportPreviews();
}

function arrayBufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function ingestSelectedFiles(fileList) {
  if (!fileList || fileList.length === 0) return;
  showToast(`Reading ${fileList.length} file(s) in memory...`, 'accent');
  try {
    const files = [];
    for (const file of fileList) {
      const ab = await file.arrayBuffer();
      files.push({
        filename: file.name,
        contentBase64: arrayBufferToBase64(ab),
      });
    }
    const payload = files.length === 1 ? files[0] : { files };
    const res = await apiPost('/api/ingest', payload);
    state.currentManuscript = res.manuscript;
    state.currentVenueMatches = res.venueMatches;
    state.activeDemoId = null;
    renderDemoCards();
    renderIngestSummary(res.manuscript);
    renderVenueMatches(res.venueMatches);
    const topVenue = res.venueMatches?.matches?.[0]?.venueId;
    const sel = document.getElementById('venue-select');
    if (sel && topVenue) {
      sel.value = topVenue;
      renderSelectedVenuePreview();
    }
    showToast(`Ingested "${res.manuscript.title || res.manuscript.rootFile}" — Top fit: ${topVenue || 'matched'}`, 'good');
  } catch (err) {
    showToast(`Ingest failed: ${err.message}`, 'bad');
  }
}

async function runCheckAction() {
  if (!state.currentManuscript) {
    showToast('Drop a manuscript, paste text, or pick a Demo Case first.', 'bad');
    return;
  }
  const venueId = document.getElementById('venue-select')?.value || 'iclr';
  showToast(`Running $0 Tier-0 + De-AI + Story Audit for ${venueId}...`, 'accent');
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
    renderTier0Panel(data.tier0);
    renderDeAiPanel(data.deai);
    renderStoryCoachPanel(data.storyAudit);
    switchTab('preflight');
    showToast(`Preflight complete: Tier-0 ${data.tier0.verdict}, De-AI ${data.deai.overallFlavorIndex}/100`, 'good');
  } catch (err) {
    showToast(`Check failed: ${err.message}`, 'bad');
  }
}

async function runFullReviewAction() {
  if (!state.currentManuscript) {
    showToast('Drop a manuscript, paste text, or pick a Demo Case first.', 'bad');
    return;
  }
  const venueId = document.getElementById('venue-select')?.value || 'iclr';
  const tier = document.getElementById('tier-select')?.value || 'standard';
  const roundtableMode = document.getElementById('roundtable-select')?.value || 'api';
  const model = document.getElementById('model-select')?.value || 'mock/deterministic';
  const forcePastTier0 = Boolean(document.getElementById('force-past-tier0')?.checked);

  showToast(`Running Glass-Box Panel (${model}) for ${venueId}...`, 'accent');
  try {
    const data = await apiPost('/api/review', {
      manuscript: state.currentManuscript,
      venueId,
      tier,
      roundtableMode,
      model,
      forcePastTier0,
    });
    applyFullReportToUi(data);
    switchTab('glassbox');
    showToast(`Review complete: ${data.mathGate?.verdict || data.status}`, 'good');
  } catch (err) {
    showToast(`Review failed: ${err.message}`, 'bad');
  }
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

function bindEvents() {
  // Tabs
  for (const btn of document.querySelectorAll('.tab-btn')) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }

  // Theme toggle
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    const curr = document.documentElement.getAttribute('data-theme');
    applyTheme(curr === 'dark' ? 'light' : 'dark');
  });

  // SSE drawer toggle
  const sseToggle = document.getElementById('sse-toggle');
  const sseDrawer = document.getElementById('sse-drawer');
  sseToggle?.addEventListener('click', () => {
    const hidden = sseDrawer.classList.toggle('is-hidden');
    sseToggle.setAttribute('aria-expanded', String(!hidden));
  });
  document.getElementById('sse-clear')?.addEventListener('click', () => {
    document.getElementById('sse-feed')?.replaceChildren();
  });

  // Inspector close
  document.getElementById('inspector-close')?.addEventListener('click', () => {
    document.getElementById('anchor-inspector')?.classList.add('is-hidden');
  });

  // Dropzone & File Picker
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

  // Paste box
  document.getElementById('toggle-paste-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('paste-box')?.classList.toggle('is-hidden');
  });
  document.getElementById('ingest-paste-btn')?.addEventListener('click', async () => {
    const text = document.getElementById('paste-text')?.value || '';
    const filename = document.getElementById('paste-filename')?.value || 'draft.tex';
    if (!text.trim()) {
      showToast('Paste manuscript text before ingesting.', 'bad');
      return;
    }
    try {
      const res = await apiPost('/api/ingest', { filename, text });
      state.currentManuscript = res.manuscript;
      state.currentVenueMatches = res.venueMatches;
      renderIngestSummary(res.manuscript);
      renderVenueMatches(res.venueMatches);
      showToast(`Ingested pasted draft (${res.manuscript.metrics.bodyWords} words)`, 'good');
    } catch (err) {
      showToast(`Ingest failed: ${err.message}`, 'bad');
    }
  });

  // Venue & model selects
  document.getElementById('venue-select')?.addEventListener('change', renderSelectedVenuePreview);
  document.getElementById('model-select')?.addEventListener('change', (e) => {
    const pill = document.getElementById('cost-mode-pill');
    const val = e.target.value;
    if (!pill) return;
    if (val.startsWith('mock/') || val.startsWith('ollama/')) {
      pill.className = 'pill pill-good';
      pill.textContent = '$0 Local / Offline';
    } else {
      pill.className = 'pill pill-warn';
      pill.textContent = 'BYOK Env API Key';
    }
  });

  document.getElementById('run-check-btn')?.addEventListener('click', runCheckAction);
  document.getElementById('run-review-btn')?.addEventListener('click', runFullReviewAction);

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
  for (const btn of document.querySelectorAll('#revision-route-filters .filter-chip')) {
    btn.addEventListener('click', () => {
      state.revisionRouteFilter = btn.dataset.route || '';
      for (const b of document.querySelectorAll('#revision-route-filters .filter-chip')) {
        b.classList.toggle('is-active', b === btn);
      }
      renderRevisionList();
    });
  }

  // Rebuttal Simulator
  document.getElementById('load-sample-rebuttal-btn')?.addEventListener('click', () => {
    const sample = state.currentReport?.sampleRebuttalDraft;
    const ta = document.getElementById('rebuttal-textarea');
    if (sample && ta) {
      ta.value = sample;
      showToast('Loaded sample point-by-point rebuttal draft.', 'accent');
    } else {
      showToast('Load one of the 3 Demo Cases to access a pre-built sample rebuttal.', 'warn');
    }
  });
  document.getElementById('run-rebuttal-btn')?.addEventListener('click', async () => {
    if (!state.currentReport) {
      showToast('Run a review or Demo Case before simulating a rebuttal.', 'bad');
      return;
    }
    const rebuttalDraft = document.getElementById('rebuttal-textarea')?.value || '';
    if (!rebuttalDraft.trim()) {
      showToast('Enter a rebuttal draft first.', 'bad');
      return;
    }
    try {
      const sim = await apiPost('/api/rebuttal', {
        manuscript: state.currentManuscript,
        reviewReport: state.currentReport,
        rebuttalDraft,
        venueId: state.currentReport.venue?.id,
      });
      state.currentReport.rebuttalSimulation = sim;
      renderRebuttalResults(sim);
      showToast(`Rebuttal forecast: ${sim.beforeDecision?.verdict} -> ${sim.predictedAfterDecision?.verdict}`, sim.decisionFlipped ? 'good' : 'accent');
    } catch (err) {
      showToast(`Rebuttal simulation failed: ${err.message}`, 'bad');
    }
  });

  // Surgical Fidelity Lock Verifier
  document.getElementById('verify-fidelity-btn')?.addEventListener('click', async () => {
    const originalText = document.getElementById('fidelity-orig')?.value || '';
    const rewrittenText = document.getElementById('fidelity-rew')?.value || '';
    const statusPill = document.getElementById('fidelity-status-pill');
    const outBox = document.getElementById('fidelity-result');
    if (!originalText.trim() || !rewrittenText.trim()) {
      showToast('Provide both original and rewritten passages.', 'bad');
      return;
    }
    try {
      const res = await apiPost('/api/deai/verify', { originalText, rewrittenText });
      statusPill.className = `pill ${res.passed ? 'pill-good' : 'pill-bad'}`;
      statusPill.textContent = res.passed ? 'PASSED · 0 DRIFT' : `BLOCKED · ${res.violations.length} VIOLATION(S)`;
      outBox.replaceChildren();
      if (res.passed) {
        const s = res.preservedStats || {};
        outBox.appendChild(el('div', 'alert-banner alert-banner-good', `All scientific invariants preserved verbatim (Numbers: ${s.numbersPreserved}/${s.numbersOriginal}, Citations: ${s.citationsPreserved}/${s.citationsOriginal}, Equations: ${s.equationsPreserved}/${s.equationsOriginal}, Entities: ${s.entitiesPreserved}/${s.entitiesOriginal}).`));
      } else {
        const ul = el('ul', 'mini-list');
        for (const v of res.violations) {
          ul.appendChild(el('li', 'txt-bad', `[${v.severity}] ${v.category}: ${v.message}`));
        }
        outBox.appendChild(ul);
      }
    } catch (err) {
      showToast(`Verification failed: ${err.message}`, 'bad');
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
      showToast(`Diff failed: ${err.message}`, 'bad');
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

  // Export Studio
  document.getElementById('export-html-btn')?.addEventListener('click', async () => {
    if (!state.currentReport) {
      showToast('Run a review or Demo Case before exporting.', 'bad');
      return;
    }
    try {
      const html = await apiPost('/api/export/html', { report: state.currentReport }, true);
      triggerBlobDownload(html, `areachair-${state.currentReport.venue?.id || 'report'}.html`, 'text/html;charset=utf-8');
      showToast('Downloaded standalone single-file HTML report.', 'good');
    } catch (err) {
      showToast(`HTML export failed: ${err.message}`, 'bad');
    }
  });
  document.getElementById('export-readiness-svg-btn')?.addEventListener('click', async () => {
    if (!state.currentReport) {
      showToast('Run a review or Demo Case first.', 'bad');
      return;
    }
    try {
      const svg = await apiPost('/api/export/badge', { report: state.currentReport, kind: 'readiness' }, true);
      triggerBlobDownload(svg, `areachair-${state.currentReport.venue?.id || 'venue'}-readiness.svg`, 'image/svg+xml;charset=utf-8');
    } catch (err) {
      showToast(`Badge export failed: ${err.message}`, 'bad');
    }
  });
  document.getElementById('export-deai-svg-btn')?.addEventListener('click', async () => {
    if (!state.currentReport) {
      showToast('Run a review or Demo Case first.', 'bad');
      return;
    }
    try {
      const svg = await apiPost('/api/export/badge', { report: state.currentReport, kind: 'deai' }, true);
      triggerBlobDownload(svg, 'areachair-deai-badge.svg', 'image/svg+xml;charset=utf-8');
    } catch (err) {
      showToast(`Badge export failed: ${err.message}`, 'bad');
    }
  });
  document.getElementById('export-json-btn')?.addEventListener('click', () => {
    if (!state.currentReport) {
      showToast('Run a review or Demo Case first.', 'bad');
      return;
    }
    triggerBlobDownload(`${JSON.stringify(state.currentReport, null, 2)}\n`, `areachair-${state.currentReport.venue?.id || 'report'}.json`, 'application/json;charset=utf-8');
  });
}

async function bootstrap() {
  scrubAndExtractToken();
  initTheme();
  bindEvents();
  connectSse();

  try {
    const [health, venuesRes] = await Promise.all([
      apiGet('/api/health'),
      apiGet('/api/venues'),
    ]);
    state.demoCases = health.demoCases || [];
    state.venues = venuesRes.venues || [];
    state.subfields = venuesRes.subfields || [];

    const subtitle = document.getElementById('health-subtitle');
    if (subtitle) {
      subtitle.textContent = `127.0.0.1 Localhost · Zero-Telemetry · ${health.venueCount} CORE A/A* Venues across ${health.subfieldCount} CS Subfields`;
    }

    renderDemoCards();
    populateVenueSelects();
    await loadMethodsMatrix();

    // Pre-run default cross-venue diff so Tab 05 is immediately populated
    if (state.token) {
      const initialDiff = await apiPost('/api/diff', { fromVenueId: 'neurips', toVenueId: 'tpami' });
      state.currentDiff = initialDiff;
      renderDiffResult(initialDiff);
    }
  } catch (err) {
    showToast(`Studio bootstrap error: ${err.message}`, 'bad');
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
