// Validation for the current_user_access RPC result. The RPC is typed as unknown in
// database.types.ts, so the shape must be checked before it drives routing/admin UI.
export type AccountKind = 'candidate' | 'employer';
export type Access = {
  account_kind: AccountKind;
  display_name: string;
  is_admin: boolean;
  status: 'active' | 'suspended' | 'deleted';
};

export function parseAccess(data: unknown): Access | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  if (row.account_kind !== 'candidate' && row.account_kind !== 'employer') return null;
  if (row.status !== 'active' && row.status !== 'suspended' && row.status !== 'deleted') return null;
  if (typeof row.is_admin !== 'boolean') return null;
  return {
    account_kind: row.account_kind,
    display_name: typeof row.display_name === 'string' ? row.display_name : '',
    is_admin: row.is_admin,
    status: row.status,
  };
}
