import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  AiProvider,
  AiGenerateOptions,
  InternalAiResponse,
} from '../interfaces/ai-provider.interface';
import { withResilience } from '../resilience/resilience.wrapper';

export abstract class BaseAiProvider implements AiProvider {
  protected readonly logger = new Logger(this.constructor.name);
  protected retryAttempts = 3;
  protected attemptTimeoutMs = Number(process.env.AI_TIMEOUT_MS) || 60000;
  abstract providerName: string;

  constructor(protected readonly eventEmitter: EventEmitter2) {}

  protected abstract doGenerate(
    prompt: string,
    options?: AiGenerateOptions,
  ): Promise<InternalAiResponse>;
  protected abstract doEmbed(
    text: string,
  ): Promise<{ vector: number[]; usage?: unknown }>;

  async generate(
    prompt: string,
    options?: AiGenerateOptions,
  ): Promise<InternalAiResponse> {
    const response = await withResilience(
      () => this.doGenerate(prompt, options),
      this.logger,
      this.providerName,
      this.retryAttempts,
      this.attemptTimeoutMs,
    );

    // Emit metrics event asynchronously for token & cost tracking
    if (response.usage) {
      this.eventEmitter.emit('ai.metrics.logged', {
        provider: this.providerName,
        operation: 'generate',
        usage: response.usage,
        costEstimate: response.costEstimate,
      });
    }

    return response;
  }

  async embed(text: string): Promise<{ vector: number[]; usage?: unknown }> {
    const response = await withResilience(
      () => this.doEmbed(text),
      this.logger,
      this.providerName,
    );

    if (response.usage) {
      this.eventEmitter.emit('ai.metrics.logged', {
        provider: this.providerName,
        operation: 'embed',
        usage: response.usage,
      });
    }

    return response;
  }
}
