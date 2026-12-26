import { expect, type Locator, type Page } from '@playwright/test';
import type { Language } from '../../../shared/i18n/index.ts';
import type { Theme } from '../../../shared/theme.ts';
import type { PageLimit } from '../features/settings/page-limit.ts';
import type { DashboardRows, FolderScroll } from '../features/settings/display-styles.ts';

type Selection =
  | [id: 'theme', value: Theme]
  | [id: 'ui-language', value: Language]
  | [id: 'dashboard-rows', value: DashboardRows]
  | [id: 'folder-scroll', value: FolderScroll]
  | [id: 'saved-limit', value: PageLimit | `${PageLimit}`];

export async function selectInDialog(page: Page, ...[id, value]: Selection) {
  if (id === 'saved-limit' || id === 'folder-scroll') {
    await page.locator('#' + id + ' input[value="' + value + '"]').click();
    return;
  }
  await page.locator('#' + id).click();
  await page.locator('#' + id + '-menu button[value="' + value + '"]').click();
}

export async function changeSetting(page: Page, ...selection: Selection) {
  await page.locator('#open-settings').click();
  await selectInDialog(page, ...selection);
  await page.locator('#close-settings').click();
}

export async function selectByKeyboard(trigger: Locator, key: 'Home' | 'End') {
  const page = trigger.page();
  await trigger.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
  await page.keyboard.press(key);
  await page.keyboard.press('Enter');
}
