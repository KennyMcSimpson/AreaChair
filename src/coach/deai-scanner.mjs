import {
  detectSnakeOilEvasion,
  extractFidelityLocks,
  loadFrozenDataJson,
  resolveBaselineSubfield,
} from './deai-protocol.mjs';

const LIGATURE_MAP = Object.freeze({
  '\uFB00': 'ff',
  '\uFB01': 'fi',
  '\uFB02': 'fl',
  '\uFB03': 'ffi',
  '\uFB04': 'ffl',
  '\uFB05': 'st',
  '\uFB06': 'st',
});

const ABBREV_PROTECT_RE = /\b(?:e\.g|i\.e|et\s+al|vs|cf|etc|fig|figs|eq|eqs|sec|secs|tab|tabs|al|dr|prof|mr|mrs|ms|no|vol|pp|approx|resp|incl|ref|refs|def|thm|lem|prop|cor|alg|ch|st|w\.r\.t|w\.l\.o\.g|s\.t)\./gi;
const WORD_RE = /[A-Za-z]+(?:['-][A-Za-z]+)*/g;
const PASSIVE_RE = /\b(?:is|are|was|were|be|been|being)\s+(?:[a-z]+ly\s+)?(?:[a-z]{3,}ed|shown|given|known|seen|made|done|built|found|drawn|taken|driven|chosen|written|proven|held|kept|left|set|run|put|led|sent|spent|meant|split|bound|broken|caught|fed|felt|fought|grown|heard|hidden|hit|hung|hurt|laid|lost|met|paid|read|ridden|risen|said|sold|shaken|shot|shut|slept|spoken|spread|stood|stolen|struck|swept|swung|taught|thought|thrown|told|understood|worn|won|wound)\b/gi;
const FIRST_PERSON_WE_RE = /\b(?:we|our|ours|ourselves|us)\b/gi;
const CLAIM_RE = /\b(?:outperform(?:s|ed|ing)?|superior|significantly|substantially|dramatically|state[- ]of[- ]the[- ]art|achiev(?:e|es|ed|ing)|prov(?:e|es|ed|ing)|guarante(?:e|es|ed|ing)|optimal(?:ly|ity)?|exact(?:ly)?|eliminat(?:e|es|ed|ing)|novel|first\s+(?:to|ever|known|system|method|algorithm|framework)|speedups?|faster|reduc(?:e|es|ed|ing)|improv(?:e|es|ed|ing|ement|ements)|demonstrat(?:e|es|ed|ing)|confirm(?:s|ed|ing)?|establish(?:es|ed|ing)?)\b/gi;
const HEDGE_RE = /\b(?:may|might|could|suggest(?:s|ed|ing)?|appear(?:s|ed)?|seem(?:s|ed)?|potential(?:ly)?|likely|unlikely|often|typically|generally|usually|approximately|roughly|tend(?:s|ed)?|indicat(?:e|es|ed|ing)|believe(?:s|d)?|assum(?:e|es|ed|ing)|limitations?|caveats?|trade[- ]?offs?|partially|relatively|sometimes|in\s+practice|can\s+(?:be|lead|cause|help|enable))\b/gi;

// Tracked markers calibrated on pre-2023 clean CS corpus + 22,799 ICLR 2018-2024 abstracts.
// Tier 1 = confirmed cross-area post-2023 surge markers (FPR <= 0.35%, lift >= 4x);
// Tier 2 = pre-existing CS idioms (never sole AI proof!).
const EMPIRICAL_MARKER_SPECS = Object.freeze([
  { id: 'delve', tier: 1, re: /\bdelv(?:e|es|ed|ing)\b/gi },
  { id: 'tapestry', tier: 1, re: /\btapestr(?:y|ies)\b/gi },
  { id: 'pivotal', tier: 1, re: /\bpivotal(?:ly)?(?!\s+(?:test|quantit|statistic|distribution))\b/gi },
  { id: 'showcase', tier: 1, re: /\bshowcas(?:e|es|ed|ing)\b/gi },
  { id: 'underscore', tier: 1, re: /\bunderscor(?:e|es|ed|ing)\b/gi },
  { id: 'meticulous', tier: 1, re: /\bmeticulous(?:ly)?\b/gi },
  { id: 'intricate', tier: 1, re: /\bintricat(?:e|ely|eness)\b/gi },
  { id: 'innovative', tier: 1, re: /\binnovativ(?:e|ely)\b/gi },
  { id: 'encompass', tier: 1, re: /\bencompass(?:es|ed|ing)?\b/gi },
  { id: 'advancements', tier: 1, re: /\badvancements\b/gi },
  { id: 'predominantly', tier: 1, re: /\bpredominantly\b/gi },
  { id: 'exceptional', tier: 1, re: /\bexceptional(?:ly)?\b/gi },
  { id: 'necessitate', tier: 1, re: /\bnecessitat(?:e|es|ed|ing)\b/gi },
  { id: 'formidable', tier: 1, re: /\bformidable\b/gi },
  { id: 'adept', tier: 1, re: /\badept(?:ly)?\b/gi },
  { id: 'methodologies', tier: 1, re: /\bmethodologies\b/gi },
  { id: 'noteworthy', tier: 1, re: /\bnoteworthy\b/gi },
  { id: 'prowess', tier: 1, re: /\bprowess\b/gi },
  { id: 'illuminate', tier: 1, re: /\billuminat(?:e|es|ed|ing)\b/gi },
  { id: 'comprehensive', tier: 2, re: /\bcomprehensive(?:ly)?\b/gi },
  { id: 'landscape', tier: 2, re: /\b(?<!loss\s)(?<!energy\s)(?<!fitness\s)(?<!optimization\s)(?<!threat\s)landscapes?\b/gi },
  { id: 'foster', tier: 1, re: /\bfoster(?:s|ed|ing)?\b/gi },
  { id: 'realm', tier: 1, re: /\brealms?\b/gi },
  { id: 'notably', tier: 2, re: /\bnotably\b/gi },
  { id: 'furthermore', tier: 2, re: /\bfurthermore\b/gi },
  { id: 'moreover', tier: 2, re: /\bmoreover\b/gi },
  { id: 'leverage', tier: 2, re: /\bleverag(?:e|es|ed|ing)\b/gi },
  { id: 'utilize', tier: 2, re: /\butiliz(?:e|es|ed|ing|ation)\b/gi },
  { id: 'crucial', tier: 2, re: /\bcrucial\b/gi },
  { id: 'seamless', tier: 1, re: /\bseamless(?:ly)?\b/gi },
  { id: 'nuanced', tier: 1, re: /\bnuanc(?:e|ed|es)\b/gi },
  { id: 'enhance', tier: 2, re: /\benhanc(?:e|es|ed|ing|ement|ements)\b/gi },
  { id: 'facilitate', tier: 2, re: /\bfacilitat(?:e|es|ed|ing)\b/gi },
  { id: 'boast', tier: 1, re: /\bboast(?:s|ed|ing)?\b/gi },
  { id: 'paramount', tier: 1, re: /\bparamount\b/gi },
  { id: 'commendable', tier: 1, re: /\bcommendable\b/gi },
  { id: 'ever_evolving', tier: 1, re: /\bever[- ]evolving\b/gi },
  { id: 'groundbreaking', tier: 1, re: /\bgroundbreaking\b/gi },
  { id: 'unprecedented', tier: 1, re: /\bunprecedented\b/gi },
  { id: 'versatile', tier: 1, re: /\bversatil(?:e|ity)\b/gi },
  { id: 'streamline', tier: 1, re: /\bstreamlin(?:e|es|ed|ing)\b/gi },
  { id: 'harness', tier: 1, re: /\bharness(?:es|ed|ing)?\b/gi },
  { id: 'bolster', tier: 1, re: /\bbolster(?:s|ed|ing)?\b/gi },
  { id: 'multifaceted', tier: 1, re: /\bmultifaceted\b/gi },
  { id: 'holistic', tier: 1, re: /\bholistic(?:ally)?\b/gi },
  { id: 'cutting_edge', tier: 1, re: /\bcutting[- ]edge\b/gi },
  { id: 'surpass', tier: 1, re: /\bsurpass(?:es|ed|ing)?\b/gi },
  { id: 'empower', tier: 1, re: /\bempower(?:s|ed|ing)?\b/gi },
  { id: 'elevate', tier: 1, re: /\belevat(?:e|es|ed|ing)\b/gi },
  { id: 'tailored', tier: 2, re: /\btailor(?:s|ed|ing)?\b/gi },
  { id: 'paradigm_shift', tier: 1, re: /\bparadigm\s+shifts?\b/gi },
  { id: 'not_only_but_also', tier: 2, re: /\bnot\s+only\b[^.!?;]{1,120}\bbut\s+also\b/gi },
  { id: 'in_summary', tier: 2, re: /\bin\s+summary\b/gi },
  { id: 'plays_a_crucial_role', tier: 1, re: /\bplays?\s+a\s+(?:crucial|pivotal|vital|key|central)\s+role\b/gi },
  { id: 'bridges_the_gap', tier: 1, re: /\bbridg(?:e|es|ed|ing)\s+(?:the|this)\s+gap\b/gi },
  { id: 'sheds_light_on', tier: 1, re: /\bshed(?:s|ding)?\s+(?:new\s+)?light\s+on\b/gi },
  { id: 'paves_the_way', tier: 1, re: /\bpav(?:e|es|ed|ing)\s+the\s+way\b/gi },
  { id: 'valuable_insights', tier: 1, re: /\bvaluable\s+insights?\b/gi },
  { id: 'innovative_approach', tier: 1, re: /\binnovative\s+(?:approach|method|framework|solution|technique)\b/gi },
  { id: 'significant_advancements', tier: 1, re: /\bsignificant\s+advancements?\b/gi },
  { id: 'findings_reveal', tier: 1, re: /\bfindings\s+reveal\b/gi },
  { id: 'demonstrated_remarkable', tier: 1, re: /\bdemonstrat(?:e|es|ed|ing)\s+remarkable\b/gi },
  { id: 'novel_framework', tier: 2, re: /\bnovel\s+(?:framework|approach|method|architecture|paradigm)\b/gi },
  { id: 'significant_improvement', tier: 2, re: /\bsignificant(?:ly)?\s+improv(?:e|es|ed|ing|ement|ements)\b/gi },
  { id: 'it_is_worth_noting', tier: 1, re: /\bit\s+is\s+worth\s+noting\b/gi },
  { id: 'demonstrate_effectiveness', tier: 2, re: /\bdemonstrat(?:e|es|ed|ing)\s+the\s+effectiveness\b/gi },
  { id: 'promising_results', tier: 2, re: /\bpromising\s+(?:results?|performance)\b/gi },
  { id: 'real_world_applications', tier: 2, re: /\breal[- ]world\s+(?:applications?|scenarios?|settings?|tasks?)\b/gi },
  { id: 'remains_a_challenge', tier: 2, re: /\bremains?\s+(?:a|an)\s+(?:open|key|major|significant|fundamental|challenging)?\s*challenge\b/gi },
  { id: 'address_this_gap', tier: 2, re: /\baddress(?:es|ed|ing)?\s+(?:this|these|the)\s+(?:gap|limitation|limitations|challenge|challenges|issue|issues)\b/gi },
  { id: 'growing_interest', tier: 2, re: /\b(?:growing|increasing)\s+(?:interest|attention)\b/gi },
]);

const SIGNAL_REWRITE_GUIDANCE = Object.freeze({
  L1_EXCESS_POST2023_VERBS: 'Swap the promotional verb for a plain scientific verb (e.g., "study", "show", "test", "reduce", "isolate") and name the concrete mechanism or measured effect.',
  L1_EXCESS_POST2023_ADJECTIVES: 'Delete evaluative adjectives/adverbs ("crucially", "meticulous", "pivotal", "intricate") and let the exact experimental delta, ablation, or theorem statement carry the weight.',
  L1_EXCESS_METAPHOR_NOUNS: 'Replace journalistic metaphors ("tapestry", "landscape", "paradigm shift", "testament") with literal domain nouns naming the exact task, model family, or bottleneck.',
  L1_TIER2_DRIFT_STACKING: 'Keep at most one standard verb where needed and rewrite the surrounding stacked drift terms ("leverage", "utilize", "facilitate", "enhance") with plain active verbs ("use", "allow", "improve", "cut").',
  L1_COPULA_AVOIDANCE_PUFFERY: 'Replace inflated substitutes ("plays a crucial role in", "serves as a vital cornerstone") with "is" or a direct causal verb tied to a measured effect.',
  L1_SEAMLESS_HYPE_COLLOCATIONS: 'Replace frictionless marketing phrases ("seamlessly integrates", "exhibits superior performance") with how the component attaches, its constraints, and the exact metric delta.',
  L2_PROMOTIONAL_PARTICIPIAL_TAIL: 'Cut the trailing ", thereby enabling/underscoring..." clause or split it into a separate sentence stating a verifiable empirical result instead of a promotional gloss.',
  L2_NOMINALIZATION_CHAIN: 'Unpack abstract noun shells ("facilitates the optimization of") into a concrete subject performing an active verb ("optimizes", "stabilizes", "cuts").',
  L2_LOW_BURSTINESS_UNIFORM_CADENCE: 'Break the metronomic cadence: combine two closely linked setup sentences into one clause or isolate a crisp 8-12 word takeaway sentence with a concrete number or constraint.',
  L2_STAGED_ANTITHETICAL_CONTRAST: 'Remove the theatrical "not just X, it is Y" frame and state the concrete mechanism or failure cause directly in a single declarative sentence.',
  L2_FAKE_BALANCED_WHILE_OPENING: 'Replace repeated "While prior work..., challenges remain" openings with direct failure claims citing the exact baseline, condition, and drop.',
  L2_TRIADIC_RULE_OF_THREE_SPAM: 'Cut abstract three-item benefit lists ("accuracy, efficiency, and scalability") down to the specific 1-2 quantities you actually measure and report.',
  L2_SYNTACTIC_TEMPLATE_AND_OPENER_RECYCLING: 'Vary sentence openings by leading with the data artifact, equation, regime, or observed failure instead of repeating the same opening bigram.',
  L2_EM_DASH_AND_REVEAL_COLON_CLUTTER: 'Replace clustered em-dashes, ASCII "---" splices, or theatrical reveal colons (": a crucial milestone") with periods, commas, or direct main clauses.',
  L2_PARENTHETICAL_SUPPLEMENT_CLUTTER: 'Fold chatty parenthetical explanations or metric asides into the main sentence (keeping citations, math, acronyms, and CI/p-value tuples intact).',
  L2_STACKED_SEMICOLONS: 'Split semicolon-chained clauses into crisp standalone sentences so each step carries a single clear technical idea.',
  L2_INLINE_BOLD_BULLET_SPAM: 'Convert repetitive bold-lead bullet decks into analytical prose paragraphs (reserving one brief bullet list for Section 1 contributions if needed).',
  L2_FLAT_VOICE_REGISTER_MISMATCH: 'Restore section-appropriate CS agency: use direct active "we" + plain verb in Abstract/Intro/Results/Limitations rather than stiff "the proposed framework demonstrates".',
  L3_GRANDIOSE_MACRO_OPENING: 'Delete macro scene-setting ("In recent years...") and open straight with the concrete technical bottleneck, failure regime, or quantified cost.',
  L3_ANNOUNCEMENT_THROAT_CLEARING: 'Remove meta-narration ("It is worth noting that...", "In this section we delve into...") and start directly with the finding, table pointer, or claim.',
  L3_SYMMETRICAL_PARAGRAPH_TEMPLATE: 'Cut formulaic closing restatements ("Overall, these results demonstrate...") and end paragraphs on a concrete diagnostic observation, exception, or handoff.',
  L3_CONNECTIVE_SCAFFOLD_STACKING: 'Remove redundant sentence-initial adverbs ("Furthermore,", "Moreover,", "Additionally,") and let logical cause-and-effect order carry transitions.',
  L3_HOLLOW_SIGNIFICANCE_CONCLUSION: 'Replace generic conclusion filler ("lays a solid foundation", "opens new avenues") with a crisp summary of the verified result and one concrete open technical bottleneck.',
  L3_DEFENSIVE_SELF_SABOTAGE_LIMITATIONS: 'Drop apologetic phrasing ("we must admit", "merely an initial step") and state the exact regime, assumption, or overhead bound plainly.',
  L3_CONSULTANT_FENCE_SITTING_HEDGING: 'Replace empty both-sides hedging ("both have their merits") with the quantitative Pareto trade-off showing where each approach wins or loses.',
  L4_UNGROUNDED_VAGUE_MOTIVATION: 'Anchor the opening motivation in one cited baseline failure case, formal barrier, or quantified bottleneck rather than broad adjectives.',
  L4_CHRONOLOGICAL_LAUNDRY_LIST_RELATED_WORK: 'Group prior work along 2-3 technical assumptions or failure axes and end each theme with an explicit contrast sentence against your approach.',
  L4_DECORATIVE_EQUATIONS_MATHINESS: 'Reference every labeled equation in prose/algorithm steps, define every symbol dimension, and replace decorative \\mathcal{Hype} wrappers with operational notation.',
  L4_UNANALYZED_TABLE_NUMBER_DUMP: 'Stop reading back raw table cells; explain why gains arise, which subsets regress, and what variance or error inspection reveals.',
  L4_MISSING_NEGATIVE_RESULTS_AND_FAILURE_MODES: 'Add at least one concrete negative result, overhead penalty, subgroup drop, or failure regime so claims stay bounded by evidence.',
  L4_FABRICATED_STATS_OR_REFS: 'Verify every p-value, error bar, test name, citation, and count directly against raw source outputs before committing any edited prose.',
  L4_VACUOUS_ABLATION_AND_WEAK_BASELINES: 'Pair each named component with a compute-matched ablation and recent strong baselines, replacing generic superiority slogans with exact deltas.',
  L4_DISCONNECTED_INFOGRAPHIC_DIAGRAMS: 'Relabel generic diagram boxes with concrete tensor shapes, equation numbers, or algorithm lines that map 1-to-1 to the Method text.',
});

const LAYER_NAME_MAP = Object.freeze({
  layer_1_lexical: 'lexical',
  layer_2_syntactic_and_cadence: 'syntactic_cadence',
  layer_3_discourse_and_rhetorical: 'discourse_rhetorical',
  layer_4_scientific_substance: 'scientific_substance',
});

// Signals verified as zero-lift or inverted-lift on 22,799 ICLR abstracts & 540 full-text PDFs:
// kept as INFO advisory notes where useful, but zero-weighted in overallFlavorIndex to keep pre-2023 FPR < 1%.
const ZERO_WEIGHT_V03_SIGNALS = new Set([
  'L2_LOW_BURSTINESS_UNIFORM_CADENCE',
  'L2_EM_DASH_AND_REVEAL_COLON_CLUTTER',
  'L2_PARENTHETICAL_SUPPLEMENT_CLUTTER',
  'L2_STACKED_SEMICOLONS',
  'L2_SYNTACTIC_TEMPLATE_AND_OPENER_RECYCLING',
  'L4_MISSING_NEGATIVE_RESULTS_AND_FAILURE_MODES',
  'L4_UNANALYZED_TABLE_NUMBER_DUMP',
  'L2_FAKE_BALANCED_WHILE_OPENING',
  'L3_GRANDIOSE_MACRO_OPENING',
]);

// Linear O(N) compiled regexes corresponding to catalog signals with domain-safe exemptions
const DETERMINISTIC_SIGNAL_REGEXES = Object.freeze({
  L1_EXCESS_POST2023_VERBS: /\b(?:delv(?:e|es|ed|ing)|underscor(?:e|es|ed|ing)|showcas(?:e|es|ed|ing)|foster(?:s|ed|ing)?|streamlin(?:e|es|ed|ing)|bolster(?:s|ed|ing)?|spearhead(?:s|ed|ing)?|elucidat(?:e|es|ed|ing)|illuminat(?:e|es|ed|ing)|unravel(?:s|ed|ing)?|encompass(?:es|ed|ing)?|necessitat(?:e|es|ed|ing)|harness(?:es|ed|ing)?|navigat(?:e|es|ed|ing)\s+the\s+complexities)\b/gi,
  L1_EXCESS_POST2023_ADJECTIVES: /\b(?:meticulous(?:ly)?|commendable|intricate|paramount|multifaceted|transformative|groundbreaking|revolutionary|game-?chang(?:ing|er)|ever-evolving|indispensable|innovativ(?:e|ely)|predominantly|exceptional(?:ly)?|formidable|adept(?:ly)?|noteworthy|pivotal(?!\s+(?:test|quantit|statistic|distribution)))\b/gi,
  L1_EXCESS_METAPHOR_NOUNS: /\b(?:tapestry|a\s+testament\s+to|in\s+the\s+realm\s+of|paradigm\s+shift|paves?\s+the\s+way|indelible\s+mark|prowess|advancements|methodologies|valuable\s+insights?|innovative\s+(?:approach|method|framework|solution|technique)|significant\s+advancements?|(?:evolving|rapidly\s+evolving|ever-evolving|current|modern|broader|technological|AI|research)\s+landscape|holistic\s+(?:approach|framework|view|understanding)|nuanced\s+understanding)\b/gi,
  L1_COPULA_AVOIDANCE_PUFFERY: /\b(?:serves?\s+as\s+a\s+(?:vital|pivotal|crucial|key|cornerstone)|stands?\s+as\s+a\s+(?:testament|beacon|cornerstone)|plays?\s+a\s+(?:crucial|key|vital|pivotal|critical|paramount)\s+role\s+in|provides?\s+a\s+comprehensive\s+(?:framework|overview|approach)\s+for)\b/gi,
  L1_SEAMLESS_HYPE_COLLOCATIONS: /\b(?:seamless(?:ly)?\s+(?:integrat|combin|bridg|adapt|align|incorporat|connect)\w*|rigorously\s+interrogate|surgically\s+intervene|underlying\s+causal\s+dynamics|proves?\s+universal(?:ly)?\s+effective|poses?\s+a\s+(?:significant|major|formidable|critical)\s+challenge|exhibits?\s+superior\s+performance|demonstrat(?:e|es|ed|ing)\s+remarkable|findings\s+reveal)\b/gi,
  L2_PROMOTIONAL_PARTICIPIAL_TAIL: /,\s*(?:(?:thereby|thus|effectively|ultimately)\s+(?:enabling|enhancing|improving|achieving|yielding|demonstrating|facilitating|highlighting|underscoring|ensuring|fostering|paving|showcasing|streamlining|bolstering)\b|(?:underscoring|showcasing|fostering|streamlining|bolstering)\b|(?:offering|ensuring|highlighting|facilitating|enhancing|enabling)\s+(?:a\s+|an\s+|the\s+|more\s+|greater\s+|better\s+|superior\s+)?(?:seamless|robust|comprehensive|holistic|transformative|pivotal|crucial|vital|significant|superior|consistent|reliable|generalizable|scalable|efficient|effective|promising|novel|valuable|key|deeper|nuanced|broader)\b)/gi,
  L2_STAGED_ANTITHETICAL_CONTRAST: /\b(?:(?:(?:it|this|that)(?:'s|\s+is)\s+not|(?:is|are)\s+not|(?:isn't|aren't))\s+(?:just|merely|simply|only)\s+(?:about\s+)?[^—.,;\n]{2,55}[,;—.]\s*(?:(?:it|this|that)(?:'s|\s+is)(?!\s+also\b)|(?:they(?:'re|\s+are))(?!\s+also\b)|rather\s*,?\s*(?:it|this)\s+is|but\s+(?:rather\s+)?(?:a|an|the)\b)|rather\s+than\s+(?:just\s+|merely\s+|simply\s+)?[^—.,;\n]{2,40},\s*(?:it|this|that)(?:'s|\s+is)\b|less\s+about\s+[^—.,;\n]{2,35},?\s+and\s+more\s+about\b)/gi,
  L3_GRANDIOSE_MACRO_OPENING: /(?:^|\n[ \t]*)(?:In\s+recent\s+(?:years|decades),\s+(?:rapid|remarkable|unprecedented|significant)?\s*(?:advancements?|advances?|progress|developments?)\s+in|With\s+the\s+(?:rapid|exponential|unprecedented)\s+(?:growth|rise|proliferation|development)\s+of|In\s+today(?:'|\u2019)s\s+(?:fast-paced|rapidly\s+evolving|data-driven|digital)\s+)/gi,
  L3_ANNOUNCEMENT_THROAT_CLEARING: /(?:^|[.!?\n][ \t]*)(?:It(?:'s|\s+is)\s+(?:worth\s+noting|important\s+to\s+(?:note|remember|emphasize|highlight))\s+that\b|It\s+should\s+be\s+noted\s+that\b|Here(?:'s|\s+is)\s+(?:the\s+|a\s+)?(?:revised|polished|rewritten|improved)\s+(?:version|paragraph|text|draft)|In\s+this\s+section,\s+we\s+(?:will\s+)?(?:delve\s+into|explore|present\s+a\s+comprehensive\s+overview\s+of))/gi,
  L3_HOLLOW_SIGNIFICANCE_CONCLUSION: /\b(?:open(?:s|ing)?\s+new\s+avenues\s+for|lay(?:s|ing)?\s+a\s+(?:solid|strong)\s+foundation(?:\s+for)?|pav(?:es?|ing)\s+the\s+way\s+for\s+(?:future|broader|clinical|real-world)|in\s+conclusion,\s+(?:this\s+work|we)\s+(?:has|have)\s+(?:successfully\s+)?demonstrated\s+the\s+(?:(?:transformative|remarkable|significant)\s+)?(?:effectiveness|potential|power)|remains?\s+an\s+open\s+challenge\s+for\s+future\s+work|further\s+(?:work|research)\s+is\s+needed\s+to\s+address)\b/gi,
  L3_DEFENSIVE_SELF_SABOTAGE_LIMITATIONS: /\b(?:we\s+must\s+(?:admit|acknowledge)\s+that|our\s+(?:study|work|approach|method|analysis)\s+(?:is|remains)\s+(?:somewhat\s+)?limited(?![ \t]+(?:to|by)\b)|(?:merely|only|just|represents?|serves?\s+as)\s+an\s+initial\s+step|early\s+contribution|(?:highlighting|indicating|suggesting)\s+the\s+need\s+for\s+(?:further|future)\s+(?:work|research))\b/gi,
  L3_CONSULTANT_FENCE_SITTING_HEDGING: /\b(?:both\s+[A-Za-z0-9_ .-]{2,48}\s+and\s+[A-Za-z0-9_ .-]{2,48}\s+(?:are\s+(?:mature|viable|solid)\s+(?:choices|options|approaches)|have\s+(?:their\s+(?:own\s+)?)?(?:pros|merits|strengths))|(?:ultimately,?\s+)?the\s+(?:right|best|optimal)\s+choice\s+(?:ultimately\s+)?(?:comes\s+down\s+to|depends\s+on)|offers?\s+a\s+(?:balanced|favorable|compelling)\s+trade-?off\s+between\b)/gi,
});

const TIER2_DRIFT_RE = /\b(?:leverages?|leveraged|leveraging|utilizes?|utilized|utilizing|facilitates?|facilitated|facilitating|enhances?|enhanced|enhancing|mitigates?|mitigated|mitigating|comprehensive(?:ly)?|tailored|additionally|highlights?|highlighted|highlighting|crucial)\b/gi;
const WEAK_VERB_NOMINALIZATION_RE = /\b(?:facilitates?|enables?|performs?|conducts?|achieves?)\s+(?:the\s+|a\s+)?[a-z]{4,}(?:tion|sion|ment|ity)\s+of\b/gi;
const WHILE_OPENING_RE = /(?:^|[.!?\n][ \t]*)(?:While|Although|Despite)\s+[^,.\n]{8,90},\s+(?:existing|prior|current|traditional|conventional|these|they|it|challenges|limitations|significant|however)\b/gi;
const TRIADIC_RE = /\b[a-z]{4,}(?:ty|ness|ence|ance|ment|tion|al|ic|ive|ble),\s+[a-z]{4,}(?:ty|ness|ence|ance|ment|tion|al|ic|ive|ble),\s+and\s+[a-z]{4,}(?:ty|ness|ence|ance|ment|tion|al|ic|ive|ble)\b/gi;
const REVEAL_COLON_RE = /:\s+(?:a|an)\s+(?:crucial|pivotal|vital|transformative|significant|major|key)\s+(?:step|milestone|shift|breakthrough|advance|insight)\b/gi;
const CONNECTIVE_INITIAL_RE = /(?:^|[.!?\n][ \t]*)(?:Furthermore|Moreover|Additionally|In\s+addition|Notably|Importantly|Crucially|Consequently|Ultimately|Firstly|Secondly|Thirdly|Lastly|Overall),/gi;
const BOLD_BULLET_LINE_RE = /^[ \t]*(?:[-*]|\d+\.|\\item)[ \t]+(?:\*\*[^*\n]{2,40}\*\*|\\textbf\{[^{}\n]{2,40}\})[ \t]*:/;
const CHATTY_PAREN_RE = /\(\s*(?:meaning\b|importantly,|notably,|i\.e\.,\s+a\s+|rising\s+from\b|dropping\s+from\b|which\s+means\b)/gi;

function normalizeLigatures(text) {
  return String(text || '').replace(/[\uFB00-\uFB06]/g, (ch) => LIGATURE_MAP[ch] || ch);
}

/**
 * Strip LaTeX commands, equations, tables, figures, and code blocks cleanly while
 * keeping human prose intact so math syntax never corrupts stylometry.
 */
export function stripLatexForProse(rawText) {
  let text = normalizeLigatures(rawText);
  // Strip fenced Markdown code blocks
  text = text.replace(/```[\s\S]*?```/g, '\n');
  // Strip LaTeX comments (not escaped \% and never stripping numeric percentages like 42% in Markdown/PDF text)
  text = text.replace(/(?<!\\)(?<!\d)%[^\n]*/g, '');
  // Strip code, table, figure, algorithm, and display math environments
  text = text.replace(/\\begin\{(lstlisting|verbatim|minted|algorithm|algorithm2e|tabular|tabularx|table|figure|equation|align|gather|multline|eqnarray|flalign|alignat|split|cases|pmatrix|bmatrix|vmatrix|matrix|tikzpicture)\*?\}[\s\S]*?\\end\{\1\*?\}/g, '\n');
  // Strip display math delimiters
  text = text.replace(/\$\$[\s\S]*?\$\$/g, ' ');
  text = text.replace(/\\\[[\s\S]*?\\\]/g, ' ');
  // Strip inline math delimiters (replace with neutral placeholder word so clause structure stays intact)
  text = text.replace(/(?<!\\)\$[^$\n]{1,400}(?<!\\)\$/g, ' mathvar ');
  text = text.replace(/\\\([^)\n]{1,400}\\\)/g, ' mathvar ');
  // Remove preamble commands & non-prose LaTeX commands
  text = text.replace(/\\(?:documentclass|usepackage|newcommand|renewcommand|DeclareMathOperator|bibliographystyle|bibliography|includegraphics|input|include|label|url|href|vspace|hspace|setlength|definecolor|textcolor|color|fontsize|scalebox|resizebox)\*?(?:\[[^\]]*\])?(?:\{[^{}]*\}){0,3}/g, ' ');
  // Remove citation & ref commands cleanly (without leaving stray punctuation)
  text = text.replace(/\\(?:cite|citep|citet|citealp|citealt|citeauthor|citeyear|autocite|parencite|textcite|ref|eqref|autoref|cref|Cref|pageref)\*?(?:\[[^\]]*\]){0,2}\{[^{}]*\}/g, ' ');
  // Unwrap formatting macros that contain prose
  for (let i = 0; i < 3; i += 1) {
    text = text.replace(/\\(?:emph|textbf|textit|textrm|textsf|texttt|underline|textsc|text|mathrm|paragraph|subparagraph|section|subsection|subsubsection)\*?\{([^{}]*)\}/g, '$1');
  }
  // Remove remaining bare LaTeX control sequences (\begin{...}, \end{...}, \item, \noindent, etc.)
  text = text.replace(/\\(?:begin|end)\{[^{}]*\}/g, '\n');
  text = text.replace(/\\[A-Za-z@]+\*?/g, ' ');
  // Remove leftover braces and Markdown formatting tokens
  text = text.replace(/[{}]/g, ' ');
  text = text.replace(/`[^`\n]{1,120}`/g, ' ');
  text = text.replace(/https?:\/\/\S+/g, ' ');
  // Collapse horizontal whitespace while preserving paragraph breaks
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

/**
 * Segment manuscript into anchored sections (`[SEC:0]` Abstract, `[SEC:1..k]` body sections).
 */
function extractAnchoredSections(manuscript) {
  if (typeof manuscript === 'string') {
    const raw = manuscript;
    const sections = [];
    // Try LaTeX abstract + \section or Markdown # headings
    const absMatch = raw.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/i);
    if (absMatch) {
      sections.push({ index: 0, anchor: '[SEC:0]', title: 'Abstract', rawText: absMatch[1].trim() });
    }
    const headingRe = /^(?:\\(?:section|subsection)\*?\{([^{}\n]+)\}|(#{1,3})\s+([^\n]+))$/gm;
    const marks = [];
    for (const m of raw.matchAll(headingRe)) {
      const title = (m[1] || m[3] || '').trim();
      if (title) {
        marks.push({ title, index: m.index, len: m[0].length });
      }
    }
    if (marks.length > 0) {
      for (let i = 0; i < marks.length; i += 1) {
        const start = marks[i].index + marks[i].len;
        const end = i + 1 < marks.length ? marks[i + 1].index : raw.length;
        const body = raw.slice(start, end).trim();
        const isAbs = /^abstract$/i.test(marks[i].title);
        if (isAbs && sections.some((s) => s.anchor === '[SEC:0]')) {
          continue;
        }
        const idx = isAbs ? 0 : sections.filter((s) => s.index > 0).length + 1;
        sections.push({ index: idx, anchor: `[SEC:${idx}]`, title: marks[i].title, rawText: body });
      }
    } else if (sections.length === 0) {
      sections.push({ index: 0, anchor: '[SEC:0]', title: 'Abstract / Draft', rawText: raw.trim() });
    }
    return { rawFull: raw, sections };
  }

  const rawFull = String(manuscript?.manuscriptText || manuscript?.abstract || '');
  const sections = [];
  if (manuscript?.abstract && String(manuscript.abstract).trim()) {
    sections.push({
      index: 0,
      anchor: '[SEC:0]',
      title: 'Abstract',
      rawText: String(manuscript.abstract).trim(),
    });
  }
  if (Array.isArray(manuscript?.sections) && manuscript.sections.length > 0) {
    for (const sec of manuscript.sections) {
      const start = Number.isInteger(sec.startOffset) ? sec.startOffset : 0;
      const end = Number.isInteger(sec.endOffset) && sec.endOffset > start ? sec.endOffset : rawFull.length;
      const slice = typeof sec.text === 'string' ? sec.text : rawFull.slice(start, end);
      const anchor = sec.anchor || `[SEC:${sec.index ?? sections.length + 1}]`;
      if (anchor === '[SEC:0]' && sections.some((s) => s.anchor === '[SEC:0]')) {
        continue;
      }
      sections.push({
        index: sec.index ?? sections.length + 1,
        anchor,
        title: sec.title || `Section ${sections.length + 1}`,
        rawText: slice.trim(),
      });
    }
  } else if (sections.length === 0) {
    sections.push({ index: 0, anchor: '[SEC:0]', title: 'Manuscript', rawText: rawFull.trim() });
  }
  return { rawFull, sections };
}

function splitSentences(prose) {
  if (!prose) return [];
  let masked = prose.replace(/(\d)\.(\d)/g, '$1<DOT>$2');
  masked = masked.replace(ABBREV_PROTECT_RE, (m) => `${m.slice(0, -1)}<DOT>`);
  masked = masked.replace(/\b([A-Z])\.(?=\s+[A-Z])/g, '$1<DOT>');
  const parts = masked.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(\[])/);
  return parts
    .map((s) => s.replace(/<DOT>/g, '.').trim())
    .filter((s) => (s.match(WORD_RE) || []).length >= 3);
}

function tokenizeWords(prose) {
  return (prose.match(WORD_RE) || []).map((w) => w.toLowerCase());
}

function computeMattr(tokens, windowSize = 50) {
  const n = tokens.length;
  if (n === 0) return 0;
  if (n <= windowSize) {
    return new Set(tokens).size / n;
  }
  const counts = new Map();
  let unique = 0;
  for (let i = 0; i < windowSize; i += 1) {
    const w = tokens[i];
    const prev = counts.get(w) || 0;
    if (prev === 0) unique += 1;
    counts.set(w, prev + 1);
  }
  let sumTtr = unique / windowSize;
  const steps = n - windowSize;
  for (let i = 0; i < steps; i += 1) {
    const outW = tokens[i];
    const inW = tokens[i + windowSize];
    const outCount = counts.get(outW) - 1;
    counts.set(outW, outCount);
    if (outCount === 0) unique -= 1;
    const inPrev = counts.get(inW) || 0;
    if (inPrev === 0) unique += 1;
    counts.set(inW, inPrev + 1);
    sumTtr += unique / windowSize;
  }
  return sumTtr / (steps + 1);
}

function stripParentheticalMultiCitations(text) {
  return String(text || '').replace(/\((?:[^()]|\((?:19|20)\d{2}[a-z]?\)){4,600}\)/g, (full) => {
    const inner = full.slice(1, -1);
    if (!inner.includes(';')) return full;
    const parts = inner.split(';');
    let yearPartCount = 0;
    for (const part of parts) {
      if (/(?<!\d)(?:19|20)\d{2}[a-z]?(?!\d)/.test(part)) {
        yearPartCount += 1;
      }
    }
    if (yearPartCount >= 2 || (yearPartCount >= 1 && parts.length === 2 && inner.length <= 120)) {
      return ' ';
    }
    return full;
  });
}

function computeStylometry(prose) {
  const tokens = tokenizeWords(prose);
  const totalWords = tokens.length;
  const sentences = splitSentences(prose);
  const sentLens = sentences.map((s) => tokenizeWords(s).length);

  const sentMean = sentLens.length > 0
    ? sentLens.reduce((a, b) => a + b, 0) / sentLens.length
    : 0;
  const sentStd = sentLens.length > 1
    ? Math.sqrt(sentLens.reduce((acc, v) => acc + (v - sentMean) ** 2, 0) / (sentLens.length - 1))
    : 0;
  const burstinessCv = sentMean > 0 ? sentStd / sentMean : 0;

  const uniqueCount = new Set(tokens).size;
  const rootTtr = totalWords > 0 ? uniqueCount / Math.sqrt(totalWords) : 0;
  const mattr50 = computeMattr(tokens, 50);

  const per1k = (count) => (totalWords > 0 ? (count * 1000) / totalWords : 0);
  const per10k = (count) => (totalWords > 0 ? (count * 10000) / totalWords : 0);

  const emDashCount = (prose.match(/\u2014|(?<!-)---(?!-)/g) || []).length;
  const enDashCount = (prose.match(/\u2013/g) || []).length;
  const colonCount = (prose.match(/(?<!\d):(?!\d|\/\/)/g) || []).length;
  const semicolonCount = (stripParentheticalMultiCitations(prose).match(/;/g) || []).length;
  const parensCount = (prose.match(/\(/g) || []).length;
  const weCount = (prose.match(FIRST_PERSON_WE_RE) || []).length;
  const passiveCount = (prose.match(PASSIVE_RE) || []).length;
  const claimsCount = (prose.match(CLAIM_RE) || []).length;
  const hedgesCount = (prose.match(HEDGE_RE) || []).length;

  let totalMarkerHits = 0;
  let tier1MarkerHits = 0;
  let tier1DistinctCount = 0;
  const markerHitBreakdown = {};
  for (const spec of EMPIRICAL_MARKER_SPECS) {
    spec.re.lastIndex = 0;
    const hits = (prose.match(spec.re) || []).length;
    spec.re.lastIndex = 0;
    if (hits > 0) {
      markerHitBreakdown[spec.id] = { count: hits, tier: spec.tier };
      totalMarkerHits += hits;
      if (spec.tier === 1) {
        tier1MarkerHits += hits;
        tier1DistinctCount += 1;
      }
    }
  }

  return {
    totalWords,
    sentenceCount: sentLens.length,
    sentenceLengthMean: round4(sentMean),
    sentenceLengthStd: round4(sentStd),
    sentenceLengthBurstinessCv: round4(burstinessCv),
    lexicalDiversityGuiraud: round4(rootTtr),
    mattr50: round4(mattr50),
    emDashPer1kWords: round4(per1k(emDashCount)),
    enDashPer1kWords: round4(per1k(enDashCount)),
    colonsPer1kWords: round4(per1k(colonCount)),
    semicolonsPer1kWords: round4(per1k(semicolonCount)),
    parensPer1kWords: round4(per1k(parensCount)),
    firstPersonWePer1k: round4(per1k(weCount)),
    passivePer1k: round4(per1k(passiveCount)),
    claimsPer1k: round4(per1k(claimsCount)),
    hedgingPer1k: round4(per1k(hedgesCount)),
    claimToHedgeRatio: hedgesCount > 0 ? round4(claimsCount / hedgesCount) : (claimsCount > 0 ? round4(claimsCount) : 0),
    aiLexicalRatePer10k: round4(per10k(totalMarkerHits)),
    tier1SurgeRatePer10k: round4(per10k(tier1MarkerHits)),
    tier1DistinctCount,
    markerHitBreakdown,
  };
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function escapeRegexChars(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeDisplayExcerpt(snippet, rawSec = '') {
  let out = String(snippet || '');
  if (!/\bmathvar\b/.test(out)) {
    return out;
  }
  const raw = String(rawSec || '');
  out = out.replace(/([A-Za-z0-9_-]{2,20}-?)\s*\bmathvar\b\s*([A-Za-z0-9_-]{2,20})?/g, (full, before, after) => {
    if (raw) {
      const beforeEsc = escapeRegexChars(before);
      const afterPart = after ? `\\s*${escapeRegexChars(after)}` : '';
      const ctxRe = new RegExp(`${beforeEsc}(\\s*)((?<!\\\\)\\$[^$\\n]{1,40}(?<!\\\\)\\$|\\\\\\([^)\\n]{1,40}\\\\\\))(\\s*)${afterPart}`);
      const m = ctxRe.exec(raw);
      if (m && m[2]) {
        const latex = m[2].trim();
        const displayMath = latex.length <= 24 ? latex : '[math]';
        const preSpace = m[1] ? ' ' : '';
        const postSpace = after ? (m[3] ? ' ' : '') : '';
        return `${before}${preSpace}${displayMath}${postSpace}${after || ''}`;
      }
    }
    const joinBefore = before.endsWith('-') ? `${before}[math]` : `${before} [math]`;
    return after ? `${joinBefore} ${after}` : joinBefore;
  });
  return out.replace(/\bmathvar\b/g, '[math]');
}

function extractExcerpt(text, index, matchLen, rawSec = '') {
  const start = Math.max(0, index - 55);
  const end = Math.min(text.length, index + matchLen + 65);
  let snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
  if (start > 0) snippet = `...${snippet}`;
  if (end < text.length) snippet = `${snippet}...`;
  return sanitizeDisplayExcerpt(snippet, rawSec);
}

function mapCatalogSeverity(sev) {
  if (sev === 'critical' || sev === 'high') return 'P1';
  if (sev === 'medium') return 'P2';
  return 'INFO';
}

function selectBaselineSlice(baselines, baselineSubfield, totalWords) {
  const sf = baselines?.by_subfield?.[baselineSubfield] || baselines?.subfields?.[baselineSubfield] || {};
  const isFulltext = totalWords >= 350;
  const pre = isFulltext
    ? (sf.pre2023_excerpts || baselines?.overall_fulltext_excerpts?.pre2023 || sf.pre2023_abstracts || baselines?.overall_abstracts?.pre2023 || {})
    : (sf.pre2023_abstracts || sf.pre2023 || baselines?.overall_abstracts?.pre2023 || {});
  const post = isFulltext
    ? (sf.post2023_excerpts || baselines?.overall_fulltext_excerpts?.post2023_comparison || sf.post2023_abstracts || baselines?.overall_abstracts?.post2023_comparison || {})
    : (sf.post2023_abstracts || sf.post2023 || baselines?.overall_abstracts?.post2023_comparison || {});
  const llmComp = sf.llm_composite_per_10k_abstracts || {};
  const ftAll = baselines?.overall_fulltext_excerpts?.composite_marker_rates?.llm_all_total_per_10k || {};
  return {
    scope: isFulltext ? 'fulltext' : 'abstract',
    pre,
    post,
    llmPrePer10k: isFulltext
      ? (ftAll.pre2023 ?? 30.628)
      : (llmComp.pre2023 ?? 42.016),
    llmPostPer10k: isFulltext
      ? (ftAll.post2023_comparison ?? 38.105)
      : (llmComp.post2023_comparison ?? 66.49),
    corpusSizePre2023: baselines?.provenance?.verification?.pre2023_count ?? 656,
    corpusSizePost2023: baselines?.provenance?.verification?.post2023_count ?? 424,
  };
}

function buildTrendShift(metricId, preVal, postVal, manuscriptVal, flatEps = 0.02) {
  const pre = typeof preVal === 'number' && Number.isFinite(preVal) ? round4(preVal) : null;
  const post = typeof postVal === 'number' && Number.isFinite(postVal) ? round4(postVal) : null;
  const manuscript = typeof manuscriptVal === 'number' && Number.isFinite(manuscriptVal) ? round4(manuscriptVal) : null;
  let direction = 'flat';
  if (pre !== null && post !== null) {
    const diff = post - pre;
    const tol = Math.max(flatEps, Math.abs(pre) * 0.02);
    direction = Math.abs(diff) <= tol ? 'flat' : (diff > 0 ? 'up' : 'down');
  }
  return { metricId, pre2023: pre, post2023: post, manuscript, direction };
}

/**
 * Scan a manuscript for 4-layer AI-paper flavor calibrated against our empirical
 * pre-2023 clean CS corpus (`656` papers, `<= 2022-11-30`) and Tier-D snake-oil evasion guard.
 * Returns exact Contract 4 `DeAiAuditReport` (`schemaVersion: "1.0.0"`).
 */
export function scanDeAi(manuscript, opts = {}) {
  const baselines = loadFrozenDataJson('stylometry-baselines.json', opts);
  const catalog = loadFrozenDataJson('ai-signals-catalog.json', opts);
  const signalIndex = new Map((catalog.signals || []).map((s) => [s.id, s]));

  const { rawFull, sections } = extractAnchoredSections(manuscript);
  const venueSpec = opts.venueSpec || null;

  // 1. Run Tier-D snake-oil detector on RAW unstripped text first!
  const snakeReport = detectSnakeOilEvasion(rawFull);

  // 2. Strip LaTeX/equations/code per section while keeping exact [SEC:n] anchors
  const cleanedSections = sections.map((sec) => ({
    ...sec,
    prose: stripLatexForProse(sec.rawText),
  }));
  const fullProse = cleanedSections.map((s) => s.prose).filter(Boolean).join('\n\n');

  const resolvedSubfield = opts.subfield || venueSpec?.subfield || 'ai-ml';
  const baselineSubfield = resolveBaselineSubfield(resolvedSubfield, venueSpec, fullProse);

  // 3. Compute real manuscript stylometry & compare against pre-2023 clean CS baselines
  const metrics = computeStylometry(fullProse);
  const base = selectBaselineSlice(baselines, baselineSubfield, metrics.totalWords);

  const preSentMean = base.pre.sentence_length_global?.mean ?? 23.83;
  const preSentStd = base.pre.sentence_length_global?.std ?? 10.85;
  const sentMeanZ = preSentStd > 0 ? round2((metrics.sentenceLengthMean - preSentMean) / (preSentStd / Math.sqrt(Math.max(metrics.sentenceCount, 1)))) : 0;
  const sentMeanStatus = Math.abs(metrics.sentenceLengthMean - preSentMean) <= 5.5
    ? 'IN_BAND'
    : metrics.sentenceLengthMean < preSentMean - 5.5 ? 'BELOW_BAND' : 'ABOVE_BAND';

  const preCvMean = base.pre.within_doc_sentence_cv?.mean ?? (base.scope === 'fulltext' ? 0.50 : 0.37);
  const preCvStd = base.pre.within_doc_sentence_cv?.std ?? 0.13;
  const postCvMean = base.post.within_doc_sentence_cv?.mean ?? null;
  const cvZ = preCvStd > 0 ? round2((metrics.sentenceLengthBurstinessCv - preCvMean) / preCvStd) : 0;
  const cvStatus = metrics.sentenceCount >= 5 && metrics.sentenceLengthBurstinessCv < Math.max(0.24, preCvMean - 1.15 * preCvStd)
    ? 'TOO_UNIFORM'
    : metrics.sentenceLengthBurstinessCv > preCvMean + 1.8 * preCvStd ? 'HIGH_VARIANCE' : 'IN_BAND';

  const preGuiraud = base.pre.lexical_diversity?.per_doc_root_ttr_mean ?? (base.scope === 'fulltext' ? 12.63 : 8.12);
  const postGuiraud = base.post.lexical_diversity?.per_doc_root_ttr_mean ?? (base.scope === 'fulltext' ? 12.67 : 8.33);
  const guiraudZ = round2((metrics.lexicalDiversityGuiraud - preGuiraud) / 1.1);
  const guiraudStatus = metrics.lexicalDiversityGuiraud < preGuiraud - 1.8
    ? 'BELOW_BAND'
    : metrics.lexicalDiversityGuiraud > postGuiraud + 1.8 ? 'ABOVE_BAND' : 'IN_BAND';

  const preMattr = base.pre.lexical_diversity?.per_doc_mattr50_mean ?? 0.8066;
  const postMattr = base.post.lexical_diversity?.per_doc_mattr50_mean ?? 0.8121;
  const mattrStatus = Math.abs(metrics.mattr50 - preMattr) <= 0.06
    ? 'IN_BAND'
    : metrics.mattr50 < preMattr - 0.06 ? 'BELOW_BAND' : 'ABOVE_BAND';

  const preEmDash = base.pre.punctuation_and_syntax_per_1k?.em_dash ?? 0.34;
  const postEmDash = base.post.punctuation_and_syntax_per_1k?.em_dash ?? 0.30;
  const emDashStatus = metrics.emDashPer1kWords >= 4.0 ? 'ELEVATED' : 'IN_BAND';

  const preColon = base.pre.punctuation_and_syntax_per_1k?.colon ?? 2.51;
  const preSemicolon = base.pre.punctuation_and_syntax_per_1k?.semicolon ?? 2.18;
  const preParens = base.pre.punctuation_and_syntax_per_1k?.parentheses_open ?? 12.38;
  const preWe = base.pre.punctuation_and_syntax_per_1k?.first_person_plural ?? 24.01;
  const postWe = base.post.punctuation_and_syntax_per_1k?.first_person_plural ?? 22.04;
  const preClaims = base.pre.register_per_1k?.claims ?? 13.16;
  const preHedges = base.pre.register_per_1k?.hedges ?? 6.68;
  const preCH = base.pre.register_per_1k?.claim_to_hedge_ratio ?? 1.97;
  const postCH = base.post.register_per_1k?.claim_to_hedge_ratio ?? 2.12;

  // Count-based abstract drift gating (eliminates 27.78% short-abstract per-10k FPR -> 0.029% on pre-2023 ICLR)
  const isShortAbstract = metrics.totalWords < 350;
  const aiRateStatus = isShortAbstract
    ? (metrics.tier1DistinctCount >= 3
      ? 'HIGH_DRIFT'
      : metrics.tier1DistinctCount >= 2
        ? 'ELEVATED'
        : 'IN_BAND')
    : (metrics.tier1DistinctCount >= 3 && (metrics.tier1SurgeRatePer10k >= 20 || metrics.aiLexicalRatePer10k > Math.max(base.llmPostPer10k * 1.15, base.llmPrePer10k * 1.8))
      ? 'HIGH_DRIFT'
      : metrics.tier1DistinctCount >= 2 && (metrics.tier1SurgeRatePer10k >= 8 || metrics.aiLexicalRatePer10k > base.llmPrePer10k * 1.35)
        ? 'ELEVATED'
        : 'IN_BAND');

  // 4. Execute ALL deterministic regex, density, stylometric, and structural detectors across all 4 layers
  const findings = [];
  const seenFindingKey = new Set();

  const pushFinding = ({ signalId, anchor, excerpt, severityOverride, customWhy, customRewrite, rawSpanForLocks, rawSec }) => {
    const spec = signalIndex.get(signalId);
    const layerKey = LAYER_NAME_MAP[spec?.layer] || (
      signalId.startsWith('L1_') ? 'lexical'
        : signalId.startsWith('L2_') ? 'syntactic_cadence'
          : signalId.startsWith('L3_') ? 'discourse_rhetorical'
            : 'scientific_substance'
    );
    const cleanExcerpt = sanitizeDisplayExcerpt(excerpt || '', rawSec || rawSpanForLocks || '');
    const dedupKey = `${signalId}|${anchor}|${cleanExcerpt.slice(0, 48).toLowerCase()}`;
    if (seenFindingKey.has(dedupKey)) return;
    seenFindingKey.add(dedupKey);

    const rewriteGuidance = SIGNAL_REWRITE_GUIDANCE[signalId]
      || 'Revise this passage into concrete, domain-grounded technical prose using plain active verbs while preserving all scientific facts.';
    const patternExample = spec?.calibrated_human_rewrite || null;

    findings.push({
      id: `DEAI-${String(findings.length + 1).padStart(3, '0')}`,
      layer: layerKey,
      signalId,
      signalName: spec?.name || signalId,
      severity: severityOverride || mapCatalogSeverity(spec?.severity || 'medium'),
      anchor,
      excerpt: cleanExcerpt.slice(0, 220),
      whyReviewersNotice: customWhy || spec?.description || 'Detected elevated AI stylistic pattern relative to pre-2023 CS norms.',
      suggestedRewrite: customRewrite || rewriteGuidance,
      rewriteGuidance,
      patternExample,
      isGeneralPatternExample: Boolean(patternExample),
      fidelityLocks: extractFidelityLocks(rawSpanForLocks || cleanExcerpt || ''),
    });
  };

  for (const sec of cleanedSections) {
    const prose = sec.prose;
    const rawSec = sec.rawText;
    if (!prose) continue;

    // 4a. Deterministic regex signals across Layers 1, 2, 3
    for (const [signalId, re] of Object.entries(DETERMINISTIC_SIGNAL_REGEXES)) {
      re.lastIndex = 0;
      let matchCount = 0;
      for (const m of prose.matchAll(re)) {
        if (matchCount >= 3) break;
        // Exempt graphics 'seamless tiling' / 'seamless cloning'
        if (signalId === 'L1_SEAMLESS_HYPE_COLLOCATIONS' && /\bseamless\s+(?:tiling|cloning|texture)\b/i.test(prose.slice(Math.max(0, m.index - 10), m.index + 35))) {
          continue;
        }
        pushFinding({
          signalId,
          anchor: sec.anchor,
          excerpt: extractExcerpt(prose, m.index, m[0].length, rawSec),
          rawSpanForLocks: rawSec.slice(Math.max(0, m.index - 40), m.index + 120),
          rawSec,
        });
        matchCount += 1;
      }
      re.lastIndex = 0;
    }

    // 4b. Paragraph-level density & stylometric checks
    const paragraphs = prose.split(/\n\s*\n+/).map((p) => p.trim()).filter((p) => p.length > 20);
    let whileOpeningHits = 0;
    let symmetricalParagraphCount = 0;
    const paraOpeners = [];

    for (const para of paragraphs) {
      const paraWords = tokenizeWords(para);
      if (paraWords.length < 12) continue;

      // L1_TIER2_DRIFT_STACKING: >=3 moderate drift terms in one paragraph (never single hits!)
      TIER2_DRIFT_RE.lastIndex = 0;
      const tier2Matches = para.match(TIER2_DRIFT_RE) || [];
      TIER2_DRIFT_RE.lastIndex = 0;
      if (tier2Matches.length >= 3) {
        pushFinding({
          signalId: 'L1_TIER2_DRIFT_STACKING',
          anchor: sec.anchor,
          excerpt: para.slice(0, 200),
          customWhy: `Stacked ${tier2Matches.length} moderate drift terms (${[...new Set(tier2Matches.map((x) => x.toLowerCase()))].join(', ')}) in one paragraph. Individual CS idioms such as "leverage" or "utilize" occurred routinely in our pre-2023 corpus (4.9%-10.8% of abstracts) and are never flagged alone, but >=3 stacked in one paragraph creates unmistakable LLM polish.`,
        });
      }

      // L2_NOMINALIZATION_CHAIN (weak-verb nominalization shells only; raw -tion density removed per ICLR 2018-2024 audit)
      WEAK_VERB_NOMINALIZATION_RE.lastIndex = 0;
      const weakNomMatch = WEAK_VERB_NOMINALIZATION_RE.exec(para);
      WEAK_VERB_NOMINALIZATION_RE.lastIndex = 0;
      if (weakNomMatch) {
        pushFinding({
          signalId: 'L2_NOMINALIZATION_CHAIN',
          anchor: sec.anchor,
          excerpt: extractExcerpt(para, weakNomMatch.index, weakNomMatch[0].length),
          customWhy: `Weak-verb nominalization shell ("${weakNomMatch[0]}") inflates syntax instead of using a concrete subject and active verb (Reinhart et al., PNAS 2025: LLMs emit 1.5x-2x human nominalization density).`,
        });
      }

      // L2_LOW_BURSTINESS_UNIFORM_CADENCE
      const pSents = splitSentences(para);
      if (pSents.length >= 5) {
        const pLens = pSents.map((s) => tokenizeWords(s).length);
        const pMean = pLens.reduce((a, b) => a + b, 0) / pLens.length;
        const pStd = Math.sqrt(pLens.reduce((acc, v) => acc + (v - pMean) ** 2, 0) / (pLens.length - 1));
        const pCv = pMean > 0 ? pStd / pMean : 0;
        const hasShort = pLens.some((l) => l <= 12);
        if (pCv < 0.25 && !hasShort) {
          pushFinding({
            signalId: 'L2_LOW_BURSTINESS_UNIFORM_CADENCE',
            anchor: sec.anchor,
            excerpt: para.slice(0, 190),
            customWhy: `Metronomic sentence lengths across ${pSents.length} sentences (CV=${pCv.toFixed(2)} < 0.25, mean=${pMean.toFixed(1)} words, zero concise sentences <= 12 words) versus pre-2023 ${baselineSubfield} CV=${preCvMean.toFixed(2)}.`,
          });
        }

        // L2_SYNTACTIC_TEMPLATE_AND_OPENER_RECYCLING
        const openers = pSents.map((s) => tokenizeWords(s).slice(0, 2).join(' ')).filter(Boolean);
        const openerCounts = new Map();
        for (const op of openers) openerCounts.set(op, (openerCounts.get(op) || 0) + 1);
        const maxRep = Math.max(0, ...openerCounts.values());
        const openerDiv = openers.length > 0 ? openerCounts.size / openers.length : 1;
        if (openerDiv < 0.65 && maxRep >= 3) {
          pushFinding({
            signalId: 'L2_SYNTACTIC_TEMPLATE_AND_OPENER_RECYCLING',
            anchor: sec.anchor,
            excerpt: para.slice(0, 190),
            customWhy: `Repeated sentence-opening bigrams (${Math.round(openerDiv * 100)}% opener diversity, max repeat ${maxRep}x), reflecting pre-training syntactic template reuse (Shaib et al., EMNLP 2024).`,
          });
        }
      }

      // L2_FAKE_BALANCED_WHILE_OPENING
      WHILE_OPENING_RE.lastIndex = 0;
      const wHits = para.match(WHILE_OPENING_RE) || [];
      WHILE_OPENING_RE.lastIndex = 0;
      whileOpeningHits += wHits.length;

      // L2_TRIADIC_RULE_OF_THREE_SPAM
      TRIADIC_RE.lastIndex = 0;
      const triHits = para.match(TRIADIC_RE) || [];
      TRIADIC_RE.lastIndex = 0;
      if (triHits.length >= 2) {
        pushFinding({
          signalId: 'L2_TRIADIC_RULE_OF_THREE_SPAM',
          anchor: sec.anchor,
          excerpt: para.slice(0, 190),
          customWhy: `Detected ${triHits.length} abstract rule-of-three lists in one paragraph (${triHits.slice(0, 2).join('; ')}). Replace abstract adjective triplets with concrete measured quantities.`,
        });
      }

      // L2_EM_DASH_AND_REVEAL_COLON_CLUTTER
      // Calibrated on 22,799 ICLR abstracts & 540 PDFs: standard em-dash is flat (0.97x lift),
      // so flag ONLY ASCII '---' prose splices or theatrical reveal colons (and keep zero-weighted in main score).
      REVEAL_COLON_RE.lastIndex = 0;
      const revealColon = REVEAL_COLON_RE.exec(para);
      REVEAL_COLON_RE.lastIndex = 0;
      if (/(?<!-)---(?!-)/.test(para) || revealColon) {
        pushFinding({
          signalId: 'L2_EM_DASH_AND_REVEAL_COLON_CLUTTER',
          anchor: sec.anchor,
          severityOverride: 'INFO',
          excerpt: revealColon ? extractExcerpt(para, revealColon.index, revealColon[0].length) : para.slice(0, 190),
          customWhy: 'ASCII "---" prose splice or theatrical reveal colon detected (advisory only; isolated em-dashes are empirically flat across 2018-2024 CS papers).',
        });
      }

      // L2_PARENTHETICAL_SUPPLEMENT_CLUTTER
      CHATTY_PAREN_RE.lastIndex = 0;
      const chattyParen = CHATTY_PAREN_RE.exec(para);
      CHATTY_PAREN_RE.lastIndex = 0;
      if (chattyParen) {
        pushFinding({
          signalId: 'L2_PARENTHETICAL_SUPPLEMENT_CLUTTER',
          anchor: sec.anchor,
          excerpt: extractExcerpt(para, chattyParen.index, chattyParen[0].length),
        });
      }

      // L2_STACKED_SEMICOLONS (exempting both stripped \cite and parenthetical multi-citation lists)
      const proseWithoutMultiCites = stripParentheticalMultiCitations(para);
      const paraSemicolons = (proseWithoutMultiCites.match(/;/g) || []).length;
      if (paraSemicolons >= 3 && para.length < 950) {
        pushFinding({
          signalId: 'L2_STACKED_SEMICOLONS',
          anchor: sec.anchor,
          excerpt: para.slice(0, 190),
          customWhy: `Stacked ${paraSemicolons} prose semicolons in a single paragraph instead of clean sentence boundaries.`,
        });
      }

      // L3_CONNECTIVE_SCAFFOLD_STACKING (never flags isolated pre-2023 'moreover'/'furthermore'!)
      CONNECTIVE_INITIAL_RE.lastIndex = 0;
      const connHits = para.match(CONNECTIVE_INITIAL_RE) || [];
      CONNECTIVE_INITIAL_RE.lastIndex = 0;
      const connThreshold = Math.max(4, Math.floor(para.length / 500) + 2);
      if (connHits.length >= connThreshold) {
        pushFinding({
          signalId: 'L3_CONNECTIVE_SCAFFOLD_STACKING',
          anchor: sec.anchor,
          excerpt: para.slice(0, 190),
          customWhy: `Stacked ${connHits.length} sentence-initial formal discourse markers in one paragraph. Isolated "moreover" (5.8% pre-2023) and "furthermore" (5.9% pre-2023) are standard CS prose and are NOT penalized alone; only mechanical stacking is flagged.`,
        });
      }

      // Track paragraph symmetry for L3_SYMMETRICAL_PARAGRAPH_TEMPLATE
      if (pSents.length >= 3) {
        const lastSent = pSents[pSents.length - 1];
        if (/\b(?:overall|together|collectively|thus|ultimately),?\s+(?:these|this|our)\s+(?:results?|optimizations?|findings?|design|approach)\s+(?:demonstrate|highlight|underscore|confirm|showcase)\b/i.test(lastSent)) {
          symmetricalParagraphCount += 1;
        }
        paraOpeners.push(tokenizeWords(pSents[0]).slice(0, 2).join(' '));
      }
    }

    if (whileOpeningHits >= 2) {
      pushFinding({
        signalId: 'L2_FAKE_BALANCED_WHILE_OPENING',
        anchor: sec.anchor,
        excerpt: prose.slice(0, 190),
        customWhy: `Repeated ${whileOpeningHits} formulaic "While/Although [prior work], [limitations remain]" concessive openings inside ${sec.title}.`,
      });
    }

    if (symmetricalParagraphCount >= 2 && paragraphs.length >= 3) {
      pushFinding({
        signalId: 'L3_SYMMETRICAL_PARAGRAPH_TEMPLATE',
        anchor: sec.anchor,
        excerpt: paragraphs[0].slice(0, 190),
        customWhy: `${symmetricalParagraphCount} paragraphs in ${sec.title} end with formulaic significance-restatement summary tails ("Overall/Together, this demonstrates...").`,
      });
    }

    // L2_INLINE_BOLD_BULLET_SPAM (check raw section outside explicit Contributions intro list)
    const rawLines = rawSec.split('\n');
    let consecutiveBoldBullets = 0;
    let firstBulletLine = '';
    const isIntro = /intro/i.test(sec.title);
    for (const line of rawLines) {
      if (BOLD_BULLET_LINE_RE.test(line)) {
        if (consecutiveBoldBullets === 0) firstBulletLine = line.trim();
        consecutiveBoldBullets += 1;
      } else if (line.trim() !== '') {
        if (consecutiveBoldBullets >= 3 && !(isIntro && /contribut/i.test(rawSec) && consecutiveBoldBullets <= 4)) {
          pushFinding({
            signalId: 'L2_INLINE_BOLD_BULLET_SPAM',
            anchor: sec.anchor,
            excerpt: firstBulletLine,
          });
        }
        consecutiveBoldBullets = 0;
      }
    }
    if (consecutiveBoldBullets >= 3 && !(isIntro && /contribut/i.test(rawSec) && consecutiveBoldBullets <= 4)) {
      pushFinding({
        signalId: 'L2_INLINE_BOLD_BULLET_SPAM',
        anchor: sec.anchor,
        excerpt: firstBulletLine,
      });
    }

    // L2_FLAT_VOICE_REGISTER_MISMATCH (impersonal 'the proposed framework/methodology' spam in Abstract/Results)
    if (/(?:abstract|intro|result|experiment|limitation|discussion)/i.test(sec.title)) {
      const stiffThird = (prose.match(/\bthe\s+proposed\s+(?:framework|methodology|approach|paradigm|architecture|model|system)\s+(?:demonstrates?|exhibits?|achieves?|conducts?|acknowledges?|utilizes?|leverages?)\b/gi) || []).length;
      const activeWe = (prose.match(/\bwe\s+(?:use|show|find|evaluate|observe|design|build|prove|measure|test|compare|introduce|propose)\b/gi) || []).length;
      if (stiffThird >= 2 && activeWe === 0) {
        pushFinding({
          signalId: 'L2_FLAT_VOICE_REGISTER_MISMATCH',
          anchor: sec.anchor,
          excerpt: prose.slice(0, 190),
          severityOverride: 'INFO',
          customWhy: `Uses impersonal "the proposed framework/methodology..." (${stiffThird}x) with zero direct active "we" agency in ${sec.title}; pre-2023 CS abstracts average ${preWe.toFixed(1)} we/our per 1k words.`,
        });
      }
    }

    // 4c. Layer 4 Scientific Substance structural checks
    // L4_UNGROUNDED_VAGUE_MOTIVATION (Introduction lacks quantified bottleneck or specific failure case)
    if (/intro/i.test(sec.title) && tokenizeWords(prose).length >= 80) {
      const hasConcreteAnchor = /\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|gb|mb|points?|pp|times|fold)\b|\b(?:fail(?:s|ure)|bottleneck|overhead|collapse|diverge|O\(|NP-hard|theorem|bound|attack|vulnerability|latency|error)\b/i.test(rawSec);
      const hasVagueAdj = /\b(?:complex\s+higher-order|diverse\s+domains|real-world\s+scenarios|lack\s+(?:efficiency|adaptability|holistic)|numerous\s+challenges)\b/i.test(prose);
      if (!hasConcreteAnchor && hasVagueAdj) {
        pushFinding({
          signalId: 'L4_UNGROUNDED_VAGUE_MOTIVATION',
          anchor: sec.anchor,
          excerpt: prose.slice(0, 190),
        });
      }
    }

    // L4_CHRONOLOGICAL_LAUNDRY_LIST_RELATED_WORK
    if (/related\s+work|background|literature/i.test(sec.title)) {
      const rwSents = splitSentences(prose);
      let streak = 0;
      let maxStreak = 0;
      for (const s of rwSents) {
        if (/^(?:[A-Z][A-Za-z'-]+\s+et\s+al\.?|In\s+\d{4}|Authors?\s+in)\b[^.\n]{0,45}\b(?:proposed|introduced|explored|presented|developed|studied|used)\b/.test(s)) {
          streak += 1;
          if (streak > maxStreak) maxStreak = streak;
        } else {
          streak = 0;
        }
      }
      const hasContrast = /\b(?:unlike|whereas|in\s+contrast|however,\s+our|differ(?:s|ing)?\s+from|assumes?\s+i\.i\.d\.|fails?\s+when)\b/i.test(prose);
      if (maxStreak >= 3 && !hasContrast) {
        pushFinding({
          signalId: 'L4_CHRONOLOGICAL_LAUNDRY_LIST_RELATED_WORK',
          anchor: sec.anchor,
          excerpt: rwSents.slice(0, 3).join(' ').slice(0, 200),
        });
      }
    }

    // L4_DECORATIVE_EQUATIONS_MATHINESS (labeled display equations never \ref/\eqref'd in manuscript, or \mathcal{HypeWord})
    const eqLabelRe = /\\begin\{(?:equation|align)\}[\s\S]*?\\label\{([^{}]+)\}[\s\S]*?\\end\{(?:equation|align)\}/g;
    for (const m of rawSec.matchAll(eqLabelRe)) {
      const lbl = m[1].trim();
      const refEsc = lbl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const isReferenced = new RegExp(`\\\\(?:eq)?ref\\{${refEsc}\\}|\\\\(?:auto|c|C)ref\\{${refEsc}\\}`).test(rawFull);
      if (!isReferenced) {
        pushFinding({
          signalId: 'L4_DECORATIVE_EQUATIONS_MATHINESS',
          anchor: sec.anchor,
          excerpt: m[0].slice(0, 180),
          customWhy: `Display equation labeled "\\label{${lbl}}" is never referenced via \\ref or \\eqref anywhere in the manuscript (classic "mathiness" red flag).`,
          rawSpanForLocks: m[0],
        });
      }
    }
    const mathinessMacro = rawSec.match(/\\mathcal\{(?:Synergy|Holistic|Intelligence|Framework|Alignment|Essence|Semantic)[A-Za-z]*\}/);
    if (mathinessMacro) {
      pushFinding({
        signalId: 'L4_DECORATIVE_EQUATIONS_MATHINESS',
        anchor: sec.anchor,
        excerpt: mathinessMacro[0],
        rawSpanForLocks: mathinessMacro[0],
      });
    }

    // L4_UNANALYZED_TABLE_NUMBER_DUMP
    if (/result|experiment|eval/i.test(sec.title)) {
      for (const para of paragraphs) {
        const refsTable = /\b(?:Table|Tab\.?|Figure|Fig\.?)\s+\d+/i.test(para);
        const metricNums = (para.match(/\b\d+(?:\.\d+)?%/g) || []).length;
        const hasDiagnosis = /\b(?:because|attributable\s+to|fails?\s+on|variance|error\s+analysis|primarily\s+driven\s+by|degrades?\s+when|due\s+to|explains?\s+why|bottleneck)\b/i.test(para);
        if (refsTable && metricNums >= 4 && !hasDiagnosis) {
          pushFinding({
            signalId: 'L4_UNANALYZED_TABLE_NUMBER_DUMP',
            anchor: sec.anchor,
            excerpt: para.slice(0, 190),
          });
        }
      }
    }

    // L4_VACUOUS_ABLATION_AND_WEAK_BASELINES
    if (/result|experiment|eval|ablation/i.test(sec.title)) {
      const vacuousMatch = prose.match(/\b(?:clearly\s+validating\s+the\s+superiority\s+of\s+(?:our|all)|consistently\s+dominates?\s+all\s+baselines\s+with\s+negligible\s+overhead|extensive\s+experiments\s+validate\s+every\s+component)\b/i);
      if (vacuousMatch) {
        pushFinding({
          signalId: 'L4_VACUOUS_ABLATION_AND_WEAK_BASELINES',
          anchor: sec.anchor,
          excerpt: extractExcerpt(prose, vacuousMatch.index, vacuousMatch[0].length),
        });
      }
    }

    // L4_DISCONNECTED_INFOGRAPHIC_DIAGRAMS
    const genericDiagMatch = prose.match(/\b(?:Holistic\s+Synergy\s+Engine|Adaptive\s+Intelligence\s+Core|Enhanced\s+Outputs|Semantic\s+Intelligence\s+Module)\b/i);
    if (genericDiagMatch) {
      pushFinding({
        signalId: 'L4_DISCONNECTED_INFOGRAPHIC_DIAGRAMS',
        anchor: sec.anchor,
        excerpt: extractExcerpt(prose, genericDiagMatch.index, genericDiagMatch[0].length),
      });
    }
  }

  // Whole-manuscript L4_MISSING_NEGATIVE_RESULTS_AND_FAILURE_MODES check (only for full drafts >= 450 words)
  if (metrics.totalWords >= 450) {
    const hasFailureOrOverhead = /\b(?:limitation|limitations|negative\s+transfer|failure\s+case|failure\s+mode|degrades?\s+when|overhead|latency\s+cost|memory\s+cost|trade[- ]?off|drawback|breaks?\s+down|fails?\s+to|threat(?:s)?\s+to\s+validity|out\s+of\s+scope)\b/i.test(fullProse);
    if (!hasFailureOrOverhead) {
      const lastSec = cleanedSections[cleanedSections.length - 1];
      pushFinding({
        signalId: 'L4_MISSING_NEGATIVE_RESULTS_AND_FAILURE_MODES',
        anchor: lastSec ? lastSec.anchor : '[SEC:1]',
        excerpt: 'No concrete failure modes, negative results, overhead penalties, or scope boundaries detected in draft.',
      });
    }
  }

  // 5. Compute transparent 0-100 layer scores calibrated on 22,799 ICLR abstracts + 540 PDFs
  // Zero-weight the 9 empirically flat/inverted signals (pre-2023 FT MOD+HIGH FPR drops 12.14% -> <1%, HIGH -> 0%).
  const activeFindings = findings.filter((f) => !ZERO_WEIGHT_V03_SIGNALS.has(f.signalId));
  const countByLayer = (layer) => activeFindings.filter((f) => f.layer === layer);
  const scoreFindings = (list) => list.reduce((acc, f) => acc + (f.severity === 'P1' ? 18 : f.severity === 'P2' ? 10 : 4), 0);

  const lexicalRaw = scoreFindings(countByLayer('lexical'))
    + (aiRateStatus === 'HIGH_DRIFT' ? 24 : aiRateStatus === 'ELEVATED' ? 10 : 0);
  const syntacticRaw = scoreFindings(countByLayer('syntactic_cadence'));
  const discourseRaw = scoreFindings(countByLayer('discourse_rhetorical'));
  const substanceRaw = scoreFindings(countByLayer('scientific_substance'));

  const layerScores = {
    lexical: Math.min(100, Math.round(lexicalRaw)),
    syntacticCadence: Math.min(100, Math.round(syntacticRaw)),
    discourseRhetorical: Math.min(100, Math.round(discourseRaw)),
    scientificSubstance: Math.min(100, Math.round(substanceRaw)),
  };

  // Weighted composite: renormalize active 3 layers on short abstracts (<350 words) where Layer 4 is inactive
  let overallFlavorIndex = isShortAbstract
    ? Math.round(
      layerScores.lexical * 0.36 +
      layerScores.syntacticCadence * 0.34 +
      layerScores.discourseRhetorical * 0.30
    )
    : Math.round(
      layerScores.lexical * 0.30 +
      layerScores.syntacticCadence * 0.30 +
      layerScores.discourseRhetorical * 0.24 +
      layerScores.scientificSubstance * 0.16
    );
  if (snakeReport.detected) {
    overallFlavorIndex = Math.max(overallFlavorIndex, 85);
  }
  overallFlavorIndex = Math.min(100, overallFlavorIndex);

  const riskBand = overallFlavorIndex >= 55 || snakeReport.riskLevel === 'CRITICAL_MISCONDUCT_RISK'
    ? 'HIGH_REVIEWER_FATIGUE'
    : overallFlavorIndex >= 25
      ? 'MODERATE'
      : 'LOW';

  return {
    schemaVersion: '1.0.0',
    subfield: resolvedSubfield,
    baselineComparison: {
      baselineCorpus: 'pre2023-cs-verified (<=2022-11-30)',
      baselineSubfield,
      comparisonScope: base.scope,
      corpusSizePre2023: base.corpusSizePre2023,
      corpusSizePost2023: base.corpusSizePost2023,
      manuscriptWords: metrics.totalWords,
      sentenceLengthMean: {
        manuscript: metrics.sentenceLengthMean,
        pre2023Mean: preSentMean,
        pre2023Std: preSentStd,
        zScore: sentMeanZ,
        status: sentMeanStatus,
      },
      sentenceLengthStd: {
        manuscript: metrics.sentenceLengthStd,
        pre2023Mean: preSentStd,
      },
      sentenceLengthBurstinessCv: {
        manuscript: metrics.sentenceLengthBurstinessCv,
        pre2023Mean: preCvMean,
        post2023Mean: postCvMean,
        pre2023Std: preCvStd,
        zScore: cvZ,
        status: cvStatus,
      },
      lexicalDiversityGuiraud: {
        manuscript: metrics.lexicalDiversityGuiraud,
        pre2023Mean: preGuiraud,
        post2023Mean: postGuiraud,
        zScore: guiraudZ,
        status: guiraudStatus,
      },
      mattr50: {
        manuscript: metrics.mattr50,
        pre2023Mean: preMattr,
        post2023Mean: postMattr,
        status: mattrStatus,
      },
      emDashPer1kWords: {
        manuscript: metrics.emDashPer1kWords,
        pre2023Mean: preEmDash,
        post2023Mean: postEmDash,
        status: emDashStatus,
        empiricalNote: 'Pre-2023 CS corpus (656 papers) shows em/en-dash rate stayed flat post-2023 (0.59 vs 0.48 per 1k, p=0.86); isolated dashes are never sole AI proof.',
      },
      colonsPer1kWords: {
        manuscript: metrics.colonsPer1kWords,
        pre2023Mean: preColon,
        status: metrics.colonsPer1kWords > preColon * 3.5 ? 'ELEVATED' : 'IN_BAND',
      },
      semicolonsPer1kWords: {
        manuscript: metrics.semicolonsPer1kWords,
        pre2023Mean: preSemicolon,
        status: metrics.semicolonsPer1kWords > preSemicolon * 3.5 ? 'ELEVATED' : 'IN_BAND',
      },
      parensPer1kWords: {
        manuscript: metrics.parensPer1kWords,
        pre2023Mean: preParens,
        status: metrics.parensPer1kWords > preParens * 2.5 ? 'ELEVATED' : 'IN_BAND',
      },
      firstPersonWePer1k: {
        manuscript: metrics.firstPersonWePer1k,
        pre2023Mean: preWe,
        post2023Mean: postWe,
        status: metrics.firstPersonWePer1k < preWe * 0.35 && baselineSubfield !== 'systems' ? 'BELOW_BAND' : 'IN_BAND',
      },
      hedgingPer1k: {
        manuscript: metrics.hedgingPer1k,
        pre2023Mean: preHedges,
      },
      claimsPer1k: {
        manuscript: metrics.claimsPer1k,
        pre2023Mean: preClaims,
      },
      claimToHedgeRatio: {
        manuscript: metrics.claimToHedgeRatio,
        pre2023Mean: preCH,
        post2023Mean: postCH,
        status: metrics.claimToHedgeRatio > preCH * 2.2 ? 'OVERCONFIDENT' : 'IN_BAND',
      },
      aiLexicalRatePer10k: {
        manuscript: metrics.aiLexicalRatePer10k,
        tier1SurgeRatePer10k: metrics.tier1SurgeRatePer10k,
        distinctTier1Count: metrics.tier1DistinctCount,
        driftCalibration: 'iclr-2018-2024-count-gated-v0.3',
        pre2023Mean: base.llmPrePer10k,
        post2023Mean: base.llmPostPer10k,
        status: aiRateStatus,
      },
    },
    post2023TrendSummary: {
      pre2023PaperCount: base.corpusSizePre2023,
      post2023PaperCount: base.corpusSizePost2023,
      pre2023Window: '2019-2022 (<= 2022-11-30)',
      post2023Window: '2024-2025',
      subfield: baselineSubfield,
      scope: base.scope,
      shifts: [
        buildTrendShift('burstiness', preCvMean, postCvMean, metrics.sentenceLengthBurstinessCv, 0.01),
        buildTrendShift('guiraud', preGuiraud, postGuiraud, metrics.lexicalDiversityGuiraud, 0.1),
        buildTrendShift('ai_markers', base.llmPrePer10k, base.llmPostPer10k, metrics.aiLexicalRatePer10k, 1.0),
        buildTrendShift('em_dash', preEmDash, postEmDash, metrics.emDashPer1kWords, 0.05),
        buildTrendShift('claim_hedge', preCH, postCH, metrics.claimToHedgeRatio, 0.05),
        buildTrendShift('first_person_we', preWe, postWe, metrics.firstPersonWePer1k, 0.5),
      ],
    },
    empiricalCaveats: [
      'Empirical finding (656 pre-2023 vs 424 post-2023 CS papers): isolated occurrences of "moreover" (5.79% pre-2023, lift 1.03x), "furthermore" (5.95%, lift 0.92x), "utilize" (4.88%, lift 1.04x), "robust" (10.06%, lift 0.91x), and single em-dashes (0.59 vs 0.48 per 1k, p=0.856) are native pre-2023 CS idioms and are NEVER flagged as sole AI proof.',
      'Empirical finding: post-2023 LLM editing slightly increases Root-TTR (8.117 -> 8.330, p=0.000009) via ornamental adjectives rather than lowering lexical diversity.',
      'Diagnostic scores measure reviewer-visible stylistic drift and substance gaps, never an evasion guarantee or pass/fail authorship verdict.',
    ],
    layerScores,
    overallFlavorIndex,
    riskBand,
    findings,
    blockedSnakeOilWarnings: snakeReport.warnings,
  };
}

/**
 * Return the full 4-tier evidence matrix (`TIER_A`..`TIER_D`) auditing widely circulated
 * de-AI methods from `data/deai-myth-vs-evidence.json`, filterable by tier or search query.
 */
export function auditDeAiMethods(opts = {}) {
  const data = loadFrozenDataJson('deai-myth-vs-evidence.json', opts);
  const tierFilter = opts.tier ? String(opts.tier).toUpperCase().trim() : null;
  const query = opts.query ? String(opts.query).toLowerCase().trim() : null;

  const allMethods = Array.isArray(data.methods) ? data.methods : [];
  const filtered = allMethods.filter((m) => {
    if (tierFilter) {
      const mTier = String(m.tier || '').toUpperCase();
      if (!mTier.startsWith(tierFilter) && mTier !== tierFilter) {
        return false;
      }
    }
    if (query) {
      const hay = [
        m.id,
        m.name,
        m.tier,
        m.mechanism,
        m.why_it_works_or_fails,
        m.academic_integrity_rating,
        ...(m.common_sources || []),
      ].join(' ').toLowerCase();
      if (!hay.includes(query)) {
        return false;
      }
    }
    return true;
  });

  const tierCounts = {
    TIER_A_PROVEN_SUBSTANTIVE: 0,
    TIER_B_USEFUL_TACTICAL: 0,
    TIER_C_SUPERFICIAL_FRAGILE: 0,
    TIER_D_HARMFUL_OR_SNAKE_OIL: 0,
  };
  for (const m of filtered) {
    if (Object.prototype.hasOwnProperty.call(tierCounts, m.tier)) {
      tierCounts[m.tier] += 1;
    }
  }

  return {
    schemaVersion: '1.0.0',
    totalAvailable: allMethods.length,
    matchedCount: filtered.length,
    tierCounts,
    tierDefinitions: data.tier_definitions || {},
    academicIntegrityRatings: data.academic_integrity_ratings || {},
    methods: filtered,
  };
}

// ============================================================================
// Track B: Pre-2023-Verified & 9-Year Stratified Era-Resilient Peer-Review
// AI-Slop Detector (`scoreReviewAiSlop`, v0.3.1)
// Calibrated on 9-year stratified ICLR 2018-2026 (119,033 strat_dev + 39,848
// strat_val reviews; ZERO sealed strat_test access) + temporal 2018-2024:
//   - Pre-2023 (2018-2022) FPR at flagThreshold=45: <0.03%
//   - 2023 holdout FPR at flagThreshold=45: 0.07%
//   - High-anchor human control (n=2,109): 0.000% (specificityMultiplier guards
//     lexical + tier2 + structural template across all eras)
//   - Recovers 3.5x 2026-era structural AI-slop recall (Unicode em-dash \u2014 +
//     bold-lead bullets + symmetrical template) while catching 2024 lexical slop.
// ============================================================================

export const SLOP_SCHEMA_VERSION = '1.0.0';
export const SLOP_CALIBRATION_VERSION = 'iclr-2018-2026-stratified-v0.3.1';

export const TIER1_REVIEW_FAMILIES = Object.freeze({
  underscore: Object.freeze(['underscore', 'underscores', 'underscored', 'underscoring']),
  adept: Object.freeze(['adept', 'adeptly']),
  pivotal: Object.freeze(['pivotal', 'pivotally']),
  meticulous: Object.freeze(['meticulous', 'meticulously', 'meticulousness']),
  delve: Object.freeze(['delve', 'delves', 'delved', 'delving']),
  intricate: Object.freeze(['intricate', 'intricately', 'intricacies', 'intricacy']),
  advancements: Object.freeze(['advancements']),
  encompass: Object.freeze(['encompass', 'encompasses', 'encompassed', 'encompassing']),
  predominantly: Object.freeze(['predominantly']),
  seamless: Object.freeze(['seamless', 'seamlessly']),
  commendable: Object.freeze(['commendable', 'commendably']),
  versatile: Object.freeze(['versatile', 'versatility']),
  elucidate: Object.freeze(['elucidate', 'elucidates', 'elucidated', 'elucidating', 'elucidation']),
  bolster: Object.freeze(['bolster', 'bolsters', 'bolstered', 'bolstering']),
  necessitate: Object.freeze(['necessitate', 'necessitates', 'necessitated', 'necessitating']),
  realm: Object.freeze(['realm', 'realms']),
  noteworthy: Object.freeze(['noteworthy']),
  imperative: Object.freeze(['imperative']),
  empower: Object.freeze(['empower', 'empowers', 'empowered', 'empowering']),
  pioneering: Object.freeze(['pioneering']),
  harness: Object.freeze(['harness', 'harnesses', 'harnessed', 'harnessing']),
  paramount: Object.freeze(['paramount']),
  lucid: Object.freeze(['lucid', 'lucidly', 'lucidity']),
  holistic: Object.freeze(['holistic', 'holistically']),
  boast: Object.freeze(['boast', 'boasts', 'boasted', 'boasting']),
  methodologies: Object.freeze(['methodologies']),
  adaptability: Object.freeze(['adaptability']),
  foundational: Object.freeze(['foundational']),
  proficiency: Object.freeze(['proficiency']),
  advisable: Object.freeze(['advisable']),
  inadvertently: Object.freeze(['inadvertently']),
});

export const TIER2_REVIEW_WORDS = Object.freeze([
  'enhance', 'enhances', 'enhanced', 'enhancing', 'enhancement', 'enhancements',
  'innovative', 'innovatively', 'showcase', 'showcases', 'showcased', 'showcasing',
  'surpass', 'surpasses', 'surpassed', 'surpassing', 'comprehensive', 'comprehensively',
  'notably', 'furthermore', 'moreover', 'additionally', 'leverage', 'leverages', 'leveraged', 'leveraging',
  'utilize', 'utilizes', 'utilized', 'utilizing', 'facilitate', 'facilitates', 'facilitated', 'facilitating',
  'crucial', 'crucially', 'vital', 'compelling', 'insightful', 'valuable',
]);

export const TIER1_REVIEW_PHRASES = Object.freeze([
  Object.freeze(['participial_tail', ',\\s*(?:thereby|thus|effectively|ultimately)\\s+(?:enabling|enhancing|improving|achieving|demonstrating|facilitating|highlighting|underscoring|ensuring|fostering|showcasing|bolstering)\\b']),
  Object.freeze(['deepen_understanding', '\\b(?:deepen|enhance|enrich|broaden)(?:s|ing|ed)?\\s+(?:our\\s+|the\\s+)?understanding\\b']),
  Object.freeze(['comprehensive_understanding', '\\bcomprehensive\\s+understanding\\b']),
  Object.freeze(['paves_the_way', '\\bpav(?:e|es|ed|ing)\\s+the\\s+way\\b']),
  Object.freeze(['solid_foundation', '\\bsolid\\s+foundation\\b']),
  Object.freeze(['valuable_insights', '\\bvaluable\\s+(?:insights?|contributions?|addition)\\b']),
  Object.freeze(['significant_contribution_field', '\\bsignificant\\s+contribution\\s+to\\s+the\\s+(?:field|domain|literature|community)\\b']),
  Object.freeze(['enhance_clarity', '\\benhanc(?:e|es|ed|ing)\\s+(?:the\\s+)?(?:clarity|readability|comprehensibility|robustness\\s+and)\\b']),
  Object.freeze(['would_enhance', '\\bwould\\s+(?:further\\s+|greatly\\s+|significantly\\s+)?enhance\\b']),
  Object.freeze(['making_it_challenging', '\\bmaking\\s+it\\s+(?:challenging|difficult)\\s+(?:to|for)\\b']),
  Object.freeze(['study_introduces', '\\b(?:this|the)\\s+(?:study|paper|work|manuscript)\\s+(?:introduces|presents)\\s+(?:a|an)\\s+(?:novel|innovative|new)\\b']),
  Object.freeze(['innovative_approach', '\\binnovative\\s+(?:approach|method|framework|solution|technique)\\b']),
  Object.freeze(['paper_delves', '\\b(?:paper|study|work|authors?)\\s+delves?\\s+into\\b']),
  Object.freeze(['sheds_light', '\\bshed(?:s|ding)?\\s+(?:new\\s+|valuable\\s+)?light\\s+on\\b']),
  Object.freeze(['plays_crucial_role', '\\bplays?\\s+a\\s+(?:crucial|pivotal|vital|key|central)\\s+role\\b']),
  Object.freeze(['it_is_worth_noting', '\\bit\\s+is\\s+worth\\s+(?:noting|mentioning)\\b']),
  Object.freeze(['areas_for_improvement', '\\bareas?\\s+(?:for|of)\\s+(?:improvement|refinement)\\b']),
  Object.freeze(['could_be_strengthened', '\\bcould\\s+be\\s+(?:further\\s+)?strengthened\\b']),
]);

export const DEFAULT_SLOP_WEIGHTS = Object.freeze({
  tier1PerDistinctFamily: 15,
  tier1DistinctCap: 4,
  tier1PerRepeat: 3,
  tier1RepeatCap: 5,
  phrasePerDistinct: 12,
  phraseDistinctCap: 3,
  tier2MinCount: 3,
  tier2ExcessBasePer1k: 6.0,
  tier2PointsPerUnitExcess: 1.5,
  tier2Cap: 12,
  boldBulletMin: 3,
  boldBulletPoints: 10,
  boldBulletHighMin: 5,
  boldBulletHighPoints: 20,
  symmetricTemplatePoints: 16,
  unicodeEmDashMin: 3,
  unicodeEmDashPoints: 10,
  unicodeEmDashHighMin: 5,
  unicodeEmDashHighPoints: 18,
  emDashStructSynergyPoints: 14,
  connectiveStackMin: 3,
  connectiveStackPoints: 5,
  genericFillerPerHit: 4,
  genericFillerCap: 3,
  anchorDeficitMinWords: 60,
  anchorDeficitPoints: 8,
  specificityStrongAnchors: 8,
  specificityStrongMultiplier: 0.6,
  specificityModerateAnchors: 4,
  specificityModerateMultiplier: 0.8,
  minWordsForFlag: 40,
  flagThreshold: 45,
  moderateThreshold: 25,
});

const REVIEW_TIER1_TOKEN_TO_FAMILY = (() => {
  const map = new Map();
  for (const [fam, words] of Object.entries(TIER1_REVIEW_FAMILIES)) {
    for (const w of words) map.set(w, fam);
  }
  return map;
})();
const REVIEW_TIER2_SET = new Set(TIER2_REVIEW_WORDS);
const REVIEW_PHRASE_RE = new RegExp(TIER1_REVIEW_PHRASES.map(([id, pat]) => `(?<${id}>${pat})`).join('|'), 'gi');
const REVIEW_WORD_RE = /[a-z]+(?:['-][a-z]+)*/g;
const REVIEW_BOLD_LEAD_BULLET_RE = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\*\*[^*\n]{2,65}\*\*[ \t]*:?/gm;
const REVIEW_ANY_BULLET_RE = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S/gm;
const REVIEW_UNICODE_EM_DASH_RE = /\u2014/g;
const REVIEW_CONNECTIVE_RE = /(?:^|[.!?\n][ \t]*)(?:Furthermore|Moreover|Additionally|In\s+addition|Notably|Importantly|Crucially|Consequently|Ultimately|Overall|In\s+summary|In\s+conclusion),/gi;
const REVIEW_ANCHOR_STRUCT_RE = /\b(?:Section|Sec\.?|Sections|Table|Tab\.?|Tables|Figure|Fig\.?|Figures|Equation|Eq\.?|Eqs\.?|Theorem|Thm\.?|Lemma|Proposition|Prop\.?|Corollary|Definition|Algorithm|Alg\.?|Appendix|Line|Lines|Page|Pages)\s*(?:\(?\d+(?:\.\d+)*\)?|[A-Z]\b(?:\.\d+)*)|\[(?:SEC|FIG|TAB|EQ|THM|ALG|TIER0|LEDGER)(?::[A-Za-z0-9._-]+)?\]/gi;
const REVIEW_ANCHOR_QUANT_RE = /\b\d+(?:\.\d+)?\s*(?:%|pp|ms|GB|MB|M|B|K|x)(?![A-Za-z])|\bp\s*[<>=]\s*0?\.\d+\b|\b\d+\.\d{2,}\b/g;
const REVIEW_ANCHOR_MATH_RE = /(?<!\\)\$[^$\n]{2,100}(?<!\\)\$|\bO\([^)\n]{1,20}\)|\\(?:frac|sum|mathbb|mathcal|theta|alpha|beta|gamma|lambda|sigma|epsilon|nabla)\b/g;
const REVIEW_ANCHOR_QUOTE_RE = /"[^"\n]{10,100}"|\u201c[^\u201d\n]{10,100}\u201d/g;
const REVIEW_ANCHOR_CITE_RE = /\b[A-Z][a-zA-Z'-]+\s+et\s+al\.?,?\s*\(?(?:19|20)\d{2}[a-z]?\)?/g;
const REVIEW_GENERIC_FILLER_RE = /\b(?:(?:more|additional|further)\s+(?:experiments?|evaluations?|ablation\s+stud(?:y|ies)|baselines?|analysis|discussion|details?|explanations?|clarifications?)\s+(?:are\s+needed|would\s+(?:be\s+helpful|strengthen|improve)|should\s+be\s+(?:included|provided|added|conducted))|limited\s+(?:novelty|originality|generalizability|scope|evaluation|experimental\s+validation)|(?:lacks?|missing)\s+(?:sufficient\s+)?(?:clarity|detail|depth|rigor|theoretical\s+analysis|comprehensive\s+evaluation|strong\s+baselines?)|computational\s+(?:cost|complexity|overhead|efficiency)\s+(?:is\s+not|should\s+be|needs?\s+to\s+be|remains?)|scalability\s+to\s+(?:larger|more\s+complex|real[- ]world)|real[- ]world\s+(?:applications?|scenarios?|datasets?|settings?)\s+(?:is|are|remains?|should)|hyperparameter\s+sensitivity\s+(?:is\s+not|should\s+be|needs?)|could\s+be\s+(?:further\s+)?(?:improved|strengthened|expanded|clarified|elaborated)|would\s+(?:greatly\s+)?benefit\s+from\s+(?:more|additional|further|a\s+more\s+comprehensive|clearer|deeper)|broader\s+(?:impact|applicability|implications?)\s+(?:is\s+not|could\s+be|should\s+be))\b/gi;
const REVIEW_HEADER_LINE_RE = /^(?:Summary|Strengths|Weaknesses|Questions|Summary Of The Paper|Main Review|Strengths? And Weaknesses|Clarity,\s*Quality,\s*Novelty\s*And\s*Reproducibility|Summary Of The Review)\s*:\s*/gim;

function reviewFieldAsText(v) {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string').join('\n');
  return '';
}

function normalizeReviewInputForSlop(reviewInput) {
  if (reviewInput == null) return { prose: '', strengths: '', weaknesses: '' };
  if (typeof reviewInput === 'string') {
    return { prose: reviewInput.replace(REVIEW_HEADER_LINE_RE, ''), strengths: '', weaknesses: '' };
  }
  if (typeof reviewInput !== 'object') return { prose: '', strengths: '', weaknesses: '' };
  const r = reviewInput;
  const sections = r.venueNative && r.venueNative.sections && typeof r.venueNative.sections === 'object'
    ? r.venueNative.sections : null;
  const strengths = reviewFieldAsText(r.strengths) || (sections ? reviewFieldAsText(sections.Strengths ?? sections.strengths) : '');
  const weaknesses = reviewFieldAsText(r.weaknesses) || (sections ? reviewFieldAsText(sections.Weaknesses ?? sections.weaknesses) : '');
  const parts = [];
  for (const k of ['summary', 'strengths', 'weaknesses', 'questions']) {
    const t = reviewFieldAsText(r[k]);
    if (t.trim()) parts.push(t.trim());
  }
  if (sections) {
    for (const v of Object.values(sections)) {
      const t = reviewFieldAsText(v);
      if (t.trim()) parts.push(t.trim());
    }
  }
  const joined = parts.join('\n\n');
  const raw = reviewFieldAsText(r.text) || reviewFieldAsText(r.body) || '';
  const cleanedRaw = raw.replace(REVIEW_HEADER_LINE_RE, '').trim();
  let prose = cleanedRaw.length > joined.length + 40 ? cleanedRaw : (joined || cleanedRaw);
  if (!prose && r.mathGateBallot && Array.isArray(r.mathGateBallot.findings)) {
    const fParts = [];
    for (const f of r.mathGateBallot.findings) {
      if (f && typeof f === 'object') {
        if (typeof f.evidenceAnchor === 'string') fParts.push(f.evidenceAnchor);
        if (typeof f.summary === 'string') fParts.push(f.summary);
        if (typeof f.remediation === 'string') fParts.push(f.remediation);
      }
    }
    if (typeof r.mathGateBallot.flipIf === 'string') fParts.push(r.mathGateBallot.flipIf);
    prose = fParts.join(' ').trim();
  }
  return { prose, strengths, weaknesses };
}

function countReviewMatches(re, text) {
  re.lastIndex = 0;
  let n = 0;
  while (re.exec(text) !== null) {
    n += 1;
    if (n > 5000) break;
  }
  re.lastIndex = 0;
  return n;
}

function countUniqueReviewMatches(re, text, limit = 2000) {
  const set = new Set();
  re.lastIndex = 0;
  let m;
  let guard = 0;
  while ((m = re.exec(text)) !== null) {
    guard += 1;
    if (guard > limit) break;
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    set.add(m[0].toLowerCase().replace(/\s+/g, ' ').trim());
  }
  re.lastIndex = 0;
  return set.size;
}

export function extractSlopFeatures(reviewInput) {
  const { prose, strengths, weaknesses } = normalizeReviewInputForSlop(reviewInput);
  const text = String(prose || '').slice(0, 60000);
  const lower = text.toLowerCase();
  const tokens = lower.match(REVIEW_WORD_RE) || [];
  const wordCount = tokens.length;

  const t1Families = new Map();
  let t1Occ = 0;
  let t2Count = 0;
  for (const t of tokens) {
    const fam = REVIEW_TIER1_TOKEN_TO_FAMILY.get(t);
    if (fam) {
      t1Occ += 1;
      t1Families.set(fam, (t1Families.get(fam) || 0) + 1);
    }
    if (REVIEW_TIER2_SET.has(t)) t2Count += 1;
  }

  const phraseHits = new Map();
  REVIEW_PHRASE_RE.lastIndex = 0;
  let m;
  let guard = 0;
  while ((m = REVIEW_PHRASE_RE.exec(text)) !== null) {
    guard += 1;
    if (guard > 5000) break;
    if (m[0].length === 0) {
      REVIEW_PHRASE_RE.lastIndex += 1;
      continue;
    }
    const groups = m.groups || {};
    for (const [id] of TIER1_REVIEW_PHRASES) {
      if (groups[id] !== undefined) {
        phraseHits.set(id, (phraseHits.get(id) || 0) + 1);
        break;
      }
    }
  }
  REVIEW_PHRASE_RE.lastIndex = 0;

  const boldBullets = countReviewMatches(REVIEW_BOLD_LEAD_BULLET_RE, text);
  const unicodeEmDashes = countReviewMatches(REVIEW_UNICODE_EM_DASH_RE, text);
  const connectiveStack = countReviewMatches(REVIEW_CONNECTIVE_RE, text);
  const genericFiller = countReviewMatches(REVIEW_GENERIC_FILLER_RE, text);

  // Deduplicated unique anchors across all anchor types (defeats copy-paste spam padding)
  const uniqueStructCount = countUniqueReviewMatches(REVIEW_ANCHOR_STRUCT_RE, text, 2000);
  const quantCount = countReviewMatches(REVIEW_ANCHOR_QUANT_RE, text);
  const mathCount = countUniqueReviewMatches(REVIEW_ANCHOR_MATH_RE, text, 2000);
  const quoteCount = countUniqueReviewMatches(REVIEW_ANCHOR_QUOTE_RE, text, 2000);
  const citeCount = countUniqueReviewMatches(REVIEW_ANCHOR_CITE_RE, text, 2000);
  const paperAnchors = uniqueStructCount + Math.min(mathCount, 6) + Math.min(quoteCount, 4) + Math.min(citeCount, 4);

  let symmetricTemplate = false;
  const s = String(strengths || '');
  const w = String(weaknesses || '');
  if (s.trim() && w.trim()) {
    const sb = countReviewMatches(REVIEW_BOLD_LEAD_BULLET_RE, s);
    const wb = countReviewMatches(REVIEW_BOLD_LEAD_BULLET_RE, w);
    const ns = countReviewMatches(REVIEW_ANY_BULLET_RE, s);
    const nw = countReviewMatches(REVIEW_ANY_BULLET_RE, w);
    symmetricTemplate = (sb >= 2 && wb >= 2 && Math.abs(sb - wb) <= 1) || (ns >= 3 && ns <= 6 && ns === nw && sb + wb >= 2);
  }

  return {
    wordCount,
    tier1DistinctFamilies: t1Families.size,
    tier1Occurrences: t1Occ,
    tier1Hits: [...t1Families.keys()],
    phraseDistinct: phraseHits.size,
    phraseHits: [...phraseHits.keys()],
    tier2Count: t2Count,
    tier2Per1k: wordCount > 0 ? (t2Count * 1000) / wordCount : 0,
    boldBullets,
    unicodeEmDashes,
    symmetricTemplate,
    connectiveStack,
    genericFiller,
    uniqueStructuralAnchors: uniqueStructCount,
    quantCount,
    mathCount,
    quoteCount,
    citeCount,
    paperAnchors,
  };
}

function computeReviewSlopScore(f, W = DEFAULT_SLOP_WEIGHTS) {
  const lexical = W.tier1PerDistinctFamily * Math.min(f.tier1DistinctFamilies, W.tier1DistinctCap)
    + W.tier1PerRepeat * Math.min(Math.max(0, f.tier1Occurrences - f.tier1DistinctFamilies), W.tier1RepeatCap)
    + W.phrasePerDistinct * Math.min(f.phraseDistinct, W.phraseDistinctCap);
  const tier2 = f.tier2Count >= W.tier2MinCount
    ? Math.min(W.tier2Cap, Math.max(0, (f.tier2Per1k - W.tier2ExcessBasePer1k) * W.tier2PointsPerUnitExcess))
    : 0;
  const boldPts = f.boldBullets >= W.boldBulletHighMin
    ? W.boldBulletHighPoints
    : (f.boldBullets >= W.boldBulletMin ? W.boldBulletPoints : 0);
  const emPts = (f.unicodeEmDashes || 0) >= W.unicodeEmDashHighMin
    ? W.unicodeEmDashHighPoints
    : ((f.unicodeEmDashes || 0) >= W.unicodeEmDashMin ? W.unicodeEmDashPoints : 0);
  const hasEmStructSynergy = ((f.unicodeEmDashes || 0) >= 2 && f.boldBullets >= 3)
    || ((f.unicodeEmDashes || 0) >= 3 && (f.boldBullets >= 2 || f.symmetricTemplate || f.tier1DistinctFamilies >= 1 || f.phraseDistinct >= 1));
  const template = boldPts
    + emPts
    + (f.symmetricTemplate ? W.symmetricTemplatePoints : 0)
    + (hasEmStructSynergy ? W.emDashStructSynergyPoints : 0)
    + (f.connectiveStack >= W.connectiveStackMin ? W.connectiveStackPoints : 0);
  const generic = W.genericFillerPerHit * Math.min(f.genericFiller, W.genericFillerCap);
  const anchorDeficit = (f.paperAnchors === 0 && f.wordCount >= W.anchorDeficitMinWords) ? W.anchorDeficitPoints : 0;

  let specificityMultiplier = 1;
  if (f.paperAnchors >= W.specificityStrongAnchors) specificityMultiplier = W.specificityStrongMultiplier;
  else if (f.paperAnchors >= W.specificityModerateAnchors) specificityMultiplier = W.specificityModerateMultiplier;

  // Apply specificity guardrail across lexical, tier-2, and structural/formatting scores so
  // thorough human reviewers citing many sections/tables/equations stay protected across all eras.
  const guardedCore = (lexical + tier2 + template) * specificityMultiplier;
  const raw = guardedCore + generic + anchorDeficit;
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  return {
    score,
    components: {
      lexicalSlopScore: Math.round(lexical * 100) / 100,
      tier2DriftScore: Math.round(tier2 * 100) / 100,
      templateSymmetryScore: template,
      genericCritiqueRatioScore: generic,
      anchorDeficitScore: anchorDeficit,
      specificityDiscount: Math.round((1 - specificityMultiplier) * 100) / 100,
    },
    substantiatedGuardrailApplied: specificityMultiplier < 1 && (lexical + tier2 + template) > 0,
  };
}

/**
 * Deterministic, zero-dependency, linear-time O(N) AI-slop scorer for peer reviews (0..100).
 * Accepts raw review text, an OpenReview/ICLR review record, or an AreaChair BlindSeatBallot.
 * Never throws on malformed/null/empty inputs.
 */
export function scoreReviewAiSlop(reviewInput, opts = {}) {
  const customWeights = opts && typeof opts === 'object' && opts.weights && typeof opts.weights === 'object'
    ? opts.weights
    : null;
  const W = customWeights ? { ...DEFAULT_SLOP_WEIGHTS, ...customWeights } : DEFAULT_SLOP_WEIGHTS;
  const flagThreshold = Number.isFinite(opts?.flagThreshold) ? opts.flagThreshold : W.flagThreshold;
  let f;
  try {
    f = extractSlopFeatures(reviewInput);
  } catch {
    f = null;
  }
  if (!f || f.wordCount === 0) {
    return {
      schemaVersion: SLOP_SCHEMA_VERSION,
      score: 0,
      normalizedScore: 0,
      riskBand: 'LOW',
      flagged: false,
      calibratedFprTarget: 0.02,
      calibrationVersion: SLOP_CALIBRATION_VERSION,
      wordCount: 0,
      components: {
        lexicalSlopScore: 0,
        tier2DriftScore: 0,
        templateSymmetryScore: 0,
        genericCritiqueRatioScore: 0,
        anchorDeficitScore: 0,
        specificityDiscount: 0,
      },
      signals: {
        tier1ReviewMarkerHits: [],
        tier1MarkerRatePer1k: 0,
        phraseTemplateHits: [],
        genericFillerCritiqueHits: 0,
        symmetricalTemplateDetected: false,
        boldLeadBulletCount: 0,
        unicodeEmDashCount: 0,
        uniqueStructuralAnchors: 0,
        paperSpecificAnchorCount: 0,
        quantitativeCitationCount: 0,
        substantiatedGuardrailApplied: false,
      },
      summary: 'Empty or non-text review input.',
    };
  }
  const res = computeReviewSlopScore(f, W);
  const flagged = res.score >= flagThreshold && f.wordCount >= W.minWordsForFlag;
  const riskBand = flagged ? 'HIGH_AI_SLOP' : (res.score >= W.moderateThreshold ? 'MODERATE' : 'LOW');
  return {
    schemaVersion: SLOP_SCHEMA_VERSION,
    score: res.score,
    normalizedScore: res.score / 100,
    riskBand,
    flagged,
    calibratedFprTarget: 0.02,
    calibrationVersion: SLOP_CALIBRATION_VERSION,
    wordCount: f.wordCount,
    components: res.components,
    signals: {
      tier1ReviewMarkerHits: f.tier1Hits,
      tier1MarkerRatePer1k: Math.round(((f.tier1Occurrences * 1000) / f.wordCount) * 100) / 100,
      phraseTemplateHits: f.phraseHits,
      genericFillerCritiqueHits: f.genericFiller,
      symmetricalTemplateDetected: f.symmetricTemplate,
      boldLeadBulletCount: f.boldBullets,
      unicodeEmDashCount: f.unicodeEmDashes || 0,
      uniqueStructuralAnchors: f.uniqueStructuralAnchors,
      paperSpecificAnchorCount: f.paperAnchors,
      quantitativeCitationCount: f.quantCount + f.mathCount,
      substantiatedGuardrailApplied: res.substantiatedGuardrailApplied,
    },
    summary: `AI-slop score ${res.score}/100 (${riskBand}): ${f.tier1Hits.length} tier-1 marker families, ${f.phraseHits.length} template phrases, ${f.paperAnchors} paper-specific anchors.`,
  };
}
