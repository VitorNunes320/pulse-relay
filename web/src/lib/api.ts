export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  tenantId: string;
  tenantName: string;
  userName: string;
  email: string;
  role: string;
}

export interface TemplateDto {
  id: string;
  code: string;
  name: string;
  channel: 'Email' | 'Webhook' | 'InApp';
  subject: string;
  body: string;
  variables: string[];
  isActive: boolean;
  updatedAtUtc: string;
}

export interface DeliveryAttemptDto {
  id: string;
  attemptNumber: number;
  succeeded: boolean;
  httpStatusCode: number | null;
  durationMs: number;
  providerResponse: string | null;
  errorMessage: string | null;
  attemptedAtUtc: string;
}

export interface NotificationDto {
  id: string;
  idempotencyKey: string;
  channel: 'Email' | 'Webhook' | 'InApp';
  recipient: string;
  subject: string;
  renderedBody: string;
  status: 'Pending' | 'Queued' | 'Delivered' | 'Retrying' | 'DeadLettered';
  attemptCount: number;
  lastError: string | null;
  createdAtUtc: string;
  deliveredAtUtc: string | null;
  nextRetryAtUtc: string | null;
  attempts: DeliveryAttemptDto[];
}

export interface DashboardMetricsDto {
  totalNotifications: number;
  deliveredCount: number;
  queuedOrRetryingCount: number;
  deadLetteredCount: number;
  deliveryRatePercent: number;
  averageDurationMs: number;
  byChannel: Record<string, number>;
  byStatus: Record<string, number>;
}

export interface ApiKeyDto {
  id: string;
  name: string;
  prefix: string;
  isRevoked: boolean;
  createdAtUtc: string;
  lastUsedAtUtc: string | null;
}

export interface CreateApiKeyResponse {
  id: string;
  name: string;
  prefix: string;
  rawKey: string;
  createdAtUtc: string;
}

export interface TenantSettingsDto {
  id: string;
  name: string;
  slug: string;
  webhookSigningSecret: string;
  rateLimitPerMinute: number;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const API_BASE = import.meta.env.VITE_API_URL ?? '';

async function request<T>(path: string, token?: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      message = err.detail || err.error || err.title || message;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  login: (email: string, password: string) =>
    request<AuthSession>('/api/v1/auth/login', undefined, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (
    tenantName: string,
    userName: string,
    email: string,
    password: string,
    includeSampleData = false
  ) =>
    request<AuthSession>('/api/v1/auth/register', undefined, {
      method: 'POST',
      body: JSON.stringify({ tenantName, userName, email, password, includeSampleData }),
    }),

  refresh: (refreshToken: string) =>
    request<AuthSession>('/api/v1/auth/refresh', undefined, {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),

  getMetrics: (token: string) => request<DashboardMetricsDto>('/api/v1/notifications/metrics', token),

  getNotifications: (token: string, params?: { status?: string; channel?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.channel) qs.set('channel', params.channel);
    if (params?.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<NotificationDto[]>(`/api/v1/notifications${query}`, token);
  },

  enqueueNotification: (
    token: string,
    payload: {
      templateCode?: string;
      channel?: string;
      recipient: string;
      subject?: string;
      body?: string;
      variables?: Record<string, string>;
      idempotencyKey?: string;
    }
  ) =>
    request<{ notificationId: string; status: string; idempotencyKey: string; deduplicated: boolean }>(
      '/api/v1/notifications',
      token,
      {
        method: 'POST',
        headers: payload.idempotencyKey ? { 'Idempotency-Key': payload.idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      }
    ),

  replayNotification: (token: string, id: string) =>
    request<{ notificationId: string; status: string }>(`/api/v1/notifications/${id}/replay`, token, {
      method: 'POST',
    }),

  getTemplates: (token: string) => request<TemplateDto[]>('/api/v1/templates', token),

  createTemplate: (
    token: string,
    payload: { code: string; name: string; channel: string; subject: string; body: string }
  ) =>
    request<TemplateDto>('/api/v1/templates', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  previewTemplate: (token: string, subject: string, body: string, variables: Record<string, string>) =>
    request<{ renderedSubject: string; renderedBody: string; detectedVariables: string[] }>(
      '/api/v1/templates/preview',
      token,
      {
        method: 'POST',
        body: JSON.stringify({ subject, body, variables }),
      }
    ),

  getApiKeys: (token: string) => request<ApiKeyDto[]>('/api/v1/api-keys', token),

  createApiKey: (token: string, name: string) =>
    request<CreateApiKeyResponse>('/api/v1/api-keys', token, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  revokeApiKey: (token: string, id: string) =>
    request<void>(`/api/v1/api-keys/${id}`, token, { method: 'DELETE' }),

  getTenantSettings: (token: string) => request<TenantSettingsDto>('/api/v1/api-keys/tenant-settings', token),
};
