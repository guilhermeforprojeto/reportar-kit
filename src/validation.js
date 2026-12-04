import { mask } from '../public/assets/mask.js';
import { KINDS, RequestError, STATUSES } from './store.js';

export const MAX_IMAGE = 6 * 1024 * 1024;

export function string(value, label, max, min = 0) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0') || value.trim().length < min) {
    throw new RequestError(400, `${label} deve ter de ${min} a ${max} caracteres.`);
  }
  return value.trim();
}

export function number(value, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) {
    throw new RequestError(400, 'Número inválido.');
  }
  return Number(value);
}

export function oneOf(value, options, message) {
  if (!options.includes(value)) throw new RequestError(400, message);
  return value;
}

function pagePath(value, origin) {
  const path = string(value, 'A página', 1000, 1);
  try {
    const url = new URL(path, origin);
    if (url.origin === origin) return url.pathname;
  } catch {
    // Endereço inválido recebe a mesma resposta que uma origem externa.
  }
  throw new RequestError(400, 'Informe uma página deste sistema.');
}

const MAX_CONTEXT = 32768;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

const int = (value, max) => (Number.isInteger(value) && value >= 0 && value <= max ? value : undefined);
const text = (value, max) => (typeof value === 'string' && value.trim() ? mask(value.trim(), max) : undefined);
const clean = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));

function list(value, max, item) {
  if (!Array.isArray(value)) return undefined;
  return value.slice(0, max).map(item).filter((entry) => entry && Object.keys(entry).length);
}

// O servidor revalida e mascara tudo de novo: o navegador pode ser adulterado.
function diagnosticContext(raw) {
  if (!raw) return null;
  let input;
  try {
    input = JSON.parse(string(raw, 'O contexto', MAX_CONTEXT));
  } catch {
    throw new RequestError(400, 'Contexto técnico inválido.');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RequestError(400, 'Contexto técnico inválido.');
  }
  const context = clean({
    width: int(input.width, 32000),
    height: int(input.height, 32000),
    touch: typeof input.touch === 'boolean' ? input.touch : undefined,
    language: typeof input.language === 'string' && /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(input.language)
      ? input.language : undefined,
    version: typeof input.version === 'string' && /^[a-z0-9._-]{1,48}$/i.test(input.version) ? input.version : undefined,
    browser: text(input.browser, 60),
    platform: text(input.platform, 60),
    timezone: typeof input.timezone === 'string' && /^[A-Za-z_+\-/0-9]{1,64}$/.test(input.timezone)
      ? input.timezone : undefined,
    dpr: typeof input.dpr === 'number' && input.dpr > 0 && input.dpr <= 10 ? Math.round(input.dpr * 100) / 100 : undefined,
    colorScheme: ['light', 'dark'].includes(input.colorScheme) ? input.colorScheme : undefined,
    online: typeof input.online === 'boolean' ? input.online : undefined,
    loadMs: int(input.loadMs, 600000),
    memoryMb: int(input.memoryMb, 100000),
    requestId: typeof input.requestId === 'string' && /^[\w.:-]{1,100}$/.test(input.requestId) ? input.requestId : undefined,
    console: list(input.console, 30, (entry) => entry && typeof entry === 'object' && clean({
      level: ['error', 'warn'].includes(entry.level) ? entry.level : 'error',
      message: text(entry.message, 500) ?? '(sem mensagem)',
      source: text(entry.source, 200),
      stack: text(entry.stack, 800),
      ago: int(entry.ago, 86400 * 7),
    })),
    network: list(input.network, 30, (entry) => entry && typeof entry === 'object' && clean({
      method: METHODS.includes(String(entry.method).toUpperCase()) ? String(entry.method).toUpperCase() : 'GET',
      url: text(String(entry.url ?? '').split(/[?#]/)[0], 300) ?? '(desconhecida)',
      status: int(entry.status, 999) ?? 0,
      ms: int(entry.ms, 600000),
      error: text(entry.error, 200),
      ago: int(entry.ago, 86400 * 7),
    })),
    trail: list(input.trail, 20, (entry) => entry && typeof entry === 'object' && clean({
      type: entry.type === 'click' ? 'click' : 'nav',
      target: text(String(entry.target ?? '').split(/[?#]/)[0], 200) ?? '',
      ago: int(entry.ago, 86400 * 7),
    })),
    host: hostContext(input.host),
  });
  return Object.keys(context).length ? JSON.stringify(context) : null;
}

function hostContext(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const host = {};
  for (const [key, item] of Object.entries(value).slice(0, 20)) {
    if (!/^[\w.-]{1,40}$/.test(key)) continue;
    if (typeof item === 'string') host[key] = mask(item, 200);
    else if (typeof item === 'number' && Number.isFinite(item)) host[key] = item;
    else if (typeof item === 'boolean') host[key] = item;
  }
  return Object.keys(host).length ? host : undefined;
}

function imageType(buffer) {
  if (!buffer) return null;
  if (buffer.length >= 12 && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    buffer.toString('ascii', 12, 16) === 'IHDR') return 'image/png';
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff &&
    buffer.at(-2) === 0xff && buffer.at(-1) === 0xd9) return 'image/jpeg';
  if (buffer.length >= 16 && buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(buffer.toString('ascii', 12, 16)) &&
    buffer.readUInt32LE(4) + 8 === buffer.length) return 'image/webp';
  throw new RequestError(415, 'Anexe uma imagem JPG, PNG ou WebP válida.');
}

export function createInput(body, file, origin) {
  if (!body) throw new RequestError(400, 'Envie os campos do relato.');
  const capture = file?.buffer ?? null;
  const requestId = string(body.requestId, 'O identificador', 36, 36);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new RequestError(400, 'Use um UUID para o identificador do envio.');
  }
  return {
    requestId: requestId.toLowerCase(),
    kind: oneOf(body.kind, KINDS, 'Escolha o tipo do relato.'),
    message: string(body.message, 'A descrição', 5000, 3),
    page: pagePath(body.page, origin),
    context: diagnosticContext(body.context),
    capture,
    captureType: imageType(capture),
  };
}

export function listInput(query) {
  return {
    status: oneOf(query.status ?? 'ALL', [...STATUSES, 'PENDING', 'ALL'], 'Situação inválida.'),
    before: query.before === undefined ? Number.MAX_SAFE_INTEGER : number(query.before),
    limit: query.limit === undefined ? 30 : number(query.limit, 100),
    q: searchInput(query.q),
  };
}

export function searchInput(q) {
  if (q === undefined || q === '') return '';
  if (typeof q !== 'string' || q.length > 200) throw new RequestError(400, 'Busca inválida. Use até 200 caracteres.');
  return q.trim();
}

export function exportInput(query) {
  return {
    status: oneOf(query.status ?? 'ALL', [...STATUSES, 'PENDING', 'ALL'], 'Situação inválida.'),
    q: searchInput(query.q),
    format: oneOf(query.format ?? 'json', ['json', 'csv'], 'Formato inválido. Use json ou csv.'),
  };
}

export function updateInput(body, resolve = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'Envie os campos da atualização.');
  const devNotes = body.devNotes === undefined ? undefined : string(body.devNotes, 'As notas internas', 10000);
  if (resolve) return { devNotes, response: string(body.response, 'A resposta ao autor', 5000, 3) };
  const status = body.status === undefined
    ? undefined
    : oneOf(body.status, ['OPEN', 'IN_PROGRESS', 'WONT_FIX'], 'Use a ação Resolver para enviar a resposta ao autor.');
  if (!status && devNotes === undefined) throw new RequestError(400, 'Informe a situação ou as notas internas.');
  return { status, devNotes };
}
