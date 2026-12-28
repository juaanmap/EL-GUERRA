import { defineConfig, loadEnv } from 'vite';

if (process.env.VITEST) process.env.TZ = 'Europe/Madrid';

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const missing = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'].filter((k) => !env[k]?.trim());
  // Sin ellas la app se publicaría en blanco
  if (command === 'build' && missing.length > 0) throw new Error(`Faltan variables: ${missing.join(', ')}`);

  return {
    base: '/EL-GUERRA/',
    test: {
      include: ['tests/**/*.test.js'],
      environment: 'happy-dom',
      env: { VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'x' },
    },
  };
});
