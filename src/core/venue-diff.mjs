import { getVenue } from './registry.mjs';

function setDiff(targetList, sourceList) {
  const sourceSet = new Set((sourceList || []).map((s) => String(s).toLowerCase()));
  return (targetList || []).filter((item) => !sourceSet.has(String(item).toLowerCase()));
}

function setIntersect(aList, bList) {
  const bSet = new Set((bList || []).map((s) => String(s).toLowerCase()));
  return (aList || []).filter((item) => bSet.has(String(item).toLowerCase()));
}

function summarizeVenue(v) {
  return {
    id: v.id,
    name: v.name,
    fullName: v.fullName,
    kind: v.kind,
    isHybridJournalConference: v.isHybridJournalConference,
    subfield: v.subfield,
    subfieldDisplayName: v.subfieldDisplayName,
    stylometrySubfield: v.stylometrySubfield,
    publisher: v.publisher,
    publisherName: v.publisherName,
    platform: v.platform,
    rankings: v.rankings,
  };
}

function describePageCap(hg) {
  if (hg.pageLimitType === 'word_limit' && hg.maxWords) {
    return `${hg.maxWords} words (${hg.pageLimitType})`;
  }
  if (hg.maxBodyPages === null) {
    return 'No hard page limit (archival)';
  }
  return `${hg.maxBodyPages} pages (${hg.pageLimitType})`;
}

/**
 * Computes a complete structural, formatting, workflow, and narrative retargeting diff
 * between any two registered CS CORE A/A* venues.
 */
export function diffVenues(fromId, toId, rootDir) {
  const fromVenue = getVenue(fromId, rootDir);
  if (!fromVenue) {
    const err = new Error(`Unknown source venue: "${fromId}"`);
    err.code = 'VENUE_NOT_FOUND';
    throw err;
  }
  const toVenue = getVenue(toId, rootDir);
  if (!toVenue) {
    const err = new Error(`Unknown target venue: "${toId}"`);
    err.code = 'VENUE_NOT_FOUND';
    throw err;
  }

  const fromHg = fromVenue.hardGates;
  const toHg = toVenue.hardGates;
  const checklist = [];

  // 1. Kind & Extension Transition (conference <-> journal)
  const kindTransitionType = `${fromVenue.kind}_to_${toVenue.kind}`;
  const kindChanged = fromVenue.kind !== toVenue.kind;
  let extensionRequirement = {
    required: false,
    prohibited: false,
    minNewContentPct: 0,
    note: 'Same publication kind; no conference-to-journal extension delta rule applies.',
  };

  if (fromVenue.kind === 'conference' && toVenue.kind === 'journal') {
    if (toHg.conferenceExtensionAllowed === false) {
      extensionRequirement = {
        required: false,
        prohibited: true,
        minNewContentPct: null,
        note: `${toVenue.name} explicitly prohibits submissions that extend previously published conference papers.`,
      };
      checklist.push({
        priority: 'P0',
        category: 'policy_blocker',
        action: `STOP: ${toVenue.name} forbids extending published conference papers`,
        detail: extensionRequirement.note,
      });
    } else {
      const pct = toHg.extensionRequirementPct || 30;
      extensionRequirement = {
        required: true,
        prohibited: false,
        minNewContentPct: pct,
        note: `Extending a ${fromVenue.name} conference paper to ${toVenue.name} requires >=${pct}% substantive new technical content (new methodology, proofs, or large-scale experiments) plus an explicit Extension Delta Cover Letter.`,
      };
      checklist.push({
        priority: 'P0',
        category: 'journal_extension',
        action: `Add >=${pct}% substantive new technical content and Extension Cover Letter`,
        detail: extensionRequirement.note,
      });
    }
  } else if (fromVenue.kind === 'journal' && toVenue.kind === 'conference') {
    extensionRequirement = {
      required: false,
      prohibited: false,
      minNewContentPct: 0,
      note: `Moving from archival journal (${fromVenue.name}) to conference (${toVenue.name}) requires distilling the manuscript into one sharp falsifiable thesis fitting the conference page limit; verify dual-submission and prior-publication rules.`,
    };
    checklist.push({
      priority: 'P1',
      category: 'scope_compression',
      action: `Compress archival scope into a tight ${toVenue.name} conference thesis`,
      detail: extensionRequirement.note,
    });
  }

  // 2. Page / Word Cap Delta
  const pageDelta =
    typeof fromHg.maxBodyPages === 'number' && typeof toHg.maxBodyPages === 'number'
      ? toHg.maxBodyPages - fromHg.maxBodyPages
      : null;

  const lengthDelta = {
    fromCap: describePageCap(fromHg),
    toCap: describePageCap(toHg),
    fromMaxBodyPages: fromHg.maxBodyPages,
    toMaxBodyPages: toHg.maxBodyPages,
    fromMaxWords: fromHg.maxWords,
    toMaxWords: toHg.maxWords,
    fromPageLimitType: fromHg.pageLimitType,
    toPageLimitType: toHg.pageLimitType,
    pageDelta,
    direction:
      pageDelta === null
        ? fromHg.pageLimitType !== toHg.pageLimitType
          ? 'limit_model_changed'
          : 'open_or_unchanged'
        : pageDelta < 0
          ? 'shrink'
          : pageDelta > 0
            ? 'expand'
            : 'same_page_count',
  };

  if (pageDelta !== null && pageDelta < 0) {
    checklist.push({
      priority: 'P0',
      category: 'length_cut',
      action: `Cut body by ${Math.abs(pageDelta)} page(s) (${fromHg.maxBodyPages}p -> ${toHg.maxBodyPages}p)`,
      detail: `Target ${toVenue.name} enforces ${lengthDelta.toCap}; tighten prose and move secondary proofs/tables to supplementary material rather than hacking spacing.`,
    });
  } else if (pageDelta !== null && pageDelta > 0) {
    checklist.push({
      priority: 'P1',
      category: 'length_expansion',
      action: `Expand technical depth for ${toVenue.name} (+${pageDelta} pages available: ${fromHg.maxBodyPages}p -> ${toHg.maxBodyPages}p)`,
      detail: `Target limit is ${lengthDelta.toCap}; use additional room for full protocol details, deeper ablations, theoretical analysis, or failure-mode studies.`,
    });
  } else if (fromHg.pageLimitType !== toHg.pageLimitType) {
    checklist.push({
      priority: 'P1',
      category: 'length_model',
      action: `Adapt to new length policy (${lengthDelta.fromCap} -> ${lengthDelta.toCap})`,
      detail: `${toVenue.name} enforces ${toHg.pageLimitType} instead of ${fromHg.pageLimitType}.`,
    });
  }

  // 3. Column, Template & Forbidden LaTeX Packages Shift
  const newlyForbiddenPackages = setDiff(toHg.forbiddenLatexPackages, fromHg.forbiddenLatexPackages);
  const liftedPackages = setDiff(fromHg.forbiddenLatexPackages, toHg.forbiddenLatexPackages);
  const columnsChanged = fromHg.columns !== toHg.columns;
  const templateChanged = fromHg.template !== toHg.template;

  const formatShift = {
    columnsChanged,
    fromColumns: fromHg.columns,
    toColumns: toHg.columns,
    templateChanged,
    fromTemplate: fromHg.template,
    toTemplate: toHg.template,
    newlyForbiddenLatexPackages: newlyForbiddenPackages,
    liftedLatexPackages: liftedPackages,
  };

  if (templateChanged || columnsChanged) {
    checklist.push({
      priority: 'P1',
      category: 'template_layout',
      action: `Migrate LaTeX class (${fromHg.template} [${fromHg.columns}-col] -> ${toHg.template} [${toHg.columns}-col])`,
      detail: columnsChanged
        ? `Column layout flips from ${fromHg.columns}-column to ${toHg.columns}-column; re-layout all wide figures, tables, and multi-line equations.`
        : `Switch document class from ${fromHg.template} to ${toHg.template} and re-verify margins and bibliography style.`,
    });
  }
  if (newlyForbiddenPackages.length > 0) {
    checklist.push({
      priority: 'P0',
      category: 'forbidden_packages',
      action: `Remove newly forbidden LaTeX packages: ${newlyForbiddenPackages.join(', ')}`,
      detail: `${toVenue.name} strictly bans these packages; leaving them in preamble risks automated desk rejection.`,
    });
  }

  // 4. Blinding Flip
  const blindingChanged = fromHg.blinding !== toHg.blinding;
  let blindingAction = 'Blinding policy unchanged; maintain current anonymization hygiene.';
  if (fromHg.blinding === 'double-blind' && toHg.blinding === 'single-blind') {
    blindingAction = `Restore author names, affiliations, funding acknowledgments, and direct public repository URLs (moving from double-blind ${fromVenue.name} to single-blind ${toVenue.name}).`;
  } else if (fromHg.blinding === 'single-blind' && toHg.blinding === 'double-blind') {
    blindingAction = `Anonymize author block, acknowledgments, self-identifying citations, PDF metadata, and GitHub/artifact links (moving from single-blind ${fromVenue.name} to double-blind ${toVenue.name}).`;
  } else if (blindingChanged) {
    blindingAction = `Update blinding from ${fromHg.blinding} to ${toHg.blinding} per ${toVenue.name} CFP instructions.`;
  }

  const blindingFlip = {
    changed: blindingChanged,
    from: fromHg.blinding,
    to: toHg.blinding,
    action: blindingAction,
  };

  if (blindingChanged) {
    checklist.push({
      priority: toHg.blinding === 'double-blind' ? 'P0' : 'P1',
      category: 'blinding',
      action: `Update anonymization (${fromHg.blinding} -> ${toHg.blinding})`,
      detail: blindingAction,
    });
  }

  // 5. Mandatory Sections Delta
  const addedSections = setDiff(toHg.mandatorySections, fromHg.mandatorySections);
  const removedSections = setDiff(fromHg.mandatorySections, toHg.mandatorySections);
  const retainedSections = setIntersect(toHg.mandatorySections, fromHg.mandatorySections);

  const mandatorySections = {
    added: addedSections,
    removed: removedSections,
    retained: retainedSections,
  };

  if (addedSections.length > 0) {
    checklist.push({
      priority: 'P0',
      category: 'mandatory_sections',
      action: `Add newly mandatory ${toVenue.name} section(s): ${addedSections.join(', ')}`,
      detail: `Omitting mandatory sections at ${toVenue.name} causes desk rejection or automatic soundness penalties.`,
    });
  }

  // 6. Review Form, Rebuttal & Artifact Workflow Shift
  const workflowShift = {
    platformChanged: fromVenue.platform !== toVenue.platform,
    fromPlatform: fromVenue.platform,
    toPlatform: toVenue.platform,
    rebuttalModelChanged: fromHg.rebuttalModel !== toHg.rebuttalModel,
    fromRebuttalModel: fromHg.rebuttalModel,
    toRebuttalModel: toHg.rebuttalModel,
    artifactEvaluationChanged: fromHg.artifactEvaluation !== toHg.artifactEvaluation,
    fromArtifactEvaluation: fromHg.artifactEvaluation,
    toArtifactEvaluation: toHg.artifactEvaluation,
    fromRatingScale: {
      name: fromVenue.reviewForm.primaryRating.name,
      scale: fromVenue.reviewForm.primaryRating.scale,
      acceptThreshold: fromVenue.reviewForm.primaryRating.acceptThreshold,
    },
    toRatingScale: {
      name: toVenue.reviewForm.primaryRating.name,
      scale: toVenue.reviewForm.primaryRating.scale,
      acceptThreshold: toVenue.reviewForm.primaryRating.acceptThreshold,
    },
    toSubscores: toVenue.reviewForm.subscores.map((s) => ({
      key: s.key,
      label: s.label,
      scale: s.scale,
    })),
    toDecisionTiers: toVenue.reviewForm.decisionTiers,
    toSpecialMandatoryFields: toVenue.reviewForm.specialMandatoryFields,
    toWorkflowNotes: toVenue.reviewForm.workflowNotes,
  };

  if (toHg.artifactEvaluation === 'mandatory' && fromHg.artifactEvaluation !== 'mandatory') {
    checklist.push({
      priority: 'P0',
      category: 'artifact_evaluation',
      action: `Prepare mandatory Open Science / replication artifact for ${toVenue.name}`,
      detail: `${toVenue.name} enforces mandatory artifact availability (upgraded from ${fromHg.artifactEvaluation} at ${fromVenue.name}).`,
    });
  }
  if (toHg.rebuttalModel === 'none' && fromHg.rebuttalModel !== 'none') {
    checklist.push({
      priority: 'P0',
      category: 'review_workflow',
      action: `Zero-rebuttal binary review: make ${toVenue.name} submission 100% self-contained upfront`,
      detail: `${toVenue.name} has NO rebuttal or R&R cycle; every proof and clarification must be airtight on Day 1.`,
    });
  } else if (workflowShift.rebuttalModelChanged) {
    checklist.push({
      priority: 'P1',
      category: 'review_workflow',
      action: `Adjust revision strategy (${fromHg.rebuttalModel} -> ${toHg.rebuttalModel})`,
      detail: (toVenue.reviewForm.workflowNotes && toVenue.reviewForm.workflowNotes.rebuttal) || `Target uses ${toHg.rebuttalModel}.`,
    });
  }

  // 7. Community Culture, New Fatal Triggers & Storytelling Narrative Shift
  const subfieldChanged = fromVenue.subfield !== toVenue.subfield;
  const stylometryChanged = fromVenue.stylometrySubfield !== toVenue.stylometrySubfield;
  const newFatalRejectionTriggers = setDiff(
    toVenue.communityCulture.fatalRejectionTriggers,
    fromVenue.communityCulture.fatalRejectionTriggers
  );

  const cultureAndStorytellingShift = {
    subfieldChanged,
    fromSubfield: fromVenue.subfield,
    toSubfield: toVenue.subfield,
    stylometryChanged,
    fromStylometrySubfield: fromVenue.stylometrySubfield,
    toStylometrySubfield: toVenue.stylometrySubfield,
    newFatalRejectionTriggers,
    toChampionTriggers: toVenue.communityCulture.championTriggers,
    toUnwrittenNorms: toVenue.communityCulture.unwrittenNorms,
    storytellingShift: {
      fromOpeningMove: fromVenue.communityCulture.storytellingArc.openingMove,
      toOpeningMove: toVenue.communityCulture.storytellingArc.openingMove,
      toRequiredNarrativeBeats: toVenue.communityCulture.storytellingArc.requiredNarrativeBeats,
      toIntroductionBlueprint: toVenue.communityCulture.storytellingArc.introductionBlueprint,
      toClassicPitfalls: toVenue.communityCulture.storytellingArc.classicPitfalls,
    },
  };

  if (subfieldChanged || stylometryChanged) {
    checklist.push({
      priority: 'P1',
      category: 'storytelling_and_voice',
      action: `Reframe narrative arc & prose voice (${fromVenue.subfield} -> ${toVenue.subfield})`,
      detail: `Re-anchor Section 1 opening move to ${toVenue.name} norms: ${toVenue.communityCulture.storytellingArc.openingMove}`,
    });
  } else {
    checklist.push({
      priority: 'P2',
      category: 'storytelling_and_voice',
      action: `Tune narrative beats and Champion triggers for ${toVenue.name}`,
      detail: `Target Champion trigger: ${toVenue.communityCulture.championTriggers[0] || 'Align tightly with venue culture.'}`,
    });
  }

  if (newFatalRejectionTriggers.length > 0) {
    checklist.push({
      priority: 'P1',
      category: 'fatal_triggers',
      action: `Audit manuscript against ${newFatalRejectionTriggers.length} new ${toVenue.name} fatal rejection trigger(s)`,
      detail: `Top target trigger: ${newFatalRejectionTriggers[0]}`,
    });
  }

  // Sort checklist P0 -> P1 -> P2
  const priorityOrder = { P0: 0, P1: 1, P2: 2 };
  checklist.sort((a, b) => (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9));

  return {
    schemaVersion: '1.0.0',
    from: summarizeVenue(fromVenue),
    to: summarizeVenue(toVenue),
    sameVenue: fromVenue.id === toVenue.id,
    kindTransition: {
      type: kindTransitionType,
      changed: kindChanged,
      extensionRequirement,
    },
    lengthDelta,
    formatShift,
    blindingFlip,
    mandatorySections,
    workflowAndReviewShift: workflowShift,
    cultureAndStorytellingShift,
    migrationChecklist: checklist,
  };
}
