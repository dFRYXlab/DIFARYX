import { userIdForOrganization } from '../services/api/webSession';

const legacyKey = 'difaryx-active-organization-id:v1';
/** The server may restore any first membership; keep its selection hint consistent across this account's authorized memberships. */
export function rememberOrganizationSelection(organizationIds: string[], selectedId: string | null, storage: Storage = localStorage) {
  if (selectedId && !organizationIds.includes(selectedId)) return;
  for (const organizationId of organizationIds) {
    const userId = userIdForOrganization(organizationId);
    if (!userId) continue;
    const key = `difaryx-records:v1:user:${encodeURIComponent(userId)}:org:${encodeURIComponent(organizationId)}:${legacyKey}`;
    try {
      if (selectedId) storage.setItem(key, selectedId);
      else storage.removeItem(key);
    } catch { /* Server authorization remains authoritative if presentation storage is unavailable. */ }
  }
}
