// src/modules/direccion/examen.js — Compara Gemini y GPT-6 Luna con los mismos mensajes inventados (Dirección > WhatsApp)
import { askWhatsApp } from './wa.js';
import { showToast, escapeHTML } from '../../utils/dom.js';
import { EXAM_AIS, getExamCases, gradeExam } from '../../utils/aiExam.js';

const AT_ONCE = 2; // por cada IA, para no pasarse del límite por minuto
const RETRY_MS = 15_000;
const byId = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const seconds = (ms) => `${(ms / 1000).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
const euros = (n) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

let running = null;
let summary = '';

async function askOne(ai, test, run) {
  const body = { accion: 'examen', ia: ai.id, texto: test.texto, memoria: test.memoria, reservas: test.reservas, temas: test.temas };
  let answer = await askWhatsApp(body);
  // El límite por minuto se pasa esperando; sin saldo o sin clave, no
  for (let i = 0; i < 3 && /límite de uso/.test(answer.fallo || '') && !run.stopped; i++) {
    await sleep(RETRY_MS);
    answer = await askWhatsApp(body);
  }
  if (!answer.leido && !answer.fallo) throw new Error('Falta el mensaje'); // la función antigua lo toma por una charla
  return answer;
}

async function start() {
  if (running) { running.stopped = true; return; }
  const run = { stopped: false, done: 0 };
  running = run;
  const cases = getExamCases();
  const total = cases.length * EXAM_AIS.length;
  const answers = EXAM_AIS.map(() => []);
  const button = byId('exam-start');
  const status = byId('exam-status');
  button.textContent = 'Parar';
  byId('exam-result').innerHTML = '';
  byId('exam-copy').classList.add('hidden');
  status.textContent = `0 de ${total}`;
  let problem = '';

  await Promise.all(EXAM_AIS.map(async (ai, a) => {
    let next = 0;
    const work = async () => {
      while (next < cases.length && !run.stopped) {
        const i = next++;
        try {
          answers[a][i] = await askOne(ai, cases[i], run);
        } catch (err) {
          problem = err.message === 'Falta el mensaje' ? 'Falta actualizar la función "whatsapp" en Supabase' : err.message;
          run.stopped = true;
          return;
        }
        // Sin clave o sin saldo van a fallar todos: no se insiste
        if (/OPENAI_API_KEY|saldo|error 402/.test(answers[a][i].fallo || '')) next = cases.length;
        run.done++;
        status.textContent = `${run.done} de ${total}`;
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
  }));

  running = null;
  button.textContent = 'Repetir la prueba';
  status.textContent = problem || (run.stopped ? 'Parada a medias' : '');
  const grades = EXAM_AIS.map((ai, a) => ({ ai, ...gradeExam(cases, answers[a], ai.price) }));
  if (grades.some((g) => g.answered || g.failed)) render(grades, cases.length);
}

const wrongText = ({ test, answer, mistakes }) => mistakes.map((key) => {
  const got = answer.leido[key];
  const wanted = test.espera[key];
  const said = got && String(got) ? got : 'nada';
  const right = wanted instanceof RegExp ? wanted.source : [wanted].flat().join(' o ');
  return `${key}: ${said}${key in test.espera ? ` (era ${right || 'nada'})` : ' (se lo inventa)'}`;
}).join(' · ');

function render(grades, total) {
  byId('exam-result').innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${grades.map((g) => `
      <div class="rounded-xl border border-[var(--eg-border)] p-3 min-w-0">
        <p class="font-semibold text-sm text-[var(--eg-ink)]">${escapeHTML(g.ai.name)}</p>
        ${g.answered ? `
          <p class="font-display text-2xl font-semibold text-[var(--eg-ink)] tabular-nums">${g.right} de ${g.answered}</p>
          <p class="text-sm text-[var(--eg-ink-soft)]">mensajes bien entendidos</p>
          <p class="text-sm text-[var(--eg-ink)] tabular-nums mt-2">Tarda ${seconds(g.typical)}; las lentas, ${seconds(g.slow)}</p>
          <p class="text-sm text-[var(--eg-ink)] tabular-nums">1.000 mensajes: unos ${euros(g.eurosPer1000)}</p>` : ''}
        ${g.failed ? `<p class="text-sm font-semibold text-[var(--eg-accent)] mt-2 break-words">Sin contestar ${g.failed}: ${escapeHTML(g.why)}</p>` : ''}
      </div>`).join('')}
    </div>
    ${grades.filter((g) => g.wrong.length).map((g) => `
      <details class="mt-3 rounded-xl border border-[var(--eg-border)]">
        <summary class="px-3 min-h-[44px] flex items-center cursor-pointer select-none text-sm font-semibold text-[var(--eg-ink)]">En qué falla ${escapeHTML(g.ai.name)} (${g.wrong.length})</summary>
        <ul class="px-3 pb-3 space-y-2">${g.wrong.map((w) => `
          <li class="text-sm break-words"><span class="text-[var(--eg-ink)]">«${escapeHTML(w.test.texto)}»</span>
            <span class="block text-xs text-[var(--eg-ink-soft)]">${escapeHTML(wrongText(w))}</span></li>`).join('')}
        </ul>
      </details>`).join('')}`;
  summary = grades.map((g) => [
    `${g.ai.name}: ${g.right} bien de ${g.answered} (${total} mensajes). Tarda ${seconds(g.typical)}, las lentas ${seconds(g.slow)}. 1.000 mensajes: ${euros(g.eurosPer1000)}.${g.failed ? ` Sin contestar ${g.failed}: ${g.why}` : ''}`,
    ...g.wrong.map((w) => `- "${w.test.texto}" -> ${wrongText(w)}`),
  ].join('\n')).join('\n\n');
  byId('exam-copy').classList.remove('hidden');
}

export function initExamen() {
  byId('exam-start')?.addEventListener('click', start);
  byId('exam-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(summary);
      showToast('Resultado copiado', 'success');
    } catch {
      showToast('No se ha podido copiar', 'error');
    }
  });
  document.addEventListener('session:closed', () => { if (running) running.stopped = true; });
}
