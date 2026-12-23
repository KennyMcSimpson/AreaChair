const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function yamlError(lineNo, message) {
  const err = new Error(`YAML parse error at line ${lineNo}: ${message}`);
  err.code = 'YAML_PARSE_ERROR';
  err.line = lineNo;
  return err;
}

function assertSafeKey(key, lineNo) {
  if (FORBIDDEN_KEYS.has(key)) {
    throw yamlError(lineNo, `Forbidden prototype key "${key}".`);
  }
}

function setSafeProperty(target, key, value, lineNo) {
  assertSafeKey(key, lineNo);
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function stripInlineComment(raw) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inSingle) {
      if (ch === "'") {
        if (raw[i + 1] === "'") {
          i += 1;
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '#' && (i === 0 || raw[i - 1] === ' ' || raw[i - 1] === '\t')) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw.trimEnd();
}

function unescapeDoubleQuoted(inner, lineNo) {
  let out = '';
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    if (i + 1 >= inner.length) {
      throw yamlError(lineNo, 'Unterminated escape sequence in double-quoted string.');
    }
    i += 1;
    const esc = inner[i];
    switch (esc) {
      case '"': out += '"'; break;
      case '\\': out += '\\'; break;
      case '/': out += '/'; break;
      case 'n': out += '\n'; break;
      case 'r': out += '\r'; break;
      case 't': out += '\t'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case '0': out += '\0'; break;
      case ' ': out += ' '; break;
      case 'x': {
        const hex = inner.slice(i + 1, i + 3);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
          throw yamlError(lineNo, `Invalid \\x escape: \\x${hex}`);
        }
        out += String.fromCharCode(parseInt(hex, 16));
        i += 2;
        break;
      }
      case 'u': {
        const hex = inner.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          throw yamlError(lineNo, `Invalid \\u escape: \\u${hex}`);
        }
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4;
        break;
      }
      case 'U': {
        const hex = inner.slice(i + 1, i + 9);
        if (!/^[0-9a-fA-F]{8}$/.test(hex)) {
          throw yamlError(lineNo, `Invalid \\U escape: \\U${hex}`);
        }
        out += String.fromCodePoint(parseInt(hex, 16));
        i += 8;
        break;
      }
      default:
        out += esc;
        break;
    }
  }
  return out;
}

function unescapeSingleQuoted(inner) {
  return inner.replace(/''/g, "'");
}

function parsePlainScalar(str) {
  if (str === '' || str === '~' || str === 'null' || str === 'Null' || str === 'NULL') {
    return null;
  }
  if (str === 'true' || str === 'True' || str === 'TRUE') {
    return true;
  }
  if (str === 'false' || str === 'False' || str === 'FALSE') {
    return false;
  }
  if (str === '.inf' || str === '.Inf' || str === '.INF' || str === '+.inf') {
    return Infinity;
  }
  if (str === '-.inf' || str === '-.Inf' || str === '-.INF') {
    return -Infinity;
  }
  if (str === '.nan' || str === '.NaN' || str === '.NAN') {
    return Number.NaN;
  }
  if (/^[+-]?(?:0|[1-9]\d*)$/.test(str)) {
    const n = Number(str);
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^0x[0-9a-fA-F]+$/.test(str)) {
    return parseInt(str, 16);
  }
  if (/^0o[0-7]+$/.test(str)) {
    return parseInt(str.slice(2), 8);
  }
  if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(str) || /^[+-]?\d+[eE][+-]?\d+$/.test(str)) {
    const f = Number(str);
    if (!Number.isNaN(f)) return f;
  }
  return str;
}

function parseFlow(str, lineNo) {
  let pos = 0;

  function skipWs() {
    while (pos < str.length && (str[pos] === ' ' || str[pos] === '\t' || str[pos] === '\n' || str[pos] === '\r')) {
      pos += 1;
    }
  }

  function parseDouble() {
    pos += 1; // skip opening "
    let buf = '';
    while (pos < str.length) {
      const ch = str[pos];
      if (ch === '\\') {
        if (pos + 1 >= str.length) {
          throw yamlError(lineNo, 'Unterminated double-quoted string in flow collection.');
        }
        buf += ch + str[pos + 1];
        pos += 2;
        continue;
      }
      if (ch === '"') {
        pos += 1;
        return unescapeDoubleQuoted(buf, lineNo);
      }
      buf += ch;
      pos += 1;
    }
    throw yamlError(lineNo, 'Unterminated double-quoted string in flow collection.');
  }

  function parseSingle() {
    pos += 1; // skip opening '
    let buf = '';
    while (pos < str.length) {
      const ch = str[pos];
      if (ch === "'") {
        if (str[pos + 1] === "'") {
          buf += "''";
          pos += 2;
          continue;
        }
        pos += 1;
        return unescapeSingleQuoted(buf);
      }
      buf += ch;
      pos += 1;
    }
    throw yamlError(lineNo, 'Unterminated single-quoted string in flow collection.');
  }

  function parseArray() {
    pos += 1; // skip [
    const arr = [];
    skipWs();
    if (pos < str.length && str[pos] === ']') {
      pos += 1;
      return arr;
    }
    while (pos < str.length) {
      skipWs();
      if (str[pos] === ']') {
        pos += 1;
        return arr;
      }
      arr.push(parseValue(false));
      skipWs();
      if (str[pos] === ',') {
        pos += 1;
        skipWs();
        if (str[pos] === ']') {
          pos += 1;
          return arr;
        }
        continue;
      }
      if (str[pos] === ']') {
        pos += 1;
        return arr;
      }
      throw yamlError(lineNo, `Expected ',' or ']' in inline array near "${str.slice(pos, pos + 16)}".`);
    }
    throw yamlError(lineNo, 'Unterminated inline array.');
  }

  function parseObject() {
    pos += 1; // skip {
    const obj = {};
    skipWs();
    if (pos < str.length && str[pos] === '}') {
      pos += 1;
      return obj;
    }
    while (pos < str.length) {
      skipWs();
      if (str[pos] === '}') {
        pos += 1;
        return obj;
      }
      let key;
      if (str[pos] === '"') {
        key = parseDouble();
      } else if (str[pos] === "'") {
        key = parseSingle();
      } else {
        const start = pos;
        while (pos < str.length && str[pos] !== ':' && str[pos] !== '}' && str[pos] !== ',') {
          pos += 1;
        }
        key = str.slice(start, pos).trim();
      }
      if (!key) {
        throw yamlError(lineNo, 'Empty key in inline object.');
      }
      skipWs();
      if (str[pos] !== ':') {
        throw yamlError(lineNo, `Expected ':' after key "${key}" in inline object.`);
      }
      pos += 1;
      skipWs();
      const val = (str[pos] === ',' || str[pos] === '}') ? null : parseValue(true);
      setSafeProperty(obj, key, val, lineNo);
      skipWs();
      if (str[pos] === ',') {
        pos += 1;
        skipWs();
        if (str[pos] === '}') {
          pos += 1;
          return obj;
        }
        continue;
      }
      if (str[pos] === '}') {
        pos += 1;
        return obj;
      }
      throw yamlError(lineNo, `Expected ',' or '}' in inline object near "${str.slice(pos, pos + 16)}".`);
    }
    throw yamlError(lineNo, 'Unterminated inline object.');
  }

  function parseValue(inObject) {
    skipWs();
    if (pos >= str.length) return null;
    const ch = str[pos];
    if (ch === '[') return parseArray();
    if (ch === '{') return parseObject();
    if (ch === '"') return parseDouble();
    if (ch === "'") return parseSingle();

    const start = pos;
    while (pos < str.length) {
      const c = str[pos];
      if (c === ',' || c === ']' || c === '}') break;
      if (!inObject && c === ':' && (str[pos + 1] === ' ' || str[pos + 1] === '\t')) break;
      pos += 1;
    }
    const token = str.slice(start, pos).trim();
    return parsePlainScalar(token);
  }

  skipWs();
  const value = parseValue(false);
  skipWs();
  if (pos < str.length) {
    throw yamlError(lineNo, `Unexpected trailing characters in flow value: "${str.slice(pos)}".`);
  }
  return value;
}

function countFlowDepth(str) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inSingle) {
      if (ch === "'") {
        if (str[i + 1] === "'") i += 1;
        else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') depth -= 1;
  }
  return depth;
}

function parseScalarValue(raw, lineNo) {
  const s = raw.trim();
  if (s === '') return null;
  if (s.startsWith('[') || s.startsWith('{')) {
    return parseFlow(s, lineNo);
  }
  if (s.startsWith('"')) {
    if (s.length < 2 || !s.endsWith('"')) {
      throw yamlError(lineNo, 'Unterminated double-quoted string.');
    }
    // Check that final quote is not escaped
    let backslashes = 0;
    for (let i = s.length - 2; i >= 1 && s[i] === '\\'; i -= 1) {
      backslashes += 1;
    }
    if (backslashes % 2 === 1) {
      throw yamlError(lineNo, 'Unterminated double-quoted string.');
    }
    return unescapeDoubleQuoted(s.slice(1, -1), lineNo);
  }
  if (s.startsWith("'")) {
    if (s.length < 2 || !s.endsWith("'")) {
      throw yamlError(lineNo, 'Unterminated single-quoted string.');
    }
    return unescapeSingleQuoted(s.slice(1, -1));
  }
  return parsePlainScalar(s);
}

/**
 * Splits a YAML mapping line into { key, rest } if it contains a valid key-value colon outside quotes.
 * Returns null if the line is not a mapping entry.
 */
function splitMappingLine(content, lineNo) {
  let inSingle = false;
  let inDouble = false;
  let flowDepth = 0;

  if (content.startsWith('"')) {
    let i = 1;
    let buf = '';
    while (i < content.length) {
      if (content[i] === '\\') {
        if (i + 1 >= content.length) throw yamlError(lineNo, 'Unterminated quoted key.');
        buf += content[i] + content[i + 1];
        i += 2;
        continue;
      }
      if (content[i] === '"') {
        const after = content.slice(i + 1);
        const colonMatch = /^\s*:($|\s[\s\S]*$)/.exec(after);
        if (!colonMatch) return null;
        return {
          key: unescapeDoubleQuoted(buf, lineNo),
          rest: colonMatch[1].trim(),
        };
      }
      buf += content[i];
      i += 1;
    }
    throw yamlError(lineNo, 'Unterminated quoted key.');
  }

  if (content.startsWith("'")) {
    let i = 1;
    let buf = '';
    while (i < content.length) {
      if (content[i] === "'") {
        if (content[i + 1] === "'") {
          buf += "''";
          i += 2;
          continue;
        }
        const after = content.slice(i + 1);
        const colonMatch = /^\s*:($|\s[\s\S]*$)/.exec(after);
        if (!colonMatch) return null;
        return {
          key: unescapeSingleQuoted(buf),
          rest: colonMatch[1].trim(),
        };
      }
      buf += content[i];
      i += 1;
    }
    throw yamlError(lineNo, 'Unterminated single-quoted key.');
  }

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (inSingle) {
      if (ch === "'") {
        if (content[i + 1] === "'") i += 1;
        else inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '[' || ch === '{') flowDepth += 1;
    else if (ch === ']' || ch === '}') flowDepth -= 1;
    else if (ch === ':' && flowDepth === 0) {
      const next = content[i + 1];
      if (next === undefined || next === ' ' || next === '\t') {
        const key = content.slice(0, i).trim();
        if (key.length === 0) {
          throw yamlError(lineNo, 'Empty mapping key.');
        }
        const rest = content.slice(i + 1).trim();
        return { key, rest };
      }
    }
  }
  return null;
}

function isSequencePrefix(content) {
  return content === '-' || content.startsWith('- ') || content.startsWith('-\t');
}

function parseBlockScalarHeader(rest) {
  const m = /^([|>])([+-]?)([1-9]?)$/.exec(rest) || /^([|>])([1-9])([+-]?)$/.exec(rest);
  if (!m) return null;
  const style = m[1];
  let chomp = '';
  let explicitIndent = null;
  for (const part of [m[2], m[3]]) {
    if (part === '+' || part === '-') chomp = part;
    else if (/^[1-9]$/.test(part)) explicitIndent = parseInt(part, 10);
  }
  return { style, chomp, explicitIndent };
}

/**
 * Strict, zero-dependency YAML subset parser supporting nested maps, sequences,
 * compact sequence-of-maps, block scalars (|/> with -/+ chomping), inline arrays/objects,
 * quoted/unquoted scalars, comments, and prototype-pollution key rejection.
 */
export function parseYaml(text) {
  if (typeof text !== 'string') {
    throw new TypeError('parseYaml expects a string input.');
  }

  let normalized = text;
  if (normalized.charCodeAt(0) === 0xfeff) {
    normalized = normalized.slice(1);
  }
  normalized = normalized.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const rawLines = normalized.split('\n');
  const lines = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const raw = rawLines[i];
    const lineNo = i + 1;

    // Detect leading tab indentation
    let indent = 0;
    while (indent < raw.length && raw[indent] === ' ') {
      indent += 1;
    }
    if (indent < raw.length && raw[indent] === '\t') {
      throw yamlError(lineNo, 'Tabs are not allowed for YAML indentation.');
    }

    const body = raw.slice(indent);
    const trimmed = body.trim();

    if (trimmed === '' || trimmed.startsWith('#')) {
      lines.push({ lineNo, indent, raw, content: '', blank: true });
      continue;
    }

    if (indent === 0 && (trimmed === '---' || trimmed === '...')) {
      lines.push({ lineNo, indent, raw, content: '', blank: true, docMarker: trimmed });
      continue;
    }

    const content = stripInlineComment(body);
    lines.push({ lineNo, indent, raw, content, blank: content.trim() === '' });
  }

  let idx = 0;

  function skipBlanks() {
    while (idx < lines.length && lines[idx].blank) {
      idx += 1;
    }
  }

  function consumeBlockScalar(parentIndent, header) {
    const collected = [];
    let blockIndent = header.explicitIndent !== null ? parentIndent + header.explicitIndent : null;

    while (idx < lines.length) {
      const ln = lines[idx];
      if (ln.docMarker) break;
      if (ln.raw.trim() === '') {
        collected.push({ blank: true, text: '' });
        idx += 1;
        continue;
      }
      if (blockIndent === null) {
        if (ln.indent <= parentIndent) break;
        blockIndent = ln.indent;
      }
      if (ln.indent < blockIndent) break;
      collected.push({ blank: false, text: ln.raw.slice(blockIndent) });
      idx += 1;
    }

    let trailingBlanks = 0;
    while (collected.length > 0 && collected[collected.length - 1].blank) {
      collected.pop();
      trailingBlanks += 1;
    }

    let out = '';
    if (header.style === '|') {
      out = collected.map((c) => c.text).join('\n');
    } else {
      // Folded scalar (>)
      for (let i = 0; i < collected.length; i += 1) {
        const cur = collected[i];
        const prev = i > 0 ? collected[i - 1] : null;
        if (cur.blank) {
          out += '\n';
        } else if (i === 0) {
          out += cur.text;
        } else if (prev.blank) {
          out += cur.text;
        } else if (cur.text.startsWith(' ') || prev.text.startsWith(' ')) {
          out += '\n' + cur.text;
        } else {
          out += ' ' + cur.text;
        }
      }
    }

    if (header.chomp === '-') {
      return out;
    }
    if (header.chomp === '+') {
      return collected.length === 0
        ? '\n'.repeat(trailingBlanks)
        : out + '\n' + '\n'.repeat(trailingBlanks);
    }
    return collected.length === 0 ? '' : out + '\n';
  }

  function consumeMultilineFlow(firstRest, lineNo) {
    let combined = firstRest;
    while (countFlowDepth(combined) > 0) {
      if (idx >= lines.length) {
        throw yamlError(lineNo, 'Unterminated multiline flow collection.');
      }
      const next = lines[idx];
      idx += 1;
      if (!next.blank) {
        combined += ' ' + next.content;
      }
    }
    return parseFlow(combined, lineNo);
  }

  function consumePlainContinuation(firstRest, minIndent) {
    let combined = firstRest;
    while (idx < lines.length) {
      const next = lines[idx];
      if (next.blank) break;
      if (next.indent <= minIndent) break;
      if (isSequencePrefix(next.content)) break;
      if (splitMappingLine(next.content, next.lineNo)) break;
      combined += ' ' + next.content.trim();
      idx += 1;
    }
    return combined;
  }

  function parseValueAfterColon(rest, ownerIndent, lineNo) {
    if (rest.length > 0) {
      const blockHeader = parseBlockScalarHeader(rest);
      if (blockHeader) {
        return consumeBlockScalar(ownerIndent, blockHeader);
      }
      if ((rest.startsWith('[') || rest.startsWith('{')) && countFlowDepth(rest) > 0) {
        return consumeMultilineFlow(rest, lineNo);
      }
      if (!rest.startsWith('"') && !rest.startsWith("'") && !rest.startsWith('[') && !rest.startsWith('{')) {
        const merged = consumePlainContinuation(rest, ownerIndent);
        return parseScalarValue(merged, lineNo);
      }
      return parseScalarValue(rest, lineNo);
    }

    skipBlanks();
    if (idx >= lines.length) return null;
    const next = lines[idx];
    if (next.indent > ownerIndent) {
      return parseNode(next.indent);
    }
    if (next.indent === ownerIndent && isSequencePrefix(next.content)) {
      return parseSequence(next.indent);
    }
    return null;
  }

  function parseMapping(expectedIndent) {
    const obj = {};
    while (true) {
      skipBlanks();
      if (idx >= lines.length) break;
      const ln = lines[idx];
      if (ln.indent < expectedIndent) break;
      if (ln.indent > expectedIndent) {
        throw yamlError(ln.lineNo, `Unexpected indentation (${ln.indent}, expected ${expectedIndent}).`);
      }
      if (isSequencePrefix(ln.content)) break;

      const pair = splitMappingLine(ln.content, ln.lineNo);
      if (!pair) {
        throw yamlError(ln.lineNo, `Expected mapping "key: value", got "${ln.content}".`);
      }
      idx += 1;
      const val = parseValueAfterColon(pair.rest, expectedIndent, ln.lineNo);
      setSafeProperty(obj, pair.key, val, ln.lineNo);
    }
    return obj;
  }

  function parseSequence(expectedIndent) {
    const arr = [];
    while (true) {
      skipBlanks();
      if (idx >= lines.length) break;
      const ln = lines[idx];
      if (ln.indent < expectedIndent) break;
      if (ln.indent > expectedIndent) {
        throw yamlError(ln.lineNo, `Unexpected sequence indentation (${ln.indent}, expected ${expectedIndent}).`);
      }
      if (!isSequencePrefix(ln.content)) break;

      const afterDash = ln.content.slice(1);
      const leadingSpaces = afterDash.length - afterDash.trimStart().length;
      const itemText = afterDash.trim();
      const itemIndent = expectedIndent + 1 + Math.max(1, leadingSpaces);
      idx += 1;

      if (itemText === '') {
        skipBlanks();
        if (idx >= lines.length || lines[idx].indent <= expectedIndent) {
          arr.push(null);
        } else {
          arr.push(parseNode(lines[idx].indent));
        }
        continue;
      }

      const blockHeader = parseBlockScalarHeader(itemText);
      if (blockHeader) {
        arr.push(consumeBlockScalar(expectedIndent, blockHeader));
        continue;
      }

      if (isSequencePrefix(itemText)) {
        // Nested compact sequence "- - x"
        const inner = [];
        let cursorText = itemText;
        let curIndent = itemIndent;
        while (isSequencePrefix(cursorText)) {
          cursorText = cursorText.slice(1).trim();
          curIndent += 2;
        }
        inner.push(parseScalarValue(cursorText, ln.lineNo));
        skipBlanks();
        if (idx < lines.length && lines[idx].indent === itemIndent && isSequencePrefix(lines[idx].content)) {
          inner.push(...parseSequence(itemIndent));
        }
        arr.push(inner);
        continue;
      }

      // Check for compact inline mapping "- key: value"
      const pair = (!itemText.startsWith('[') && !itemText.startsWith('{'))
        ? splitMappingLine(itemText, ln.lineNo)
        : null;

      if (pair) {
        const itemObj = {};
        const firstVal = parseValueAfterColon(pair.rest, itemIndent, ln.lineNo);
        setSafeProperty(itemObj, pair.key, firstVal, ln.lineNo);

        skipBlanks();
        if (idx < lines.length && lines[idx].indent === itemIndent && !isSequencePrefix(lines[idx].content)) {
          const restMap = parseMapping(itemIndent);
          for (const k of Object.keys(restMap)) {
            setSafeProperty(itemObj, k, restMap[k], ln.lineNo);
          }
        }
        arr.push(itemObj);
        continue;
      }

      if ((itemText.startsWith('[') || itemText.startsWith('{')) && countFlowDepth(itemText) > 0) {
        arr.push(consumeMultilineFlow(itemText, ln.lineNo));
        continue;
      }

      if (!itemText.startsWith('"') && !itemText.startsWith("'") && !itemText.startsWith('[') && !itemText.startsWith('{')) {
        const merged = consumePlainContinuation(itemText, expectedIndent);
        arr.push(parseScalarValue(merged, ln.lineNo));
      } else {
        arr.push(parseScalarValue(itemText, ln.lineNo));
      }
    }
    return arr;
  }

  function parseNode(expectedIndent) {
    skipBlanks();
    if (idx >= lines.length) return null;
    const ln = lines[idx];
    if (isSequencePrefix(ln.content)) {
      return parseSequence(expectedIndent);
    }
    const pair = (!ln.content.startsWith('[') && !ln.content.startsWith('{'))
      ? splitMappingLine(ln.content, ln.lineNo)
      : null;
    if (pair) {
      return parseMapping(expectedIndent);
    }
    idx += 1;
    if ((ln.content.startsWith('[') || ln.content.startsWith('{')) && countFlowDepth(ln.content) > 0) {
      return consumeMultilineFlow(ln.content, ln.lineNo);
    }
    return parseScalarValue(ln.content, ln.lineNo);
  }

  skipBlanks();
  if (idx >= lines.length) {
    return {};
  }

  const root = parseNode(lines[idx].indent);
  skipBlanks();
  if (idx < lines.length) {
    throw yamlError(lines[idx].lineNo, `Unexpected trailing content "${lines[idx].content}".`);
  }
  return root;
}
