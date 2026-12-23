import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './yaml.mjs';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(MODULE_DIR, '../..');

export const VALID_SUBFIELDS = Object.freeze([
  'ai-ml',
  'cv',
  'nlp',
  'systems-net-arch',
  'security-privacy',
  'se-pl',
  'db-dm-ir',
  'hci-graphics',
  'theory-robotics',
]);

const SUBFIELD_ALIASES = Object.freeze({
  'ai-ml': 'ai-ml',
  ai_ml: 'ai-ml',
  aiml: 'ai-ml',
  ml: 'ai-ml',
  ai: 'ai-ml',
  cv: 'cv',
  computer_vision: 'cv',
  'computer-vision': 'cv',
  vision: 'cv',
  nlp: 'nlp',
  cl: 'nlp',
  'systems-net-arch': 'systems-net-arch',
  systems_os_arch_net: 'systems-net-arch',
  systems: 'systems-net-arch',
  sys: 'systems-net-arch',
  networking: 'systems-net-arch',
  architecture: 'systems-net-arch',
  'security-privacy': 'security-privacy',
  security_privacy: 'security-privacy',
  security: 'security-privacy',
  sec: 'security-privacy',
  privacy: 'security-privacy',
  'se-pl': 'se-pl',
  se_pl: 'se-pl',
  se: 'se-pl',
  pl: 'se-pl',
  'db-dm-ir': 'db-dm-ir',
  databases_dm_ir: 'db-dm-ir',
  db_dm_ir: 'db-dm-ir',
  db: 'db-dm-ir',
  databases: 'db-dm-ir',
  ir: 'db-dm-ir',
  dm: 'db-dm-ir',
  'hci-graphics': 'hci-graphics',
  hci_graphics: 'hci-graphics',
  hci: 'hci-graphics',
  graphics: 'hci-graphics',
  vis: 'hci-graphics',
  'theory-robotics': 'theory-robotics',
  theory_robotics: 'theory-robotics',
  theory: 'theory-robotics',
  tcs: 'theory-robotics',
  robotics: 'theory-robotics',
});

const VALID_KINDS = new Set(['conference', 'journal']);
const VALID_CORE_RANKS = new Set(['A*', 'A']);
const VALID_PAGE_LIMIT_TYPES = new Set([
  'body_only',
  'body_plus_appendix',
  'all_inclusive',
  'word_limit',
]);
const VALID_BLINDINGS = new Set(['double-blind', 'single-blind', 'soft-double-blind']);
const VALID_REBUTTAL_MODELS = new Set([
  'openreview_discussion',
  'one_shot_rebuttal',
  'major_revision',
  'shepherding',
  'revise_and_resubmit',
  'none',
]);
const VALID_ARTIFACT_POLICIES = new Set(['optional', 'encouraged', 'mandatory']);

const REGISTRY_CACHE = new Map();

function normalizeRootDir(rootDir) {
  const candidate = rootDir ? path.resolve(String(rootDir)) : DEFAULT_ROOT_DIR;
  try {
    return fs.realpathSync.native(candidate);
  } catch {
    return candidate;
  }
}

export function normalizeLookupKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeLookupCompact(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function uniqueStrings(list) {
  const seen = new Set();
  const out = [];
  for (const item of list || []) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function readYamlDirectory(dirPath) {
  if (!fs.existsSync(dirPath)) {
    throw new Error(`Registry directory not found: ${dirPath}`);
  }
  const files = fs
    .readdirSync(dirPath)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .sort();
  return files.map((file) => {
    const fullPath = path.join(dirPath, file);
    const raw = fs.readFileSync(fullPath, 'utf8');
    const parsed = parseYaml(raw);
    return { file, fullPath, data: parsed };
  });
}

function mergeVenueLayers(rawVenue, publishersMap, soulsMap) {
  const publisher = publishersMap.get(rawVenue.publisher) || null;
  const soul = soulsMap.get(rawVenue.subfield) || null;

  const rawGates = rawVenue.hardGates || {};
  const rawForm = rawVenue.reviewForm || {};
  const rawCulture = rawVenue.communityCulture || {};
  const rawStory = rawCulture.storytellingArc || {};
  const soulStory = (soul && soul.defaultStorytellingArc) || {};

  const isJournal = rawVenue.kind === 'journal';
  const defaultExtPct = isJournal && publisher ? publisher.defaultExtensionRequirementPct : 0;

  const mergedHardGates = {
    pageLimitType: rawGates.pageLimitType || 'body_only',
    maxBodyPages: rawGates.maxBodyPages === undefined ? null : rawGates.maxBodyPages,
    maxWords: rawGates.maxWords === undefined ? null : rawGates.maxWords,
    columns: rawGates.columns ?? (publisher ? publisher.defaultColumns : 2),
    template: rawGates.template || (publisher ? publisher.defaultTemplate : 'standard'),
    blinding: rawGates.blinding || (publisher ? publisher.defaultBlinding : 'double-blind'),
    forbiddenLatexPackages: Array.isArray(rawGates.forbiddenLatexPackages)
      ? [...rawGates.forbiddenLatexPackages]
      : [...((publisher && publisher.defaultForbiddenLatexPackages) || [])],
    mandatorySections: Array.isArray(rawGates.mandatorySections)
      ? [...rawGates.mandatorySections]
      : [],
    rebuttalModel: rawGates.rebuttalModel || 'one_shot_rebuttal',
    artifactEvaluation:
      rawGates.artifactEvaluation || (publisher ? publisher.defaultArtifactEvaluation : 'optional'),
    extensionRequirementPct:
      rawGates.extensionRequirementPct === undefined ? defaultExtPct : rawGates.extensionRequirementPct,
    conferenceExtensionAllowed:
      rawGates.conferenceExtensionAllowed === undefined ? true : Boolean(rawGates.conferenceExtensionAllowed),
  };

  const mergedStorytellingArc = {
    openingMove: rawStory.openingMove || soulStory.openingMove || '',
    requiredNarrativeBeats:
      Array.isArray(rawStory.requiredNarrativeBeats) && rawStory.requiredNarrativeBeats.length > 0
        ? [...rawStory.requiredNarrativeBeats]
        : [...(soulStory.requiredNarrativeBeats || [])],
    introductionBlueprint: Array.isArray(rawStory.introductionBlueprint)
      ? [...rawStory.introductionBlueprint]
      : [],
    classicPitfalls:
      Array.isArray(rawStory.classicPitfalls) && rawStory.classicPitfalls.length > 0
        ? [...rawStory.classicPitfalls]
        : [...(soulStory.classicPitfalls || [])],
  };

  const mergedCulture = {
    unwrittenNorms: uniqueStrings(
      Array.isArray(rawCulture.unwrittenNorms) && rawCulture.unwrittenNorms.length > 0
        ? rawCulture.unwrittenNorms
        : (soul && soul.defaultUnwrittenNorms) || []
    ),
    fatalRejectionTriggers: uniqueStrings(
      Array.isArray(rawCulture.fatalRejectionTriggers) && rawCulture.fatalRejectionTriggers.length > 0
        ? rawCulture.fatalRejectionTriggers
        : (soul && soul.defaultFatalRejectionTriggers) || []
    ),
    championTriggers: uniqueStrings([
      ...(rawCulture.championTriggers || []),
      ...((soul && soul.defaultChampionTriggers) || []),
    ]),
    subfieldReviewCulture: (soul && soul.reviewCulture) || '',
    storytellingArc: mergedStorytellingArc,
  };

  const primary = rawForm.primaryRating || {};
  const mergedReviewForm = {
    formVersionNote: rawForm.formVersionNote || '',
    sections: Array.isArray(rawForm.sections) ? [...rawForm.sections] : [],
    primaryRating: {
      name: primary.name || 'Rating',
      scale: Array.isArray(primary.scale) ? [...primary.scale] : [],
      scaleType: primary.scaleType || 'integer',
      nativeScaleType: primary.nativeScaleType || primary.scaleType || 'integer',
      acceptThreshold: primary.acceptThreshold === undefined ? null : primary.acceptThreshold,
      anchors: Array.isArray(primary.anchors) ? [...primary.anchors] : [],
      ...(primary.legacyScaleNote ? { legacyScaleNote: primary.legacyScaleNote } : {}),
    },
    subscores: Array.isArray(rawForm.subscores)
      ? rawForm.subscores.map((s) => ({
          key: s.key,
          label: s.label,
          scale: Array.isArray(s.scale) ? [...s.scale] : [],
          scaleNote: s.scaleNote || '',
          ...(s.legacyName ? { legacyName: s.legacyName } : {}),
        }))
      : [],
    confidenceName: rawForm.confidenceName || 'Confidence',
    confidenceScale: Array.isArray(rawForm.confidenceScale) ? [...rawForm.confidenceScale] : [1, 2, 3, 4, 5],
    confidenceAnchors: Array.isArray(rawForm.confidenceAnchors) ? [...rawForm.confidenceAnchors] : [],
    decisionTiers: Array.isArray(rawForm.decisionTiers) ? [...rawForm.decisionTiers] : [],
    specialMandatoryFields: Array.isArray(rawForm.specialMandatoryFields)
      ? [...rawForm.specialMandatoryFields]
      : [],
    workflowNotes: rawForm.workflowNotes ? { ...rawForm.workflowNotes } : {},
  };

  const venueKeywords = uniqueStrings(rawVenue.matcherKeywords || []);
  const subfieldKeywords = uniqueStrings((soul && soul.matcherKeywords) || []);

  return {
    schemaVersion: '1.0.0',
    id: rawVenue.id,
    stagingId: rawVenue.stagingId || rawVenue.id,
    name: rawVenue.name,
    fullName: rawVenue.fullName,
    aliases: uniqueStrings(rawVenue.aliases || []),
    kind: rawVenue.kind,
    isHybridJournalConference: Boolean(rawVenue.isHybridJournalConference),
    subfield: rawVenue.subfield,
    subfieldDisplayName: (soul && soul.displayName) || rawVenue.subfield,
    stylometrySubfield: rawVenue.stylometrySubfield || (soul && soul.defaultStylometrySubfield) || 'ai_ml',
    publisher: rawVenue.publisher,
    publisherName: (publisher && publisher.name) || rawVenue.publisher,
    platform: rawVenue.platform || '',
    reviewModel: rawVenue.reviewModel || '',
    rankings: {
      core: rawVenue.rankings ? rawVenue.rankings.core : null,
      ccf: rawVenue.rankings ? rawVenue.rankings.ccf : null,
    },
    provenance: {
      editionVerified: rawVenue.provenance ? String(rawVenue.provenance.editionVerified) : '',
      officialUrl: rawVenue.provenance ? rawVenue.provenance.officialUrl : '',
      additionalUrls:
        rawVenue.provenance && Array.isArray(rawVenue.provenance.additionalUrls)
          ? [...rawVenue.provenance.additionalUrls]
          : [],
      verifiedAt: rawVenue.provenance ? String(rawVenue.provenance.verifiedAt) : '',
      ttlDays: rawVenue.provenance ? Number(rawVenue.provenance.ttlDays) : 180,
    },
    hardGates: mergedHardGates,
    reviewForm: mergedReviewForm,
    communityCulture: mergedCulture,
    matcherSignals: {
      venueKeywords,
      subfieldKeywords,
    },
  };
}

export function clearRegistryCache() {
  REGISTRY_CACHE.clear();
}

export function loadRegistry(rootDir) {
  const resolvedRoot = normalizeRootDir(rootDir);
  if (REGISTRY_CACHE.has(resolvedRoot)) {
    return REGISTRY_CACHE.get(resolvedRoot);
  }

  const registryDir = path.join(resolvedRoot, 'registry');
  const pubFiles = readYamlDirectory(path.join(registryDir, 'publishers'));
  const soulFiles = readYamlDirectory(path.join(registryDir, 'souls'));
  const venueFiles = readYamlDirectory(path.join(registryDir, 'venues'));

  const publishers = new Map();
  for (const { file, data } of pubFiles) {
    if (!data || typeof data.publisherId !== 'string') {
      throw new Error(`Invalid publisher YAML in ${file}: missing publisherId`);
    }
    publishers.set(data.publisherId, data);
  }

  const souls = new Map();
  for (const { file, data } of soulFiles) {
    if (!data || typeof data.subfieldId !== 'string') {
      throw new Error(`Invalid subfield soul YAML in ${file}: missing subfieldId`);
    }
    souls.set(data.subfieldId, data);
  }

  const venues = new Map();
  const venueList = [];
  const aliasMap = new Map();
  const compactAliasMap = new Map();
  const duplicateIds = [];
  const aliasCollisions = [];

  for (const { file, data } of venueFiles) {
    if (!data || !Array.isArray(data.venues)) {
      throw new Error(`Invalid venue file ${file}: missing venues array`);
    }
    for (const rawVenue of data.venues) {
      const merged = mergeVenueLayers(rawVenue, publishers, souls);
      if (venues.has(merged.id)) {
        duplicateIds.push(merged.id);
      }
      venues.set(merged.id, merged);
      venueList.push(merged);

      const candidateKeys = uniqueStrings([
        merged.id,
        merged.stagingId,
        merged.name,
        ...(merged.aliases || []),
      ]);
      for (const rawKey of candidateKeys) {
        const normKey = normalizeLookupKey(rawKey);
        if (normKey) {
          if (aliasMap.has(normKey) && aliasMap.get(normKey) !== merged.id) {
            aliasCollisions.push({ alias: normKey, first: aliasMap.get(normKey), second: merged.id });
          } else {
            aliasMap.set(normKey, merged.id);
          }
        }
        const compactKey = normalizeLookupCompact(rawKey);
        if (compactKey && !compactAliasMap.has(compactKey)) {
          compactAliasMap.set(compactKey, merged.id);
        }
      }
    }
  }

  const registry = {
    schemaVersion: '1.0.0',
    rootDir: resolvedRoot,
    publishers,
    souls,
    venues,
    venueList,
    aliasMap,
    compactAliasMap,
    _diagnostics: {
      duplicateIds,
      aliasCollisions,
      publisherFiles: pubFiles.length,
      soulFiles: soulFiles.length,
      venueFiles: venueFiles.length,
    },
  };

  REGISTRY_CACHE.set(resolvedRoot, registry);
  return registry;
}

export function resolveSubfieldId(rawSubfield) {
  if (!rawSubfield) return null;
  const cleaned = String(rawSubfield).trim().toLowerCase();
  if (SUBFIELD_ALIASES[cleaned]) return SUBFIELD_ALIASES[cleaned];
  const dashed = normalizeLookupKey(cleaned);
  return SUBFIELD_ALIASES[dashed] || null;
}

export function getVenue(venueId, rootDir) {
  if (typeof venueId !== 'string' || !venueId.trim()) return null;
  const reg = loadRegistry(rootDir);

  const direct = venueId.trim().toLowerCase();
  if (reg.venues.has(direct)) return reg.venues.get(direct);

  const norm = normalizeLookupKey(venueId);
  if (norm && reg.aliasMap.has(norm)) {
    return reg.venues.get(reg.aliasMap.get(norm)) || null;
  }

  const compact = normalizeLookupCompact(venueId);
  if (compact && reg.compactAliasMap.has(compact)) {
    return reg.venues.get(reg.compactAliasMap.get(compact)) || null;
  }

  // Fallback exact case-insensitive fullName match
  for (const v of reg.venueList) {
    if (v.fullName.toLowerCase() === direct) return v;
  }
  return null;
}

export function getSubfieldSoul(subfieldId, rootDir) {
  const canonical = resolveSubfieldId(subfieldId);
  if (!canonical) return null;
  const reg = loadRegistry(rootDir);
  return reg.souls.get(canonical) || null;
}

export function getPublisher(publisherId, rootDir) {
  if (!publisherId) return null;
  const reg = loadRegistry(rootDir);
  return reg.publishers.get(String(publisherId).trim().toLowerCase()) || null;
}

export function listVenues(filter = {}, rootDir) {
  const reg = loadRegistry(rootDir);
  let results = reg.venueList;

  if (filter && filter.subfield && filter.subfield !== 'all') {
    const sf = resolveSubfieldId(filter.subfield) || String(filter.subfield).trim().toLowerCase();
    results = results.filter((v) => v.subfield === sf);
  }

  if (filter && filter.kind && filter.kind !== 'all') {
    const k = String(filter.kind).trim().toLowerCase();
    results = results.filter((v) => v.kind === k);
  }

  if (filter && filter.core && filter.core !== 'all') {
    const c = String(filter.core).trim().toUpperCase();
    results = results.filter((v) => String(v.rankings.core || '').toUpperCase() === c);
  }

  if (filter && filter.ccf && filter.ccf !== 'all') {
    const c = String(filter.ccf).trim().toUpperCase();
    results = results.filter((v) => String(v.rankings.ccf || '').toUpperCase() === c);
  }

  if (filter && filter.publisher && filter.publisher !== 'all') {
    const p = String(filter.publisher).trim().toLowerCase();
    results = results.filter((v) => v.publisher === p);
  }

  if (filter && filter.query && String(filter.query).trim()) {
    const q = String(filter.query).trim().toLowerCase();
    results = results.filter((v) => {
      const hay = [
        v.id,
        v.name,
        v.fullName,
        v.subfield,
        v.subfieldDisplayName,
        v.platform,
        v.publisherName,
        ...(v.aliases || []),
        ...((v.matcherSignals && v.matcherSignals.venueKeywords) || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  return results;
}

function isValidHttpsUrl(urlStr) {
  if (typeof urlStr !== 'string' || !urlStr.trim()) return false;
  try {
    const u = new URL(urlStr);
    return u.protocol === 'https:' && Boolean(u.hostname) && u.hostname.includes('.');
  } catch {
    return false;
  }
}

function parseIsoDateMs(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const ms = Date.parse(`${dateStr}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

function computeReviewFormFingerprint(venue) {
  const rf = venue.reviewForm;
  const payload = JSON.stringify({
    formVersionNote: rf.formVersionNote,
    sections: rf.sections,
    primaryRating: {
      name: rf.primaryRating.name,
      scale: rf.primaryRating.scale,
      nativeScaleType: rf.primaryRating.nativeScaleType,
      anchors: rf.primaryRating.anchors,
    },
    subscores: rf.subscores.map((s) => ({ key: s.key, label: s.label, scale: s.scale, scaleNote: s.scaleNote })),
    confidenceName: rf.confidenceName,
    confidenceScale: rf.confidenceScale,
    decisionTiers: rf.decisionTiers,
    specialMandatoryFields: rf.specialMandatoryFields,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function validateRegistry(rootDir, opts = {}) {
  const reg = loadRegistry(rootDir);
  const errors = [];
  const warnings = [];
  const staleVenues = [];

  const nowMs = opts.now instanceof Date
    ? opts.now.getTime()
    : typeof opts.now === 'string'
      ? Date.parse(opts.now)
      : Date.now();

  if (reg._diagnostics.duplicateIds.length > 0) {
    errors.push(`Duplicate canonical venue IDs: ${reg._diagnostics.duplicateIds.join(', ')}`);
  }
  for (const col of reg._diagnostics.aliasCollisions) {
    errors.push(`Alias collision "${col.alias}" between "${col.first}" and "${col.second}"`);
  }

  if (reg.publishers.size < 8) {
    errors.push(`Expected at least 8 publishers, found ${reg.publishers.size}`);
  }
  for (const sf of VALID_SUBFIELDS) {
    if (!reg.souls.has(sf)) {
      errors.push(`Missing Layer-2 soul file for subfield "${sf}"`);
    }
  }
  if (reg.venueList.length !== 52) {
    errors.push(`Expected 52 flagship CS venues, found ${reg.venueList.length}`);
  }

  const formHashes = new Map();

  for (const v of reg.venueList) {
    const tag = `[${v.id || 'UNKNOWN'}]`;

    if (v.schemaVersion !== '1.0.0') errors.push(`${tag} Invalid schemaVersion: ${v.schemaVersion}`);
    if (!v.id || !/^[a-z0-9-]+$/.test(v.id)) errors.push(`${tag} Invalid kebab-case id`);
    if (!v.name) errors.push(`${tag} Missing name`);
    if (!v.fullName) errors.push(`${tag} Missing fullName`);
    if (!VALID_KINDS.has(v.kind)) errors.push(`${tag} Invalid kind: ${v.kind}`);
    if (!VALID_SUBFIELDS.includes(v.subfield)) errors.push(`${tag} Invalid subfield: ${v.subfield}`);
    if (!reg.publishers.has(v.publisher)) errors.push(`${tag} Unknown publisher ref: ${v.publisher}`);
    if (!reg.souls.has(v.subfield)) errors.push(`${tag} Unknown subfield soul ref: ${v.subfield}`);

    if (!v.rankings || !VALID_CORE_RANKS.has(v.rankings.core)) {
      errors.push(`${tag} Invalid rankings.core: ${v.rankings && v.rankings.core}`);
    }
    if (!v.rankings || !v.rankings.ccf) {
      errors.push(`${tag} Missing rankings.ccf`);
    }

    // Provenance & TTL
    const prov = v.provenance || {};
    if (!prov.editionVerified) errors.push(`${tag} Missing provenance.editionVerified`);
    if (!isValidHttpsUrl(prov.officialUrl)) {
      errors.push(`${tag} Invalid provenance.officialUrl: ${prov.officialUrl}`);
    }
    for (const extraUrl of prov.additionalUrls || []) {
      if (!isValidHttpsUrl(extraUrl)) {
        errors.push(`${tag} Invalid provenance.additionalUrls entry: ${extraUrl}`);
      }
    }
    const verifiedMs = parseIsoDateMs(prov.verifiedAt);
    if (verifiedMs === null) {
      errors.push(`${tag} Invalid provenance.verifiedAt ISO date: ${prov.verifiedAt}`);
    } else if (!Number.isFinite(prov.ttlDays) || prov.ttlDays <= 0) {
      errors.push(`${tag} Invalid provenance.ttlDays: ${prov.ttlDays}`);
    } else {
      const expiresMs = verifiedMs + prov.ttlDays * 86400 * 1000;
      if (nowMs > expiresMs) {
        staleVenues.push({ id: v.id, verifiedAt: prov.verifiedAt, ttlDays: prov.ttlDays });
        warnings.push(`${tag} Provenance TTL expired (verifiedAt=${prov.verifiedAt}, ttlDays=${prov.ttlDays})`);
      }
    }

    // Hard gates
    const hg = v.hardGates || {};
    if (!VALID_PAGE_LIMIT_TYPES.has(hg.pageLimitType)) {
      errors.push(`${tag} Invalid hardGates.pageLimitType: ${hg.pageLimitType}`);
    }
    if (!VALID_BLINDINGS.has(hg.blinding)) {
      errors.push(`${tag} Invalid hardGates.blinding: ${hg.blinding}`);
    }
    if (!Array.isArray(hg.forbiddenLatexPackages)) {
      errors.push(`${tag} hardGates.forbiddenLatexPackages must be an array`);
    }
    if (!Array.isArray(hg.mandatorySections)) {
      errors.push(`${tag} hardGates.mandatorySections must be an array`);
    }
    if (!VALID_REBUTTAL_MODELS.has(hg.rebuttalModel)) {
      errors.push(`${tag} Invalid hardGates.rebuttalModel: ${hg.rebuttalModel}`);
    }
    if (!VALID_ARTIFACT_POLICIES.has(hg.artifactEvaluation)) {
      errors.push(`${tag} Invalid hardGates.artifactEvaluation: ${hg.artifactEvaluation}`);
    }

    // Review form
    const rf = v.reviewForm || {};
    if (!Array.isArray(rf.sections) || rf.sections.length < 3) {
      errors.push(`${tag} reviewForm.sections must contain at least 3 sections`);
    }
    if (!rf.primaryRating || !Array.isArray(rf.primaryRating.scale) || rf.primaryRating.scale.length < 2) {
      errors.push(`${tag} reviewForm.primaryRating.scale invalid`);
    }
    if (!Array.isArray(rf.subscores) || rf.subscores.length < 1) {
      errors.push(`${tag} reviewForm.subscores must contain at least 1 subscore`);
    }
    if (!Array.isArray(rf.confidenceScale) || rf.confidenceScale.length < 2) {
      errors.push(`${tag} reviewForm.confidenceScale invalid`);
    }
    if (!Array.isArray(rf.decisionTiers) || rf.decisionTiers.length < 2) {
      errors.push(`${tag} reviewForm.decisionTiers must contain at least 2 tiers`);
    }

    const fp = computeReviewFormFingerprint(v);
    if (formHashes.has(fp)) {
      errors.push(`${tag} Duplicate reviewForm schema matches "${formHashes.get(fp)}"`);
    } else {
      formHashes.set(fp, v.id);
    }

    // Community culture
    const cc = v.communityCulture || {};
    if (!Array.isArray(cc.unwrittenNorms) || cc.unwrittenNorms.length < 1) {
      errors.push(`${tag} communityCulture.unwrittenNorms empty`);
    }
    if (!Array.isArray(cc.fatalRejectionTriggers) || cc.fatalRejectionTriggers.length < 1) {
      errors.push(`${tag} communityCulture.fatalRejectionTriggers empty`);
    }
    if (!Array.isArray(cc.championTriggers) || cc.championTriggers.length < 1) {
      errors.push(`${tag} communityCulture.championTriggers empty`);
    }
    const arc = cc.storytellingArc || {};
    if (!arc.openingMove) errors.push(`${tag} Missing storytellingArc.openingMove`);
    if (!Array.isArray(arc.requiredNarrativeBeats) || arc.requiredNarrativeBeats.length < 2) {
      errors.push(`${tag} storytellingArc.requiredNarrativeBeats must have >= 2 beats`);
    }
    if (!Array.isArray(arc.classicPitfalls) || arc.classicPitfalls.length < 1) {
      errors.push(`${tag} storytellingArc.classicPitfalls empty`);
    }
  }

  return {
    valid: errors.length === 0,
    venueCount: reg.venueList.length,
    subfieldCount: reg.souls.size,
    publisherCount: reg.publishers.size,
    uniqueReviewFormCount: formHashes.size,
    staleCount: staleVenues.length,
    staleVenues,
    errors,
    warnings,
  };
}
