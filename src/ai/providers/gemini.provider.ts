import { GoogleGenAI } from '@google/genai';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { BaseAiProvider } from './base-ai.provider';
import {
  AiGenerateOptions,
  InternalAiResponse,
} from '../interfaces/ai-provider.interface';

const GEMINI_LITE_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

function isTransientModelError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as Record<string, unknown>;
  const status =
    typeof rec.status === 'number'
      ? rec.status
      : typeof rec.code === 'number'
        ? rec.code
        : 0;
  const msg = (
    err instanceof Error
      ? err.message
      : typeof rec.message === 'string'
        ? rec.message
        : ''
  ).toLowerCase();

  return (
    status === 429 ||
    status >= 500 ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('timeout') ||
    msg.includes('resource_exhausted')
  );
}

export class GeminiProvider extends BaseAiProvider {
  providerName = 'Gemini';
  private client: GoogleGenAI;

  constructor(
    apiKey: string,
    eventEmitter: EventEmitter2,
    retryAttempts = 3,
    attemptTimeoutMs = Number(process.env.AI_TIMEOUT_MS) || 60000,
  ) {
    super(eventEmitter);
    this.retryAttempts = retryAttempts;
    this.attemptTimeoutMs = attemptTimeoutMs;
    this.client = new GoogleGenAI({ apiKey });
  }

  private async callModelWithTimeout(
    model: string,
    prompt: string,
    timeoutMs: number,
  ): Promise<InternalAiResponse> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('TIMEOUT')), timeoutMs);
      });
      const response = await Promise.race([
        this.client.models.generateContent({
          model,
          contents: prompt,
        }),
        timeoutPromise,
      ]);

      return {
        content: response.text || '',
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  protected async doGenerate(
    prompt: string,
    _options?: AiGenerateOptions,
  ): Promise<InternalAiResponse> {
    const primaryModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
    const primaryTimeoutMs = Math.min(
      Math.floor(this.attemptTimeoutMs / 2),
      12000,
    );

    try {
      return await this.callModelWithTimeout(
        primaryModel,
        prompt,
        primaryTimeoutMs,
      );
    } catch (err: unknown) {
      if (
        primaryModel !== GEMINI_LITE_FALLBACK_MODEL &&
        isTransientModelError(err)
      ) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Primary model ${primaryModel} failed (${msg}); trying ${GEMINI_LITE_FALLBACK_MODEL}...`,
        );
        return await this.callModelWithTimeout(
          GEMINI_LITE_FALLBACK_MODEL,
          prompt,
          primaryTimeoutMs,
        );
      }
      throw err;
    }
  }

  protected async doEmbed(
    text: string,
  ): Promise<{ vector: number[]; usage?: unknown }> {
    const response = await this.client.models.embedContent({
      model: 'gemini-embedding-001',
      contents: text,
    });

    return {
      vector: response.embeddings?.[0].values || [],
    };
  }
}
