import crypto from 'node:crypto';
import { getConfig, NON_CANCELLABLE_STAGES } from '@twiggy/config';
import type {
  AuthenticatedUser,
  DietType,
  OrderStatus,
  SpiceLevel,
} from '@twiggy/contracts';
import { getPrisma } from '@twiggy/database';
import {
  calculateDeliveryEtaMinutes,
  calculatePricingPaise,
  findAllergenConflicts,
  formatInr,
  normalizeAllergens,
  paiseToRupees,
  rupeesToPaise,
} from '@twiggy/shared';
import {
  assertAllergenSafe,
  assertDietCompatible,
  assertHighValueConfirmed,
  assertRestaurantOpen,
  CommerceError,
  isDietCompatible,
  sanitizeText,
} from '../guardrails/guardrails.js';

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function computeCartSnapshotHash(
  items: Array<{ menuItemId: string; quantity: number; pricePaise: number }>
): string {
  const canonical = items
    .map((i) => `${i.menuItemId}:${i.quantity}:${i.pricePaise}`)
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

async function resolveMenuItem(dishIdOrExternalId: string) {
  const prisma = await getPrisma();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    dishIdOrExternalId
  );
  const item = await prisma.menuItem.findFirst({
    where: isUuid ? { id: dishIdOrExternalId } : { externalId: dishIdOrExternalId },
    include: {
      restaurant: true,
      allergens: { include: { allergen: true } },
    },
  });
  if (!item) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish "${dishIdOrExternalId}" not found.`, 404);
  }
  return item;
}

async function resolveRestaurant(restIdOrExternalId: string) {
  const prisma = await getPrisma();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    restIdOrExternalId
  );
  const rest = await prisma.restaurant.findFirst({
    where: isUuid ? { id: restIdOrExternalId } : { externalId: restIdOrExternalId },
  });
  if (!rest) {
    throw new CommerceError(
      'RESTAURANT_NOT_FOUND',
      `Restaurant "${restIdOrExternalId}" not found.`,
      404
    );
  }
  return rest;
}

export async function searchRestaurants(
  user: AuthenticatedUser,
  filters: {
    city?: string;
    cuisine?: string;
    query?: string;
    veg_only?: boolean;
    jain_only?: boolean;
    exclude_allergens?: string[];
    spice_level?: SpiceLevel;
    max_price_inr?: number;
    min_rating?: number;
    max_eta_minutes?: number;
    open_only?: boolean;
    limit?: number;
  } = {}
) {
  const prisma = await getPrisma();
  const city = filters.city || user.city;
  const openOnly = filters.open_only ?? true;
  const maxPricePaise =
    filters.max_price_inr !== undefined ? rupeesToPaise(filters.max_price_inr) : undefined;
  const effectiveAllergens = normalizeAllergens([
    ...user.allergens,
    ...(filters.exclude_allergens ?? []),
  ]);

  const restaurants = await prisma.restaurant.findMany({
    where: {
      city: { equals: city, mode: 'insensitive' },
      ...(openOnly ? { isOpen: true } : {}),
      ...(filters.min_rating !== undefined ? { rating: { gte: filters.min_rating } } : {}),
      ...(filters.cuisine
        ? { cuisine: { contains: filters.cuisine, mode: 'insensitive' } }
        : {}),
      ...(filters.query
        ? {
            OR: [
              { name: { contains: filters.query, mode: 'insensitive' } },
              { cuisine: { contains: filters.query, mode: 'insensitive' } },
              { area: { contains: filters.query, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: {
      menuItems: {
        where: { isAvailable: true },
        include: { allergens: { include: { allergen: true } } },
        orderBy: { pricePaise: 'asc' },
      },
    },
    orderBy: [{ rating: 'desc' }, { distanceKm: 'asc' }],
  });

  const results = [];
  for (const r of restaurants) {
    const safeDishes = r.menuItems
      .map((d) => {
        const dishAllergens = d.allergens.map((a) => a.allergen.name);
        const eta = calculateDeliveryEtaMinutes({
          prepTimeMin: d.prepTimeMin,
          distanceKm: r.distanceKm,
        });
        return {
          id: d.externalId,
          uuid: d.id,
          name: d.name,
          description: sanitizeText(d.description),
          cuisine: d.cuisine,
          diet: d.diet as DietType,
          isJain: d.isJain,
          spiceLevel: d.spiceLevel as SpiceLevel,
          allergens: dishAllergens,
          allergenVerified: d.allergenVerified,
          pricePaise: d.pricePaise,
          priceInr: paiseToRupees(d.pricePaise),
          prepTimeMin: d.prepTimeMin,
          deliveryEtaMin: eta.etaMinutes,
          rating: d.rating,
          mealTime: d.mealTime,
        };
      })
      .filter((d) => {
        if (!isDietCompatible(user.diet, d.diet, d.isJain)) return false;
        if (filters.veg_only && d.diet !== 'veg' && d.diet !== 'jain' && !d.isJain) return false;
        if (filters.jain_only && !d.isJain && d.diet !== 'jain') return false;
        const { conflicts, unknownRisk } = findAllergenConflicts({
          userAllergens: effectiveAllergens,
          dishAllergens: d.allergens,
          allergenVerified: d.allergenVerified,
        });
        if (conflicts.length > 0 || unknownRisk) return false;
        if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) return false;
        if (filters.spice_level && d.spiceLevel !== filters.spice_level) return false;
        if (
          filters.max_eta_minutes !== undefined &&
          (d.deliveryEtaMin === null || d.deliveryEtaMin > filters.max_eta_minutes)
        ) {
          return false;
        }
        return true;
      });

    if (safeDishes.length > 0) {
      const etas = safeDishes
        .map((d) => d.deliveryEtaMin)
        .filter((e): e is number => e !== null);
      results.push({
        id: r.externalId,
        uuid: r.id,
        name: r.name,
        city: r.city,
        area: r.area,
        cuisine: r.cuisine,
        rating: r.rating,
        distanceKm: r.distanceKm,
        isOpen: r.isOpen,
        openHours: r.openHours,
        description: sanitizeText(r.description),
        deliveryEtaMin: etas.length > 0 ? Math.min(...etas) : null,
        matchingDishes: safeDishes.slice(0, 6),
      });
    }
  }

  return results.slice(0, filters.limit ?? 10);
}

export async function getMenu(
  user: AuthenticatedUser,
  restaurantId: string,
  filters: {
    query?: string;
    max_price_inr?: number;
    spice_level?: SpiceLevel;
    include_unsafe?: boolean;
  } = {}
) {
  const prisma = await getPrisma();
  const r = await resolveRestaurant(restaurantId);
  const items = await prisma.menuItem.findMany({
    where: { restaurantId: r.id, isAvailable: true },
    include: { allergens: { include: { allergen: true } } },
    orderBy: { pricePaise: 'asc' },
  });

  const maxPricePaise =
    filters.max_price_inr !== undefined ? rupeesToPaise(filters.max_price_inr) : undefined;

  const dishes = items
    .map((d) => {
      const dishAllergens = d.allergens.map((a) => a.allergen.name);
      const dietOk = isDietCompatible(user.diet, d.diet as DietType, d.isJain);
      const { conflicts, unknownRisk } = findAllergenConflicts({
        userAllergens: user.allergens,
        dishAllergens,
        allergenVerified: d.allergenVerified,
      });
      const eta = calculateDeliveryEtaMinutes({
        prepTimeMin: d.prepTimeMin,
        distanceKm: r.distanceKm,
      });
      return {
        id: d.externalId,
        uuid: d.id,
        restaurantId: r.externalId,
        name: d.name,
        description: sanitizeText(d.description),
        cuisine: d.cuisine,
        diet: d.diet as DietType,
        isJain: d.isJain,
        spiceLevel: d.spiceLevel as SpiceLevel,
        allergens: dishAllergens,
        allergenVerified: d.allergenVerified,
        pricePaise: d.pricePaise,
        priceInr: paiseToRupees(d.pricePaise),
        prepTimeMin: d.prepTimeMin,
        deliveryEtaMin: eta.etaMinutes,
        rating: d.rating,
        mealTime: d.mealTime,
        dietCompatible: dietOk,
        allergenConflicts: conflicts,
        unknownAllergenRisk: unknownRisk,
        safeForUser: dietOk && conflicts.length === 0 && !unknownRisk,
      };
    })
    .filter((d) => {
      if (!filters.include_unsafe && !d.safeForUser) return false;
      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) return false;
      if (filters.spice_level && d.spiceLevel !== filters.spice_level) return false;
      if (filters.query && !d.name.toLowerCase().includes(filters.query.toLowerCase())) return false;
      return true;
    });

  return {
    restaurant: {
      id: r.externalId,
      uuid: r.id,
      name: r.name,
      city: r.city,
      area: r.area,
      cuisine: r.cuisine,
      rating: r.rating,
      distanceKm: r.distanceKm,
      isOpen: r.isOpen,
      openHours: r.openHours,
      description: sanitizeText(r.description),
    },
    dishes,
  };
}

export async function viewCart(user: AuthenticatedUser) {
  const prisma = await getPrisma();
  const cfg = getConfig();
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      restaurant: true,
      items: {
        include: {
          menuItem: {
            include: { allergens: { include: { allergen: true } } },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!cart || cart.items.length === 0) {
    return {
      cartId: cart?.id ?? null,
      revision: cart?.revision ?? 1,
      restaurantId: null,
      restaurantName: null,
      items: [],
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      taxPaise: 0,
      discountPaise: 0,
      totalPaise: 0,
      subtotalInr: 0,
      deliveryFeeInr: 0,
      taxInr: 0,
      totalInr: 0,
      etaMinutes: 0,
      exceedsUserBudget: false,
      exceedsHighValueThreshold: false,
      userBudgetInr: paiseToRupees(user.defaultBudgetPaise),
    };
  }

  const items = cart.items.map((ci) => ({
    id: ci.id,
    dishId: ci.menuItem.externalId,
    menuItemUuid: ci.menuItem.id,
    dishName: ci.menuItem.name,
    quantity: ci.quantity,
    pricePaise: ci.menuItem.pricePaise,
    priceInr: paiseToRupees(ci.menuItem.pricePaise),
    diet: ci.menuItem.diet as DietType,
    isJain: ci.menuItem.isJain,
    spiceLevel: ci.menuItem.spiceLevel as SpiceLevel,
    allergens: ci.menuItem.allergens.map((a) => a.allergen.name),
    prepTimeMin: ci.menuItem.prepTimeMin,
    addedBy: ci.addedBy,
  }));

  const pricing = calculatePricingPaise({
    items: items.map((i) => ({ pricePaise: i.pricePaise, quantity: i.quantity })),
    deliveryFeePaise: cfg.DELIVERY_FEE_PAISE,
    freeDeliveryMinPaise: cfg.FREE_DELIVERY_MIN_PAISE,
    taxRateBps: cfg.TAX_RATE_BPS,
  });

  const maxPrep = Math.max(...items.map((i) => i.prepTimeMin));
  const eta = calculateDeliveryEtaMinutes({
    prepTimeMin: maxPrep,
    distanceKm: cart.restaurant?.distanceKm ?? 3.5,
  });

  return {
    cartId: cart.id,
    revision: cart.revision,
    restaurantId: cart.restaurant?.externalId ?? null,
    restaurantName: cart.restaurant?.name ?? null,
    items,
    ...pricing,
    subtotalInr: paiseToRupees(pricing.subtotalPaise),
    deliveryFeeInr: paiseToRupees(pricing.deliveryFeePaise),
    taxInr: paiseToRupees(pricing.taxPaise),
    totalInr: paiseToRupees(pricing.totalPaise),
    etaMinutes: eta.etaMinutes ?? 25,
    exceedsUserBudget: pricing.totalPaise > user.defaultBudgetPaise,
    exceedsHighValueThreshold: pricing.totalPaise > cfg.HIGH_VALUE_THRESHOLD_PAISE,
    userBudgetInr: paiseToRupees(user.defaultBudgetPaise),
  };
}

export async function addToCart(
  user: AuthenticatedUser,
  input: {
    dish_id: string;
    quantity?: number;
    replace_cart?: boolean;
    extra_allergens?: string[];
    added_by?: string;
  }
) {
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be a positive integer between 1 and 20.');
  }

  const item = await resolveMenuItem(input.dish_id);
  if (!item.isAvailable) {
    throw new CommerceError('DISH_UNAVAILABLE', `"${item.name}" is currently unavailable.`);
  }

  // Deterministic guardrails in code
  assertRestaurantOpen(item.restaurant.name, item.restaurant.isOpen, item.restaurant.openHours);
  assertDietCompatible(user.diet, item.name, item.diet as DietType, item.isJain);

  const combinedAllergens = normalizeAllergens([
    ...user.allergens,
    ...(input.extra_allergens ?? []),
  ]);
  const dishAllergens = item.allergens.map((a) => a.allergen.name);
  assertAllergenSafe(combinedAllergens, item.name, dishAllergens, item.allergenVerified);

  const prisma = await getPrisma();

  await prisma.$transaction(async (tx) => {
    let cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });

    if (!cart) {
      cart = await tx.cart.create({
        data: { userId: user.id, restaurantId: item.restaurantId, revision: 1 },
        include: { items: true },
      });
    } else if (
      cart.items.length > 0 &&
      cart.restaurantId &&
      cart.restaurantId !== item.restaurantId
    ) {
      if (!input.replace_cart) {
        throw new CommerceError(
          'DIFFERENT_RESTAURANT',
          `Your cart already contains items from another restaurant. Pass replace_cart=true to switch to ${item.restaurant.name}.`
        );
      }
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    }

    const existing = await tx.cartItem.findUnique({
      where: { cartId_menuItemId: { cartId: cart.id, menuItemId: item.id } },
    });

    if (existing) {
      const nextQty = existing.quantity + quantity;
      if (nextQty > 20) {
        throw new CommerceError('INVALID_QUANTITY', 'Maximum quantity per item is 20.');
      }
      await tx.cartItem.update({
        where: { id: existing.id },
        data: { quantity: nextQty },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId: cart.id,
          menuItemId: item.id,
          quantity,
          addedBy: input.added_by ?? null,
        },
      });
    }

    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: item.restaurantId,
        revision: { increment: 1 },
      },
    });
  });

  return await viewCart(user);
}

export async function updateCartItem(
  user: AuthenticatedUser,
  dishId: string,
  quantity: number
) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be an integer between 0 and 20.');
  }

  const item = await resolveMenuItem(dishId);
  const prisma = await getPrisma();

  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({ where: { userId: user.id } });
    if (!cart) {
      throw new CommerceError('EMPTY_CART', 'Your cart is empty.');
    }

    const existing = await tx.cartItem.findUnique({
      where: { cartId_menuItemId: { cartId: cart.id, menuItemId: item.id } },
    });
    if (!existing) {
      throw new CommerceError('ITEM_NOT_IN_CART', `"${item.name}" is not in your cart.`, 404);
    }

    if (quantity === 0) {
      await tx.cartItem.delete({ where: { id: existing.id } });
    } else {
      await tx.cartItem.update({ where: { id: existing.id }, data: { quantity } });
    }

    const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: {
        restaurantId: remaining === 0 ? null : cart.restaurantId,
        revision: { increment: 1 },
      },
    });
  });

  return await viewCart(user);
}

export async function clearCart(user: AuthenticatedUser) {
  const prisma = await getPrisma();
  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({ where: { userId: user.id } });
    if (cart) {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      await tx.cart.update({
        where: { id: cart.id },
        data: { restaurantId: null, revision: { increment: 1 } },
      });
    }
  });
  return await viewCart(user);
}

export async function previewOrder(
  user: AuthenticatedUser,
  options: { highValueAcknowledged?: boolean; budgetLimitInr?: number } = {}
) {
  const cart = await viewCart(user);
  if (!cart.cartId || cart.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add items before previewing.');
  }

  const prisma = await getPrisma();
  const rest = await resolveRestaurant(cart.restaurantId!);
  assertRestaurantOpen(rest.name, rest.isOpen, rest.openHours);

  // Revalidate diet & allergens for every cart item
  for (const it of cart.items) {
    assertDietCompatible(user.diet, it.dishName, it.diet, it.isJain);
    assertAllergenSafe(user.allergens, it.dishName, it.allergens, true);
  }

  const effectiveBudgetPaise =
    options.budgetLimitInr !== undefined
      ? rupeesToPaise(options.budgetLimitInr)
      : user.defaultBudgetPaise;

  const cfg = getConfig();
  const rawConfirmationId = `conf_${crypto.randomBytes(18).toString('hex')}`;
  const tokenHash = hashToken(rawConfirmationId);
  const snapshotHash = computeCartSnapshotHash(
    cart.items.map((i) => ({
      menuItemId: i.menuItemUuid,
      quantity: i.quantity,
      pricePaise: i.pricePaise,
    }))
  );
  const expiresAt = new Date(Date.now() + cfg.CONFIRMATION_TTL_SECONDS * 1000);
  const requiresHighValueAck = cart.totalPaise > cfg.HIGH_VALUE_THRESHOLD_PAISE;

  await prisma.orderConfirmation.create({
    data: {
      tokenHash,
      userId: user.id,
      cartId: cart.cartId,
      cartRevision: cart.revision,
      cartSnapshotHash: snapshotHash,
      totalPaise: cart.totalPaise,
      addressSnapshot: `${user.address}, ${user.city}`,
      requiresHighValueAck,
      highValueAcknowledged: Boolean(options.highValueAcknowledged),
      expiresAt,
      consumed: false,
    },
  });

  const budgetWarning =
    cart.totalPaise > effectiveBudgetPaise
      ? `Total ${formatInr(cart.totalPaise)} (including delivery & taxes) exceeds budget limit ${formatInr(effectiveBudgetPaise)}.`
      : null;

  const highValueWarning =
    requiresHighValueAck && !options.highValueAcknowledged
      ? `Order total ${formatInr(cart.totalPaise)} exceeds ${formatInr(cfg.HIGH_VALUE_THRESHOLD_PAISE)}. Explicit user confirmation is required before calling place_order.`
      : null;

  return {
    confirmation_id: rawConfirmationId,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: cfg.CONFIRMATION_TTL_SECONDS,
    cart_revision: cart.revision,
    restaurant: { id: cart.restaurantId, name: cart.restaurantName },
    items: cart.items,
    subtotal_inr: cart.subtotalInr,
    delivery_fee_inr: cart.deliveryFeeInr,
    tax_inr: cart.taxInr,
    total_inr: cart.totalInr,
    total_paise: cart.totalPaise,
    delivery_address: `${user.address}, ${user.city}`,
    eta_minutes: cart.etaMinutes,
    budget_warning: budgetWarning,
    requires_high_value_confirmation: requiresHighValueAck && !options.highValueAcknowledged,
    high_value_warning: highValueWarning,
    is_simulated: true,
  };
}

export async function placeOrder(
  user: AuthenticatedUser,
  input: {
    confirmation_id: string;
    high_value_confirmed?: boolean;
    idempotency_key?: string;
  }
) {
  if (!input.confirmation_id) {
    throw new CommerceError(
      'CONFIRMATION_REQUIRED',
      'place_order requires a valid confirmation_id generated by preview_order.'
    );
  }

  const prisma = await getPrisma();
  const cfg = getConfig();

  // Safe idempotent retry
  if (input.idempotency_key) {
    const existing = await prisma.order.findFirst({
      where: { idempotencyKey: input.idempotency_key, userId: user.id },
      include: { items: true, statusEvents: { orderBy: { createdAt: 'asc' } } },
    });
    if (existing) {
      return formatOrderResponse(existing);
    }
  }

  const tokenHash = hashToken(input.confirmation_id);
  const conf = await prisma.orderConfirmation.findUnique({ where: { tokenHash } });

  if (!conf || conf.userId !== user.id) {
    throw new CommerceError(
      'INVALID_CONFIRMATION_ID',
      'Invalid confirmation_id or it does not belong to the authenticated user.'
    );
  }
  if (conf.consumed) {
    throw new CommerceError('CONFIRMATION_USED', 'This confirmation_id has already been consumed.');
  }
  if (Date.now() > conf.expiresAt.getTime()) {
    throw new CommerceError(
      'CONFIRMATION_EXPIRED',
      'This confirmation_id has expired. Call preview_order again.'
    );
  }

  const cart = await viewCart(user);
  if (!cart.cartId || cart.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Cannot place an order with an empty cart.');
  }
  if (cart.revision !== conf.cartRevision) {
    throw new CommerceError(
      'STALE_CONFIRMATION',
      'Cart was modified after preview_order. Please call preview_order again.'
    );
  }

  const currentSnapshot = computeCartSnapshotHash(
    cart.items.map((i) => ({
      menuItemId: i.menuItemUuid,
      quantity: i.quantity,
      pricePaise: i.pricePaise,
    }))
  );
  if (currentSnapshot !== conf.cartSnapshotHash || cart.totalPaise !== conf.totalPaise) {
    throw new CommerceError(
      'STALE_CONFIRMATION',
      'Cart contents or total changed after preview_order. Please call preview_order again.'
    );
  }

  const rest = await resolveRestaurant(cart.restaurantId!);
  assertRestaurantOpen(rest.name, rest.isOpen, rest.openHours);

  for (const it of cart.items) {
    assertDietCompatible(user.diet, it.dishName, it.diet, it.isJain);
    assertAllergenSafe(user.allergens, it.dishName, it.allergens, true);
  }

  assertHighValueConfirmed(
    cart.totalPaise,
    Boolean(input.high_value_confirmed || conf.highValueAcknowledged)
  );

  const orderNumber = `TWG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const nextTransitionAt = new Date(Date.now() + cfg.ORDER_SIM_INTERVAL_MS);

  const createdOrder = await prisma.$transaction(async (tx) => {
    // Optimistic concurrency lock on confirmation token
    const updatedConf = await tx.orderConfirmation.updateMany({
      where: { id: conf.id, consumed: false },
      data: { consumed: true },
    });
    if (updatedConf.count === 0) {
      throw new CommerceError('CONFIRMATION_USED', 'Confirmation token already consumed.');
    }

    const order = await tx.order.create({
      data: {
        orderNumber,
        userId: user.id,
        restaurantId: rest.id,
        restaurantName: rest.name,
        idempotencyKey: input.idempotency_key ?? null,
        subtotalPaise: cart.subtotalPaise,
        deliveryFeePaise: cart.deliveryFeePaise,
        taxPaise: cart.taxPaise,
        discountPaise: cart.discountPaise,
        totalPaise: cart.totalPaise,
        status: 'PLACED',
        etaMinutes: cart.etaMinutes,
        nextTransitionAt,
        deliveryAddress: conf.addressSnapshot,
        city: user.city,
        isSimulated: true,
        items: {
          create: cart.items.map((i) => ({
            menuItemId: i.menuItemUuid,
            dishName: i.dishName,
            pricePaise: i.pricePaise,
            quantity: i.quantity,
          })),
        },
        statusEvents: {
          create: {
            status: 'PLACED',
            note: 'Simulated order placed via Twiggy Genie',
          },
        },
      },
      include: { items: true, statusEvents: { orderBy: { createdAt: 'asc' } } },
    });

    await tx.cartItem.deleteMany({ where: { cartId: cart.cartId! } });
    await tx.cart.update({
      where: { id: cart.cartId! },
      data: { restaurantId: null, revision: { increment: 1 } },
    });

    // Update persistent preference memory
    await tx.userPreference.upsert({
      where: { userId_key_value: { userId: user.id, key: 'restaurant', value: rest.name } },
      update: { weight: { increment: 1 } },
      create: { userId: user.id, key: 'restaurant', value: rest.name, weight: 1 },
    });
    for (const it of cart.items) {
      await tx.userPreference.upsert({
        where: { userId_key_value: { userId: user.id, key: 'dish', value: it.dishName } },
        update: { weight: { increment: it.quantity } },
        create: { userId: user.id, key: 'dish', value: it.dishName, weight: it.quantity },
      });
    }

    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: 'ORDER_PLACED',
        resource: order.id,
        metaJson: { orderNumber, totalPaise: cart.totalPaise },
      },
    });

    return order;
  });

  return formatOrderResponse(createdOrder);
}

export async function trackOrder(user: AuthenticatedUser, orderId?: string) {
  const prisma = await getPrisma();
  if (orderId) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
    const order = await prisma.order.findFirst({
      where: isUuid ? { id: orderId } : { orderNumber: orderId },
      include: { items: true, statusEvents: { orderBy: { createdAt: 'asc' } } },
    });
    if (!order || order.userId !== user.id) {
      throw new CommerceError('ORDER_NOT_FOUND', `Order "${orderId}" not found.`, 404);
    }
    return formatOrderResponse(order);
  }

  const orders = await prisma.order.findMany({
    where: { userId: user.id },
    include: { items: true, statusEvents: { orderBy: { createdAt: 'asc' } } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return orders.map(formatOrderResponse);
}

export async function cancelOrder(user: AuthenticatedUser, orderId: string, reason?: string) {
  const prisma = await getPrisma();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId);
  const order = await prisma.order.findFirst({
    where: isUuid ? { id: orderId } : { orderNumber: orderId },
  });
  if (!order || order.userId !== user.id) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order "${orderId}" not found.`, 404);
  }

  if ((NON_CANCELLABLE_STAGES as readonly string[]).includes(order.status)) {
    throw new CommerceError(
      'CANNOT_CANCEL',
      `Order ${order.orderNumber} cannot be cancelled because it is already ${order.status}.`
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.order.update({
      where: { id: order.id },
      data: { status: 'CANCELLED', etaMinutes: 0, nextTransitionAt: null },
      include: { items: true, statusEvents: { orderBy: { createdAt: 'asc' } } },
    });
    await tx.orderStatusEvent.create({
      data: {
        orderId: order.id,
        status: 'CANCELLED',
        note: reason ?? 'Cancelled by user',
      },
    });
    await tx.auditLog.create({
      data: { userId: user.id, action: 'ORDER_CANCELLED', resource: order.id },
    });
    return res;
  });

  return formatOrderResponse(updated);
}

export async function getUserPreferences(user: AuthenticatedUser) {
  const prisma = await getPrisma();
  const prefs = await prisma.userPreference.findMany({
    where: { userId: user.id },
    orderBy: { weight: 'desc' },
    take: 10,
  });
  return {
    diet: user.diet,
    allergens: user.allergens,
    defaultBudgetInr: paiseToRupees(user.defaultBudgetPaise),
    preferredCuisines: user.preferredCuisines,
    preferredSpice: user.preferredSpice,
    learnedPreferences: prefs.map((p) => ({ key: p.key, value: p.value, weight: p.weight })),
  };
}

export async function toggleFavorite(user: AuthenticatedUser, restaurantId: string) {
  const prisma = await getPrisma();
  const rest = await resolveRestaurant(restaurantId);
  const existing = await prisma.favorite.findUnique({
    where: { userId_restaurantId: { userId: user.id, restaurantId: rest.id } },
  });
  if (existing) {
    await prisma.favorite.delete({ where: { id: existing.id } });
    return { favorited: false, restaurantId: rest.externalId };
  }
  await prisma.favorite.create({ data: { userId: user.id, restaurantId: rest.id } });
  return { favorited: true, restaurantId: rest.externalId };
}

export async function listFavorites(user: AuthenticatedUser) {
  const prisma = await getPrisma();
  const favs = await prisma.favorite.findMany({
    where: { userId: user.id },
    include: { restaurant: true },
  });
  return favs.map((f) => ({
    id: f.restaurant.externalId,
    name: f.restaurant.name,
    city: f.restaurant.city,
    area: f.restaurant.area,
    cuisine: f.restaurant.cuisine,
    rating: f.restaurant.rating,
    isOpen: f.restaurant.isOpen,
  }));
}

function formatOrderResponse(order: {
  id: string;
  orderNumber: string;
  restaurantName: string;
  subtotalPaise: number;
  deliveryFeePaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
  status: string;
  etaMinutes: number;
  deliveryAddress: string;
  city: string;
  isSimulated: boolean;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{ dishName: string; pricePaise: number; quantity: number }>;
  statusEvents: Array<{ status: string; note: string | null; createdAt: Date }>;
}) {
  return {
    id: order.id,
    order_number: order.orderNumber,
    restaurant_name: order.restaurantName,
    items: order.items.map((i) => ({
      dish_name: i.dishName,
      price_inr: paiseToRupees(i.pricePaise),
      quantity: i.quantity,
    })),
    subtotal_inr: paiseToRupees(order.subtotalPaise),
    delivery_fee_inr: paiseToRupees(order.deliveryFeePaise),
    tax_inr: paiseToRupees(order.taxPaise),
    total_inr: paiseToRupees(order.totalPaise),
    total_paise: order.totalPaise,
    status: order.status as OrderStatus,
    eta_minutes: order.etaMinutes,
    delivery_address: order.deliveryAddress,
    city: order.city,
    is_simulated: order.isSimulated,
    cancellable: !(NON_CANCELLABLE_STAGES as readonly string[]).includes(order.status),
    status_history: order.statusEvents.map((e) => ({
      status: e.status,
      note: e.note,
      timestamp: e.createdAt.toISOString(),
    })),
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
  };
}
