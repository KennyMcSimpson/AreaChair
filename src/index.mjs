// Core filesystem, safety, redaction, YAML, ingestion, and 3D venue registry
export {
  ensureDirSafe,
  writeFileAtomicNoDelete,
  readJsonSafe,
  appendJsonlSafe,
  readJsonlSafe,
  withFileLock,
} from './core/fs-safe.mjs';

export {
  isWindowsReservedName,
  hasNtfsAds,
  assertSafePath,
  resolveSafeSubpath,
  assertNoMsixLocalAppData,
} from './core/path-safety.mjs';

export {
  redactSecrets,
  redactObject,
} from './core/redact.mjs';

export {
  parseYaml,
} from './core/yaml.mjs';

export {
  extractZipBuffer,
  extractTarBuffer,
  ingestManuscript,
} from './core/ingest.mjs';

export {
  VALID_SUBFIELDS,
  normalizeLookupKey,
  clearRegistryCache,
  loadRegistry,
  resolveSubfieldId,
  getVenue,
  getSubfieldSoul,
  getPublisher,
  listVenues,
  validateRegistry,
} from './core/registry.mjs';

export {
  matchVenues,
} from './core/venue-matcher.mjs';

export {
  diffVenues,
} from './core/venue-diff.mjs';

// Tier-0 deterministic $0 desk-reject preflight
export {
  stripLatexCommentsPreserveOffsets,
  readBalancedGroup,
  countWordsPlain,
  flattenLatexFiles,
  offsetToSectionAnchor,
  parseLatexStructure,
} from './tier0/latex-parser.mjs';

export {
  logGamma,
  regularizedIncompleteBeta,
  regularizedGammaQ,
  pValueFromT,
  pValueFromF,
  pValueFromR,
  pValueFromZ,
  pValueFromChi2,
  runStatCheck,
} from './tier0/statcheck.mjs';

export {
  scanCodeForLeakage,
} from './tier0/code-leak-scan.mjs';

export {
  parseBibTeX,
  auditCitations,
} from './tier0/citation-audit.mjs';

export {
  runTier0Preflight,
} from './tier0/preflight.mjs';

export {
  READINESS_SCHEMA_VERSION,
  READINESS_SIGNAL_IDS,
  DEFAULT_READINESS_CALIBRATION,
  resolveReadinessCalibration,
  extractManuscriptReadinessFeatures,
  assessManuscriptReadiness,
} from './tier0/readiness-signals.mjs';

// Formal blind council, budget circuit breakers, providers, un-overridable AC math gate, and ledger
export {
  estimateTokens,
  wrapUntrustedEnvelope,
  sliceManuscriptBlocks,
  buildDossier,
} from './council/dossier.mjs';

export {
  DIMENSIONS_10,
  EMPIRICAL_HIGH_LIFT_PROBES,
  REVIEW_AI_SLOP_BAN_LIST,
  SEAT_CATALOG,
  SEAT_IDS,
  getSeatById,
  selectSeats,
  buildSharedDossierPrefix,
  buildSeatPrompt,
} from './council/seats.mjs';

export {
  MODEL_PRICING_USD_PER_1M,
  getModelPricing,
  computeCallCostUsd,
  estimateBudget,
  createBudgetTracker,
} from './council/budget.mjs';

export {
  API_PRESETS,
  listApiPresets,
  listSupportedProviders,
  parseModelSpec,
  checkOllamaReachable,
  repairJsonLocally,
  callProvider,
} from './council/providers.mjs';

export {
  LOCAL_CLI_SPECS,
  parseNpmCmdShim,
  detectLocalAgents,
  callLocalCli,
} from './council/cli-runners.mjs';

export {
  QUALITY_SCHEMA_VERSION,
  QUALITY_CALIBRATION_VERSION,
  QUALITY_FLAGS,
  QUALITY_TIERS,
  DEFAULT_QUALITY_CONFIG,
  mapOverallScoreToRating10,
  mapRating10ToOverallScore,
  adaptExternalReviewToBallot,
  extractReviewText,
  extractPaperSpecificAnchors,
  computeEvidenceSpecificity,
  computeSubscoreContradiction,
  computeLoneWolfEvidenceGuard,
  auditReviewerQuality,
  auditPanelQuality,
} from './council/reviewer-quality.mjs';

export {
  VALID_OVERALL_SCORES,
  REQUIRED_DIMENSIONS,
  DEFAULT_AC_GATE_CALIBRATION,
  isValidEvidenceAnchor,
  parseSeverityTagsSafe,
  evaluateRubberStampHealth,
  predictCalibratedAcceptance,
  evaluateMathGate,
  evaluateOpenReviewPanel,
} from './council/math-gate.mjs';

export {
  detectVerdictContradiction,
  synthesizeAcMetaReview,
} from './council/ac-synthesizer.mjs';

export {
  createLedger,
  checkReviewerShopping,
  recordRun,
  getDailySpendUsd,
  getAdjudicationHistory,
  getPriorBallotsForDelta,
} from './council/ledger.mjs';

// Governed dual-mode Mini-Roundtable, Anti-Fluff Kill Cam, Join Kit, and thin stdio MCP
export {
  SCHEMA_VERSION,
  ROUNDTABLE_PHASES,
  BLIND_PHASES,
  DIRECTIVE_TAGS,
  PHASE_ALLOWED_DIRECTIVES,
  PHASE_WORD_CAPS,
  NEXT_PHASE_MAP,
  VALID_SEVERITIES,
  VALID_EVENT_TYPES,
  FORBIDDEN_PROTO_KEYS,
  createSafeMap,
  isPlainObject,
  findUnsafeProtoKey,
  isValidPhase,
  isBlindPhase,
  isDirectiveAllowedInPhase,
  isValidSeatId,
  sha256Hex,
  validateBallotShape,
} from './roundtable/schema.mjs';

export {
  parseDirectives,
  sanitizePeerBody,
  wrapPeerNonceEnvelope,
  compute3GramJaccard,
  lintReviewSubstance,
  lintSubmission,
} from './roundtable/protocol.mjs';

export {
  computeR1SealSha256,
  reduceRoomEvents,
  maskStateForSeat,
} from './roundtable/reducer.mjs';

export {
  runApiRoundtable,
} from './roundtable/orchestrator.mjs';

export {
  initEmbeddedRoom,
  readRoomStatus,
  submitSeatTurn,
  advanceRoomPhase,
} from './roundtable/join-kit.mjs';

export {
  MCP_MAX_FRAME_BYTES,
  MCP_PROTOCOL_VERSION,
  AREACHAIR_ROOM_TOOL,
  createMcpHandler,
  startStdioMcpServer,
} from './roundtable/mcp-server.mjs';

// Empirical pre-2023 De-AI coach, storytelling blueprint, revision planner, and rebuttal simulator
export {
  loadFrozenDataJson,
  resolveBaselineSubfield,
  detectSnakeOilEvasion,
  extractFidelityLocks,
  verifyRewriteFidelity,
  buildRewritePlan,
} from './coach/deai-protocol.mjs';

export {
  SLOP_SCHEMA_VERSION,
  SLOP_CALIBRATION_VERSION,
  DEFAULT_SLOP_WEIGHTS,
  stripLatexForProse,
  scanDeAi,
  auditDeAiMethods,
  extractSlopFeatures,
  scoreReviewAiSlop,
} from './coach/deai-scanner.mjs';

export {
  analyzeStorytelling,
} from './coach/story-coach.mjs';

export {
  buildRevisionPlan,
} from './coach/revision-planner.mjs';

export {
  REBUTTAL_EMPIRICAL_CALIBRATION,
  classifyObjectionWinnability,
  simulateRebuttal,
} from './coach/rebuttal-sim.mjs';

// Multi-year ICLR reproducible benchmark engine
export {
  BENCHMARK_SCHEMA_VERSION,
  BENCHMARK_METHODS,
  BENCHMARK_REGIMES,
  DEFAULT_BENCH_CONFIG,
  createSeededRng,
  normalizeIclrRecord,
  streamJsonlFileSync,
  loadIclrJsonl,
  ratingToForcedStance,
  convertIclrReviewToBallot,
  fitLogistic1D,
  computeClassificationMetrics,
  mcnemarTest,
  computePairedBootstrapComparison,
  runIclrBenchmark,
  formatIclrBenchmarkTable,
} from './bench/iclr-benchmark.mjs';

// Editorial Review Studio, offline demos, HTML/Pages export, SVG badges, and ANSI TUI
export {
  DEMO_CASES,
  listDemoCases,
  getDemoCase,
  runDemoCase,
} from './studio/demo-fixtures.mjs';

export {
  renderReadinessBadgeSvg,
  renderDeAiBadgeSvg,
} from './studio/badge-svg.mjs';

export {
  exportHtmlReport,
  exportStaticPages,
} from './studio/html-export.mjs';

export {
  createStudioRouter,
} from './studio/routes.mjs';

export {
  STUDIO_CSP,
  createStudioServer,
} from './studio/server.mjs';

export {
  renderTuiReport,
} from './tui/renderer.mjs';

// Pure file-copy cross-host installer
export {
  SUPPORTED_HOSTS,
  getDefaultTargetDir,
  installForHost,
  verifyInstalledHost,
} from './install/installer.mjs';
