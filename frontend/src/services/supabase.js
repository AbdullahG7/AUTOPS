import { createClient } from "@supabase/supabase-js";

// Keeps the login in this browser and refreshes the access token on its own.
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
