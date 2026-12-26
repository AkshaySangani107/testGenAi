import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  DeviceAuthorization,
  DeviceClientType,
} from '../entities/device-authorization.entity';
import { User } from '../entities/user.entity';
import { AuthEvent } from '../entities/auth-event.entity';
import {
  generateOpaqueToken,
  generateUserCode,
  normalizeUserCode,
  sha256Hex,
} from '../crypto/token.util';
import { TokenService } from './token.service';
import type { TokenPairResponse } from '../types/auth.types';

const DEVICE_CODE_TTL_SECONDS = 10 * 60; // 10 minutes
const DEFAULT_POLL_INTERVAL_SECONDS = 5;

@Injectable()
export class DeviceFlowService {
  constructor(
    @InjectRepository(DeviceAuthorization)
    private readonly deviceAuthRepo: Repository<DeviceAuthorization>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(AuthEvent)
    private readonly authEventRepo: Repository<AuthEvent>,
    private readonly tokenService: TokenService,
  ) {}

  async createDeviceCode(params: {
    clientType: DeviceClientType;
    deviceLabel: string;
    ip?: string | null;
    baseUrl: string;
  }): Promise<{
    device_code: string;
    user_code: string;
    verification_uri: string;
    verification_uri_complete: string;
    expires_in: number;
    interval: number;
  }> {
    const deviceCode = generateOpaqueToken(32);
    const userCode = await this.allocateUniqueUserCode();
    const expiresAt = new Date(Date.now() + DEVICE_CODE_TTL_SECONDS * 1000);

    const record = this.deviceAuthRepo.create({
      deviceCodeHash: sha256Hex(deviceCode),
      userCode,
      clientType: params.clientType,
      deviceLabel: params.deviceLabel,
      status: 'pending',
      userId: null,
      expiresAt,
      intervalSeconds: DEFAULT_POLL_INTERVAL_SECONDS,
      lastPolledAt: null,
      createdIp: params.ip ?? null,
    });
    await this.deviceAuthRepo.save(record);

    const cleanBase = params.baseUrl.replace(/\/+$/, '');
    const verificationUri = `${cleanBase}/activate`;
    const verificationUriComplete = `${verificationUri}?user_code=${encodeURIComponent(userCode)}`;

    return {
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: verificationUri,
      verification_uri_complete: verificationUriComplete,
      expires_in: DEVICE_CODE_TTL_SECONDS,
      interval: DEFAULT_POLL_INTERVAL_SECONDS,
    };
  }

  async findPendingByUserCode(
    rawUserCode: string,
  ): Promise<DeviceAuthorization> {
    const userCode = normalizeUserCode(rawUserCode);
    const record = await this.deviceAuthRepo.findOne({ where: { userCode } });
    if (!record) {
      throw new BadRequestException('Invalid device code.');
    }

    const now = new Date();
    if (record.status === 'pending' && record.expiresAt <= now) {
      record.status = 'expired';
      await this.deviceAuthRepo.save(record);
    }

    if (record.status !== 'pending') {
      throw new BadRequestException(
        `Device code is ${record.status}. Start a new login in your client.`,
      );
    }
    return record;
  }

  async approveOrDeny(params: {
    deviceAuthId: string;
    userId: string;
    decision: 'approve' | 'deny';
    ip?: string | null;
  }): Promise<'approved' | 'denied'> {
    const record = await this.deviceAuthRepo.findOne({
      where: { id: params.deviceAuthId },
    });
    if (!record) {
      throw new BadRequestException('Device authorization request not found.');
    }

    const now = new Date();
    if (record.status === 'pending' && record.expiresAt <= now) {
      record.status = 'expired';
      await this.deviceAuthRepo.save(record);
    }
    if (record.status !== 'pending') {
      throw new BadRequestException(
        `This device code has already been ${record.status}.`,
      );
    }

    if (params.decision === 'approve') {
      record.status = 'approved';
      record.userId = params.userId;
      await this.deviceAuthRepo.save(record);
      await this.authEventRepo.save(
        this.authEventRepo.create({
          userId: params.userId,
          type: 'device_approved',
          ip: params.ip ?? null,
          metadata: JSON.stringify({
            deviceAuthId: record.id,
            clientType: record.clientType,
          }),
        }),
      );
      return 'approved';
    }

    record.status = 'denied';
    record.userId = params.userId;
    await this.deviceAuthRepo.save(record);
    await this.authEventRepo.save(
      this.authEventRepo.create({
        userId: params.userId,
        type: 'device_denied',
        ip: params.ip ?? null,
        metadata: JSON.stringify({
          deviceAuthId: record.id,
          clientType: record.clientType,
        }),
      }),
    );
    return 'denied';
  }

  async pollDeviceToken(
    deviceCode: string,
    ip?: string | null,
  ): Promise<TokenPairResponse> {
    const record = await this.deviceAuthRepo.findOne({
      where: { deviceCodeHash: sha256Hex(deviceCode) },
    });

    if (!record) {
      throw new BadRequestException({
        error: 'expired_token',
        error_description: 'Unknown or expired device_code.',
      });
    }

    const now = new Date();
    if (record.status === 'pending' && record.expiresAt <= now) {
      record.status = 'expired';
      await this.deviceAuthRepo.save(record);
    }

    if (record.status === 'expired' || record.status === 'consumed') {
      throw new BadRequestException({
        error: 'expired_token',
        error_description: 'The device_code has expired or was already used.',
      });
    }

    if (record.status === 'denied') {
      throw new BadRequestException({
        error: 'access_denied',
        error_description: 'The authorization request was denied by the user.',
      });
    }

    if (record.lastPolledAt) {
      const elapsedMs = now.getTime() - record.lastPolledAt.getTime();
      if (elapsedMs < (record.intervalSeconds - 1) * 1000) {
        record.intervalSeconds = Math.min(record.intervalSeconds + 5, 30);
        record.lastPolledAt = now;
        await this.deviceAuthRepo.save(record);
        throw new BadRequestException({
          error: 'slow_down',
          error_description: `Polling too quickly. Wait ${record.intervalSeconds} seconds.`,
          interval: record.intervalSeconds,
        });
      }
    }

    record.lastPolledAt = now;

    if (record.status === 'pending') {
      await this.deviceAuthRepo.save(record);
      throw new BadRequestException({
        error: 'authorization_pending',
        error_description: 'Waiting for user authorization in browser.',
      });
    }

    // Consume approved record atomically so parallel polls cannot mint two sessions
    const updateRes = await this.deviceAuthRepo
      .createQueryBuilder()
      .update(DeviceAuthorization)
      .set({ status: 'consumed', lastPolledAt: now })
      .where('id = :id AND status = :approved', {
        id: record.id,
        approved: 'approved',
      })
      .execute();

    if (!updateRes.affected) {
      throw new BadRequestException({
        error: 'expired_token',
        error_description: 'Device authorization was already consumed.',
      });
    }

    const user = record.userId
      ? await this.userRepo.findOne({ where: { id: record.userId } })
      : null;
    if (!user || user.status !== 'active') {
      throw new BadRequestException({
        error: 'access_denied',
        error_description: 'Associated user account is unavailable.',
      });
    }

    return this.tokenService.createSessionTokens({
      user,
      clientType: record.clientType,
      deviceLabel: record.deviceLabel,
      ip,
    });
  }

  private async allocateUniqueUserCode(): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = generateUserCode();
      const exists = await this.deviceAuthRepo.findOne({
        where: { userCode: candidate },
      });
      if (!exists) return candidate;
    }
    return generateUserCode();
  }
}
