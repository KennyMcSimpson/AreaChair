import { redactSecrets } from '../core/redact.mjs';

const PREPROCESSOR_VAR_OR_CLASS_RE = /\b(?:StandardScaler|MinMaxScaler|RobustScaler|MaxAbsScaler|Normalizer|QuantileTransformer|PowerTransformer|SimpleImputer|KNNImputer|IterativeImputer|PCA|TruncatedSVD|FastICA|LDA|LinearDiscriminantAnalysis|TfidfVectorizer|CountVectorizer|HashingVectorizer|SelectKBest|SelectPercentile|SelectFromModel|RFE|RFECV|LabelEncoder|OneHotEncoder|OrdinalEncoder|KBinsDiscretizer|PolynomialFeatures|scaler|imputer|pca|svd|vectorizer|tfidf|encoder|selector|normalizer|preprocessor)\b/i;

const OVERSAMPLER_RE = /\b(?:SMOTE|BorderlineSMOTE|ADASYN|SVMSMOTE|RandomOverSampler|RandomUnderSampler|SMOTETomek|SMOTEENN|smote|adasyn|oversampler)\b/i;

const SPLIT_CALL_RE = /\b(?:train_test_split|KFold|StratifiedKFold|GroupKFold|StratifiedGroupKFold|RepeatedKFold|RepeatedStratifiedKFold|ShuffleSplit|StratifiedShuffleSplit|GroupShuffleSplit|TimeSeriesSplit|LeaveOneOut|LeaveOneGroupOut|cross_val_score|cross_validate|cross_val_predict|createDataPartition)\s*\(/;

const GROUP_SPLIT_RE = /\b(?:GroupKFold|StratifiedGroupKFold|GroupShuffleSplit|LeaveOneGroupOut|LeavePGroupsOut|PredefinedSplit|group_split|group_kfold)\b/i;

const SUBJECT_ID_RE = /\b(?:subject_?ids?|patient_?ids?|participant_?ids?|session_?ids?|subj_?ids?|speaker_?ids?|donor_?ids?|hospital_?ids?|site_?ids?|user_?ids?|recording_?ids?)\b/i;

const PERSONAL_PATH_RE = /(?:['"`])(?:[A-Za-z]:\\Users\\[^\\'"`\s]+\\|\/Users\/[^/'"`\s]+\/|\/home\/[^/'"`\s]+\/)/;

function stripLineComment(line, language) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '\\' && (inSingle || inDouble)) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble) {
      return line.slice(0, i);
    }
  }
  return line;
}

function normalizeInputFiles(codeFiles) {
  if (!codeFiles) return [];
  if (typeof codeFiles === 'string') {
    return [{ path: 'snippet.py', language: 'python', content: codeFiles }];
  }
  if (!Array.isArray(codeFiles)) {
    return [codeFiles];
  }
  return codeFiles.filter((f) => f && typeof f.content === 'string');
}

function scanSingleFile(fileObj) {
  const filePath = fileObj.path || 'unknown.py';
  const language = (fileObj.language || (filePath.toLowerCase().endsWith('.r') ? 'r' : 'python')).toLowerCase();
  const rawLines = fileObj.content.split(/\r?\n/);
  const findings = [];

  const usesPipeline = /\b(?:Pipeline|make_pipeline|ColumnTransformer)\s*\(/.test(fileObj.content);

  let firstSplitLine = -1;
  let hasRandomSplit = false;
  let hasGroupSplit = false;
  let firstSubjectLine = -1;
  let subjectColName = null;

  const preSplitFitLines = [];
  const preSplitGlobalNormLines = [];
  const preSplitOversampleLines = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineNo = i + 1;
    const rawLine = rawLines[i];
    const code = stripLineComment(rawLine, language);

    // Track split calls
    if (SPLIT_CALL_RE.test(code)) {
      if (firstSplitLine === -1) firstSplitLine = lineNo;
      if (/\b(?:train_test_split|KFold|StratifiedKFold|ShuffleSplit|StratifiedShuffleSplit)\s*\(/.test(code)) {
        hasRandomSplit = true;
      }
    }
    if (GROUP_SPLIT_RE.test(code)) {
      hasGroupSplit = true;
    }

    // Track subject / patient identifiers
    const subjMatch = SUBJECT_ID_RE.exec(code);
    if (subjMatch && firstSubjectLine === -1) {
      firstSubjectLine = lineNo;
      subjectColName = subjMatch[0];
    }

    // 1. Pre-split fit_transform / fit on preprocessors
    if (
      language === 'python' &&
      /\.(?:fit_transform|fit)\s*\(/.test(code) &&
      PREPROCESSOR_VAR_OR_CLASS_RE.test(code) &&
      !/\b(?:X_train|train_X|x_train|train_data|train_df|df_train|tr_x)\b/i.test(code) &&
      !(usesPipeline && /\b(?:pipe|pipeline)\s*\.\s*fit/i.test(code))
    ) {
      preSplitFitLines.push({ lineNo, excerpt: code.trim() });
    }

    // R pre-split preprocessing: preProcess() or scale() before createDataPartition()
    if (
      language === 'r' &&
      /\b(?:preProcess|scale)\s*\(/.test(code) &&
      !/\btrain\b/i.test(code)
    ) {
      preSplitFitLines.push({ lineNo, excerpt: code.trim() });
    }

    // 2. Global normalization before split: X = (X - X.mean()) / X.std() or np.mean(X)
    if (
      /(?:\bX\b|\bfeatures\b|\bdata\b)\s*=\s*\(\s*(?:\bX\b|\bfeatures\b|\bdata\b)\s*-\s*(?:np\.mean|(?:\bX\b|\bfeatures\b|\bdata\b)\.mean)/.test(code)
    ) {
      preSplitGlobalNormLines.push({ lineNo, excerpt: code.trim() });
    }

    // 3. Oversampling (SMOTE / ADASYN) before split
    if (
      /\.(?:fit_resample|fit_sample)\s*\(/.test(code) &&
      (OVERSAMPLER_RE.test(code) || OVERSAMPLER_RE.test(fileObj.content)) &&
      !/\b(?:X_train|train_X|x_train)\b/i.test(code)
    ) {
      preSplitOversampleLines.push({ lineNo, excerpt: code.trim() });
    }

    // 4. Direct .fit() or .fit_transform() called on test set!
    if (/\.(?:fit_transform|fit|fit_resample)\s*\(\s*(?:X_test|test_X|x_test|test_data|test_df|df_test|test_features)\b/i.test(code)) {
      findings.push({
        code: 'TEST_SET_FIT_LEAKAGE',
        severity: 'BLOCKER',
        file: filePath,
        line: lineNo,
        excerpt: code.trim().slice(0, 160),
        message: 'Transformer or model is fitted directly on test data instead of applying .transform() fitted on training data.',
        remediation: 'Fit strictly on the training split and call .transform(X_test) or .predict(X_test) on held-out test data.',
      });
    }

    // 5. Validation / early stopping / model selection on test set
    if (
      /\b(?:validation_data|val_data|eval_set)\s*=\s*[\[(]\s*\(?\s*(?:X_test|test_X|x_test|test_loader|test_ds|test_dataset)\b/i.test(code) ||
      /\bif\s+[^#\n]*\b(?:test_acc|test_auc|test_f1|test_loss|test_score)\b[^#\n]*[<>]=?\s*best/i.test(code)
    ) {
      findings.push({
        code: 'TEST_SET_SELECTION_LEAKAGE',
        severity: 'BLOCKER',
        file: filePath,
        line: lineNo,
        excerpt: code.trim().slice(0, 160),
        message: 'Held-out test set appears to be used for early stopping, validation, or checkpoint/model selection.',
        remediation: 'Use a separate validation split or nested cross-validation for model selection; evaluate on the test set once.',
      });
    }

    // 6. Seed cherry-picking hints
    if (
      /\b(?:best_seed|lucky_seed|winning_seed)\b/i.test(rawLine) ||
      (/\bfor\s+seed\s+in\b/i.test(code) && /\b(?:best_acc|best_score|max_acc|best_f1)\b/i.test(fileObj.content))
    ) {
      findings.push({
        code: 'SEED_CHERRY_PICKING',
        severity: 'WARNING',
        file: filePath,
        line: lineNo,
        excerpt: rawLine.trim().slice(0, 160),
        message: 'Possible random seed selection / cherry-picking pattern detected.',
        remediation: 'Report mean and standard deviation (or confidence intervals) across all evaluated random seeds rather than the best single seed.',
      });
    }

    // 7. Embedded secrets in code
    if (rawLine.trim().length >= 12) {
      const redacted = redactSecrets(rawLine);
      if (redacted !== rawLine) {
        findings.push({
          code: 'HARDCODED_SECRET',
          severity: 'BLOCKER',
          file: filePath,
          line: lineNo,
          excerpt: redacted.trim().slice(0, 140),
          message: 'Hardcoded credential or API key detected in supplementary code.',
          remediation: 'Remove credentials from source code, rotate compromised keys, and read secrets via environment variables.',
        });
      }
    }

    // 8. Hardcoded OS user home directory paths (reproducibility + double-blind leak risk)
    if (PERSONAL_PATH_RE.test(code)) {
      findings.push({
        code: 'HARDCODED_PERSONAL_PATH',
        severity: 'WARNING',
        file: filePath,
        line: lineNo,
        excerpt: code.trim().slice(0, 160),
        message: 'Hardcoded local user home directory path breaks reproducibility and can leak author identity in double-blind review.',
        remediation: 'Replace absolute home directory paths with CLI arguments, relative paths, or environment variables.',
      });
    }
  }

  // Evaluate pre-split findings against split line position
  if (firstSplitLine > 0) {
    for (const hit of preSplitFitLines) {
      if (hit.lineNo < firstSplitLine) {
        findings.push({
          code: 'PRE_SPLIT_FIT_TRANSFORM',
          severity: 'BLOCKER',
          file: filePath,
          line: hit.lineNo,
          excerpt: hit.excerpt.slice(0, 160),
          message: `Preprocessing fit/fit_transform on line ${hit.lineNo} occurs before train/test split on line ${firstSplitLine} (data leakage).`,
          remediation: 'Split the dataset first, or wrap preprocessing inside sklearn.pipeline.Pipeline fitted only on training folds.',
        });
      }
    }
    for (const hit of preSplitGlobalNormLines) {
      if (hit.lineNo < firstSplitLine) {
        findings.push({
          code: 'PRE_SPLIT_GLOBAL_NORM',
          severity: 'BLOCKER',
          file: filePath,
          line: hit.lineNo,
          excerpt: hit.excerpt.slice(0, 160),
          message: `Global dataset normalization on line ${hit.lineNo} uses full-dataset statistics before split on line ${firstSplitLine}.`,
          remediation: 'Compute mean and standard deviation exclusively on the training fold and apply them to validation/test folds.',
        });
      }
    }
    for (const hit of preSplitOversampleLines) {
      if (hit.lineNo < firstSplitLine) {
        findings.push({
          code: 'PRE_SPLIT_OVERSAMPLING',
          severity: 'BLOCKER',
          file: filePath,
          line: hit.lineNo,
          excerpt: hit.excerpt.slice(0, 160),
          message: `Resampling/SMOTE on line ${hit.lineNo} is applied before train/test split on line ${firstSplitLine}, leaking synthetic neighbors into test.`,
          remediation: 'Apply oversampling exclusively inside each training fold after splitting.',
        });
      }
    }
  }

  // Evaluate missing group split when subject/patient IDs are present
  if (firstSubjectLine > 0 && hasRandomSplit && !hasGroupSplit) {
    findings.push({
      code: 'MISSING_GROUP_SPLIT',
      severity: 'BLOCKER',
      file: filePath,
      line: firstSplitLine > 0 ? firstSplitLine : firstSubjectLine,
      excerpt: `Detected "${subjectColName}" alongside ungrouped split without GroupKFold/GroupShuffleSplit.`,
      message: `Grouped entity identifier ("${subjectColName}") detected alongside ungrouped random splitting — samples from the same subject/patient may appear in both train and test.`,
      remediation: 'Use GroupKFold, StratifiedGroupKFold, GroupShuffleSplit, or LeaveOneGroupOut keyed on the subject/patient/session identifier.',
    });
  }

  return findings;
}

/**
 * Static leakage and hygiene scanner for Python, R, and Jupyter notebook code files.
 */
export function scanCodeForLeakage(codeFiles) {
  const files = normalizeInputFiles(codeFiles);
  const findings = [];

  for (const fileObj of files) {
    findings.push(...scanSingleFile(fileObj));
  }

  const blockers = findings.filter((f) => f.severity === 'BLOCKER').length;
  const warnings = findings.filter((f) => f.severity === 'WARNING').length;

  return {
    filesScanned: files.length,
    blockers,
    warnings,
    findings,
  };
}
