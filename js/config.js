// Madlog shares the Krarim Supabase project. The publishable key is public by design;
// the row level security rules in supabase/schema.sql guard the data.
export const config = {
  supabaseUrl: 'https://rdabjsryzearizqbafpu.supabase.co',
  supabaseAnonKey: 'sb_publishable_WUhWksp7U4qkCj6kh3yZUg_B6AED-Ee',
  // Same accounts as The Rimmens: "Christian" signs in as christian@rimmens.example.
  loginDomain: 'rimmens.example',
};
