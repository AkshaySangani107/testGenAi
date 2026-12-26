import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { Session } from '../entities/session.entity';
import { User } from '../entities/user.entity';
import { AuthEvent } from '../entities/auth-event.entity';
import { PersonalAccessToken } from '../entities/personal-access-token.entity';
import type { DeviceClientType } from '../entities/device-authorization.entity';
import {
  generateOpaqueToken,
  sha256Hex,
  signJwt,
  verifyJwt,
} from '../crypto/token.util';
import type {
  AccessJwtClaims,
  AuthenticatedUser,
  TokenPairResponse,
} from '../types/auth.types';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_SLIDING_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const REFRESH_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const REFRESH_GRACE_WINDOW_MS = 20 * 1000; // 20s concurrent refresh grace window

@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly devFallbackSecret = crypto.randomBytes(32).toString('hex');

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(Session)
    private readonly sessionRepo: Repository<Session>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(AuthEvent)
    private readonly authEventRepo: Repository<AuthEvent>,
    @InjectRepository(PersonalAccessToken)
    private readonly patRepo: Repository<PersonalAccessToken>,
  ) {}

  getSigningConfig(): {
    currentSecret: string;
    currentKid: string;
    previousSecret?: string;
  } {
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret) {
      if (this.config.get<string>('NODE_ENV') === 'production') {
        throw new InternalServerErrorException(
          'JWT_SECRET must be set in production.',
        );
      }
      this.logger.warn(
        'JWT_SECRET not set — using ephemeral development secret (sessions reset on restart).',
      );
    }
    return {
      currentSecret: secret || this.devFallbackSecret,
      currentKid: this.config.get<string>('JWT_KEY_ID') || 'v1',
      previousSecret:
        this.config.get<string>('JWT_PREVIOUS_SECRET') || undefined,
    };
  }

  verifyAccessToken(token: string): AccessJwtClaims {
    return verifyJwt(token, this.getSigningConfig());
  }

  async createSessionTokens(params: {
    user: User;
    clientType: DeviceClientType;
    deviceLabel: string;
    ip?: string | null;
  }): Promise<TokenPairResponse> {
    const now = new Date();
    const refreshToken = generateOpaqueToken(32);
    const expiresAt = new Date(now.getTime() + REFRESH_SLIDING_MS);
    const absoluteExpiresAt = new Date(now.getTime() + REFRESH_ABSOLUTE_MS);

    const session = this.sessionRepo.create({
      userId: params.user.id,
      familyId: crypto.randomUUID(),
      refreshHash: sha256Hex(refreshToken),
      previousRefreshHash: null,
      rotatedAt: null,
      clientType: params.clientType,
      deviceLabel: params.deviceLabel,
      lastUsedAt: now,
      expiresAt,
      absoluteExpiresAt,
      revokedAt: null,
      replacedBy: null,
    });
    const savedSession = await this.sessionRepo.save(session);

    const signing = this.getSigningConfig();
    const accessToken = signJwt(
      {
        sub: params.user.id,
        sid: savedSession.id,
        login: params.user.login,
        role: params.user.role,
      },
      signing.currentSecret,
      signing.currentKid,
      ACCESS_TOKEN_TTL_SECONDS,
    );

    await this.logEvent(params.user.id, 'session_created', params.ip, {
      sessionId: savedSession.id,
      clientType: params.clientType,
    });

    return this.formatTokenResponse(
      accessToken,
      refreshToken,
      params.user,
      savedSession,
    );
  }

  async rotateRefreshToken(
    refreshToken: string,
    ip?: string | null,
  ): Promise<TokenPairResponse> {
    const hash = sha256Hex(refreshToken);
    const session = await this.sessionRepo.findOne({
      where: [{ refreshHash: hash }, { previousRefreshHash: hash }],
    });

    if (!session) {
      throw new UnauthorizedException('Invalid refresh token.');
    }

    const now = new Date();
    if (session.revokedAt) {
      await this.revokeFamily(
        session.familyId,
        session.userId,
        ip,
        'reuse_on_revoked',
      );
      throw new UnauthorizedException('Session has been revoked.');
    }

    if (session.expiresAt <= now || session.absoluteExpiresAt <= now) {
      session.revokedAt = now;
      await this.sessionRepo.save(session);
      throw new UnauthorizedException('Refresh token expired.');
    }

    const matchedPrevious =
      session.previousRefreshHash === hash && session.refreshHash !== hash;
    if (matchedPrevious) {
      const withinGrace =
        session.rotatedAt !== null &&
        now.getTime() - session.rotatedAt.getTime() <= REFRESH_GRACE_WINDOW_MS;

      if (!withinGrace) {
        await this.revokeFamily(
          session.familyId,
          session.userId,
          ip,
          'refresh_token_reuse_detected',
        );
        throw new UnauthorizedException(
          'Refresh token reuse detected. Session family revoked.',
        );
      }
    }

    const user = await this.userRepo.findOne({ where: { id: session.userId } });
    if (!user || user.status !== 'active') {
      await this.revokeFamily(
        session.familyId,
        session.userId,
        ip,
        'user_inactive',
      );
      throw new UnauthorizedException('User account is inactive.');
    }

    const nextRefresh = generateOpaqueToken(32);
    const nextSliding = new Date(now.getTime() + REFRESH_SLIDING_MS);

    session.previousRefreshHash = session.refreshHash;
    session.refreshHash = sha256Hex(nextRefresh);
    session.rotatedAt = now;
    session.lastUsedAt = now;
    session.expiresAt =
      nextSliding < session.absoluteExpiresAt
        ? nextSliding
        : session.absoluteExpiresAt;
    const saved = await this.sessionRepo.save(session);

    const signing = this.getSigningConfig();
    const accessToken = signJwt(
      {
        sub: user.id,
        sid: saved.id,
        login: user.login,
        role: user.role,
      },
      signing.currentSecret,
      signing.currentKid,
      ACCESS_TOKEN_TTL_SECONDS,
    );

    return this.formatTokenResponse(accessToken, nextRefresh, user, saved);
  }

  async revokeCurrentSession(
    sessionId: string,
    userId: string,
    ip?: string | null,
  ): Promise<void> {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId, userId },
    });
    if (!session) return;
    if (!session.revokedAt) {
      session.revokedAt = new Date();
      await this.sessionRepo.save(session);
      await this.logEvent(userId, 'session_logout', ip, { sessionId });
    }
  }

  async listActiveSessions(
    userId: string,
    currentSessionId: string,
  ): Promise<
    {
      id: string;
      clientType: DeviceClientType;
      deviceLabel: string;
      createdAt: Date;
      lastUsedAt: Date;
      expiresAt: Date;
      isCurrent: boolean;
    }[]
  > {
    const now = new Date();
    const sessions = await this.sessionRepo.find({
      where: {
        userId,
        revokedAt: IsNull(),
        expiresAt: MoreThan(now),
        absoluteExpiresAt: MoreThan(now),
      },
      order: { lastUsedAt: 'DESC' },
    });

    return sessions.map((s) => ({
      id: s.id,
      clientType: s.clientType,
      deviceLabel: s.deviceLabel,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      expiresAt: s.expiresAt,
      isCurrent: s.id === currentSessionId,
    }));
  }

  async revokeSessionById(
    sessionId: string,
    userId: string,
    ip?: string | null,
  ): Promise<void> {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId, userId },
    });
    if (!session) {
      throw new NotFoundException('Session not found.');
    }
    session.revokedAt = new Date();
    await this.sessionRepo.save(session);
    await this.logEvent(userId, 'session_revoked', ip, { sessionId });
  }

  async createPersonalAccessToken(
    userId: string,
    name: string,
    ip?: string | null,
  ): Promise<{ id: string; name: string; token: string; tokenPrefix: string }> {
    const rawToken = `tgai_pat_${generateOpaqueToken(28)}`;
    const tokenPrefix = rawToken.slice(0, 16);
    const entity = this.patRepo.create({
      userId,
      name,
      tokenPrefix,
      tokenHash: sha256Hex(rawToken),
      expiresAt: null,
      revokedAt: null,
    });
    const saved = await this.patRepo.save(entity);
    await this.logEvent(userId, 'pat_created', ip, { patId: saved.id, name });
    return {
      id: saved.id,
      name: saved.name,
      token: rawToken,
      tokenPrefix,
    };
  }

  async listPersonalAccessTokens(userId: string): Promise<
    {
      id: string;
      name: string;
      tokenPrefix: string;
      lastUsedAt: Date | null;
      createdAt: Date;
    }[]
  > {
    const tokens = await this.patRepo.find({
      where: { userId, revokedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    return tokens.map((t) => ({
      id: t.id,
      name: t.name,
      tokenPrefix: t.tokenPrefix,
      lastUsedAt: t.lastUsedAt,
      createdAt: t.createdAt,
    }));
  }

  async revokePersonalAccessToken(
    id: string,
    userId: string,
    ip?: string | null,
  ): Promise<void> {
    const token = await this.patRepo.findOne({ where: { id, userId } });
    if (!token) {
      throw new NotFoundException('Token not found.');
    }
    token.revokedAt = new Date();
    await this.patRepo.save(token);
    await this.logEvent(userId, 'pat_revoked', ip, { patId: id });
  }

  async verifyPersonalAccessToken(
    rawToken: string,
  ): Promise<AuthenticatedUser> {
    const record = await this.patRepo.findOne({
      where: { tokenHash: sha256Hex(rawToken) },
    });
    const now = new Date();
    if (
      !record ||
      record.revokedAt !== null ||
      (record.expiresAt !== null && record.expiresAt <= now)
    ) {
      throw new UnauthorizedException('Invalid or revoked access token.');
    }
    const user = await this.userRepo.findOne({ where: { id: record.userId } });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException('User account is inactive.');
    }
    record.lastUsedAt = now;
    await this.patRepo.save(record).catch(() => undefined);

    return {
      sub: user.id,
      sid: `pat:${record.id}`,
      login: user.login,
      role: user.role,
      authType: 'pat',
    };
  }

  private async revokeFamily(
    familyId: string,
    userId: string,
    ip: string | null | undefined,
    reason: string,
  ): Promise<void> {
    await this.sessionRepo
      .createQueryBuilder()
      .update(Session)
      .set({ revokedAt: new Date() })
      .where('family_id = :familyId AND revoked_at IS NULL', { familyId })
      .execute();

    await this.logEvent(userId, reason, ip, { familyId });
  }

  private async logEvent(
    userId: string | null,
    type: string,
    ip: string | null | undefined,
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

  private formatTokenResponse(
    accessToken: string,
    refreshToken: string,
    user: User,
    session: Session,
  ): TokenPairResponse {
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      user: {
        id: user.id,
        login: user.login,
        email: user.email,
        provider: user.provider,
        role: user.role,
      },
      session: {
        id: session.id,
        clientType: session.clientType,
        deviceLabel: session.deviceLabel,
      },
    };
  }
}
