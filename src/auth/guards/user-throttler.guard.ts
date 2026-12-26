import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { RequestWithAuth } from '../types/auth.types';

@Injectable()
export class UserAwareThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const authReq = req as unknown as RequestWithAuth;
    if (authReq.user?.sub) {
      return Promise.resolve(`user:${authReq.user.sub}`);
    }
    const ip = authReq.ip || authReq.socket?.remoteAddress || 'unknown';
    return Promise.resolve(`ip:${ip}`);
  }
}
