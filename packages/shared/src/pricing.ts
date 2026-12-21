export interface PricingInput {
  items: Array<{ pricePaise: number; quantity: number }>;
  deliveryFeePaise?: number;
  freeDeliveryMinPaise?: number;
  taxRateBps?: number; // 500 = 5%
  discountPaise?: number;
}

export interface PricingOutput {
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
}

/**
 * Deterministic integer-paise pricing calculation.
 * Never uses floating point for final totals.
 */
export function calculatePricingPaise(input: PricingInput): PricingOutput {
  const deliveryFeeBase = input.deliveryFeePaise ?? 3500;
  const freeMin = input.freeDeliveryMinPaise ?? 50000;
  const taxRateBps = input.taxRateBps ?? 500;
  const discountPaise = Math.max(0, Math.round(input.discountPaise ?? 0));

  const subtotalPaise = input.items.reduce(
    (sum, it) => sum + Math.round(it.pricePaise) * Math.round(it.quantity),
    0
  );

  if (subtotalPaise === 0) {
    return {
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      taxPaise: 0,
      discountPaise: 0,
      totalPaise: 0,
    };
  }

  const deliveryFeePaise = subtotalPaise >= freeMin ? 0 : deliveryFeeBase;
  const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  const taxPaise = Math.round((taxablePaise * taxRateBps) / 10000);
  const totalPaise = Math.max(0, taxablePaise + deliveryFeePaise + taxPaise);

  return {
    subtotalPaise,
    deliveryFeePaise,
    taxPaise,
    discountPaise,
    totalPaise,
  };
}

export function paiseToRupees(paise: number): number {
  return Number((paise / 100).toFixed(2));
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}
