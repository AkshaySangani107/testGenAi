import * as crypto from 'crypto';
import type { AccessJwtClaims } from '../types/auth.types';

/** Consonants & digits without vowels or ambiguous characters (0/O/1/I/L). */
const USER_CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ23456789';

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generateUserCode(): string {
  const randomBytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += USER_CODE_ALPHABET[randomBytes[i] % USER_CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function normalizeUserCode(code: string): string {
  const cleaned = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}`;
  }
  return code.trim().toUpperCase();
}

function toBase64UrlJson(data: unknown): string {
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
}

function fromBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

export function signJwt(
  claims: Omit<AccessJwtClaims, 'iat' | 'exp'>,
  secret: string,
  kid: string,
  ttlSeconds = 900,
): string {
  const now = Math.floor(Date.now() / 1000);
  const fullClaims: AccessJwtClaims = {
    ...claims,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = toBase64UrlJson({ alg: 'HS256', typ: 'JWT', kid });
  const payloadB64 = toBase64UrlJson(fullClaims);
  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput, 'utf8')
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

export function verifyJwt(
  token: string,
  secrets: {
    currentSecret: string;
    currentKid: string;
    previousSecret?: string;
  },
): AccessJwtClaims {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = fromBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'HS256') {
    throw new Error('Unsupported JWT algorithm');
  }

  const candidateSecrets: string[] = [];
  if (header.kid && header.kid === secrets.currentKid) {
    candidateSecrets.push(secrets.currentSecret);
  } else {
    candidateSecrets.push(secrets.currentSecret);
    if (secrets.previousSecret) {
      candidateSecrets.push(secrets.previousSecret);
    }
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const providedSig = Buffer.from(signatureB64, 'base64url');

  const valid = candidateSecrets.some((secret) => {
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(signingInput, 'utf8')
      .digest();
    return (
      providedSig.length === expectedSig.length &&
      crypto.timingSafeEqual(providedSig, expectedSig)
    );
  });

  if (!valid) {
    throw new Error('Invalid JWT signature');
  }

  const claims = fromBase64UrlJson<AccessJwtClaims>(payloadB64);
  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp <= now) {
    throw new Error('JWT expired');
  }
  return claims;
}

export function signHmacPayload(payload: unknown, secret: string): string {
  const encoded = toBase64UrlJson(payload);
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded, 'utf8')
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyHmacPayload<T extends { exp: number }>(
  token: string,
  secret: string,
): T {
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new Error('Malformed signed payload');
  }
  const [encoded, sig] = parts;
  const provided = Buffer.from(sig, 'base64url');
  const expected = crypto
    .createHmac('sha256', secret)
    .update(encoded, 'utf8')
    .digest();

  if (
    provided.length !== expected.length ||
    !crypto.timingSafeEqual(provided, expected)
  ) {
    throw new Error('Invalid signed payload');
  }

  const parsed = fromBase64UrlJson<T>(encoded);
  const now = Math.floor(Date.now() / 1000);
  if (typeof parsed.exp !== 'number' || parsed.exp <= now) {
    throw new Error('Signed payload expired');
  }
  return parsed;
}
