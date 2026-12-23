const MAX_RENDER_DEPTH = 16;

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const ANCHOR_TOKEN_RE = /\[(?:SEC|FIG|TAB|EQ|TIER0|DEAI)(?::[A-Za-z0-9._-]+)?\]/;
const DIRECTIVE_LINE_RE = /^<<ROOM:([A-Z_]+)\s*([^>]*)>>$/;

/**
 * Validates URLs against a strict http:/https: allowlist.
 * Returns normalized href or null if disallowed (blocks javascript:, data:, vbscript:, file:).
 */
export function sanitizeUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function makeEl(doc, tag, className, text) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function parseInlineTokens(doc, text, opts, depth) {
  const frag = doc.createDocumentFragment();
  if (!text) return frag;
  if (depth >= MAX_RENDER_DEPTH) {
    frag.appendChild(doc.createTextNode(text));
    return frag;
  }

  const tokenRe = /(`[^`\n]{1,200}`|\*\*[^*\n]{1,300}\*\*|\*[^*\n]{1,300}\*|\[([^\]\n]{1,160})\]\(([^)\s]{1,512})\)|\[(?:SEC|FIG|TAB|EQ|TIER0|DEAI)(?::[A-Za-z0-9._-]+)?\])/g;
  let lastIdx = 0;
  let m;

  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > lastIdx) {
      frag.appendChild(doc.createTextNode(text.slice(lastIdx, m.index)));
    }
    const raw = m[0];

    if (raw.startsWith('`') && raw.endsWith('`')) {
      frag.appendChild(makeEl(doc, 'code', '', raw.slice(1, -1)));
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      const strong = doc.createElement('strong');
      strong.appendChild(parseInlineTokens(doc, raw.slice(2, -2), opts, depth + 1));
      frag.appendChild(strong);
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      const em = doc.createElement('em');
      em.appendChild(parseInlineTokens(doc, raw.slice(1, -1), opts, depth + 1));
      frag.appendChild(em);
    } else if (m[2] !== undefined && m[3] !== undefined) {
      const safeHref = sanitizeUrl(m[3]);
      if (safeHref) {
        const a = doc.createElement('a');
        a.href = safeHref;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = m[2];
        frag.appendChild(a);
      } else {
        frag.appendChild(doc.createTextNode(`${m[2]} (blocked URL)`));
      }
    } else if (ANCHOR_TOKEN_RE.test(raw)) {
      const btn = makeEl(doc, 'button', 'anchor-btn', raw);
      btn.type = 'button';
      btn.dataset.anchor = raw;
      if (typeof opts.onAnchorClick === 'function') {
        btn.addEventListener('click', () => opts.onAnchorClick(raw));
      }
      frag.appendChild(btn);
    } else {
      frag.appendChild(doc.createTextNode(raw));
    }

    lastIdx = tokenRe.lastIndex;
  }

  if (lastIdx < text.length) {
    frag.appendChild(doc.createTextNode(text.slice(lastIdx)));
  }

  return frag;
}

function renderDirectiveChip(doc, tag, attrStr, opts) {
  const wrap = makeEl(doc, 'div', 'md-directive');
  const tagEl = makeEl(doc, 'span', tag === 'CONCEDE' ? 'pill pill-good' : tag === 'CHALLENGE' || tag === 'REBUT' ? 'pill pill-accent' : 'pill pill-info', tag);
  wrap.appendChild(tagEl);

  const seqMatch = /\bseq=(\d+)/.exec(attrStr);
  if (tag === 'QUOTE' && seqMatch) {
    const seqNum = Number(seqMatch[1]);
    const jumpBtn = makeEl(doc, 'button', 'quote-jump-btn', `Jump to #${seqNum}`);
    jumpBtn.type = 'button';
    jumpBtn.dataset.seq = String(seqNum);
    if (typeof opts.onQuoteJump === 'function') {
      jumpBtn.addEventListener('click', () => opts.onQuoteJump(seqNum));
    }
    wrap.appendChild(jumpBtn);
  }

  const cleanSummary = attrStr.trim().slice(0, 140);
  if (cleanSummary) {
    const span = makeEl(doc, 'span', 'txt-muted', cleanSummary);
    wrap.appendChild(span);
  }
  return wrap;
}

/**
 * Pure DOM bounded Markdown & roundtable directive renderer returning a safe DocumentFragment.
 * Constructs every element via createElement and textContent only; capped at depth 16 with strict http/https allowlist.
 */
export function renderMarkdownToFragment(markdown, opts = {}) {
  const doc = opts.document || globalThis.document;
  const frag = doc.createDocumentFragment();
  const raw = String(markdown ?? '').replace(/\r\n/g, '\n');
  if (!raw.trim()) return frag;

  const lines = raw.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Roundtable directive line <<ROOM:...>>
    const dirMatch = DIRECTIVE_LINE_RE.exec(trimmed);
    if (dirMatch) {
      frag.appendChild(renderDirectiveChip(doc, dirMatch[1], dirMatch[2] || '', opts));
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const pre = doc.createElement('pre');
      const code = doc.createElement('code');
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      frag.appendChild(pre);
      continue;
    }

    // Headings (# .. ####)
    const headMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headMatch) {
      const level = Math.min(4, Math.max(1, headMatch[1].length));
      const h = doc.createElement(`h${level}`);
      h.appendChild(parseInlineTokens(doc, headMatch[2].trim(), opts, 1));
      frag.appendChild(h);
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const bq = doc.createElement('blockquote');
      bq.appendChild(parseInlineTokens(doc, quoteLines.join(' '), opts, 1));
      frag.appendChild(bq);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const ul = doc.createElement('ul');
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const li = doc.createElement('li');
        li.appendChild(parseInlineTokens(doc, lines[i].trim().replace(/^[-*+]\s+/, ''), opts, 1));
        ul.appendChild(li);
        i += 1;
      }
      frag.appendChild(ul);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const ol = doc.createElement('ol');
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const li = doc.createElement('li');
        li.appendChild(parseInlineTokens(doc, lines[i].trim().replace(/^\d+\.\s+/, ''), opts, 1));
        ol.appendChild(li);
        i += 1;
      }
      frag.appendChild(ol);
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const paraLines = [];
    while (
      i < lines.length
      && lines[i].trim() !== ''
      && !lines[i].trim().startsWith('```')
      && !lines[i].trim().startsWith('#')
      && !lines[i].trim().startsWith('>')
      && !/^[-*+]\s+/.test(lines[i].trim())
      && !/^\d+\.\s+/.test(lines[i].trim())
      && !DIRECTIVE_LINE_RE.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    const p = doc.createElement('p');
    p.appendChild(parseInlineTokens(doc, paraLines.join(' '), opts, 1));
    frag.appendChild(p);
  }

  return frag;
}
