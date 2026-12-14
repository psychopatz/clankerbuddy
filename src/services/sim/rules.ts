/**
 * Unified barrel for ClankersRealm declarative rules, DSL parser/formatter,
 * external AI Scenario Builder prompt kit, JSON patch importer/merger, and Depth Grader.
 * Re-exports all symbols for 100% backward-compatible imports.
 */
export {
  applyRuleSpawnedEnemies,
  clearRuleTraceLog,
  computeReactiveUiOverrides,
  computeRuleRollDifficultyMod,
  evaluateRuleCondition,
  evaluateWorldRules,
  getRuleTraceLog,
  ruleMatchesConditions,
  type RuleEvalContext,
  type RuleEvaluationResult,
  type RuleToastDirective,
} from './rulesEngine';

export {
  formatRuleActionDsl,
  formatRuleConditionDsl,
  formatWorldRuleDsl,
  parseWorldRuleDsl,
} from './ruleDsl';

export { buildExternalAiPromptKit, type PromptKitScope } from './aiPromptKit';

export {
  mergeWorldSchemaPatch,
  parseAndLintSchemaPaste,
  type SmartPasteResult,
} from './schemaPatch';

export {
  buildScoreUpgradePrompt,
  evaluateScenarioDepth,
  type ScenarioDepthReport,
  type ScenarioScoreGrade,
  type ScenarioScorePillar,
} from './scenarioGrader';
