const paths = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
  enter: 'M9 6l6 6-6 6',
  expand:
    'M9 4H5a1 1 0 0 0-1 1v4m11-5h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m6 0h4a1 1 0 0 0 1-1v-4',
  back: 'M20 12H4m7-7-7 7 7 7',
  close: 'M5 5l14 14M19 5 5 19',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  top: 'M12 20V4m-7 7 7-7 7 7',
};

type IconName = keyof typeof paths;
const classes: Partial<Record<IconName, string>> = {
  folder: 'folder-icon',
  enter: 'folder-chevron',
  expand: 'expand-icon',
};

export function BookmarkIcon({ name }: { name: IconName }) {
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
