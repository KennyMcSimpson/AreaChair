import { redactSecrets } from '../core/redact.mjs';
import { estimateTokens } from './dossier.mjs';
import { DIMENSIONS_10 } from './seats.mjs';
import { callLocalCli } from './cli-runners.mjs';

export const API_PRESETS = Object.freeze({
  deepseek: Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    envKey: 'DEEPSEEK_API_KEY',
    local: false,
    region: 'cn',
    supportsPromptCache: true,
    defaultModel: 'deepseek-chat',
    models: Object.freeze(['deepseek-chat', 'deepseek-reasoner']),
    exampleModel: 'deepseek/deepseek-chat',
  }),
  qwen: Object.freeze({
    id: 'qwen',
    label: 'Qwen (DashScope)',
    protocol: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    envKey: 'DASHSCOPE_API_KEY',
    local: false,
    region: 'cn',
    supportsPromptCache: true,
    defaultModel: 'qwen-plus',
    models: Object.freeze(['qwen-max', 'qwen-plus', 'qwen-turbo', 'qwq-plus']),
    exampleModel: 'qwen/qwen-plus',
  }),
  kimi: Object.freeze({
    id: 'kimi',
    label: 'Kimi (Moonshot)',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.moonshot.cn/v1',
    envKey: 'MOONSHOT_API_KEY',
    local: false,
    region: 'cn',
    supportsPromptCache: true,
    defaultModel: 'moonshot-v1-32k',
    models: Object.freeze(['kimi-k2-0711-preview', 'moonshot-v1-32k', 'moonshot-v1-128k']),
    exampleModel: 'kimi/kimi-k2-0711-preview',
  }),
  zhipu: Object.freeze({
    id: 'zhipu',
    label: 'Zhipu GLM',
    protocol: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    envKey: 'ZHIPU_API_KEY',
    local: false,
    region: 'cn',
    supportsPromptCache: true,
    defaultModel: 'glm-4-plus',
    models: Object.freeze(['glm-4-plus', 'glm-4.5', 'glm-4-air']),
    exampleModel: 'zhipu/glm-4-plus',
  }),
  minimax: Object.freeze({
    id: 'minimax',
    label: 'MiniMax',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.minimax.chat/v1',
    envKey: 'MINIMAX_API_KEY',
    local: false,
    region: 'cn',
    supportsPromptCache: false,
    defaultModel: 'MiniMax-Text-01',
    models: Object.freeze(['MiniMax-M1', 'MiniMax-Text-01']),
    exampleModel: 'minimax/MiniMax-M1',
  }),
  doubao: Object.freeze({
    id: 'doubao',
    label: 'Doubao (Volcengine Ark)',
    protocol: 'openai-compatible',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    envKey: 'ARK_API_KEY',
    local: false,
    region: 'cn',
    supportsPromptCache: true,
    defaultModel: 'doubao-1-5-pro-32k-250115',
    models: Object.freeze(['doubao-1-5-pro-32k-250115', 'doubao-seed-1-6-250615']),
    exampleModel: 'doubao/doubao-1-5-pro-32k-250115',
  }),
  siliconflow: Object.freeze({
    id: 'siliconflow',
    label: 'SiliconFlow',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    envKey: 'SILICONFLOW_API_KEY',
    local: false,
    region: 'cn',
    supportsPromptCache: false,
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    models: Object.freeze([
      'deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-R1',
      'Qwen/Qwen2.5-72B-Instruct',
    ]),
    exampleModel: 'siliconflow/deepseek-ai/DeepSeek-V3',
  }),
  openrouter: Object.freeze({
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    envKey: 'OPENROUTER_API_KEY',
    local: false,
    region: 'global',
    supportsPromptCache: true,
    defaultModel: 'anthropic/claude-sonnet-4.6',
    models: Object.freeze([
      'anthropic/claude-sonnet-4.6',
      'openai/gpt-4.1-mini',
      'deepseek/deepseek-chat',
    ]),
    exampleModel: 'openrouter/anthropic/claude-sonnet-4.6',
  }),
  openai: Object.freeze({
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    envKey: 'OPENAI_API_KEY',
    local: false,
    region: 'global',
    supportsPromptCache: true,
    defaultModel: 'gpt-4.1-mini',
    models: Object.freeze(['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o', 'o4-mini']),
    exampleModel: 'openai/gpt-4.1-mini',
  }),
  anthropic: Object.freeze({
    id: 'anthropic',
    label: 'Anthropic Messages API',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    envKey: 'ANTHROPIC_API_KEY',
    local: false,
    region: 'global',
    supportsPromptCache: true,
    defaultModel: 'claude-sonnet-4.6',
    models: Object.freeze(['claude-sonnet-4.6', 'claude-haiku-4-5', 'claude-opus-4-6']),
    exampleModel: 'anthropic/claude-sonnet-4.6',
  }),
  gemini: Object.freeze({
    id: 'gemini',
    label: 'Google Gemini API',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    envKey: 'GEMINI_API_KEY',
    local: false,
    region: 'global',
    supportsPromptCache: true,
    defaultModel: 'gemini-2.5-flash',
    models: Object.freeze(['gemini-2.5-flash', 'gemini-2.5-pro']),
    exampleModel: 'gemini/gemini-2.5-flash',
  }),
  ollama: Object.freeze({
    id: 'ollama',
    label: 'Local Ollama',
    protocol: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    envKey: null,
    local: true,
    region: 'local',
    supportsPromptCache: false,
    defaultModel: 'qwen2.5:14b',
    models: Object.freeze([]),
    exampleModel: 'ollama/qwen2.5:14b',
  }),
  custom: Object.freeze({
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    protocol: 'openai-compatible',
    baseUrl: '',
    envKey: 'CUSTOM_OPENAI_API_KEY',
    local: false,
    region: 'custom',
    supportsPromptCache: false,
    requiresBaseUrl: true,
    defaultModel: 'custom-model',
    models: Object.freeze([]),
    exampleModel: 'custom/my-model',
  }),
});

const OPENAI_COMPAT_PROVIDERS = new Set([
  'openai',
  'deepseek',
  'openrouter',
  'qwen',
  'kimi',
  'zhipu',
  'minimax',
  'doubao',
  'siliconflow',
  'custom',
]);

const PROVIDER_METADATA = Object.freeze([
  Object.freeze({
    id: 'mock',
    name: 'Deterministic Offline Mock',
    envVar: null,
    local: true,
    costUsdPer1M: 0,
    supportsPromptCache: false,
    exampleModel: 'mock/deterministic'
  }),
  Object.freeze({
    id: 'cli',
    name: 'Local Agent CLI (BYOS)',
    envVar: null,
    local: true,
    costUsdPer1M: 0,
    supportsPromptCache: false,
    exampleModel: 'cli/claude-code'
  }),
  Object.freeze({
    id: 'ollama',
    name: 'Local Ollama',
    envVar: null,
    local: true,
    costUsdPer1M: 0,
    supportsPromptCache: false,
    exampleModel: 'ollama/qwen2.5:14b'
  }),
  Object.freeze({
    id: 'openai',
    name: 'OpenAI API',
    envVar: 'OPENAI_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'openai/gpt-4.1-mini'
  }),
  Object.freeze({
    id: 'anthropic',
    name: 'Anthropic Messages API',
    envVar: 'ANTHROPIC_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'anthropic/claude-sonnet-4.6'
  }),
  Object.freeze({
    id: 'gemini',
    name: 'Google Gemini API',
    envVar: 'GEMINI_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'gemini/gemini-2.5-flash'
  }),
  Object.freeze({
    id: 'deepseek',
    name: 'DeepSeek API',
    envVar: 'DEEPSEEK_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'deepseek/deepseek-chat'
  }),
  Object.freeze({
    id: 'qwen',
    name: 'Qwen (DashScope)',
    envVar: 'DASHSCOPE_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'qwen/qwen-plus'
  }),
  Object.freeze({
    id: 'kimi',
    name: 'Kimi (Moonshot)',
    envVar: 'MOONSHOT_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'kimi/kimi-k2-0711-preview'
  }),
  Object.freeze({
    id: 'zhipu',
    name: 'Zhipu GLM',
    envVar: 'ZHIPU_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'zhipu/glm-4-plus'
  }),
  Object.freeze({
    id: 'minimax',
    name: 'MiniMax',
    envVar: 'MINIMAX_API_KEY',
    local: false,
    supportsPromptCache: false,
    exampleModel: 'minimax/MiniMax-M1'
  }),
  Object.freeze({
    id: 'doubao',
    name: 'Doubao (Volcengine Ark)',
    envVar: 'ARK_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'doubao/doubao-1-5-pro-32k-250115'
  }),
  Object.freeze({
    id: 'siliconflow',
    name: 'SiliconFlow',
    envVar: 'SILICONFLOW_API_KEY',
    local: false,
    supportsPromptCache: false,
    exampleModel: 'siliconflow/deepseek-ai/DeepSeek-V3'
  }),
  Object.freeze({
    id: 'openrouter',
    name: 'OpenRouter API',
    envVar: 'OPENROUTER_API_KEY',
    local: false,
    supportsPromptCache: true,
    exampleModel: 'openrouter/anthropic/claude-sonnet-4.6'
  }),
  Object.freeze({
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    envVar: 'CUSTOM_OPENAI_API_KEY',
    local: false,
    supportsPromptCache: false,
    exampleModel: 'custom/my-model'
  })
]);

const ENV_KEY_MAP = Object.freeze({
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  gemini: 'GEMINI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  qwen: 'DASHSCOPE_API_KEY',
  kimi: 'MOONSHOT_API_KEY',
  zhipu: 'ZHIPU_API_KEY',
  minimax: 'MINIMAX_API_KEY',
  doubao: 'ARK_API_KEY',
  siliconflow: 'SILICONFLOW_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  custom: 'CUSTOM_OPENAI_API_KEY'
});

const OVERCLAIM_RE = /\b(universally|completely solves?|solves?\s+all|unprecedented|always outperforms?|eliminates?\s+all|provably optimal for all)\b/i;

export function listApiPresets() {
  return Object.values(API_PRESETS).map((preset) => {
    const hasEnvKey = Boolean(
      preset.envKey && typeof process.env[preset.envKey] === 'string' && process.env[preset.envKey].trim().length > 0
    );
    return {
      id: preset.id,
      label: preset.label,
      protocol: preset.protocol,
      baseUrl: preset.baseUrl,
      envKey: preset.envKey,
      local: Boolean(preset.local),
      region: preset.region,
      supportsPromptCache: Boolean(preset.supportsPromptCache),
      requiresBaseUrl: Boolean(preset.requiresBaseUrl),
      defaultModel: preset.defaultModel,
      models: [...preset.models],
      exampleModel: preset.exampleModel,
      hasEnvKey,
      configured: preset.local ? true : hasEnvKey,
    };
  });
}

export function listSupportedProviders() {
  return PROVIDER_METADATA.map((item) => ({
    ...item,
    configured: item.envVar ? Boolean(process.env[item.envVar]) : true
  }));
}

export function parseModelSpec(model = 'mock/deterministic') {
  const raw = String(model || 'mock/deterministic').trim();
  const slashIdx = raw.indexOf('/');
  const provider = (slashIdx > 0 ? raw.slice(0, slashIdx) : 'mock').toLowerCase();
  const modelId = slashIdx > 0 ? raw.slice(slashIdx + 1) : raw;
  const isFreeEndpoint = provider === 'openrouter' && modelId.toLowerCase().includes(':free');
  return { provider, modelId, raw, isFreeEndpoint };
}

function prototypeSafeReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return undefined;
  }
  return value;
}

function scrubProviderSecrets(text, secretValues = []) {
  let out = redactSecrets(String(text ?? ''));
  for (const secret of secretValues) {
    if (typeof secret === 'string' && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED:API_KEY]');
      const encoded = encodeURIComponent(secret);
      if (encoded !== secret && encoded.length >= 6) {
        out = out.split(encoded).join('[REDACTED:API_KEY]');
      }
    }
  }
  return out;
}

export async function checkOllamaReachable(timeoutMs = 1500, baseUrl = 'http://127.0.0.1:11434') {
  const started = Date.now();
  const safeBase = String(baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  try {
    const res = await fetch(`${safeBase}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(Math.max(200, Number(timeoutMs) || 1500))
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      return { reachable: false, models: [], latencyMs, error: `HTTP ${res.status}` };
    }
    const payload = await res.json();
    const models = Array.isArray(payload?.models)
      ? payload.models.map((m) => String(m?.name || m?.model || '')).filter(Boolean)
      : [];
    return { reachable: true, models, latencyMs };
  } catch (err) {
    return {
      reachable: false,
      models: [],
      latencyMs: Date.now() - started,
      error: redactSecrets(err?.message || 'Ollama unreachable')
    };
  }
}

function stripJsonCommentsOutsideStrings(text) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      if (i < text.length) out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function escapeControlCharsInStrings(text) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!inStr) {
      if (ch === '"') inStr = true;
      out += ch;
      continue;
    }
    if (escaped) {
      escaped = false;
      out += ch;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inStr = false;
      out += ch;
    } else if (ch === '\n') {
      out += '\\n';
    } else if (ch === '\r') {
      out += '\\r';
    } else if (ch === '\t') {
      out += '\\t';
    } else {
      out += ch;
    }
  }
  return out;
}

function extractOutermostJsonSlice(text) {
  const startObj = text.indexOf('{');
  const startArr = text.indexOf('[');
  let start = -1;
  let openCh = '{';
  let closeCh = '}';
  if (startObj >= 0 && (startArr < 0 || startObj < startArr)) {
    start = startObj;
    openCh = '{';
    closeCh = '}';
  } else if (startArr >= 0) {
    start = startArr;
    openCh = '[';
    closeCh = ']';
  }
  if (start < 0) return text;

  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === openCh) {
      depth += 1;
    } else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return text.slice(start);
}

function stripTrailingCommasOutsideStrings(text) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j += 1;
      if (j < text.length && (text[j] === '}' || text[j] === ']')) {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function closeTruncatedJson(text) {
  const stack = [];
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
      stack.pop();
    }
  }

  let fixed = text;
  if (inStr) {
    if (escaped) fixed = fixed.slice(0, -1);
    fixed += '"';
  }
  fixed = fixed.replace(/,\s*$/, '');
  while (stack.length > 0) {
    fixed += stack.pop();
  }
  return fixed;
}

export function repairJsonLocally(rawText) {
  const input = typeof rawText === 'string' ? rawText.trim() : '';
  if (!input) {
    return { ok: false, data: null, repaired: false, repairsApplied: [], error: 'Empty input' };
  }

  try {
    return { ok: true, data: JSON.parse(input, prototypeSafeReviver), repaired: false, repairsApplied: [] };
  } catch {
    // Proceed with deterministic zero-retry local repair passes
  }

  const repairsApplied = [];
  let candidate = input;

  // Strip markdown code fences
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(candidate);
  if (fenced && fenced[1]) {
    candidate = fenced[1].trim();
    repairsApplied.push('strip_markdown_fence');
  }

  // Replace curly double quotes
  if (/[\u201c\u201d]/.test(candidate)) {
    candidate = candidate.replace(/[\u201c\u201d]/g, '"');
    repairsApplied.push('normalize_smart_quotes');
  }

  // Extract outermost JSON structure from surrounding prose
  const extracted = extractOutermostJsonSlice(candidate);
  if (extracted !== candidate) {
    candidate = extracted;
    repairsApplied.push('extract_outermost_json');
  }

  // Remove JS comments outside strings
  const uncommented = stripJsonCommentsOutsideStrings(candidate);
  if (uncommented !== candidate) {
    candidate = uncommented;
    repairsApplied.push('strip_comments');
  }

  // Escape raw control chars inside string literals
  const escapedCtrl = escapeControlCharsInStrings(candidate);
  if (escapedCtrl !== candidate) {
    candidate = escapedCtrl;
    repairsApplied.push('escape_string_newlines');
  }

  // Remove trailing commas outside string literals before closing } or ]
  const noTrailing = stripTrailingCommasOutsideStrings(candidate);
  if (noTrailing !== candidate) {
    candidate = noTrailing;
    repairsApplied.push('strip_trailing_commas');
  }

  try {
    return { ok: true, data: JSON.parse(candidate, prototypeSafeReviver), repaired: true, repairsApplied };
  } catch {
    // Final pass: repair truncated tail brackets/quotes
  }

  const closed = stripTrailingCommasOutsideStrings(closeTruncatedJson(candidate));
  repairsApplied.push('close_truncated_delimiters');
  try {
    return { ok: true, data: JSON.parse(closed, prototypeSafeReviver), repaired: true, repairsApplied };
  } catch (err) {
    return {
      ok: false,
      data: null,
      repaired: false,
      repairsApplied,
      error: err?.message || 'Unable to parse JSON locally'
    };
  }
}

function mapOverallToScaleValue(overallScore, primaryRating) {
  const scale = Array.isArray(primaryRating?.scale) && primaryRating.scale.length > 0
    ? primaryRating.scale
    : [1, 2, 3, 4, 5, 6];

  // Normalized 0..1 fraction from {-3,-2,-1,+1,+2,+3}
  const fracMap = { '-3': 0.05, '-2': 0.22, '-1': 0.42, '1': 0.62, '2': 0.82, '3': 0.96 };
  const frac = fracMap[String(overallScore)] ?? 0.5;

  const allNumeric = scale.every((v) => typeof v === 'number' && Number.isFinite(v));
  if (allNumeric) {
    const ascending = scale[scale.length - 1] >= scale[0];
    const ordered = ascending ? scale : [...scale].reverse();
    const idx = Math.max(0, Math.min(ordered.length - 1, Math.round(frac * (ordered.length - 1))));
    return ordered[idx];
  }

  // Non-numeric scales (e.g. SIGPLAN ['A','B','C','D'], CHI ['A','ARR','RR','RRX','X'], editorial ['Accept','Minor','Major','Reject'])
  // Typically ordered best -> worst (index 0 = best)
  const invertedIdx = Math.max(0, Math.min(scale.length - 1, Math.round((1 - frac) * (scale.length - 1))));
  return scale[invertedIdx];
}

function mapDimensionToSubscore(dimVal, scale) {
  const arr = Array.isArray(scale) && scale.length > 0 ? scale : [1, 2, 3, 4];
  const frac = Math.max(0, Math.min(1, Number(dimVal || 0) / 3));
  const allNumeric = arr.every((v) => typeof v === 'number' && Number.isFinite(v));
  if (allNumeric) {
    const ascending = arr[arr.length - 1] >= arr[0];
    const ordered = ascending ? arr : [...arr].reverse();
    const idx = Math.max(0, Math.min(ordered.length - 1, Math.round(frac * (ordered.length - 1))));
    return ordered[idx];
  }
  const idx = Math.max(0, Math.min(arr.length - 1, Math.round((1 - frac) * (arr.length - 1))));
  return arr[idx];
}

function pickAnchor(dossier, preferredKindsOrTitleRe, fallback = '[SEC:1]') {
  const blocks = Array.isArray(dossier?.blocks) ? dossier.blocks : [];
  if (preferredKindsOrTitleRe instanceof RegExp) {
    const hit = blocks.find((b) => b.kind === 'section' && preferredKindsOrTitleRe.test(`${b.title} ${b.text.slice(0, 240)}`));
    if (hit) return hit.anchor;
  } else if (typeof preferredKindsOrTitleRe === 'string') {
    const hit = blocks.find((b) => b.kind === preferredKindsOrTitleRe);
    if (hit) return hit.anchor;
  }
  const firstSec = blocks.find((b) => b.kind === 'section');
  return firstSec ? firstSec.anchor : fallback;
}

function buildCalibratedMockBallot(ctx) {
  const seat = ctx?.seat || { id: 'empirical-skeptic', roleTitle: 'Empirical & Baseline Skeptic', baselineConfidence: 4 };
  const venueSpec = ctx?.venueSpec || {
    id: 'neurips',
    name: 'NeurIPS',
    subfield: 'ai-ml',
    hardGates: { mandatorySections: ['limitations'] },
    reviewForm: {
      sections: ['Summary', 'Strengths', 'Weaknesses', 'Questions', 'Limitations'],
      primaryRating: { name: 'Rating', scale: [1, 2, 3, 4, 5, 6], acceptThreshold: 4 },
      subscores: [
        { key: 'soundness', scale: [1, 2, 3, 4] },
        { key: 'presentation', scale: [1, 2, 3, 4] },
        { key: 'contribution', scale: [1, 2, 3, 4] }
      ],
      confidenceScale: [1, 2, 3, 4, 5]
    }
  };
  const dossier = ctx?.dossier || {
    title: 'Submitted Manuscript',
    dossierSha256: '0'.repeat(64),
    blocks: [{ anchor: '[SEC:1]', kind: 'section', title: 'Introduction', text: '' }],
    manuscriptSignals: {},
    metrics: { bodyWords: 4500, sectionCount: 5, bibEntryCount: 30 }
  };
  const tier0 = ctx?.tier0Report || null;
  const deai = ctx?.deaiReport || null;
  const signals = dossier.manuscriptSignals || {};
  const t0Findings = Array.isArray(tier0?.findings) ? tier0.findings : [];
  const subfield = String(venueSpec.subfield || 'ai-ml').toLowerCase();
  const mandatorySections = Array.isArray(venueSpec.hardGates?.mandatorySections)
    ? venueSpec.hardGates.mandatorySections.map((s) => String(s).toLowerCase())
    : [];

  const introAnchor = pickAnchor(dossier, /intro|motivation|overview/i, '[SEC:1]');
  const methodAnchor = pickAnchor(dossier, /method|approach|design|algorithm|model|architecture|formal|theory/i, introAnchor);
  const evalAnchor = pickAnchor(dossier, /eval|experiment|result|benchmark|empirical|study/i, pickAnchor(dossier, 'table', methodAnchor));
  const tableAnchor = pickAnchor(dossier, 'table', evalAnchor);
  const tier0Anchor = dossier.blocks?.some((b) => b.anchor === '[TIER0]') ? '[TIER0]' : introAnchor;

  const hasOverclaim = OVERCLAIM_RE.test(`${dossier.abstract || ''}\n${dossier.plainText?.slice(0, 4000) || ''}`);

  const dimensions = {};
  for (const dim of DIMENSIONS_10) {
    dimensions[dim] = 2;
  }

  const findings = [];
  const strengths = [];
  const questions = [];
  let fIdx = 1;

  const pushFinding = (severity, category, evidenceAnchor, summary, remediation) => {
    findings.push({
      id: `F${fIdx}`,
      severity,
      category,
      evidenceAnchor,
      summary,
      remediation,
      resolved: false
    });
    fIdx += 1;
  };

  // Baseline strengths grounded in real manuscript signals
  strengths.push(
    `Addresses a concrete problem framed in "${dossier.title}" with anchored structure across ${dossier.metrics?.sectionCount || 1} section(s) (${introAnchor}).`
  );
  if (signals.hasBaselines) {
    strengths.push(`Includes comparative baseline discussion anchored near ${evalAnchor}.`);
    dimensions.baseline_fairness = 2;
  }
  if (signals.hasAblations) {
    strengths.push(`Reports component ablation evidence (${evalAnchor}) that helps isolate mechanism impact.`);
    dimensions.evidence_grounding = 3;
  }
  if (signals.hasLimitations) {
    strengths.push('Explicitly acknowledges scope boundaries and limitations rather than omitting failure regimes.');
    dimensions.limitations_honesty = 3;
  }
  if (signals.hasCodeOrArtifact) {
    strengths.push('Signals reproducibility awareness via code or artifact availability.');
    dimensions.reproducibility = 3;
  }
  if (signals.hasErrorBars) {
    strengths.push('Provides variance, multi-seed, or statistical confidence reporting alongside headline metrics.');
    dimensions.statistical_validity = 3;
  }

  // Seat-differentiated deterministic technical audit
  const seatId = seat.id;

  if (seatId === 'methods-rigor') {
    if (signals.statInconsistencies > 0) {
      dimensions.statistical_validity = 0;
      dimensions.methodological_rigor = 1;
      pushFinding(
        'P0',
        'soundness',
        tier0Anchor,
        `Tier-0 statcheck detected ${signals.statInconsistencies} reported statistical inconsistency(ies) where test statistics do not match reported p-values.`,
        'Recompute all reported test statistics and p-values from raw evaluation logs and correct mismatched entries.'
      );
    }
    if (signals.codeLeakFindings > 0) {
      dimensions.methodological_rigor = 0;
      dimensions.evidence_grounding = 1;
      pushFinding(
        'P0',
        'reproducibility',
        tier0Anchor,
        `Static leakage audit flagged ${signals.codeLeakFindings} potential train/test or preprocessing split leakage pattern(s) invalidating headline measurements.`,
        'Fit all scalers, encoders, and selection steps strictly inside training folds and re-run evaluation.'
      );
    }
    if (!signals.hasErrorBars) {
      dimensions.statistical_validity = 1;
      pushFinding(
        'P1',
        'soundness',
        evalAnchor,
        `Quantitative results in ${evalAnchor} lack multi-seed variance, confidence intervals, or formal significance tests.`,
        'Add multi-seed mean +/- std error bars and paired statistical significance tests for primary benchmark tables.'
      );
    }
    if ((subfield.includes('theory') || venueSpec.id === 'popl') && !signals.hasProofs) {
      dimensions.methodological_rigor = 1;
      pushFinding(
        'P1',
        'soundness',
        methodAnchor,
        `Target venue ${venueSpec.name} expects explicit formal proofs or soundness derivations, but none were anchored in ${methodAnchor}.`,
        'Provide formal theorem statements, assumptions, and complete proof derivations in the main body or appendix.'
      );
    }
    if (findings.length === 0) {
      dimensions.methodological_rigor = 3;
      dimensions.statistical_validity = 3;
      pushFinding(
        'P2',
        'clarity',
        methodAnchor,
        `Clarify boundary assumptions linking formal notation in ${methodAnchor} to the empirical hyperparameters in ${evalAnchor}.`,
        'Add a brief assumptions summary box mapping theoretical symbols to experimental settings.'
      );
    }
    questions.push(`In ${methodAnchor}, which modeling assumptions remain invariant under distribution shift or finite-sample noise?`);
  } else if (seatId === 'empirical-skeptic') {
    if (signals.codeLeakFindings > 0) {
      dimensions.evidence_grounding = 0;
      dimensions.baseline_fairness = 1;
      pushFinding(
        'P0',
        'soundness',
        tier0Anchor,
        `Pre-split preprocessing or evaluation leakage flagged in ${tier0Anchor} compromises baseline fairness.`,
        'Eliminate all test-fold leakage and re-benchmark both proposed method and baselines under identical splits.'
      );
    }
    if (!signals.hasBaselines) {
      dimensions.baseline_fairness = 1;
      dimensions.evidence_grounding = 1;
      pushFinding(
        'P1',
        'baseline',
        evalAnchor,
        `Evaluation in ${evalAnchor} lacks clearly documented comparisons against strong recent baselines under matched compute budgets.`,
        'Add head-to-head comparisons against at least two recent strong baselines with matched hyperparameters and compute.'
      );
    }
    if (!signals.hasAblations) {
      dimensions.evidence_grounding = Math.min(dimensions.evidence_grounding, 1);
      pushFinding(
        'P1',
        'ablation',
        evalAnchor,
        `No controlled ablation study was detected in ${evalAnchor} to isolate individual component contributions.`,
        'Include an ablation table removing or replacing each core mechanism one factor at a time.'
      );
    }
    if (hasOverclaim) {
      dimensions.limitations_honesty = 1;
      pushFinding(
        'P1',
        'overclaim',
        introAnchor,
        `Claims in ${introAnchor} use universal or sweeping language that exceeds the tested experimental scope (highest-lift rejection trigger in OpenReview).`,
        'Scope headline claims strictly to the evaluated datasets, workloads, and resource regimes.'
      );
    }
    if (findings.length === 0) {
      dimensions.baseline_fairness = 3;
      pushFinding(
        'P2',
        'baseline',
        tableAnchor,
        `Report wall-clock training/inference cost alongside accuracy metrics in ${tableAnchor} to confirm compute parity.`,
        'Add a compute/latency column to the primary comparison table.'
      );
    }
    questions.push(`Were all baseline hyperparameters in ${evalAnchor} tuned with the same search budget as the proposed method?`);
  } else if (seatId === 'systems-artifact') {
    if (signals.codeLeakFindings > 0) {
      dimensions.reproducibility = 0;
      pushFinding(
        'P0',
        'reproducibility',
        tier0Anchor,
        `Attached code artifacts triggered ${signals.codeLeakFindings} split/preprocessing leakage alert(s) in ${tier0Anchor}.`,
        'Fix the data-pipeline isolation bug and attach deterministic split manifests.'
      );
    }
    if ((subfield.includes('system') || subfield.includes('db') || subfield.includes('security')) && !signals.hasRealWorkloads) {
      dimensions.evidence_grounding = 1;
      pushFinding(
        'P1',
        'baseline',
        evalAnchor,
        `Evaluation for ${venueSpec.name} in ${evalAnchor} does not clearly establish realistic production workloads, traces, or end-to-end hardware benchmarks.`,
        'Benchmark on realistic application workloads/traces and break down tail latency (p99), memory, or I/O overhead.'
      );
    }
    if (!signals.hasCodeOrArtifact) {
      const mandatoryAe = String(venueSpec.hardGates?.artifactEvaluation || '').toLowerCase() === 'mandatory';
      dimensions.reproducibility = mandatoryAe ? 1 : 2;
      pushFinding(
        mandatoryAe ? 'P1' : 'P2',
        'reproducibility',
        evalAnchor,
        `No anonymous replication package, artifact link, or full implementation specification was identified for ${venueSpec.name}.`,
        'Provide an anonymized replication repository or appendix specifying exact software versions, hardware, and scripts.'
      );
    }
    if (signals.tier0Blockers > 0 && findings.length === 0) {
      dimensions.reproducibility = 1;
      pushFinding(
        'P1',
        'reproducibility',
        tier0Anchor,
        `Tier-0 preflight reported ${signals.tier0Blockers} submission blocker(s) in ${tier0Anchor} that risk desk rejection.`,
        'Resolve every BLOCKER entry in Tier-0 preflight before submission.'
      );
    }
    questions.push(`What is the end-to-end memory, tail-latency, or deployment overhead when scaling beyond the setup in ${evalAnchor}?`);
  } else if (seatId === 'ethics-impact') {
    const blindingLeak = t0Findings.some((f) => f.family === 'blinding' && f.severity === 'BLOCKER');
    const datasetBan = t0Findings.some((f) => f.family === 'datasets' && f.severity === 'BLOCKER');
    if (blindingLeak || datasetBan) {
      dimensions.ethics_compliance = 0;
      pushFinding(
        'P0',
        'threat_model',
        tier0Anchor,
        `Tier-0 compliance audit flagged a hard blinding or retracted-dataset violation in ${tier0Anchor}.`,
        'Remove identifying metadata/URLs for double-blind review and replace any deprecated/retracted benchmark datasets.'
      );
    }
    if (subfield.includes('security') && !signals.hasThreatModel) {
      dimensions.methodological_rigor = 1;
      dimensions.ethics_compliance = 1;
      pushFinding(
        'P1',
        'threat_model',
        methodAnchor,
        `Security venue ${venueSpec.name} requires an explicit formal threat model defining adversary capabilities and out-of-scope attacks, missing in ${methodAnchor}.`,
        'Add a dedicated Threat Model subsection early in the paper specifying attacker goals, knowledge, and adaptive capabilities.'
      );
    }
    if (!signals.hasLimitations && (mandatorySections.includes('limitations') || subfield.includes('nlp') || subfield.includes('ai-ml'))) {
      dimensions.limitations_honesty = 1;
      pushFinding(
        'P1',
        'overclaim',
        evalAnchor,
        `${venueSpec.name} expects a concrete Limitations section, but no substantive limitations discussion was found.`,
        'Add a candid Limitations section documenting failure modes, compute/data constraints, and scope boundaries.'
      );
    }
    if (!signals.hasEthics && (mandatorySections.includes('ethics') || subfield.includes('security'))) {
      dimensions.ethics_compliance = Math.min(dimensions.ethics_compliance, 1);
      pushFinding(
        'P1',
        'threat_model',
        evalAnchor,
        `${venueSpec.name} enforces an explicit Ethics / Responsible Disclosure / Open Science assessment, not found in the draft.`,
        'Add an Ethics Considerations section addressing dual-use risks, disclosure/IRB status, and artifact safety.'
      );
    }
    if (findings.length === 0) {
      dimensions.ethics_compliance = 3;
      dimensions.limitations_honesty = 3;
    }
    questions.push(`What failure cases or adversarial misuse scenarios define the outer boundary of the claims in ${introAnchor}?`);
  } else if (seatId === 'domain-specialist') {
    if (!signals.hasBaselines) {
      dimensions.baseline_fairness = 1;
      dimensions.novelty_contribution = 1;
      pushFinding(
        'P1',
        'baseline',
        evalAnchor,
        `Insufficient head-to-head comparison against contemporary SOTA in ${evalAnchor} makes the exact technical delta difficult to verify.`,
        'Compare directly against the closest recent SOTA approaches and articulate the precise mechanistic difference.'
      );
    } else if ((dossier.metrics?.bibEntryCount || 0) > 0 && dossier.metrics.bibEntryCount < 15) {
      dimensions.novelty_contribution = 2;
      pushFinding(
        'P2',
        'storytelling',
        introAnchor,
        `Bibliography contains only ${dossier.metrics.bibEntryCount} references, risking perceived related-work omissions on a competitive ${venueSpec.name} track.`,
        'Expand related-work positioning against closely related recent works and explain subtle edge-case differences.'
      );
    } else {
      dimensions.novelty_contribution = 2;
      pushFinding(
        'P2',
        'clarity',
        methodAnchor,
        `Sharpen the explicit comparison between the core mechanism in ${methodAnchor} and closest concurrent approaches.`,
        'Add a structured feature/assumption comparison table contrasting this work against key prior methods.'
      );
    }
    questions.push(`How does the design in ${methodAnchor} behave on out-of-distribution or long-tail edge cases?`);
  } else if (seatId === 'adjacent-critic') {
    if (dossier.incompletePackage) {
      dimensions.presentation_clarity = 1;
      pushFinding(
        'P1',
        'storytelling',
        introAnchor,
        `Manuscript package is incomplete (${dossier.incompleteReasons.join(' ')}), hindering end-to-end narrative evaluation.`,
        'Provide a complete manuscript including Abstract, core methodology, and empirical/formal evaluation.'
      );
    } else if (deai && Number(deai.overallFlavorIndex || 0) >= 60) {
      dimensions.presentation_clarity = 2;
      pushFinding(
        'P2',
        'storytelling',
        introAnchor,
        `Prose stylometry exhibits elevated reviewer-fatigue markers (overallFlavorIndex=${deai.overallFlavorIndex} vs pre-2023 ${venueSpec.subfield} baseline).`,
        'Tighten generic rhetorical transitions and foreground concrete technical failure cases in Section 1.'
      );
    } else {
      dimensions.presentation_clarity = 3;
      dimensions.scope_venue_fit = 3;
      pushFinding(
        'P2',
        'storytelling',
        introAnchor,
        `Tighten the Section 1 contribution roadmap (${introAnchor}) with explicit forward section pointers for tired PC readers.`,
        'Map each claimed contribution directly to its proving section, table, or theorem.'
      );
    }
    questions.push(`Can the core takeaway in ${introAnchor} be summarized in one concrete before-vs-after failure case?`);
  } else {
    // senior-area-veteran (Champion-calibrated veteran)
    const severeIssues = signals.statInconsistencies > 0 || signals.codeLeakFindings > 0 || signals.tier0Blockers > 0;
    if (severeIssues) {
      dimensions.novelty_contribution = 2;
      dimensions.evidence_grounding = 1;
      pushFinding(
        'P1',
        'soundness',
        tier0Anchor,
        `Promising problem framing in ${introAnchor} is currently undermined by unresolved Tier-0 integrity/compliance blockers in ${tier0Anchor}.`,
        'Resolve all integrity, leakage, and compliance blockers so the scientific contribution can be defended at PC meeting.'
      );
    } else if (!signals.hasBaselines && !signals.hasProofs) {
      dimensions.evidence_grounding = 1;
      pushFinding(
        'P1',
        'storytelling',
        evalAnchor,
        `Without decisive comparative evidence or formal proof in ${evalAnchor}, this paper lacks the evidence needed for a PC Champion defense at ${venueSpec.name}.`,
        'Strengthen decisive validation to give a Champion reviewer an indisputable takeaway.'
      );
    } else {
      dimensions.novelty_contribution = 3;
      dimensions.scope_venue_fit = 3;
      dimensions.presentation_clarity = 3;
      strengths.push(`Clear conceptual focus well aligned with ${venueSpec.name} community expectations.`);
    }
    questions.push(`What single result in ${evalAnchor} best demonstrates why ${venueSpec.name} readers will remember this paper two years from now?`);
  }

  // Derive calibrated overallScore strictly compliant with Severity Score Cap
  const hasP0 = findings.some((f) => f.severity === 'P0');
  const hasP1 = findings.some((f) => f.severity === 'P1');
  const hasP2 = findings.some((f) => f.severity === 'P2');

  let overallScore;
  if (hasP0) {
    overallScore = -3;
  } else if (hasP1) {
    overallScore = findings.filter((f) => f.severity === 'P1').length >= 2 ? -2 : -1;
  } else if (hasP2) {
    overallScore = 1;
  } else {
    overallScore = seatId === 'senior-area-veteran' ? 3 : 2;
  }

  const confidence = Math.max(
    1,
    Math.min(5, Number(seat.baselineConfidence || 4) + (hasP0 ? 1 : 0))
  );

  const primaryRating = mapOverallToScaleValue(overallScore, venueSpec.reviewForm?.primaryRating);
  const subscores = {};
  for (const sub of venueSpec.reviewForm?.subscores || []) {
    const keyLower = String(sub.key || '').toLowerCase();
    let dimRef = dimensions.methodological_rigor;
    if (keyLower.includes('present') || keyLower.includes('clarit')) dimRef = dimensions.presentation_clarity;
    else if (keyLower.includes('contrib') || keyLower.includes('origin') || keyLower.includes('novel') || keyLower.includes('signif')) {
      dimRef = dimensions.novelty_contribution;
    } else if (keyLower.includes('repro') || keyLower.includes('verif')) dimRef = dimensions.reproducibility;
    else if (keyLower.includes('sound') || keyLower.includes('qual')) dimRef = dimensions.methodological_rigor;
    subscores[sub.key] = mapDimensionToSubscore(dimRef, sub.scale);
  }

  const sectionNames = Array.isArray(venueSpec.reviewForm?.sections) && venueSpec.reviewForm.sections.length > 0
    ? venueSpec.reviewForm.sections
    : ['Summary', 'Strengths', 'Weaknesses', 'Questions', 'Limitations'];

  const weaknessesList = findings.length > 0
    ? findings.map((f) => `[${f.severity}] (${f.evidenceAnchor}) ${f.summary}`)
    : [`Minor polish opportunity in ${evalAnchor}: tighten reporting of secondary sensitivity parameters.`];

  const sections = {};
  for (const secName of sectionNames) {
    const lower = secName.toLowerCase();
    if (lower.includes('summary')) {
      sections[secName] = `"${dossier.title}" is evaluated for ${venueSpec.name} from the ${seat.roleTitle} perspective (${introAnchor}, ${evalAnchor}).`;
    } else if (lower.includes('strength')) {
      sections[secName] = strengths;
    } else if (lower.includes('weakness') || lower.includes('concern')) {
      sections[secName] = weaknessesList;
    } else if (lower.includes('question')) {
      sections[secName] = questions;
    } else if (lower.includes('limitation') || lower.includes('ethic')) {
      sections[secName] = signals.hasLimitations
        ? `Limitations are addressed in the manuscript; verify edge-case scope against ${evalAnchor}.`
        : `Limitations and failure boundaries are under-specified relative to ${venueSpec.name} standards.`;
    } else {
      sections[secName] = `Evaluated against ${venueSpec.name} ${secName} rubric anchored at ${evalAnchor}.`;
    }
  }

  const topBlocking = findings.find((f) => f.severity === 'P0' || f.severity === 'P1');
  const flipIf = topBlocking
    ? `Would raise score if authors resolve ${topBlocking.id} (${topBlocking.evidenceAnchor}): ${topBlocking.remediation}`
    : `Would lower score if hidden leakage, baseline mismatch, or unverified assumptions emerge in ${evalAnchor}.`;

  return {
    schemaVersion: '1.0.0',
    seatId: seat.id,
    roleTitle: seat.roleTitle,
    round: ctx?.round || 'r1_blind',
    blindIsolated: (ctx?.round || 'r1_blind') === 'r1_blind',
    model: 'mock/deterministic',
    dossierSha256: dossier.dossierSha256 || '0'.repeat(64),
    venueNative: {
      venueId: venueSpec.id || 'generic-cs',
      primaryRating,
      subscores,
      confidence,
      sections
    },
    mathGateBallot: {
      overallScore,
      confidence,
      dimensions,
      findings,
      flipIf
    }
  };
}

function buildCalibratedMockResponse(mockContext, userPrompt) {
  const kind = mockContext?.kind || 'ballot';

  if (kind === 'cross_exam') {
    const seatId = mockContext.seat?.id || 'empirical-skeptic';
    const anchor = mockContext.targetAnchor || '[SEC:1]';
    const claim = mockContext.targetClaim || 'Verify claim-to-evidence alignment and multi-seed variance.';
    const targetSeq = mockContext.targetSeq;
    const targetQuote = mockContext.targetQuote;
    const directives = [];
    if (Number.isInteger(targetSeq) && typeof targetQuote === 'string' && targetQuote.length >= 8) {
      directives.push(`<<ROOM:QUOTE seq=${targetSeq} text="${targetQuote.replace(/"/g, "'")}">>`);
    }
    directives.push(`<<ROOM:CHALLENGE anchor="${anchor}" summary="${claim.slice(0, 120).replace(/"/g, "'")}">>`);
    return `${directives.join('\n')}\nStance (${seatId}): Holding concern at ${anchor} — ${claim}`;
  }

  if (kind === 'rescore' && mockContext?.r1Ballot) {
    const cloned = JSON.parse(JSON.stringify(mockContext.r1Ballot));
    cloned.round = 'r3_rescore';
    cloned.blindIsolated = true;
    if (mockContext.resolveFindingId && Array.isArray(cloned.mathGateBallot?.findings)) {
      const target = cloned.mathGateBallot.findings.find((f) => f.id === mockContext.resolveFindingId);
      if (target) {
        target.resolved = true;
        const stillHasP0 = cloned.mathGateBallot.findings.some((f) => !f.resolved && f.severity === 'P0');
        const stillHasP1 = cloned.mathGateBallot.findings.some((f) => !f.resolved && f.severity === 'P1');
        if (!stillHasP0 && !stillHasP1 && cloned.mathGateBallot.overallScore < 1) {
          cloned.mathGateBallot.overallScore = 1;
          cloned.flipReason = mockContext.flipReason || `Verified evidence resolving ${target.id} at ${target.evidenceAnchor}.`;
        }
      }
    }
    return JSON.stringify(cloned);
  }

  if (kind === 'ac_meta') {
    const gate = mockContext.mathGate || {};
    return JSON.stringify({
      proposedVerdict: gate.verdict || 'MAJOR_REVISION',
      summary: `Deterministic Area Chair synthesis bound to math-gate verdict ${gate.verdict || 'MAJOR_REVISION'} (${gate.venueNativeDecision || 'Borderline'}).`,
      disagreementResolution: gate.arbitrationTriggered
        ? `Panel exhibited spread ${gate.scoreSpread} >= 4; resolved strictly using confidence-weighted mean (${gate.meanEffectiveScore}) and anchored defect rules.`
        : `Panel reached coherent alignment with confidence-weighted mean ${gate.meanEffectiveScore ?? 0}.`,
      decisiveWeaknesses: Array.isArray(gate.blockReasons) ? gate.blockReasons : [],
      whatWouldFlipDecision: ['Resolve all anchored P0/P1 findings and ensure global dimension floor D_min >= 1.']
    });
  }

  if (kind === 'rebuttal') {
    return JSON.stringify({
      summary: 'Deterministic rebuttal stress-test evaluated against sealed reviewer concerns.',
      directness: 0.75,
      evidenceGrounding: 0.7,
      toneCalibration: 0.85,
      scopeHonesty: 0.8
    });
  }

  if (!mockContext && typeof userPrompt === 'string' && userPrompt.includes('AREA CHAIR')) {
    return JSON.stringify({
      proposedVerdict: 'MAJOR_REVISION',
      summary: 'Deterministic offline AC synthesis.',
      disagreementResolution: 'Evaluated under binding mathematical gate invariants.',
      decisiveWeaknesses: [],
      whatWouldFlipDecision: []
    });
  }

  return JSON.stringify(buildCalibratedMockBallot(mockContext || {}));
}

function validateHttpBaseUrl(rawUrl, fieldName = 'baseUrl', secretsToRedact = []) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    const err = new Error(`Missing required ${fieldName}.`);
    err.code = 'INVALID_BASE_URL';
    err.exitCode = 2;
    throw err;
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl.trim());
  } catch {
    const err = new Error(`Invalid ${fieldName}: must be a valid http:// or https:// URL.`);
    err.code = 'INVALID_BASE_URL';
    err.exitCode = 2;
    throw err;
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    const safeProto = scrubProviderSecrets(parsedUrl.protocol, secretsToRedact);
    const err = new Error(`Forbidden ${fieldName} protocol "${safeProto}": only http:// and https:// are allowed.`);
    err.code = 'INVALID_BASE_URL';
    err.exitCode = 2;
    throw err;
  }
  if (parsedUrl.username || parsedUrl.password) {
    const err = new Error(`Forbidden credentials embedded in ${fieldName}. Pass apiKey separately.`);
    err.code = 'INVALID_BASE_URL';
    err.exitCode = 2;
    throw err;
  }
  return parsedUrl.toString().replace(/\/+$/, '');
}

function isLoopbackUrl(validUrl) {
  try {
    const host = new URL(validUrl).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function resolveOpenAiChatEndpoint(rawBaseUrl, secretsToRedact = []) {
  const clean = validateHttpBaseUrl(rawBaseUrl, 'baseUrl', secretsToRedact);
  if (/\/chat\/completions$/i.test(clean)) return clean;
  return `${clean}/chat/completions`;
}

function resolveProviderConfigOverride(provider, apiConfig) {
  if (!apiConfig || typeof apiConfig !== 'object' || Array.isArray(apiConfig)) {
    return { baseUrl: null, apiKey: null, customCliPaths: null };
  }
  const perProvider = apiConfig.providers
    && typeof apiConfig.providers === 'object'
    && Object.prototype.hasOwnProperty.call(apiConfig.providers, provider)
    && apiConfig.providers[provider]
    && typeof apiConfig.providers[provider] === 'object'
    ? apiConfig.providers[provider]
    : null;

  const baseUrl = typeof perProvider?.baseUrl === 'string' && perProvider.baseUrl.trim()
    ? perProvider.baseUrl.trim()
    : (typeof apiConfig.baseUrl === 'string' && apiConfig.baseUrl.trim() ? apiConfig.baseUrl.trim() : null);

  const apiKey = typeof perProvider?.apiKey === 'string' && perProvider.apiKey.trim()
    ? perProvider.apiKey.trim()
    : (typeof apiConfig.apiKey === 'string' && apiConfig.apiKey.trim() ? apiConfig.apiKey.trim() : null);

  const customCliPaths = apiConfig.customCliPaths && typeof apiConfig.customCliPaths === 'object' && !Array.isArray(apiConfig.customCliPaths)
    ? apiConfig.customCliPaths
    : null;

  return { baseUrl, apiKey, customCliPaths };
}

function getRequiredApiKey(provider, apiConfig = null, { allowEmpty = false } = {}) {
  const override = resolveProviderConfigOverride(provider, apiConfig);
  if (override.apiKey) {
    return override.apiKey;
  }
  const envName = Object.prototype.hasOwnProperty.call(ENV_KEY_MAP, provider) ? ENV_KEY_MAP[provider] : null;
  if (!envName) return null;
  const val = process.env[envName];
  if (!val || !val.trim()) {
    if (allowEmpty) return null;
    const err = new Error(`Missing required environment variable ${envName} for provider "${provider}".`);
    err.code = 'MISSING_API_KEY';
    err.exitCode = 2;
    throw err;
  }
  return val.trim();
}

async function fetchJsonStrict(url, init, timeoutMs, secretsToRedact = []) {
  let res;
  try {
    res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(Math.max(1000, Number(timeoutMs) || 45_000))
    });
  } catch (err) {
    const safeMsg = scrubProviderSecrets(err?.message || 'Network request failed', secretsToRedact);
    const wrapped = new Error(`Provider network error: ${safeMsg}`);
    wrapped.code = 'PROVIDER_NETWORK_ERROR';
    throw wrapped;
  }

  const rawBody = await res.text();
  if (!res.ok) {
    const safeBody = scrubProviderSecrets(rawBody.slice(0, 400), secretsToRedact);
    const err = new Error(`Provider HTTP ${res.status}: ${safeBody}`);
    err.code = 'PROVIDER_HTTP_ERROR';
    err.httpStatus = res.status;
    throw err;
  }

  try {
    return JSON.parse(rawBody, prototypeSafeReviver);
  } catch {
    const err = new Error('Provider returned non-JSON HTTP response envelope.');
    err.code = 'PROVIDER_BAD_RESPONSE';
    throw err;
  }
}

export async function callProvider({
  model = 'mock/deterministic',
  system = '',
  prefix = '',
  user = '',
  maxTokens = 2048,
  temperature = 0.2,
  timeoutMs = undefined,
  mockContext = null,
  confirmNonConfidential = false,
  apiConfig = null
} = {}) {
  const started = Date.now();
  const parsed = parseModelSpec(model);
  const { provider, modelId, isFreeEndpoint } = parsed;
  const httpTimeoutMs = Number.isFinite(timeoutMs) ? Number(timeoutMs) : 45_000;
  const cliTimeoutMs = Number.isFinite(timeoutMs) ? Number(timeoutMs) : 120_000;

  // Privacy circuit breaker: block OpenRouter :free cloud endpoints unless explicitly confirmed non-confidential
  if (isFreeEndpoint && confirmNonConfidential !== true) {
    const err = new Error(
      `Refusing to send manuscript to non-confidential free cloud endpoint "${model}". ` +
      'Free cloud routers may retain or train on submitted double-blind manuscripts. ' +
      'Use mock/deterministic, local ollama/<model>, local cli/<runner>, a paid zero-retention API, or pass --confirm-non-confidential explicitly.'
    );
    err.code = 'PRIVACY_CONFIRM_REQUIRED';
    err.exitCode = 3;
    throw err;
  }

  const combinedUser = prefix && user ? `${prefix}\n\n${user}` : (prefix || user || '');

  if (provider === 'mock') {
    const text = buildCalibratedMockResponse(mockContext, combinedUser);
    const repaired = repairJsonLocally(text);
    const inputTokens = estimateTokens(`${system}\n${combinedUser}`);
    const outputTokens = estimateTokens(text);
    return {
      provider: 'mock',
      model: parsed.raw,
      text,
      parsedJson: repaired.ok ? repaired.data : null,
      jsonRepaired: repaired.repaired,
      repairsApplied: repaired.repairsApplied,
      usage: {
        inputTokens,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens
      },
      latencyMs: Date.now() - started
    };
  }

  const override = resolveProviderConfigOverride(provider, apiConfig);

  if (provider === 'cli') {
    const parts = String(modelId || '').trim().split(/[/:]/).filter(Boolean);
    const runnerId = (parts[0] || '').toLowerCase();
    const subModel = parts.length > 1 ? parts.slice(1).join('/') : undefined;
    const customBinary = override.customCliPaths
      && Object.prototype.hasOwnProperty.call(override.customCliPaths, runnerId)
      ? override.customCliPaths[runnerId]
      : undefined;

    const cliRes = await callLocalCli({
      runnerId,
      prompt: combinedUser,
      system,
      timeoutMs: cliTimeoutMs,
      customBinary,
      model: subModel,
    });
    const repaired = repairJsonLocally(cliRes.text);
    const inputTokens = estimateTokens(`${system}\n${combinedUser}`);
    const outputTokens = estimateTokens(cliRes.text);
    return {
      provider: 'cli',
      runnerId: cliRes.runnerId,
      executable: cliRes.executable,
      model: parsed.raw,
      text: cliRes.text,
      parsedJson: repaired.ok ? repaired.data : null,
      jsonRepaired: repaired.repaired,
      repairsApplied: repaired.repairsApplied,
      costUsd: 0,
      usage: {
        inputTokens,
        cachedInputTokens: 0,
        cacheWriteTokens: 0,
        outputTokens
      },
      latencyMs: cliRes.latencyMs
    };
  }

  const secretBag = [];
  if (override.apiKey) secretBag.push(override.apiKey);

  let text = '';
  let usage = { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };

  if (provider === 'ollama') {
    const rawBase = override.baseUrl || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
    const baseUrl = validateHttpBaseUrl(rawBase, 'ollama baseUrl', secretBag);
    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: combinedUser });
    const data = await fetchJsonStrict(
      `${baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelId,
          stream: false,
          messages,
          options: { temperature, num_predict: maxTokens }
        })
      },
      httpTimeoutMs,
      secretBag
    );
    text = String(data?.message?.content || '');
    usage = {
      inputTokens: Number(data?.prompt_eval_count || estimateTokens(`${system}\n${combinedUser}`)),
      cachedInputTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: Number(data?.eval_count || estimateTokens(text))
    };
  } else if (provider === 'anthropic') {
    const apiKey = getRequiredApiKey('anthropic', apiConfig);
    if (apiKey) secretBag.push(apiKey);
    const baseUrl = validateHttpBaseUrl(override.baseUrl || API_PRESETS.anthropic.baseUrl, 'baseUrl', secretBag);
    const endpoint = /\/messages$/i.test(baseUrl)
      ? baseUrl
      : (/\/v1$/i.test(baseUrl) ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`);

    const systemBlocks = system
      ? [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }]
      : undefined;
    const userBlocks = [];
    if (prefix) {
      userBlocks.push({ type: 'text', text: prefix, cache_control: { type: 'ephemeral' } });
    }
    if (user || !prefix) {
      userBlocks.push({ type: 'text', text: user || combinedUser });
    }
    const data = await fetchJsonStrict(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: modelId,
          max_tokens: maxTokens,
          temperature,
          system: systemBlocks,
          messages: [{ role: 'user', content: userBlocks }]
        })
      },
      httpTimeoutMs,
      secretBag
    );
    text = Array.isArray(data?.content)
      ? data.content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n')
      : '';
    const u = data?.usage || {};
    const cacheRead = Number(u.cache_read_input_tokens || 0);
    const cacheCreate = Number(u.cache_creation_input_tokens || 0);
    const baseInput = Number(u.input_tokens || 0);
    usage = {
      inputTokens: baseInput + cacheRead + cacheCreate,
      cachedInputTokens: cacheRead,
      cacheWriteTokens: cacheCreate,
      outputTokens: Number(u.output_tokens || estimateTokens(text))
    };
  } else if (OPENAI_COMPAT_PROVIDERS.has(provider)) {
    const preset = Object.prototype.hasOwnProperty.call(API_PRESETS, provider) ? API_PRESETS[provider] : null;
    const rawBaseUrl = override.baseUrl || preset?.baseUrl || '';
    const endpoint = resolveOpenAiChatEndpoint(rawBaseUrl, secretBag);
    const allowKeylessLocalCustom = provider === 'custom' && isLoopbackUrl(endpoint);
    const apiKey = getRequiredApiKey(provider, apiConfig, { allowEmpty: allowKeylessLocalCustom });
    if (apiKey) secretBag.push(apiKey);

    const headers = {
      'Content-Type': 'application/json'
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://github.com/KennyMcSimpson/AreaChair';
      headers['X-Title'] = 'AreaChair';
    }

    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: combinedUser });

    const data = await fetchJsonStrict(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelId,
          messages,
          max_tokens: maxTokens,
          temperature
        })
      },
      httpTimeoutMs,
      secretBag
    );

    text = String(data?.choices?.[0]?.message?.content || '');
    const u = data?.usage || {};
    const cached = Number(
      u.prompt_tokens_details?.cached_tokens ??
      u.prompt_cache_hit_tokens ??
      0
    );
    usage = {
      inputTokens: Number(u.prompt_tokens || estimateTokens(`${system}\n${combinedUser}`)),
      cachedInputTokens: cached,
      cacheWriteTokens: 0,
      outputTokens: Number(u.completion_tokens || estimateTokens(text))
    };
  } else if (provider === 'gemini') {
    const apiKey = getRequiredApiKey('gemini', apiConfig);
    if (apiKey) secretBag.push(apiKey);
    const baseUrl = validateHttpBaseUrl(override.baseUrl || API_PRESETS.gemini.baseUrl, 'baseUrl', secretBag);
    const url = `${baseUrl}/models/${encodeURIComponent(modelId)}:generateContent`;
    const body = {
      contents: [{ role: 'user', parts: [{ text: combinedUser }] }],
      generationConfig: { temperature, maxOutputTokens: maxTokens }
    };
    if (system) {
      body.systemInstruction = { parts: [{ text: system }] };
    }
    const data = await fetchJsonStrict(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify(body)
      },
      httpTimeoutMs,
      secretBag
    );
    const parts = data?.candidates?.[0]?.content?.parts || [];
    text = parts.map((p) => p?.text || '').join('\n');
    const um = data?.usageMetadata || {};
    usage = {
      inputTokens: Number(um.promptTokenCount || estimateTokens(`${system}\n${combinedUser}`)),
      cachedInputTokens: Number(um.cachedContentTokenCount || 0),
      cacheWriteTokens: 0,
      outputTokens: Number(um.candidatesTokenCount || estimateTokens(text))
    };
  } else {
    const err = new Error(`Unsupported model provider "${provider}" in "${model}".`);
    err.code = 'UNSUPPORTED_PROVIDER';
    err.exitCode = 2;
    throw err;
  }

  const repaired = repairJsonLocally(text);
  return {
    provider,
    model: parsed.raw,
    text,
    parsedJson: repaired.ok ? repaired.data : null,
    jsonRepaired: repaired.repaired,
    repairsApplied: repaired.repairsApplied,
    usage,
    latencyMs: Date.now() - started
  };
}
