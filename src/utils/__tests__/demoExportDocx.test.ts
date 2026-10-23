/**
 * Unit tests for buildDemoDocxBlob in demoExport.ts
 *
 * Verifies that the exported DOCX:
 * 1. Has the standard PKZip magic signature (0x50, 0x4B, 0x03, 0x04).
 * 2. Can be parsed as a valid ZIP archive using JSZip.
 * 3. Contains required OpenXML structures: [Content_Types].xml and word/document.xml.
 * 4. Contains the expected document title, section headings, and line text inside word/document.xml.
 *
 * Run with: npx tsx src/utils/__tests__/demoExportDocx.test.ts
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';
import { buildDemoDocxBlob, buildDemoPdf, buildTextReport } from '../demoExport.js';
import { formatScientificMeasurement, formatScientificTimestamp } from '../scientificPresentation';

afterEach(() => vi.restoreAllMocks());

describe('buildDemoDocxBlob output integrity', () => {
  it('generates a valid DOCX file containing OpenXML structure and report content', async () => {
  console.log('Testing buildDemoDocxBlob output integrity...');

  const title = 'CuFe2O4 Spinel Characterization Report';
  const sections = [
    {
      heading: 'Executive Summary',
      lines: ['Evidence supports CuFe2O4 cubic spinel phase reflections.'],
    },
    {
      heading: 'Validation Gaps',
      lines: ['Phase purity requires Rietveld refinement before confirmation.'],
    },
    {
      heading: 'Empty Section Test',
      lines: [],
    },
  ];

  const blob = await buildDemoDocxBlob(title, sections);
  assert.ok(blob, 'Blob must be returned');
  assert.ok(blob.size > 0, 'Blob size must be greater than 0');

  const arrayBuffer = await blob.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  // 1. Verify standard ZIP archive magic signature (PK\x03\x04)
  assert.equal(buffer[0], 0x50, 'Byte 0 must be P');
  assert.equal(buffer[1], 0x4B, 'Byte 1 must be K');
  assert.equal(buffer[2], 0x03, 'Byte 2 must be 0x03');
  assert.equal(buffer[3], 0x04, 'Byte 3 must be 0x04');
  console.log('  ✓ Verified ZIP magic signature (PK\\x03\\x04)');

  // 2. Parse ZIP archive with JSZip
  const zip = await JSZip.loadAsync(buffer);
  assert.ok(zip, 'JSZip must load buffer successfully');
  console.log('  ✓ Parsed archive successfully as valid ZIP');

  // 3. Verify OpenXML required entries
  const contentTypes = zip.file('[Content_Types].xml');
  assert.ok(contentTypes, '[Content_Types].xml must exist in OpenXML document package');

  const docFile = zip.file('word/document.xml');
  assert.ok(docFile, 'word/document.xml must exist in OpenXML document package');
  console.log('  ✓ Verified OpenXML structural entries ([Content_Types].xml, word/document.xml)');

  // 4. Extract word/document.xml and verify content
  const docXml = await docFile.async('text');
  expect(docXml.includes('CuFe2O4 Spinel Characterization Report')).toBe(true);
  expect(docXml.includes('Executive Summary')).toBe(true);
  expect(docXml.includes('Evidence supports CuFe2O4 cubic spinel phase reflections.')).toBe(true);
  expect(docXml.includes('Validation Gaps')).toBe(true);
  expect(docXml.includes('Phase purity requires Rietveld refinement before confirmation.')).toBe(true);
  expect(docXml.includes('DIFARYX')).toBe(true);
  });
});

describe('Existing document export fidelity', () => {
  const sections = [{ heading: 'Recorded measurements', lines: ['Original precision remains in the structured projection: 35.51772583333333'],
    table: { headers: ['Feature', 'Position (eV)', 'Intensity (recorded scale)', 'FWHM (eV)'], rows: [['Recorded feature', '952.60', '35.52', '8.90']], note: 'Presentation only; uncertainty is not established.' } }];

  it('uses a real Markdown hierarchy/table without duplicating full-precision display prose', () => {
    const text = buildTextReport({ filenameBase: 'read-only-contract', title: 'CuFe₂O₄ report preview', sections });
    expect(text).toContain('# CuFe₂O₄ report preview'); expect(text).toContain('## Recorded measurements');
    expect(text).toContain('| Recorded feature | 952.60 | 35.52 | 8.90 |'); expect(text).toContain('UTC');
    expect(text).not.toContain('35.51772583333333'); expect(sections[0].lines[0]).toContain('35.51772583333333');
  });
  it('emits native DOCX cells and repeating headers while preserving unicode source text', async () => {
    const blob = await buildDemoDocxBlob('CuFe₂O₄ report preview', sections);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer()); const xml = await zip.file('word/document.xml')!.async('text');
    expect(xml).toContain('<w:tbl>'); expect(xml).toContain('<w:tblHeader'); expect(xml).toContain('<w:cantSplit');
    expect(xml).toContain('CuFe₂O₄'); expect(xml).toContain('35.52'); expect(xml).not.toContain('35.51772583333333');
    expect(xml).toContain('Presentation only'); expect(xml).toContain('UTC'); expect(xml).toContain('<w:keepNext');
  });
  it('builds a paginated PDF with the existing embedded Unicode font and read-only table input', async () => {
    const font = await readFile('public/fonts/Inter-variable.ttf');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(font));
    const before = JSON.stringify(sections);
    const long = { ...sections[0], table: { ...sections[0].table, rows: Array.from({ length: 70 }, (_, i) => [`Row ${i}`, '952.60', '35.52', '8.90']) } };
    const pdf = await buildDemoPdf('CuFe₂O₄ report preview', [long]);
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1); expect(pdf.output().startsWith('%PDF-')).toBe(true);
    expect(pdf.getFontList()).toHaveProperty('Inter'); expect(JSON.stringify(sections)).toBe(before);
  });
  it('fails a missing report font instead of silently generating damaged scientific glyphs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 404 }));
    await expect(buildDemoPdf('Source report', sections)).rejects.toThrow('font could not be loaded');
  });
  it('formats display values without changing source numbers or claiming uncertainty', () => {
    const raw = 35.51772583333333;
    expect(formatScientificMeasurement(raw)).toBe('35.52'); expect(raw).toBe(35.51772583333333);
    expect(formatScientificMeasurement(952.6)).toBe('952.60'); expect(formatScientificMeasurement(8.900137531474911)).toBe('8.90');
    expect(formatScientificMeasurement(0.00001234)).toBe('1.23e-5'); expect(formatScientificMeasurement(12345678)).toBe('1.23e+7');
    expect(formatScientificMeasurement(undefined)).toBe('Not recorded'); expect(formatScientificMeasurement(NaN)).toBe('Not recorded');
    expect(formatScientificMeasurement(-0)).toBe('0.00'); expect(formatScientificTimestamp('bad')).toBe('Time unavailable');
    expect(formatScientificTimestamp('2026-10-15T01:47:22.381Z')).toBe('15 Oct 2026, 01:47:22.381 UTC');
  });
});
