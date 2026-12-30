import { env } from "./env.ts";
import { serve } from "./server.ts";

await serve(Number(env("PORT") || 8787));
