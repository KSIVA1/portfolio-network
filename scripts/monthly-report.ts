import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const metricNames = ['opportunities', 'clicks', 'arrivals', 'completions'] as const;
const headings = ['source', 'destination', 'placement', 'creative', ...metricNames];
const sites = new Set(['clientops', 'supplycalc', 'commerceprofitlab', 'inboxfornow']);
const keyPattern = /^[a-z][a-z0-9.-]*$/;

type Metric = typeof metricNames[number];
type Key = [source: string, destination: string, placement: string, creative: string];
type Counts = Record<Metric, number | null>;
type Row = { key: Key; counts: Counts };

function parseReport(csv: string): Row[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (header !== headings.join(',')) throw new Error('Expected the report CSV header from reports/TEMPLATE.md');
  if (!lines.length) throw new Error('At least one aggregate row is required');

  const keys = new Set<string>();
  return lines.map((line, index) => {
    const fields = line.split(',');
    const [source, destination, placement, creative] = fields;
    const key: Key = [source, destination, placement, creative];
    const id = key.join(',');
    if (fields.length !== headings.length || !sites.has(source) || !sites.has(destination) ||
        source === destination || !keyPattern.test(placement) || !keyPattern.test(creative) || keys.has(id)) {
      throw new Error(`Invalid or duplicate dimensions on CSV row ${index + 2}`);
    }
    keys.add(id);
    const counts = Object.fromEntries(metricNames.map((metric, offset) => {
      const field = fields[offset + key.length];
      if (field === '' || field === 'NA') return [metric, null];
      const value = Number(field);
      if (!/^\d+$/.test(field) || !Number.isSafeInteger(value)) {
        throw new Error(`Invalid ${metric} count on CSV row ${index + 2}`);
      }
      return [metric, value];
    })) as Counts;
    return { key, counts };
  });
}

function groupRows(rows: Row[], dimensionCount: number): Row[] {
  const groups = new Map<string, Row>();
  for (const { key, counts } of rows) {
    const id = key.slice(0, dimensionCount).join(',');
    const existing = groups.get(id);
    if (!existing) {
      groups.set(id, { key: [...key], counts: { ...counts } });
      continue;
    }
    for (const name of metricNames) {
      const a = existing.counts[name];
      const b = counts[name];
      existing.counts[name] = a !== null && b !== null ? a + b : null;
    }
  }
  return [...groups.values()];
}

function wilson(numerator: number | null, denominator: number | null): string {
  if (numerator === null || denominator === null || denominator < 1 || numerator > denominator) return '—';
  const z = 1.959963984540054;
  const share = numerator / denominator;
  const factor = 1 + z ** 2 / denominator;
  const center = (share + z ** 2 / (2 * denominator)) / factor;
  const half = z * Math.sqrt((share * (1 - share) + z ** 2 / (4 * denominator)) / denominator) / factor;
  const pct = (value: number) => (100 * value).toFixed(1) + '%';
  return `${pct(share)} [${pct(Math.max(0, center - half))}, ${pct(Math.min(1, center + half))}]${denominator < 30 ? ' †' : ''}`;
}

function table(rows: Row[], dimensions: number): string {
  const labels = [...headings.slice(0, dimensions), ...metricNames, 'Click rate', 'Completion rate'];
  return [
    '| ' + labels.join(' | ') + ' |',
    '|' + labels.map(() => '---|').join(''),
    ...rows.map(({ key, counts }) => '| ' + [
      ...key.slice(0, dimensions), ...metricNames.map(name => counts[name] ?? '—'),
      wilson(counts.clicks, counts.opportunities), wilson(counts.completions, counts.arrivals),
    ].join(' | ') + ' |'),
  ].join('\n');
}

function render(month: string, rows: Row[]): string {
  const missing = rows.flatMap(({ key, counts }) => metricNames
    .filter(name => counts[name] === null)
    .map(name => '- ' + key.join(' → ') + `: ${name} unavailable.`));
  return [
    `# Portfolio Network report for ${month}`,
    'Tracked arrivals and completions are attributed. Incremental impact remains unknown. ClientOps click counts are raw.',
    '## Health\nAttach the weekly manifest and version report, build ages, kill switches, campaign expiry and link-check results.',
    '## Source × destination\n' + table(groupRows(rows, 2), 2),
    '## Placement and creative\n' + table(rows, 4),
    '## Uncertainty\nBrackets show the 95% Wilson interval. † indicates a denominator below 30. Rates require comparable numerator and denominator coverage.',
    '## Missing data\n' + (missing.join('\n') || 'All supplied rows include all four metrics.'),
    '## Source guardrails\nAttach the before-and-after task completion counts, Lighthouse deltas and reported errors. Use “unavailable” for baselines without completion data.',
    '## Cost\nRecord Cloudflare build usage, GitHub Actions minutes, Plausible team usage and incremental spend.',
    '## Fairness\nCompare measured opportunity shares with the selector probabilities for matching pages and manifest versions.',
    '## Recommendations\nRecord proposed changes and owner decisions.',
  ].join('\n\n') + '\n';
}

const args = process.argv.slice(2);
const fixture = args.length === 1 && args[0] === '--fixture';
const [month, input, output = 'reports'] = fixture
  ? ['2026-12', 'reports/fixtures/monthly.csv', 'reports']
  : args;
if (!month || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) || !input || args.length > 3) {
  throw new Error('Usage: npm run report -- <YYYY-MM> <normalized.csv> [output-directory], or --fixture');
}
const rows = parseReport(await readFile(input, 'utf8'));
const target = resolve(output);
const prefix = fixture ? 'sample-monthly' : month;
await mkdir(target, { recursive: true });
await writeFile(resolve(target, prefix + '.md'), render(month, rows));
const raw = rows.map(({ key, counts }) => [...key, ...metricNames.map(name => counts[name] ?? 'NA')].join(','));
await writeFile(resolve(target, prefix + '.csv'), [headings.join(','), ...raw].join('\n') + '\n');
console.log(`Wrote ${prefix}.md and ${prefix}.csv to ${target}`);
