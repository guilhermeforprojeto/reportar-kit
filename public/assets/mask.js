// Máscara de dados pessoais e segredos. Usada no navegador, antes do envio,
// e de novo no servidor, porque o servidor não confia no que o cliente manda.

const rules = [
  [/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}/g, '[token]'],
  [/\b(bearer|basic|token|apikey|api_key|secret|senha|password|authorization)\b(\s*[:=]\s*|\s+)["']?[^\s"',;]+/gi, '$1$2[oculto]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]'],
  [/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[cnpj]'],
  [/\b[A-Za-z0-9_-]{32,}\b/g, '[token]'],
  [/\d{8,}/g, '[número]'],
];

export function mask(value, max = 500) {
  let text = String(value ?? '');
  for (const [pattern, replacement] of rules) text = text.replace(pattern, replacement);
  // eslint-disable-next-line no-control-regex
  text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Mantém só origem (quando externa) e caminho. Query string e fragmento podem ter dados pessoais.
export function maskUrl(value, base, max = 300) {
  let url;
  try {
    url = new URL(String(value), base);
  } catch {
    return mask(String(value).split(/[?#]/)[0], max);
  }
  const sameOrigin = base && url.origin === new URL(base).origin;
  const path = url.pathname.split('/').map((part) => mask(part, 80)).join('/');
  return mask(sameOrigin ? path : `${url.origin}${path}`, max);
}
