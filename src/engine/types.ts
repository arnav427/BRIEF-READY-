export type Classification = 'confirmed' | 'unclear' | 'missing' | 'suggested';

export type Verification =
  | 'verified'
  | 'needs_review'
  | 'unverified'
  | 'not_applicable';

export type Category =
  | 'deliverable'
  | 'feature'
  | 'functional'
  | 'non_functional'
  | 'constraint'
  | 'deadline'
  | 'responsibility'
  | 'content_ownership'
  | 'budget'
  | 'platform'
  | 'integration'
  | 'revision'
  | 'acceptance';

export type CoreDecision =
  | 'scope'
  | 'features'
  | 'content_owner'
  | 'deadline'
  | 'budget'
  | 'platform'
  | 'integrations'
  | 'acceptance';

export type Priority = 'blocker' | 'important' | 'optional';

export type ProjectType =
  | 'website'
  | 'mobile_app'
  | 'software'
  | 'design_branding'
  | 'video_content'
  | 'digital_marketing'
  | 'general';

export type ProjectStatus =
  | 'draft'
  | 'awaiting_clarification'
  | 'ready_for_review'
  | 'scope_confirmed'
  | 'archived';

export type ExpectedAnswerType =
  | 'date'
  | 'number'
  | 'choice'
  | 'free_text'
  | 'file_or_link';

export type SupportedUiLanguage = 'en' | 'hi' | 'ar';
export type AnalysisLanguage =
  | 'en'
  | 'hi'
  | 'hinglish'
  | 'mixed'
  | 'ar'
  | 'es'
  | 'fr'
  | 'de'
  | 'bn'
  | 'ta'
  | 'te'
  | 'other';

export interface LanguageDetectionResult {
  detectedLanguage: 'en' | 'hi' | 'hinglish' | 'mixed' | 'ar' | 'other';
  confidence: number;
  isMixedScript: boolean;
  scriptBreakdown: {
    latinChars: number;
    devanagariChars: number;
    arabicChars: number;
    otherScriptChars: number;
  };
  ruleCoverage: 'full' | 'partial' | 'unsupported';
  limitationsNotice: string;
  uncertainOrAmbiguous: boolean;
}

export interface DiffToken {
  value: string;
  type: 'same' | 'added' | 'removed';
}

export interface VerificationResult {
  status: 'verified' | 'needs_review' | 'unverified';
  start: number | null;
  end: number | null;
  matchedText?: string;
  similarity?: number;
  multipleMatches?: boolean;
  diff?: DiffToken[];
}

export type RequirementPolarity = 'include' | 'exclude';

export interface Requirement {
  id: string;
  description: string;
  translatedDescription?: string;
  category: Category;
  classification: Classification;
  polarity?: RequirementPolarity;
  quote: string | null;
  start: number | null;
  end: number | null;
  focusStart?: number | null;
  focusEnd?: number | null;
  cue?: string;
  verification: Verification;
  multipleMatches?: boolean;
  diff?: DiffToken[];
  matchedSourceSnippet?: string;
  similarity?: number;
  userApproved: boolean;
  dismissed?: boolean;
  source: 'rules' | 'ai' | 'checklist' | 'user' | 'client_question';
  coreDecision?: CoreDecision;
  checklistItemId?: string;
  priority?: Priority;
  impactScore?: ImpactScores;
  reason?: string;
  questionId?: string;
  linkedToId?: string;
  originalLanguage?: AnalysisLanguage;
  messageId?: string | null;
  messageSender?: string | null;
  messageTimestamp?: string | null;
}

export interface ImpactScores {
  scope: number;
  cost: number;
  delivery: number;
  technical: number;
  total: number;
}

export interface Question {
  id: string;
  text: string;
  priority: Priority;
  impactScore?: ImpactScores;
  relatedRequirementId: string | null;
  checklistItemId?: string;
  coreDecision?: CoreDecision;
  reason: string;
  expectedAnswer: ExpectedAnswerType;
  status: 'open' | 'answered' | 'dismissed';
  answer?: string;
  source: 'rules' | 'checklist' | 'ai' | 'user' | 'client_question';
  defaultTemplate?: string;
  language?: AnalysisLanguage;
}

export interface Contradiction {
  id: string;
  quoteA: string;
  startA: number | null;
  endA: number | null;
  verificationA: Verification;
  quoteB: string;
  startB: number | null;
  endB: number | null;
  verificationB: Verification;
  note: string;
  source: 'rules' | 'ai';
  dismissed?: boolean;
}

export interface ChecklistItem {
  id: string;
  projectCategory: ProjectType;
  parentCategory: CoreDecision;
  applicability: 'required' | 'recommended' | 'optional';
  label: string;
  category: Category;
  resolutionState: 'unresolved' | 'settled' | 'not_applicable';
  questionTemplate: string;
  why: string;
  expectedAnswer: ExpectedAnswerType;
  impact: {
    scope: number;
    cost: number;
    delivery: number;
    technical: number;
  };
  satisfiedBy: string[];
  satisfiedCategories?: Category[];
}

export interface ScopeRisk {
  id: string;
  coreDecision: CoreDecision;
  label: string;
  impactNote: string;
  recommendedClarification: string;
  relatedRequirementId: string;
  priority: Priority;
}

export interface ClarityDecisionState {
  decision: CoreDecision;
  applicable: boolean;
  markedNotApplicable: boolean;
  settled: boolean;
  reason: string;
}

export interface ClarityScoreResult {
  score: number | null;
  settledCount: number;
  applicableCount: number;
  totalPackDecisions: number;
  notApplicableCount: number;
  assumptionsAvoided?: number;
  message: string;
  decisions: ClarityDecisionState[];
}

export interface ClaritySnapshot {
  timestamp: string;
  score: number | null;
  settledCount: number;
  applicableCount: number;
  note: string;
}

export interface ChangeLogEntry {
  id: string;
  timestamp: string;
  action: string;
  field: string;
  previousValue: string;
  newValue: string;
}

export interface BriefSectionItem {
  id: string;
  text: string;
  sourceRequirementId?: string;
  manual?: boolean;
  checked?: boolean;
}

export interface BriefSections {
  overview: string;
  objectives: BriefSectionItem[];
  deliverables: BriefSectionItem[];
  functional: BriefSectionItem[];
  nonFunctional: BriefSectionItem[];
  responsibilities: BriefSectionItem[];
  technical: BriefSectionItem[];
  timeline: BriefSectionItem[];
  constraints: BriefSectionItem[];
  openQuestions: BriefSectionItem[];
  missingDecisions: BriefSectionItem[];
  acceptanceCriteria: BriefSectionItem[];
  explicitlyNotRequired: BriefSectionItem[];
}

// ---------------------------------------------------------------------------
// Whole-Thread Conversation Intelligence Types
// ---------------------------------------------------------------------------
export type ConversationSourceFormat = 'plain' | 'email' | 'whatsapp_export';
export type ConversationParticipantRole = 'client' | 'team';

export interface ConversationMessage {
  id: string;
  sender: string;
  role: ConversationParticipantRole;
  timestamp: string;
  text: string;
  sourceFormat: ConversationSourceFormat;
  orderIndex: number;
}

export type ConversationEvolutionStatus =
  | 'new_requirement'
  | 'clarification'
  | 'modification'
  | 'contradiction'
  | 'withdrawal'
  | 'superseded_decision'
  | 'unresolved_ambiguity'
  | 'already_agreed';

export type ConversationBriefStatus =
  | 'confirmed'
  | 'unclear'
  | 'missing'
  | 'superseded'
  | 'conflicting'
  | 'pending_clarification';

export interface ConversationDecisionItem {
  id: string;
  messageId: string;
  sender: string;
  timestamp: string;
  description: string;
  category: Category;
  coreDecision?: CoreDecision;
  polarity?: RequirementPolarity;
  quote: string;
  start: number | null;
  end: number | null;
  focusStart?: number | null;
  focusEnd?: number | null;
  cue?: string;
  verification: Verification;
  evolutionStatus: ConversationEvolutionStatus;
  briefStatus: ConversationBriefStatus;
  relatedEarlierDecisionId?: string | null;
  supersededByDecisionId?: string | null;
  reason?: string;
  detectedLanguage?: LanguageDetectionResult['detectedLanguage'];
}

export interface ConversationConflict {
  id: string;
  topic: string;
  category: Category;
  messageAId: string;
  senderA: string;
  timestampA: string;
  quoteA: string;
  startA: number | null;
  endA: number | null;
  messageBId: string;
  senderB: string;
  timestampB: string;
  quoteB: string;
  startB: number | null;
  endB: number | null;
  note: string;
  resolution: 'pending_review' | 'kept_latest' | 'kept_earlier' | 'dismissed';
  dismissed?: boolean;
}

export interface ConversationThread {
  id: string;
  projectId: string | null;
  title: string;
  messages: ConversationMessage[];
  decisions: ConversationDecisionItem[];
  conflicts: ConversationConflict[];
  openQuestions: Question[];
  updatedAt: string;
  analysedAt: string;
}

// ---------------------------------------------------------------------------
// Scope Drift, Versioned Scope Control & Formal Change Requests
// ---------------------------------------------------------------------------
export type ScopeDriftClassification =
  | 'existing'
  | 'new'
  | 'modified'
  | 'removed'
  | 'contradictory'
  | 'unclear_change'
  | 'already_included';

export type ScopeDriftDecision =
  | 'pending_review'
  | 'accepted_addition'
  | 'rejected_already_included'
  | 'clarification_required'
  | 'client_confirmation_requested'
  | 'dismissed';

export interface ScopeChangeRecord {
  id: string;
  title: string;
  description: string;
  classification: ScopeDriftClassification;
  decision: ScopeDriftDecision;
  newQuote: string | null;
  newStart: number | null;
  newEnd: number | null;
  verification: Verification;
  similarity?: number;
  baselineRequirementId?: string | null;
  baselineQuote?: string | null;
  baselineDescription?: string | null;
  reason: string;
  impactSummary: string;
  impactAssessment?: ChangeImpactAssessment;
  needsReview: boolean;
  dismissReason?: string;
  source: 'rules' | 'ai' | 'user';
  detectedAt: string;
  updatedAt: string;
}

export interface ScopeVersion {
  id: string;
  projectId: string;
  version: string; // e.g. "1.0", "1.1", "2.0"
  semanticMajor: number;
  semanticMinor: number;
  parentVersionId: string | null;
  title: string;
  projectType: ProjectType;
  scopeSummary: string;
  deliverables: BriefSectionItem[];
  requirements: Requirement[];
  notIncludedItems?: Requirement[];
  explicitlyNotRequiredItems?: Requirement[];
  openQuestions?: Question[];
  approvedDecisions: Array<{
    decision: CoreDecision;
    summary: string;
  }>;
  evidenceRefs: Array<{
    requirementId: string;
    quote: string | null;
    start: number | null;
    end: number | null;
    verification: Verification;
    messageId?: string | null;
  }>;
  changeRequestIds: string[];
  approvalStatus: 'approved';
  approvedBy: string;
  approvedAt: string;
  scopeHash: string;
  immutable: true;
}

export type ChangeImpactDimension =
  | 'deliverables'
  | 'timeline'
  | 'budget_cost'
  | 'technical_complexity'
  | 'dependencies'
  | 'responsibilities'
  | 'testing_acceptance';

export interface ChangeImpactItem {
  dimension: ChangeImpactDimension;
  label: string;
  summary: string;
  requiresEstimationConfirmation: boolean;
  source: 'evidence' | 'ai';
  evidenceQuote?: string | null;
}

export interface ChangeImpactAssessment {
  dimensions: ChangeImpactItem[];
  overallNote: string;
  hasConcreteCostEstimate: boolean;
  hasConcreteTimelineEstimate: boolean;
}

export type ChangeRequestDriftType =
  | 'addition'
  | 'modification'
  | 'removal'
  | 'contradiction'
  | 'already_included'
  | 'clarification'
  | 'unclear';

export type ChangeRequestStatus =
  | 'draft'
  | 'pending_client_approval'
  | 'approved'
  | 'rejected'
  | 'withdrawn';

export interface ChangeRequestRecord {
  id: string;
  projectId: string;
  baseVersionId: string;
  baseVersion: string;
  targetProposedVersion: string;
  title: string;
  proposedChange: string;
  driftType: ChangeRequestDriftType;
  originalDriftClassification: ScopeDriftClassification;
  baselineQuote?: string | null;
  baselineDescription?: string | null;
  originalQuote: string | null;
  start: number | null;
  end: number | null;
  verification: Verification;
  impactAssessment: ChangeImpactAssessment;
  supportingExplanation: string;
  extraHours?: number | null;
  hourlyRate?: number | null;
  rateCurrency?: string;
  sourceScopeChangeId?: string | null;
  status: ChangeRequestStatus;
  reviewTokenHash?: string | null;
  shareUrl?: string | null;
  recipientLabel?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
  decidedAt?: string | null;
  decidedBy?: string | null;
  clientFeedback?: string | null;
  resultingVersionId?: string | null;
  resultingVersion?: string | null;
}

export type DecisionEventType =
  | 'project_created'
  | 'request_analysed'
  | 'requirement_added'
  | 'requirement_edited'
  | 'requirement_verified'
  | 'question_answered'
  | 'decision_na'
  | 'brief_updated'
  | 'scope_change_detected'
  | 'scope_change_accepted'
  | 'scope_change_rejected'
  | 'client_approval_requested'
  | 'client_approval_received'
  | 'conversation_message_added'
  | 'conversation_analysed'
  | 'change_request_created'
  | 'change_request_approved'
  | 'change_request_rejected'
  | 'scope_version_created'
  | 'client_clarification_recorded';

export type ActorType = 'user' | 'client' | 'system' | 'ai_assistant';

export interface ProjectDecisionEvent {
  id: string;
  projectId: string;
  eventType: DecisionEventType;
  description: string;
  timestamp: string;
  actorType: ActorType;
  relatedRequirementId?: string | null;
  previousValue?: string;
  newValue?: string;
}

export type ReviewApprovalStatus =
  | 'draft'
  | 'awaiting_client_review'
  | 'changes_requested'
  | 'approved'
  | 'revoked'
  | 'expired';

export interface ApprovalSnapshot {
  id: string;
  projectId: string;
  version: number;
  createdAt: string;
  projectTitle: string;
  projectType: ProjectType;
  clarityScore: number | null;
  readinessStatus: ProjectReadinessStatus;
  scopeSummary: string;
  confirmedRequirements: Array<{
    id: string;
    description: string;
    category: Category;
    quote: string | null;
    start: number | null;
    end: number | null;
    verification: Verification;
    userApproved: boolean;
  }>;
  deliverables: BriefSectionItem[];
  openQuestionsCount: number;
  openBlockersCount: number;
  scopeChangesSummary: Array<{
    id: string;
    title: string;
    classification: ScopeDriftClassification;
    decision: ScopeDriftDecision;
  }>;
  timelineMilestones: Array<{
    label: string;
    dateLabel: string;
    category: 'deadline' | 'revision';
  }>;
  acceptanceCriteria: BriefSectionItem[];
  scopeHash: string;
  confirmedByFreelancer: boolean;
  disclaimer: string;
}

export interface ReviewRequestRecord {
  id: string;
  projectId: string;
  snapshotId: string;
  version: number;
  tokenHash: string;
  shareUrl: string;
  recipientLabel: string;
  status: ReviewApprovalStatus;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string | null;
  respondedAt?: string | null;
  clientName?: string | null;
  clientFeedback?: string | null;
  requiresReapproval?: boolean;
  changeRequestId?: string | null;
}

export interface PublicChangeRequestComparison {
  id: string;
  title: string;
  baseVersion: string;
  targetProposedVersion: string;
  driftType: ChangeRequestDriftType;
  proposedChange: string;
  originalQuote: string | null;
  baselineQuote?: string | null;
  baselineDescription?: string | null;
  supportingExplanation: string;
  impactDimensions: ChangeImpactItem[];
}

export interface PublicReviewSnapshot {
  requestId: string;
  projectTitle: string;
  projectType: ProjectType;
  version: number;
  status: ReviewApprovalStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt?: string | null;
  clientName?: string | null;
  clientFeedback?: string | null;
  recipientLabel: string;
  clarityScore: number | null;
  readinessStatus: ProjectReadinessStatus;
  scopeSummary: string;
  confirmedRequirements: ApprovalSnapshot['confirmedRequirements'];
  deliverables: BriefSectionItem[];
  scopeChangesSummary: ApprovalSnapshot['scopeChangesSummary'];
  timelineMilestones: ApprovalSnapshot['timelineMilestones'];
  acceptanceCriteria: BriefSectionItem[];
  openQuestionsCount: number;
  disclaimer: string;
  reviewKind?: 'initial_scope' | 'change_request';
  changeRequest?: PublicChangeRequestComparison | null;
}

export type ProjectReadinessStatus =
  | 'Not Ready'
  | 'Needs Clarification'
  | 'Ready for Client Review'
  | 'Client Approved';

export interface ProjectReadinessResult {
  status: ProjectReadinessStatus;
  canApproveForClient: boolean;
  clarityScore: number | null;
  confirmedCount: number;
  userApprovedCount: number;
  unclearCount: number;
  missingCount: number;
  openBlockersCount: number;
  openImportantCount: number;
  activeContradictionsCount: number;
  pendingScopeChangesCount: number;
  blockers: string[];
  summary: string;
}

export interface AnalysisState {
  originalText: string;
  projectType: ProjectType;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  detectedLanguage?: LanguageDetectionResult | null;
  requirements: Requirement[];
  questions: Question[];
  contradictions: Contradiction[];
  risks: ScopeRisk[];
  naDecisions: CoreDecision[];
  clarity: ClarityScoreResult;
  clarityHistory: ClaritySnapshot[];
  changeLog: ChangeLogEntry[];
  decisionEvents?: ProjectDecisionEvent[];
  scopeChanges?: ScopeChangeRecord[];
  scopeDriftDraftMessage?: string;
  approvalSnapshots?: ApprovalSnapshot[];
  reviewRequests?: ReviewRequestRecord[];
  scopeVersions?: ScopeVersion[];
  changeRequests?: ChangeRequestRecord[];
  activeApprovedVersion?: string | null;
  conversationThread?: ConversationThread | null;
  manualBriefOverrides: Partial<Record<keyof BriefSections, BriefSectionItem[] | string>>;
  deliverableChecks: Record<string, boolean>;
  aiUsed: boolean;
  aiNotice?: string | null;
  isUnanalysable?: boolean;
  inputQualityWarning?: string | null;
  truncated?: boolean;
  truncationNotice?: string | null;
  analysedAt: string | null;
  analysisDurationMs?: number | null;
  manualEstimateMinutes?: number | null;
}

export interface SavedProject {
  id: string;
  ownerUid: string;
  title: string;
  projectType: ProjectType;
  status: ProjectStatus;
  sourceLanguage: AnalysisLanguage;
  outputLanguage: SupportedUiLanguage;
  originalText: string;
  requirements: Requirement[];
  questions: Question[];
  contradictions: Contradiction[];
  naDecisions: CoreDecision[];
  clarityScore: number | null;
  clarityHistory: ClaritySnapshot[];
  scopeChanges?: ScopeChangeRecord[];
  approvalSnapshots?: ApprovalSnapshot[];
  reviewRequests?: ReviewRequestRecord[];
  scopeVersions?: ScopeVersion[];
  changeRequests?: ChangeRequestRecord[];
  activeApprovedVersion?: string | null;
  conversationThread?: ConversationThread | null;
  manualBriefOverrides: Partial<Record<keyof BriefSections, BriefSectionItem[] | string>>;
  deliverableChecks: Record<string, boolean>;
  aiUsed: boolean;
  lastAnalysisDurationMs?: number | null;
  manualEstimateMinutes?: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  preferredLanguage: SupportedUiLanguage;
  timezone: string;
  professionalRole: string;
  defaultProjectType: ProjectType;
  photoUrl?: string | null;
  onboardingCompleted: boolean;
  createdAt?: string;
  updatedAt?: string;
}
