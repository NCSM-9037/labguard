import type { AiVisionCheckInput, AiVisionCheckResult, AiVisionEvaluator } from './aiGuardTypes';

/**
 * Strictly $0/input & $0/output OpenRouter vision-capable models.
 */
export const FREE_OPENROUTER_VISION_MODELS = [
  'openrouter/free',
  'nvidia/nemotron-3.5-super-vl:free',
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
] as const;

export function isFreeOpenRouterModel(model: string): boolean {
  const clean = model.trim().toLowerCase();
  return clean === 'openrouter/free' || clean.endsWith(':free');
}

export function buildVisionModelFallbackList(preferredModel: string): string[] {
  const preferred = preferredModel.trim();
  const ordered: string[] = [];
  if (preferred && isFreeOpenRouterModel(preferred)) {
    ordered.push(preferred);
  }
  for (const m of FREE_OPENROUTER_VISION_MODELS) {
    if (!ordered.includes(m)) {
      ordered.push(m);
    }
  }
  return ordered;
}

export function parseVisionJsonResponse(rawText: string): {
  violation: boolean;
  confidence: number;
  reason: string;
} {
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  const objMatch = cleaned.match(/\{[\s\S]*\}/);
  if (objMatch) {
    cleaned = objMatch[0];
  }

  const parsed = JSON.parse(cleaned) as {
    violation?: unknown;
    confidence?: unknown;
    reason?: unknown;
  };

  const violation = Boolean(parsed.violation);
  const confRaw = Number(parsed.confidence);
  const confidence = Number.isFinite(confRaw)
    ? Math.max(0, Math.min(100, Math.round(confRaw)))
    : violation
      ? 80
      : 0;
  const reason =
    typeof parsed.reason === 'string' && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 220)
      : violation
        ? 'Unwanted activity detected on student screen.'
        : 'Normal study or workstation activity.';

  return { violation, confidence, reason };
}

export class OpenRouterVisionEvaluator implements AiVisionEvaluator {
  async evaluateScreenshot(input: AiVisionCheckInput): Promise<AiVisionCheckResult> {
    const models = buildVisionModelFallbackList(input.model).slice(0, 2);
    let lastError = 'Free OpenRouter vision models failed.';

    const systemPrompt = [
      'You are LabGuard AI, monitoring a school/college computer lab screen.',
      'Compare the screenshot and active window context strictly against the administrator rules.',
      'Do NOT flag normal coding (VS Code, Python, Java, C++, terminal), office documents, educational/programming tutorials, search results, or blank/desktop screens unless explicitly prohibited by the rules.',
      'Respond with strictly valid JSON only (no markdown): {"violation": boolean, "confidence": integer 0-100, "reason": "brief factual 1-sentence reason"}.',
    ].join(' ');

    const userPrompt = [
      `Administrator unwanted activity rules: ${input.unwantedRules}`,
      `Active app: ${input.activeApp || 'Unknown'}`,
      `Active window title: ${input.activeWindowTitle || 'Unknown'}`,
      `Active domain: ${input.activeDomain || 'None'}`,
      'Does this screen currently violate the administrator rules?',
    ].join('\n');

    for (const model of models) {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${input.apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://labguard-web.vercel.app',
            'X-Title': 'LabGuard AI Guardrails',
          },
          body: JSON.stringify({
            model,
            max_tokens: 180,
            temperature: 0.1,
            messages: [
              { role: 'system', content: systemPrompt },
              {
                role: 'user',
                content: [
                  { type: 'text', text: userPrompt },
                  { type: 'image_url', image_url: { url: input.screenshotDataUrl } },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(8_000),
        });

        if (!res.ok) {
          lastError = `OpenRouter (${model}) HTTP ${res.status}`;
          if (res.status === 401 || res.status === 403) {
            break;
          }
          continue;
        }

        const payload = (await res.json()) as {
          model?: string;
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = payload.choices?.[0]?.message?.content ?? '';
        if (!content.trim()) {
          lastError = `OpenRouter (${model}) returned empty content`;
          continue;
        }

        const parsed = parseVisionJsonResponse(content);
        return {
          ...parsed,
          modelUsed: payload.model || model,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    throw new Error(lastError);
  }
}
