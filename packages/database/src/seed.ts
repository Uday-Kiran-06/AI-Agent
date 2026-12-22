import fs from 'node:fs';
import path from 'node:path';
import argon2 from 'argon2';
import { getPrisma } from './client.js';
import { haversineDistanceKm, normalizeAllergens, rupeesToPaise } from '@twiggy/shared';

const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  area?: string;
  cuisine: string;
  rating: number;
  distance_km?: number;
  is_open?: boolean;
  isOpen?: boolean;
  open_hours?: string;
  description: string;
  lat?: number;
  lng?: number;
  locationLat?: number;
  locationLng?: number;
}

interface RawDish {
  id: string;
  restaurant_id?: string;
  restaurantId?: string;
  name: string;
  description: string;
  cuisine?: string;
  diet?: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  is_jain?: boolean;
  isVeg?: boolean;
  isJainFriendly?: boolean;
  isEggetarian?: boolean;
  spice_level?: 'mild' | 'medium' | 'spicy' | 'extra_spicy';
  spiceLevel?: 'mild' | 'medium' | 'spicy' | 'extra_spicy';
  allergens: string[];
  price: number;
  prep_time_min?: number;
  prepTime?: number;
  rating?: number;
  is_available?: boolean;
  allergen_verified?: boolean;
  meal_time?: string;
}

export interface SeedResult {
  source: 'official' | 'fixtures';
  restaurantsSeeded: number;
  dishesSeeded: number;
}

export async function seedDatabase(options?: { force?: boolean; rootDir?: string }): Promise<SeedResult> {
  const prisma = await getPrisma();
  const rootDir = options?.rootDir ?? path.resolve(process.cwd(), '../..');

  const existingCount = await prisma.restaurant.count();
  const dishCount = await prisma.menuItem.count();
  if (existingCount > 0 && dishCount > 0 && !options?.force) {
    return { source: 'fixtures', restaurantsSeeded: existingCount, dishesSeeded: dishCount };
  }

  if (options?.force) {
    await prisma.cartItem.deleteMany();
    await prisma.orderItem.deleteMany();
    await prisma.menuItemAllergen.deleteMany();
    await prisma.menuItem.deleteMany();
    await prisma.restaurant.deleteMany();
  }

  const officialDir = path.join(rootDir, 'data', 'official');
  const fixturesDir = path.join(rootDir, 'data', 'fixtures');

  const hasOfficial =
    fs.existsSync(path.join(officialDir, 'restaurants.json')) &&
    fs.existsSync(path.join(officialDir, 'dishes.json'));

  const dataDir = hasOfficial ? officialDir : fixturesDir;
  const source: 'official' | 'fixtures' = hasOfficial ? 'official' : 'fixtures';

  const restaurants: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf-8')
  );
  const dishes: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf-8')
  );

  // Bulk-insert allergens, restaurants, menu items, and allergen links for fast seeding
  const allergenNames = new Set<string>();
  for (const d of dishes) {
    for (const a of normalizeAllergens(d.allergens || [])) {
      allergenNames.add(a);
    }
  }
  await prisma.allergen.createMany({
    data: Array.from(allergenNames).map((name) => ({ name })),
    skipDuplicates: true,
  });
  const allAllergens = await prisma.allergen.findMany();
  const allergenMap = new Map(allAllergens.map((a) => [a.name, a.id]));

  const restMetaMap = new Map<string, { cuisine: string; rating: number }>();
  await prisma.restaurant.createMany({
    data: restaurants.map((r) => {
      restMetaMap.set(r.id, { cuisine: r.cuisine, rating: r.rating });
      const lat = r.locationLat ?? r.lat ?? null;
      const lng = r.locationLng ?? r.lng ?? null;
      const center = CITY_CENTERS[r.city];
      const computedDist =
        r.distance_km ??
        (lat !== null && lng !== null && center
          ? Math.min(12, Math.max(0.8, haversineDistanceKm(center.lat, center.lng, lat, lng)))
          : 3.5);
      const isOpen = r.isOpen ?? r.is_open ?? true;
      return {
        externalId: r.id,
        name: r.name,
        city: r.city,
        area: r.area ?? r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        distanceKm: computedDist,
        lat,
        lng,
        isOpen,
        openHours: r.open_hours ?? (isOpen ? '09:00 - 23:30' : 'Currently Closed'),
        description: r.description,
      };
    }),
    skipDuplicates: true,
  });
  const allRestaurants = await prisma.restaurant.findMany({ select: { id: true, externalId: true } });
  const restIdMap = new Map(allRestaurants.map((r) => [r.externalId, r.id]));

  const menuData = dishes
    .filter((d) => restIdMap.has(d.restaurantId ?? d.restaurant_id ?? ''))
    .map((d) => {
      const extRestId = d.restaurantId ?? d.restaurant_id ?? '';
      const rMeta = restMetaMap.get(extRestId);
      const isJain = d.isJainFriendly ?? d.is_jain ?? d.diet === 'jain';
      const diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg' =
        d.diet ??
        (isJain ? 'jain' : d.isVeg ? 'veg' : d.isEggetarian ? 'eggetarian' : 'nonveg');
      return {
        externalId: d.id,
        restaurantId: restIdMap.get(extRestId)!,
        name: d.name,
        description: d.description,
        cuisine: d.cuisine ?? rMeta?.cuisine ?? 'Indian',
        diet,
        isJain: Boolean(isJain),
        spiceLevel: d.spiceLevel ?? d.spice_level ?? 'medium',
        pricePaise: rupeesToPaise(d.price),
        prepTimeMin: d.prepTime ?? d.prep_time_min ?? 18,
        rating: d.rating ?? rMeta?.rating ?? 4.2,
        isAvailable: d.is_available ?? true,
        allergenVerified: d.allergen_verified ?? true,
        mealTime: d.meal_time ?? 'all_day',
      };
    });

  for (let i = 0; i < menuData.length; i += 500) {
    await prisma.menuItem.createMany({
      data: menuData.slice(i, i + 500),
      skipDuplicates: true,
    });
  }

  const allDishes = await prisma.menuItem.findMany({ select: { id: true, externalId: true } });
  const dishIdMap = new Map(allDishes.map((d) => [d.externalId, d.id]));

  const linkData: Array<{ menuItemId: string; allergenId: string }> = [];
  for (const d of dishes) {
    const mId = dishIdMap.get(d.id);
    if (!mId) continue;
    for (const aName of normalizeAllergens(d.allergens || [])) {
      const aId = allergenMap.get(aName);
      if (aId) linkData.push({ menuItemId: mId, allergenId: aId });
    }
  }
  for (let i = 0; i < linkData.length; i += 500) {
    await prisma.menuItemAllergen.createMany({
      data: linkData.slice(i, i + 500),
      skipDuplicates: true,
    });
  }

  // Seed 3 demo users with Argon2id password hashing
  const demoUsers = [
    {
      email: 'aarav@twiggy.in',
      name: 'Aarav Sharma',
      city: 'Bengaluru',
      address: '100 Feet Road, Indiranagar, Bengaluru',
      diet: 'veg' as const,
      allergens: ['peanuts'],
      budgetPaise: 50000,
    },
    {
      email: 'diya@twiggy.in',
      name: 'Diya Mehta',
      city: 'Mumbai',
      address: 'Pali Hill, Bandra West, Mumbai',
      diet: 'jain' as const,
      allergens: [],
      budgetPaise: 45000,
    },
    {
      email: 'kabir@twiggy.in',
      name: 'Kabir Reddy',
      city: 'Hyderabad',
      address: 'Road No. 36, Jubilee Hills, Hyderabad',
      diet: 'nonveg' as const,
      allergens: ['shellfish'],
      budgetPaise: 70000,
    },
  ];

  const passwordHash = await argon2.hash('password123', { type: argon2.argon2id });

  for (const u of demoUsers) {
    const existing = await prisma.user.findUnique({ where: { email: u.email } });
    if (!existing) {
      await prisma.user.create({
        data: {
          email: u.email,
          name: u.name,
          passwordHash,
          isEval: false,
          profile: {
            create: {
              city: u.city,
              diet: u.diet,
              allergens: u.allergens,
              defaultBudgetPaise: u.budgetPaise,
            },
          },
          addresses: {
            create: {
              label: 'Home',
              line1: u.address,
              city: u.city,
              isDefault: true,
            },
          },
        },
      });
    }
  }

  return {
    source,
    restaurantsSeeded: restaurants.length,
    dishesSeeded: dishes.length,
  };
}

const isDirect = process.argv[1]?.includes('seed');
if (isDirect) {
  const force = process.argv.includes('--force');
  seedDatabase({ force })
    .then((res) => {
      console.log('Seeded database:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
