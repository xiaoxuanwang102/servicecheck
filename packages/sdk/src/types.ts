/**
 * Shared types for the eval SDK.
 *
 * These types are defined locally to avoid importing from core packages,
 * keeping the SDK dependency-free from server internals.
 */

// ============================================================================
// PAGINATION
// ============================================================================

export interface Pagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage?: boolean;
  hasPrevPage?: boolean;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  pagination: Pagination;
}

// ============================================================================
// PROMPTS
// ============================================================================

export interface Prompt {
  id: string;
  name: string;
  description?: string;
  content: string;
  status?: string;
  tags?: string[];
  /** Mock tools this agent uses when a run or chat names none. */
  toolFixtureIds?: string[];
  adapterConfig?: {
    adapterType?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface CreatePromptDto {
  name: string;
  description?: string;
  content: string;
  status?: 'active' | 'draft' | 'archived';
  tags?: string[];
  toolFixtureIds?: string[];
  adapterConfig?: {
    adapterType?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
  };
}

export interface UpdatePromptDto extends Partial<CreatePromptDto> {}

export interface ListPromptsParams {
  status?: string;
  page?: number;
  limit?: number;
}

export interface ListPromptsResponse {
  prompts: Prompt[];
  total: number;
}

// ============================================================================
// SCENARIOS
// ============================================================================

export interface Scenario {
  id: string;
  name: string;
  description?: string;
  prompt: string;
  context?: {
    situation?: string;
    objective?: string;
    background?: string;
    constraints?: string[];
  };
  status?: string;
  category?: string;
  difficulty?: string;
  tags?: string[];
  personaIds?: string[];
  scorecardId?: string;
  simulationMode?: 'text' | 'websocket' | 'phone';
  phoneNumber?: string;
  promptVariables?: Array<{
    name: string;
    type: 'string' | 'number' | 'boolean' | 'date' | 'array';
    defaultValue: string;
    description?: string;
    required?: boolean;
  }>;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateScenarioDto {
  name: string;
  description?: string;
  prompt: string;
  context?: {
    situation?: string;
    objective?: string;
    background?: string;
    constraints?: string[];
  };
  status?: 'draft' | 'active' | 'paused' | 'completed' | 'archived';
  category?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  tags?: string[];
  personaIds: string[];
  scorecardId?: string;
  simulationMode?: 'text' | 'websocket' | 'phone';
  phoneNumber?: string;
  promptVariables?: Array<{
    name: string;
    type: 'string' | 'number' | 'boolean' | 'date' | 'array';
    defaultValue: string;
    description?: string;
    required?: boolean;
  }>;
}

export interface UpdateScenarioDto extends Partial<CreateScenarioDto> {}

export interface ListScenariosParams {
  status?: string;
  category?: string;
  difficulty?: string;
  tags?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface ListScenariosResponse {
  scenarios: Scenario[];
  total: number;
  pagination?: Pagination;
}

// ============================================================================
// EXECUTIONS
// ============================================================================

export interface Execution {
  id: string;
  /** UUID format: exec_<uuid>. Used to link scorecard results. */
  executionId?: string;
  scenarioId: string;
  /** The Prompt entity used for this execution */
  promptId?: string;
  personaId?: string;
  status: string;
  mode?: 'text' | 'phone';
  triggerId?: string;
  triggeredBy?: string;
  startTime?: string;
  endTime?: string;
  duration?: number;
  overallScore?: number;
  errorMessages?: string[];
  stepResults?: Array<{
    stepId: string;
    status: string;
    role?: 'persona' | 'agent' | 'tool';
    actualResponse?: string;
    expectedResponse?: string;
    score?: number;
    duration?: number;
    startTime?: string;
    endTime?: string;
    errorMessages?: string[];
    metadata?: Record<string, any>;
  }>;
  scorecardResults?: ScorecardEvaluationResult;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExecuteScenarioDto {
  /** The Prompt entity that defines the agent under test (required) */
  promptId: string;
  mode?: 'text' | 'phone';
  phoneNumber?: string;
  personaId?: string;
  scorecardId?: string;
  toolFixtureIds?: string[];
  parameters?: Record<string, any>;
  triggerId?: string;
  environment?: string;
  priority?: number;
  dryRun?: boolean;
}

export interface ListExecutionsParams {
  scenarioId?: string;
  promptId?: string;
  personaId?: string;
  status?: string;
  triggerId?: string;
  triggeredBy?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListExecutionsResponse {
  executions: Execution[];
  total: number;
  pagination?: Pagination;
}

export interface WaitForCompletionOptions {
  /** Polling interval in milliseconds (default: 2000) */
  intervalMs?: number;
  /** Maximum time to wait in milliseconds (default: 300000 = 5 min) */
  timeoutMs?: number;
}

export interface EvaluateExecutionRequest {
  scorecardId: string;
  /** Optional OpenAI API key for the LLM judge. Falls back to server-configured key. */
  apiKey?: string;
}

export interface ScorecardEvaluationResult {
  scorecardId: string;
  resultId: string;
  overallScore: number;
  passed: boolean;
  categoryScores: Record<string, number>;
  criteriaResults: Array<{
    criteriaId: string;
    criteriaKey: string;
    criteriaName?: string;
    categoryId: string;
    categoryName?: string;
    passed: boolean;
    result: any;
    reasoning?: string;
    evidence?: string[];
  }>;
  evaluatedAt: string;
}

// ============================================================================
// PERSONAS
// ============================================================================

export interface Persona {
  id: string;
  name: string;
  gender: string;
  emotion: string;
  language: string;
  accent: string;
  intentClarity: string;
  speechStyle: string;
  backgroundNoise: boolean;
  allowInterruptions: boolean;
  description?: string;
  backstory?: string;
  variables?: Record<string, string>;
  voiceId?: string;
  voiceProvider?: string;
  tags?: string[];
  agentId?: string;
  agentConfig?: {
    promptTemplate?: string;
    voice?: {
      voiceId?: string;
      provider?: string;
    };
    behavior?: {
      interruptionFrequency?: string;
      responseSpeed?: string;
      verbosity?: string;
    };
  };
  voice?: {
    gender?: string;
    age?: string;
    accent?: string;
    clarity?: string;
    pace?: string;
    volume?: string;
    tone?: string;
    voiceId?: string;
    provider?: string;
  };
  behavior?: {
    personality?: string;
    emotionalState?: string;
    cooperationLevel?: string;
    patience?: string;
    communicationStyle?: string;
  };
  conversationTraits?: {
    allowInterruptions?: boolean;
    interruptionFrequency?: string;
    asksClarifyingQuestions?: boolean;
    repeatsInformation?: boolean;
    goesOffTopic?: boolean;
  };
  environment?: {
    backgroundNoise?: boolean;
    noiseType?: string;
    connectionQuality?: string;
  };
  isActive?: boolean;
  isDefault?: boolean;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreatePersonaDto {
  name: string;
  gender: string;
  emotion: string;
  language: string;
  accent: string;
  intentClarity: string;
  speechStyle: string;
  backgroundNoise: boolean;
  allowInterruptions: boolean;
  description?: string;
  backstory?: string;
  variables?: Record<string, string>;
  voiceId?: string;
  voiceProvider?: string;
  tags?: string[];
  agentId?: string;
  agentConfig?: {
    promptTemplate?: string;
    voice?: {
      voiceId?: string;
      provider?: string;
    };
    behavior?: {
      interruptionFrequency?: string;
      responseSpeed?: string;
      verbosity?: string;
    };
  };
  voice?: {
    gender?: string;
    age?: string;
    accent?: string;
    clarity?: string;
    pace?: string;
    volume?: string;
    tone?: string;
    voiceId?: string;
    provider?: string;
  };
  behavior?: {
    personality?: string;
    emotionalState?: string;
    cooperationLevel?: string;
    patience?: string;
    communicationStyle?: string;
  };
  conversationTraits?: {
    allowInterruptions?: boolean;
    interruptionFrequency?: string;
    asksClarifyingQuestions?: boolean;
    repeatsInformation?: boolean;
    goesOffTopic?: boolean;
  };
  environment?: {
    backgroundNoise?: boolean;
    noiseType?: string;
    connectionQuality?: string;
  };
}

export interface UpdatePersonaDto extends Partial<CreatePersonaDto> {
  isActive?: boolean;
  isDefault?: boolean;
}

export interface ListPersonasParams {
  emotion?: string;
  language?: string;
  gender?: string;
  accent?: string;
  isActive?: boolean;
  isDefault?: boolean;
  tags?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface ListPersonasResponse {
  personas: Persona[];
  total: number;
  pagination?: Pagination;
}

// ============================================================================
// SCORECARDS
// ============================================================================

export interface Scorecard {
  id: string;
  name: string;
  description?: string;
  status?: string;
  passingThreshold?: number;
  scoringAlgorithm?: string;
  tags?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ScorecardCategory {
  id: string;
  scorecardId: string;
  name: string;
  description?: string;
  weight?: number;
  order?: number;
}

export interface ScorecardCriteria {
  id: string;
  scorecardId: string;
  categoryId: string;
  name: string;
  description?: string;
  type?: string;
  weight?: number;
  passingThreshold?: number;
  settings?: Record<string, unknown>;
  threshold?: Record<string, unknown>;
  isActive?: boolean;
}

export interface ScorecardCriteriaResult {
  criteriaId: string;
  criteriaKey: string;
  criteriaName: string;
  categoryId: string;
  categoryName: string;
  result: boolean | number | string;
  passed: boolean;
  reasoning: string;
  evidence: string[];
  criteriaVersion?: number;
  categoryVersion?: number;
  /** Criterion could not be evaluated (no ground truth, judge unavailable); excluded from the score. */
  notApplicable?: boolean;
  /** Verdict not trustworthy as given (judge cited no quote); show as "Needs review". */
  needsReview?: boolean;
}

export interface ScorecardResult {
  id: string;
  scorecardId: string;
  scenarioExecutionId?: string;
  callId?: string;
  executionId?: string;
  overallScore?: number;
  status?: string;
  categoryScores?: Array<{
    categoryId: string;
    categoryName?: string;
    score: number;
    passed: boolean;
  }>;
  criteriaResults?: ScorecardCriteriaResult[];
  /** @deprecated Use criteriaResults instead */
  criteriaScores?: Array<{
    criteriaId: string;
    score: number;
    passed: boolean;
    feedback?: string;
  }>;
  analysisMetadata?: {
    processingTime: number;
    transcriptLength: number;
    criteriaCount: number;
    analysisTimestamp: string;
  };
  createdAt?: string;
}

export interface CreateScorecardDto {
  name: string;
  description?: string;
  status?: 'active' | 'inactive' | 'draft';
  passingThreshold?: number;
  scoringAlgorithm?: 'weighted_average' | 'simple_average' | 'minimum_all' | 'pass_fail';
  tags?: string[];
}

export interface UpdateScorecardDto extends Partial<CreateScorecardDto> {}

export interface ListScorecardsParams {
  page?: number;
  limit?: number;
  status?: string;
}

export interface ListScorecardsResponse {
  scorecards: Scorecard[];
  total: number;
  pagination?: Pagination;
}

export interface ScorecardDefaultResponse {
  scorecard: Scorecard;
  source: string;
}

export interface EvaluateRequest {
  transcript: string;
  callId?: string;
  executionId?: string;
}

export interface CreateScorecardResultDto {
  scorecardId: string;
  callId?: string;
  executionId?: string;
  overallScore?: number;
  status?: string;
  categoryScores?: Array<{
    categoryId: string;
    score: number;
    passed: boolean;
  }>;
  criteriaScores?: Array<{
    criteriaId: string;
    score: number;
    passed: boolean;
    feedback?: string;
  }>;
}

// ============================================================================
// TOOL FIXTURES
// ============================================================================

export interface ToolFixture {
  id: string;
  name: string;
  description: string;
  parameters?: Record<string, any>;
  mockResponses?: Array<{
    when?: Record<string, any>;
    isDefault?: boolean;
    return: any;
    description?: string;
  }>;
  tags?: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateToolFixtureDto {
  name: string;
  description: string;
  parameters?: Record<string, any>;
  mockResponses?: Array<{
    when?: Record<string, any>;
    isDefault?: boolean;
    return: any;
    description?: string;
  }>;
  tags?: string[];
  isActive?: boolean;
}

export interface UpdateToolFixtureDto extends Partial<CreateToolFixtureDto> {}

export interface ListToolFixturesParams {
  isActive?: boolean;
  tags?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface ListToolFixturesResponse {
  toolFixtures: ToolFixture[];
  total: number;
  pagination?: Pagination;
}

export interface ToolFixtureStats {
  total: number;
  active: number;
  inactive: number;
  byTag: Record<string, number>;
}

// ============================================================================
// SETTINGS
// ============================================================================

export interface Settings {
  id: string;
  providerKeys: {
    openai?: string;
    anthropic?: string;
    http?: string;
  };
  /** OpenAI-/Anthropic-compatible host for persona + judge calls. */
  simulationBaseUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpdateSettingsDto {
  providerKeys?: Record<string, string>;
  simulationBaseUrl?: string;
}

/** Where a provider's key is resolved from — null means the engine cannot reach that provider. */
export type KeySource = 'settings' | 'env' | null;

export interface SettingsStatus {
  /** Keys are masked (••••abcd). Never send a masked value back on update. */
  settings: Settings;
  keySources: Record<string, KeySource>;
  /** False means no run can reach an LLM — the first-run blocker worth surfacing prominently. */
  hasAnyKey: boolean;
}

/**
 * A criterion verdict: pass/fail, or a 0-10 score. Values written before normalisation may still be
 * strings ("pass"/"fail"), so read them through `normalizeVerdict`.
 */
export type CriterionVerdict = boolean | number;

// ============================================================================
// CHAT
// ============================================================================

export interface ChatSession {
  sessionId: string;
  executionId: string;
}

export interface ChatRequest {
  promptId: string;
}

export interface ChatResponse {
  content: string;
  latencyMs?: number;
  toolCalls?: Array<{
    id: string;
    name: string;
    arguments: Record<string, any>;
    result?: any;
  }>;
}

// ============================================================================
// CLIENT CONFIG
// ============================================================================

export type ServiceCheckProvider =
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'dashscope-cn'
  | 'dashscope-intl';

export type ServiceCheckEndpointProfile =
  | 'openai-official'
  | 'anthropic-official'
  | 'deepseek-official'
  | 'dashscope-cn-official'
  | 'dashscope-intl-official';

export interface TemporaryCredentialStatus {
  provider: ServiceCheckProvider;
  configured: boolean;
  last4?: string;
  expiresInSeconds?: number;
}

export interface ServiceCheckProject {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  templateKey?: string;
  isDemo: boolean;
  modelConfig: {
    provider: ServiceCheckProvider;
    endpointProfile: ServiceCheckEndpointProfile;
    model: string;
    temperature: number;
    maxTokens: number;
  };
  evaluationConfig: {
    judgeProvider: ServiceCheckProvider;
    judgeEndpointProfile: ServiceCheckEndpointProfile;
    judgeModel: string;
    rubricVersion: string;
    hardRuleVersion: string;
  };
  currentPromptVersionId?: string;
  currentKnowledgeBaseVersionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PromptVersion {
  id: string;
  projectId: string;
  parentVersionId?: string;
  sourceOptimizationTaskId?: string;
  version: number;
  content: string;
  contentHash: string;
  source: 'user' | 'optimizer' | 'user_edit';
  changeSummary: string;
  status: 'draft' | 'baseline' | 'candidate' | 'accepted' | 'rejected' | 'archived';
  knowledgeBaseVersionId: string;
  modelConfigSnapshot: Record<string, unknown>;
  evaluationConfigSnapshot: Record<string, unknown>;
  createdAt: string;
}

export interface KnowledgeBaseVersion {
  id: string;
  projectId: string;
  version: number;
  sourceName: string;
  mimeType: string;
  content: string;
  injectionContent: string;
  originalCharCount: number;
  storedCharCount: number;
  storageTruncated: boolean;
  storageNotice: string;
  injectedCharCount: number;
  truncated: boolean;
  injectionNotice: string;
  contentHash: string;
  summary: string;
  changeSummary: string;
  createdAt: string;
}

export interface ServiceCheckProjectDetail {
  project: ServiceCheckProject;
  promptVersion: PromptVersion;
  knowledgeBaseVersion: KnowledgeBaseVersion;
}

export interface CreateServiceCheckProject {
  name: string;
  description?: string;
  prompt: string;
  knowledgeContent: string;
  knowledgeSourceName?: string;
  knowledgeMimeType?: 'text/plain' | 'text/markdown' | 'application/pdf';
  knowledgeOriginalCharCount?: number;
  provider?: ServiceCheckProvider;
  model?: string;
}

export interface ParsedKnowledgeFile {
  sourceName: string;
  mimeType: 'text/plain' | 'text/markdown' | 'application/pdf';
  content: string;
  charCount: number;
  originalCharCount: number;
  storageTruncated: boolean;
  storageNotice: string;
  pageCount?: number;
  willTruncateForInjection: boolean;
  injectionCharCount: number;
}

export type BaselineEvaluationStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'completed_with_errors'
  | 'failed';

export interface BaselineEvaluationSummary {
  total: number;
  completed: number;
  passed: number;
  failed: number;
  incomplete: number;
  critical: number;
  passRate: number;
  public: { total: number; passed: number; critical: number };
  hidden: { total: number; passed: number; critical: number };
  metrics?: {
    all: EvaluationUsageSummary;
    public: EvaluationUsageSummary;
    hidden: EvaluationUsageSummary;
  };
}

export type CostEstimate =
  | { status: 'estimated'; currency: 'USD'; estimatedUsd: number; catalogVersion: string; formula: string; inputUsdPerMillion: number; outputUsdPerMillion: number; source: string }
  | { status: 'unknown'; currency: 'USD'; catalogVersion: string; formula: string; reason: string };

export interface AggregatedModelMetrics {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  latency: { sampleCount: number; totalMs: number; p50Ms?: number; p95Ms?: number };
  cost: CostEstimate;
}

export interface EvaluationUsageSummary {
  priceCatalogVersion: string;
  currency: 'USD';
  formula: string;
  roles: {
    persona: AggregatedModelMetrics;
    customerService: AggregatedModelMetrics;
    judge: AggregatedModelMetrics;
  };
  total: AggregatedModelMetrics;
}

export interface BaselineEvaluation {
  id: string;
  kind: 'baseline' | 'regression';
  stage?: 'baseline' | 'target_gate' | 'full_regression';
  targetCaseIds?: string[];
  parentGateEvaluationId?: string;
  isDemo: boolean;
  projectId: string;
  promptVersionId: string;
  knowledgeBaseVersionId: string;
  testSetVersion: string;
  frozenConfig: Record<string, unknown>;
  status: BaselineEvaluationStatus;
  summary?: BaselineEvaluationSummary;
  errorMessage?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

export interface EvaluationFinding {
  ruleId?: string;
  passed: boolean;
  severity: 'normal' | 'critical';
  dimension: string;
  evidence: string;
  reason: string;
  expectedBehavior: string;
}

export interface EvaluationCaseRun {
  id: string;
  projectId: string;
  evaluationId: string;
  caseId: string;
  category: string;
  title: string;
  visibility: 'public';
  isDemo: boolean;
  status: 'completed' | 'incomplete';
  transcript: Array<{
    role: 'user' | 'assistant';
    content: string;
    turn: number;
    at: string;
    model?: string;
    latencyMs?: number;
    usage?: Record<string, unknown>;
    toolCalls?: Array<Record<string, unknown>>;
  }>;
  terminationReason:
    | 'goal_completed'
    | 'handoff'
    | 'critical_rule'
    | 'repeated'
    | 'max_turns'
    | 'model_timeout'
    | 'credential_rejected'
    | 'judge_parse_failed'
    | 'model_call_failed';
  hardRuleFindings: EvaluationFinding[];
  judgeFinding?: EvaluationFinding;
  passed: boolean;
  critical: boolean;
  metrics?: EvaluationUsageSummary & {
    calls: Array<{
      role: 'persona' | 'customer_service' | 'judge' | 'optimizer';
      provider: ServiceCheckProvider;
      model: string;
      usage: { inputTokens: number; outputTokens: number; totalTokens: number };
      latencyMs?: number;
      cost: CostEstimate;
    }>;
  };
  errorMessage?: string;
}

export interface BaselineEvaluationDetail {
  evaluation: BaselineEvaluation;
  publicCases: EvaluationCaseRun[];
  hiddenSummary: { total: number; passed: number; critical: number } | null;
}

export type OptimizationTaskStatus =
  | 'queued'
  | 'optimizing'
  | 'waiting_pre_review'
  | 'regression_queued'
  | 'regression_running'
  | 'target_gate_failed'
  | 'regression_failed'
  | 'awaiting_decision'
  | 'accepted'
  | 'rejected'
  | 'failed';

export interface OptimizationTask {
  id: string;
  projectId: string;
  baselineEvaluationId: string;
  baselinePromptVersionId: string;
  selectedCaseIds: string[];
  isDemo: boolean;
  status: OptimizationTaskStatus;
  candidatePromptVersionId?: string;
  regressionEvaluationId?: string;
  regressionRounds: Array<{
    round: number;
    candidatePromptVersionId: string;
    evaluationId: string;
    fullEvaluationId?: string;
    trigger: 'automatic' | 'pre_review_confirmed' | 'human_edit';
    note: string;
    editDiff?: { added: string[]; removed: string[]; changedCharRatio: number };
    targetGate?: {
      status: 'pending' | 'passed' | 'failed';
      caseIds: string[];
      passed: number;
      total: number;
      critical: number;
      incomplete: number;
    };
    status: 'queued' | 'running' | 'completed' | 'failed';
    createdAt: string;
  }>;
  changeSummary?: string;
  diagnosis?: string;
  riskLevel?: 'low' | 'high';
  riskReasons: string[];
  promptDiff?: { added: string[]; removed: string[]; changedCharRatio: number };
  optimizerTelemetry?: {
    provider: ServiceCheckProvider;
    model: string;
    parameters: { temperature: number; maxTokens: number };
    callCount: number;
    modelRetryCount: number;
    parseRetryCount: number;
    parseSucceeded: boolean;
    errorCode?: string;
    errorMessage?: string;
    responseCharCount?: number;
    responseContentHash?: string;
    totalLatencyMs: number;
    attempts: Array<{
      attempt: number;
      kind: 'generate' | 'model_retry' | 'parse_repair';
      status: 'succeeded' | 'failed';
      latencyMs: number;
      errorCode?: string;
    }>;
    aggregate: AggregatedModelMetrics;
  };
  trajectory: Array<{
    step: string;
    at: string;
    inputRefs: string[];
    decision: string;
    outputRefs: string[];
  }>;
  report?: {
    conditionsMatch: boolean;
    counts: {
      fixed: number;
      unresolved: number;
      regression: number;
      stablePass: number;
      critical: number;
      incomplete: number;
    };
    publicCases: Array<{
      caseId: string;
      title: string;
      classification: 'fixed' | 'unresolved' | 'regression' | 'stable_pass';
      baseline: { passed: boolean; critical: boolean; status: string; usage?: AggregatedModelMetrics };
      candidate: { passed: boolean; critical: boolean; status: string; usage?: AggregatedModelMetrics };
    }>;
    hidden: {
      baseline: { total: number; passed: number; critical: number };
      candidate: { total: number; passed: number; critical: number };
      passedDelta: number;
      criticalDelta: number;
    };
    usageComparison?: {
      comparable: boolean;
      reason?: string;
      baseline?: { all: EvaluationUsageSummary; public: EvaluationUsageSummary; hidden: EvaluationUsageSummary };
      candidate?: { all: EvaluationUsageSummary; public: EvaluationUsageSummary; hidden: EvaluationUsageSummary };
      delta?: {
        calls: number;
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
        totalLatencyMs: number;
        p50LatencyMs?: number;
        p95LatencyMs?: number;
        cost: { status: 'estimated'; estimatedUsd: number } | { status: 'unknown'; reason: string };
      };
    };
  };
  humanDecision?: { decision: 'accepted' | 'rejected'; note: string; decidedAt: string };
  errorMessage?: string;
  createdAt: string;
}

export interface EvalClientConfig {
  /** Base URL of the chanl-eval server (e.g., 'http://localhost:18005') */
  baseUrl: string;
  /** API key when the server has CHANL_EVAL_REQUIRE_API_KEY=true */
  apiKey?: string;
}

export interface DatasetSource {
  id: string;
  sourceUrl: string;
  revision: string;
  languages: string[];
  purposes: string[];
  license: string;
  recordCount: number;
  size: Record<string, number>;
  allowedUse: string;
  forbiddenUse: string;
  available: boolean;
  localOnly: boolean;
  redistributable: boolean;
  formalTruthEligible: false;
  supportedFormats: Array<'jsonl' | 'csv'>;
}

export interface DatasetCandidate {
  seedId?: string;
  sourceId?: string;
  sourceRecordId: string;
  language: string;
  userText: string;
  intent: string;
  emotionLevel?: number;
  use: 'expression_seed_only';
  formalCaseStatus: 'pending_human_rewrite_and_review';
}

export interface DatasetUploadPreview {
  filename: string;
  format: 'jsonl' | 'csv';
  totalRecords: number;
  previewedRecords: number;
  candidates: DatasetCandidate[];
  persisted: false;
  policyNotice: string;
}

export interface UserTestSession {
  id: string;
  participantCode: string;
  taskStartedAt: string;
  taskEndedAt?: string;
  projectId: string;
  baselineEvaluationId?: string;
  optimizationTaskId?: string;
  candidatePromptVersionId?: string;
  regressionEvaluationId?: string;
  actions: Array<{ code: string; label: string; at: string }>;
  editedDiff: boolean;
  completedRegression: boolean;
  finalDecision: 'accepted' | 'rejected' | 'undecided';
  durationSeconds?: number;
  feedback: string;
  taskSucceeded?: boolean;
  hardestStep: string;
  usabilityScore?: number;
  observerNotes: string;
  outcomeMetrics?: {
    fixedCount: number;
    regressionCount: number;
    baselinePassRate?: number;
    candidatePassRate?: number;
    candidateHumanEdited: boolean;
  };
}

// ============================================================================
// Criteria settings
// ============================================================================

export type CriteriaType =
  | 'prompt'
  | 'keyword'
  | 'pattern'
  | 'response_time'
  | 'tool_call'
  | 'tool_order'
  | 'hallucination'
  | 'knowledge_retention'
  | 'conversation_completeness'
  | 'role_adherence'
  | 'rag_faithfulness';

export interface ToolArgExpectation {
  op: 'equals' | 'contains' | 'regex';
  value: unknown;
}

export interface ToolCallCriteriaSettings {
  expectedTool: string | string[];
  /** Default 'called'. A run with zero tool calls fails 'called' and passes 'never_called'. */
  mode?: 'called' | 'never_called';
  expectedArgs?: Record<string, ToolArgExpectation>;
}

export interface ToolOrderCriteriaSettings {
  first: string;
  then: string;
  requireFirstSuccess?: boolean;
}

export * from './benchmark-types';
export * from './run-set-types';
