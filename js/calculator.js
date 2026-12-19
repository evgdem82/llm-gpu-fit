export const CONTEXT_OPTIONS = [4096, 8192, 16384, 32768, 65536, 131072, 262144];

const isNonNegative = value => Number.isFinite(value) && value >= 0;
const isPositive = value => Number.isFinite(value) && value > 0;

/**
 * Оценивает VRAM в десятичных GB. KV-кэш считается FP16, batch size 1.
 * Неполные данные никогда не заменяются предположениями.
 */
export function calculateMemory(model, config) {
  const totalB = model?.parameters?.total_b;
  const runtimeGb = model?.memory_estimation?.runtime_overhead_gb;
  const kv = model?.memory_estimation?.kv_cache;
  const fullBytes = kv?.full_attention_bytes_per_token_fp16;
  const slidingBytes = kv?.sliding_attention_bytes_per_token_fp16 ?? 0;
  const slidingWindow = kv?.sliding_window_tokens;

  if (
    !isPositive(totalB)
    || !isPositive(config?.bitsPerWeight)
    || !isPositive(config?.weightOverheadFactor)
    || !isPositive(config?.contextTokens)
    || !isPositive(config?.gpuVramGb)
    || !isNonNegative(runtimeGb)
    || !isNonNegative(fullBytes)
    || !isNonNegative(slidingBytes)
    || (slidingWindow !== null && slidingWindow !== undefined && !isNonNegative(slidingWindow))
  ) {
    return { status: 'check' };
  }

  const weightsGb = totalB * config.bitsPerWeight / 8 * config.weightOverheadFactor;
  const effectiveSlidingWindow = slidingWindow ?? config.contextTokens;
  const kvBytes = fullBytes * config.contextTokens
    + slidingBytes * Math.min(config.contextTokens, effectiveSlidingWindow);
  const kvGb = kvBytes / 1e9;
  const requiredVramGb = weightsGb + kvGb + runtimeGb;
  const utilization = requiredVramGb / config.gpuVramGb;
  const status = utilization <= 0.75
    ? 'comfortable'
    : utilization <= 0.95
      ? 'tight'
      : 'unfit';

  return {
    weightsGb,
    kvGb,
    runtimeGb,
    requiredVramGb,
    remainingVramGb: Math.max(config.gpuVramGb - requiredVramGb, 0),
    deficitGb: Math.max(requiredVramGb - config.gpuVramGb, 0),
    utilization,
    status,
  };
}

export function getContextSeries(model, config) {
  if (!isPositive(model?.context_tokens)) return [];
  return CONTEXT_OPTIONS
    .filter(contextTokens => contextTokens <= model.context_tokens)
    .map(contextTokens => ({
      contextTokens,
      ...calculateMemory(model, { ...config, contextTokens }),
    }));
}

export function getMaxCalculatedContext(model, config) {
  const fitting = getContextSeries(model, config)
    .filter(point => point.utilization <= 0.95);
  return fitting.length ? fitting.at(-1).contextTokens : null;
}

export function getMemorySegments(memory) {
  if (!memory || memory.status === 'check') return [];
  return ['weightsGb', 'kvGb', 'runtimeGb', 'remainingVramGb']
    .map(key => ({ key, value: memory[key] }));
}
