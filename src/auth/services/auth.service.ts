import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities/user.entity';
import { AuthEvent } from '../entities/auth-event.entity';
import type { OAuthIdentity } from '../types/auth.types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly config: ConfigService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(AuthEvent)
    private readonly authEventRepo: Repository<AuthEvent>,
  ) {}

  async resolveOAuthUser(
    identity: OAuthIdentity,
    ip?: string | null,
  ): Promise<User> {
    if (identity.provider === 'github') {
      this.assertGithubAccountAge(identity, ip);
    }

    let user =
      identity.provider === 'github'
        ? await this.userRepo.findOne({
            where: { githubId: identity.providerUserId },
          })
        : await this.userRepo.findOne({
            where: { googleId: identity.providerUserId },
          });

    if (!user) {
      user = this.userRepo.create({
        githubId:
          identity.provider === 'github' ? identity.providerUserId : null,
        googleId:
          identity.provider === 'google' ? identity.providerUserId : null,
        login: identity.login,
        email: identity.email,
        provider: identity.provider,
        githubCreatedAt: identity.githubCreatedAt,
        role: 'user',
        status: 'active',
      });
      user = await this.userRepo.save(user);
      await this.logEvent(user.id, 'user_registered', ip, {
        provider: identity.provider,
        login: user.login,
      });
    } else {
      user.login = identity.login;
      if (identity.email) {
        user.email = identity.email;
      }
      if (identity.githubCreatedAt) {
        user.githubCreatedAt = identity.githubCreatedAt;
      }
      user = await this.userRepo.save(user);
    }

    if (user.status !== 'active') {
      await this.logEvent(user.id, 'login_blocked_suspended', ip);
      throw new ForbiddenException('Your account has been suspended.');
    }

    await this.logEvent(user.id, 'oauth_login_verified', ip, {
      provider: identity.provider,
    });
    return user;
  }

  async getUserById(userId: string): Promise<User> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException('User account is inactive.');
    }
    return user;
  }

  private assertGithubAccountAge(
    identity: OAuthIdentity,
    ip?: string | null,
  ): void {
    const minAgeDays = Number(
      this.config.get<string>('MIN_GITHUB_ACCOUNT_AGE_DAYS') ?? '30',
    );
    if (!minAgeDays || minAgeDays <= 0 || !identity.githubCreatedAt) {
      return;
    }

    const ageDays =
      (Date.now() - identity.githubCreatedAt.getTime()) / MS_PER_DAY;
    if (ageDays < minAgeDays) {
      void this.logEvent(null, 'github_account_too_young', ip, {
        githubId: identity.providerUserId,
        login: identity.login,
        ageDays: Math.floor(ageDays),
      });
      throw new ForbiddenException(
        `GitHub account must be at least ${minAgeDays} days old to activate.`,
      );
    }
  }

  private async logEvent(
    userId: string | null,
    type: string,
    ip?: string | null,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    await this.authEventRepo.save(
      this.authEventRepo.create({
        userId,
        type,
        ip: ip ?? null,
        metadata: metadata ? JSON.stringify(metadata) : null,
      }),
    );
  }
}
