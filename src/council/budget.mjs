export const MODEL_PRICING_USD_PER_1M = Object.freeze({
  'mock/deterministic': Object.freeze({ input: 0, cachedInput: 0, cacheWrite: 0, output: 0, supportsCache: false, isLocal: true }),
  'ollama/*': Object.freeze({ input: 0, cachedInput: 0, cacheWrite: 0, output: 0, supportsCache: false, isLocal: true }),
  'cli/*': Object.freeze({ input: 0, cachedInput: 0, cacheWrite: 0, output: 0, supportsCache: false, isLocal: true }),

  'openai/gpt-4o': Object.freeze({ input: 2.5, cachedInput: 1.25, cacheWrite: 2.5, output: 10.0, supportsCache: true, isLocal: false }),
  'openai/gpt-4o-mini': Object.freeze({ input: 0.15, cachedInput: 0.075, cacheWrite: 0.15, output: 0.6, supportsCache: true, isLocal: false }),
  'openai/gpt-4.1': Object.freeze({ input: 2.0, cachedInput: 0.5, cacheWrite: 2.0, output: 8.0, supportsCache: true, isLocal: false }),
  'openai/gpt-4.1-mini': Object.freeze({ input: 0.4, cachedInput: 0.1, cacheWrite: 0.4, output: 1.6, supportsCache: true, isLocal: false }),
  'openai/gpt-4.1-nano': Object.freeze({ input: 0.1, cachedInput: 0.025, cacheWrite: 0.1, output: 0.4, supportsCache: true, isLocal: false }),
  'openai/o3-mini': Object.freeze({ input: 1.1, cachedInput: 0.55, cacheWrite: 1.1, output: 4.4, supportsCache: true, isLocal: false }),
  'openai/o4-mini': Object.freeze({ input: 1.1, cachedInput: 0.275, cacheWrite: 1.1, output: 4.4, supportsCache: true, isLocal: false }),
  'openai/gpt-5': Object.freeze({ input: 1.25, cachedInput: 0.125, cacheWrite: 1.25, output: 10.0, supportsCache: true, isLocal: false }),
  'openai/gpt-5-mini': Object.freeze({ input: 0.25, cachedInput: 0.025, cacheWrite: 0.25, output: 2.0, supportsCache: true, isLocal: false }),
  'openai/*': Object.freeze({ input: 2.0, cachedInput: 0.5, cacheWrite: 2.0, output: 8.0, supportsCache: true, isLocal: false }),

  'anthropic/claude-sonnet-4.6': Object.freeze({ input: 3.0, cachedInput: 0.3, cacheWrite: 3.75, output: 15.0, supportsCache: true, isLocal: false }),
  'anthropic/claude-sonnet-4-5': Object.freeze({ input: 3.0, cachedInput: 0.3, cacheWrite: 3.75, output: 15.0, supportsCache: true, isLocal: false }),
  'anthropic/claude-3-7-sonnet': Object.freeze({ input: 3.0, cachedInput: 0.3, cacheWrite: 3.75, output: 15.0, supportsCache: true, isLocal: false }),
  'anthropic/claude-3-5-sonnet': Object.freeze({ input: 3.0, cachedInput: 0.3, cacheWrite: 3.75, output: 15.0, supportsCache: true, isLocal: false }),
  'anthropic/claude-haiku-4-5': Object.freeze({ input: 0.8, cachedInput: 0.08, cacheWrite: 1.0, output: 4.0, supportsCache: true, isLocal: false }),
  'anthropic/claude-3-5-haiku': Object.freeze({ input: 0.8, cachedInput: 0.08, cacheWrite: 1.0, output: 4.0, supportsCache: true, isLocal: false }),
  'anthropic/claude-opus-4': Object.freeze({ input: 15.0, cachedInput: 1.5, cacheWrite: 18.75, output: 75.0, supportsCache: true, isLocal: false }),
  'anthropic/claude-opus-4-6': Object.freeze({ input: 15.0, cachedInput: 1.5, cacheWrite: 18.75, output: 75.0, supportsCache: true, isLocal: false }),
  'anthropic/*': Object.freeze({ input: 3.0, cachedInput: 0.3, cacheWrite: 3.75, output: 15.0, supportsCache: true, isLocal: false }),

  'gemini/gemini-2.5-pro': Object.freeze({ input: 1.25, cachedInput: 0.3125, cacheWrite: 1.25, output: 10.0, supportsCache: true, isLocal: false }),
  'gemini/gemini-2.5-flash': Object.freeze({ input: 0.15, cachedInput: 0.0375, cacheWrite: 0.15, output: 0.6, supportsCache: true, isLocal: false }),
  'gemini/gemini-2.0-flash': Object.freeze({ input: 0.1, cachedInput: 0.025, cacheWrite: 0.1, output: 0.4, supportsCache: true, isLocal: false }),
  'gemini/gemini-1.5-pro': Object.freeze({ input: 1.25, cachedInput: 0.3125, cacheWrite: 1.25, output: 5.0, supportsCache: true, isLocal: false }),
  'gemini/*': Object.freeze({ input: 0.3, cachedInput: 0.075, cacheWrite: 0.3, output: 1.2, supportsCache: true, isLocal: false }),

  'deepseek/deepseek-chat': Object.freeze({ input: 0.27, cachedInput: 0.07, cacheWrite: 0.27, output: 1.1, supportsCache: true, isLocal: false }),
  'deepseek/deepseek-reasoner': Object.freeze({ input: 0.55, cachedInput: 0.14, cacheWrite: 0.55, output: 2.19, supportsCache: true, isLocal: false }),
  'deepseek/*': Object.freeze({ input: 0.27, cachedInput: 0.07, cacheWrite: 0.27, output: 1.1, supportsCache: true, isLocal: false }),

  'qwen/qwen-max': Object.freeze({ input: 1.6, cachedInput: 0.4, cacheWrite: 1.6, output: 6.4, supportsCache: true, isLocal: false }),
  'qwen/qwen-plus': Object.freeze({ input: 0.4, cachedInput: 0.1, cacheWrite: 0.4, output: 1.2, supportsCache: true, isLocal: false }),
  'qwen/qwen-turbo': Object.freeze({ input: 0.05, cachedInput: 0.0125, cacheWrite: 0.05, output: 0.2, supportsCache: true, isLocal: false }),
  'qwen/qwq-plus': Object.freeze({ input: 0.4, cachedInput: 0.1, cacheWrite: 0.4, output: 1.2, supportsCache: true, isLocal: false }),
  'qwen/*': Object.freeze({ input: 0.4, cachedInput: 0.1, cacheWrite: 0.4, output: 1.2, supportsCache: true, isLocal: false }),

  'kimi/kimi-k2-0711-preview': Object.freeze({ input: 0.6, cachedInput: 0.15, cacheWrite: 0.6, output: 2.5, supportsCache: true, isLocal: false }),
  'kimi/moonshot-v1-32k': Object.freeze({ input: 1.65, cachedInput: 0.41, cacheWrite: 1.65, output: 1.65, supportsCache: true, isLocal: false }),
  'kimi/moonshot-v1-128k': Object.freeze({ input: 4.1, cachedInput: 1.0, cacheWrite: 4.1, output: 4.1, supportsCache: true, isLocal: false }),
  'kimi/*': Object.freeze({ input: 0.6, cachedInput: 0.15, cacheWrite: 0.6, output: 2.5, supportsCache: true, isLocal: false }),

  'zhipu/glm-4-plus': Object.freeze({ input: 0.7, cachedInput: 0.175, cacheWrite: 0.7, output: 0.7, supportsCache: true, isLocal: false }),
  'zhipu/glm-4.5': Object.freeze({ input: 0.6, cachedInput: 0.15, cacheWrite: 0.6, output: 2.2, supportsCache: true, isLocal: false }),
  'zhipu/glm-4-air': Object.freeze({ input: 0.07, cachedInput: 0.0175, cacheWrite: 0.07, output: 0.07, supportsCache: true, isLocal: false }),
  'zhipu/*': Object.freeze({ input: 0.6, cachedInput: 0.15, cacheWrite: 0.6, output: 1.5, supportsCache: true, isLocal: false }),

  'minimax/minimax-m1': Object.freeze({ input: 0.4, cachedInput: 0.4, cacheWrite: 0.4, output: 2.2, supportsCache: false, isLocal: false }),
  'minimax/minimax-text-01': Object.freeze({ input: 0.2, cachedInput: 0.2, cacheWrite: 0.2, output: 1.1, supportsCache: false, isLocal: false }),
  'minimax/*': Object.freeze({ input: 0.3, cachedInput: 0.3, cacheWrite: 0.3, output: 1.6, supportsCache: false, isLocal: false }),

  'doubao/doubao-1-5-pro-32k-250115': Object.freeze({ input: 0.11, cachedInput: 0.03, cacheWrite: 0.11, output: 0.28, supportsCache: true, isLocal: false }),
  'doubao/doubao-seed-1-6-250615': Object.freeze({ input: 0.15, cachedInput: 0.04, cacheWrite: 0.15, output: 0.6, supportsCache: true, isLocal: false }),
  'doubao/*': Object.freeze({ input: 0.15, cachedInput: 0.04, cacheWrite: 0.15, output: 0.6, supportsCache: true, isLocal: false }),

  'siliconflow/deepseek-ai/deepseek-v3': Object.freeze({ input: 0.28, cachedInput: 0.28, cacheWrite: 0.28, output: 1.12, supportsCache: false, isLocal: false }),
  'siliconflow/deepseek-ai/deepseek-r1': Object.freeze({ input: 0.56, cachedInput: 0.56, cacheWrite: 0.56, output: 2.24, supportsCache: false, isLocal: false }),
  'siliconflow/*': Object.freeze({ input: 0.35, cachedInput: 0.35, cacheWrite: 0.35, output: 1.4, supportsCache: false, isLocal: false }),

  'openrouter/*:free': Object.freeze({ input: 0, cachedInput: 0, cacheWrite: 0, output: 0, supportsCache: false, isLocal: false }),
  'openrouter/*': Object.freeze({ input: 2.5, cachedInput: 0.625, cacheWrite: 2.5, output: 10.0, supportsCache: true, isLocal: false }),

  'custom/*': Object.freeze({ input: 1.0, cachedInput: 1.0, cacheWrite: 1.0, output: 4.0, supportsCache: false, isLocal: false })
});

function roundUsd(value) {
  return Number(Math.max(0, Number(value || 0)).toFixed(6));
}

export function getModelPricing(model = 'mock/deterministic') {
  const raw = String(model || 'mock/deterministic').trim().toLowerCase();
  if (raw.startsWith('mock/')) {
    return MODEL_PRICING_USD_PER_1M['mock/deterministic'];
  }
  if (raw.startsWith('ollama/')) {
    return MODEL_PRICING_USD_PER_1M['ollama/*'];
  }
  if (raw.startsWith('cli/')) {
    return MODEL_PRICING_USD_PER_1M['cli/*'];
  }
  if (raw.startsWith('openrouter/') && raw.includes(':free')) {
    return MODEL_PRICING_USD_PER_1M['openrouter/*:free'];
  }
  if (MODEL_PRICING_USD_PER_1M[raw]) {
    return MODEL_PRICING_USD_PER_1M[raw];
  }

  // Strip OpenRouter provider prefix to check known upstream pricing when available
  if (raw.startsWith('openrouter/')) {
    const inner = raw.slice('openrouter/'.length);
    if (MODEL_PRICING_USD_PER_1M[inner]) {
      return MODEL_PRICING_USD_PER_1M[inner];
    }
    const innerNorm = inner.replace(/-\d{8}$/, '');
    if (MODEL_PRICING_USD_PER_1M[innerNorm]) {
      return MODEL_PRICING_USD_PER_1M[innerNorm];
    }
    return MODEL_PRICING_USD_PER_1M['openrouter/*'];
  }

  const slashIdx = raw.indexOf('/');
  const provider = slashIdx > 0 ? raw.slice(0, slashIdx) : raw;

  // Match versioned suffixes (e.g. claude-sonnet-4-5-20250929 -> claude-sonnet-4-5)
  for (const [key, pricing] of Object.entries(MODEL_PRICING_USD_PER_1M)) {
    if (!key.endsWith('/*') && raw.startsWith(key)) {
      return pricing;
    }
  }

  return MODEL_PRICING_USD_PER_1M[`${provider}/*`] || MODEL_PRICING_USD_PER_1M['openai/*'];
}

export function computeCallCostUsd(model, usage = {}) {
  const pricing = getModelPricing(model);
  const inputTokens = Math.max(0, Number(usage.inputTokens || 0));
  const cachedInputTokens = Math.max(0, Math.min(inputTokens, Number(usage.cachedInputTokens || 0)));
  const cacheWriteTokens = Math.max(0, Number(usage.cacheWriteTokens || 0));
  const outputTokens = Math.max(0, Number(usage.outputTokens || 0));
  const uncachedInputTokens = Math.max(0, inputTokens - cachedInputTokens - cacheWriteTokens);

  const usd =
    (uncachedInputTokens * pricing.input +
      cachedInputTokens * pricing.cachedInput +
      cacheWriteTokens * (pricing.cacheWrite ?? pricing.input) +
      outputTokens * pricing.output) /
    1_000_000;
  return roundUsd(usd);
}

export function estimateBudget(dossier, seats, model = 'mock/deterministic', opts = {}) {
  const pricing = getModelPricing(model);
  const seatCount = Array.isArray(seats) ? seats.length : Math.max(1, Number(seats || 4));
  const roundtableMode = String(opts.roundtableMode || 'none').toLowerCase();
  const maxBudgetUsd = Number.isFinite(opts.maxBudgetUsd) ? Number(opts.maxBudgetUsd) : 0.5;
  const dailyCapUsd = Number.isFinite(opts.dailyCapUsd) ? Number(opts.dailyCapUsd) : 5.0;
  const currentDailySpendUsd = Number.isFinite(opts.currentDailySpendUsd) ? Number(opts.currentDailySpendUsd) : 0;

  const sharedPrefixTokens = Math.max(800, Number(dossier?.estimatedTokens || 4000) + 700);
  const seatSuffixTokens = Number.isFinite(opts.seatSuffixTokens) ? Number(opts.seatSuffixTokens) : 420;
  const r1OutputTokens = Number.isFinite(opts.avgOutputTokens) ? Number(opts.avgOutputTokens) : 1100;
  const r2TurnsPerSeat = Number.isFinite(opts.r2TurnsPerSeat) ? Number(opts.r2TurnsPerSeat) : 1;
  const r2ExtraTokens = 900;
  const r2OutputTokens = 320;
  const r3ExtraTokens = 1200;
  const r3OutputTokens = 650;
  const acInputTokens = Math.min(sharedPrefixTokens, 4000) + seatCount * 750;
  const acOutputTokens = 850;

  const includeRoundtableApi = roundtableMode === 'api';
  const modelLower = String(model || '').toLowerCase();
  const includeAcCall = !pricing.isLocal || modelLower.startsWith('ollama/') || modelLower.startsWith('cli/');

  const r1Calls = seatCount;
  const r2Calls = includeRoundtableApi ? seatCount * r2TurnsPerSeat : 0;
  const r3Calls = includeRoundtableApi ? seatCount : 0;
  const acCalls = includeAcCall ? 1 : 0;
  const callsPlanned = r1Calls + r2Calls + r3Calls + acCalls;
  const maxCallsDag = r1Calls + (includeRoundtableApi ? seatCount * 2 + seatCount : 0) + 1;

  // Expected cost (with 1+N KV prefix cache reuse for Seats 2..N, R2, R3)
  let expectedUsd = 0;
  let worstCaseUsd = 0;

  // R1 Seat 1 warms cache
  expectedUsd += computeCallCostUsd(model, {
    inputTokens: sharedPrefixTokens + seatSuffixTokens,
    cachedInputTokens: 0,
    cacheWriteTokens: pricing.supportsCache ? sharedPrefixTokens : 0,
    outputTokens: r1OutputTokens
  });
  worstCaseUsd += computeCallCostUsd(model, {
    inputTokens: sharedPrefixTokens + seatSuffixTokens,
    cachedInputTokens: 0,
    cacheWriteTokens: pricing.supportsCache ? sharedPrefixTokens : 0,
    outputTokens: Math.ceil(r1OutputTokens * 1.4)
  });

  // R1 Seats 2..N reuse shared prefix cache
  for (let i = 1; i < r1Calls; i += 1) {
    expectedUsd += computeCallCostUsd(model, {
      inputTokens: sharedPrefixTokens + seatSuffixTokens,
      cachedInputTokens: pricing.supportsCache ? sharedPrefixTokens : 0,
      outputTokens: r1OutputTokens
    });
    worstCaseUsd += computeCallCostUsd(model, {
      inputTokens: sharedPrefixTokens + seatSuffixTokens,
      cachedInputTokens: 0,
      outputTokens: Math.ceil(r1OutputTokens * 1.4)
    });
  }

  // Optional Mode B API Mini-Roundtable (R2 cross-exam + R3 rescore)
  if (includeRoundtableApi) {
    for (let i = 0; i < r2Calls; i += 1) {
      expectedUsd += computeCallCostUsd(model, {
        inputTokens: sharedPrefixTokens + r2ExtraTokens,
        cachedInputTokens: pricing.supportsCache ? sharedPrefixTokens : 0,
        outputTokens: r2OutputTokens
      });
      worstCaseUsd += computeCallCostUsd(model, {
        inputTokens: sharedPrefixTokens + r2ExtraTokens,
        cachedInputTokens: 0,
        outputTokens: Math.ceil(r2OutputTokens * 1.4)
      });
    }
    for (let i = 0; i < r3Calls; i += 1) {
      expectedUsd += computeCallCostUsd(model, {
        inputTokens: sharedPrefixTokens + r3ExtraTokens,
        cachedInputTokens: pricing.supportsCache ? sharedPrefixTokens : 0,
        outputTokens: r3OutputTokens
      });
      worstCaseUsd += computeCallCostUsd(model, {
        inputTokens: sharedPrefixTokens + r3ExtraTokens,
        cachedInputTokens: 0,
        outputTokens: Math.ceil(r3OutputTokens * 1.4)
      });
    }
  }

  // AC synthesizer call
  if (acCalls > 0) {
    expectedUsd += computeCallCostUsd(model, {
      inputTokens: acInputTokens,
      cachedInputTokens: 0,
      outputTokens: acOutputTokens
    });
    worstCaseUsd += computeCallCostUsd(model, {
      inputTokens: acInputTokens,
      cachedInputTokens: 0,
      outputTokens: Math.ceil(acOutputTokens * 1.4)
    });
  }

  const expectedCostUsd = roundUsd(expectedUsd);
  const worstCaseCostUsd = roundUsd(worstCaseUsd);
  const projectedCacheSavingsPct = worstCaseCostUsd > 0
    ? Number((((worstCaseCostUsd - expectedCostUsd) / worstCaseCostUsd) * 100).toFixed(1))
    : 0;

  const exceedsMaxBudget = worstCaseCostUsd > maxBudgetUsd;
  const exceedsDailyCap = roundUsd(currentDailySpendUsd + worstCaseCostUsd) > dailyCapUsd;
  const allowed = !exceedsMaxBudget && !exceedsDailyCap;

  return {
    model,
    seatCount,
    roundtableMode,
    callsPlanned,
    maxCallsDag,
    estimatedInputTokens: sharedPrefixTokens + seatSuffixTokens,
    sharedPrefixTokens,
    expectedCostUsd,
    worstCaseCostUsd,
    projectedCacheSavingsPct,
    maxBudgetUsd,
    dailyCapUsd,
    currentDailySpendUsd: roundUsd(currentDailySpendUsd),
    exceedsMaxBudget,
    exceedsDailyCap,
    allowed,
    exitCode: allowed ? 0 : 3,
    status: allowed ? 'OK' : 'HALTED_BUDGET_CAP',
    pricing
  };
}

export function createBudgetTracker({
  maxBudgetUsd = 0.5,
  dailyCapUsd = 5.0,
  currentDailySpendUsd = 0,
  cacheMissFloorPct = 20,
  expectCache = true,
  maxCallsDag = 9
} = {}) {
  let dryRunChecked = false;
  let baselinePrefixHash = null;
  let prefixVerified = true;
  let prefixDriftReason = null;

  let callsMade = 0;
  let totalInputTokens = 0;
  let totalCachedInputTokens = 0;
  let totalOutputTokens = 0;
  let actualCostUsd = 0;
  let localJsonRepairs = 0;

  let seat2CacheHitPct = null;
  let seat2TripwireTripped = false;
  let ceilingTripped = false;
  let halted = false;
  let haltStatus = null;
  let haltReason = null;
  let exitCode = 0;

  const callLog = [];

  function halt(status, reason) {
    halted = true;
    haltStatus = status;
    haltReason = reason;
    exitCode = 3;
    return { ok: false, halted: true, status, reason, exitCode: 3 };
  }

  return {
    // Breaker 1: Dry-run pre-check against per-run and daily USD ceilings
    checkDryRun(estimate) {
      dryRunChecked = true;
      if (!estimate) {
        return { ok: true, status: 'OK', exitCode: 0 };
      }
      if (estimate.exceedsMaxBudget) {
        ceilingTripped = true;
        return halt(
          'HALTED_BUDGET_CAP',
          `Worst-case run cost $${estimate.worstCaseCostUsd.toFixed(4)} exceeds maxBudgetUsd $${Number(maxBudgetUsd).toFixed(4)}.`
        );
      }
      if (estimate.exceedsDailyCap) {
        ceilingTripped = true;
        return halt(
          'HALTED_BUDGET_CAP',
          `Projected daily spend $${(currentDailySpendUsd + estimate.worstCaseCostUsd).toFixed(4)} exceeds dailyCapUsd $${Number(dailyCapUsd).toFixed(4)}.`
        );
      }
      return { ok: true, status: 'OK', exitCode: 0 };
    },

    // Breaker 2: 1+N KV cache prefix invariance check
    verifyPrefixInvariance(prefixSha256, seatId = 'unknown') {
      if (!prefixSha256) {
        prefixVerified = false;
        prefixDriftReason = `Seat ${seatId} missing shared prefix hash.`;
        return { ok: false, code: 'PREFIX_HASH_MISSING', reason: prefixDriftReason };
      }
      if (baselinePrefixHash === null) {
        baselinePrefixHash = prefixSha256;
        return { ok: true, baselinePrefixHash };
      }
      if (baselinePrefixHash !== prefixSha256) {
        prefixVerified = false;
        prefixDriftReason = `Seat ${seatId} broke 1+N KV cache prefix invariance (expected ${baselinePrefixHash.slice(0, 12)}, got ${prefixSha256.slice(0, 12)}).`;
        return { ok: false, code: 'PREFIX_CACHE_INVARIANCE_BROKEN', reason: prefixDriftReason };
      }
      return { ok: true, baselinePrefixHash };
    },

    // Breaker 5 pre-call guard
    assertCanSpend(nextEstimatedCostUsd = 0) {
      if (halted) {
        return { ok: false, halted: true, status: haltStatus, reason: haltReason, exitCode: 3 };
      }
      const nextTotal = roundUsd(actualCostUsd + Math.max(0, Number(nextEstimatedCostUsd || 0)));
      if (nextTotal > maxBudgetUsd) {
        ceilingTripped = true;
        return halt(
          'HALTED_BUDGET_CAP',
          `Next call projected spend $${nextTotal.toFixed(4)} exceeds maxBudgetUsd $${Number(maxBudgetUsd).toFixed(4)}.`
        );
      }
      const nextDaily = roundUsd(currentDailySpendUsd + nextTotal);
      if (nextDaily > dailyCapUsd) {
        ceilingTripped = true;
        return halt(
          'HALTED_BUDGET_CAP',
          `Next call projected daily spend $${nextDaily.toFixed(4)} exceeds dailyCapUsd $${Number(dailyCapUsd).toFixed(4)}.`
        );
      }
      return { ok: true, halted: false, exitCode: 0 };
    },

    // Breaker 3 (Seat-2 cache-miss tripwire) & Breaker 5 (post-call hard ceiling)
    recordCall({
      seatIndex = 0,
      seatId = null,
      stage = 'r1_blind',
      model = 'mock/deterministic',
      inputTokens = 0,
      cachedInputTokens = 0,
      cacheWriteTokens = 0,
      outputTokens = 0,
      costUsd = null,
      jsonRepairedLocally = false
    } = {}) {
      const pricing = getModelPricing(model);
      const safeInput = Math.max(0, Number(inputTokens || 0));
      const safeCached = Math.max(0, Math.min(safeInput, Number(cachedInputTokens || 0)));
      const safeWrite = Math.max(0, Number(cacheWriteTokens || 0));
      const safeOutput = Math.max(0, Number(outputTokens || 0));

      const callCost = costUsd !== null && Number.isFinite(costUsd)
        ? roundUsd(costUsd)
        : computeCallCostUsd(model, {
            inputTokens: safeInput,
            cachedInputTokens: safeCached,
            cacheWriteTokens: safeWrite,
            outputTokens: safeOutput
          });

      callsMade += 1;
      totalInputTokens += safeInput;
      totalCachedInputTokens += safeCached;
      totalOutputTokens += safeOutput;
      actualCostUsd = roundUsd(actualCostUsd + callCost);
      if (jsonRepairedLocally) {
        localJsonRepairs += 1;
      }

      const callCachePct = safeInput > 0 ? Number(((safeCached / safeInput) * 100).toFixed(1)) : 0;
      callLog.push({
        callNumber: callsMade,
        seatIndex,
        seatId,
        stage,
        model,
        inputTokens: safeInput,
        cachedInputTokens: safeCached,
        outputTokens: safeOutput,
        cacheHitPct: callCachePct,
        costUsd: callCost,
        jsonRepairedLocally: Boolean(jsonRepairedLocally)
      });

      // Breaker 3: Seat-2 cache-miss live tripwire on paid cache-capable cloud APIs
      if (
        stage === 'r1_blind' &&
        seatIndex === 1 &&
        expectCache &&
        pricing.supportsCache &&
        !pricing.isLocal &&
        safeInput >= 1000
      ) {
        seat2CacheHitPct = callCachePct;
        if (callCachePct < cacheMissFloorPct) {
          seat2TripwireTripped = true;
          return halt(
            'PARTIAL_CACHE_MISS_HALTED',
            `Seat-2 cache-miss live tripwire tripped: cache hit ${callCachePct}% is below floor ${cacheMissFloorPct}% on ${model}. Halting remaining paid batch.`
          );
        }
      }

      // Breaker 5: Post-call hard ceiling check
      if (actualCostUsd > maxBudgetUsd) {
        ceilingTripped = true;
        return halt(
          'HALTED_BUDGET_CAP',
          `Cumulative run spend $${actualCostUsd.toFixed(4)} exceeded maxBudgetUsd $${Number(maxBudgetUsd).toFixed(4)}.`
        );
      }
      if (roundUsd(currentDailySpendUsd + actualCostUsd) > dailyCapUsd) {
        ceilingTripped = true;
        return halt(
          'HALTED_BUDGET_CAP',
          `Cumulative daily spend $${roundUsd(currentDailySpendUsd + actualCostUsd).toFixed(4)} exceeded dailyCapUsd $${Number(dailyCapUsd).toFixed(4)}.`
        );
      }

      return {
        ok: true,
        halted: false,
        callCostUsd: callCost,
        actualCostUsd,
        cacheHitPct: callCachePct,
        exitCode: 0
      };
    },

    // Breaker 4: Zero-retry local JSON repair policy
    recordLocalJsonRepair() {
      localJsonRepairs += 1;
      return localJsonRepairs;
    },

    canRetryLlmForJsonFormat() {
      return false;
    },

    isHalted() {
      return halted;
    },

    getSummary() {
      const cacheHitRatePct = totalInputTokens > 0
        ? Number(((totalCachedInputTokens / totalInputTokens) * 100).toFixed(1))
        : 0;
      return {
        callsMade,
        maxCallsDag,
        cacheHitRatePct,
        actualCostUsd: roundUsd(actualCostUsd),
        worstCaseCapUsd: roundUsd(maxBudgetUsd),
        dailyCapUsd: roundUsd(dailyCapUsd),
        totalInputTokens,
        totalCachedInputTokens,
        totalOutputTokens,
        localJsonRepairs,
        prefixVerified,
        prefixDriftReason,
        seat2CacheHitPct,
        halted,
        haltStatus,
        haltReason,
        exitCode,
        breakers: {
          dryRunChecked,
          prefixVerified,
          seat2TripwireTripped,
          zeroRetryLocalRepairEnforced: true,
          ceilingTripped
        },
        calls: callLog.slice()
      };
    }
  };
}
