import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { loadRoute, reloadRoute } from './route-load.e2e-helper';
import { chooseImportAsNew } from './save-import.e2e-helper';

const fixture = path.resolve(
	'test-fixtures/save-files/bl1ndbeholder-pokemon-saves/emerald-011020251345.sav'
);

async function pressController(page: Page, key: string) {
	await page.evaluate(async (controllerKey) => {
		const dispatch = (pressed: boolean) =>
			window.dispatchEvent(
				new CustomEvent('pksxcontroller', {
					detail: {
						key: controllerKey,
						pressed,
						discrete: !controllerKey.startsWith('Arrow'),
						id: 'Test controller'
					}
				})
			);
		const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		dispatch(true);
		await nextFrame();
		await nextFrame();
		dispatch(false);
		await nextFrame();
	}, key);
}

function readArtifacts(page: Page) {
	return page.evaluate(
		() =>
			new Promise<{ bytes: number[]; dirty: boolean; backups: number; files: number }>(
				(resolve, reject) => {
					const request = indexedDB.open('pksx-saves');
					request.onerror = () => reject(request.error);
					request.onsuccess = () => {
						const db = request.result;
						const tx = db.transaction(
							['saveFiles', 'saveBytes', 'workspaces', 'backups'],
							'readonly'
						);
						const bytes = tx.objectStore('saveBytes').getAll();
						const workspaces = tx.objectStore('workspaces').getAll();
						const backups = tx.objectStore('backups').count();
						const files = tx.objectStore('saveFiles').count();
						tx.oncomplete = () => {
							const stored = bytes.result[0];
							resolve({
								bytes: Array.from(new Uint8Array(stored.bytes)),
								dirty: workspaces.result[0]?.dirty ?? false,
								backups: backups.result,
								files: files.result
							});
							db.close();
						};
					};
				}
			)
	);
}

test.describe('hidden Save Files', () => {
	test.use({ hasTouch: true });

	test('hide, show hidden, unhide, restart and Back keep the Save File intact', async ({
		page
	}) => {
		await page.setViewportSize({ width: 960, height: 336 });
		await loadRoute(page, '/');
		await page.locator('#save-file-input').setInputFiles(fixture);
		const card = page.locator('.save-card [aria-label="Open emerald-011020251345.sav in Boxes"]');
		const menu = page.getByRole('button', {
			name: 'Open Save File Menu for emerald-011020251345.sav',
			exact: true
		});
		await menu.tap();
		await page.getByRole('button', { name: 'Open Trainer', exact: true }).tap();
		const money = page.getByRole('spinbutton', { name: 'Money' });
		await expect(money).toBeVisible({ timeout: 15_000 });
		await money.fill(String(Number(await money.inputValue()) + 1));
		await money.press('Enter');
		await expect.poll(async () => (await readArtifacts(page)).dirty).toBe(true);
		await page.getByRole('button', { name: 'Open Main Menu' }).tap();
		await page
			.getByRole('dialog', { name: 'Main Menu' })
			.getByRole('button', { name: /^Saves/ })
			.tap();
		await expect(card).toBeVisible();
		const before = await readArtifacts(page);

		await menu.tap();
		await page.getByRole('button', { name: 'Hide', exact: true }).tap();
		await expect(card).toHaveCount(0);
		await expect(page.getByText('Every Save File is hidden')).toBeVisible();
		const grid = page.getByRole('grid', { name: 'Saves collections' });
		await expect(grid).toBeFocused();
		await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-pokemon-storage');
		await page.getByRole('searchbox', { name: 'Search Saves' }).fill('emerald');
		await expect(card).toHaveCount(0);
		await page.getByRole('button', { name: 'Clear search', exact: true }).tap();
		expect(await readArtifacts(page)).toEqual(before);
		await page.getByRole('button', { name: 'Open Main Menu' }).tap();
		await page
			.getByRole('dialog', { name: 'Main Menu' })
			.getByRole('button', { name: /^Boxes/ })
			.tap();
		await expect(page.locator('[data-destination-root="boxes"]')).toHaveAttribute(
			'data-initial-state',
			'ready'
		);
		await expect(page.getByRole('button', { name: /Open Box Menu for emerald/ })).toBeVisible();

		await loadRoute(page, '/');
		await expect(card).toHaveCount(0);
		const addSaves = page.locator('#saves-target-import button');
		const showHidden = page
			.getByRole('dialog', { name: 'Add saves' })
			.getByRole('button', { name: /Show hidden saves/ });
		const show = async () => {
			await addSaves.tap();
			await showHidden.tap();
		};
		const onImport = async () => {
			await expect(grid).toBeFocused();
			await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-import');
		};
		await expect(grid).toBeFocused();
		await pressController(page, 'ArrowRight');
		await onImport();
		await pressController(page, 'Enter');
		await expect(showHidden).toContainText('1 hidden');
		for (
			let step = 0;
			step < 4 && !(await showHidden.evaluate((node) => node === document.activeElement));
			step++
		)
			await pressController(page, 'ArrowDown');
		await expect(showHidden).toBeFocused();
		await pressController(page, 'Enter');
		const hidden = page.getByRole('dialog', { name: 'Hidden saves' });
		await expect(
			hidden.getByRole('button', { name: 'Unhide emerald-011020251345.sav' })
		).toBeFocused();
		await pressController(page, 'Escape');
		await expect(showHidden).toBeFocused();
		await pressController(page, 'Escape');
		await expect(showHidden).toHaveCount(0);
		await onImport();
		await show();
		const backdrop = page.locator('.edge-menu-backdrop:not([inert])');
		await backdrop.tap({ position: { x: 8, y: 8 } });
		await expect(showHidden).toBeFocused();
		await backdrop.tap({ position: { x: 8, y: 8 } });
		await expect(showHidden).toHaveCount(0);
		await onImport();

		await show();
		await hidden.getByRole('button', { name: 'Open emerald-011020251345.sav in Boxes' }).tap();
		await expect(page.locator('[data-destination-root="boxes"]')).toHaveAttribute(
			'data-initial-state',
			'ready'
		);
		expect(await readArtifacts(page)).toEqual(before);
		await page.getByRole('button', { name: 'Open Main Menu' }).tap();
		await page
			.getByRole('dialog', { name: 'Main Menu' })
			.getByRole('button', { name: /^Saves/ })
			.tap();
		await expect(page.locator('[data-destination-root="saves"]')).toHaveAttribute(
			'data-initial-state',
			'ready'
		);
		await expect(card).toHaveCount(0);

		await show();
		await pressController(page, 'Enter');
		await expect(card).toBeVisible();
		await expect(page).toHaveURL(/\/(saves)?$/);
		await expect(grid).toBeFocused();
		await expect(grid).toHaveAttribute(
			'aria-activedescendant',
			await card.evaluate((node) => node.closest('.save-card')!.id)
		);
		await addSaves.click();
		await expect(showHidden).toBeVisible();
		await pressController(page, 'Escape');
		await reloadRoute(page);
		await expect(card).toBeVisible();
		await addSaves.tap();
		await expect(showHidden).toContainText('None hidden');
		await showHidden.tap();
		await expect(hidden.getByText('No Save Files are hidden.')).toBeVisible();
		await expect(hidden.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
		await pressController(page, 'Enter');
		await expect(showHidden).toBeFocused();
		await pressController(page, 'Escape');
		await expect(showHidden).toHaveCount(0);
		const after = await readArtifacts(page);
		expect(after).toEqual(before);
		expect(after.bytes).toEqual(Array.from(await readFile(fixture)));
	});
});

test('hidden Save Files leave Game Groups and Unhide puts them back', async ({ page }) => {
	const view = async (label: 'Flat' | 'By game') => {
		await loadRoute(page, '/settings');
		await page
			.getByRole('group', { name: 'Saves view' })
			.getByRole('button', { name: label, exact: true })
			.click();
		await loadRoute(page, '/saves');
	};
	const hide = async (name: string) => {
		await page
			.getByRole('button', { name: 'Open Save File Menu for ' + name, exact: true })
			.click();
		await page.getByRole('button', { name: 'Hide', exact: true }).click();
		await expect(page.locator(`.save-card [aria-label="Open ${name} in Boxes"]`)).toHaveCount(0);
	};
	const group = (count: number) =>
		page.getByRole('button', { name: `Choose a Pokemon Emerald Save File, ${count} Save Files` });
	await page.setViewportSize({ width: 960, height: 720 });
	await loadRoute(page, '/');
	const buffer = await readFile(fixture);
	for (const name of ['a.sav', 'b.sav', 'c.sav']) {
		await page
			.locator('#save-file-input')
			.setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
		if (name !== 'a.sav') await chooseImportAsNew(page);
		await expect(page.locator(`.save-card [aria-label="Open ${name} in Boxes"]`)).toBeVisible();
	}
	await hide('a.sav');
	await view('By game');
	await expect(group(2)).toBeVisible();
	await group(2).click();
	const chooser = page.getByRole('dialog', { name: 'Choose Pokemon Emerald Save File' });
	await expect(chooser.getByRole('button', { name: /^Open (b|c)\.sav in Boxes/ })).toHaveCount(2);
	await expect(chooser.getByRole('button', { name: /^Open a\.sav/ })).toHaveCount(0);
	await chooser.getByRole('button', { name: 'Open Save File Menu for b.sav', exact: true }).click();
	await page.getByRole('button', { name: 'Hide', exact: true }).click();
	const only = page.locator('.save-card [aria-label="Open c.sav in Boxes"]');
	await expect(only).toBeVisible();
	await expect(group(2)).toHaveCount(0);
	await expect(page.getByRole('grid', { name: 'Saves collections' })).toHaveAttribute(
		'aria-activedescendant',
		await only.evaluate((node) => node.closest('.save-card')!.id)
	);
	await hide('c.sav');
	await expect(page.locator('.save-card')).toHaveCount(0);
	await expect(page.getByText('Every Save File is hidden')).toBeVisible();
	await page.locator('#saves-target-import button').click();
	await page.getByRole('button', { name: /Show hidden saves/ }).click();
	await page.getByRole('button', { name: 'Unhide a.sav' }).click();
	await expect(page.locator('.save-card [aria-label="Open a.sav in Boxes"]')).toBeVisible();
	await page.locator('#saves-target-import button').click();
	await page.getByRole('button', { name: /Show hidden saves/ }).click();
	await page.getByRole('button', { name: 'Unhide c.sav' }).click();
	await expect(group(2)).toBeVisible();
	await expect(page.getByRole('grid', { name: 'Saves collections' })).toHaveAttribute(
		'aria-activedescendant',
		'saves-target-game-E'
	);
});

test('a hidden Save File still matches a repeat import and stays hidden after Replace', async ({
	page
}) => {
	const revised = Buffer.from(await readFile(fixture));
	revised[revised.length - 1] ^= 0xff;
	await loadRoute(page, '/');
	await page.locator('#save-file-input').setInputFiles(fixture);
	await page
		.getByRole('button', {
			name: 'Open Save File Menu for emerald-011020251345.sav',
			exact: true
		})
		.click();
	await page.getByRole('button', { name: 'Hide', exact: true }).click();
	await expect(page.locator('.save-card')).toHaveCount(0);

	await page
		.locator('#save-file-input')
		.setInputFiles({ name: 'revised.sav', mimeType: 'application/octet-stream', buffer: revised });
	await page
		.getByRole('button', { name: /^Replace Existing.*Different revision · Hidden/ })
		.click({ timeout: 60_000 });
	await expect(
		page.getByText('emerald-011020251345.sav replaced with revised.sav. It stays hidden.')
	).toBeVisible();
	await expect(page.locator('.save-card')).toHaveCount(0);
});
