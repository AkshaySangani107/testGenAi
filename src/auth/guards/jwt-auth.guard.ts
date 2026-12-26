import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/auth.decorators';
import { TokenService } from '../services/token.service';
import type { RequestWithAuth } from '../types/auth.types';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const rawAuth = request.headers.authorization;
    const header = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;

    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Missing Bearer token. Run "testgenai login" to authenticate.',
      );
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedException('Empty Bearer token.');
    }

    if (token.startsWith('tgai_pat_')) {
      request.user = await this.tokenService.verifyPersonalAccessToken(token);
      return true;
    }

    try {
      const claims = this.tokenService.verifyAccessToken(token);
      request.user = {
        sub: claims.sub,
        sid: claims.sid,
        login: claims.login,
        role: claims.role,
        authType: 'jwt',
      };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token.');
    }
  }
}
