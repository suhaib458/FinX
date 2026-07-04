import dotenv from "dotenv";

dotenv.config();

export function requireEnv(name: string, allowBypass = false): string | undefined {
  const val = process.env[name];
  if (!val) {
    const isBypass = process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS === 'true' || process.env.FINX_DEMO_MODE === 'true';
    if (!allowBypass && !isBypass) {
      console.error(`[FATAL] Missing required environment variable: ${name}`);
      process.exit(1);
    }
  }
  return val;
}

// Validate core expected variables
requireEnv('PORT', true);
requireEnv('RP_ID', true);

export const PORT = Number(process.env.PORT || 3000);
export const RP_ID = process.env.RP_ID || "localhost";
export const isProd = process.env.NODE_ENV === 'production';
