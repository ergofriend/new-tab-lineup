const paths = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
  enter: 'M9 6l6 6-6 6',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  close: 'M5 5l14 14M19 5 5 19',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  compact: 'M3 4.5h.5m4 0H21M3 12h.5m4 0H21M3 19.5h.5m4 0H17',
  relaxed: 'M3 4h.5m4 0H21M3 8h.5m4 0H21M3 12h.5m4 0H21M3 16h.5m4 0H21M3 20h.5m4 0H17',
  custom:
    'M2.5 5h3M10.5 5h11M2.5 12H14m5 0h2.5M2.5 19h6m5 0h8M5.8 5a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M14.3 12a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M8.8 19a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0',
  check: 'M4.8 12.3 9.9 17.25 19.35 7.35',
  top: 'M12 20V4m-7 7 7-7 7 7',
};

type IconName = keyof typeof paths;
const classes: Partial<Record<IconName, string>> = {
  folder: 'folder-icon',
  enter: 'folder-chevron',
};

export function Icon({ name }: { name: IconName }) {
  const size = name === 'enter' ? 14 : 18;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={name === 'more' ? 3.5 : 1.75}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={classes[name]}
    >
      <path d={paths[name]} />
    </svg>
  );
}
