import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import App from './App';
import { api } from './lib/api';

const mockSession = {
  accessToken: 'jwt-token',
  refreshToken: 'refresh-token',
  tenantId: '11111111-1111-1111-1111-111111111111',
  tenantName: 'Acme Logistics',
  userName: 'Alice Admin',
  email: 'alice@acme.dev',
  role: 'Admin',
};

describe('PulseRelay App', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders login screen and allows switching to tenant registration', () => {
    render(<App />);

    expect(screen.getByText('PulseRelay')).toBeInTheDocument();
    expect(screen.getByText(/Multi-tenant notification orchestrator/i)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Create tenant/i })[0]);
    expect(screen.getByPlaceholderText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Minimum 8 characters')).toHaveAttribute('minlength', '8');
  });

  it('recovers cleanly from corrupted localStorage session', () => {
    localStorage.setItem('pulserelay.session', '{not-valid-json');
    render(<App />);

    expect(screen.getByText(/Multi-tenant notification orchestrator/i)).toBeInTheDocument();
    expect(localStorage.getItem('pulserelay.session')).toBeNull();
  });

  it('masks webhook signing secret by default and reveals it on demand', async () => {
    localStorage.setItem('pulserelay.session', JSON.stringify(mockSession));
    vi.spyOn(api, 'getMetrics').mockResolvedValue({
      totalNotifications: 10,
      deliveredCount: 9,
      queuedOrRetryingCount: 0,
      deadLetteredCount: 1,
      deliveryRatePercent: 90,
      averageDurationMs: 42.5,
      byChannel: { Email: 6, Webhook: 4 },
      byStatus: { Delivered: 9, DeadLettered: 1 },
    });
    vi.spyOn(api, 'getNotifications').mockResolvedValue([]);
    vi.spyOn(api, 'getTemplates').mockResolvedValue([]);
    vi.spyOn(api, 'getApiKeys').mockResolvedValue([]);
    vi.spyOn(api, 'getTenantSettings').mockResolvedValue({
      id: mockSession.tenantId,
      name: mockSession.tenantName,
      slug: 'acme-logistics',
      webhookSigningSecret: 'whsec_test_super_secret_value',
      rateLimitPerMinute: 120,
    });

    render(<App />);

    await waitFor(() => expect(screen.getByText('90%')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /API Keys & Security/i }));
    expect(screen.queryByText('whsec_test_super_secret_value')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reveal/i }));
    expect(screen.getByText('whsec_test_super_secret_value')).toBeInTheDocument();
  });

  it('shows expandable delivery attempts and Replay action only for DeadLettered rows', async () => {
    localStorage.setItem('pulserelay.session', JSON.stringify(mockSession));
    vi.spyOn(api, 'getMetrics').mockResolvedValue({
      totalNotifications: 2,
      deliveredCount: 1,
      queuedOrRetryingCount: 0,
      deadLetteredCount: 1,
      deliveryRatePercent: 50,
      averageDurationMs: 85,
      byChannel: { Webhook: 2 },
      byStatus: { Delivered: 1, DeadLettered: 1 },
    });
    vi.spyOn(api, 'getNotifications').mockResolvedValue([
      {
        id: 'notif-1',
        idempotencyKey: 'key-ok',
        channel: 'Webhook',
        recipient: 'https://simulate.pulserelay.local/hooks/ok',
        subject: 'order.paid',
        renderedBody: '{}',
        status: 'Delivered',
        attemptCount: 1,
        lastError: null,
        createdAtUtc: '2026-12-11T10:00:00Z',
        deliveredAtUtc: '2026-12-11T10:00:01Z',
        nextRetryAtUtc: null,
        attempts: [],
      },
      {
        id: 'notif-2',
        idempotencyKey: 'key-fail',
        channel: 'Webhook',
        recipient: 'https://simulate.pulserelay.local/hooks/fail',
        subject: 'order.failed',
        renderedBody: '{}',
        status: 'DeadLettered',
        attemptCount: 3,
        lastError: 'Simulated 503',
        createdAtUtc: '2026-12-11T10:05:00Z',
        deliveredAtUtc: null,
        nextRetryAtUtc: null,
        attempts: [
          {
            id: 'att-1',
            attemptNumber: 1,
            succeeded: false,
            httpStatusCode: 503,
            durationMs: 120,
            providerResponse: null,
            errorMessage: 'Simulated 503',
            attemptedAtUtc: '2026-12-11T10:05:01Z',
          },
        ],
      },
    ]);
    vi.spyOn(api, 'getTemplates').mockResolvedValue([]);
    vi.spyOn(api, 'getApiKeys').mockResolvedValue([]);
    vi.spyOn(api, 'getTenantSettings').mockResolvedValue({
      id: mockSession.tenantId,
      name: mockSession.tenantName,
      slug: 'acme-logistics',
      webhookSigningSecret: 'whsec_masked',
      rateLimitPerMinute: 120,
    });

    render(<App />);
    await waitFor(() => expect(screen.getByText('50%')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Delivery Logs & DLQ/i }));

    const replayButtons = screen.getAllByRole('button', { name: /Replay/i });
    expect(replayButtons).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /hooks\/fail/i }));
    expect(screen.getByText(/Attempt #1 · 503 \(120 ms\)/i)).toBeInTheDocument();
  });
});
