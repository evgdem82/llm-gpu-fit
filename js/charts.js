import {
  calculateMemory,
  getContextSeries,
  getMaxCalculatedContext,
  getMemorySegments,
} from './calculator.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SEGMENT_LABELS = {
  weightsGb: 'Веса',
  kvGb: 'KV-кэш',
  runtimeGb: 'Runtime',
  remainingVramGb: 'Свободно',
};
export const STATUS_LABELS = {
  comfortable: 'Комфортно',
  tight: 'Впритык',
  unfit: 'Не поместится',
  check: 'Требует проверки',
};
let chartSequence = 0;

export function formatGb(value) {
  if (!Number.isFinite(value)) return 'нет данных';
  if (value > 0 && value < 0.1) return `${value.toFixed(2)} GB`;
  return `${value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} GB`;
}

export function formatContext(value) {
  if (!Number.isFinite(value)) return 'нет данных';
  return `${Math.round(value / 1024)}K`;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement(tag, attributes = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createMemoryBar(memory, gpuVramGb) {
  const wrapper = element('div', 'memory-visual');
  if (memory.status === 'check') {
    wrapper.append(element('p', 'empty-copy', 'Недостаточно данных для расчёта VRAM.'));
    return wrapper;
  }

  const scale = Math.max(gpuVramGb, memory.requiredVramGb, 0.001);
  const barWrap = element('div', 'memory-bar-wrap');
  const bar = element('div', 'memory-bar');
  const segments = getMemorySegments(memory);
  for (const segment of segments) {
    const part = element('div', `memory-segment ${segment.key}`);
    part.style.width = `${segment.value / scale * 100}%`;
    part.title = `${SEGMENT_LABELS[segment.key]}: ${formatGb(segment.value)}`;
    bar.append(part);
  }
  barWrap.append(bar);

  if (memory.deficitGb > 0) {
    const marker = element('span', 'gpu-marker');
    marker.style.left = `${gpuVramGb / scale * 100}%`;
    marker.title = `Ёмкость GPU: ${formatGb(gpuVramGb)}`;
    barWrap.append(marker);
  }

  const legend = element('div', 'memory-legend');
  for (const segment of segments) {
    const item = element('span');
    item.append(element('i', `legend-dot ${segment.key}`));
    item.append(document.createTextNode(`${SEGMENT_LABELS[segment.key]} ${formatGb(segment.value)}`));
    legend.append(item);
  }
  if (memory.deficitGb > 0) legend.append(element('span', '', `Дефицит ${formatGb(memory.deficitGb)}`));

  const accessibleText = segments
    .map(segment => `${SEGMENT_LABELS[segment.key]} ${formatGb(segment.value)}`)
    .join(', ');
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', `${accessibleText}. Ёмкость GPU ${formatGb(gpuVramGb)}.`);
  wrapper.append(barWrap, legend);
  return wrapper;
}

export function createCountBars(items) {
  const wrapper = element('div', 'horizontal-chart');
  const maximum = Math.max(1, ...items.map(item => item.count));
  for (const item of items) {
    const row = element('div', 'bar-row');
    const label = element('div', 'bar-row-label');
    label.append(element('span', '', item.label), element('strong', '', `${item.count} из ${item.total}`));
    const track = element('div', 'bar-track');
    const fill = element('div', 'bar-fill');
    fill.style.width = `${item.count / maximum * 100}%`;
    fill.hidden = item.count === 0;
    track.append(fill);
    track.setAttribute('aria-hidden', 'true');
    row.append(label, track);
    wrapper.append(row);
  }
  return wrapper;
}

export function createQuantComparison(model, config, quantizations) {
  const wrapper = element('div', 'quant-comparison');
  const results = quantizations.map(quantization => ({
    quantization,
    memory: calculateMemory(model, { ...config, bitsPerWeight: quantization.bits_per_weight }),
  }));
  const maximum = Math.max(config.gpuVramGb, ...results.map(result => result.memory.requiredVramGb || 0), 0.001);

  for (const { quantization, memory } of results) {
    const row = element('div', `quant-result ${memory.status}`);
    const head = element('div', 'quant-result-head');
    const shortLabel = quantization.label.split('/')[0].trim();
    head.append(
      element('span', '', shortLabel),
      element('strong', '', `${formatGb(memory.requiredVramGb)} · ${STATUS_LABELS[memory.status]}`),
    );
    const track = element('div', 'bar-track');
    const fill = element('div', 'bar-fill');
    fill.style.width = `${(memory.requiredVramGb || 0) / maximum * 100}%`;
    track.append(fill);
    track.setAttribute('aria-hidden', 'true');
    row.append(head, track);
    wrapper.append(row);
  }
  return wrapper;
}

function createContextTable(series) {
  const details = element('details', 'chart-table');
  details.append(element('summary', '', 'Таблица значений графика'));
  const table = element('table');
  const head = element('thead');
  const headRow = element('tr');
  for (const label of ['Контекст', 'Веса', 'KV-кэш', 'Итого', 'Статус']) headRow.append(element('th', '', label));
  head.append(headRow);
  const body = element('tbody');
  for (const point of series) {
    const row = element('tr');
    for (const value of [
      formatContext(point.contextTokens),
      formatGb(point.weightsGb),
      formatGb(point.kvGb),
      formatGb(point.requiredVramGb),
      STATUS_LABELS[point.status],
    ]) row.append(element('td', '', value));
    body.append(row);
  }
  table.append(head, body);
  details.append(table);
  return details;
}

export function createContextPanel(model, config) {
  chartSequence += 1;
  const wrapper = element('div', 'chart-wrap');
  const series = getContextSeries(model, config);
  const maximumContext = getMaxCalculatedContext(model, config);
  const summary = element('p', 'detail-summary');
  const maxText = maximumContext === null
    ? 'Ни один из предложенных вариантов контекста не помещается по текущей оценке.'
    : `Максимальный расчётный контекст: ${formatContext(maximumContext)} токенов.`;
  summary.append(element('span', 'max-context', maxText));
  wrapper.append(summary);

  if (!series.length) {
    wrapper.append(element('p', 'empty-copy', 'Нет точек для построения графика.'));
    return wrapper;
  }
  if (config.contextTokens > model.context_tokens) {
    wrapper.append(element('p', 'context-warning', `Выбранный контекст превышает заявленный максимум ${formatContext(model.context_tokens)}.`));
  }

  const width = 640;
  const height = 260;
  const margin = { left: 52, right: 22, top: 26, bottom: 46 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const maximumRequired = Math.max(...series.map(point => point.requiredVramGb));
  const yMaximum = Math.max(config.gpuVramGb, maximumRequired, 0.001) * 1.1;
  const xMaximum = series.at(-1).contextTokens;
  const x = tokens => margin.left + tokens / xMaximum * plotWidth;
  const y = gb => margin.top + plotHeight - gb / yMaximum * plotHeight;
  const titleId = `chart-title-${chartSequence}`;
  const descriptionId = `chart-description-${chartSequence}`;
  const svg = svgElement('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'context-svg',
    role: 'img',
    'aria-labelledby': `${titleId} ${descriptionId}`,
  });
  svg.append(
    svgElement('title', { id: titleId }, `Контекст и расчёт VRAM: ${model.name}`),
    svgElement('desc', { id: descriptionId }, 'Линия памяти растёт с контекстом. Пунктирная линия показывает ёмкость видеокарты. Все значения доступны в таблице ниже.'),
  );

  for (let step = 0; step <= 4; step += 1) {
    const value = yMaximum * step / 4;
    const lineY = y(value);
    svg.append(
      svgElement('line', { x1: margin.left, y1: lineY, x2: width - margin.right, y2: lineY, class: 'chart-grid' }),
      svgElement('text', { x: margin.left - 8, y: lineY + 4, 'text-anchor': 'end', class: 'chart-axis-text' }, `${value.toFixed(1)} GB`),
    );
  }

  const gpuY = y(config.gpuVramGb);
  svg.append(
    svgElement('line', { x1: margin.left, y1: gpuY, x2: width - margin.right, y2: gpuY, class: 'chart-gpu-line' }),
    svgElement('text', { x: width - margin.right, y: gpuY - 7, 'text-anchor': 'end', class: 'chart-axis-text' }, `GPU ${formatGb(config.gpuVramGb)}`),
  );

  const points = series.map(point => `${x(point.contextTokens)},${y(point.requiredVramGb)}`).join(' ');
  svg.append(svgElement('polyline', { points, class: 'chart-memory-line' }));
  for (const point of series) {
    const pointX = x(point.contextTokens);
    const pointY = y(point.requiredVramGb);
    svg.append(
      svgElement('circle', { cx: pointX, cy: pointY, r: 4, class: 'chart-point' }),
      svgElement('text', { x: pointX, y: height - 18, 'text-anchor': 'middle', class: 'chart-axis-text' }, formatContext(point.contextTokens)),
    );
  }
  svg.append(svgElement('text', { x: width / 2, y: height - 1, 'text-anchor': 'middle', class: 'chart-axis-text' }, 'Контекст, токены'));

  wrapper.append(svg, createContextTable(series));
  return wrapper;
}
