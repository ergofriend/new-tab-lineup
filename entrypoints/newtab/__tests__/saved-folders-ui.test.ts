import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../language';
import { renderCategoryChoices, renderSavedList } from '../render';
import type { SavedCategory } from '../types';

type Listener = (event: Record<string, unknown>) => void;

class MockNode {
  textContent: string;
  parent: MockEl | null = null;

  constructor(textContent = '') {
    this.textContent = textContent;
  }
}

class MockEl extends MockNode {
  tagName: string;
  namespaceURI: string;
  id = '';
  className = '';
  title = '';
  href = '';
  src = '';
  alt = '';
  loading = '';
  type = '';
  value = '';
  name = '';
  hidden = false;
  disabled = false;
  scrollTop = 0;
  open = false;
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  children: MockNode[] = [];
  listeners = new Map<string, Listener[]>();

  classList = {
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.add(name);
      this.className = Array.from(set).join(' ');
    },
    remove: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.delete(name);
      this.className = Array.from(set).join(' ');
    },
  };

  constructor(tagName: string, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    super('');
    this.tagName = tagName.toLowerCase();
    this.namespaceURI = namespaceURI;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'class') this.className = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  append(...nodes: (MockNode | MockFrag | string)[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') {
        const text = new MockNode(node);
        text.parent = this;
        this.children.push(text);
      } else if (node instanceof MockFrag) {
        for (const child of node.children) {
          child.parent = this;
          this.children.push(child);
        }
      } else {
        node.parent = this;
        this.children.push(node);
      }
    }
  }

  appendChild<T extends MockNode>(node: T): T {
    node.parent = this;
    this.children.push(node);
    return node;
  }

  replaceChildren(...nodes: (MockNode | MockFrag | string)[]): void {
    this.children = [];
    this.append(...nodes);
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  contains(target: unknown): boolean {
    if (target === this) return true;
    return this.children.some((child) => child instanceof MockEl && child.contains(target));
  }

  focus(): void {}

  findAll(predicate: (el: MockEl) => boolean, acc: MockEl[] = []): MockEl[] {
    for (const child of this.children) {
      if (child instanceof MockEl) {
        if (predicate(child)) acc.push(child);
        child.findAll(predicate, acc);
      }
    }
    return acc;
  }

  find(predicate: (el: MockEl) => boolean): MockEl | undefined {
    return this.findAll(predicate)[0];
  }

  get fullText(): string {
    if (this.children.length === 0) return this.textContent;
    return this.children
      .map((child) => (child instanceof MockEl ? child.fullText : child.textContent))
      .join('');
  }
}

class MockButton extends MockEl {
  constructor() {
    super('button');
  }
}

class MockFrag {
  children: MockNode[] = [];

  append(...nodes: (MockNode | string)[]): void {
    for (const node of nodes) {
      this.children.push(typeof node === 'string' ? new MockNode(node) : node);
    }
  }

  appendChild<T extends MockNode>(node: T): T {
    this.children.push(node);
    return node;
  }
}

function makeNoopOptions() {
  return {
    pageLimit: 5 as const,
    expandedPages: new Set<string>(),
    togglePages: vi.fn<(id: string) => void>(),
    expanded: new Set<string>(),
    toggle: vi.fn<(id: string) => void>(),
    openAll: vi.fn<(category: SavedCategory) => void>(),
    addPage: vi.fn<(category: SavedCategory) => void>(),
    editPage: vi.fn<(category: SavedCategory, index: number) => void>(),
    removePage: vi.fn<(category: SavedCategory, index: number) => void>(),
    rename: vi.fn<(category: SavedCategory) => void>(),
    move: vi.fn<(id: string, targetId: string) => void>(),
    remove: vi.fn<(category: SavedCategory) => void>(),
    open: vi.fn<() => void>(),
    onCreateFolder: vi.fn<() => void>(),
  };
}

describe('saved folders UI rendering', () => {
  let rootContainer: MockEl;

  beforeEach(() => {
    setLanguage('ja');
    rootContainer = new MockEl('div');
    vi.stubGlobal('HTMLButtonElement', MockButton);
    vi.stubGlobal('document', {
      body: rootContainer,
      activeElement: null,
      createElement: (tag: string) =>
        tag.toLowerCase() === 'button' ? new MockButton() : new MockEl(tag),
      createElementNS: (ns: string, tag: string) => new MockEl(tag, ns),
      createTextNode: (text: string) => new MockNode(text),
      createDocumentFragment: () => new MockFrag(),
      getElementById: (id: string) => rootContainer.find((el) => el.id === id) ?? null,
    });
  });

  afterEach(() => {
    setLanguage('ja');
    vi.unstubAllGlobals();
  });

  it('renders an actionable empty card when there are no saved folders', () => {
    const opts = makeNoopOptions();

    renderSavedList(document.body, [], opts);

    const card = rootContainer.find((el) => el.className.includes('saved-empty-card'));
    expect(card).toBeDefined();
    expect(card?.find((el) => el.className.includes('saved-empty-title'))?.textContent).toBe(
      '保存フォルダーはまだありません',
    );
    const cta = card?.find((el) => el.className.includes('saved-empty-cta'));
    expect(cta?.tagName).toBe('button');
    cta?.dispatch('click');
    expect(opts.onCreateFolder).toHaveBeenCalledTimes(1);
  });

  it('preserves the scroll offset of each expanded list when another folder changes', () => {
    const opts = makeNoopOptions();
    opts.expanded.add('long');
    const categories = [{ id: 'long', name: 'Library', created: 1, tabs: [] }];
    renderSavedList(document.body, categories, opts);
    const members = document.getElementById('members-long');
    if (!members) throw new Error('Missing members list');
    members.scrollTop = 320;
    categories.push({ id: 'new', name: 'New', created: 2, tabs: [] });
    renderSavedList(document.body, categories, opts);
    expect(rootContainer.find((el) => el.id === 'members-long')).toHaveProperty('scrollTop', 320);
  });

  it('renders semantic folder headers, separated danger menu item, and inline empty-folder add button', () => {
    const opts = makeNoopOptions();
    opts.expanded.add('empty');
    opts.expanded.add('reading');

    const categories: SavedCategory[] = [
      {
        id: 'reading',
        name: 'Reading list',
        created: 200,
        tabs: [
          {
            title: '京都市 · Wikipedia',
            url: 'https://ja.wikipedia.org/wiki/%E4%BA%AC%E9%83%BD%E5%B8%82',
          },
        ],
      },
      {
        id: 'empty',
        name: 'Empty folder',
        created: 100,
        tabs: [],
      },
    ];

    setLanguage('en');
    renderSavedList(document.body, categories, opts);

    const readingToggle = rootContainer.find((el) => el.id === 'toggle-reading');
    expect(readingToggle?.getAttribute('aria-label')).toBe('Reading list');
    expect(readingToggle?.getAttribute('aria-describedby')).toBe('page-count-reading');
    expect(readingToggle?.find((el) => el.id === 'page-count-reading')?.textContent).toBe('1 page');
    expect(readingToggle?.find((el) => el.className === 'category-name')?.textContent).toBe(
      'Reading list',
    );
    expect(readingToggle?.find((el) => el.className === 'folder-icon')?.tagName).toBe('svg');
    expect(readingToggle?.find((el) => el.className === 'folder-chevron')?.tagName).toBe('svg');

    // More menu uses SVG icon, menu roles, separator, and danger class on delete.
    const trigger = rootContainer.find((el) => el.id === 'actions-reading');
    expect(trigger?.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger?.find((el) => el.tagName === 'svg')).toBeDefined();
    const menu = rootContainer.find((el) => el.className === 'folder-menu');
    expect(menu?.getAttribute('role')).toBe('menu');
    expect(menu?.find((el) => el.getAttribute('role') === 'separator')).toBeDefined();
    const deleteItem = menu?.find((el) => el.className.includes('menu-item-danger'));
    expect(deleteItem?.textContent).toBe('Delete folder');

    // Page link exposes full title/URL and decoded pathname.
    const pageLink = rootContainer.find((el) => el.id === 'link-page-reading-0');
    expect(pageLink?.title).toContain('京都市 · Wikipedia');
    expect(pageLink?.find((el) => el.className === 'item-url')?.textContent).toBe(
      'ja.wikipedia.org/wiki/京都市',
    );
    expect(rootContainer.find((el) => el.id === 'delete-page-reading-0')?.className).toContain(
      'page-action-delete',
    );

    // Empty folder disables Open all pages and offers inline Add page button.
    const emptyOpenAll = rootContainer.find((el) => el.id === 'open-all-empty');
    expect(emptyOpenAll?.disabled).toBe(true);
    const inlineAdd = rootContainer.find((el) => el.className.includes('empty-add-page-btn'));
    expect(inlineAdd).toBeDefined();
    inlineAdd?.dispatch('click');
    expect(opts.addPage).toHaveBeenCalledWith(categories[1]);
  });

  it('renders tab picker choices with favicon, title, and host, or an empty state', () => {
    renderCategoryChoices(document.body, [
      {
        title: 'Docs',
        url: 'https://example.org/guide',
        favIconUrl: 'https://example.org/fav.ico',
      },
    ]);
    const row = rootContainer.find((el) => el.className === 'choice-row');
    expect(row?.find((el) => el.tagName === 'input')?.type).toBe('checkbox');
    expect(row?.find((el) => el.tagName === 'img')?.className).toBe('favicon');
    expect(row?.find((el) => el.className === 'choice-title')?.textContent).toBe('Docs');
    expect(row?.find((el) => el.className === 'choice-url')?.textContent).toBe('example.org/guide');

    renderCategoryChoices(document.body, []);
    expect(rootContainer.find((el) => el.className === 'choice-empty')?.textContent).toBe(
      '保存できるタブがありません',
    );
  });
});
