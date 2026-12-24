export interface Env {
  GITHUB_TOKEN: string;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  GITHUB_LABEL?: string;
  ALLOWED_ORIGINS?: string;
  TURNSTILE_SECRET?: string;
}

interface ClueInput {
  name?: unknown;
  relationship?: unknown;
  subject?: unknown;
  clue?: unknown;
  source?: unknown;
  pagePath?: unknown;
  website?: unknown;
  turnstileToken?: unknown;
}

const MAX_BODY_BYTES = 16 * 1024;
const COOLDOWN_MS = 15_000;
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 6;

const ipBuckets = new Map<string, { lastAt: number; hits: number[] }>();

function parseAllowedOrigins(raw?: string): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/$/, ''))
      .filter(Boolean)
  );
}

function corsHeaders(origin: string | null, allowed: Set<string>): Headers {
  const headers = new Headers({
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  });
  if (origin && allowed.has(origin.replace(/\/$/, ''))) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  return headers;
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  cors: Headers
): Response {
  const headers = new Headers(cors);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(JSON.stringify(body), { status, headers });
}

function sanitizeLine(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeMultiline(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function escapeInlineMarkdown(value: string): string {
  return value.replace(/([\\`*_{}\[\]<>#])/g, '\\$1');
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const bucket = ipBuckets.get(ip) ?? { lastAt: 0, hits: [] };

  // Prune old timestamps outside window
  bucket.hits = bucket.hits.filter((ts) => now - ts < WINDOW_MS);

  if (bucket.lastAt && now - bucket.lastAt < COOLDOWN_MS) {
    return { allowed: false, retryAfter: Math.ceil((COOLDOWN_MS - (now - bucket.lastAt)) / 1000) };
  }

  if (bucket.hits.length >= MAX_PER_WINDOW) {
    const oldest = bucket.hits[0];
    return { allowed: false, retryAfter: Math.ceil((WINDOW_MS - (now - oldest)) / 1000) };
  }

  bucket.lastAt = now;
  bucket.hits.push(now);
  ipBuckets.set(ip, bucket);

  // Keep memory bounded in long-lived isolates
  if (ipBuckets.size > 1000) {
    for (const [key, val] of ipBuckets) {
      if (now - val.lastAt > WINDOW_MS) ipBuckets.delete(key);
    }
  }

  return { allowed: true };
}

async function verifyTurnstile(secret: string, token: string, ip: string): Promise<boolean> {
  if (!token) return false;
  const form = new URLSearchParams({
    secret,
    response: token,
    remoteip: ip,
  });

  const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });

  if (!resp.ok) return false;
  const data = (await resp.json().catch(() => null)) as { success?: boolean } | null;
  return Boolean(data?.success);
}

function buildIssueBody(fields: {
  subject: string;
  name: string;
  relationship: string;
  source: string;
  pagePath: string;
  clue: string;
}): string {
  const safeClue = fields.clue.replace(/```/g, "'''");

  return [
    '## Pista enviada pelo Arquivo da Família',
    '',
    `- **Sobre:** ${escapeInlineMarkdown(fields.subject)}`,
    `- **Enviado por:** ${escapeInlineMarkdown(fields.name)}`,
    `- **Parentesco:** ${fields.relationship ? escapeInlineMarkdown(fields.relationship) : 'Não informado'}`,
    `- **Fonte / Referência:** ${fields.source ? escapeInlineMarkdown(fields.source) : 'Não informada'}`,
    `- **Origem no site:** \`${fields.pagePath || '/'}\``,
    '',
    '### Pista',
    '',
    safeClue,
    '',
    '---',
    '',
    '### Checklist de revisão (antes de atualizar `vault/`)',
    '',
    '- [ ] Confirmar que não há CPF, endereço, telefone ou data exata de pessoa viva',
    '- [ ] Cruzar a pista com fontes existentes (`vault/sources.json` e `vault/Research_Log.md`)',
    '- [ ] Registrar nível de confiança adequado (`provado`, `provavel` ou `possivel`)',
    '- [ ] Atualizar `vault/people/` ou `vault/unresolved.json` e rodar `npm run privacy-check`',
  ].join('\n');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
    const cors = corsHeaders(origin, allowedOrigins);

    if (request.method === 'OPTIONS') {
      if (origin && !allowedOrigins.has(origin.replace(/\/$/, ''))) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse(200, { ok: true, service: 'arquivo-familia-clues' }, cors);
    }

    if (request.method !== 'POST' || (url.pathname !== '/' && url.pathname !== '/submit')) {
      return jsonResponse(404, { ok: false, error: 'Rota não encontrada.' }, cors);
    }

    if (origin && allowedOrigins.size > 0 && !allowedOrigins.has(origin.replace(/\/$/, ''))) {
      return jsonResponse(403, { ok: false, error: 'Origem não autorizada.' }, cors);
    }

    const contentType = request.headers.get('Content-Type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return jsonResponse(415, { ok: false, error: 'Formato inválido. Use JSON.' }, cors);
    }

    const declaredLength = Number(request.headers.get('Content-Length') || '0');
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return jsonResponse(413, { ok: false, error: 'Envio muito grande (limite de 16 KB).' }, cors);
    }

    const rawText = await request.text();
    if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
      return jsonResponse(413, { ok: false, error: 'Envio muito grande (limite de 16 KB).' }, cors);
    }

    let body: ClueInput;
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonResponse(400, { ok: false, error: 'JSON inválido.' }, cors);
      }
      body = parsed as ClueInput;
    } catch {
      return jsonResponse(400, { ok: false, error: 'JSON inválido.' }, cors);
    }

    // Silent honeypot filter for bots
    const website = sanitizeLine(body.website, 200);
    if (website.length > 0) {
      return jsonResponse(200, { ok: true, reference: 'received' }, cors);
    }

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      const resp = jsonResponse(
        429,
        { ok: false, error: 'Muitos envios em poucos instantes. Aguarde um pouco e tente novamente.' },
        cors
      );
      if (rate.retryAfter) resp.headers.set('Retry-After', String(rate.retryAfter));
      return resp;
    }

    const name = sanitizeLine(body.name, 100);
    const relationship = sanitizeLine(body.relationship, 120);
    const subject = sanitizeLine(body.subject, 160);
    const clue = sanitizeMultiline(body.clue, 2500);
    const source = sanitizeLine(body.source, 300);
    const pagePath = sanitizeLine(body.pagePath, 160).replace(/[^a-zA-Z0-9/_.-]/g, '') || '/';

    if (!name) {
      return jsonResponse(400, { ok: false, error: 'Informe o seu nome.' }, cors);
    }
    if (!subject) {
      return jsonResponse(400, { ok: false, error: 'Informe sobre quem ou qual ramo é a pista.' }, cors);
    }
    if (clue.length < 10) {
      return jsonResponse(400, { ok: false, error: 'A pista deve ter pelo menos 10 caracteres.' }, cors);
    }

    // Optional Turnstile verification when secret is configured
    if (env.TURNSTILE_SECRET) {
      const token = sanitizeLine(body.turnstileToken, 2048);
      const valid = await verifyTurnstile(env.TURNSTILE_SECRET, token, ip);
      if (!valid) {
        return jsonResponse(400, { ok: false, error: 'Falha na verificação anti-spam.' }, cors);
      }
    }

    if (!env.GITHUB_TOKEN) {
      return jsonResponse(503, { ok: false, error: 'Serviço de envio temporariamente indisponível.' }, cors);
    }

    const owner = (env.GITHUB_OWNER || 'samluiz').trim();
    const repo = (env.GITHUB_REPO || 'family-tree').trim();
    const label = (env.GITHUB_LABEL || 'pista-familia').trim();

    const rawTitle = `[Pista] ${subject}`;
    const title = rawTitle.length > 120 ? `${rawTitle.slice(0, 117)}…` : rawTitle;
    const issueBody = buildIssueBody({ subject, name, relationship, source, pagePath, clue });

    try {
      const ghResponse = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            'User-Agent': 'arquivo-familia-worker',
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            title,
            body: issueBody,
            labels: [label],
          }),
        }
      );

      if (!ghResponse.ok) {
        return jsonResponse(
          502,
          { ok: false, error: 'Não foi possível registrar a pista no momento. Tente novamente.' },
          cors
        );
      }

      const issue = (await ghResponse.json()) as { number?: number; html_url?: string };
      return jsonResponse(
        201,
        {
          ok: true,
          issueNumber: issue.number,
          issueUrl: issue.html_url,
        },
        cors
      );
    } catch {
      return jsonResponse(
        502,
        { ok: false, error: 'Não foi possível conectar ao servidor de registro. Tente novamente.' },
        cors
      );
    }
  },
};
