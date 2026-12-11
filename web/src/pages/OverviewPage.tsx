import type { DashboardMetricsDto, NotificationDto } from '../lib/api';
import { timeAgo } from '../lib/format';
import { Empty, Section, StatusBadge } from '../components/ui';
import { cx } from '../lib/cx';

function Metric({
  label,
  value,
  note,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  note: string;
  tone?: 'good' | 'bad';
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="text-xs text-muted">{label}</div>
      <div
        className={cx(
          'mt-1 text-3xl font-medium tabular-nums tracking-tight',
          tone === 'good' && 'text-emerald-700',
          tone === 'bad' && 'text-rose-700'
        )}
      >
        {value}
      </div>
      <div className={cx('mt-1 text-xs', onClick ? 'text-ink underline underline-offset-2' : 'text-subtle')}>
        {note}
      </div>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="text-left py-4 lg:px-6 first:lg:pl-0 hover:bg-black/[0.02]">
      {body}
    </button>
  ) : (
    <div className="py-4 lg:px-6 first:lg:pl-0">{body}</div>
  );
}

export function OverviewPage({
  metrics,
  notifications,
  onOpenDeadLetters,
  onOpenLogs,
}: {
  metrics: DashboardMetricsDto;
  notifications: NotificationDto[];
  onOpenDeadLetters: () => void;
  onOpenLogs: () => void;
}) {
  const finished = metrics.deliveredCount + metrics.deadLetteredCount;
  const hasData = metrics.totalNotifications > 0;
  const channels = Object.entries(metrics.byChannel).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-10">
      <div className="grid grid-cols-2 lg:grid-cols-4 lg:divide-x divide-line border-y border-line">
        <Metric
          label="Sent"
          value={String(metrics.totalNotifications)}
          note={metrics.queuedOrRetryingCount ? `${metrics.queuedOrRetryingCount} still in flight` : 'all channels'}
        />
        <Metric
          label="Delivered"
          value={finished ? `${metrics.deliveryRatePercent}%` : '—'}
          note={finished ? `${metrics.deliveredCount} of ${finished} finished` : 'nothing finished yet'}
          tone={finished && metrics.deliveryRatePercent >= 95 ? 'good' : undefined}
        />
        <Metric
          label="Avg. provider time"
          value={hasData ? `${Math.round(metrics.averageDurationMs)} ms` : '—'}
          note="per attempt"
        />
        <Metric
          label="In the DLQ"
          value={String(metrics.deadLetteredCount)}
          note={metrics.deadLetteredCount ? 'review and replay' : 'empty'}
          tone={metrics.deadLetteredCount ? 'bad' : undefined}
          onClick={metrics.deadLetteredCount ? onOpenDeadLetters : undefined}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-10">
        <Section title="By channel">
          {channels.length === 0 ? (
            <Empty>Nothing sent yet.</Empty>
          ) : (
            <ul className="space-y-3">
              {channels.map(([channel, count]) => {
                const pct = Math.round((count / metrics.totalNotifications) * 100);
                return (
                  <li key={channel} className="grid grid-cols-[5rem_1fr_3rem] items-center gap-3 text-sm">
                    <span className="text-ink-soft">{channel}</span>
                    <span className="h-2 bg-rail rounded-sm overflow-hidden">
                      <span className="block h-full bg-signal" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="font-mono text-xs text-muted text-right tabular-nums">{count}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section
          title="Latest"
          aside={
            <button type="button" onClick={onOpenLogs} className="text-xs text-muted hover:text-ink">
              All deliveries →
            </button>
          }
        >
          {notifications.length === 0 ? (
            <Empty>No deliveries yet. Send a test message to see it here.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {notifications.slice(0, 6).map((n) => (
                <li key={n.id} className="flex items-center gap-4 py-2.5 text-sm">
                  <span className="w-28 shrink-0">
                    <StatusBadge status={n.status} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink">{n.recipient}</span>
                  <span className="hidden sm:block font-mono text-xs text-subtle">{n.channel}</span>
                  <span className="w-16 text-right text-xs text-subtle tabular-nums">{timeAgo(n.createdAtUtc)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
