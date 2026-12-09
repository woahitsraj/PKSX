import { expect, test } from '@playwright/test';
import path from 'node:path';
import { importSaveThroughSaves } from './save-import.e2e-helper';
import { loadRoute, reloadRoute } from './route-load.e2e-helper';

const violetFixturePath = path.resolve('test-fixtures/save-files/pkmds-blazor/pokemon-violet.sav');
const staleWorkspaceKey = 'pksx-active-workspace-v1';

test('a Money edit to a large Save File survives reload without a storage quota error', async ({
	page
}) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));

	await importSaveThroughSaves(page, violetFixturePath);
	await loadRoute(page, '/trainer');
	const money = page.getByRole('spinbutton', { name: 'Money' });
	await expect(money).toBeVisible({ timeout: 60_000 });
	const next = (await money.inputValue()) === '12345' ? '12346' : '12345';
	await money.fill(next);
	await money.press('Enter');
	await expect(money).toHaveAttribute('aria-disabled', 'true');
	await expect(money).not.toHaveAttribute('aria-disabled', 'true', { timeout: 60_000 });

	await page.evaluate((key) => localStorage.setItem(key, 'stale'), staleWorkspaceKey);
	await reloadRoute(page);
	await expect(page.getByRole('spinbutton', { name: 'Money' })).toHaveValue(next, {
		timeout: 60_000
	});
	expect(await page.evaluate((key) => localStorage.getItem(key), staleWorkspaceKey)).toBeNull();
	expect(errors).toEqual([]);
});
