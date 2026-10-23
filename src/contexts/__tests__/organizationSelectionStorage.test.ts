import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberOrganizationSelection } from '../organizationSelectionStorage';
import { userIdForOrganization } from '../../services/api/webSession';
vi.mock('../../services/api/webSession', () => ({ userIdForOrganization: vi.fn() }));
const key = (user: string, org: string) => `difaryx-records:v1:user:${user}:org:${org}:difaryx-active-organization-id:v1`;
beforeEach(() => {
  localStorage.clear();
  vi.mocked(userIdForOrganization).mockImplementation(org => ({ a1: 'user-a1', a2: 'user-a2' }[org] ?? null));
});
describe('organization reload selection is presentation only and account scoped', () => {
  it('restores the latest selection regardless of which authorized membership the session restores first', () => {
    rememberOrganizationSelection(['a1', 'a2'], 'a2');
    expect(localStorage.getItem(key('user-a1', 'a1'))).toBe('a2');
    expect(localStorage.getItem(key('user-a2', 'a2'))).toBe('a2');
    rememberOrganizationSelection(['a2', 'a1'], 'a1');
    expect(localStorage.getItem(key('user-a2', 'a2'))).toBe('a1');
  });
  it('does not write foreign memberships, unverified users or Demo hints', () => {
    localStorage.setItem(key('user-b', 'b'), 'b');
    localStorage.setItem('difaryx-active-organization-id:v1', 'demo');
    rememberOrganizationSelection(['a1', 'a2'], 'b');
    expect(localStorage.length).toBe(2);
    rememberOrganizationSelection(['a1', 'unverified'], 'a1');
    expect(localStorage.getItem(key('user-b', 'b'))).toBe('b');
    expect(localStorage.getItem('difaryx-active-organization-id:v1')).toBe('demo');
    expect(localStorage.length).toBe(3);
  });
  it('clears only this account selection hints and tolerates unavailable browser storage', () => {
    rememberOrganizationSelection(['a1', 'a2'], 'a2');
    rememberOrganizationSelection(['a1', 'a2'], null);
    expect(localStorage.length).toBe(0);
    expect(() => rememberOrganizationSelection(['a1'], 'a1', { setItem() { throw new Error('quota'); } } as unknown as Storage)).not.toThrow();
  });
});
