import { onNextFrame } from '@/shared/scheduling';

export function observeDashboardLayout(grid: HTMLElement, select: (panelId: string) => void) {
  const panels = Array.from(grid.querySelectorAll<HTMLElement>('.panel'));
  const observer = new ResizeObserver(
    onNextFrame(() => {
      const heights = panels.map((panel) => panel.offsetHeight);
      const tallest = Math.max(...heights);
      if (!tallest) return;
      select(panels[heights.indexOf(tallest)].id);
    }),
  );
  panels.forEach((panel) => observer.observe(panel));
  return () => observer.disconnect();
}
