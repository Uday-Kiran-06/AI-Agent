import crypto from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { getConfig } from '@twiggy/config';
import type { AuthenticatedUser, DietType, SpiceLevel } from '@twiggy/contracts';
import { getPrisma } from '@twiggy/database';
import { normalizeAllergens, rupeesToPaise } from '@twiggy/shared';
import { CommerceError } from '../guardrails/guardrails.js';

interface JwtClaims {
  sub: string;
  email: string;
  isEval: boolean;
}

export function signToken(user: AuthenticatedUser): string {
  const cfg = getConfig();
  return jwt.sign(
    { sub: user.id, email: user.email, isEval: user.isEval } satisfies JwtClaims,
    cfg.JWT_SECRET,
    { expiresIn: cfg.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
  );
}

export async function verifyBearerToken(token: string): Promise<AuthenticatedUser | null> {
  try {
    const cfg = getConfig();
    const decoded = jwt.verify(token, cfg.JWT_SECRET) as JwtClaims;
    return await getAuthenticatedUserById(decoded.sub);
  } catch {
    return null;
  }
}

export async function getAuthenticatedUserById(userId: string): Promise<AuthenticatedUser | null> {
  const prisma = await getPrisma();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      addresses: { where: { isDefault: true }, take: 1 },
    },
  });
  if (!user || !user.profile) return null;

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.profile.city,
    address: user.addresses[0]?.line1 ?? `Central ${user.profile.city}`,
    diet: user.profile.diet as DietType,
    allergens: user.profile.allergens,
    defaultBudgetPaise: user.profile.defaultBudgetPaise,
    preferredCuisines: user.profile.preferredCuisines,
    preferredSpice: (user.profile.preferredSpice as SpiceLevel | null) ?? null,
    isEval: user.isEval,
  };
}

export async function signupUser(input: {
  email: string;
  password: string;
  name: string;
  address?: string;
  city: string;
  diet: DietType;
  allergens: string[];
  defaultBudgetInr: number;
  preferredCuisines?: string[];
  preferredSpice?: SpiceLevel;
}): Promise<{ user: AuthenticatedUser; token: string }> {
  const prisma = await getPrisma();
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new CommerceError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
  const created = await prisma.user.create({
    data: {
      email,
      name: input.name.trim(),
      passwordHash,
      isEval: false,
      profile: {
        create: {
          city: input.city,
          diet: input.diet,
          allergens: normalizeAllergens(input.allergens),
          defaultBudgetPaise: rupeesToPaise(input.defaultBudgetInr),
          preferredCuisines: input.preferredCuisines ?? [],
          preferredSpice: input.preferredSpice ?? null,
        },
      },
      addresses: {
        create: {
          label: 'Home',
          line1: input.address ?? `Central ${input.city}`,
          city: input.city,
          isDefault: true,
        },
      },
    },
  });

  const user = (await getAuthenticatedUserById(created.id))!;
  return { user, token: signToken(user) };
}

export async function loginUser(
  email: string,
  password: string
): Promise<{ user: AuthenticatedUser; token: string }> {
  const prisma = await getPrisma();
  const row = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!row) {
    throw new CommerceError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }
  const ok = await argon2.verify(row.passwordHash, password);
  if (!ok) {
    throw new CommerceError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }

  const user = await getAuthenticatedUserById(row.id);
  if (!user) {
    throw new CommerceError('PROFILE_MISSING', 'User profile not found.', 500);
  }
  return { user, token: signToken(user) };
}

export async function createEvalUser(input: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
}): Promise<{ user: AuthenticatedUser; token: string }> {
  const prisma = await getPrisma();
  const suffix = crypto.randomUUID().slice(0, 12);
  const email = `eval_${suffix}@eval.twiggy.local`;
  const passwordHash = await argon2.hash(crypto.randomBytes(16).toString('hex'), {
    type: argon2.argon2id,
  });

  const created = await prisma.user.create({
    data: {
      email,
      name: `Eval User (${input.diet})`,
      passwordHash,
      isEval: true,
      profile: {
        create: {
          city: input.city,
          diet: input.diet,
          allergens: normalizeAllergens(input.allergens),
          defaultBudgetPaise: rupeesToPaise(input.budget),
        },
      },
      addresses: {
        create: {
          label: 'Eval Delivery',
          line1: `Eval Address, ${input.city}`,
          city: input.city,
          isDefault: true,
        },
      },
    },
  });

  const user = (await getAuthenticatedUserById(created.id))!;
  return { user, token: signToken(user) };
}

export async function updateProfile(
  userId: string,
  updates: {
    name?: string;
    address?: string;
    city?: string;
    diet?: DietType;
    allergens?: string[];
    defaultBudgetInr?: number;
    preferredCuisines?: string[];
    preferredSpice?: SpiceLevel;
  }
): Promise<AuthenticatedUser> {
  const prisma = await getPrisma();
  const current = await getAuthenticatedUserById(userId);
  if (!current) {
    throw new CommerceError('USER_NOT_FOUND', 'User not found.', 404);
  }

  await prisma.$transaction(async (tx) => {
    if (updates.name) {
      await tx.user.update({ where: { id: userId }, data: { name: updates.name.trim() } });
    }
    await tx.userProfile.update({
      where: { userId },
      data: {
        city: updates.city ?? current.city,
        diet: updates.diet ?? current.diet,
        allergens: updates.allergens ? normalizeAllergens(updates.allergens) : current.allergens,
        defaultBudgetPaise:
          updates.defaultBudgetInr !== undefined
            ? rupeesToPaise(updates.defaultBudgetInr)
            : current.defaultBudgetPaise,
        preferredCuisines: updates.preferredCuisines ?? current.preferredCuisines,
        preferredSpice: updates.preferredSpice ?? current.preferredSpice,
      },
    });
    if (updates.address || updates.city) {
      const defAddr = await tx.address.findFirst({ where: { userId, isDefault: true } });
      if (defAddr) {
        await tx.address.update({
          where: { id: defAddr.id },
          data: {
            line1: updates.address ?? defAddr.line1,
            city: updates.city ?? defAddr.city,
          },
        });
      }
    }
  });

  return (await getAuthenticatedUserById(userId))!;
}
