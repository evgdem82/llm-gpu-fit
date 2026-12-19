import { calculateMemory } from './calculator.js';

const STATUS_RANK = { comfortable: 0, tight: 1, check: 2, unfit: 3 };
const SIZE_GROUPS = [
  { id: 'up-to-8', label: '≤8B', matches: value => value <= 8 },
  { id: '8-to-20', label: '>8–20B', matches: value => value > 8 && value <= 20 },
  { id: '20-to-40', label: '>20–40B', matches: value => value > 20 && value <= 40 },
  { id: 'over-40', label: '>40B', matches: value => value > 40 },
];

const isText = value => typeof value === 'string' && value.trim().length > 0;

export function isQuantizationSupported(quantization, gpuId) {
  const requiredSeries = quantization?.requires_gpu_series;
  if (!requiredSeries) return true;
  if (requiredSeries === 'rtx-50') return typeof gpuId === 'string' && gpuId.startsWith('rtx-5');
  return false;
}

function getModelError(model) {
  if (!model || typeof model !== 'object') return 'Запись не является объектом';
  for (const field of ['id', 'name', 'developer', 'family', 'architecture', 'description_ru']) {
    if (!isText(model[field])) return `Поле ${field} не заполнено`;
  }
  if (!Number.isFinite(model.context_tokens) || model.context_tokens <= 0) return 'Некорректный контекст';
  if (!Array.isArray(model.capabilities) || !Array.isArray(model.modalities?.input)) return 'Некорректные возможности';
  if (!isText(model.license?.name) || !isText(model.source?.repo)) return 'Нет лицензии или источника';
  if (!/^https:\/\/huggingface\.co\//.test(model.source?.url || '')) return 'Некорректная ссылка источника';
  const memory = calculateMemory(model, {
    gpuVramGb: 12,
    contextTokens: 8192,
    bitsPerWeight: 4.8,
    weightOverheadFactor: 1,
  });
  if (memory.status === 'check') return 'Неполные параметры расчёта';
  if (!Number.isFinite(model.parameters.active_b) || model.parameters.active_b <= 0) return 'Некорректные active_b';
  if (model.parameters.active_b > model.parameters.total_b + 0.002) return 'active_b больше total_b';
  return null;
}

export function parseCatalog(raw) {
  if (!raw || !Array.isArray(raw.models) || !Array.isArray(raw.quantization_presets)) {
    throw new Error('Не удалось прочитать каталог моделей');
  }
  if (raw.model_count !== raw.models.length) {
    throw new Error('Не удалось прочитать каталог моделей: model_count не совпадает с числом записей');
  }
  if (!raw.calculator_defaults || !Number.isFinite(raw.calculator_defaults.weight_overhead_factor)) {
    throw new Error('Не удалось прочитать каталог моделей: нет параметров калькулятора');
  }

  const ids = raw.models.map(model => model?.id);
  const repos = raw.models.map(model => model?.source?.repo);
  if (new Set(ids).size !== ids.length || new Set(repos).size !== repos.length) {
    throw new Error('Не удалось прочитать каталог моделей: обнаружены дубликаты');
  }

  const models = [];
  const skipped = [];
  for (const model of raw.models) {
    const reason = getModelError(model);
    if (reason) skipped.push({ id: model?.id || 'без id', reason });
    else models.push(model);
  }

  return {
    metadata: raw.metadata || {},
    defaults: raw.calculator_defaults,
    quantizations: raw.quantization_presets,
    models,
    skipped,
  };
}

function matchesFilters(model, config) {
  const haystack = `${model.name} ${model.developer} ${model.family}`.toLocaleLowerCase('ru');
  const query = (config.query || '').trim().toLocaleLowerCase('ru');
  if (query && !haystack.includes(query)) return false;
  if (config.task && config.task !== 'any' && !model.capabilities.includes(config.task)) return false;
  if (config.modality && config.modality !== 'any' && !model.modalities.input.includes(config.modality)) return false;

  const architecture = config.architecture || 'any';
  if (architecture === 'hybrid' && !model.architecture.startsWith('hybrid')) return false;
  if (architecture === 'moe' && !model.architecture.includes('moe')) return false;
  if (architecture === 'dense' && model.architecture !== 'dense') return false;
  return true;
}

function compareEntries(a, b, sort) {
  if (sort === 'name') return a.model.name.localeCompare(b.model.name, 'ru');
  if (sort === 'parameters') {
    return a.model.parameters.total_b - b.model.parameters.total_b
      || a.model.name.localeCompare(b.model.name, 'ru');
  }
  if (sort === 'vram') {
    return (a.memory.requiredVramGb ?? Infinity) - (b.memory.requiredVramGb ?? Infinity)
      || a.model.name.localeCompare(b.model.name, 'ru');
  }
  return STATUS_RANK[a.memory.status] - STATUS_RANK[b.memory.status]
    || (a.memory.requiredVramGb ?? Infinity) - (b.memory.requiredVramGb ?? Infinity)
    || a.model.name.localeCompare(b.model.name, 'ru');
}

function countStatuses(entries) {
  const counts = { comfortable: 0, tight: 0, check: 0, unfit: 0 };
  for (const { memory } of entries) counts[memory.status] += 1;
  return counts;
}

export function selectCatalog(models, config) {
  const filteredModels = models.filter(model => matchesFilters(model, config));
  const entries = filteredModels
    .map(model => ({ model, memory: calculateMemory(model, config) }))
    .sort((a, b) => compareEntries(a, b, config.sort || 'status'));
  const counts = countStatuses(entries);

  const quantAvailability = (config.quantizations || []).map(quantization => {
    const quantEntries = filteredModels.map(model => ({
      model,
      memory: calculateMemory(model, { ...config, bitsPerWeight: quantization.bits_per_weight }),
    }));
    const quantCounts = countStatuses(quantEntries);
    return {
      id: quantization.id,
      label: quantization.label,
      count: quantCounts.comfortable + quantCounts.tight,
      total: filteredModels.length,
    };
  });

  const sizeDistribution = SIZE_GROUPS.map(group => ({
    id: group.id,
    label: group.label,
    count: filteredModels.filter(model => group.matches(model.parameters.total_b)).length,
  }));

  return { entries, counts, quantAvailability, sizeDistribution };
}
