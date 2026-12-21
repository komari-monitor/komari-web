export type ScopeCatalogItem = {
  id: string;
  group: string;
  implies?: string[];
  dangerous: boolean;
};

export type ApiKeyStatus = "active" | "disabled" | "expired";

export type ApiKeySource = "api_key" | "mcp_oauth";

export type ApiKeyItem = {
  id: string;
  user_uuid: string;
  name: string;
  description: string;
  key_prefix: string;
  key_last4: string;
  masked_key: string;
  source?: ApiKeySource;
  oauth_client_id?: string;
  scopes: string[];
  allowed_ips: string[];
  data_masking: boolean;
  enabled: boolean;
  status: ApiKeyStatus;
  expires_at?: string;
  last_used_at?: string;
  last_used_ip: string;
  usage_count: number;
  is_legacy: boolean;
  created_at: string;
  updated_at: string;
};

export type ApiKeysListResponse = {
  keys: ApiKeyItem[];
  scopes: ScopeCatalogItem[];
};

export type ScopePreset = {
  id: "readonly" | "ai_readonly" | "operations" | "remote" | "full_admin";
  scopes: string[];
  dataMasking?: boolean;
};

export const SCOPE_PRESETS: ScopePreset[] = [
  {
    id: "readonly",
    scopes: ["nodes:read", "tasks:read", "notifications:read", "system:read"],
  },
  {
    id: "ai_readonly",
    scopes: ["nodes:read", "tasks:read", "notifications:read", "system:read"],
    dataMasking: true,
  },
  {
    id: "operations",
    scopes: ["nodes:write", "tasks:write", "notifications:write", "system:read"],
  },
  {
    id: "remote",
    scopes: ["nodes:read", "exec:run", "terminal:access"],
  },
  {
    id: "full_admin",
    scopes: ["*"],
  },
];

export const DANGEROUS_SCOPES = new Set([
  "*",
  "exec:run",
  "terminal:access",
  "system:write",
]);

export function scopeI18nKey(scopeId: string): string {
  if (scopeId === "*") return "full_admin";
  return scopeId.replace(/:/g, "_");
}

export function isExpiringSoon(item: ApiKeyItem): boolean {
  if (!item.enabled || item.status !== "active" || !item.expires_at) {
    return false;
  }
  const expiresMs = new Date(item.expires_at).getTime();
  if (Number.isNaN(expiresMs)) return false;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  return expiresMs - Date.now() <= sevenDaysMs;
}
