import { Controller, Get, Header, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from './decorators/auth.decorators';
import { normalizeUserCode } from './crypto/token.util';
import { renderActivatePage } from './views/activate.view';

@Public()
@SkipThrottle()
@Controller('activate')
export class ActivateController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  getActivatePage(@Query('user_code') userCode?: string): string {
    const githubEnabled = Boolean(
      this.config.get<string>('GITHUB_CLIENT_ID') &&
      this.config.get<string>('GITHUB_CLIENT_SECRET'),
    );
    const googleEnabled = Boolean(
      this.config.get<string>('GOOGLE_CLIENT_ID') &&
      this.config.get<string>('GOOGLE_CLIENT_SECRET'),
    );

    return renderActivatePage({
      prefillCode: userCode ? normalizeUserCode(userCode) : undefined,
      githubEnabled,
      googleEnabled,
    });
  }
}
