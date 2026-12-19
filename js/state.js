export const STORAGE_KEY = 'llm-gpu-fit:v1';

const ENUM_OPTIONS = {
  gpuId: 'gpuIds',
  quantizationId: 'quantizationIds',
  task: 'tasks',
  architecture: 'architectures',
  modality: 'modalities',
  sort: 'sorts',
};

export function sanitizeState(candidate, defaults, options) {
  const result = { ...defaults };
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return result;

  if (Number.isFinite(candidate.gpuVramGb) && candidate.gpuVramGb >= 1 && candidate.gpuVramGb <= 1024) {
    result.gpuVramGb = candidate.gpuVramGb;
  }
  if (options.contextTokens.includes(candidate.contextTokens)) {
    result.contextTokens = candidate.contextTokens;
  }
  if (typeof candidate.query === 'string') result.query = candidate.query.slice(0, 200);

  for (const [field, optionName] of Object.entries(ENUM_OPTIONS)) {
    if (options[optionName]?.includes(candidate[field])) result[field] = candidate[field];
  }
  return result;
}

export function loadState(storage, defaults, options) {
  try {
    return sanitizeState(JSON.parse(storage.getItem(STORAGE_KEY)), defaults, options);
  } catch {
    return { ...defaults };
  }
}

export function saveState(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
