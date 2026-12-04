import { mask, maskUrl } from './mask.js';

// Coletor de diagnóstico do Reportar Kit.
// Começa a ouvir assim que o módulo do widget carrega, guarda só os últimos eventos em memória
// e nada sai do navegador sem o autor marcar "Incluir dados técnicos" no relato.

const LIMITS = { console: 30, network: 30, trail: 20 };
const kitBase = new URL('../', import.meta.url).pathname;
const state = { console: [], network: [], trail: [], requestId: null };
let installed = false;
let reporting = false;

function push(list, item) {
  const buffer = state[list];
  buffer.push({ ...item, at: Date.now() });
  if (buffer.length > LIMITS[list]) buffer.shift();
}

function describe(value) {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value)?.slice(0, 300) ?? String(value);
  } catch {
    return String(value);
  }
}

function source(file, line, column) {
  if (!file) return undefined;
  return `${maskUrl(file, location.href, 200)}${line ? `:${line}${column ? `:${column}` : ''}` : ''}`;
}

function stack(error) {
  if (typeof error?.stack !== 'string') return undefined;
  // Remove query strings dos endereços de script, que podem carregar tokens.
  const lines = error.stack.split('\n').slice(0, 8).map((line) => line.replace(/\?[^\s):]*/g, ''));
  return mask(lines.join('\n'), 800);
}

function isKit(url) {
  try {
    const parsed = new URL(url, location.href);
    return parsed.origin === location.origin && parsed.pathname.startsWith(kitBase);
  } catch {
    return false;
  }
}

function rememberRequestId(headers) {
  const id = headers?.get?.('x-request-id') ?? headers?.get?.('x-correlation-id');
  if (id && /^[\w.:-]{1,100}$/.test(id)) state.requestId = id;
}

function recordRequest(method, url, status, started, error) {
  if (isKit(url)) return;
  if (!error && status > 0 && status < 400) return;
  push('network', {
    method: String(method || 'GET').toUpperCase().slice(0, 10),
    url: maskUrl(url, location.href),
    status: status || 0,
    ms: Math.max(0, Math.round(performance.now() - started)),
    ...(error ? { error: mask(describe(error), 200) } : {}),
  });
}

function wrapConsole(level) {
  const original = console[level];
  if (typeof original !== 'function') return;
  console[level] = function reportarConsole(...args) {
    if (!reporting) {
      reporting = true;
      try {
        const error = args.find((arg) => arg instanceof Error);
        push('console', {
          level, message: mask(args.map(describe).join(' ')), ...(error ? { stack: stack(error) } : {}),
        });
      } finally {
        reporting = false;
      }
    }
    return original.apply(this, args);
  };
}

function wrapFetch() {
  const original = window.fetch;
  if (typeof original !== 'function') return;
  window.fetch = async function reportarFetch(input, init) {
    const started = performance.now();
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    try {
      const response = await original.call(this, input, init);
      if (!isKit(url)) rememberRequestId(response.headers);
      recordRequest(method, url, response.status, started);
      return response;
    } catch (error) {
      if (error?.name !== 'AbortError') recordRequest(method, url, 0, started, error);
      throw error;
    }
  };
}

function wrapXhr() {
  const proto = window.XMLHttpRequest?.prototype;
  if (!proto) return;
  const open = proto.open;
  const send = proto.send;
  proto.open = function reportarOpen(method, url, ...rest) {
    this.__reportar = { method, url: String(url) };
    return open.call(this, method, url, ...rest);
  };
  proto.send = function reportarSend(...args) {
    const info = this.__reportar;
    if (info) {
      const started = performance.now();
      this.addEventListener('loadend', () => {
        if (!isKit(info.url)) {
          try { state.requestId = this.getResponseHeader('x-request-id') || state.requestId; } catch { /* sem cabeçalho */ }
        }
        recordRequest(info.method, info.url, this.status, started, this.status === 0 ? 'Falha de rede' : undefined);
      }, { once: true });
    }
    return send.apply(this, args);
  };
}

function trackNavigation() {
  const record = () => push('trail', { type: 'nav', target: maskUrl(location.href, location.href, 200) });
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name];
    history[name] = function reportarHistory(...args) {
      const result = original.apply(this, args);
      record();
      return result;
    };
  }
  addEventListener('popstate', record);
  addEventListener('hashchange', record);
  record();
}

function trackClicks() {
  addEventListener('click', (event) => {
    const element = event.target instanceof Element
      ? event.target.closest('button, a, [role=button], [role=tab], [role=menuitem], input[type=submit], input[type=button], summary')
      : null;
    if (!element || element.closest('reportar-widget, [data-reportar-private]')) return;
    const label = element.getAttribute('aria-label') || element.getAttribute('title') ||
      (element instanceof HTMLInputElement ? element.value : element.textContent);
    const name = mask((label || '').replace(/\s+/g, ' ').trim(), 80);
    if (name) push('trail', { type: 'click', target: `${element.tagName.toLowerCase()} "${name}"` });
  }, { capture: true, passive: true });
}

function trackErrors() {
  addEventListener('error', (event) => {
    const target = event.target;
    if (target && target !== window && target instanceof Element) {
      const url = target.getAttribute('src') || target.getAttribute('href');
      push('console', {
        level: 'error',
        message: `Falha ao carregar ${target.tagName.toLowerCase()}: ${url ? maskUrl(url, location.href) : 'recurso'}`,
      });
      return;
    }
    push('console', {
      level: 'error', message: mask(event.message || describe(event.error)),
      source: source(event.filename, event.lineno, event.colno), stack: stack(event.error),
    });
  }, true);
  addEventListener('unhandledrejection', (event) => {
    push('console', {
      level: 'error', message: mask(`Promise rejeitada: ${describe(event.reason)}`), stack: stack(event.reason),
    });
  });
}

export function startDiagnostics() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  wrapConsole('error');
  wrapConsole('warn');
  wrapFetch();
  wrapXhr();
  trackErrors();
  trackNavigation();
  trackClicks();
}

function browserName() {
  const ua = navigator.userAgent;
  const found = [
    [/Edg\/(\d+)/, 'Edge'], [/OPR\/(\d+)/, 'Opera'], [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/Firefox\/(\d+)/, 'Firefox'], [/Chrome\/(\d+)/, 'Chrome'], [/Version\/(\d+).*Safari/, 'Safari'],
  ].find(([pattern]) => pattern.test(ua));
  const browser = found ? `${found[1]} ${ua.match(found[0])[1]}` : 'Outro';
  const os = /Windows NT 10/.test(ua) ? 'Windows 10/11' : /Windows/.test(ua) ? 'Windows'
    : /Android (\d+)/.test(ua) ? `Android ${ua.match(/Android (\d+)/)[1]}`
      : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS'
        : /Linux/.test(ua) ? 'Linux' : 'Outro';
  return { browser, platform: os };
}

function relative(list, now) {
  return list.map(({ at, ...item }) => ({ ...item, ago: Math.max(0, Math.round((now - at) / 1000)) })).reverse();
}

async function hostContext(provider) {
  if (typeof provider !== 'function') return undefined;
  try {
    const value = await Promise.race([
      Promise.resolve(provider()),
      new Promise((resolve) => { setTimeout(() => resolve(undefined), 1000); }),
    ]);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const host = {};
    for (const [key, item] of Object.entries(value).slice(0, 20)) {
      if (!/^[\w.-]{1,40}$/.test(key)) continue;
      if (typeof item === 'string') host[key] = mask(item, 200);
      else if (typeof item === 'number' && Number.isFinite(item)) host[key] = item;
      else if (typeof item === 'boolean') host[key] = item;
    }
    return Object.keys(host).length ? host : undefined;
  } catch {
    return undefined;
  }
}

// Monta o retrato enviado com o relato. `kinds` vem do atributo `diagnostics` do widget.
export async function snapshot({ version, kinds, getContext } = {}) {
  const now = Date.now();
  const navigation = performance.getEntriesByType?.('navigation')?.[0];
  const memory = performance.memory?.usedJSHeapSize;
  const context = {
    width: innerWidth,
    height: innerHeight,
    touch: navigator.maxTouchPoints > 0,
    language: navigator.language,
    ...(version ? { version } : {}),
    ...browserName(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    dpr: Math.round(devicePixelRatio * 100) / 100,
    colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    online: navigator.onLine,
    ...(navigation?.duration ? { loadMs: Math.round(navigation.duration) } : {}),
    ...(memory ? { memoryMb: Math.round(memory / 1048576) } : {}),
    ...(state.requestId ? { requestId: state.requestId } : {}),
  };
  if (kinds.has('console')) context.console = relative(state.console, now);
  if (kinds.has('network')) context.network = relative(state.network, now);
  if (kinds.has('trail')) context.trail = relative(state.trail, now);
  const host = await hostContext(getContext);
  if (host) context.host = host;
  // Mantém o envio abaixo do limite do servidor, cortando primeiro os eventos mais antigos.
  for (const list of ['trail', 'network', 'console']) {
    while (JSON.stringify(context).length > 30000 && context[list]?.length) context[list].pop();
  }
  return context;
}

export function parseKinds(attribute) {
  const all = ['console', 'network', 'trail'];
  if (attribute === null || attribute.trim() === '') return new Set(all);
  const value = attribute.toLowerCase();
  if (value === 'off' || value === 'none') return new Set();
  return new Set(value.split(/[\s,]+/).filter((kind) => all.includes(kind)));
}
