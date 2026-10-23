import { describe, expect, it } from 'vitest';
import { parseUploadedSignalText } from '../uploadedSignalRuns';

const rows = Array.from({ length: 10 }, (_, i) => `${10 + i},${100 + i},${900 + i}`);
describe('Batch 2 source column integrity', () => {
  it.each(['10,,999', '10,bad,999', 'bad,100,999', 'bad,bad,bad'])('rejects malformed numeric row without shifting columns: %s', (row) => {
    const parsed = parseUploadedSignalText('xrd.csv', [...rows, row].join('\n'));
    expect(parsed.ok).toBe(false);
  });
  it.each(['csv', 'txt', 'xy', 'dat'])('reads real UTF-8 %s text with headers', (extension) => {
    const bytes = new TextEncoder().encode(`\uFEFF2theta,intensity,third\n${rows.join('\n')}`);
    const parsed = parseUploadedSignalText(`xrd.${extension}`, new TextDecoder().decode(bytes));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.points).toEqual(rows.map((_, i) => ({ x: 10 + i, y: 100 + i })));
  });
  it.each([',', ';', '\t', ' '])('preserves supported separator %j', (separator) => {
    expect(parseUploadedSignalText('xrd.txt', rows.join('\n').replaceAll(',', separator)).ok).toBe(true);
  });
  it.each(['', 'nonnumeric', Array.from({ length: 10 }, (_, i) => String(i)).join('\n')])('rejects empty, nonnumeric or one-column input', (text) => {
    expect(parseUploadedSignalText('xrd.txt', text).ok).toBe(false);
  });
  it('retains duplicate and unsorted axes in source order', () => {
    const parsed = parseUploadedSignalText('xrd.xy', ['20 4', '10 8', '20 9', ...rows].join('\n'));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.points.slice(0, 3)).toEqual([{ x: 20, y: 4 }, { x: 10, y: 8 }, { x: 20, y: 9 }]);
  });
});
