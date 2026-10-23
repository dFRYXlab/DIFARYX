import { api, validateOrganizationListResponse } from './client';
import type { OrganizationResponse } from './types';

export async function getOrganizations(signal?: AbortSignal): Promise<OrganizationResponse[]> {
  const data = await api.bootstrapRequest('/api/v1/organizations', signal);
  try {
    if (Array.isArray(data?.organizations)) {
      return data.organizations.map((membership: any) => {
        if (typeof membership.organizationId !== 'string' || typeof membership.organizationName !== 'string' ||
            typeof membership.userId !== 'string' || typeof membership.role !== 'string') {
          throw new Error('INVALID_SERVER_RESPONSE');
        }
        return { id: membership.organizationId, displayName: membership.organizationName };
      });
    }
    return validateOrganizationListResponse(data);
  } catch (e: any) {
    throw { errorCode: 'INVALID_SERVER_RESPONSE', message: e.message };
  }
}
