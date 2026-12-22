import { signal } from '@preact/signals';
import { createRef } from 'preact';
import { lazy } from '@/shared/scheduling';
import type { StatusMessage } from '../../ui/actions';
import { messages } from '../../ui/language';
import type { createNotifications } from './notifications';

type Notice = Readonly<
  | { kind: 'status'; message: StatusMessage; tone: 'default' | 'error' }
  | { kind: 'file'; urls: readonly string[]; copied?: boolean }
>;

async function writeUrls(urls: readonly string[]) {
  try {
    await navigator.clipboard.writeText(urls.join('\n'));
    return true;
  } catch {
    return false;
  }
}

function copyButtonText(count: number, copied: boolean | undefined) {
  const labels = messages.value.notifications;
  if (copied === undefined) return count > 1 ? labels.copyUrls : labels.copyUrl;
  return copied ? labels.copied : labels.copyFailed;
}

function noticeDuration(notice: Notice) {
  if (notice.kind === 'file') return notice.copied ? 2000 : 6000;
  return notice.tone === 'error' ? 6000 : 4000;
}

export function createToaster() {
  const root = createRef<HTMLDivElement>();
  const status = signal('');
  const active = new Map<number, Notice>();
  let sequence = 0;
  const view = signal<ReturnType<typeof createNotifications>>();

  function dismiss(id: number) {
    active.delete(id);
    view.peek()?.dismiss(id);
  }

  async function copy(id: number) {
    const notice = active.get(id);
    if (notice?.kind !== 'file') return;
    // A retry or dismissal supersedes any clipboard request still in flight.
    const attempt = { ...notice };
    active.set(id, attempt);
    const copied = await writeUrls(attempt.urls);
    if (active.get(id) !== attempt) return;
    active.set(id, { ...attempt, copied });
    publish(id);
  }

  // Sonner keeps dismissed toasts in memory. Resolve private file paths only while active.
  function content(id: number) {
    const notice = active.get(id);
    if (!notice) return null;
    if (notice.kind === 'status')
      return (
        <span class="toast-message" role={notice.tone === 'error' ? 'alert' : 'status'}>
          {notice.message(messages.value)}
        </span>
      );

    const { urls, copied } = notice;
    const extra = urls.length - 1;
    const labels = messages.value.notifications;
    const label = extra ? labels.copyMany(urls.length) : labels.copyOne(urls[0]);
    return (
      <div class="file-notice">
        <div>
          <span class="toast-message">{labels.fileBlocked(urls.length)}</span>
          {copied === false ? (
            <textarea
              class="toast-copy-source"
              dir="ltr"
              aria-label={labels.manualCopy}
              value={urls.join('\n')}
              rows={extra ? 3 : 2}
              readOnly
              spellcheck={false}
              autoComplete="off"
              onPointerDown={(event) => event.stopPropagation()}
              onFocus={(event) => event.currentTarget.select()}
            />
          ) : (
            <span class="toast-url" dir="ltr" aria-description={urls.join('\n')}>
              {urls[0]}
              {extra ? labels.more(extra) : ''}
            </span>
          )}
        </div>
        <button
          type="button"
          data-button
          class="toast-action-btn"
          aria-label={copied === undefined ? label : undefined}
          onClick={() => void copy(id)}
        >
          {copyButtonText(urls.length, copied)}
        </button>
      </div>
    );
  }

  function publish(id: number) {
    const notice = active.get(id);
    const notifications = view.peek();
    if (!notice || !notifications) return;
    const error = notice.kind === 'status' && notice.tone === 'error';
    notifications.show(id, () => content(id), error, noticeDuration(notice));
  }

  function redraw() {
    for (const id of active.keys()) publish(id);
  }

  const load = lazy(async () => {
    try {
      const { createNotifications } = await import('./notifications');
      view.value = createNotifications(root, (id) => active.delete(id), redraw);
    } catch {
      // An extension update can remove this page's lazy chunk. Keep copy and dismiss usable.
      const ids = signal<number[]>([]);
      const update = () => {
        ids.value = Array.from(active.keys());
      };
      function View() {
        return (
          <div class="notice-fallback">
            {ids.value.map((id) => (
              <div key={id} role="status">
                {content(id)}
                <button type="button" onClick={() => dismiss(id)}>
                  {messages.value.notifications.dismiss}
                </button>
              </div>
            ))}
          </div>
        );
      }
      view.value = { View, events: {}, show: update, dismiss: update, cancelSwipe: () => false };
    }
    for (const id of active.keys()) publish(id);
  });

  function show(notice: Notice) {
    const last = Array.from(active.keys()).at(-1);
    const labels = messages.peek();
    for (const [id, previous] of active) {
      const duplicate =
        notice.kind === 'status'
          ? previous.kind === 'status' &&
            previous.tone === notice.tone &&
            previous.message(labels) === notice.message(labels)
          : previous.kind === 'file' &&
            previous.urls.length === notice.urls.length &&
            previous.urls.every((url, index) => url === notice.urls[index]);
      if (!duplicate) continue;
      if (id === last) {
        active.set(id, notice);
        publish(id);
        return;
      }
      dismiss(id);
    }
    // visibleToasts only hides older entries. Evict them so they cannot reappear.
    const oldest = active.keys().next().value;
    if (active.size >= 3 && oldest !== undefined) dismiss(oldest);
    const id = ++sequence;
    active.set(id, notice);
    if (view.peek()) publish(id);
    else void load();
  }

  function Notifications() {
    const current = view.value;
    return (
      <div ref={root} id="notifications" {...current?.events}>
        {current && <current.View />}
      </div>
    );
  }

  return {
    Notifications,
    status,
    showStatus: (message: StatusMessage, tone: 'default' | 'error' = 'default') => {
      status.value = '';
      show({ kind: 'status', message, tone });
    },
    showFileUrls(urls: readonly string[]) {
      if (urls.length) show({ kind: 'file', urls });
    },
    dismissFileUrls() {
      for (const [id, notice] of active) if (notice.kind === 'file') dismiss(id);
    },
    redraw,
    hasFocus: () => active.size > 0 && !!root.current?.contains(document.activeElement),
    cancelSwipe: () => view.peek()?.cancelSwipe() ?? false,
    dismissFirst() {
      const id = Array.from(active.keys()).at(-1);
      if (id === undefined) return false;
      dismiss(id);
      return true;
    },
  };
}
