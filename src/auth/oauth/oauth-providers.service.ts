import {
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { OAuthIdentity } from '../types/auth.types';

interface GithubTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GithubUserProfile {
  id: number;
  login: string;
  email?: string | null;
  created_at?: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserProfile {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

@Injectable()
export class OAuthProvidersService {
  constructor(private readonly config: ConfigService) {}

  getGithubAuthUrl(state: string, redirectUri: string): string {
    const clientId = this.config.get<string>('GITHUB_CLIENT_ID');
    if (!clientId) {
      throw new InternalServerErrorException(
        'GITHUB_CLIENT_ID is not configured on the server.',
      );
    }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      allow_signup: 'true',
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  }

  getGoogleAuthUrl(state: string, redirectUri: string): string {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (!clientId) {
      throw new InternalServerErrorException(
        'GOOGLE_CLIENT_ID is not configured on the server.',
      );
    }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async exchangeGithubCode(
    code: string,
    redirectUri: string,
  ): Promise<OAuthIdentity> {
    const clientId = this.config.get<string>('GITHUB_CLIENT_ID');
    const clientSecret = this.config.get<string>('GITHUB_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      throw new InternalServerErrorException(
        'GitHub OAuth credentials are not configured.',
      );
    }

    const tokenRes = await fetch(
      'https://github.com/login/oauth/access_token',
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      },
    );

    if (!tokenRes.ok) {
      throw new UnauthorizedException('GitHub token exchange failed.');
    }

    const tokenData = (await tokenRes.json()) as GithubTokenResponse;
    if (!tokenData.access_token) {
      throw new UnauthorizedException(
        tokenData.error_description || 'GitHub did not return an access token.',
      );
    }

    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'TestGenAI-Auth',
      },
    });

    if (!userRes.ok) {
      throw new UnauthorizedException('Failed to fetch GitHub user profile.');
    }

    const profile = (await userRes.json()) as GithubUserProfile;
    return {
      provider: 'github',
      providerUserId: String(profile.id),
      login: profile.login,
      email: profile.email ?? null,
      githubCreatedAt: profile.created_at ? new Date(profile.created_at) : null,
    };
  }

  async exchangeGoogleCode(
    code: string,
    redirectUri: string,
  ): Promise<OAuthIdentity> {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      throw new InternalServerErrorException(
        'Google OAuth credentials are not configured.',
      );
    }

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedException('Google token exchange failed.');
    }

    const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
    if (!tokenData.access_token) {
      throw new UnauthorizedException(
        tokenData.error_description || 'Google did not return an access token.',
      );
    }

    const userRes = await fetch(
      'https://openidconnect.googleapis.com/v1/userinfo',
      {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
        },
      },
    );

    if (!userRes.ok) {
      throw new UnauthorizedException('Failed to fetch Google user profile.');
    }

    const profile = (await userRes.json()) as GoogleUserProfile;
    if (profile.email && profile.email_verified === false) {
      throw new UnauthorizedException('Google email address is not verified.');
    }

    const login = profile.email || profile.name || `google_${profile.sub}`;
    return {
      provider: 'google',
      providerUserId: profile.sub,
      login,
      email: profile.email ?? null,
      githubCreatedAt: null,
    };
  }
}
