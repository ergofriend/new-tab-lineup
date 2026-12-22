import { expect, it, vi } from 'vitest';
import { observeDashboardLayout } from '../features/dashboard/layout';

it('assigns the tall column again when panel heights change or the dashboard reappears', () => {
  let resize!: () => void;
  let frame!: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback;
  });
  const observe = vi.fn<(panel: Element) => void>();
  const disconnect = vi.fn<() => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = observe;
      disconnect = disconnect;
      constructor(callback: () => void) {
        resize = callback;
      }
    },
  );
  try {
    const panels = [120, 500, 350].map((offsetHeight, index) => ({
      offsetHeight,
      id: 'panel-' + index,
    }));
    vi.stubGlobal('document', { body: { querySelectorAll: () => panels } });
    const select = vi.fn<(id: string) => void>();
    const dispose = observeDashboardLayout(document.body, select);
    expect(observe.mock.calls.flat()).toEqual(panels);
    resize();
    expect(select).not.toHaveBeenCalled();
    frame(0);
    expect(select).toHaveBeenLastCalledWith('panel-1');
    panels.forEach((panel) => (panel.offsetHeight = 0));
    resize();
    frame(1);
    expect(select).toHaveBeenCalledTimes(1);
    panels[2].offsetHeight = 400;
    resize();
    frame(2);
    expect(select).toHaveBeenLastCalledWith('panel-2');
    panels[0].offsetHeight = 400;
    resize();
    frame(3);
    expect(select).toHaveBeenLastCalledWith('panel-0');
    dispose();
    expect(disconnect).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
