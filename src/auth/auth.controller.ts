import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser, Public } from './decorators/auth.decorators';
import {
  CreateDeviceCodeDto,
  CreatePatDto,
  PollDeviceTokenDto,
  RefreshTokenDto,
} from './dto/auth.dto';
import {
  generateOpaqueToken,
  normalizeUserCode,
  signHmacPayload,
  verifyHmacPayload,
} from './crypto/token.util';
import { OAuthProvidersService } from './oauth/oauth-providers.service';
import { AuthService } from './services/auth.service';
import { DeviceFlowService } from './services/device-flow.service';
import { TokenService } from './services/token.service';
import type {
  ApprovalCookiePayload,
  AuthenticatedUser,
  OAuthStatePayload,
  TokenPairResponse,
} from './types/auth.types';
import {
  renderActivatePage,
  renderConfirmPage,
  renderStatusPage,
} from './views/activate.view';

const APPROVAL_COOKIE_NAME = 'tgai_device_approval';

function parseCookies(
  cookieHeader: string | undefined,
): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly config: ConfigService,
    private readonly deviceFlowService: DeviceFlowService,
    private readonly oauthProviders: OAuthProvidersService,
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('device/code')
  async createDeviceCode(
    @Body() dto: CreateDeviceCodeDto,
    @Req() req: Request,
  ) {
    return this.deviceFlowService.createDeviceCode({
      clientType: dto.client_type,
      deviceLabel: dto.device_label,
      ip: req.ip,
      baseUrl: this.resolveBaseUrl(req),
    });
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('device/start-oauth')
  async startOAuth(
    @Body() body: { user_code?: string; provider?: string },
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const provider = body.provider === 'google' ? 'google' : 'github';
    const userCode = body.user_code ? normalizeUserCode(body.user_code) : '';

    try {
      await this.deviceFlowService.findPendingByUserCode(userCode);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid code.';
      res
        .status(400)
        .type('text/html')
        .send(
          renderActivatePage({
            prefillCode: userCode,
            error: msg,
            githubEnabled: this.isGithubEnabled(),
            googleEnabled: this.isGoogleEnabled(),
          }),
        );
      return;
    }

    const { currentSecret } = this.tokenService.getSigningConfig();
    const statePayload: OAuthStatePayload = {
      userCode,
      provider,
      nonce: generateOpaqueToken(16),
      exp: Math.floor(Date.now() / 1000) + 600,
    };
    const signedState = signHmacPayload(statePayload, currentSecret);
    const baseUrl = this.resolveBaseUrl(req);

    const authUrl =
      provider === 'google'
        ? this.oauthProviders.getGoogleAuthUrl(
            signedState,
            `${baseUrl}/auth/google/callback`,
          )
        : this.oauthProviders.getGithubAuthUrl(
            signedState,
            `${baseUrl}/auth/github/callback`,
          );

    res.redirect(authUrl);
  }

  @Public()
  @SkipThrottle()
  @Get('github/callback')
  async githubCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.handleOAuthCallback('github', code, state, req, res);
  }

  @Public()
  @SkipThrottle()
  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.handleOAuthCallback('google', code, state, req, res);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('device/approve')
  async approveDevice(
    @Body() body: { csrf_nonce?: string; decision?: string },
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const cookies = parseCookies(req.headers.cookie);
    const rawCookie = cookies[APPROVAL_COOKIE_NAME];
    if (!rawCookie || !body.csrf_nonce) {
      res
        .status(400)
        .type('text/html')
        .send(
          renderStatusPage({
            title: 'Invalid Request',
            heading: 'Session Verification Failed',
            message:
              'Missing approval cookie or CSRF token. Please run login again.',
          }),
        );
      return;
    }

    try {
      const { currentSecret } = this.tokenService.getSigningConfig();
      const payload = verifyHmacPayload<ApprovalCookiePayload>(
        rawCookie,
        currentSecret,
      );
      if (payload.csrfNonce !== body.csrf_nonce) {
        throw new UnauthorizedException('CSRF mismatch.');
      }

      const decision = body.decision === 'approve' ? 'approve' : 'deny';
      const outcome = await this.deviceFlowService.approveOrDeny({
        deviceAuthId: payload.deviceAuthId,
        userId: payload.userId,
        decision,
        ip: req.ip,
      });

      res.clearCookie(APPROVAL_COOKIE_NAME);
      if (outcome === 'approved') {
        res.type('text/html').send(
          renderStatusPage({
            title: 'Device Authorized',
            heading: 'Authorization Complete',
            message:
              'You can close this browser tab and return to your terminal or VS Code.',
            success: true,
          }),
        );
      } else {
        res.type('text/html').send(
          renderStatusPage({
            title: 'Access Denied',
            heading: 'Authorization Denied',
            message: 'The device login request was rejected.',
          }),
        );
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authorization failed.';
      res
        .status(400)
        .type('text/html')
        .send(
          renderStatusPage({
            title: 'Authorization Error',
            heading: 'Could Not Complete Authorization',
            message: msg,
          }),
        );
    }
  }

  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Post('device/token')
  async pollDeviceToken(
    @Body() dto: PollDeviceTokenDto,
    @Req() req: Request,
  ): Promise<TokenPairResponse> {
    return this.deviceFlowService.pollDeviceToken(dto.device_code, req.ip);
  }

  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('refresh')
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
  ): Promise<TokenPairResponse> {
    return this.tokenService.rotateRefreshToken(dto.refresh_token, req.ip);
  }

  @HttpCode(200)
  @Post('logout')
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<{ success: boolean }> {
    if (user.authType === 'jwt') {
      await this.tokenService.revokeCurrentSession(user.sid, user.sub, req.ip);
    }
    return { success: true };
  }

  @Get('me')
  async me(@CurrentUser() authUser: AuthenticatedUser) {
    const user = await this.authService.getUserById(authUser.sub);
    return {
      id: user.id,
      login: user.login,
      email: user.email,
      provider: user.provider,
      role: user.role,
      dailyRequestLimit: user.dailyRequestLimit,
      sessionId: authUser.sid,
    };
  }

  @Get('sessions')
  async listSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.tokenService.listActiveSessions(user.sub, user.sid);
  }

  @Delete('sessions/:id')
  async revokeSession(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<{ success: boolean }> {
    await this.tokenService.revokeSessionById(id, user.sub, req.ip);
    return { success: true };
  }

  @Post('tokens')
  async createPat(
    @Body() dto: CreatePatDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.tokenService.createPersonalAccessToken(
      user.sub,
      dto.name,
      req.ip,
    );
  }

  @Get('tokens')
  async listPats(@CurrentUser() user: AuthenticatedUser) {
    return this.tokenService.listPersonalAccessTokens(user.sub);
  }

  @Delete('tokens/:id')
  async revokePat(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<{ success: boolean }> {
    await this.tokenService.revokePersonalAccessToken(id, user.sub, req.ip);
    return { success: true };
  }

  private async handleOAuthCallback(
    provider: 'github' | 'google',
    code: string,
    state: string,
    req: Request,
    res: Response,
  ): Promise<void> {
    if (!code || !state) {
      res
        .status(400)
        .type('text/html')
        .send(
          renderStatusPage({
            title: 'OAuth Error',
            heading: 'Missing Authorization Code',
            message: 'OAuth provider did not return a valid code or state.',
          }),
        );
      return;
    }

    try {
      const { currentSecret } = this.tokenService.getSigningConfig();
      const parsedState = verifyHmacPayload<OAuthStatePayload>(
        state,
        currentSecret,
      );
      if (parsedState.provider !== provider) {
        throw new BadRequestException('OAuth provider state mismatch.');
      }

      const deviceAuth = await this.deviceFlowService.findPendingByUserCode(
        parsedState.userCode,
      );

      const baseUrl = this.resolveBaseUrl(req);
      const identity =
        provider === 'google'
          ? await this.oauthProviders.exchangeGoogleCode(
              code,
              `${baseUrl}/auth/google/callback`,
            )
          : await this.oauthProviders.exchangeGithubCode(
              code,
              `${baseUrl}/auth/github/callback`,
            );

      const user = await this.authService.resolveOAuthUser(identity, req.ip);
      const csrfNonce = generateOpaqueToken(16);
      const approvalPayload: ApprovalCookiePayload = {
        deviceAuthId: deviceAuth.id,
        userId: user.id,
        csrfNonce,
        exp: Math.floor(Date.now() / 1000) + 600,
      };
      const signedCookie = signHmacPayload(approvalPayload, currentSecret);

      res.cookie(APPROVAL_COOKIE_NAME, signedCookie, {
        httpOnly: true,
        sameSite: 'lax',
        secure: req.protocol === 'https',
        maxAge: 10 * 60 * 1000,
      });

      res.type('text/html').send(
        renderConfirmPage({
          userCode: deviceAuth.userCode,
          clientType: deviceAuth.clientType,
          deviceLabel: deviceAuth.deviceLabel,
          accountLogin: user.login,
          provider: identity.provider,
          ip: req.ip || 'unknown',
          timestampIso: new Date().toISOString(),
          csrfNonce,
        }),
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'OAuth login failed.';
      res
        .status(400)
        .type('text/html')
        .send(
          renderStatusPage({
            title: 'Login Failed',
            heading: 'Sign-In Could Not Complete',
            message: msg,
          }),
        );
    }
  }

  private resolveBaseUrl(req: Request): string {
    const configured = this.config.get<string>('APP_BASE_URL');
    if (configured) {
      return configured.replace(/\/+$/, '');
    }
    const host = req.get('host') || 'localhost:3000';
    return `${req.protocol}://${host}`;
  }

  private isGithubEnabled(): boolean {
    return Boolean(
      this.config.get<string>('GITHUB_CLIENT_ID') &&
      this.config.get<string>('GITHUB_CLIENT_SECRET'),
    );
  }

  private isGoogleEnabled(): boolean {
    return Boolean(
      this.config.get<string>('GOOGLE_CLIENT_ID') &&
      this.config.get<string>('GOOGLE_CLIENT_SECRET'),
    );
  }
}
