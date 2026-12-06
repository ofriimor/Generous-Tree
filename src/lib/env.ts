/**
 * Environment access. Secrets are read only on the server; nothing here is
 * exposed to the browser except NEXT_PUBLIC_* values.
 */
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "",
  // Supports both classic (anon / service_role) and new (publishable / secret) Supabase key names,
  // as provisioned by the Vercel Marketplace integration.
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "",
  demoMode: process.env.DEMO_MODE === "true" || (!process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NODE_ENV !== "production") || process.env.DEMO_MODE === "1",
  aiProvider: (process.env.AI_PROVIDER ?? "anthropic") as "anthropic" | "openai" | "none",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5",
  openaiKey: process.env.OPENAI_API_KEY ?? "",
  openaiModel: process.env.OPENAI_MODEL ?? "gpt-5-mini",
  aiMonthlyTokenBudget: Number(process.env.AI_MONTHLY_TOKEN_BUDGET ?? "400000"),
  twelveDataKey: process.env.TWELVE_DATA_API_KEY ?? "",
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "",
  ingestRateLimitPerHour: Number(process.env.INGEST_RATE_LIMIT_PER_HOUR ?? "60"),
};

export const isSupabaseConfigured = () => Boolean(env.supabaseUrl && env.supabaseAnonKey);
export const isDemo = () => env.demoMode || !isSupabaseConfigured();
export const aiConfigured = () =>
  (env.aiProvider === "anthropic" && Boolean(env.anthropicKey)) || (env.aiProvider === "openai" && Boolean(env.openaiKey));
