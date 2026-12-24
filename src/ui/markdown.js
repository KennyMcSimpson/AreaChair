const MAX_RENDER_DEPTH = 16;

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const ANCHOR_TOKEN_RE = /\[(?:SEC|FIG|TAB|EQ|TIER0|DEAI)(?::[A-Za-z0-9._-]+)?\]/;
const DIRECTIVE_TAG_START = '<<ROOM:';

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

function parseDirectiveAttrs(attrStr) {
  const attrs = Object.create(null);
  const str = String(attrStr || '');
  let pos = 0;
  while (pos < str.length) {
    while (pos < str.length && /\s/.test(str[pos])) pos += 1;
    const keyStart = pos;
    while (pos < str.length && /[a-zA-Z0-9_-]/.test(str[pos])) pos += 1;
    const key = str.slice(keyStart, pos);
    if (!key) {
      pos += 1;
      continue;
    }
    while (pos < str.length && /\s/.test(str[pos])) pos += 1;
    let val = 'true';
    if (str[pos] === '=') {
      pos += 1;
      while (pos < str.length && /\s/.test(str[pos])) pos += 1;
      const q = str[pos];
      if (q === '"' || q === "'") {
        pos += 1;
        let buf = '';
        while (pos < str.length && str[pos] !== q) {
          if (str[pos] === '\\' && pos + 1 < str.length) {
            buf += str[pos + 1];
            pos += 2;
          } else {
            buf += str[pos];
            pos += 1;
          }
        }
        if (str[pos] === q) pos += 1;
        val = buf;
      } else {
        const valStart = pos;
        while (pos < str.length && !/\s/.test(str[pos])) pos += 1;
        val = str.slice(valStart, pos);
      }
    }
    if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
      attrs[key] = val;
    }
  }
  return attrs;
}

function extractDirectivesFromLine(line) {
  const directives = [];
  let prose = '';
  let cursor = 0;

  while (cursor < line.length) {
    const start = line.indexOf(DIRECTIVE_TAG_START, cursor);
    if (start === -1) {
      prose += line.slice(cursor);
      break;
    }
    prose += line.slice(cursor, start);
    let pos = start + DIRECTIVE_TAG_START.length;
    const tagStart = pos;
    while (pos < line.length && /[A-Z0-9_]/.test(line[pos])) pos += 1;
    const tag = line.slice(tagStart, pos);

    // Find closing >> while respecting quoted attribute values
    let inQuote = null;
    let closeIdx = -1;
    let scan = pos;
    while (scan < line.length) {
      const ch = line[scan];
      if (inQuote) {
        if (ch === '\\' && scan + 1 < line.length) {
          scan += 2;
          continue;
        }
        if (ch === inQuote) inQuote = null;
        scan += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        scan += 1;
        continue;
      }
      if (ch === '>' && line[scan + 1] === '>') {
        closeIdx = scan;
        break;
      }
      scan += 1;
    }

    if (tag && closeIdx !== -1) {
      directives.push({ tag, attrStr: line.slice(pos, closeIdx).trim() });
      cursor = closeIdx + 2;
    } else {
      prose += line.slice(start, start + DIRECTIVE_TAG_START.length);
      cursor = start + DIRECTIVE_TAG_START.length;
    }
  }

  return { prose: prose.replace(/\s{2,}/g, ' ').trim(), directives };
}

function renderDirectiveChip(doc, tag, attrStr, opts) {
  const attrs = parseDirectiveAttrs(attrStr);
  const wrap = makeEl(doc, 'div', 'md-directive');
  const pillCls = tag === 'CONCEDE'
    ? 'pill pill-good'
    : tag === 'CHALLENGE' || tag === 'REBUT'
      ? 'pill pill-accent'
      : tag === 'VERDICT'
        ? 'pill pill-warn'
        : 'pill pill-info';
  wrap.appendChild(makeEl(doc, 'span', pillCls, tag));

  if (tag === 'QUOTE' && attrs.seq && /^\d+$/.test(attrs.seq)) {
    const seqNum = Number(attrs.seq);
    const jumpLabel = typeof opts.formatJumpLabel === 'function'
      ? opts.formatJumpLabel(seqNum)
      : `Jump to #${seqNum}`;
    const jumpBtn = makeEl(doc, 'button', 'quote-jump-btn', jumpLabel);
    jumpBtn.type = 'button';
    jumpBtn.dataset.seq = String(seqNum);
    if (typeof opts.onQuoteJump === 'function') {
      jumpBtn.addEventListener('click', () => opts.onQuoteJump(seqNum));
    }
    wrap.appendChild(jumpBtn);
    if (attrs.text) {
      wrap.appendChild(makeEl(doc, 'span', 'txt-muted', `"${attrs.text.slice(0, 110)}"`));
    }
    return wrap;
  }

  if (attrs.target) {
    wrap.appendChild(makeEl(doc, 'span', 'mono-pill', `-> ${attrs.target}`));
  }

  if (attrs.anchor && ANCHOR_TOKEN_RE.test(attrs.anchor)) {
    const btn = makeEl(doc, 'button', 'anchor-btn', attrs.anchor);
    btn.type = 'button';
    btn.dataset.anchor = attrs.anchor;
    if (typeof opts.onAnchorClick === 'function') {
      btn.addEventListener('click', () => opts.onAnchorClick(attrs.anchor));
    }
    wrap.appendChild(btn);
  }

  const detail = attrs.reason || attrs.summary || attrs.claim || attrs.decision || '';
  if (detail) {
    wrap.appendChild(makeEl(doc, 'span', 'txt-muted', detail.slice(0, 140)));
  } else if (!attrs.target && !attrs.anchor) {
    const fallback = String(attrStr || '').trim().slice(0, 140);
    if (fallback) {
      wrap.appendChild(makeEl(doc, 'span', 'txt-muted', fallback));
    }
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

    // Roundtable directive line (standalone or inline <<ROOM:...>>)
    if (trimmed.includes(DIRECTIVE_TAG_START)) {
      const extracted = extractDirectivesFromLine(trimmed);
      if (extracted.directives.length > 0) {
        if (extracted.prose) {
          const p = doc.createElement('p');
          p.appendChild(parseInlineTokens(doc, extracted.prose, opts, 1));
          frag.appendChild(p);
        }
        for (const d of extracted.directives) {
          frag.appendChild(renderDirectiveChip(doc, d.tag, d.attrStr, opts));
        }
        i += 1;
        continue;
      }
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
      && !lines[i].trim().includes(DIRECTIVE_TAG_START)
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

export const renderSafeMarkdown = renderMarkdownToFragment;
