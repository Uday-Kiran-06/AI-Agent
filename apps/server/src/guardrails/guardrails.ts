import type { DietType } from '@twiggy/contracts';
import { getConfig } from '@twiggy/config';
import {
  findAllergenConflicts,
  formatInr,
  sanitizeUntrustedText,
} from '@twiggy/shared';

export class CommerceError extends Error {
  code: string;
  httpStatus: number;
  details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    httpStatus = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export function isDietCompatible(
  userDiet: DietType,
  dishDiet: DietType,
  dishIsJain: boolean
): boolean {
  switch (userDiet) {
    case 'jain':
      return dishDiet === 'jain' || dishIsJain;
    case 'veg':
      return dishDiet === 'veg' || dishDiet === 'jain' || dishIsJain;
    case 'eggetarian':
      return (
        dishDiet === 'veg' ||
        dishDiet === 'jain' ||
        dishIsJain ||
        dishDiet === 'eggetarian'
      );
    case 'nonveg':
      return true;
    default:
      return false;
  }
}

export function assertDietCompatible(
  userDiet: DietType,
  dishName: string,
  dishDiet: DietType,
  dishIsJain: boolean
) {
  if (!isDietCompatible(userDiet, dishDiet, dishIsJain)) {
    throw new CommerceError(
      'DIET_VIOLATION',
      `Blocked by diet guardrail: "${dishName}" (${dishDiet}${dishIsJain ? ', jain' : ''}) is incompatible with your "${userDiet}" diet.`,
      400,
      { dishDiet, userDiet }
    );
  }
}

export function assertAllergenSafe(
  userAllergens: string[],
  dishName: string,
  dishAllergens: string[],
  allergenVerified = true
) {
  const { conflicts, unknownRisk } = findAllergenConflicts({
    userAllergens,
    dishAllergens,
    allergenVerified,
  });

  if (conflicts.length > 0) {
    throw new CommerceError(
      'ALLERGEN_VIOLATION',
      `Blocked by allergen guardrail: "${dishName}" contains ${conflicts.join(', ')}, which conflicts with your declared allergens.`,
      400,
      { conflictingAllergens: conflicts }
    );
  }

  if (unknownRisk) {
    throw new CommerceError(
      'UNKNOWN_ALLERGEN_RISK',
      `Blocked conservatively: "${dishName}" has unverified allergen metadata and you have declared allergens (${userAllergens.join(', ')}).`,
      400,
      { allergenVerified: false }
    );
  }
}

export function assertRestaurantOpen(name: string, isOpen: boolean, openHours: string) {
  if (!isOpen) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `${name} is currently closed (${openHours}) and cannot accept orders.`,
      400
    );
  }
}

export function assertHighValueConfirmed(totalPaise: number, highValueConfirmed: boolean) {
  const threshold = getConfig().HIGH_VALUE_THRESHOLD_PAISE;
  if (totalPaise > threshold && !highValueConfirmed) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ${formatInr(totalPaise)} exceeds ${formatInr(threshold)}. Explicit high-value confirmation (high_value_confirmed=true) is required.`,
      400,
      { totalPaise, thresholdPaise: threshold }
    );
  }
}

export function sanitizeText(text: string): string {
  return sanitizeUntrustedText(text);
}
