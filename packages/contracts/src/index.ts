import { z } from 'zod';

export const DietSchema = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);
export type DietType = z.infer<typeof DietSchema>;

export const SpiceLevelSchema = z.enum(['mild', 'medium', 'spicy', 'extra_spicy']);
export type SpiceLevel = z.infer<typeof SpiceLevelSchema>;

export const OrderStatusSchema = z.enum([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string().min(1)).default([]),
  city: z.string().min(1).default('Bengaluru'),
  budget: z.coerce.number().int().positive().default(500),
});

export const SignupRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(100),
  address: z.string().min(2).max(300).optional(),
  city: z.string().min(2).max(60).default('Bengaluru'),
  diet: DietSchema.default('veg'),
  allergens: z.array(z.string()).default([]),
  defaultBudgetInr: z.coerce.number().int().positive().default(500),
  preferredCuisines: z.array(z.string()).default([]),
  preferredSpice: SpiceLevelSchema.optional(),
});

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const ProfileUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  address: z.string().min(2).max(300).optional(),
  city: z.string().min(2).max(60).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudgetInr: z.coerce.number().int().positive().optional(),
  preferredCuisines: z.array(z.string()).optional(),
  preferredSpice: SpiceLevelSchema.optional(),
});

// MCP Tool Input Schemas
export const SearchRestaurantsInputSchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  query: z.string().optional(),
  veg_only: z.boolean().optional(),
  jain_only: z.boolean().optional(),
  exclude_allergens: z.array(z.string()).optional(),
  spice_level: SpiceLevelSchema.optional(),
  max_price_inr: z.number().positive().optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.number().int().positive().optional(),
  open_only: z.boolean().optional().default(true),
  limit: z.number().int().min(1).max(30).optional().default(10),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().min(1),
  query: z.string().optional(),
  max_price_inr: z.number().positive().optional(),
  spice_level: SpiceLevelSchema.optional(),
  include_unsafe: z.boolean().optional().default(false),
});

export const AddToCartInputSchema = z.object({
  restaurant_id: z.string().min(1).optional(),
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  replace_cart: z.boolean().optional().default(false),
  extra_allergens: z.array(z.string()).optional(),
});

export const UpdateCartItemInputSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(20),
});

export const RemoveFromCartInputSchema = z.object({
  dish_id: z.string().min(1),
});

export const PreviewOrderInputSchema = z.object({
  high_value_acknowledged: z.boolean().optional().default(false),
  budget_limit_inr: z.number().positive().optional(),
});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().optional().default(false),
  idempotency_key: z.string().optional(),
});

export const TrackOrderInputSchema = z.object({
  order_id: z.string().optional(),
});

export const CancelOrderInputSchema = z.object({
  order_id: z.string().min(1),
  reason: z.string().optional(),
});

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  defaultBudgetPaise: number;
  preferredCuisines: string[];
  preferredSpice: SpiceLevel | null;
  isEval: boolean;
}
