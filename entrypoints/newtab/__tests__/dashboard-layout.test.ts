import { expect, it, vi } from 'vitest';
import { observeDashboardLayout } from '../render';

it('assigns the tall column again when panel heights change or the dashboard reappears', () => {
  let resize!: () => void;
  let frame!: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frame = callback;
  });
  const observe = vi.fn<(panel: Element) => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = observe;
      constructor(callback: () => void) {
        resize = callback;
      }
    },
  );
  try {
    const panels = [120, 500, 350].map((offsetHeight) => ({
      offsetHeight,
      classList: { toggle: vi.fn<(name: string, enabled: boolean) => boolean>() },
    }));
    vi.stubGlobal('document', { body: { querySelectorAll: () => panels } });
    observeDashboardLayout(document.body);
    expect(observe.mock.calls.flat()).toEqual(panels);
    const selected = () => panels.map((panel) => panel.classList.toggle.mock.lastCall?.[1]);
    resize();
    expect(panels[0].classList.toggle).not.toHaveBeenCalled();
    frame(0);
    expect(selected()).toEqual([false, true, false]);
    panels.forEach((panel) => (panel.offsetHeight = 0));
    resize();
    frame(1);
    expect(selected()).toEqual([false, true, false]);
    panels[2].offsetHeight = 400;
    resize();
    frame(2);
    expect(selected()).toEqual([false, false, true]);
    panels[0].offsetHeight = 400;
    resize();
    frame(3);
    expect(selected()).toEqual([true, false, false]);
  } finally {
    vi.unstubAllGlobals();
  }
});
