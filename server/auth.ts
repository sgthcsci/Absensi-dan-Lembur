import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { EmployeeModel } from './models.js';

export const SESSION_TTL_SECONDS = 2 * 60 * 60; // Tepat 2 jam (7.200 detik)
export const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
export const SESSION_COOKIE_NAME = 'absensi_session_token';

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 menit
const LOGIN_LOCK_MS = 15 * 60 * 1000; // Kunci 15 menit setelah 5x gagal

export interface SessionTokenPayload {
  sub: string;
  npp: string;
  nama: string;
  roles: string[];
  jti: string;
  iat: number;
  exp: number;
}

export interface AuthenticatedUser {
  id: string;
  npp: string;
  nama: string;
  roles: string[];
  jti: string;
  iat: number;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
    }
  }
}

// Secret penandatangan token HMAC-SHA256
function getAuthSecret(): string {
  const envSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  const seed = process.env.MONGODB_URI || 'absensi-enterprise-portal-secret-key-2026';
  return crypto.createHash('sha256').update(`absensi-jwt-hmac:${seed}`).digest('hex');
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64').toString('utf8');
}

// Store token yang sudah logout/dicabut (jti -> expSec) & timestamp pencabutan per user
const revokedTokenJtis = new Map<string, number>();
const userRevokedBeforeSec = new Map<string, number>();

// Pembersihan berkala token kedaluwarsa di memory
setInterval(() => {
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedTokenJtis.entries()) {
    if (exp <= nowSec) revokedTokenJtis.delete(jti);
  }
}, 5 * 60 * 1000).unref();

export function revokeSessionJti(jti: string, expSec: number): void {
  if (jti) {
    revokedTokenJtis.set(jti, expSec);
  }
}

export function revokeAllUserSessions(userId: string): void {
  if (userId) {
    userRevokedBeforeSec.set(userId, Math.floor(Date.now() / 1000));
  }
}

export function signSessionToken(user: {
  id: string;
  npp: string;
  nama: string;
  roles: string[];
}): { token: string; expiresAt: number; ttlSeconds: number; payload: SessionTokenPayload } {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + SESSION_TTL_SECONDS;
  const jti = crypto.randomBytes(16).toString('hex');

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: SessionTokenPayload = {
    sub: user.id,
    npp: user.npp,
    nama: user.nama,
    roles: Array.isArray(user.roles) && user.roles.length > 0 ? user.roles : ['PEGAWAI'],
    jti,
    iat,
    exp,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', getAuthSecret())
    .update(signingInput)
    .digest();
  const encodedSig = base64UrlEncode(signature);

  return {
    token: `${signingInput}.${encodedSig}`,
    expiresAt: exp * 1000,
    ttlSeconds: SESSION_TTL_SECONDS,
    payload,
  };
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSig) return null;

  try {
    const header = JSON.parse(base64UrlDecode(encodedHeader));
    if (header?.alg !== 'HS256' || header?.typ !== 'JWT') return null;

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', getAuthSecret()).update(signingInput).digest()
    );

    const actualBuf = Buffer.from(encodedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (actualBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) return null;

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as SessionTokenPayload;
    if (!payload || !payload.sub || !payload.jti || !payload.iat || !payload.exp) return null;

    const nowSec = Math.floor(Date.now() / 1000);
    // Pastikan tidak kedaluwarsa & masa berlaku tidak melebihi 2 jam
    if (nowSec >= payload.exp) return null;
    if (payload.exp - payload.iat > SESSION_TTL_SECONDS + 5) return null;

    // Pastikan belum di-revoke (logout / reset password)
    if (revokedTokenJtis.has(payload.jti)) return null;
    const revokedBefore = userRevokedBeforeSec.get(payload.sub);
    if (revokedBefore && payload.iat < revokedBefore) return null;

    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function extractTokenFromRequest(req: Request): string | null {
  // 1. Cek Cookie HttpOnly
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  // 2. Cek Authorization: Bearer <token>
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  return null;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || forwardedProto.includes('https');
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    maxAge: SESSION_TTL_MS,
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    sameSite: secure ? 'none' : 'lax',
    secure,
  });
}

// Rate limiter percobaan login gagal per kombinasi NPP + IP
interface LoginAttemptRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil?: number;
}
const loginAttemptMap = new Map<string, LoginAttemptRecord>();

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getRateLimitKey(npp: string, req: Request): string {
  return `${npp.trim().toLowerCase()}::${getClientIp(req)}`;
}

export function checkLoginRateLimit(
  npp: string,
  req: Request
): { allowed: boolean; retryAfterMinutes?: number } {
  const key = getRateLimitKey(npp, req);
  const record = loginAttemptMap.get(key);
  if (!record) return { allowed: true };

  const now = Date.now();
  if (record.lockedUntil) {
    if (now < record.lockedUntil) {
      const remainingMin = Math.max(1, Math.ceil((record.lockedUntil - now) / 60000));
      return { allowed: false, retryAfterMinutes: remainingMin };
    }
    loginAttemptMap.delete(key);
    return { allowed: true };
  }

  if (now - record.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginAttemptMap.delete(key);
    return { allowed: true };
  }

  return { allowed: true };
}

export function recordFailedLoginAttempt(
  npp: string,
  req: Request
): { locked: boolean; remainingAttempts: number; lockMinutes: number } {
  const key = getRateLimitKey(npp, req);
  const now = Date.now();
  const existing = loginAttemptMap.get(key);

  if (!existing || now - existing.firstAttemptAt > LOGIN_WINDOW_MS) {
    loginAttemptMap.set(key, { count: 1, firstAttemptAt: now });
    return {
      locked: false,
      remainingAttempts: MAX_LOGIN_ATTEMPTS - 1,
      lockMinutes: Math.ceil(LOGIN_LOCK_MS / 60000),
    };
  }

  existing.count += 1;
  if (existing.count >= MAX_LOGIN_ATTEMPTS) {
    existing.lockedUntil = now + LOGIN_LOCK_MS;
    loginAttemptMap.set(key, existing);
    return {
      locked: true,
      remainingAttempts: 0,
      lockMinutes: Math.ceil(LOGIN_LOCK_MS / 60000),
    };
  }

  loginAttemptMap.set(key, existing);
  return {
    locked: false,
    remainingAttempts: MAX_LOGIN_ATTEMPTS - existing.count,
    lockMinutes: Math.ceil(LOGIN_LOCK_MS / 60000),
  };
}

export function clearFailedLoginAttempts(npp: string, req: Request): void {
  loginAttemptMap.delete(getRateLimitKey(npp, req));
}

// Middleware wajib autentikasi sesi token 2 jam
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractTokenFromRequest(req);
  if (!token) {
    return res.status(401).json({
      code: 'SESSION_REQUIRED',
      error: 'Sesi tidak ditemukan atau telah berakhir. Silakan login kembali.',
    });
  }

  const payload = verifySessionToken(token);
  if (!payload) {
    clearSessionCookie(req, res);
    return res.status(401).json({
      code: 'SESSION_EXPIRED',
      error: 'Sesi token login telah habis (maksimal 2 jam). Silakan login kembali.',
    });
  }

  try {
    const employee = await EmployeeModel.findById(payload.sub).select('_id npp nama roles aktif').lean();
    if (!employee || !employee.aktif) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        code: 'ACCOUNT_INVALID',
        error: 'Akun pegawai tidak ditemukan atau telah dinonaktifkan.',
      });
    }

    req.authUser = {
      id: employee._id.toString(),
      npp: employee.npp,
      nama: employee.nama,
      roles: Array.isArray(employee.roles) && employee.roles.length > 0 ? employee.roles : ['PEGAWAI'],
      jti: payload.jti,
      iat: payload.iat,
      exp: payload.exp,
    };
    return next();
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Gagal memverifikasi sesi.' });
  }
}

// Middleware pembatasan peran berbasis token terverifikasi
export function requireRoles(...allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const userRoles = req.authUser?.roles || [];
    const authorized = allowedRoles.some((r) => userRoles.includes(r));
    if (!authorized) {
      return res.status(403).json({
        error: `Akses ditolak. Fitur ini khusus untuk peran: ${allowedRoles.join(', ')}.`,
      });
    }
    return next();
  };
}
