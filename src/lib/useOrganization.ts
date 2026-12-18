import { api } from "./api";
import type { Organization } from "./types";
import { useAsync } from "./useAsync";

export function useOrganization(orgId: string) {
  const result = useAsync((signal) => api<{ organization: Organization }>(`/organizations/${orgId}`, { signal }), [orgId]);
  return { ...result, organization: result.data?.organization };
}
