import { KioskServiceError } from './kioskService';
import { isFreeOpenRouterModel } from './openRouterVision';
import { suspendStudentAccount } from './studentSuspensionService';
import type { StudentSuspensionRepository } from './studentSuspensionTypes';
import type {
  AiDurationUnit,
  AiGuardConfig,
  AiGuardPublicConfig,
  AiGuardRepository,
  AiSuspensionRecommendation,
  AiVisionEvaluator,
} from './aiGuardTypes';

export const DEFAULT_AI_GUARD_CONFIG: AiGuardConfig = {
  enabled: true,
  unwanted_rules:
    'Watching non-educational movies, entertainment videos, music videos, gaming (Roblox, Valorant, PUBG, web games), social media (Instagram, Facebook, X, Reels, Shorts), or non-study browsing during lab hours.',
  default_duration_unit: 'days',
  default_duration_value: 2,
  openrouter_model: 'openrouter/free',
  cooldown_seconds: 60,
  openrouter_api_key: null,
};

const MIN_VIOLATION_CONFIDENCE = 65;

// Per-computer memory cooldown guard to keep free-tier OpenRouter quota safe
const computerLastInspectMs = new Map<string, number>();

export function maskApiKey(key: string | null | undefined): string | null {
  const clean = key?.trim();
  if (!clean) return null;
  if (clean.length <= 12) return '****';
  return `${clean.slice(0, 9)}...${clean.slice(-4)}`;
}

export function resolveApiKey(
  cfg: AiGuardConfig,
  envKey?: string | null
): { key: string | null; source: 'ui' | 'env' | 'none' } {
  const uiKey = cfg.openrouter_api_key?.trim();
  if (uiKey) return { key: uiKey, source: 'ui' };
  const envClean = envKey?.trim();
  if (envClean) return { key: envClean, source: 'env' };
  return { key: null, source: 'none' };
}

export function toPublicAiGuardConfig(
  cfg: AiGuardConfig,
  envKey?: string | null
): AiGuardPublicConfig {
  const resolved = resolveApiKey(cfg, envKey);
  return {
    enabled: cfg.enabled,
    unwanted_rules: cfg.unwanted_rules,
    default_duration_unit: cfg.default_duration_unit,
    default_duration_value: cfg.default_duration_value,
    openrouter_model: cfg.openrouter_model,
    cooldown_seconds: cfg.cooldown_seconds,
    has_api_key: Boolean(resolved.key),
    api_key_source: resolved.source,
    api_key_preview: maskApiKey(resolved.key),
  };
}

export async function getAiGuardDashboardData(
  repo: AiGuardRepository,
  envKey?: string | null
) {
  const [stored, recommendations] = await Promise.all([
    repo.getConfig(),
    repo.listRecommendations(30),
  ]);
  const cfg: AiGuardConfig = stored ? { ...DEFAULT_AI_GUARD_CONFIG, ...stored } : { ...DEFAULT_AI_GUARD_CONFIG };

  return {
    config: toPublicAiGuardConfig(cfg, envKey),
    recommendations,
    pending_count: recommendations.filter((r) => r.status === 'pending').length,
  };
}

export async function updateAiGuardConfig(
  repo: AiGuardRepository,
  input: {
    enabled: boolean;
    unwanted_rules: string;
    default_duration_unit: AiDurationUnit;
    default_duration_value: number;
    openrouter_model: string;
    cooldown_seconds?: number;
    openrouter_api_key?: string | null;
    clear_api_key?: boolean;
  },
  envKey?: string | null,
  now: Date = new Date()
) {
  const rules = input.unwanted_rules.trim();
  if (input.enabled && !rules) {
    throw new KioskServiceError(
      400,
      'MISSING_RULES',
      'Please describe what unwanted activities the AI should watch for.'
    );
  }

  const model = input.openrouter_model.trim() || 'openrouter/free';
  if (!isFreeOpenRouterModel(model)) {
    throw new KioskServiceError(
      400,
      'PAID_MODEL_BLOCKED',
      'Only $0/input and $0/output OpenRouter free models (:free or openrouter/free) are allowed.'
    );
  }

  const prev = await repo.getConfig();
  let nextKey = prev?.openrouter_api_key ?? null;
  if (input.clear_api_key) {
    nextKey = null;
  } else if (input.openrouter_api_key && input.openrouter_api_key.trim()) {
    nextKey = input.openrouter_api_key.trim();
  }

  const nextConfig: AiGuardConfig = {
    enabled: Boolean(input.enabled),
    unwanted_rules: rules || DEFAULT_AI_GUARD_CONFIG.unwanted_rules,
    default_duration_unit: input.default_duration_unit === 'hours' ? 'hours' : 'days',
    default_duration_value: Math.max(1, Math.min(365, Math.round(input.default_duration_value))),
    openrouter_model: model,
    cooldown_seconds: Math.max(15, Math.min(300, Math.round(input.cooldown_seconds ?? 60))),
    openrouter_api_key: nextKey,
  };

  await repo.saveConfig(nextConfig, now.toISOString());
  return toPublicAiGuardConfig(nextConfig, envKey);
}

export async function inspectScreenForAiGuard(
  repo: AiGuardRepository,
  vision: AiVisionEvaluator,
  computerId: string,
  input: {
    session_id: string;
    active_app: string | null;
    active_window_title: string | null;
    active_domain: string | null;
    screenshot_data_url: string;
  },
  envKey?: string | null,
  now: Date = new Date()
): Promise<{
  checked: boolean;
  violation: boolean;
  recommendation_id?: string;
  skipped_reason?: string;
}> {
  const stored = await repo.getConfig();
  const cfg: AiGuardConfig = stored ? { ...DEFAULT_AI_GUARD_CONFIG, ...stored } : { ...DEFAULT_AI_GUARD_CONFIG };

  if (!cfg.enabled) {
    return { checked: false, violation: false, skipped_reason: 'disabled' };
  }

  const resolved = resolveApiKey(cfg, envKey);
  if (!resolved.key) {
    return { checked: false, violation: false, skipped_reason: 'missing_api_key' };
  }

  const nowMs = now.getTime();
  const effectiveCooldownSeconds = Math.max(15, cfg.cooldown_seconds || 60);
  const lastMs = computerLastInspectMs.get(computerId) ?? 0;
  if (nowMs - lastMs < effectiveCooldownSeconds * 1000) {
    return { checked: false, violation: false, skipped_reason: 'cooldown' };
  }

  const sessionCtx = await repo.findActiveSessionContext(input.session_id, computerId);
  if (!sessionCtx) {
    return { checked: false, violation: false, skipped_reason: 'inactive_session' };
  }

  computerLastInspectMs.set(computerId, nowMs);

  const evalRes = await vision.evaluateScreenshot({
    apiKey: resolved.key,
    model: cfg.openrouter_model,
    unwantedRules: cfg.unwanted_rules,
    activeApp: input.active_app,
    activeWindowTitle: input.active_window_title,
    activeDomain: input.active_domain,
    screenshotDataUrl: input.screenshot_data_url,
  });

  if (!evalRes.violation || evalRes.confidence < MIN_VIOLATION_CONFIDENCE) {
    return { checked: true, violation: false };
  }

  const dedupeKey = (input.active_window_title || input.active_domain || input.active_app || 'unknown')
    .trim()
    .toLowerCase();
  const sinceIso = new Date(nowMs - 5 * 60_000).toISOString();
  const dup = await repo.findRecentPendingDuplicate(sessionCtx.session_id, dedupeKey, sinceIso);

  if (dup) {
    dup.screenshot_data_url = input.screenshot_data_url;
    dup.ai_reason = evalRes.reason;
    dup.confidence = evalRes.confidence;
    dup.model_used = evalRes.modelUsed;
    await repo.updateRecommendation(dup);
    return { checked: true, violation: true, recommendation_id: dup.id };
  }

  const created = await repo.createRecommendation({
    status: 'pending',
    student_id: sessionCtx.student_id,
    student_name: sessionCtx.student_name,
    roll_no: sessionCtx.roll_no,
    batch_name: sessionCtx.batch_name,
    computer_id: sessionCtx.computer_id,
    pc_name: sessionCtx.pc_name,
    session_id: sessionCtx.session_id,
    active_app: input.active_app,
    active_window_title: input.active_window_title,
    active_domain: input.active_domain,
    ai_reason: evalRes.reason,
    confidence: evalRes.confidence,
    recommended_unit: cfg.default_duration_unit,
    recommended_value: cfg.default_duration_value,
    screenshot_data_url: input.screenshot_data_url,
    model_used: evalRes.modelUsed,
    decided_at: null,
    decided_unit: null,
    decided_value: null,
  });

  return { checked: true, violation: true, recommendation_id: created.id };
}

export async function decideAiRecommendation(
  repo: AiGuardRepository,
  suspensionRepo: StudentSuspensionRepository,
  recommendationId: string,
  input: {
    decision: 'approve' | 'dismiss';
    duration_unit?: AiDurationUnit;
    duration_value?: number;
    reason?: string | null;
  },
  now: Date = new Date()
): Promise<AiSuspensionRecommendation> {
  const rec = await repo.getRecommendationById(recommendationId);
  if (!rec) {
    throw new KioskServiceError(404, 'RECOMMENDATION_NOT_FOUND', 'AI recommendation not found.');
  }
  if (rec.status !== 'pending') {
    throw new KioskServiceError(
      409,
      'ALREADY_DECIDED',
      `Recommendation was already ${rec.status}.`
    );
  }

  const nowIso = now.toISOString();

  if (input.decision === 'dismiss') {
    rec.status = 'dismissed';
    rec.decided_at = nowIso;
    // Prune screenshot evidence immediately on review to keep DB storage light
    rec.screenshot_data_url = null;
    await repo.updateRecommendation(rec);
    return rec;
  }

  const unit: AiDurationUnit = input.duration_unit ?? rec.recommended_unit;
  const value = Math.max(1, Math.min(365, Math.round(input.duration_value ?? rec.recommended_value)));
  const durationMinutes = unit === 'days' ? value * 1440 : value * 60;
  const reason = input.reason?.trim() || `AI Guardrail: ${rec.ai_reason}`;

  await suspendStudentAccount(
    suspensionRepo,
    rec.student_id,
    {
      mode: 'duration',
      duration_minutes: durationMinutes,
      reason,
    },
    now
  );

  rec.status = 'approved';
  rec.decided_at = nowIso;
  rec.decided_unit = unit;
  rec.decided_value = value;
  rec.ai_reason = reason;
  rec.screenshot_data_url = null;
  await repo.updateRecommendation(rec);
  return rec;
}

export function resetAiCooldownCacheForTests() {
  computerLastInspectMs.clear();
}
