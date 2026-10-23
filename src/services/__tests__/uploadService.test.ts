import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import {
  uploadRawData,
  SessionUploadQuotaError,
  isSessionUploadQuotaError,
} from '../uploadService';
import * as featureToggle from '../../utils/featureToggle';
import { computeSha256FromBlob } from '../../utils/cryptoSha256';

class MockFileReader {
  result: string | ArrayBuffer | null = null;
  error: any = null;
  onload: ((this: MockFileReader, ev: any) => any) | null = null;
  onerror: ((this: MockFileReader, ev: any) => any) | null = null;

  readAsText(blob: Blob): void {
    Promise.resolve().then(async () => {
      try {
        if (typeof blob.text === 'function') {
          this.result = await blob.text();
        } else {
          this.result = '';
        }
        if (typeof this.onload === 'function') {
          this.onload.call(this, {} as any);
        }
      } catch (err) {
        this.error = err;
        if (typeof this.onerror === 'function') {
          this.onerror.call(this, {} as any);
        }
      }
    });
  }
}

describe('uploadService: Session Quota and Fallback Handling', () => {
  let originalFetch: typeof global.fetch;
  let originalFileReader: typeof globalThis.FileReader;

  beforeAll(() => {
    originalFileReader = globalThis.FileReader;
    (globalThis as any).FileReader = MockFileReader;
  });

  afterAll(() => {
    if (originalFileReader !== undefined) {
      (globalThis as any).FileReader = originalFileReader;
    } else {
      delete (globalThis as any).FileReader;
    }
  });

  beforeEach(() => {
    originalFetch = global.fetch;
    // Default to real backend enabled for these tests
    vi.spyOn(featureToggle, 'isRealBackendEnabled').mockReturnValue(true);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const sampleCsvContent = `2theta,intensity
10.0,100
20.0,250
30.0,400
40.0,800
50.0,300
60.0,150
70.0,100
80.0,50
90.0,25
100.0,10
`;

  const createDummyFile = (filename = 'sample_xrd.csv', content = sampleCsvContent): File => {
    return new File([content], filename, { type: 'text/csv' });
  };

  // Requirement A, B, C: HTTP 429 quota handling
  it('A & B: HTTP 429 does not invoke local fallback and does not produce an UploadedSignalRun', async () => {
    const quotaResponseBody = {
      detail: {
        errorCode: 'SESSION_UPLOAD_QUOTA_EXCEEDED',
        message: 'Anonymous session upload limit of 5 files reached. Please refresh or create a new session.',
        details: {},
      },
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => quotaResponseBody,
    } as unknown as Response);

    const file = createDummyFile('test_sample.csv');

    // Must reject and NOT return an UploadedSignalRun
    await expect(uploadRawData(file, 'XRD')).rejects.toThrow();
  });

  it('C: Quota error information remains observable by the UI caller as SessionUploadQuotaError', async () => {
    const quotaResponseBody = {
      detail: {
        errorCode: 'SESSION_UPLOAD_QUOTA_EXCEEDED',
        message: 'Anonymous session upload limit of 5 files reached. Please refresh or create a new session.',
        details: {},
      },
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => quotaResponseBody,
    } as unknown as Response);

    const file = createDummyFile('test_sample.csv');

    let caughtError: unknown = null;
    try {
      await uploadRawData(file, 'XRD');
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).not.toBeNull();
    expect(isSessionUploadQuotaError(caughtError)).toBe(true);
    expect(caughtError).toBeInstanceOf(SessionUploadQuotaError);

    const quotaError = caughtError as SessionUploadQuotaError;
    expect(quotaError.status).toBe(429);
    expect(quotaError.code).toBe('SESSION_UPLOAD_QUOTA_EXCEEDED');
    expect(quotaError.message).toBe(
      'Anonymous session upload limit of 5 files reached. Please refresh or create a new session.'
    );
  });

  it('C (fallback formatting): Handles string-based 429 detail gracefully', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ detail: 'Rate limit hit' }),
    } as unknown as Response);

    const file = createDummyFile('test_sample.csv');

    let caughtError: unknown = null;
    try {
      await uploadRawData(file, 'XRD');
    } catch (err) {
      caughtError = err;
    }

    expect(isSessionUploadQuotaError(caughtError)).toBe(true);
    const quotaError = caughtError as SessionUploadQuotaError;
    expect(quotaError.status).toBe(429);
    expect(quotaError.message).toBe('Rate limit hit');
  });

  // Requirement D: Network / Offline fallback behavior
  it('D: Existing network failure falls back to local parsing and produces an UploadedSignalRun', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch (Network unreachable)'));

    const file = createDummyFile('sample_xrd.csv');
    const result = await uploadRawData(file, 'XRD');

    expect(result).toBeDefined();
    expect(result.id).toBeDefined();
    expect(result.technique).toBe('XRD');
    expect(result.points.length).toBeGreaterThan(0);
    expect(result.fileName).toBe('sample_xrd.csv');
  });

  it('D: Offline mode with backend disabled immediately uses local parser', async () => {
    vi.spyOn(featureToggle, 'isRealBackendEnabled').mockReturnValue(false);
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy;

    const file = createDummyFile('sample_xrd.csv');
    const result = await uploadRawData(file, 'XRD');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result).toBeDefined();
    expect(result.technique).toBe('XRD');
    expect(result.points.length).toBeGreaterThan(0);
  });

  // Requirement E: Successful backend upload behavior and SHA-256 lineage propagation
  it('E & WEB-LINEAGE-R1: Backend HTTP success maps exact datasetSha256 onto returned UploadedSignalRun', async () => {
    const testSha256 = await computeSha256FromBlob(createDummyFile());
    const backendResponseData = {
      success: true,
      fileId: 'file-12345',
      technique: 'XRD',
      datasetSha256: testSha256,
      metadata: {
        fileName: 'backend_sample.csv',
        fileSize: 1024,
        sessionId: 'session-abc-123',
        datasetSha256: testSha256,
      },
      x: [10,20,30,40,50,60,70,80,90,100],
      y: [100,250,400,800,300,150,100,50,25,10],
      message: 'XRD analysis completed successfully.',
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => backendResponseData,
    } as unknown as Response);

    const file = createDummyFile('backend_sample.csv');
    const result = await uploadRawData(file, 'XRD');

    expect(result).toBeDefined();
    expect(result.fileName).toBe('backend_sample.csv');
    expect(result.technique).toBe('XRD');
    expect(result.points).toEqual([
      { x: 10.0, y: 100.0 },
      { x: 20.0, y: 250.0 },
      { x: 30.0, y: 400.0 },
      { x: 40.0, y: 800.0 },
      { x: 50, y: 300 }, { x: 60, y: 150 }, { x: 70, y: 100 },
      { x: 80, y: 50 }, { x: 90, y: 25 }, { x: 100, y: 10 },
    ]);
    // Verifies exact SHA-256 is preserved without reformatting or regeneration
    expect(result.datasetSha256).toBe(testSha256);
  });

  it('R2: Backend response without a hash retains the independently computed source-byte hash', async () => {
    const backendResponseData = {
      success: true,
      fileId: 'file-12345',
      technique: 'XRD',
      metadata: {
        fileName: 'backend_sample.csv',
        fileSize: 1024,
      },
      x: [10.0, 20.0],
      y: [100.0, 200.0],
    };

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => backendResponseData,
    } as unknown as Response);

    const file = createDummyFile('backend_sample.csv');
    const result = await uploadRawData(file, 'XRD');

    expect(result.datasetSha256).toBe(await computeSha256FromBlob(file));
    expect(result.parserExecution?.origin).toBe('local_fallback'); // Truncated response cannot claim parity.
  });

  it('WEB-LINEAGE-R1: Network fallback does NOT fabricate datasetSha256', async () => {
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const file = createDummyFile('sample_xrd.csv');
    const result = await uploadRawData(file, 'XRD');

    expect(result).toBeDefined();
    expect(result.datasetSha256).toBe(await computeSha256FromBlob(file));
  });

  it('WEB-LINEAGE-R1: Two different backend uploads preserve distinct SHA-256 digests', async () => {
    const file1 = createDummyFile('file1.csv');
    const file2 = createDummyFile('file2.csv', sampleCsvContent.replace('10.0,100','10.0,101'));
    const sha1 = await computeSha256FromBlob(file1);
    const sha2 = await computeSha256FromBlob(file2);

    global.fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          datasetSha256: sha1,
          x: [10, 20],
          y: [1, 2],
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          datasetSha256: sha2,
          x: [10, 20],
          y: [3, 4],
        }),
      } as unknown as Response);

    const run1 = await uploadRawData(file1, 'XRD');
    const run2 = await uploadRawData(file2, 'XRD');

    expect(run1.datasetSha256).toBe(sha1);
    expect(run2.datasetSha256).toBe(sha2);
    expect(run1.datasetSha256).not.toBe(run2.datasetSha256);
  });
});
