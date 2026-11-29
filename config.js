/* ============================================================
   Meshkat's Gaming World — backend configuration

   Paste your two values here, then redeploy.

   Where to find them:
     Supabase dashboard → your project → Project Settings → API
       • Project URL        → url
       • Project API keys → anon / public → anonKey

   The anon key is designed to be public. It is safe to ship in a
   browser: every table is protected by row-level security, so a
   visitor can only read/write their own rows.
   NEVER put the "service_role" key here — that one bypasses RLS.
   ============================================================ */
window.MESH_SUPABASE = {
  url: "https://jqqfjfhmrvozvnyzstzq.supabase.co",
  anonKey: "sb_publishable_bR2FiLTNgiyy-O_UAKoBQg_z15LQ83L"
};

/* PRO checkout. This URL is live as soon as the stripe-checkout edge
   function is deployed to your Supabase project. */
window.MESH_BILLING = {
  checkoutUrl: "https://jqqfjfhmrvozvnyzstzq.supabase.co/functions/v1/stripe-checkout"
};
