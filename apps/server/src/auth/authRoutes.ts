import type { Express } from 'express';
import {
  EvalTokenRequestSchema,
  LoginRequestSchema,
  ProfileUpdateSchema,
  SignupRequestSchema,
} from '@twiggy/contracts';
import { CommerceError } from '../guardrails/guardrails.js';
import { evalRateLimiter } from '../middleware/requestContext.js';
import { requireAuth } from './authMiddleware.js';
import { createEvalUser, loginUser, signupUser, updateProfile } from './authService.js';

function handleAuthError(res: import('express').Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.httpStatus).json({ error: err.code, message: err.message, details: err.details });
    return;
  }
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Authentication error.' });
}

export function mountAuthRoutes(app: Express) {
  // MANDATORY AUTOMATED EVALUATION ENDPOINT: POST /api/eval/token
  app.post('/api/eval/token', evalRateLimiter, async (req, res) => {
    const parsed = EvalTokenRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      const { token } = await createEvalUser(parsed.data);
      // Exact response shape required by evaluation contract
      res.status(201).json({ token });
    } catch (err) {
      handleAuthError(res, err);
    }
  });

  app.post('/api/auth/signup', async (req, res) => {
    const parsed = SignupRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await signupUser(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      handleAuthError(res, err);
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const parsed = LoginRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await loginUser(parsed.data.email, parsed.data.password);
      res.json(result);
    } catch (err) {
      handleAuthError(res, err);
    }
  });

  app.post('/api/auth/logout', requireAuth, (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  app.put('/api/auth/profile', requireAuth, async (req, res) => {
    const parsed = ProfileUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_PAYLOAD', details: parsed.error.flatten() });
      return;
    }
    try {
      const updated = await updateProfile(req.user!.id, parsed.data);
      res.json({ user: updated });
    } catch (err) {
      handleAuthError(res, err);
    }
  });
}
