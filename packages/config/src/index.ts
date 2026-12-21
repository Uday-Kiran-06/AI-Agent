import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().default('postgresql://twiggy:twiggy_dev_password@localhost:5432/twiggy_genie'),
  USE_PGLITE: z.string().optional(),
  PGLITE_DATA_DIR: z.string().default('./data/pglite'),
  JWT_SECRET: z.string().min(8).default('twiggy-genie-dev-jwt-secret-change-in-prod'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  AGENT_MAX_STEPS: z.coerce.number().int().positive().default(8),
  AGENT_TIMEOUT_MS: z.coerce.number().int().positive().default(25000),
  ORDER_SIM_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
  CONFIRMATION_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  HIGH_VALUE_THRESHOLD_PAISE: z.coerce.number().int().positive().default(200000),
  DELIVERY_FEE_PAISE: z.coerce.number().int().nonnegative().default(3500),
  FREE_DELIVERY_MIN_PAISE: z.coerce.number().int().nonnegative().default(50000),
  TAX_RATE_BPS: z.coerce.number().int().nonnegative().default(500),
  WEATHER_API_KEY: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cachedConfig) return cachedConfig;
  cachedConfig = envSchema.parse(process.env);
  return cachedConfig;
}

export function resetConfigCache() {
  cachedConfig = null;
}

export const SUPPORTED_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export const NON_CANCELLABLE_STAGES = ['OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as const;
