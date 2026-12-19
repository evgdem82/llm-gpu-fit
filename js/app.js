import { selectCatalog, parseCatalog, isQuantizationSupported } from './catalog.js';
import {
  STATUS_LABELS,
  createContextPanel,
  createCountBars,
  createMemoryBar,
  createQuantComparison,
  formatContext,
  formatGb,
} from './charts.js';
import { loadState, saveState } from './state.js';
import { CONTEXT_OPTIONS } from './calculator.js';

const GPU_PRESETS = [
  { id: 'rtx-3060', name: 'NVIDIA RTX 3060', vram: 12 },
  { id: 'rtx-4060', name: 'NVIDIA RTX 4060', vram: 8 },
  { id: 'rtx-4060-ti', name: 'NVIDIA RTX 4060 Ti', vram: 16 },
  { id: 'rtx-4070', name: 'NVIDIA RTX 4070', vram: 12 },
  { id: 'rtx-4070-ti-super', name: 'NVIDIA RTX 4070 Ti Super', vram: 16 },
  { id: 'rtx-4080', name: 'NVIDIA RTX 4080', vram: 16 },
  { id: 'rtx-4090', name: 'NVIDIA RTX 4090', vram: 24 },
  { id: 'rtx-5060-ti-8', name: 'NVIDIA RTX 5060 Ti', vram: 8 },
  { id: 'rtx-5060-ti-16', name: 'NVIDIA RTX 5060 Ti', vram: 16 },
  { id: 'rtx-5070', name: 'NVIDIA RTX 5070', vram: 12 },
  { id: 'rtx-5070-ti', name: 'NVIDIA RTX 5070 Ti', vram: 16 },
  { id: 'rtx-5080', name: 'NVIDIA RTX 5080', vram: 16 },
  { id: 'rtx-5090', name: 'NVIDIA RTX 5090', vram: 32 },
  { id: 'rx-7600', name: 'AMD Radeon RX 7600', vram: 8 },
  { id: 'rx-7600-xt', name: 'AMD Radeon RX 7600 XT', vram: 16 },
  { id: 'rx-7700-xt', name: 'AMD Radeon RX 7700 XT', vram: 12 },
  { id: 'rx-7800-xt', name: 'AMD Radeon RX 7800 XT', vram: 16 },
  { id: 'rx-7900-gre', name: 'AMD Radeon RX 7900 GRE', vram: 16 },
  { id: 'rx-7900-xt', name: 'AMD Radeon RX 7900 XT', vram: 20 },
  { id: 'rx-7900-xtx', name: 'AMD Radeon RX 7900 XTX', vram: 24 },
  { id: 'rx-9060-xt-8', name: 'AMD Radeon RX 9060 XT', vram: 8 },
  { id: 'rx-9060-xt-16', name: 'AMD Radeon RX 9060 XT', vram: 16 },
  { id: 'rx-9070', name: 'AMD Radeon RX 9070', vram: 16 },
  { id: 'rx-9070-xt', name: 'AMD Radeon RX 9070 XT', vram: 16 },
  { id: 'arc-b580', name: 'Intel Arc B580', vram: 12 },
  { id: 'custom', name: 'Другая / ввести вручную', vram: null },
];
const DEFAULT_STATE = {
  gpuId: 'rtx-3060',
  gpuVramGb: 12,
  quantizationId: 'q4',
  contextTokens: 8192,
  query: '',
  task: 'any',
  architecture: 'any',
  modality: 'any',
  sort: 'status',
};
const CAPABILITY_LABELS = {
  chat: 'чат', reasoning: 'reasoning', code: 'код', vision: 'vision',
  multilingual: 'многоязычность', edge: 'edge', audio: 'аудио',
  agentic: 'agentic', tools: 'tools', math: 'математика', ocr: 'OCR',
};
const MODALITY_LABELS = { text: 'текст', image: 'изображения', video: 'видео', audio: 'аудио' };
const ARCHITECTURE_LABELS = { dense: 'Dense', moe: 'MoE', hybrid_dense: 'Гибридная dense', hybrid_moe: 'Гибридная MoE' };

const byId = id => document.getElementById(id);
let catalog = null;
let state = { ...DEFAULT_STATE };
let expandedModelId = null;

function createElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function availableQuantizations() {
  return (catalog?.quantizations || [])
    .filter(quantization => isQuantizationSupported(quantization, state.gpuId));
}

function ensureCompatibleQuantization() {
  const selected = catalog?.quantizations.find(item => item.id === state.quantizationId);
  if (selected && !isQuantizationSupported(selected, state.gpuId)) state.quantizationId = 'q4';
}

function populateGpuOptions() {
  const select = byId('gpu-select');
  const options = GPU_PRESETS.map(gpu => {
    const option = document.createElement('option');
    option.value = gpu.id;
    option.textContent = gpu.vram ? `${gpu.name} · ${gpu.vram} GB` : gpu.name;
    return option;
  });
  select.replaceChildren(...options);
}

function populateQuantizations() {
  const select = byId('quantization-select');
  const options = catalog.quantizations.map(quantization => {
    const option = document.createElement('option');
    option.value = quantization.id;
    option.textContent = quantization.label;
    option.title = quantization.description_ru;
    return option;
  });
  select.replaceChildren(...options);
}

function syncControls() {
  ensureCompatibleQuantization();
  byId('gpu-select').value = state.gpuId;
  byId('vram-input').value = state.gpuVramGb;
  byId('quantization-select').value = state.quantizationId;
  byId('context-select').value = String(state.contextTokens);
  byId('search-input').value = state.query;
  byId('task-select').value = state.task;
  byId('architecture-select').value = state.architecture;
  byId('modality-select').value = state.modality;
  byId('sort-select').value = state.sort;
  byId('vram-input').removeAttribute('aria-invalid');

  for (const option of byId('quantization-select').options) {
    const quantization = catalog?.quantizations.find(item => item.id === option.value);
    option.disabled = quantization ? !isQuantizationSupported(quantization, state.gpuId) : false;
    option.title = option.disabled
      ? 'NVFP4 требует NVIDIA RTX 50, совместимые веса и runtime.'
      : quantization?.description_ru || '';
  }
  const isRtx50 = state.gpuId.startsWith('rtx-5');
  byId('quantization-hint').textContent = state.quantizationId === 'nvfp4'
    ? 'Оценка: 4,5 бита на вес. Нужны NVFP4-веса и совместимый runtime.'
    : isRtx50
      ? 'Для этой RTX 50 доступен NVFP4; нужны специальные веса и runtime.'
      : 'NVFP4 станет доступен после выбора NVIDIA RTX 50.';
}

function currentConfig() {
  const quantization = catalog.quantizations.find(item => item.id === state.quantizationId)
    || catalog.quantizations[0];
  return {
    ...state,
    bitsPerWeight: quantization.bits_per_weight,
    weightOverheadFactor: catalog.defaults.weight_overhead_factor,
    quantizations: availableQuantizations(),
  };
}

function currentConfigLabel() {
  const quantization = catalog.quantizations.find(item => item.id === state.quantizationId);
  const shortLabel = quantization.label.split('/')[0].trim();
  return `${state.gpuVramGb} GB VRAM · ${shortLabel} · контекст ${formatContext(state.contextTokens)}`;
}

function stateOptions() {
  return {
    gpuIds: GPU_PRESETS.map(gpu => gpu.id),
    quantizationIds: catalog.quantizations.map(quantization => quantization.id),
    contextTokens: CONTEXT_OPTIONS,
    tasks: ['any', 'chat', 'reasoning', 'code', 'vision', 'multilingual', 'edge'],
    architectures: ['any', 'dense', 'moe', 'hybrid'],
    modalities: ['any', 'text', 'image', 'video', 'audio'],
    sorts: ['status', 'vram', 'parameters', 'name'],
  };
}

function renderPersonalDashboard(selection, config) {
  const { counts, entries } = selection;
  const total = entries.length;
  const fitting = counts.comfortable + counts.tight;
  byId('fit-count').textContent = fitting;
  byId('fit-total').textContent = total;
  byId('comfortable-count').textContent = counts.comfortable;
  byId('tight-count').textContent = counts.tight;
  byId('unfit-count').textContent = counts.unfit;
  byId('check-count').textContent = counts.check;
  byId('dashboard-config').textContent = currentConfigLabel();

  const shortlist = byId('shortlist');
  if (!fitting) {
    const message = total
      ? 'По текущей оценке подходящих моделей нет. Уменьшите контекст или выберите более компактное квантование.'
      : 'Выборка пуста. Сбросьте поиск и фильтры, чтобы снова увидеть модели.';
    shortlist.replaceChildren(createElement('p', 'empty-copy', message));
  } else {
    const buttons = entries.filter(entry => ['comfortable', 'tight'].includes(entry.memory.status))
      .slice(0, 5)
      .map(({ model, memory }) => {
        const button = createElement('button', 'shortlist-button');
        button.type = 'button';
        button.dataset.modelId = model.id;
        button.append(
          createElement('span', '', model.name),
          createElement('small', '', `${model.developer} · ${STATUS_LABELS[memory.status]}`),
          createElement('strong', '', formatGb(memory.requiredVramGb)),
        );
        return button;
      });
    shortlist.replaceChildren(...buttons);
  }

  byId('quant-chart').replaceChildren(createCountBars(
    selection.quantAvailability.map(item => ({ ...item, total })),
  ));
  byId('size-chart').replaceChildren(createCountBars(
    selection.sizeDistribution.map(item => ({ ...item, total })),
  ));
}

function renderModelDashboard(container, model, memory, config) {
  const currentSummary = createElement('div', 'detail-summary');
  const quantization = catalog.quantizations.find(item => item.id === state.quantizationId);
  currentSummary.append(
    createElement('span', '', `${currentConfigLabel()} · ${STATUS_LABELS[memory.status]}`),
    createElement('span', '', memory.deficitGb > 0
      ? `Не хватает ${formatGb(memory.deficitGb)}. Уменьшите контекст или выберите более компактное квантование.`
      : `Свободно по оценке: ${formatGb(memory.remainingVramGb)}.`),
  );

  const memoryTitle = createElement('h4', '', 'Разбивка VRAM');
  const quantTitle = createElement('h4', '', 'Сравнение квантований');
  const contextTitle = createElement('h4', '', 'Контекст → VRAM');
  const parametersTitle = createElement('h4', '', 'Параметры и источник');
  const details = createElement('div', 'detail-note');
  const activeLabel = model.id.startsWith('gemma-4-e') ? 'effective' : 'активных';
  details.append(
    createElement('p', '', `${model.parameters.total_b}B всего · ${model.parameters.active_b}B ${activeLabel} · ${ARCHITECTURE_LABELS[model.architecture] || model.architecture}`),
    createElement('p', '', `Модальности: ${model.modalities.input.map(item => MODALITY_LABELS[item] || item).join(', ')}.`),
    createElement('p', '', `Лицензия: ${model.license.name}. Юридически значимый текст доступен в официальной карточке.`),
    createElement('p', '', quantization.description_ru),
  );
  if (model.notes_ru) details.append(createElement('p', 'context-warning', model.notes_ru));

  container.replaceChildren(
    memoryTitle,
    currentSummary,
    createMemoryBar(memory, config.gpuVramGb),
    quantTitle,
    createQuantComparison(model, config, config.quantizations),
    contextTitle,
    createContextPanel(model, config),
    parametersTitle,
    details,
  );
}

function renderModelCard(entry, config) {
  const { model, memory } = entry;
  const card = byId('model-card-template').content.firstElementChild.cloneNode(true);
  card.id = `card-${model.id}`;
  const field = name => card.querySelector(`[data-field="${name}"]`);
  field('developer').textContent = `${model.developer} · ${model.family}`;
  field('name').textContent = model.name;
  field('description').textContent = model.description_ru;
  field('status').textContent = STATUS_LABELS[memory.status];
  field('status').classList.add(memory.status);
  const activeLabel = model.id.startsWith('gemma-4-e') ? 'effective' : 'active';
  field('parameters').textContent = `${model.parameters.total_b}B · ${model.parameters.active_b}B ${activeLabel}`;
  field('context').textContent = `${formatContext(model.context_tokens)} токенов`;
  field('required').textContent = formatGb(memory.requiredVramGb);
  field('source').href = model.source.url;
  field('source').setAttribute('aria-label', `Официальная карточка ${model.name} — откроется в новой вкладке`);
  field('memory').replaceChildren(createMemoryBar(memory, config.gpuVramGb));

  const tags = [...model.capabilities.slice(0, 4), ...model.modalities.input.filter(item => item !== 'text')]
    .map(capability => createElement('span', 'model-tag', CAPABILITY_LABELS[capability] || MODALITY_LABELS[capability] || capability));
  field('tags').replaceChildren(...tags);

  if (config.contextTokens > model.context_tokens) {
    field('warning').hidden = false;
    field('warning').textContent = `Выбранный контекст ${formatContext(config.contextTokens)} превышает заявленный максимум ${formatContext(model.context_tokens)}.`;
  }

  const isExpanded = expandedModelId === model.id;
  const dashboard = field('dashboard');
  dashboard.id = `dashboard-${model.id}`;
  dashboard.hidden = !isExpanded;
  const toggle = field('toggle');
  toggle.setAttribute('aria-expanded', String(isExpanded));
  toggle.setAttribute('aria-controls', dashboard.id);
  toggle.textContent = isExpanded ? 'Скрыть дашборд' : 'Дашборд';
  if (isExpanded) renderModelDashboard(dashboard, model, memory, config);
  return card;
}

function render() {
  if (!catalog) return;
  saveState(localStorage, state);
  const config = currentConfig();
  const selection = selectCatalog(catalog.models, config);
  if (expandedModelId && !selection.entries.some(entry => entry.model.id === expandedModelId)) {
    expandedModelId = null;
  }

  renderPersonalDashboard(selection, config);
  byId('personal-dashboard').hidden = false;
  byId('results-count').textContent = selection.entries.length;
  byId('active-config').textContent = currentConfigLabel();
  byId('empty-state').hidden = selection.entries.length > 0;
  byId('model-list').replaceChildren(...selection.entries.map(entry => renderModelCard(entry, config)));
}

function toggleModelDashboard(modelId) {
  expandedModelId = expandedModelId === modelId ? null : modelId;
  render();
  const card = document.getElementById(`card-${modelId}`);
  card?.querySelector('[data-action="toggle"]')?.focus({ preventScroll: true });
}

function resetFilters() {
  state = { ...state, query: '', task: 'any', architecture: 'any', modality: 'any' };
  syncControls();
  render();
}

function bindControls() {
  byId('gpu-select').addEventListener('change', event => {
    const gpu = GPU_PRESETS.find(item => item.id === event.target.value);
    state.gpuId = gpu.id;
    if (gpu.vram) state.gpuVramGb = gpu.vram;
    syncControls();
    render();
  });
  byId('vram-input').addEventListener('input', event => {
    const value = Number(event.target.value);
    const valid = Number.isFinite(value) && value >= 1 && value <= 1024;
    event.target.setAttribute('aria-invalid', String(!valid));
    if (!valid) return;
    state.gpuVramGb = value;
    state.gpuId = 'custom';
    syncControls();
    render();
  });

  const bindings = [
    ['quantization-select', 'quantizationId', 'change', String],
    ['context-select', 'contextTokens', 'change', Number],
    ['search-input', 'query', 'input', String],
    ['task-select', 'task', 'change', String],
    ['architecture-select', 'architecture', 'change', String],
    ['modality-select', 'modality', 'change', String],
    ['sort-select', 'sort', 'change', String],
  ];
  for (const [id, key, eventName, cast] of bindings) {
    byId(id).addEventListener(eventName, event => {
      state[key] = cast(event.target.value);
      if (key === 'quantizationId') syncControls();
      render();
    });
  }

  byId('reset-button').addEventListener('click', () => {
    state = { ...DEFAULT_STATE };
    expandedModelId = null;
    syncControls();
    render();
  });
  byId('empty-reset-button').addEventListener('click', resetFilters);
  byId('model-list').addEventListener('click', event => {
    const button = event.target.closest('[data-action="toggle"]');
    if (!button) return;
    const modelId = button.closest('.model-card').id.slice(5);
    toggleModelDashboard(modelId);
  });
  byId('shortlist').addEventListener('click', event => {
    const button = event.target.closest('[data-model-id]');
    if (!button) return;
    document.getElementById(`card-${button.dataset.modelId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const dialog = byId('methodology-dialog');
  byId('methodology-button').addEventListener('click', () => dialog.showModal());
  byId('methodology-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  byId('retry-button').addEventListener('click', loadCatalog);
}

async function loadCatalog() {
  byId('loading-state').hidden = false;
  byId('error-state').hidden = true;
  try {
    const response = await fetch('./models.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const raw = await response.json();
    catalog = parseCatalog(raw);
    state = loadState(localStorage, DEFAULT_STATE, stateOptions());
    populateQuantizations();
    syncControls();
    const families = new Set(catalog.models.map(model => model.family));
    const developers = new Set(catalog.models.map(model => model.developer));
    byId('catalog-stats').textContent = `${catalog.models.length} моделей · ${families.size} семейства · ${developers.size} разработчиков`;
    if (catalog.skipped.length) console.warn('Часть записей каталога пропущена:', catalog.skipped);
    byId('loading-state').hidden = true;
    render();
  } catch (error) {
    catalog = null;
    byId('loading-state').hidden = true;
    byId('personal-dashboard').hidden = true;
    byId('model-list').replaceChildren();
    byId('results-count').textContent = '0';
    byId('error-message').textContent = `Не удалось прочитать models.json. ${error.message}`;
    byId('error-state').hidden = false;
    console.error('Ошибка загрузки каталога:', error);
  }
}

populateGpuOptions();
bindControls();
syncControls();
loadCatalog();
