import type { DeviceClientType } from '../entities/device-authorization.entity';
import type { UserRole } from '../entities/user.entity';

export interface AccessJwtClaims {
  sub: string;
  sid: string;
  login: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export interface AuthenticatedUser {
  sub: string;
  sid: string;
  login: string;
  role: UserRole;
  authType: 'jwt' | 'pat';
}

export interface RequestWithAuth {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
  user?: AuthenticatedUser;
}

export interface OAuthIdentity {
  provider: 'github' | 'google';
  providerUserId: string;
  login: string;
  email: string | null;
  githubCreatedAt: Date | null;
}

export interface OAuthStatePayload {
  userCode: string;
  provider: 'github' | 'google';
  nonce: string;
  exp: number;
}

export interface ApprovalCookiePayload {
  deviceAuthId: string;
  userId: string;
  csrfNonce: string;
  exp: number;
}

export interface TokenPairResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  user: {
    id: string;
    login: string;
    email: string | null;
    provider: 'github' | 'google';
    role: UserRole;
  };
  session: {
    id: string;
    clientType: DeviceClientType;
    deviceLabel: string;
  };
}
