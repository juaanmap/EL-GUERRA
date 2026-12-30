// scripts/vigia-app.mjs — ¿Responden la app, la base de datos y el asistente? Si no, abre una incidencia en GitHub:
// así llega un solo correo al caerse y otro al volver, y no uno cada media hora. El texto es público: sin datos de nadie.
import { pathToFileURL } from 'node:url';

export const TITLE = 'La app no responde';
const WAIT_MS = 20_000;

/** Qué se mira. `ok` recibe el código de respuesta y el texto. */
export const getChecks = ({ app, supabase, key }) => [
  { name: 'La página de la app no abre', url: app, ok: (status, text) => status === 200 && text.includes('id="auth-screen"') },
  // Sin sesión la base de datos contesta que no: eso es que está viva y cerrada
  { name: 'La base de datos no responde', url: `${supabase}/rest/v1/reservas?select=id&limit=1`, headers: { apikey: key }, ok: (status) => status < 500 },
  { name: 'No se puede entrar con correo y contraseña', url: `${supabase}/auth/v1/health`, headers: { apikey: key }, ok: (status) => status === 200 },
  { name: 'El asistente de WhatsApp no responde', url: `${supabase}/functions/v1/whatsapp`, ok: (status) => status === 403 },
];

async function passes({ url, headers, ok }) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000), cache: 'no-store' });
    return ok(res.status, await res.text());
  } catch {
    return false;
  }
}

/** Lo que falla tres veces seguidas: un tropiezo suelto no cuenta. */
export async function findFailures(checks, wait = WAIT_MS) {
  let failing = checks;
  for (let i = 0; i < 3 && failing.length > 0; i++) {
    if (i > 0) await new Promise((done) => setTimeout(done, wait));
    const results = await Promise.all(failing.map(passes));
    failing = failing.filter((_, n) => !results[n]);
  }
  return failing.map((c) => c.name);
}

/** Abre la incidencia al caerse y la cierra al volver. */
export async function report(failures, github) {
  const open = (await github('GET', 'issues?state=open&labels=vigia&per_page=100')).find((i) => i.title === TITLE);
  if (failures.length > 0 && !open) {
    await github('POST', 'issues', {
      title: TITLE, labels: ['vigia'],
      body: `${failures.map((f) => `- ${f}`).join('\n')}\n\nSe ha probado tres veces. Cuando vuelva a funcionar, esto se cierra solo.`,
    });
    return 'abierta';
  }
  if (failures.length === 0 && open) {
    await github('POST', `issues/${open.number}/comments`, { body: 'Vuelve a funcionar todo.' });
    await github('PATCH', `issues/${open.number}`, { state: 'closed' });
    return 'cerrada';
  }
  return 'sin cambios';
}

async function main() {
  const { APP_URL, SUPABASE_URL, SUPABASE_ANON_KEY, GITHUB_TOKEN, GITHUB_REPOSITORY, PROBAR } = process.env;
  const github = async (method, path, body) => {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/${path}`, {
      method, headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' }, body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`GitHub contesta ${res.status}`);
    return res.json();
  };
  const failures = PROBAR === 'true'
    ? ['Es una prueba: no pasa nada']
    : await findFailures(getChecks({ app: APP_URL, supabase: SUPABASE_URL.replace(/\/+$/, ''), key: SUPABASE_ANON_KEY }));
  console.log(failures.length ? failures.join('\n') : 'Todo responde');
  console.log('Incidencia:', await report(failures, github));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
