import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { isCustomSessionToken, verifySessionToken } from '../lib/auth-security.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export interface AuthenticatedPrincipal {
  uid: string;
  email?: string;
  name?: string;
  authType: 'firebase' | 'password';
}

export interface AuthRequest extends Request {
  user?: AuthenticatedPrincipal;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  if (isCustomSessionToken(token)) {
    try {
      const payload = verifySessionToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
        return;
      }
      const [dbUser] = await db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          name: users.name,
          tokenVersion: users.tokenVersion,
        })
        .from(users)
        .where(eq(users.id, payload.sub))
        .limit(1);

      if (!dbUser || dbUser.uid !== payload.uid || dbUser.tokenVersion !== payload.tv) {
        res.status(401).json({ error: 'Unauthorized: Session revoked. Please sign in again.' });
        return;
      }
      req.user = {
        uid: dbUser.uid,
        email: dbUser.email,
        name: dbUser.name ?? undefined,
        authType: 'password',
      };
      next();
      return;
    } catch (error) {
      console.error('Error verifying custom session token:', error);
      res.status(401).json({ error: 'Unauthorized: Invalid session' });
      return;
    }
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      authType: 'firebase',
    };
    next();
    return;
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
    return;
  }
};
