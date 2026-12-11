import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { NotificationDto } from '../lib/api';
import { clockTime, offsetFrom, timeAgo } from '../lib/format';
import { Button, Input, Select, StatusBadge } from '../components/ui';
import { cx } from '../lib/cx';

export interface DeliveryFilters {
  status: string;
  channel: string;
  search: string;
}

function AttemptTimeline({ n }: { n: NotificationDto }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-[14rem_minmax(0,1fr)] gap-6 text-xs">
      <dl className="space-y-2">
        <div>
          <dt className="text-subtle">Idempotency key</dt>
          <dd className="font-mono text-ink break-all">{n.idempotencyKey}</dd>
        </div>
        <div>
          <dt className="text-subtle">Created</dt>
          <dd className="text-ink">{clockTime(n.createdAtUtc)}</dd>
        </div>
        {n.subject && (
          <div>
            <dt className="text-subtle">Subject</dt>
            <dd className="text-ink">{n.subject}</dd>
          </div>
        )}
      </dl>

      <ol className="relative border-l border-line ml-1.5 space-y-3">
        {n.attempts.length === 0 && <li className="pl-4 text-subtle">Waiting for the first attempt.</li>}
        {n.attempts.map((a) => (
          <li key={a.id} className="pl-4 relative">
            <span
              className={cx(
                'absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-full ring-2 ring-surface',
                a.succeeded ? 'bg-emerald-600' : 'bg-rose-600'
              )}
            />
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-mono">
              <span className="text-ink">attempt {a.attemptNumber}</span>
              <span className={a.succeeded ? 'text-emerald-700' : 'text-rose-700'}>
                {a.httpStatusCode ?? 'no response'}
              </span>
              <span className="text-muted">{a.durationMs} ms</span>
              {new Date(a.attemptedAtUtc).getTime() - new Date(n.createdAtUtc).getTime() >= 1000 && (
                <span className="text-subtle">{offsetFrom(n.createdAtUtc, a.attemptedAtUtc)}</span>
              )}
            </div>
            {(a.errorMessage || a.providerResponse) && (
              <div className="mt-0.5 text-muted break-all">{a.errorMessage || a.providerResponse}</div>
            )}
          </li>
        ))}
        {n.status === 'DeadLettered' && (
          <li className="pl-4 relative text-rose-700">
            <span className="absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-sm bg-surface border-2 border-rose-600" />
            Gave up after {n.attemptCount} attempts. Waiting in the DLQ.
          </li>
        )}
        {n.status === 'Retrying' && n.nextRetryAtUtc && (
          <li className="pl-4 relative text-amber-700">
            <span className="absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-full bg-surface border-2 border-amber-500" />
            Next try at {clockTime(n.nextRetryAtUtc)}
          </li>
        )}
      </ol>
    </div>
  );
}

export function DeliveriesPage({
  notifications,
  filters,
  onFiltersChange,
  onSearch,
  onReplay,
}: {
  notifications: NotificationDto[];
  filters: DeliveryFilters;
  onFiltersChange: (next: DeliveryFilters) => void;
  onSearch: () => void;
  onReplay: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-40">
        <Select
          aria-label="Status"
          value={filters.status}
          onChange={(e) => onFiltersChange({ ...filters, status: e.target.value })}
          className="py-1.5 text-xs"
        >
          <option value="">Any status</option>
          <option value="Delivered">Delivered</option>
          <option value="Queued">Queued</option>
          <option value="Retrying">Retrying</option>
          <option value="DeadLettered">Dead-lettered</option>
        </Select>
        </div>
        <div className="w-40">
        <Select
          aria-label="Channel"
          value={filters.channel}
          onChange={(e) => onFiltersChange({ ...filters, channel: e.target.value })}
          className="py-1.5 text-xs"
        >
          <option value="">Any channel</option>
          <option value="Email">Email</option>
          <option value="Webhook">Webhook</option>
          <option value="InApp">In-app</option>
        </Select>
        </div>
        <div className="flex-1 min-w-48 max-w-sm">
        <Input
          type="search"
          aria-label="Search"
          placeholder="Recipient or idempotency key, then Enter"
          value={filters.search}
          onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && onSearch()}
          className="py-1.5 text-xs"
        />
        </div>
      </div>

      <div className="bg-surface border border-line rounded-md overflow-x-auto">
        <table className="w-full table-fixed text-left text-sm border-collapse">
          <thead className="text-xs text-muted border-b border-line">
            <tr>
              <th className="py-2 pl-4 pr-3 font-medium">Recipient</th>
              <th className="py-2 px-3 font-medium w-32">Status</th>
              <th className="py-2 px-3 font-medium w-24">Channel</th>
              <th className="py-2 px-3 font-medium text-right w-14">Tries</th>
              <th className="py-2 px-3 font-medium">Last error</th>
              <th className="py-2 px-3 font-medium text-right w-20">When</th>
              <th className="py-2 pr-4 pl-3 w-24" />
            </tr>
          </thead>
          <tbody>
            {notifications.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">
                  Nothing matches these filters.
                </td>
              </tr>
            ) : (
              notifications.map((n) => {
                const open = expanded === n.id;
                return (
                  <Fragment key={n.id}>
                    <tr className={cx('border-t border-line first:border-t-0', open && 'bg-canvas')}>
                      <td className="py-2.5 pl-4 pr-3 w-2/5 max-w-0">
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => setExpanded(open ? null : n.id)}
                          className="flex w-full items-center gap-1.5 text-left text-ink hover:underline"
                        >
                          <ChevronRight
                            className={cx('w-3.5 h-3.5 shrink-0 text-subtle transition-transform', open && 'rotate-90')}
                          />
                          <span className="truncate" title={n.recipient}>{n.recipient}</span>
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge status={n.status} />
                      </td>
                      <td className="py-2.5 px-3 text-muted text-xs">{n.channel}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums">{n.attemptCount}</td>
                      <td className="py-2.5 px-3 text-xs text-rose-700 truncate">{n.lastError}</td>
                      <td className="py-2.5 px-3 text-right text-xs text-subtle whitespace-nowrap">
                        {timeAgo(n.createdAtUtc)}
                      </td>
                      <td className="py-2.5 pr-4 pl-3 text-right">
                        {n.status === 'DeadLettered' && (
                          <Button size="sm" variant="primary" onClick={() => onReplay(n.id)}>
                            Replay
                          </Button>
                        )}
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-canvas">
                        <td colSpan={7} className="px-10 pt-2 pb-5">
                          <AttemptTimeline n={n} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
