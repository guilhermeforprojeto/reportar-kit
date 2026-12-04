import { endpoint, kinds, request, states } from './shared.js';

const get = (id) => document.getElementById(id);
const queue = get('queue');
const filter = get('filter');
const search = get('search');
const queueStatus = get('queue-status');
const detailStatus = get('detail-status');
const form = get('edit');
const fields = form.elements;
const save = get('save');
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const labels = {
  PENDING: 'Na fila', SENDING: 'Enviando', RETRY: 'Nova tentativa agendada',
  SENT: 'Aceito pelo servidor de e-mail', FAILED: 'Falha no envio',
};
const errors = {
  RECIPIENT_UNAVAILABLE: 'Endereço confirmado indisponível.',
  DELIVERY_ERROR: 'O serviço de e-mail recusou ou interrompeu o envio.',
  INTERRUPTED: 'O processo foi interrompido durante o envio.',
};

let listRequest, detailRequest, countRequest, searchTimer, before, current, selected;
const optionLabels = Object.fromEntries([...filter.options].map((option) => [option.value, option.textContent]));

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function markSelected() {
  for (const row of queue.querySelectorAll('button')) row.setAttribute('aria-current', row.dataset.number === String(selected));
}

function filterQuery(extra = {}) {
  const query = new URLSearchParams({ status: filter.value, ...extra });
  if (search.value.trim()) query.set('q', search.value.trim());
  return query;
}

function updateDownloads() {
  for (const format of ['json', 'csv']) {
    const link = get(`download-${format}`);
    link.href = endpoint(`admin/reports/export?${filterQuery({ format })}`).href;
    const label = optionLabels[filter.value].toLowerCase();
    link.setAttribute('aria-label', `Baixar relatos ${label} em ${format.toUpperCase()}`);
  }
}

async function loadCounts() {
  countRequest?.abort();
  const controller = countRequest = new AbortController();
  try {
    const query = new URLSearchParams();
    if (search.value.trim()) query.set('q', search.value.trim());
    const counts = await request(`admin/reports/counts?${query}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    for (const option of filter.options) option.textContent = `${optionLabels[option.value]} (${counts[option.value] ?? 0})`;
  } catch {
    // Os contadores são complementares: a fila continua funcionando sem eles.
  }
}

async function loadQueue(more = false) {
  listRequest?.abort();
  const controller = listRequest = new AbortController();
  queueStatus.textContent = 'Carregando a fila…';
  get('more').disabled = true;
  try {
    const query = new URLSearchParams({ status: filter.value });
    if (search.value.trim()) query.set('q', search.value.trim());
    if (more && before) query.set('before', before);
    if (!more) {
      updateDownloads();
      loadCounts();
    }
    const result = await request(`admin/reports?${query}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    if (!more) queue.replaceChildren();
    for (const report of result.items) {
      const row = node('button', undefined, 'row');
      row.type = 'button';
      row.dataset.number = report.number;
      row.append(node('strong', `#${report.number}`), node('span', report.message),
        node('span', `${kinds[report.kind]} · ${states[report.status]}`, 'muted'));
      row.addEventListener('click', () => openReport(report.number));
      const item = node('li');
      item.append(row);
      queue.append(item);
    }
    before = result.nextBefore;
    get('more').hidden = !before;
    queueStatus.textContent = queue.children.length ? '' :
      search.value.trim() ? 'Nenhum relato encontrado para esta busca.' : 'Nenhum relato nesta fila.';
    markSelected();
  } catch (error) {
    if (!controller.signal.aborted) queueStatus.textContent = error.message;
  } finally {
    if (!controller.signal.aborted) get('more').disabled = false;
  }
}

function renderMail(report) {
  const list = get('mail');
  list.replaceChildren();
  for (const delivery of report.notifications) {
    const title = delivery.event === 'OPENED' ? 'Abertura' : 'Resolução';
    const item = node('li');
    item.append(node('strong', title), node('span', ` · ${labels[delivery.state]}`));
    if (delivery.sentAt) item.append(node('p', date.format(new Date(delivery.sentAt)), 'muted'));
    if (delivery.error) item.append(node('p', errors[delivery.error], 'muted'));
    if (delivery.state === 'FAILED') {
      const retry = node('button', 'Reenfileirar');
      retry.type = 'button';
      retry.setAttribute('aria-label', `Reenfileirar e-mail de ${title.toLowerCase()}`);
      retry.addEventListener('click', () => changeMail(report.number, delivery.event, retry));
      item.append(retry);
    }
    list.append(item);
  }
}

function showReply() {
  const visible = fields.status.value === 'DONE';
  get('reply-field').hidden = !visible;
  fields.reply.required = visible && current?.status !== 'DONE';
  save.textContent = fields.reply.required ? 'Resolver e enfileirar e-mail' : 'Salvar alterações';
}

const environmentLabels = [
  ['browser', 'Navegador'], ['platform', 'Sistema'], ['width', 'Tela', (v, c) => `${v} × ${c.height ?? '?'}`],
  ['dpr', 'Densidade'], ['language', 'Idioma'], ['timezone', 'Fuso horário'], ['colorScheme', 'Tema', (v) => (v === 'dark' ? 'Escuro' : 'Claro')],
  ['touch', 'Toque', (v) => (v ? 'Sim' : 'Não')], ['online', 'Conexão', (v) => (v ? 'Online' : 'Offline')],
  ['loadMs', 'Carregamento', (v) => `${v} ms`], ['memoryMb', 'Memória JS', (v) => `${v} MB`],
  ['version', 'Versão'], ['requestId', 'Último request ID'],
];
const ago = (seconds) => (seconds === undefined ? '' : seconds < 60 ? `há ${seconds}s` : `há ${Math.round(seconds / 60)} min`);

function definition(list, label, value) {
  const item = node('div');
  item.append(node('dt', label), node('dd', String(value)));
  list.append(item);
}

function eventItem(parts, detail) {
  const item = node('li');
  const line = node('div', undefined, 'line');
  for (const part of parts) if (part) line.append(part);
  item.append(line);
  if (detail) item.append(detail);
  return item;
}

function renderDiagnostics(context) {
  const section = get('technical');
  section.hidden = !context;
  get('context').textContent = context ? JSON.stringify(context, null, 2) : '';
  section.querySelector('details').open = false;
  if (!context) return;
  const environment = get('environment');
  environment.replaceChildren();
  for (const [key, label, format] of environmentLabels) {
    if (context[key] !== undefined) definition(environment, label, format ? format(context[key], context) : context[key]);
  }
  const panels = {
    console: (context.console ?? []).map((entry) => eventItem([
      node('span', entry.level === 'warn' ? 'Aviso' : 'Erro', `tag ${entry.level}`),
      node('code', entry.message), node('span', ago(entry.ago), 'muted'),
    ], entry.stack || entry.source ? node('pre', [entry.source, entry.stack].filter(Boolean).join('\n'), 'muted') : null)),
    network: (context.network ?? []).map((entry) => eventItem([
      node('span', entry.status ? String(entry.status) : 'Falhou', 'tag error'),
      node('code', `${entry.method} ${entry.url}`),
      node('span', [entry.ms !== undefined ? `${entry.ms} ms` : '', ago(entry.ago)].filter(Boolean).join(' · '), 'muted'),
    ], entry.error ? node('span', entry.error, 'muted') : null)),
    trail: (context.trail ?? []).map((entry) => eventItem([
      node('span', entry.type === 'click' ? 'Clique' : 'Página', 'tag'), node('code', entry.target),
      node('span', ago(entry.ago), 'muted'),
    ])),
  };
  const counts = { console: panels.console.length, network: panels.network.length, trail: panels.trail.length };
  const names = { console: 'Console', network: 'Rede', trail: 'Trilha' };
  for (const [kind, items] of Object.entries(panels)) {
    const list = get(`panel-${kind}`).querySelector('ol');
    list.replaceChildren(...(items.length ? items : [node('li', 'Nada registrado.', 'muted')]));
    get(`tab-${kind}`).textContent = `${names[kind]} (${counts[kind]})`;
  }
  const host = get('panel-host').querySelector('dl');
  host.replaceChildren();
  const hostEntries = Object.entries(context.host ?? {});
  for (const [key, value] of hostEntries) definition(host, key, value);
  if (!hostEntries.length) host.append(node('p', 'A plataforma não enviou dados extras.', 'muted'));
  get('tab-host').hidden = !hostEntries.length;
  // Abre na aba com mais chance de explicar o problema.
  selectTab(counts.console ? 'console' : counts.network ? 'network' : 'trail', false);
}

function selectTab(kind, focus = true) {
  for (const tab of document.querySelectorAll('[role=tab]')) {
    const active = tab.id === `tab-${kind}`;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    get(tab.getAttribute('aria-controls')).hidden = !active;
    if (active && focus) tab.focus();
  }
}

for (const tab of document.querySelectorAll('[role=tab]')) {
  tab.addEventListener('click', () => selectTab(tab.id.slice(4)));
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const tabs = [...document.querySelectorAll('[role=tab]')].filter((item) => !item.hidden);
    const index = tabs.indexOf(tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    selectTab(tabs[next].id.slice(4));
  });
}

function showReport(report) {
  current = report;
  get('detail-heading').textContent = `Relato #${report.number}`;
  get('badge').textContent = states[report.status];
  get('badge').dataset.state = report.status;
  get('meta').textContent = [
    kinds[report.kind], date.format(new Date(report.createdAt)), report.page, `Conta ${report.authorId}`,
  ].join(' · ');
  get('message').textContent = report.message;
  get('figure').hidden = !report.hasCapture;
  const captureLink = get('capture-link');
  captureLink.replaceChildren();
  if (report.hasCapture) {
    const imageUrl = endpoint(`admin/reports/${report.number}/capture`).href;
    const image = document.createElement('img');
    image.alt = 'Captura de tela anexada ao relato';
    image.src = imageUrl;
    captureLink.href = imageUrl;
    captureLink.append(image);
  } else {
    captureLink.removeAttribute('href');
  }
  renderDiagnostics(report.context);
  fields.status.value = report.status;
  fields.status.disabled = report.status === 'DONE';
  fields.reply.value = report.response ?? '';
  fields.reply.readOnly = report.status === 'DONE';
  fields.notes.value = report.devNotes;
  save.disabled = false;
  showReply();
  renderMail(report);
  get('export').href = endpoint(`admin/reports/${report.number}/export`).href;
  get('report').hidden = false;
}

async function openReport(number) {
  detailRequest?.abort();
  const controller = detailRequest = new AbortController();
  selected = number;
  markSelected();
  detailStatus.textContent = 'Carregando o relato…';
  get('report').hidden = true;
  try {
    const report = await request(`admin/reports/${number}`, { signal: controller.signal });
    if (controller.signal.aborted) return;
    detailStatus.textContent = '';
    showReport(report);
    get('detail-heading').focus();
  } catch (error) {
    if (!controller.signal.aborted) detailStatus.textContent = error.message;
  }
}

async function changeMail(number, event, button) {
  button.disabled = true;
  try {
    const path = `admin/reports/${number}`;
    const report = event
      ? await request(`${path}/notifications/${event}/retry`, { method: 'POST' })
      : await request(path);
    if (selected !== number) return;
    renderMail(report);
    if (event) get('refresh-mail').focus();
    detailStatus.textContent = event ? 'E-mail reenfileirado.' : 'Entregas atualizadas.';
  } catch (error) {
    if (selected === number) detailStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { number, status } = current;
  const resolve = fields.status.value === 'DONE' && status !== 'DONE';
  const body = { devNotes: fields.notes.value };
  if (resolve) body.response = fields.reply.value;
  else if (status !== 'DONE') body.status = fields.status.value;
  save.disabled = true;
  try {
    const path = `admin/reports/${number}`;
    const result = await request(resolve ? `${path}/resolve` : path, { method: resolve ? 'POST' : 'PATCH', body });
    if (selected === number) {
      showReport(result);
      detailStatus.textContent = resolve ? 'Relato resolvido. O e-mail está na fila.' : 'Alterações salvas.';
    }
    loadQueue();
  } catch (error) {
    if (selected === number) detailStatus.textContent = error.message;
  } finally {
    if (selected === number) save.disabled = false;
  }
});

fields.status.addEventListener('change', showReply);
get('refresh-mail').addEventListener('click', (event) => changeMail(current.number, null, event.currentTarget));
get('reload').addEventListener('click', () => loadQueue());
get('more').addEventListener('click', () => loadQueue(true));
filter.addEventListener('change', () => loadQueue());
search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadQueue(), 300);
});
loadQueue();
