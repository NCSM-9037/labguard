export type AiDurationUnit = 'hours' | 'days';
export type AiRecommendationStatus = 'pending' | 'approved' | 'dismissed';

export interface AiGuardConfig {
  enabled: boolean;
  unwanted_rules: string;
  default_duration_unit: AiDurationUnit;
  default_duration_value: number;
  openrouter_model: string;
  cooldown_seconds: number;
  openrouter_api_key?: string | null;
}

export interface AiGuardPublicConfig {
  enabled: boolean;
  unwanted_rules: string;
  default_duration_unit: AiDurationUnit;
  default_duration_value: number;
  openrouter_model: string;
  cooldown_seconds: number;
  has_api_key: boolean;
  api_key_source: 'ui' | 'env' | 'none';
  api_key_preview: string | null;
}

export interface AiSuspensionRecommendation {
  id: string;
  status: AiRecommendationStatus;
  student_id: string;
  student_name: string;
  roll_no: string;
  batch_name: string;
  computer_id: string;
  pc_name: string;
  session_id: string;
  active_app: string | null;
  active_window_title: string | null;
  active_domain: string | null;
  ai_reason: string;
  confidence: number;
  recommended_unit: AiDurationUnit;
  recommended_value: number;
  screenshot_data_url: string | null;
  model_used: string;
  created_at: string;
  decided_at: string | null;
  decided_unit: AiDurationUnit | null;
  decided_value: number | null;
}

export interface ActiveSessionContextForAi {
  session_id: string;
  student_id: string;
  student_name: string;
  roll_no: string;
  batch_name: string;
  computer_id: string;
  pc_name: string;
}

export interface AiVisionCheckInput {
  apiKey: string;
  model: string;
  unwantedRules: string;
  activeApp: string | null;
  activeWindowTitle: string | null;
  activeDomain: string | null;
  screenshotDataUrl: string;
}

export interface AiVisionCheckResult {
  violation: boolean;
  confidence: number;
  reason: string;
  modelUsed: string;
}

export interface AiVisionEvaluator {
  evaluateScreenshot(input: AiVisionCheckInput): Promise<AiVisionCheckResult>;
}

export interface AiGuardRepository {
  getConfig(): Promise<AiGuardConfig | null>;
  saveConfig(config: AiGuardConfig, nowIso: string): Promise<void>;
  findActiveSessionContext(
    sessionId: string,
    computerId: string
  ): Promise<ActiveSessionContextForAi | null>;
  listRecommendations(limit?: number): Promise<AiSuspensionRecommendation[]>;
  getRecommendationById(id: string): Promise<AiSuspensionRecommendation | null>;
  findRecentPendingDuplicate(
    sessionId: string,
    titleOrDomainKey: string,
    sinceIso: string
  ): Promise<AiSuspensionRecommendation | null>;
  createRecommendation(rec: Omit<AiSuspensionRecommendation, 'id' | 'created_at'>): Promise<AiSuspensionRecommendation>;
  updateRecommendation(rec: AiSuspensionRecommendation): Promise<void>;
}
