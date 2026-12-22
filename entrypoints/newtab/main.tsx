import { render } from 'preact';
import { bindPageShortcuts } from './app/keyboard';
import { NewTab } from './app/new-tab';
import { createPage } from './app/page';

const root = document.getElementById('app');
if (!root) throw new Error('New tab root is missing');

const page = createPage();
render(<NewTab page={page} />, root);

// Mount first so the URL preview gets the first chance to handle Escape.
bindPageShortcuts(page);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) page.refresh();
});
