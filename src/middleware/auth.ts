import type { RequestHandler } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ObjectId } from 'mongodb';
import { config } from '../config.js';
import { db } from '../db.js';
export type Role = 'customer' | 'manager' | 'admin';
export interface Principal { id: string; role: Role }
declare global { namespace Express { interface Request { principal?: Principal } } }
const jwks = createRemoteJWKSet(new URL(config.AUTH_JWKS_URL || '/api/auth/jwks', config.BETTER_AUTH_URL));
export const verifyJWT: RequestHandler = async (req, res, next) => {
  const token = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1];
  if (!token) { res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Please sign in.'}}); return; }
  try {
    const { payload } = await jwtVerify(token, jwks, {issuer: config.BETTER_AUTH_URL, audience: config.BETTER_AUTH_URL});
    if (!payload.sub || !ObjectId.isValid(payload.sub)) throw new Error('Invalid subject');
    const user = await db.collection('user').findOne({_id:new ObjectId(payload.sub)});
    if (!user || user.active === false || !['customer','manager','admin'].includes(user.role ?? 'customer')) throw new Error('Account unavailable');
    req.principal = {id: payload.sub, role: user.role ?? 'customer'};
    next();
  } catch { res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Your session is invalid or expired.'}}); }
};
export function requireRole(...roles: Role[]): RequestHandler { return (req,res,next) => { if (!req.principal || !roles.includes(req.principal.role)) {res.status(403).json({error:{code:'FORBIDDEN',message:'You do not have permission.'}}); return;} next(); }; }
