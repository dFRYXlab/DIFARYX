import { describe, expect, it } from 'vitest';
import { resolvePublicDemoUrl } from '../publicDemoLink';

describe('separately configured public demo URL', () => {
  it('accepts explicit credential-free https and loopback http URLs', () => {
    expect(resolvePublicDemoUrl('https://demo.example.test/dashboard?mode=demo'))
      .toBe('https://demo.example.test/dashboard?mode=demo');
    expect(resolvePublicDemoUrl('http://localhost:5173/dashboard?mode=demo'))
      .toBe('http://localhost:5173/dashboard?mode=demo');
    expect(resolvePublicDemoUrl('http://127.0.0.1:4173/')).toBe('http://127.0.0.1:4173/');
  });

  it('rejects missing, malformed, credentialed, unsafe or non-loopback http values', () => {
    for (const value of [
      undefined,
      '',
      '   ',
      'not a url',
      'javascript:alert(1)',
      'ftp://demo.example.test/',
      'http://demo.example.test/',
      '//demo.example.test/',
      'https://user:secret@demo.example.test/',
    ]) {
      expect(resolvePublicDemoUrl(value)).toBeNull();
    }
  });
});
