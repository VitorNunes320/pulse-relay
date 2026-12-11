import { useEffect, useState, type ReactNode } from 'react';
import { LogOut, RefreshCw, Send, X } from 'lucide-react';
import {
  ApiError,
  api,
  type ApiKeyDto,
  type AuthSession,
  type CreateApiKeyResponse,
  type DashboardMetricsDto,
  type NotificationDto,
  type TemplateDto,
  type TenantSettingsDto,
} from './lib/api';
import { Button, Logo } from './components/ui';
import { cx } from './lib/cx';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { SendPage, type SendRequest } from './pages/SendPage';
import { TemplatesPage, type TemplateDraft } from './pages/TemplatesPage';
import { DeliveriesPage, type DeliveryFilters } from './pages/DeliveriesPage';
import { ApiKeysPage } from './pages/ApiKeysPage';

type Tab = 'overview' | 'send' | 'templates' | 'deliveries' | 'keys';

const STORAGE_KEY = 'pulserelay.session';

const PAGES: Record<Tab, { label: string; title: string; subtitle?: string }> = {
  overview: { label: 'Overview', title: 'Overview' },
  send: {
    label: 'Send a test',
    title: 'Send a test',
    subtitle: 'Goes through the same outbox and queue as real API traffic.',
  },
  templates: { label: 'Templates', title: 'Templates' },
  deliveries: {
    label: 'Deliveries',
    title: 'Deliveries',
    subtitle: 'Open a row to see every attempt. Dead-lettered messages can be replayed.',
  },
  keys: { label: 'API keys', title: 'API keys' },
};

function loadStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(loadStoredSession);
  const [tab, setTab] = useState<Tab>('overview');

  const [metrics, setMetrics] = useState<DashboardMetricsDto | null>(null);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [templates, setTemplates] = useState<TemplateDto[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyDto[]>([]);
  const [settings, setSettings] = useState<TenantSettingsDto | null>(null);
  const [loading, setLoading] = useState(false);

  const [banner, setBanner] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filters, setFilters] = useState<DeliveryFilters>({ status: '', channel: '', search: '' });
  const [presetTemplate, setPresetTemplate] = useState('');
  const [createdKey, setCreatedKey] = useState<CreateApiKeyResponse | null>(null);

  const showInfo = (text: string) => setBanner({ text, tone: 'info' });
  const showError = (text: string) => setBanner({ text, tone: 'error' });

  const storeSession = (next: AuthSession | null) => {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
    setSession(next);
  };

  const loadWorkspace = async (active: AuthSession, allowRefresh = true) => {
    setLoading(true);
    try {
      const [m, n, t, k, s] = await Promise.all([
        api.getMetrics(active.accessToken),
        api.getNotifications(active.accessToken, {
          status: filters.status || undefined,
          channel: filters.channel || undefined,
          search: filters.search || undefined,
        }),
        api.getTemplates(active.accessToken),
        api.getApiKeys(active.accessToken),
        api.getTenantSettings(active.accessToken),
      ]);
      setMetrics(m);
      setNotifications(n);
      setTemplates(t);
      setApiKeys(k);
      setSettings(s);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && allowRefresh && active.refreshToken) {
        try {
          const refreshed = await api.refresh(active.refreshToken);
          storeSession(refreshed);
          await loadWorkspace(refreshed, false);
        } catch {
          storeSession(null);
        }
        return;
      }
      showError(errorText(err, 'Could not load the workspace.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (session) void loadWorkspace(session);
    // Search only reloads on Enter, so it is intentionally not a dependency.
  }, [session, filters.status, filters.channel]);

  if (!session) {
    return <LoginPage onAuthenticated={storeSession} />;
  }

  const go = (next: Tab) => {
    setTab(next);
    setBanner(null);
  };

  const reloadSoon = () => setTimeout(() => void loadWorkspace(session), 1200);

  const handleSend = async (req: SendRequest) => {
    try {
      const res = await api.enqueueNotification(session.accessToken, req);
      showInfo(
        res.deduplicated
          ? `Key "${res.idempotencyKey}" was already used, so nothing new was queued. Returned ${res.notificationId} (${res.status}).`
          : `Queued ${res.notificationId} with key "${res.idempotencyKey}".`
      );
      reloadSoon();
    } catch (err) {
      showError(errorText(err, 'Could not send the notification.'));
    }
  };

  const handleReplay = async (id: string) => {
    try {
      await api.replayNotification(session.accessToken, id);
      showInfo(`${id} is back in the queue.`);
      reloadSoon();
    } catch (err) {
      showError(errorText(err, 'Replay failed.'));
    }
  };

  const handleCreateTemplate = async (draft: TemplateDraft) => {
    try {
      await api.createTemplate(session.accessToken, draft);
      showInfo(`Saved ${draft.code}.`);
      await loadWorkspace(session);
      return true;
    } catch (err) {
      showError(errorText(err, 'Could not save the template.'));
      return false;
    }
  };

  const handlePreview = async (subject: string, body: string) => {
    try {
      const res = await api.previewTemplate(session.accessToken, subject, body, {
        customerName: 'Ana',
        orderId: '9041',
        amount: '149.90',
        invoiceCode: 'INV-2026-118',
      });
      return `${res.renderedSubject}\n\n${res.renderedBody}`;
    } catch (err) {
      showError(errorText(err, 'Preview failed.'));
      return null;
    }
  };

  const handleCreateKey = async (name: string) => {
    try {
      setCreatedKey(await api.createApiKey(session.accessToken, name));
      await loadWorkspace(session);
    } catch (err) {
      showError(errorText(err, 'Could not create the key.'));
    }
  };

  const handleRevokeKey = async (id: string) => {
    try {
      await api.revokeApiKey(session.accessToken, id);
      showInfo('Key revoked. Requests that use it are now rejected.');
      await loadWorkspace(session);
    } catch (err) {
      showError(errorText(err, 'Could not revoke the key.'));
    }
  };

  const copy = async (text: string, label: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      showError(`Could not copy the ${label.toLowerCase()}.`);
    }
  };

  const page = PAGES[tab];
  const refreshButton = (
    <Button onClick={() => void loadWorkspace(session)} aria-label="Refresh">
      <RefreshCw className={cx('w-3.5 h-3.5', loading && 'animate-spin')} />
      Refresh
    </Button>
  );
  const headerActions: Partial<Record<Tab, ReactNode>> = {
    overview: (
      <>
        {refreshButton}
        <Button variant="primary" onClick={() => go('send')}>
          <Send className="w-3.5 h-3.5" />
          Send a test
        </Button>
      </>
    ),
    deliveries: refreshButton,
  };

  const dlq = metrics?.deadLetteredCount ?? 0;

  return (
    <div className="min-h-screen flex">
      <aside className="w-56 shrink-0 sticky top-0 h-screen bg-rail border-r border-line flex flex-col">
        <div className="px-4 pt-5 pb-6 flex items-center gap-2.5 text-ink">
          <Logo size={26} />
          <div className="min-w-0 leading-tight">
            <div className="text-sm font-semibold tracking-tight">PulseRelay</div>
            <div className="text-xs text-muted truncate">{session.tenantName}</div>
          </div>
        </div>

        <nav className="px-2 flex-1 space-y-px">
          {(Object.keys(PAGES) as Tab[]).map((id) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => go(id)}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'relative w-full flex items-center justify-between px-3 py-1.5 rounded-md text-sm text-left transition-colors',
                  active ? 'bg-surface text-ink font-medium' : 'text-muted hover:text-ink hover:bg-black/[0.04]'
                )}
              >
                {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-signal" />}
                {PAGES[id].label}
                {id === 'deliveries' && dlq > 0 && (
                  <span className="font-mono text-[11px] text-rose-700" title="Messages in the DLQ">
                    {dlq} DLQ
                  </span>
                )}
                {id === 'templates' && templates.length > 0 && (
                  <span className="font-mono text-[11px] text-subtle">{templates.length}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-line text-xs">
          <div className="text-ink truncate">{session.userName}</div>
          <div className="text-muted truncate">{session.email}</div>
          <button
            type="button"
            onClick={() => storeSession(null)}
            className="mt-3 inline-flex items-center gap-1.5 text-muted hover:text-ink"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0">
        <main className="max-w-6xl mx-auto px-8 py-8">
          <header className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight">{page.title}</h1>
              {page.subtitle && <p className="mt-1 text-sm text-muted">{page.subtitle}</p>}
            </div>
            {headerActions[tab] && <div className="flex items-center gap-2">{headerActions[tab]}</div>}
          </header>

          {banner && (
            <div
              role={banner.tone === 'error' ? 'alert' : 'status'}
              className={cx(
                'mb-6 flex items-start justify-between gap-4 border-l-2 px-4 py-2.5 text-sm',
                banner.tone === 'error' ? 'border-rose-600 bg-rose-50 text-rose-900' : 'border-ink bg-surface text-ink'
              )}
            >
              <span>{banner.text}</span>
              <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss" className="opacity-60 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {tab === 'overview' && metrics && (
            <OverviewPage
              metrics={metrics}
              notifications={notifications}
              onOpenLogs={() => go('deliveries')}
              onOpenDeadLetters={() => {
                setFilters((f) => ({ ...f, status: 'DeadLettered' }));
                go('deliveries');
              }}
            />
          )}
          {tab === 'send' && (
            <SendPage templates={templates} presetTemplateCode={presetTemplate} onSend={handleSend} />
          )}
          {tab === 'templates' && (
            <TemplatesPage
              templates={templates}
              onCreate={handleCreateTemplate}
              onPreview={handlePreview}
              onUse={(code) => {
                setPresetTemplate(code);
                go('send');
              }}
            />
          )}
          {tab === 'deliveries' && (
            <DeliveriesPage
              notifications={notifications}
              filters={filters}
              onFiltersChange={setFilters}
              onSearch={() => void loadWorkspace(session)}
              onReplay={(id) => void handleReplay(id)}
            />
          )}
          {tab === 'keys' && (
            <ApiKeysPage
              settings={settings}
              apiKeys={apiKeys}
              createdKey={createdKey}
              copiedId={copiedId}
              onCopy={(text, label, id) => void copy(text, label, id)}
              onCreate={handleCreateKey}
              onRevoke={(id) => void handleRevokeKey(id)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
