const SECRET_PATTERNS = [
  // 1. Private PEM blocks
  {
    name: 'PRIVATE_KEY',
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: '[REDACTED:PRIVATE_KEY]',
  },
  // 2. Anthropic API keys
  {
    name: 'ANTHROPIC_KEY',
    re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
    replace: '[REDACTED:ANTHROPIC_KEY]',
  },
  // 3. OpenRouter API keys
  {
    name: 'OPENROUTER_KEY',
    re: /\bsk-or-v1-[A-Za-z0-9]{20,}\b/g,
    replace: '[REDACTED:OPENROUTER_KEY]',
  },
  // 4. OpenAI project/service/admin keys
  {
    name: 'OPENAI_KEY',
    re: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}\b/g,
    replace: '[REDACTED:OPENAI_KEY]',
  },
  // 5. Generic sk- API keys (OpenAI legacy / DeepSeek / compatible gateways)
  {
    name: 'API_KEY',
    re: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
    replace: '[REDACTED:API_KEY]',
  },
  // 6. Google / Gemini API keys
  {
    name: 'GOOGLE_API_KEY',
    re: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    replace: '[REDACTED:GOOGLE_API_KEY]',
  },
  // 7. Google OAuth client secrets
  {
    name: 'GOOGLE_OAUTH_SECRET',
    re: /\bGOCSPX-[A-Za-z0-9_-]{16,}\b/g,
    replace: '[REDACTED:GOOGLE_OAUTH_SECRET]',
  },
  // 8. GitHub fine-grained personal access tokens
  {
    name: 'GITHUB_PAT',
    re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    replace: '[REDACTED:GITHUB_PAT]',
  },
  // 9. GitHub classic / OAuth / app tokens
  {
    name: 'GITHUB_TOKEN',
    re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
    replace: '[REDACTED:GITHUB_TOKEN]',
  },
  // 10. AWS Access Key IDs
  {
    name: 'AWS_ACCESS_KEY',
    re: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g,
    replace: '[REDACTED:AWS_ACCESS_KEY]',
  },
  // 11. AWS Secret Access Key assignments
  {
    name: 'AWS_SECRET_KEY',
    re: /(\baws_secret_access_key\s*[:=]\s*['"]?)[A-Za-z0-9/+=]{30,}(['"]?)/gi,
    replace: '$1[REDACTED:AWS_SECRET_KEY]$2',
  },
  // 12. Slack bot/user/app tokens
  {
    name: 'SLACK_TOKEN',
    re: /\bx(?:ox[baprs]|app)-[0-9A-Za-z-]{10,}\b/g,
    replace: '[REDACTED:SLACK_TOKEN]',
  },
  // 13. Slack webhooks
  {
    name: 'SLACK_WEBHOOK',
    re: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/g,
    replace: '[REDACTED:SLACK_WEBHOOK]',
  },
  // 14. Discord webhooks
  {
    name: 'DISCORD_WEBHOOK',
    re: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/[0-9]+\/[A-Za-z0-9_-]+/g,
    replace: '[REDACTED:DISCORD_WEBHOOK]',
  },
  // 15. HuggingFace tokens
  {
    name: 'HF_TOKEN',
    re: /\bhf_[A-Za-z0-9]{20,}\b/g,
    replace: '[REDACTED:HF_TOKEN]',
  },
  // 16. Stripe live/test secret & restricted keys
  {
    name: 'STRIPE_KEY',
    re: /\b[rs]k_(?:live|test)_[0-9A-Za-z]{16,}\b/g,
    replace: '[REDACTED:STRIPE_KEY]',
  },
  // 17. SendGrid API keys
  {
    name: 'SENDGRID_KEY',
    re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g,
    replace: '[REDACTED:SENDGRID_KEY]',
  },
  // 18. npm & PyPI tokens
  {
    name: 'PACKAGE_TOKEN',
    re: /\b(?:npm_[A-Za-z0-9]{20,}|pypi-[A-Za-z0-9_-]{20,})\b/g,
    replace: '[REDACTED:PACKAGE_TOKEN]',
  },
  // 19. Groq / xAI / Perplexity / Replicate keys
  {
    name: 'LLM_PROVIDER_KEY',
    re: /\b(?:gsk_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9]{20,}|pplx-[A-Za-z0-9]{20,}|r8_[A-Za-z0-9]{20,})\b/g,
    replace: '[REDACTED:LLM_PROVIDER_KEY]',
  },
  // 20. JWT tokens
  {
    name: 'JWT',
    re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replace: '[REDACTED:JWT]',
  },
  // 21. Authorization header Bearer / Basic / Token credentials
  {
    name: 'AUTH_HEADER',
    re: /(\bAuthorization\s*:\s*(?:Bearer|Basic|Token)\s+)(?!\[REDACTED:)[^\s'",;\r\n]{6,}/gi,
    replace: '$1[REDACTED:AUTH_TOKEN]',
  },
  // 22. Standalone Bearer tokens
  {
    name: 'BEARER_TOKEN',
    re: /(\bBearer\s+)(?!\[REDACTED:)[A-Za-z0-9._~+/-]{16,}=*/g,
    replace: '$1[REDACTED:BEARER_TOKEN]',
  },
  // 23. Database & broker connection URLs with credentials
  {
    name: 'DB_URL',
    re: /\b((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|amqps|mssql|sqlserver):\/\/)([^:\s/@]+):([^@\s/]+)@/gi,
    replace: '$1$2:[REDACTED:DB_PASSWORD]@',
  },
  // 24. HTTP(S) basic auth URLs
  {
    name: 'HTTP_BASIC_AUTH',
    re: /\b(https?:\/\/)([^:\s/@]+):([^@\s/]+)@/gi,
    replace: '$1$2:[REDACTED:URL_PASSWORD]@',
  },
  // 25. Azure storage AccountKey
  {
    name: 'AZURE_KEY',
    re: /(\bAccountKey=)(?!\[REDACTED:)[^;\s'"]{16,}/gi,
    replace: '$1[REDACTED:AZURE_KEY]',
  },
  // 26. Named secret environment variable or config assignments
  {
    name: 'ENV_SECRET',
    re: /(\b(?:OPENAI|ANTHROPIC|GEMINI|GOOGLE|DEEPSEEK|OPENROUTER|GITHUB|HF|HUGGINGFACE|AWS|AZURE|STRIPE|SLACK|DATABASE|DB|JWT|SESSION|AUTH|CLIENT|API|PRIVATE|SECRET|ACCESS)_[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|CREDENTIAL|AUTH)\s*[:=]\s*['"]?)(?!\[REDACTED:)([^\s'"\r\n]{6,})(['"]?)/gi,
    replace: '$1[REDACTED:ENV_SECRET]$3',
  },
  // 27. Generic key/password/secret assignment patterns
  {
    name: 'GENERIC_SECRET',
    re: /(\b(?:api_?key|client_?secret|access_?token|refresh_?token|private_?key|secret_?key|db_?password)\s*[:=]\s*['"])(?!\[REDACTED:)([^'"\r\n]{8,})(['"])/gi,
    replace: '$1[REDACTED:SECRET]$3',
  },
];

const SENSITIVE_OBJECT_KEY_RE = /^(?:api_?key|secret|secret_?key|password|passwd|pwd|private_?key|client_?secret|access_?token|refresh_?token|auth_?token|bearer_?token|authorization|connection_?string|openai_?api_?key|anthropic_?api_?key|gemini_?api_?key|deepseek_?api_?key|openrouter_?api_?key)$/i;

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Redacts 25+ categories of credentials, tokens, private keys, and connection passwords
 * from text using linear-time patterns.
 */
export function redactSecrets(text) {
  if (typeof text !== 'string') {
    return text === null || text === undefined ? '' : String(text);
  }
  if (text.length === 0) return text;

  let out = text;
  for (const { re, replace } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, replace);
  }
  return out;
}

/**
 * Returns a deep, pure, prototype-safe redacted clone of any value.
 * Never mutates the input object; breaks circular references safely.
 */
export function redactObject(obj) {
  const ancestors = new WeakSet();

  function cloneValue(val) {
    if (val === null || val === undefined) return val;
    const t = typeof val;
    if (t === 'string') return redactSecrets(val);
    if (t === 'number' || t === 'boolean') return val;
    if (t === 'bigint') return val.toString();
    if (t === 'symbol' || t === 'function') return undefined;

    if (val instanceof Date) {
      return new Date(val.getTime());
    }
    if (val instanceof RegExp) {
      return new RegExp(val.source, val.flags);
    }
    if (Buffer.isBuffer(val)) {
      return redactSecrets(val.toString('utf8'));
    }
    if (val instanceof Error) {
      return {
        name: redactSecrets(val.name),
        message: redactSecrets(val.message),
        ...(val.code !== undefined ? { code: String(val.code) } : {}),
      };
    }

    if (ancestors.has(val)) {
      return '[Circular]';
    }

    ancestors.add(val);
    try {
      if (Array.isArray(val)) {
        const arr = [];
        for (let i = 0; i < val.length; i += 1) {
          arr.push(cloneValue(val[i]));
        }
        return arr;
      }

      if (val instanceof Map) {
        const outObj = {};
        for (const [k, v] of val.entries()) {
          const keyStr = String(k);
          if (FORBIDDEN_PROTO_KEYS.has(keyStr)) continue;
          const nextVal = SENSITIVE_OBJECT_KEY_RE.test(keyStr) && typeof v === 'string' && v.length > 0 && !v.startsWith('[REDACTED:')
            ? '[REDACTED:SECRET_FIELD]'
            : cloneValue(v);
          Object.defineProperty(outObj, keyStr, {
            value: nextVal,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        return outObj;
      }

      if (val instanceof Set) {
        const arr = [];
        for (const item of val.values()) {
          arr.push(cloneValue(item));
        }
        return arr;
      }

      const outObj = {};
      const keys = Object.keys(val);
      for (const key of keys) {
        if (FORBIDDEN_PROTO_KEYS.has(key)) continue;
        const raw = val[key];
        const nextVal = SENSITIVE_OBJECT_KEY_RE.test(key) && typeof raw === 'string' && raw.length > 0 && !raw.startsWith('[REDACTED:')
          ? '[REDACTED:SECRET_FIELD]'
          : cloneValue(raw);
        if (nextVal === undefined) continue;
        Object.defineProperty(outObj, key, {
          value: nextVal,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return outObj;
    } finally {
      ancestors.delete(val);
    }
  }

  return cloneValue(obj);
}
