import { signal } from '@preact/signals';
import { createRef } from 'preact';
import { t } from './language';
import { lazy } from './scheduling';
import type { createNotifications } from './notifications';

type Notice = Readonly<
  | { kind: 'status'; ja: string; en: string; tone: 'default' | 'error' }
  | { kind: 'file'; urls: readonly string[]; copied?: boolean }
>;

export type Toaster = ReturnType<typeof createToaster>;

async function writeUrls(urls: readonly string[]) {
  try {
    await navigator.clipboard.writeText(urls.join('\n'));
    return true;
  } catch {
    return false;
  }
}

function fileMessage(urls: readonly string[]) {
  return urls.length === 1
    ? t(
        'ブラウザの制限で file:// を直接開けません',
        'Browser restrictions prevent opening file:// links',
      )
    : t(
        'ブラウザの制限で ' + urls.length + ' 件の file:// を直接開けません',
        'Browser restrictions prevent opening ' + urls.length + ' file:// links',
      );
}

function copyButtonText(count: number, copied: boolean | undefined) {
  if (copied === undefined) return t('URL をコピー', count > 1 ? 'Copy URLs' : 'Copy URL');
  return copied ? t('コピー済み', 'Copied') : t('コピー失敗', 'Copy failed');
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
          {t(notice.ja, notice.en)}
        </span>
      );

    const { urls, copied } = notice;
    const extra = urls.length - 1;
    const label = extra
      ? t(urls.length + ' 件の file:// URL をコピー', 'Copy ' + urls.length + ' file:// URLs')
      : t(urls[0] + ' をコピー', 'Copy ' + urls[0]);
    return (
      <div class="file-notice">
        <div>
          <span class="toast-message">{fileMessage(urls)}</span>
          {copied === false ? (
            <textarea
              class="toast-copy-source"
              dir="ltr"
              aria-label={t('手動コピー用のURL', 'URLs for manual copying')}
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
              {extra ? t(' (ほか' + extra + '件)', ' (+' + extra + ' more)') : ''}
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
                  {t('閉じる', 'Dismiss')}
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
    for (const [id, previous] of active) {
      const duplicate =
        notice.kind === 'status'
          ? previous.kind === 'status' && previous.tone === notice.tone && previous.en === notice.en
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
    showStatus: (ja: string, en: string, tone: 'default' | 'error' = 'default') => {
      status.value = '';
      show({ kind: 'status', ja, en, tone });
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
