import { expectBoxesReady } from './boxes-ready.e2e-helper';
import { importSaveAsNewThroughSaves, importSaveThroughSaves } from './save-import.e2e-helper';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadRoute, reloadRoute, settleMotion } from './route-load.e2e-helper';

const emeraldFixturePath = path.resolve(
	'test-fixtures/save-files/bl1ndbeholder-pokemon-saves/emerald-011020251345.sav'
);
const platinumFixturePath = path.resolve(
	'test-fixtures/save-files/raj-pokemon-save-backups/nds/pokemon-platinum-eu.sav'
);
const scarletFixturePath = path.resolve(
	'test-fixtures/save-files/raj-pokemon-save-backups/switch/pokemon-scarlet-2025-03-24-main.sav'
);
const letsGoEeveeFixturePath = path.resolve(
	'test-fixtures/save-files/raj-pokemon-save-backups/switch/pokemon-lets-go-eevee-2025-03-24-savedata.bin'
);
const aronEntityBytes =
	'rVIoJRblSsu7zMnI/xUAAwQAAgK+w9LDv///AH8OAAB+AQAAfwYAAAAoAAAhAGoAvQAdACMeCg8AAAAAAAAAAAAAAAAAN4uhozfCnwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

async function openEmptySaves(page: Page) {
	await loadRoute(page, '/');
	await page.evaluate(() => localStorage.setItem('pksx-last-storage-location-v1', 'box-0'));
	await page.evaluate(
		() =>
			new Promise<void>((resolve, reject) => {
				const request = indexedDB.deleteDatabase('pksx-saves');

				request.onerror = () => reject(request.error ?? new Error('Could not clear Saves.'));
				request.onsuccess = () => resolve();
			})
	);
	await reloadRoute(page);
	await expect(page).toHaveURL(/\/$/);
	await page.getByRole('button', { name: 'Open Main Menu' }).click();
	await page
		.getByRole('dialog', { name: 'Main Menu' })
		.getByRole('button', { name: /^Boxes/ })
		.click();
	await expect(page.locator('#box-grid')).toBeVisible({ timeout: 15000 });
	await expect(page.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expectBoxesReady(page);
}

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

async function expectControllerSlot(page: Page, id: string) {
	await expect(page.locator('#box-grid')).toHaveAttribute('aria-activedescendant', id);
	await expect(page.locator(`#${id}`)).toHaveAttribute('aria-selected', 'true');
}

async function comboboxList(combobox: Locator) {
	const listId = await combobox.getAttribute('aria-controls');
	if (!listId) throw new Error('Combobox list identity is missing.');
	return combobox.page().locator(`#${listId}`);
}

async function chooseComboboxOption(combobox: Locator, label: string) {
	await combobox.click();
	await (await comboboxList(combobox)).getByRole('option', { name: label, exact: true }).click();
}

async function comboboxValue(combobox: Locator) {
	return (await combobox.getAttribute('data-combobox-value')) ?? '';
}

async function chooseComboboxValue(combobox: Locator, value: string) {
	await combobox.click();
	await (await comboboxList(combobox)).locator(`[data-combobox-option-value="${value}"]`).click();
}

async function chooseAnotherComboboxOption(combobox: Locator) {
	const current = await comboboxValue(combobox);
	await combobox.click();
	const options = (await comboboxList(combobox)).getByRole('option');
	const count = await options.count();
	for (let index = 0; index < count; index += 1) {
		const option = options.nth(index);
		const value = await option.getAttribute('data-combobox-option-value');
		if (value !== current && (await option.getAttribute('aria-disabled')) !== 'true') {
			await option.click();
			return value ?? '';
		}
	}
	throw new Error('Expected another available Combobox option.');
}

async function installWorkspaceResponseHold(page: Page) {
	await page.addInitScript(() => {
		type TestWindow = typeof window & {
			__pksxWorkspaceRequestsToHold?: number;
			__pksxEngineRequests?: string[];
			__pksxHeldWorkspaceResponses?: number;
			__pksxResponseMethodToHold?: string;
			__pksxReleaseWorkspaceResponse?: (method: string) => void;
			__pksxReleaseWorkspaceResponses?: () => void;
		};
		const testWindow = window as TestWindow;
		const NativeWorker = window.Worker;
		const heldRequestMethods = new Map<string, string>();
		const releases: Array<{ method: string; invoke: () => void }> = [];
		testWindow.__pksxEngineRequests = [];
		testWindow.__pksxWorkspaceRequestsToHold = 0;
		testWindow.__pksxHeldWorkspaceResponses = 0;
		testWindow.__pksxResponseMethodToHold = 'loadSaveWorkspace';
		testWindow.__pksxReleaseWorkspaceResponse = (method) => {
			const index = releases.findIndex((release) => release.method === method);
			if (index >= 0) releases.splice(index, 1)[0]?.invoke();
		};
		testWindow.__pksxReleaseWorkspaceResponses = () => {
			heldRequestMethods.clear();
			for (const release of releases.splice(0)) release.invoke();
		};

		window.Worker = new Proxy(NativeWorker, {
			construct(Target, args: ConstructorParameters<typeof Worker>) {
				const worker = new Target(...args);
				const postMessage = worker.postMessage.bind(worker);
				worker.postMessage = new Proxy(postMessage, {
					apply(target, thisArg, args) {
						const request = args[0] as { id?: string; method?: string } | null;
						if (request?.method) testWindow.__pksxEngineRequests?.push(request.method);
						const remaining = testWindow.__pksxWorkspaceRequestsToHold ?? 0;
						if (
							request?.id &&
							request.method === (testWindow.__pksxResponseMethodToHold ?? 'loadSaveWorkspace') &&
							remaining !== 0
						) {
							if (remaining > 0) testWindow.__pksxWorkspaceRequestsToHold = remaining - 1;
							heldRequestMethods.set(request.id, request.method);
						}
						return Reflect.apply(target, thisArg, args);
					}
				}) as typeof worker.postMessage;
				const addEventListener = worker.addEventListener.bind(worker);
				worker.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
					if (type !== 'message') {
						addEventListener(type, listener);
						return;
					}
					addEventListener(type, (event: Event) => {
						const message = (event as MessageEvent).data as { id?: string } | null;
						const invoke = () => {
							if (typeof listener === 'function') listener.call(worker, event);
							else listener.handleEvent(event);
						};
						const method = message?.id ? heldRequestMethods.get(message.id) : undefined;
						if (!message?.id || !method) {
							invoke();
							return;
						}
						heldRequestMethods.delete(message.id);
						testWindow.__pksxHeldWorkspaceResponses =
							(testWindow.__pksxHeldWorkspaceResponses ?? 0) + 1;
						releases.push({ method, invoke });
					});
				}) as typeof worker.addEventListener;
				return worker;
			}
		}) as typeof Worker;
	});
}

async function installPreservationReadFailure(page: Page) {
	await page.addInitScript(() => {
		const NativeWorker = window.Worker;
		const testWindow = window as typeof window & { __failNextPreservationRead?: boolean };
		testWindow.__failNextPreservationRead = false;
		window.Worker = new Proxy(NativeWorker, {
			construct(Target, args: ConstructorParameters<typeof Worker>) {
				const worker = new Target(...args);
				const addEventListener = worker.addEventListener.bind(worker);
				worker.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
					if (type !== 'message') return addEventListener(type, listener);
					addEventListener(type, (event: Event) => {
						const message = (event as MessageEvent).data as { method?: string } | null;
						const failed =
							message?.method === 'readPreservationPayload' &&
							testWindow.__failNextPreservationRead;
						if (failed) testWindow.__failNextPreservationRead = false;
						const delivered = failed
							? new MessageEvent('message', {
									data: {
										...(event as MessageEvent).data,
										result: {
											ok: false,
											value: null,
											error: {
												code: 'unsupported-preservation-payload',
												message: 'Injected projection failure.'
											}
										}
									}
								})
							: event;
						if (typeof listener === 'function') listener.call(worker, delivered);
						else listener.handleEvent(delivered);
					});
				}) as typeof worker.addEventListener;
				return worker;
			}
		}) as typeof Worker;
	});
}

async function holdWorkspaceResponses(page: Page, count = -1, method = 'loadSaveWorkspace') {
	await page.evaluate(
		({ responses, responseMethod }) => {
			const testWindow = window as typeof window & {
				__pksxWorkspaceRequestsToHold?: number;
				__pksxResponseMethodToHold?: string;
			};
			testWindow.__pksxWorkspaceRequestsToHold = responses;
			testWindow.__pksxResponseMethodToHold = responseMethod;
		},
		{ responses: count, responseMethod: method }
	);
}

async function waitForHeldWorkspaceResponses(page: Page, count = 1) {
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window as typeof window & { __pksxHeldWorkspaceResponses?: number })
						.__pksxHeldWorkspaceResponses ?? 0
			)
		)
		.toBeGreaterThanOrEqual(count);
}

async function releaseWorkspaceResponses(page: Page) {
	await page.evaluate(() => {
		const testWindow = window as typeof window & {
			__pksxWorkspaceRequestsToHold?: number;
			__pksxResponseMethodToHold?: string;
			__pksxReleaseWorkspaceResponses?: () => void;
		};
		testWindow.__pksxWorkspaceRequestsToHold = 0;
		testWindow.__pksxResponseMethodToHold = 'loadSaveWorkspace';
		testWindow.__pksxReleaseWorkspaceResponses?.();
	});
}

async function releaseWorkspaceResponse(page: Page, method: string) {
	await page.evaluate(
		(responseMethod) =>
			(
				window as typeof window & {
					__pksxReleaseWorkspaceResponse?: (method: string) => void;
				}
			).__pksxReleaseWorkspaceResponse?.(responseMethod),
		method
	);
}

async function restoreEditingBackup(page: Page) {
	await chooseMainMenu(page, 'Backup Browser');
	const browser = page.getByRole('dialog', { name: 'Backup Browser' });
	await expect(browser).toBeVisible();
	await browser
		.locator('article')
		.filter({ hasText: 'Save File editing' })
		.getByRole('button', { name: 'Restore', exact: true })
		.click();
	await browser.locator('#backup-browser-confirm-restore').click();
	await expect(browser).toBeHidden({ timeout: 15000 });
}

test.afterEach(async ({ page }) => {
	if (!page.isClosed()) await releaseWorkspaceResponses(page);
});

test('workspace response hold targets requests started after it is armed', async ({ page }) => {
	await installWorkspaceResponseHold(page);
	await loadRoute(page, '/boxes');
	await page.evaluate(() => {
		const worker = new Worker(
			URL.createObjectURL(
				new Blob(
					[
						`const pending = [];
						onmessage = ({ data }) => data.type === 'request'
							? pending.push(data)
							: pending.splice(0).forEach((response) => postMessage(response));`
					],
					{ type: 'text/javascript' }
				)
			)
		);
		const testWindow = window as typeof window & {
			__pksxHoldProbe?: { worker: Worker; responses: string[] };
		};
		testWindow.__pksxHoldProbe = { worker, responses: [] };
		worker.addEventListener('message', (event) => {
			testWindow.__pksxHoldProbe?.responses.push((event.data as { id: string }).id);
		});
	});
	const post = (message: { type: string; id?: string; method?: string }) =>
		page.evaluate((value) => {
			(
				window as typeof window & {
					__pksxHoldProbe?: { worker: Worker };
				}
			).__pksxHoldProbe?.worker.postMessage(value);
		}, message);
	const responses = () =>
		page.evaluate(
			() =>
				(
					window as typeof window & {
						__pksxHoldProbe?: { responses: string[] };
					}
				).__pksxHoldProbe?.responses
		);

	await post({ type: 'request', id: 'pre-arm', method: 'loadSaveWorkspace' });
	await holdWorkspaceResponses(page, 1);
	await post({ type: 'release' });
	await expect.poll(responses).toEqual(['pre-arm']);

	await post({
		type: 'request',
		id: 'post-arm',
		method: 'loadSaveWorkspace'
	});
	await post({ type: 'release' });
	await waitForHeldWorkspaceResponses(page);
	await expect.poll(responses).toEqual(['pre-arm']);

	await releaseWorkspaceResponses(page);
	await expect.poll(responses).toEqual(['pre-arm', 'post-arm']);

	await holdWorkspaceResponses(page, 1);
	await post({
		type: 'request',
		id: 'released-before-response',
		method: 'loadSaveWorkspace'
	});
	await releaseWorkspaceResponses(page);
	await post({ type: 'release' });
	await expect.poll(responses).toEqual(['pre-arm', 'post-arm', 'released-before-response']);
});

async function choosePokemonEditorSection(page: Page, section: string) {
	const button = page.locator(`#pokemon-editor-section-${section}`);
	await button.click();
	await expect(button).toHaveAttribute('aria-current', 'page');
}

async function applyMoveSetQuickFixToEditorDraft(page: Page, editor: Locator) {
	await choosePokemonEditorSection(page, 'move-set');
	await editor.getByRole('button', { name: 'Legality' }).click();
	const report = page.getByRole('dialog', { name: 'Legality Check' });
	await expect(report).toBeVisible({ timeout: 15000 });
	await expect(editor).toBeHidden();
	await expect(report.locator('[data-legality-proposed-fixes]').first()).toBeVisible();
	await expect(report.getByRole('button', { name: 'Apply Move Set Fix' })).toHaveCount(1);
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toHaveCount(1);
	await report.getByRole('button', { name: 'Apply Move Set Fix' }).click();
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toHaveCount(0, {
		timeout: 15000
	});
	await report.getByRole('button', { name: 'Close report' }).click();
	await expect(editor).toBeVisible();
	await expect(page.locator('#pokemon-editor-section-move-set')).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(editor.getByRole('button', { name: 'Legality' })).toBeFocused();
}

async function chooseMainMenu(
	page: Page,
	label: 'Boxes' | 'Trainer' | 'Bag' | 'Saves' | 'Settings' | 'Backup Browser'
) {
	await page.getByRole('button', { name: 'Open Main Menu' }).click();
	await page
		.getByRole('dialog', { name: 'Main Menu' })
		.getByRole('button', { name: new RegExp(`^${label}`) })
		.click();
	await expect(page.getByRole('dialog', { name: 'Main Menu' })).toHaveCount(0);
}

type ActualRouteSaveFileDestination = {
	label: 'Trainer' | 'Bag';
	path: RegExp;
	field: (page: Page) => Locator;
	reachInitialField: (page: Page, field: Locator) => Promise<void>;
};

const actualRouteSaveFileDestinations: ActualRouteSaveFileDestination[] = [
	{
		label: 'Trainer',
		path: /\/trainer$/,
		field: (page) => page.getByLabel('Trainer name'),
		reachInitialField: async (_page, field) => expect(field).toBeFocused()
	},
	{
		label: 'Bag',
		path: /\/bag$/,
		field: (page) => page.locator('input[data-ledger-draft="item-quantity"]').first(),
		reachInitialField: async (page, field) => {
			await expect(field.locator('..').getByRole('button').first()).toBeFocused();
			await pressController(page, 'ArrowRight');
			await expect(field).toBeFocused();
		}
	}
];

async function actualRouteSaveFileDestination(
	page: Page,
	destination: ActualRouteSaveFileDestination,
	firstVisit = false
) {
	await chooseMainMenu(page, destination.label);
	await expect(page).toHaveURL(destination.path);
	const field = destination.field(page);
	await expect(field).toBeVisible({ timeout: 15000 });
	if (firstVisit) await destination.reachInitialField(page, field);
	else await expect(field).toBeFocused();
	return field;
}

async function expectActiveSaveOwner(page: Page, fileName: string, timeout = 15000) {
	await expect(page.locator('.boxes-route')).toHaveAttribute('data-active-save-file-id', /.+/, {
		timeout
	});
	await expect(page.getByRole('button', { name: `Open Box Menu for ${fileName}` })).toBeVisible({
		timeout
	});
}

async function activeSaveFileId(page: Page) {
	return page.evaluate(
		() =>
			new Promise<string | null>((resolve, reject) => {
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const database = open.result;
					const request = database
						.transaction('appState', 'readonly')
						.objectStore('appState')
						.get('activeSaveFileId');
					request.onerror = () => reject(request.error);
					request.onsuccess = () => {
						database.close();
						resolve((request.result as { value?: string } | undefined)?.value ?? null);
					};
				};
			})
	);
}

async function openBackupBrowser(page: Page) {
	await chooseMainMenu(page, 'Backup Browser');
	return page.getByRole('dialog', { name: 'Backup Browser' });
}

async function expectControllerHighlights(page: Page, scope: Locator) {
	const controls = scope.locator(
		'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]):not([type="file"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([role="grid"])'
	);
	let audited = 0;

	for (let index = 0; index < (await controls.count()); index += 1) {
		const control = controls.nth(index);
		if (!(await control.isVisible())) continue;

		await control.focus();
		await expect(control).toHaveCSS('outline-style', 'solid');
		await expect
			.poll(() => control.evaluate((element) => parseFloat(getComputedStyle(element).outlineWidth)))
			.toBeGreaterThanOrEqual(3);
		audited += 1;
	}

	expect(audited).toBeGreaterThan(0);
}

async function importEmeraldThroughSaves(page: Page) {
	await loadRoute(page, '/');
	await importSaveThroughSaves(page, emeraldFixturePath);

	await loadRoute(page, '/boxes');
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' })
	).toBeVisible({ timeout: 15000 });
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
}

async function importPlatinumThroughSaves(page: Page) {
	await loadRoute(page, '/');
	await importSaveThroughSaves(page, platinumFixturePath);

	await loadRoute(page, '/boxes');
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for pokemon-platinum-eu.sav' })
	).toBeVisible({ timeout: 15000 });
	await page.getByRole('button', { name: 'Next Location' }).click();
	await expect(page.getByRole('heading', { name: 'Box 02' })).toBeVisible({ timeout: 15000 });
	await page.getByRole('button', { name: 'Next Location' }).click();
	await expect(page.getByRole('heading', { name: 'Box 03' })).toBeVisible({ timeout: 15000 });
	await expect(page.locator('#box-2-slot-18')).toContainText('MEW', { timeout: 15000 });
}

async function importLetsGoEeveeThroughSaves(page: Page) {
	await loadRoute(page, '/');
	await importSaveThroughSaves(page, letsGoEeveeFixturePath);

	await loadRoute(page, '/boxes');
	await expect(
		page.getByRole('button', {
			name: 'Open Box Menu for pokemon-lets-go-eevee-2025-03-24-savedata.bin'
		})
	).toBeVisible({ timeout: 15000 });
}

async function importScarletThroughSaves(page: Page) {
	await loadRoute(page, '/');
	await importSaveThroughSaves(page, scarletFixturePath);

	await loadRoute(page, '/boxes');
	await expect(
		page.getByRole('button', {
			name: 'Open Box Menu for pokemon-scarlet-2025-03-24-main.sav'
		})
	).toBeVisible({ timeout: 60000 });
	await expect(page.locator('.box-pane.active-pane')).not.toHaveAttribute('aria-busy', 'true', {
		timeout: 60000
	});
}

async function showPartyFromFirstBox(page: Page) {
	const pane = page.locator('.box-pane.active-pane');
	await pane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(pane.getByRole('heading', { name: 'Party', exact: true })).toBeVisible({
		timeout: 60000
	});
}

async function showFirstBoxFromParty(page: Page) {
	const pane = page.locator('.box-pane.active-pane');
	await pane.getByRole('button', { name: 'Next Location' }).click();
	await expect(pane.getByRole('heading', { name: 'Box 01' })).toBeVisible({ timeout: 60000 });
}

async function openDuplicateEmeraldPanes(page: Page) {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();

	const panes = page.locator('.box-pane');
	await expect(panes).toHaveCount(2);
	await expect(panes.nth(1).locator('[id$="box-0-slot-1"]')).toContainText('ILLUMISE', {
		timeout: 15000
	});
	await expect(panes.nth(1).locator('[id$="box-0-slot-1"]')).toBeEnabled();
	return panes;
}

async function seedPokemonStorageBoxes(page: Page, boxCount: number) {
	await page.evaluate(
		(boxes) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error ?? new Error('Could not open Pokemon Storage.'));
				open.onsuccess = () => {
					const database = open.result;
					const transaction = database.transaction('manifest', 'readwrite');
					const store = transaction.objectStore('manifest');
					const read = store.get('current');
					read.onerror = () => reject(read.error ?? new Error('Could not read Pokemon Storage.'));
					read.onsuccess = () => {
						const manifest = read.result;
						if (!manifest) {
							transaction.abort();
							reject(new Error('Pokemon Storage catalog is missing.'));
							return;
						}
						const now = '2026-05-16T12:00:00.000Z';
						for (let index = manifest.boxes.length; index < boxes; index += 1) {
							const id = crypto.randomUUID();
							manifest.boxes.push({
								id,
								name: `Box ${String(index + 1).padStart(2, '0')}`,
								revision: 0,
								createdAt: now,
								updatedAt: now
							});
							manifest.boxOrder.push(id);
						}
						manifest.revision += 1;
						manifest.updatedAt = now;
						store.put(manifest, 'current');
					};
					transaction.onerror = () =>
						reject(transaction.error ?? new Error('Could not seed Pokemon Storage.'));
					transaction.oncomplete = () => {
						database.close();
						resolve();
					};
				};
			}),
		boxCount
	);
}

async function seedOccupiedPokemonStorageSlot(page: Page) {
	await page.evaluate(
		(entityBytesBase64) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error ?? new Error('Could not open Saves.'));
				open.onsuccess = () => {
					const database = open.result;
					const transaction = database.transaction('pokemonStorage', 'readwrite');
					const store = transaction.objectStore('pokemonStorage');
					store.put({
						id: 'pokemon-storage',
						schemaVersion: 1,
						boxCount: 3,
						boxSlotCount: 30,
						updatedAt: '2026-09-08T12:00:00.000Z',
						boxes: Array.from({ length: 3 }, (_, box) => ({
							index: box,
							name: `Box ${String(box + 1).padStart(2, '0')}`,
							slots: Array.from({ length: 30 }, (_, slot) => ({
								box,
								slot,
								pokemon:
									box === 0 && slot === 0
										? {
												label: 'ARON',
												detail: 'Lv. 11',
												level: 11,
												experience: 1331,
												speciesId: 304,
												form: 0,
												isEgg: false,
												spriteIdentity: {
													speciesId: 304,
													form: 0,
													isEgg: false,
													isShiny: false,
													displaySex: 'default'
												},
												entityBytesBase64,
												origin: {
													entryMode: 'imported',
													originSaveFileName: null,
													originGame: null,
													originalTrainer: null,
													trainerId: null,
													enteredAt: '2026-09-08T12:00:00.000Z'
												}
											}
										: null
							}))
						}))
					});
					transaction.onerror = () =>
						reject(transaction.error ?? new Error('Could not seed Pokemon Storage.'));
					transaction.oncomplete = () => {
						database.close();
						resolve();
					};
				};
			}),
		aronEntityBytes
	);
	await page.evaluate(
		() =>
			new Promise<void>((resolve, reject) => {
				const opening = indexedDB.open('pksx-saves');
				opening.onerror = () => reject(opening.error);
				opening.onsuccess = () => {
					const db = opening.result;
					const transaction = db.transaction('manifest', 'readwrite');
					transaction.objectStore('manifest').delete('current');
					transaction.oncomplete = () => {
						db.close();
						resolve();
					};
					transaction.onerror = () => reject(transaction.error);
				};
			})
	);
}

async function removeSaveBytes(page: Page, fileName: string) {
	await page.evaluate(
		(name) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error ?? new Error('Could not open Saves.'));
				open.onsuccess = () => {
					const database = open.result;
					const transaction = database.transaction(['saveFiles', 'saveBytes'], 'readwrite');
					const saves = transaction.objectStore('saveFiles').getAll();
					saves.onerror = () => reject(saves.error ?? new Error('Could not read Saves.'));
					saves.onsuccess = () => {
						const save = (
							saves.result as Array<{ id: string; originalFileName: string | null }>
						).find((candidate) => candidate.originalFileName === name);
						if (save) transaction.objectStore('saveBytes').delete(save.id);
					};
					transaction.onerror = () =>
						reject(transaction.error ?? new Error('Could not remove Save bytes.'));
					transaction.oncomplete = () => {
						database.close();
						resolve();
					};
				};
			}),
		fileName
	);
}

async function backupCount(page: Page) {
	return page.evaluate(
		() =>
			new Promise<number>((resolve, reject) => {
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error ?? new Error('Could not open Saves.'));
				open.onsuccess = () => {
					const database = open.result;
					const transaction = database.transaction('backups', 'readonly');
					const request = transaction.objectStore('backups').count();
					request.onerror = () => reject(request.error ?? new Error('Could not count Backups.'));
					request.onsuccess = () => resolve(request.result);
					transaction.oncomplete = () => database.close();
				};
			})
	);
}

async function workspaceBytesHashForFile(page: Page, fileName: string) {
	return page.evaluate(
		(name) =>
			new Promise<string | null>((resolve, reject) => {
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error ?? new Error('Could not open Saves.'));
				open.onsuccess = () => {
					const database = open.result;
					const transaction = database.transaction(
						['saveFiles', 'saveBytes', 'workspaces'],
						'readonly'
					);
					const savesRequest = transaction.objectStore('saveFiles').getAll();
					const saveBytesRequest = transaction.objectStore('saveBytes').getAll();
					const workspacesRequest = transaction.objectStore('workspaces').getAll();
					transaction.onerror = () =>
						reject(transaction.error ?? new Error('Could not read Workspace bytes.'));
					transaction.oncomplete = async () => {
						const save = (
							savesRequest.result as Array<{ id: string; originalFileName: string | null }>
						).find((candidate) => candidate.originalFileName === name);
						const workspaceBytes = (
							workspacesRequest.result as Array<{ saveFileId: string; bytes: Uint8Array }>
						).find((candidate) => candidate.saveFileId === save?.id)?.bytes;
						const originalBytes = (
							saveBytesRequest.result as Array<{ saveFileId: string; bytes: Uint8Array }>
						).find((candidate) => candidate.saveFileId === save?.id)?.bytes;
						database.close();
						const persistedBytes = workspaceBytes ?? originalBytes;
						if (!persistedBytes) {
							resolve(null);
							return;
						}
						const bytes = new Uint8Array(persistedBytes.byteLength);
						bytes.set(persistedBytes);
						const digest = await crypto.subtle.digest('SHA-256', bytes.buffer);
						resolve(
							Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
								''
							)
						);
					};
				};
			}),
		fileName
	);
}

async function persistedSavesStateSnapshot(page: Page) {
	return page.evaluate(
		() =>
			new Promise<string>((resolve, reject) => {
				const stores = [
					'saveFiles',
					'saveBytes',
					'workspaces',
					'pokemonStorage',
					'backups',
					'backupBytes'
				] as const;
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error ?? new Error('Could not open Saves.'));
				open.onsuccess = () => {
					const database = open.result;
					const transaction = database.transaction(stores, 'readonly');
					const requests = stores.map((store) => transaction.objectStore(store).getAll());
					transaction.onerror = () =>
						reject(transaction.error ?? new Error('Could not read persisted Saves state.'));
					transaction.oncomplete = () => {
						resolve(JSON.stringify(requests.map((request) => request.result)));
						database.close();
					};
				};
			})
	);
}

async function backupRecords(page: Page) {
	return page.evaluate(
		() =>
			new Promise<Array<{ saveFileName: string | null; reason: string; bytes: number[] }>>(
				(resolve, reject) => {
					const open = indexedDB.open('pksx-saves');
					open.onerror = () => reject(open.error ?? new Error('Could not open Saves.'));
					open.onsuccess = () => {
						const database = open.result;
						const transaction = database.transaction(
							['saveFiles', 'backups', 'backupBytes'],
							'readonly'
						);
						const savesRequest = transaction.objectStore('saveFiles').getAll();
						const backupsRequest = transaction.objectStore('backups').getAll();
						const bytesRequest = transaction.objectStore('backupBytes').getAll();
						transaction.onerror = () =>
							reject(transaction.error ?? new Error('Could not read Backups.'));
						transaction.oncomplete = () => {
							const saves = savesRequest.result as Array<{
								id: string;
								originalFileName: string | null;
							}>;
							const bytes = bytesRequest.result as Array<{ backupId: string; bytes: Uint8Array }>;
							resolve(
								(
									backupsRequest.result as Array<{
										id: string;
										saveFileId: string;
										reason: string;
									}>
								).map((backup) => ({
									saveFileName:
										saves.find((save) => save.id === backup.saveFileId)?.originalFileName ?? null,
									reason: backup.reason,
									bytes: Array.from(
										bytes.find((record) => record.backupId === backup.id)?.bytes ?? []
									)
								}))
							);
							database.close();
						};
					};
				}
			)
	);
}

type SafeArea = { top: number; right: number; bottom: number; left: number };

async function setSafeArea(page: Page, insets: SafeArea) {
	await page.evaluate(({ top, right, bottom, left }) => {
		const root = document.documentElement;
		root.style.setProperty('--safe-area-inset-top', `${top}px`);
		root.style.setProperty('--safe-area-inset-right', `${right}px`);
		root.style.setProperty('--safe-area-inset-bottom', `${bottom}px`);
		root.style.setProperty('--safe-area-inset-left', `${left}px`);
	}, insets);
}

async function shellExtents(page: Page) {
	return page.evaluate(() => {
		const shell = document.querySelector('.app-shell');
		return {
			bodyHeight: document.body.scrollHeight,
			bodyWidth: document.body.scrollWidth,
			htmlHeight: document.documentElement.scrollHeight,
			htmlWidth: document.documentElement.scrollWidth,
			shellHeight: shell?.scrollHeight ?? 0,
			shellWidth: shell?.scrollWidth ?? 0
		};
	});
}

async function expectLedgerShellGeometry(
	page: Page,
	destination: 'trainer' | 'bag',
	insets: SafeArea
) {
	await expect
		.poll(() =>
			page.evaluate(
				({ routeDestination, safeArea }) => {
					const root = document.querySelector<HTMLElement>(
						`[data-destination-root="${routeDestination}"]`
					);
					const shell = document.querySelector<HTMLElement>('.app-shell');
					const focus = document.activeElement as HTMLElement | null;
					const scrollport = document.querySelector<HTMLElement>(
						`[data-testid="${routeDestination}-ledger-scrollport"]`
					);
					const workspaceFile = root?.querySelector<HTMLElement>('.workspace-file');
					const mainMenuOpener = document.querySelector<HTMLElement>('#main-menu-opener');
					if (!root || !shell || !focus || !scrollport || !workspaceFile || !mainMenuOpener) {
						return false;
					}
					const bounds = root.getBoundingClientRect();
					const scrollBounds = scrollport.getBoundingClientRect();
					const target = focus.getBoundingClientRect();
					const workspaceFileBounds = workspaceFile.getBoundingClientRect();
					const mainMenuOpenerBounds = mainMenuOpener.getBoundingClientRect();
					const headerClearsMainMenu =
						innerWidth !== 640 ||
						innerHeight !== 360 ||
						workspaceFileBounds.right <= mainMenuOpenerBounds.left;
					const stickyHeaderBottom =
						routeDestination === 'bag'
							? Math.max(
									scrollBounds.top,
									...Array.from(scrollport.querySelectorAll<HTMLElement>('.pocket-heading'))
										.map((header) => header.getBoundingClientRect())
										.filter(
											(header) =>
												header.top <= scrollBounds.top + 1 &&
												header.bottom > scrollBounds.top &&
												header.left < target.right &&
												header.right > target.left
										)
										.map((header) => header.bottom)
								)
							: scrollBounds.top;
					return (
						bounds.left >= safeArea.left &&
						bounds.top >= safeArea.top &&
						bounds.right <= innerWidth - safeArea.right &&
						bounds.bottom <= innerHeight - safeArea.bottom &&
						document.documentElement.scrollWidth <= innerWidth &&
						document.documentElement.scrollHeight <= innerHeight &&
						document.body.scrollWidth <= innerWidth &&
						document.body.scrollHeight <= innerHeight &&
						shell.scrollWidth <= shell.clientWidth &&
						shell.scrollHeight <= shell.clientHeight &&
						getComputedStyle(scrollport).overflowY === 'auto' &&
						headerClearsMainMenu &&
						scrollport.contains(focus) &&
						root.contains(focus) &&
						target.left >= bounds.left &&
						target.top >= bounds.top &&
						target.right <= bounds.right &&
						target.bottom <= bounds.bottom &&
						target.left >= safeArea.left &&
						target.top >= safeArea.top &&
						target.right <= innerWidth - safeArea.right &&
						target.bottom <= innerHeight - safeArea.bottom &&
						target.left >= scrollBounds.left &&
						target.top >= stickyHeaderBottom &&
						target.right <= scrollBounds.right &&
						target.bottom <= scrollBounds.bottom
					);
				},
				{ routeDestination: destination, safeArea: insets }
			)
		)
		.toBe(true);
}

async function boxLayoutMetrics(page: Page) {
	return page.evaluate(() => {
		const bounds = (selector: string) => {
			const element = document.querySelector<HTMLElement>(selector);
			if (!element) throw new Error(`Missing ${selector}.`);
			const rect = element.getBoundingClientRect();
			const style = getComputedStyle(element);
			return {
				top: rect.top,
				right: rect.right,
				bottom: rect.bottom,
				left: rect.left,
				width: rect.width,
				height: rect.height,
				clientWidth: element.clientWidth,
				clientHeight: element.clientHeight,
				scrollWidth: element.scrollWidth,
				scrollHeight: element.scrollHeight,
				overflowX: style.overflowX,
				overflowY: style.overflowY
			};
		};
		const slots = Array.from(document.querySelectorAll<HTMLElement>('.location-grid .slot'));
		const firstSlot = slots[0]?.getBoundingClientRect();
		const lastSlot = slots.at(-1)?.getBoundingClientRect();

		return {
			route: bounds('.boxes-route'),
			workspace: bounds('.storage-workspace'),
			pane: bounds('.box-pane'),
			header: bounds('.pane-header'),
			title: bounds('.box-title h2'),
			occupancy: bounds('.box-title b'),
			control: bounds('.source-chip'),
			grid: bounds('.location-grid'),
			rail: bounds('.detail-rail'),
			slotCount: slots.length,
			slotWidth: firstSlot?.width ?? 0,
			slotHeight: firstSlot?.height ?? 0,
			lastSlotRight: lastSlot?.right ?? 0,
			lastSlotBottom: lastSlot?.bottom ?? 0,
			caption: parseFloat(
				getComputedStyle(
					document.querySelector<HTMLElement>('.storage-workspace')!
				).getPropertyValue('--pksx-type-caption')
			),
			label: parseFloat(
				getComputedStyle(
					document.querySelector<HTMLElement>('.storage-workspace')!
				).getPropertyValue('--pksx-type-label')
			)
		};
	});
}

async function edgeSurfaceBounds(page: Page) {
	await settleMotion(page);
	return page.locator('.edge-menu-layer').evaluate((layer) => {
		const panel = layer.querySelector('[role="dialog"]');
		const backdrop = layer.querySelector('.edge-menu-backdrop');
		const layerRect = layer.getBoundingClientRect();
		const panelRect = panel?.getBoundingClientRect();
		const backdropRect = backdrop?.getBoundingClientRect();
		return {
			layer: {
				top: layerRect.top,
				right: layerRect.right,
				bottom: layerRect.bottom,
				left: layerRect.left,
				width: layerRect.width,
				height: layerRect.height
			},
			panel: panelRect
				? {
						top: panelRect.top,
						right: panelRect.right,
						bottom: panelRect.bottom,
						left: panelRect.left,
						width: panelRect.width,
						height: panelRect.height
					}
				: null,
			backdrop: backdropRect
				? {
						top: backdropRect.top,
						right: backdropRect.right,
						bottom: backdropRect.bottom,
						left: backdropRect.left,
						width: backdropRect.width,
						height: backdropRect.height
					}
				: null
		};
	});
}

async function takeoverBounds(page: Page) {
	await settleMotion(page);
	return page.locator('.takeover-safe-canvas').evaluate((layer) => {
		const panel = layer.querySelector('.takeover-frame');
		const layerRect = layer.getBoundingClientRect();
		const panelRect = panel?.getBoundingClientRect();
		return {
			layer: {
				top: layerRect.top,
				right: layerRect.right,
				bottom: layerRect.bottom,
				left: layerRect.left,
				width: layerRect.width,
				height: layerRect.height
			},
			panel: panelRect
				? {
						top: panelRect.top,
						right: panelRect.right,
						bottom: panelRect.bottom,
						left: panelRect.left,
						width: panelRect.width,
						height: panelRect.height
					}
				: null
		};
	});
}

function expectSafeCanvas(
	bounds: Pick<Awaited<ReturnType<typeof edgeSurfaceBounds>>, 'layer' | 'panel'>,
	viewport: { width: number; height: number },
	insets: SafeArea
) {
	expect(bounds.layer).toEqual({
		top: insets.top,
		right: viewport.width - insets.right,
		bottom: viewport.height - insets.bottom,
		left: insets.left,
		width: viewport.width - insets.left - insets.right,
		height: viewport.height - insets.top - insets.bottom
	});
	expect(bounds.panel?.width ?? 0).toBeGreaterThan(0);
	expect(bounds.panel?.height ?? 0).toBeGreaterThan(0);
}

function expectBackdropCoversViewport(
	bounds: Awaited<ReturnType<typeof edgeSurfaceBounds>>,
	viewport: { width: number; height: number }
) {
	expect(bounds.backdrop).toEqual({
		top: 0,
		right: viewport.width,
		bottom: viewport.height,
		left: 0,
		width: viewport.width,
		height: viewport.height
	});
}

async function expectLastSlotCommandVisible(page: Page) {
	const dialog = page.getByRole('dialog', { name: 'Slot actions' });
	const lastCommand = dialog.getByRole('button', { name: 'Trade with Switch' });
	await expect(lastCommand).toBeVisible({ timeout: 15000 });
	await lastCommand.focus();
	await expect(lastCommand).toBeFocused();
	await settleMotion(page);

	expect(
		await lastCommand.evaluate((command) => {
			const rowRect = command.parentElement?.getBoundingClientRect();
			const panelRect = command.closest('[role="dialog"]')?.getBoundingClientRect();
			return (
				rowRect !== undefined &&
				panelRect !== undefined &&
				rowRect.top >= panelRect.top &&
				rowRect.right <= panelRect.right &&
				rowRect.bottom <= panelRect.bottom &&
				rowRect.left >= panelRect.left &&
				command.contains(
					document.elementFromPoint(
						rowRect.left + rowRect.width / 2,
						rowRect.top + rowRect.height / 2
					)
				)
			);
		})
	).toBe(true);
}

async function expectSmallSlotCommandControls(page: Page) {
	const metrics = await page.getByRole('dialog', { name: 'Slot actions' }).evaluate((dialog) => ({
		token: parseFloat(getComputedStyle(dialog).getPropertyValue('--pksx-small-control-height')),
		heights: Array.from(
			dialog.querySelectorAll('.slot-command-row button'),
			(button) => button.getBoundingClientRect().height
		)
	}));
	expect(metrics.token).toBeGreaterThan(0);
	for (const height of metrics.heights) {
		expect(height).toBeGreaterThan(0);
		expect(height).toBeGreaterThanOrEqual(metrics.token - 0.5);
		expect(height).toBeLessThanOrEqual(metrics.token + 0.5);
	}
}

async function moveFirstEmeraldBoxSlotToThirdSlot(page: Page) {
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await expect(page.locator('#box-0-slot-0')).toContainText('Empty', { timeout: 15000 });
	await expect(page.locator('#box-0-slot-2')).toContainText('ARON');
}

async function fillEditorInput(input: Locator, value: string) {
	await input.click();
	await input.fill(value);
}

test('keyboard navigation moves deterministically across the box grid', async ({ page }) => {
	await openEmptySaves(page);
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-0 img.slot-sprite')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toHaveCSS('--slot-hue', '16');
	await expect(page.locator('#box-0-slot-0')).toHaveCSS('--slot-chroma', '0.09');
	await expect(page.locator('#box-0-slot-0')).not.toHaveClass(/dual-type/);
	await expect(page.locator('.portrait-card img')).toHaveCount(0);
	await expect(
		page.locator('img[src^="https://img.pokemondb.net"], img[src^="http://img.pokemondb.net"]')
	).toHaveCount(0);
	await page.locator('#box-grid').focus();

	await expect(page.locator('#box-0-slot-0')).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('ArrowRight');
	await expect(page.locator('#box-0-slot-1')).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowUp');
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('#location-control-pane-primary')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#box-0-slot-1')).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#box-0-slot-7')).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('ArrowLeft');
	await expect(page.locator('#box-0-slot-6')).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('ArrowLeft');
	await expect(page.locator('#box-0-slot-6')).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('ArrowUp');
	await expect(page.locator('#box-0-slot-0')).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('ArrowUp');
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
});

test('controller navigation highlights the active Slot without outlining the entire grid', async ({
	page
}) => {
	await openEmptySaves(page);
	await page.locator('#box-grid').focus();
	await pressController(page, 'ArrowRight');
	await expectControllerSlot(page, 'box-0-slot-1');

	const gridFocus = await page.locator('#box-grid').evaluate((grid) => ({
		focused: document.activeElement === grid,
		outline: getComputedStyle(grid).outlineStyle
	}));
	expect(gridFocus).toEqual({ focused: true, outline: 'none' });
	await expect(page.locator('#box-0-slot-1')).toHaveCSS('outline-style', 'solid');

	await chooseMainMenu(page, 'Saves');
	await pressController(page, 'ArrowDown');
	await expectControllerHighlights(page, page.locator('.saves-route'));
});

test('the active Slot uses one focus ring painted inside its bounds', async ({ page }) => {
	await openEmptySaves(page);
	const slot = page.locator('#box-0-slot-0');

	await page.evaluate(() => {
		document.documentElement.dataset.inputModality = 'controller';
	});
	await slot.focus();
	await expect(slot).toBeFocused();

	const focusPaint = await slot.evaluate((element) => {
		const styles = getComputedStyle(element);
		return {
			outlineStyle: styles.outlineStyle,
			outlineWidth: styles.outlineWidth
		};
	});

	expect(focusPaint).toEqual({ outlineStyle: 'solid', outlineWidth: '2px' });
});

test('compact box controls and keyboard shortcuts update the active box label', async ({
	page
}) => {
	await openEmptySaves(page);
	await seedPokemonStorageBoxes(page, 3);
	await reloadRoute(page);
	await page.locator('#box-grid').focus();

	await expect(page.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expect(page.locator('#box-0-slot-0')).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('#box-0-slot-1')).toHaveAttribute('aria-selected', 'true');

	await page.getByRole('button', { name: 'Next Location' }).click();
	await expect(page.getByRole('heading', { name: 'Box 02' })).toBeVisible();
	await expect(page.locator('#box-1-slot-1')).toHaveAttribute('aria-selected', 'true');
	await page.locator('#box-1-slot-0').focus();

	await page.locator('#box-grid').focus();
	await page.keyboard.press('PageDown');
	await expect(page.getByRole('heading', { name: 'Box 03' })).toBeVisible();
	await expect(page.locator('#box-2-slot-0')).toHaveAttribute('aria-selected', 'true');

	await page.keyboard.press('PageDown');
	await expect(page.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expect(page.locator('#box-0-slot-0')).toHaveAttribute('aria-selected', 'true');

	await page.getByRole('button', { name: 'Previous Location' }).click();
	await expect(page.getByRole('heading', { name: 'Box 03' })).toBeVisible();
	await expect(page.locator('#box-2-slot-0')).toHaveAttribute('aria-selected', 'true');
});

test('focus and rapid Box switching stay within engine work budgets', async ({
	page
}, testInfo) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const requests = (reset = false) =>
		page.evaluate((clear) => {
			const testWindow = window as typeof window & { __pksxEngineRequests?: string[] };
			const methods = testWindow.__pksxEngineRequests ?? [];
			if (clear) testWindow.__pksxEngineRequests = [];
			return methods;
		}, reset);
	await page.locator('#box-grid').focus();
	await expect.poll(() => requests()).toContain('listBoxSlots');
	await requests(true);
	for (let move = 0; move < 20; move += 1) {
		await pressController(page, move % 2 === 0 ? 'ArrowRight' : 'ArrowLeft');
		await expectControllerSlot(page, move % 2 === 0 ? 'box-0-slot-1' : 'box-0-slot-0');
	}
	await expectControllerSlot(page, 'box-0-slot-0');
	const focusRequests = await requests(true);
	expect(focusRequests, '20 focus moves must not call the engine').toEqual([]);

	await holdWorkspaceResponses(page, -1, 'listBoxSlots');
	for (let press = 0; press < 5; press += 1) await pressController(page, 'PageDown');
	await waitForHeldWorkspaceResponses(page, 1);
	await releaseWorkspaceResponses(page);
	await expect(page.locator('.box-pane.active-pane')).not.toHaveAttribute('aria-busy', 'true');
	await expect(page.getByRole('heading', { name: /Box 06/ })).toBeVisible();
	const boxRequests = await requests();
	const boxLoads = boxRequests.filter((method) => method === 'listBoxSlots').length;
	await testInfo.attach('engine-work-budget', {
		body: JSON.stringify({ focusRequests, boxRequests, boxLoads }),
		contentType: 'application/json'
	});
	console.log(
		`Engine work budgets: 20 focus moves = ${focusRequests.length} requests; five rapid Next Boxes = ${boxLoads} Box loads`
	);
	expect(boxLoads, 'five rapid Next Boxes must perform at most two Box loads').toBeGreaterThan(0);
	expect(boxLoads, 'five rapid Next Boxes must perform at most two Box loads').toBeLessThanOrEqual(
		2
	);
	expect(boxRequests, 'Box switching must not reload the complete Workspace').not.toContain(
		'loadSaveWorkspace'
	);
});

// Holds Next Box like a key repeat and returns the distinct Box titles the pane showed.
async function holdNextBox(page: Page) {
	await page.locator('#box-grid').focus();
	// Record every rendered title; sampling once per frame missed titles on busy runners.
	await page.evaluate(() => {
		const titles: string[] = [];
		(window as typeof window & { __boxTitles?: string[] }).__boxTitles = titles;
		const record = () => {
			const title = document.querySelector('.box-pane.active-pane h2')?.textContent?.trim() ?? '';
			if (title !== titles.at(-1)) titles.push(title);
		};
		record();
		new MutationObserver(record).observe(document.body, {
			subtree: true,
			childList: true,
			characterData: true
		});
	});

	// The queue loads only the latest Box, so slow loads skip some; real repeats come about every 33 ms.
	const readTitles = async () => {
		const shown = await page.evaluate(
			() => (window as typeof window & { __boxTitles?: string[] }).__boxTitles ?? []
		);
		return [...new Set(shown.filter((title) => /^BOX\d+$/.test(title)))];
	};
	let titles: string[] = [];
	for (let press = 0; press < 30 && titles.length < 5; press += 1) {
		await page.keyboard.down(']');
		await page.waitForTimeout(33);
		titles = await readTitles();
	}
	await page.keyboard.up(']');
	return titles;
}

test('holding Next Box shows each Save File Box while the key repeats', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const titles = await holdNextBox(page);
	expect(titles.length, `titles shown while held: ${titles.join(', ')}`).toBeGreaterThanOrEqual(5);
});

test('holding Next Box keeps showing Boxes when each Box loads slower than a key repeat', async ({
	page
}) => {
	// A slow device: every Box load finishes after the next repeat has already been pressed.
	await page.addInitScript(() => {
		const NativeWorker = window.Worker;
		window.Worker = class extends NativeWorker {
			addEventListener(
				type: string,
				listener: EventListenerOrEventListenerObject,
				options?: boolean | AddEventListenerOptions
			) {
				if (type !== 'message' || typeof listener !== 'function')
					return super.addEventListener(type, listener, options);
				return super.addEventListener(
					type,
					(event: Event) => {
						const data = (event as MessageEvent).data as { type?: string; method?: string };
						if (data?.type === 'response' && data.method === 'listBoxSlots')
							setTimeout(() => listener(event), 120);
						else listener(event);
					},
					options
				);
			}
		} as typeof Worker;
	});
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const titles = await holdNextBox(page);
	expect(titles.length, `titles shown while held: ${titles.join(', ')}`).toBeGreaterThanOrEqual(5);
});

test('direct Box Picker jumps across every Save File Box and restores focus', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const pickerControl = page.getByRole('button', {
		name: 'Open Box Picker for emerald-011020251345.sav'
	});

	await page.locator('#box-grid').focus();
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('#box-0-slot-1')).toHaveAttribute('aria-selected', 'true');
	await pickerControl.click();
	let picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(picker.getByRole('button', { name: /^Box \d{2}: BOX\d+/ })).toHaveCount(14);
	await picker.getByRole('button', { name: /^Box 14: BOX14/ }).click();
	await expect(page.getByRole('heading', { name: 'BOX14' })).toBeVisible({ timeout: 15000 });
	await expect(pickerControl).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#box-13-slot-1')).toHaveAttribute('aria-selected', 'true');
	await pickerControl.focus();

	await page.keyboard.press('Enter');
	picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(picker.getByRole('button', { name: /^Box 14: BOX14/ })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(picker).toBeHidden();
	await expect(pickerControl).toBeFocused();

	await pressController(page, 'Enter');
	await expect(picker).toBeVisible();
	await pressController(page, 'ArrowLeft');
	await expect(picker.getByRole('button', { name: /^Box 13: BOX13/ })).toBeFocused();
	await pressController(page, 'Enter');
	await expect(page.getByRole('heading', { name: 'BOX13' })).toBeVisible({ timeout: 15000 });
	await expect(pickerControl).toBeFocused();
});

test('Save File Box rename validates atomically, persists, and updates picker and pane', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const fileName = 'emerald-011020251345.sav';
	const pickerControl = page.getByRole('button', { name: `Open Box Picker for ${fileName}` });
	const before = await persistedSavesStateSnapshot(page);
	const bytesBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);

	await pickerControl.click();
	const picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await page.keyboard.press('ArrowUp');
	await expect(picker.getByRole('button', { name: 'Rename Box' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(picker.getByRole('button', { name: /^Box 01:/ })).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Enter');
	const input = picker.getByRole('textbox', { name: 'Box Name' });
	await expect(input).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(picker.getByRole('button', { name: /^Box 01:/ })).toBeFocused();
	await pressController(page, 'ArrowUp');
	await pressController(page, 'Enter');
	await expect(input).toBeFocused();
	await expect(input).toHaveAttribute('maxlength', '8');
	await input.fill('😀');
	await picker.getByRole('button', { name: 'Rename', exact: true }).click();
	await expect(picker).toContainText('cannot preserve exactly');
	await expect.poll(() => persistedSavesStateSnapshot(page)).toBe(before);

	await input.fill('FRIENDS');
	await pressController(page, 'ArrowDown');
	await expect(picker.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await pressController(page, 'ArrowDown');
	await expect(picker.getByRole('button', { name: 'Rename', exact: true })).toBeFocused();
	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await pressController(page, 'Enter');
	await waitForHeldWorkspaceResponses(page);
	await pressController(page, 'x');
	await expect(picker).toBeHidden();
	await releaseWorkspaceResponses(page);
	await expect.poll(() => backupCount(page)).toBe(backupsBefore + 1);
	await expect.poll(() => workspaceBytesHashForFile(page, fileName)).not.toBe(bytesBefore);
	await expect(page.getByRole('heading', { name: 'FRIENDS' })).toBeVisible();
	await pickerControl.click();
	await expect(picker.getByRole('button', { name: /^Box 01: FRIENDS/ })).toBeVisible();
	await picker.getByRole('button', { name: 'Close Box Picker' }).click();
	await reloadRoute(page);
	await expect(page.getByRole('heading', { name: 'FRIENDS' })).toBeVisible({ timeout: 15000 });
	await page.getByRole('button', { name: `Open Box Picker for ${fileName}` }).click();
	await expect(
		page.getByRole('dialog', { name: 'Choose a Box' }).getByRole('button', {
			name: /^Box 01: FRIENDS/
		})
	).toBeVisible();
});

test('Save File Box reorder persists atomically and keeps panes on the moved Box', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const fileName = 'emerald-011020251345.sav';
	const pickerControl = page.getByRole('button', { name: `Open Box Picker for ${fileName}` });
	const bytesBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);

	await pickerControl.click();
	let picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await pressController(page, 'ArrowUp');
	await expect(picker.getByRole('button', { name: 'Rename Box' })).toBeFocused();
	await pressController(page, 'ArrowRight');
	await expect(picker.getByRole('button', { name: 'Move Box' })).toBeFocused();
	await pressController(page, 'Enter');
	await expect(picker).toContainText('Choose the new position for BOX1.');
	await expect(picker.getByRole('button', { name: /^Box 01: BOX1/ })).toBeFocused();
	await pressController(page, 'ArrowRight');
	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await pressController(page, 'Enter');
	await waitForHeldWorkspaceResponses(page);
	await expect(picker.locator('.box-picker')).toHaveAttribute('aria-busy', 'true');
	await expect(picker).toContainText('Moving BOX1…');
	await releaseWorkspaceResponse(page, 'applySaveFileEditOperation');

	await expect.poll(() => backupCount(page)).toBe(backupsBefore + 1);
	await expect.poll(() => workspaceBytesHashForFile(page, fileName)).not.toBe(bytesBefore);
	await expect(picker.getByRole('button', { name: /^Box 01: BOX2/ })).toBeVisible();
	await expect(picker.getByRole('button', { name: /^Box 02: BOX1/ })).toBeFocused();
	await picker.getByRole('button', { name: 'Close Box Picker' }).click();
	await expect(page.getByRole('heading', { name: 'BOX1' })).toBeVisible();
	await reloadRoute(page);
	await expect(page.getByRole('heading', { name: 'BOX1' })).toBeVisible({ timeout: 15000 });
	await pickerControl.click();
	picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(picker.getByRole('button', { name: /^Box 01: BOX2/ })).toBeVisible();
	await expect(picker.getByRole('button', { name: /^Box 02: BOX1/ })).toHaveAttribute(
		'aria-current',
		'true'
	);
});

test('stale pane loads cannot replace a committed Box reorder', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const fileName = 'emerald-011020251345.sav';

	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();

	const panes = page.locator('.box-pane');
	const firstPane = panes.nth(0);
	const duplicatePane = panes.nth(1);
	await duplicatePane.getByRole('button', { name: `Open Box Picker for ${fileName}` }).click();
	const duplicatePicker = page.getByRole('dialog', { name: 'Choose a Box' });
	await holdWorkspaceResponses(page, 1, 'loadSaveWorkspace');
	await duplicatePicker.getByRole('button', { name: /^Box 03: BOX3/ }).click();
	await waitForHeldWorkspaceResponses(page);
	await expect(duplicatePane).toHaveAttribute('data-location', 'box-2');
	await expect(duplicatePane).toHaveAttribute('aria-busy', 'true');

	await firstPane.getByRole('button', { name: `Open Box Picker for ${fileName}` }).click();
	let picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await picker.getByRole('button', { name: 'Move Box' }).click();
	await picker.getByRole('button', { name: /^Box 02: BOX2/ }).click();
	await expect.poll(() => backupCount(page)).toBe(1);
	await expect(picker.getByRole('button', { name: /^Box 01: BOX2/ })).toBeVisible();
	await picker.getByRole('button', { name: 'Close Box Picker' }).click();

	await releaseWorkspaceResponse(page, 'loadSaveWorkspace');
	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await duplicatePane.getByRole('button', { name: `Open Box Picker for ${fileName}` }).click();
	picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(picker.getByRole('button', { name: /^Box 01: BOX2/ })).toBeVisible();
	await expect(picker.getByRole('button', { name: /^Box 02: BOX1/ })).toBeVisible();
});

test('a cacheless pane reloads from the committed Box reorder', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const fileName = 'emerald-011020251345.sav';

	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await holdWorkspaceResponses(page, 1);
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();
	await waitForHeldWorkspaceResponses(page);

	const panes = page.locator('.box-pane');
	const firstPane = panes.nth(0);
	const duplicatePane = panes.nth(1);
	await expect(duplicatePane).toHaveAttribute('aria-busy', 'true');

	await firstPane.getByRole('button', { name: `Open Box Picker for ${fileName}` }).click();
	let picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await picker.getByRole('button', { name: 'Move Box' }).click();
	await picker.getByRole('button', { name: /^Box 02: BOX2/ }).click();
	await expect.poll(() => backupCount(page)).toBe(1);
	await picker.getByRole('button', { name: 'Close Box Picker' }).click();

	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await expect(duplicatePane.getByRole('heading', { name: 'BOX1' })).toBeVisible();
	await expect(duplicatePane.getByRole('gridcell').first()).toContainText('ARON');
	await releaseWorkspaceResponse(page, 'loadSaveWorkspace');

	await duplicatePane.getByRole('button', { name: `Open Box Picker for ${fileName}` }).click();
	picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(picker.getByRole('button', { name: /^Box 01: BOX2/ })).toBeVisible();
	await expect(picker.getByRole('button', { name: /^Box 02: BOX1/ })).toBeVisible();
	await picker.getByRole('button', { name: 'Close Box Picker' }).click();
	await expect(duplicatePane.getByRole('gridcell').first()).toContainText('ARON');
});

test('stale Box loads cannot replace a committed Box rename', async ({ page }) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const pickerControl = page.getByRole('button', {
		name: 'Open Box Picker for emerald-011020251345.sav'
	});

	await pickerControl.click();
	const picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('Enter');
	await picker.getByRole('textbox', { name: 'Box Name' }).fill('FRIENDS');
	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await picker.getByRole('button', { name: 'Rename', exact: true }).click();
	await waitForHeldWorkspaceResponses(page);
	await pressController(page, 'x');
	await expect(picker).toBeHidden();

	await holdWorkspaceResponses(page, 1, 'listBoxSlots');
	await pressController(page, 'PageUp');
	await pressController(page, 'PageUp');
	await waitForHeldWorkspaceResponses(page, 2);
	await releaseWorkspaceResponse(page, 'applySaveFileEditOperation');
	await expect.poll(() => backupCount(page)).toBe(1);
	await pickerControl.click();
	await expect(picker.getByRole('button', { name: /^Box 01: FRIENDS/ })).toBeVisible();
	await picker.getByRole('button', { name: 'Close Box Picker' }).click();
	await releaseWorkspaceResponse(page, 'listBoxSlots');
	await expect(page.getByRole('heading', { name: 'BOX14' })).toBeVisible();

	await pickerControl.click();
	await expect(picker.getByRole('button', { name: /^Box 01: FRIENDS/ })).toBeVisible();
});

test('Save Files without Box Names retain numbered direct Box Picker navigation', async ({
	page
}) => {
	await openEmptySaves(page);
	await importLetsGoEeveeThroughSaves(page);
	const pickerControl = page.getByRole('button', {
		name: 'Open Box Picker for pokemon-lets-go-eevee-2025-03-24-savedata.bin'
	});

	await pickerControl.click();
	const picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(picker).toContainText('Box Names are not available for this Save File format.');
	await expect(picker).toContainText(
		'Box reordering is not supported for this Save File format or its protected slots.'
	);
	await expect(picker.getByRole('button', { name: 'Rename Box' })).toHaveCount(0);
	await expect(picker.getByRole('button', { name: 'Move Box' })).toHaveCount(0);
	await expect(picker.getByRole('button', { name: /^Box \d{2}/ })).toHaveCount(40);
	await picker.getByRole('button', { name: /^Box 40/ }).click();

	await expect(page.getByRole('heading', { name: 'Box 40' })).toBeVisible({ timeout: 15000 });
	await expect(pickerControl).toBeFocused();
});

test('switches to durable Pokemon Storage with focusable empty Slot actions', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await page.locator('#box-grid').focus();
	await pressController(page, 'x');
	await expect(page.getByRole('dialog', { name: 'Box Menu' })).toBeVisible();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page.getByRole('button', { name: /Pokemon Storage/ }).click();
	await expect(page.locator('.pane-state-tag')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');

	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page.getByRole('button', { name: 'Switch', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /011020251345.sav/ })
		.click();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });

	await seedPokemonStorageBoxes(page, 5);
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page).toHaveURL(/\/boxes$/);
	await expectBoxesReady(page);
	await expect(page.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await expect(
		page.getByRole('dialog', { name: 'Choose a Box' }).getByRole('button', { name: /^Box \d{2}/ })
	).toHaveCount(5);
	await page.getByRole('button', { name: 'Close Box Picker' }).click();

	await page.locator('#box-grid').focus();
	await page.keyboard.press('PageDown');
	await expect(page.getByRole('heading', { name: 'Box 02' })).toBeVisible();
	await expect(page.locator('#box-1-slot-0')).toHaveAttribute('aria-selected', 'true');

	await page.getByRole('button', { name: 'Next Location' }).click();
	await page.getByRole('button', { name: 'Next Location' }).click();
	await page.getByRole('button', { name: 'Next Location' }).click();
	// Only reachable when the persisted five-box shape survived the reload; a fresh shape wraps at Box 03.
	await expect(page.getByRole('heading', { name: 'Box 05' })).toBeVisible();
	await expect(page.locator('#box-4-slot-0')).toContainText('Empty');

	await page.locator('#box-4-slot-0').focus();
	await page.keyboard.press('Enter');

	const actions = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(actions).toBeVisible();
	await expect(actions.locator('.slot-command-row strong')).toHaveText(['Close']);
	await expect(actions.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
	await expect(actions.getByRole('button', { name: 'Move', exact: true })).toHaveCount(0);
	await expect(actions.getByRole('button', { name: 'Create Pokemon' })).toHaveCount(0);
});

test('primary and secondary Box Sources follow active Save File selection rules', async ({
	page
}) => {
	await openEmptySaves(page);
	await loadRoute(page, '/');
	await importSaveThroughSaves(page, emeraldFixturePath);

	const emeraldContainer = page
		.locator('.save-card')
		.filter({ hasText: 'emerald-011020251345.sav' });
	const emeraldCard = emeraldContainer.getByRole('button', {
		name: 'Open emerald-011020251345.sav in Boxes'
	});
	const emeraldId = (await emeraldContainer.getAttribute('id'))?.replace('saves-target-', '');
	const bytes = await readFile(emeraldFixturePath);
	await importSaveAsNewThroughSaves(page, {
		name: 'second-emerald.sav',
		mimeType: 'application/octet-stream',
		buffer: bytes
	});

	const secondId = (
		await page.locator('.save-card').filter({ hasText: 'second-emerald.sav' }).getAttribute('id')
	)?.replace('saves-target-', '');

	await emeraldCard.click();
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(page.locator('.box-pane')).toHaveCount(1);
	await expect.poll(() => activeSaveFileId(page)).toBe(emeraldId);
	await moveFirstEmeraldBoxSlotToThirdSlot(page);

	const primary = page.locator('.box-pane').first();
	await primary.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page.getByRole('button', { name: 'Open another collection' }).click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /second-emerald\.sav/ })
		.click();
	await expect(page.locator('.box-pane')).toHaveCount(2);
	await expect.poll(() => activeSaveFileId(page)).toBe(emeraldId);

	await primary.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page.getByRole('button', { name: 'Switch', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /second-emerald\.sav/ })
		.click();
	await expect(
		primary.getByRole('button', { name: 'Open Box Menu for second-emerald.sav' })
	).toBeVisible();
	await expect.poll(() => activeSaveFileId(page)).toBe(secondId);
	await primary.getByRole('button', { name: 'Open Box Menu for second-emerald.sav' }).click();
	await page.getByRole('button', { name: 'Switch', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /emerald-011020251345\.sav/ })
		.click();
	await expect(primary.locator('#box-0-slot-2')).toContainText('ARON');
	await expect.poll(() => activeSaveFileId(page)).toBe(emeraldId);

	await primary.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page.getByRole('button', { name: 'Switch', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(
		primary.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' })
	).toBeVisible();
	await expect.poll(() => activeSaveFileId(page)).toBe(emeraldId);
	await primary.getByRole('button', { name: 'Close Pokemon Storage pane' }).click();
	await expect(page.locator('.box-pane')).toHaveCount(1);
	await expect.poll(() => activeSaveFileId(page)).toBe(secondId);
});

test('Boxes keeps session composition across navigation and restores only the primary view on reload', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const primary = page.locator('.box-pane').first();
	await primary.getByRole('button', { name: 'Next Location' }).click();
	await expect(primary.getByRole('heading', { name: 'Box 02' })).toBeVisible({ timeout: 15000 });
	await primary.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page.getByRole('button', { name: 'Open another collection' }).click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', {
			name: /Pokemon Storage/
		})
		.click();
	await expect(page.locator('.box-pane')).toHaveCount(2);
	await primary.getByRole('grid').focus();
	await page.keyboard.press('ArrowRight');
	await expect(primary.getByRole('grid')).toHaveAttribute('aria-activedescendant', 'box-1-slot-1');

	await chooseMainMenu(page, 'Settings');
	await expect
		.poll(() =>
			page.evaluate(() => {
				const session = JSON.parse(localStorage.getItem('pksx-boxes-session-v1') ?? 'null');
				return session?.primary?.focus?.slot;
			})
		)
		.toBe(1);
	await chooseMainMenu(page, 'Boxes');
	await expect(page.locator('.box-pane')).toHaveCount(2);
	await expect(
		page.locator('.box-pane').first().getByRole('heading', { name: 'Box 02' })
	).toBeVisible();
	await expect(primary.getByRole('grid')).toHaveAttribute('aria-activedescendant', 'box-1-slot-1');
	await primary.getByRole('button', { name: 'Previous Location' }).click();
	await primary.locator('[id$="box-0-slot-0"]').click();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Move', exact: true })
		.click();
	await expect(primary.locator('[id$="box-0-slot-0"]')).toHaveAccessibleName(/Carry Move/);
	await primary.getByRole('button', { name: 'Next Location' }).click();
	await expect(primary.getByRole('heading', { name: 'Box 02' })).toBeVisible();

	await reloadRoute(page);
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(page.locator('.box-pane')).toHaveCount(1);
	await expect(
		page.locator('.box-pane').first().getByRole('heading', { name: 'Box 02' })
	).toBeVisible({
		timeout: 15000
	});
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.locator('[aria-label*="Carry Move"]')).toHaveCount(0);
});

test('Box Menu keeps fixed unavailable commands and X and Y preserve their contexts', async ({
	page
}) => {
	await openEmptySaves(page);
	await page.locator('#box-0-slot-7').click();
	await page.keyboard.press('y');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await page.keyboard.press('x');
	const menu = page.getByRole('dialog', { name: 'Box Menu' });
	await expect(menu).toBeVisible();
	await expect(menu.locator('.box-menu-row strong')).toHaveText([
		'Organize Storage Boxes',
		'Export',
		'Save a backup',
		'Legality Report',
		'Switch',
		'Open another collection',
		'Close',
		'Select Pokemon',
		'Undo Storage organization'
	]);
	await expect(menu.getByRole('button', { name: 'Export' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await expect(menu).toContainText('Pokemon Storage cannot be exported.');
	await expect(menu).toContainText('Pokemon Storage does not use Backups.');
	await expect(menu.getByRole('button', { name: 'Close' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await expect(menu).not.toContainText('Keep at least one collection open.');

	const backupsBefore = await backupCount(page);
	let downloads = 0;
	page.on('download', () => (downloads += 1));
	await menu.getByRole('button', { name: 'Export' }).dispatchEvent('click');
	await menu.getByRole('button', { name: 'Save a backup' }).dispatchEvent('click');
	await menu.getByRole('button', { name: 'Close' }).dispatchEvent('click');
	await expect(menu).toBeVisible();
	expect(downloads).toBe(0);
	expect(await backupCount(page)).toBe(backupsBefore);
	await expect(page.locator('.box-pane')).toHaveCount(1);

	await page.keyboard.press('x');
	await expect(menu).toBeHidden();
	await expect(page.locator('#box-0-slot-7')).toBeFocused();
	const collectionControl = page.getByRole('button', {
		name: 'Open Box Menu for Pokemon Storage'
	});
	await collectionControl.focus();
	await page.keyboard.press('Enter');
	await expect(menu).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(collectionControl).toBeFocused();
});

test('Box Menu import dismisses its workflow chain and installs the imported Save File', async ({
	page
}) => {
	await openEmptySaves(page);
	const collectionControl = page.getByRole('button', {
		name: 'Open Box Menu for Pokemon Storage'
	});
	const menu = page.getByRole('dialog', { name: 'Box Menu' });

	await collectionControl.click();
	await menu.getByRole('button', { name: 'Switch', exact: true }).click();
	let fileChooserPromise = page.waitForEvent('filechooser');
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: 'Import Save File' })
		.click();
	let fileChooser = await fileChooserPromise;
	await fileChooser.setFiles([]);
	await expect(menu).toBeHidden();
	await expect(collectionControl).toBeFocused();

	await collectionControl.click();
	await menu.getByRole('button', { name: 'Switch', exact: true }).click();
	fileChooserPromise = page.waitForEvent('filechooser');
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: 'Import Save File' })
		.click();
	fileChooser = await fileChooserPromise;
	await fileChooser.setFiles(emeraldFixturePath);

	await expectActiveSaveOwner(page, 'emerald-011020251345.sav');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(menu).toBeHidden();
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' })
	).toBeVisible();
});

test('a completed import does not move focus in a newer Boxes instance', async ({ page }) => {
	await openEmptySaves(page);
	await page.evaluate(() => {
		const arrayBuffer = File.prototype.arrayBuffer;
		File.prototype.arrayBuffer = function () {
			return new Promise<ArrayBuffer>((resolve, reject) => {
				(window as typeof window & { releaseImport?: () => void }).releaseImport = () => {
					void arrayBuffer.call(this).then(resolve, reject);
				};
			});
		};
	});

	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Switch', exact: true })
		.click();
	const fileChooserPromise = page.waitForEvent('filechooser');
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: 'Import Save File' })
		.click();
	await (await fileChooserPromise).setFiles(emeraldFixturePath);
	await page.waitForFunction(
		() =>
			typeof (window as typeof window & { releaseImport?: () => void }).releaseImport === 'function'
	);

	await chooseMainMenu(page, 'Trainer');
	await expect(page).toHaveURL(/\/trainer$/);
	await chooseMainMenu(page, 'Boxes');
	await expectBoxesReady(page);
	await page.locator('#box-0-slot-17').click();
	await expect(page.locator('#box-0-slot-17')).toBeFocused();
	await page.evaluate(() =>
		(window as typeof window & { releaseImport?: () => void }).releaseImport?.()
	);

	await expect(page.locator('.boxes-route')).toHaveAttribute('data-active-save-file-id', /.+/, {
		timeout: 15000
	});
	await expect(page.locator('#box-0-slot-17')).toBeFocused();
});

test('Box Menu exports and backs up the captured secondary Save File Workspace', async ({
	page
}) => {
	await openEmptySaves(page);
	await seedPokemonStorageBoxes(page, 3);
	await reloadRoute(page);
	await importEmeraldThroughSaves(page);
	await moveFirstEmeraldBoxSlotToThirdSlot(page);
	await importScarletThroughSaves(page);
	await expect(page.locator('#box-0-slot-0')).toHaveAttribute('aria-selected', 'true');
	await showPartyFromFirstBox(page);
	await page.locator('#party-slot-5').click();
	await page.keyboard.press('x');
	let menu = page.getByRole('dialog', { name: 'Box Menu' });
	await expect(menu.getByRole('button', { name: 'Switch', exact: true })).toBeEnabled();
	await menu.getByRole('button', { name: 'Open another collection' }).click();
	const openAnotherPicker = page.getByRole('dialog', { name: 'Open another collection' });
	await expect(
		openAnotherPicker.getByRole('button', {
			name: /Pokemon Storage.*Automatically saved by PKSX/i
		})
	).toBeVisible();
	await expect(openAnotherPicker.getByRole('button', { name: /011020251345\.sav/ })).toBeVisible();
	await expect(
		openAnotherPicker.getByRole('button', {
			name: /pokemon-scarlet-2025-03-24-main\.sav/
		})
	).toBeVisible();
	await openAnotherPicker.getByRole('button', { name: /011020251345\.sav/ }).click();

	await expect(page.locator('.box-pane')).toHaveCount(2);
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-2')).toContainText('ARON');
	await page.keyboard.press('Enter');
	const secondarySlotMenu = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(secondarySlotMenu.getByRole('button', { name: 'Create Pokemon' })).toBeVisible();
	await page.keyboard.press('Escape');
	await page.locator('#box-0-slot-2').click();
	await page.keyboard.press('Enter');
	await secondarySlotMenu.getByRole('button', { name: 'Move', exact: true }).click();
	await page.locator('#box-0-slot-3').click();
	await expect(page.locator('#box-0-slot-2')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-3')).toContainText('ARON');
	await expect(page.locator('#box-0-slot-3')).toBeFocused();
	await page.locator('#box-0-slot-29').click();
	await page.keyboard.press('x');
	menu = page.getByRole('dialog', { name: 'Box Menu' });
	await expect(menu).toContainText('011020251345.sav');
	await expect(menu.locator('#box-menu-command-4-reason')).toHaveText(
		'Two collections are already open.'
	);

	const downloadPromise = page.waitForEvent('download');
	await menu.getByRole('button', { name: 'Export' }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe('emerald-011020251345.pksx.sav');
	const exportedBytes = await readFile(await download.path());
	expect(exportedBytes).not.toEqual(await readFile(emeraldFixturePath));

	await page.keyboard.press('x');
	await menu.getByRole('button', { name: 'Save a backup' }).click();
	await expect(
		page.locator('.toast-success').filter({
			hasText: 'Backup saved for emerald-011020251345.sav.'
		})
	).toBeVisible();
	const backups = (await backupRecords(page)).filter(({ reason }) => reason === 'manual');
	expect(backups).toHaveLength(1);
	expect(backups[0]).toMatchObject({
		saveFileName: 'emerald-011020251345.sav',
		reason: 'manual'
	});
	expect(Buffer.from(backups[0].bytes)).toEqual(exportedBytes);

	await page.keyboard.press('x');
	await menu.getByRole('button', { name: 'Switch', exact: true }).click();
	let switchPicker = page.getByRole('dialog', { name: 'Switch collection' });
	await expect(
		switchPicker.getByRole('button', {
			name: /Pokemon Storage.*Automatically saved by PKSX/i
		})
	).toBeVisible();
	await expect(switchPicker.getByRole('button', { name: /011020251345\.sav/ })).toBeVisible();
	await expect(
		switchPicker.getByRole('button', { name: /pokemon-scarlet-2025-03-24-main\.sav/ })
	).toBeVisible();
	await switchPicker.getByRole('button', { name: /pokemon-scarlet-2025-03-24-main\.sav/ }).click();
	await page.keyboard.press('Escape');
	await expect(menu).toBeVisible();
	await expect(menu).toContainText('emerald-011020251345.sav');
	await expect(page.locator('#box-menu-command-3')).toBeFocused();
	await menu.getByRole('button', { name: 'Switch', exact: true }).click();
	switchPicker = page.getByRole('dialog', { name: 'Switch collection' });
	await switchPicker.getByRole('button', { name: /Pokemon Storage/ }).click();
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' })
	).toBeVisible();
	await page.keyboard.press('x');
	menu = page.getByRole('dialog', { name: 'Box Menu' });
	await expect(menu.getByRole('button', { name: 'Export' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await expect(menu.getByRole('button', { name: 'Save a backup' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await menu.getByRole('button', { name: 'Switch', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /pokemon-scarlet-2025-03-24-main\.sav/ })
		.click();
	await expect(page.locator('#box-grid')).toHaveAttribute(
		'aria-label',
		/pokemon-scarlet-2025-03-24-main\.sav To tranfer/
	);
	const activePane = page.locator('.box-pane.active-pane');
	await activePane.getByRole('button', { name: 'Previous Location' }).click();
	await activePane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(page.getByRole('heading', { name: 'Box 32' })).toBeVisible({ timeout: 60000 });
	await expect(page.locator('.box-pane.active-pane')).not.toHaveAttribute('aria-busy', 'true');
	await page.locator('#box-31-slot-29').click();
	await page.keyboard.press('x');
	menu = page.getByRole('dialog', { name: 'Box Menu' });
	await menu.getByRole('button', { name: 'Switch', exact: true }).click();
	await page.getByRole('button', { name: /011020251345\.sav/ }).click();
	await expect(page.locator('#box-grid')).toHaveAttribute(
		'aria-label',
		/emerald-011020251345\.sav BOX14/
	);
	await expect(page.locator('#box-grid')).toHaveAttribute(
		'aria-activedescendant',
		'box-13-slot-29'
	);

	await page.keyboard.press('x');
	menu = page.getByRole('dialog', { name: 'Box Menu' });
	await menu.getByRole('button', { name: 'Switch', exact: true }).click();
	await page.getByRole('button', { name: /Pokemon Storage/ }).click();
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' })
	).toBeVisible();
	await expect(page.locator('#box-grid')).toHaveAttribute('aria-activedescendant', 'box-2-slot-29');

	await page.locator('#pane-primary-party-slot-5').click();
	await page.keyboard.press('x');
	menu = page.getByRole('dialog', { name: 'Box Menu' });
	await expect(menu).toContainText('pokemon-scarlet-2025-03-24-main.sav');
	await expect(menu.getByRole('button', { name: 'Switch', exact: true })).toBeEnabled();
	await expect(menu.getByRole('button', { name: 'Close', exact: true })).toBeEnabled();
	await page.keyboard.press('x');
	await expect(page.locator('#box-grid')).toHaveAttribute('aria-activedescendant', 'party-slot-5');
	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Close' })
		.click();
	await expect(page.locator('.box-pane')).toHaveCount(1);
	await expect(page.locator('#box-grid')).toHaveAttribute('aria-activedescendant', 'party-slot-5');
});

test('Box Menu allows duplicate Save File panes and keeps Open another collection disabled at two panes', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await settleMotion(page);
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', {
			name: 'Open another collection'
		})
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();

	await expect(
		page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' })
	).toHaveCount(2);
	await page.locator('#pane-primary-box-0-slot-0').click();
	const fixedPane = page.locator('.box-pane').first();
	const duplicatePane = page.locator('.box-pane').nth(1);
	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true');
	const now = Date.now();
	await page.clock.setFixedTime(now);
	await page.clock.pauseAt(now);
	await page.clock.setSystemTime(now);
	await duplicatePane.evaluate((pane) => {
		pane.setAttribute('data-observed-busy', 'false');
		const observer = new MutationObserver(() => {
			if (pane.hasAttribute('data-box-load-pending')) {
				pane.setAttribute('data-observed-busy', 'true');
				observer.disconnect();
			}
		});
		observer.observe(pane, { attributes: true, attributeFilter: ['data-box-load-pending'] });
	});
	await duplicatePane.getByRole('button', { name: 'Next Location' }).click();
	await expect(duplicatePane).toHaveAttribute('data-observed-busy', 'true');
	await expect(duplicatePane.getByRole('heading', { name: 'Box 02' })).toBeVisible();
	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await page.clock.runFor(500);
	await expect(duplicatePane.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0);
	await page.clock.resume();
	await fixedPane.getByRole('button', { name: 'Next Location' }).click();
	await expect(fixedPane.getByRole('heading', { name: 'Box 02' })).toBeVisible();
	await expect(fixedPane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await duplicatePane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(duplicatePane.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await duplicatePane.getByRole('gridcell').first().click();
	await fixedPane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(fixedPane.getByRole('gridcell').first()).toContainText('ARON', { timeout: 15000 });
	await expect(duplicatePane.getByRole('gridcell').first()).toContainText('ARON', {
		timeout: 15000
	});
	await expect(fixedPane).not.toHaveAttribute('aria-busy', 'true');
	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true');
	await duplicatePane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(duplicatePane.getByRole('heading', { name: 'Party' })).toBeVisible({
		timeout: 15000
	});
	await duplicatePane.getByRole('gridcell').nth(5).click();
	await page.keyboard.press('x');
	await page.getByRole('button', { name: 'Switch', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(page.locator('#box-0-slot-8')).toBeFocused();
	await page.keyboard.press('x');
	await settleMotion(page);
	const menu = page.getByRole('dialog', { name: 'Box Menu' });
	await expect(menu.getByRole('button', { name: 'Open another collection' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await menu.getByRole('button', { name: 'Open another collection' }).click({ force: true });
	await expect(page.locator('.box-pane')).toHaveCount(2);
});

test('duplicate Save panes order workspace loads with mutation publication', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();

	const panes = page.locator('.box-pane');
	const firstPane = panes.nth(0);
	const duplicatePane = panes.nth(1);
	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true');
	await duplicatePane.getByRole('button', { name: 'Next Location' }).click();
	await expect(duplicatePane.getByRole('heading', { name: 'Box 02' })).toBeVisible();

	await firstPane.locator('[id$="box-0-slot-0"]').focus();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await pressController(page, 'PageDown');
	await expect(firstPane.getByRole('heading', { name: 'Box 02' })).toBeVisible({ timeout: 15000 });
	await expect(firstPane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await firstPane.locator('[id$="box-1-slot-0"]').click();
	await expect(firstPane.locator('[id$="box-1-slot-0"]')).toContainText('ARON', {
		timeout: 15000
	});
	await expect(duplicatePane.locator('[id$="box-1-slot-0"]')).toContainText('ARON');

	await expect(duplicatePane.locator('[id$="box-1-slot-0"]')).toContainText('ARON');
	await duplicatePane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(duplicatePane.getByRole('heading', { name: 'Box 01' })).toBeVisible({
		timeout: 15000
	});
	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await duplicatePane.getByRole('button', { name: 'Next Location' }).click();
	await firstPane.locator('[id$="box-1-slot-0"]').focus();
	await expect(duplicatePane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await expect(duplicatePane.locator('[id$="box-1-slot-0"]')).toContainText('ARON');

	await firstPane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(firstPane.getByRole('heading', { name: 'Box 01' })).toBeVisible({ timeout: 15000 });
	await expect(firstPane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await firstPane.locator('[id$="box-0-slot-0"]').focus();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await firstPane.locator('[id$="box-0-slot-2"]').click();
	await expect(duplicatePane.locator('[id$="box-1-slot-0"]')).toContainText('ARON', {
		timeout: 15000
	});

	await duplicatePane.locator('[id$="box-1-slot-0"]').focus();
	await expect(duplicatePane).toHaveClass(/active-pane/);
	await expect(duplicatePane.getByRole('grid')).toHaveAttribute(
		'aria-activedescendant',
		'box-1-slot-0'
	);
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await expect(page.locator('[data-destination-state="source"]')).toHaveAttribute(
		'id',
		/box-1-slot-0$/
	);
	await expect(duplicatePane.locator('[id$="box-1-slot-0"]')).toHaveAttribute(
		'data-destination-state',
		'source'
	);
	await firstPane.locator('[id$="box-0-slot-3"]').click();
	await expect(firstPane.locator('[id$="box-0-slot-3"]')).toContainText('ARON', {
		timeout: 15000
	});
	await expect(duplicatePane.locator('[id$="box-1-slot-0"]')).toContainText('Empty', {
		timeout: 15000
	});
});

test('36px Slots keep carry and selection markers inside the Slot', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	const pane = (await openDuplicateEmeraldPanes(page)).first();
	const target = pane.locator('[id$="box-0-slot-1"]');
	const badge = target.locator('.carry-at-focus strong');
	const inside = (selector: string) =>
		target.evaluate((slot, selector) => {
			const outer = slot.getBoundingClientRect();
			const inner = slot.querySelector(selector)!.getBoundingClientRect();
			return (
				inner.left >= outer.left &&
				inner.top >= outer.top &&
				inner.right <= outer.right &&
				inner.bottom <= outer.bottom
			);
		}, selector);

	await pane.locator('[id$="box-0-slot-0"]').focus();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await page.keyboard.press('ArrowRight');
	await expect(badge).toBeVisible();
	await page.setViewportSize({ width: 393, height: 852 });
	await expect(badge).toBeVisible();
	expect(await inside('.carry-at-focus strong')).toBe(true);
	await page.setViewportSize({ width: 1800, height: 900 });
	await page.addStyleTag({ content: '.location-grid { --slot-size: 36px !important; }' });
	await expect(pane.getByRole('grid')).toHaveAttribute('data-slot-density', 'compact');
	await expect.poll(() => target.evaluate((slot) => slot.getBoundingClientRect().width)).toBe(36);
	await expect(badge).toBeHidden();
	expect(await inside('.carry-at-focus')).toBe(true);
	await expect(target.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');

	await page.keyboard.press('Escape');
	await expect(target.locator('.carry-at-focus')).toHaveCount(0);
	const actions = page.getByRole('group', { name: 'Selection actions' });
	await expect(async () => {
		await target.focus();
		if (!(await actions.count())) await page.keyboard.press('-');
		await expect(actions).toContainText('0 selected', { timeout: 1000 });
	}).toPass();
	await target.focus();
	await page.keyboard.press('Enter');
	await expect(target.locator('.selection-check')).toBeVisible();
	expect(await inside('.selection-check')).toBe(true);
	expect(await inside('.slot-sprite')).toBe(true);
});

test('transfer controls use current Controller Focus during deferred DOM focus', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	const panes = await openDuplicateEmeraldPanes(page);
	const pane = panes.first();
	const source = pane.locator('[id$="box-0-slot-0"]');
	const selected = pane.locator('[id$="box-0-slot-1"]');

	await source.focus();
	await page.keyboard.press('ArrowRight');
	await expect(selected).toHaveAttribute('aria-selected', 'true');
	await page
		.getByLabel('Transfer controls')
		.getByRole('button', { name: 'Copy' })
		.evaluate((button) => {
			if (!(button instanceof HTMLButtonElement)) throw new Error('Expected the Copy button.');
			button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			button.click();
		});
	await expect(selected.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'copy ILLUMISE');
});

test('transfer controls discard a cached source when another pane becomes active', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	const panes = await openDuplicateEmeraldPanes(page);
	const firstPane = panes.first();
	const secondPane = panes.nth(1);

	await secondPane.locator('[id$="box-0-slot-1"]').focus();
	await firstPane.locator('[id$="box-0-slot-0"]').focus();
	await secondPane.getByRole('grid').focus();
	await expect(secondPane).toHaveClass(/active-pane/);
	await expect(secondPane.getByRole('grid')).toHaveAttribute(
		'aria-activedescendant',
		/box-0-slot-1$/
	);
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'copy ILLUMISE');
});

test('transfer controls discard a cached source after switching collections', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await loadRoute(page, '/');
	await importSaveThroughSaves(page, emeraldFixturePath);

	const firstSave = page
		.locator('.save-card')
		.filter({ hasText: 'emerald-011020251345.sav' })
		.getByRole('button', { name: 'Open emerald-011020251345.sav in Boxes' });
	await importSaveAsNewThroughSaves(page, {
		name: 'second-emerald.sav',
		mimeType: 'application/octet-stream',
		buffer: await readFile(emeraldFixturePath)
	});

	await firstSave.click();
	const primary = page.locator('.box-pane').first();
	await primary.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page.getByRole('button', { name: 'Open another collection' }).click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(page.locator('.box-pane')).toHaveCount(2);

	const source = primary.locator('[id$="box-0-slot-0"]');
	await expect(source).toContainText('ARON', { timeout: 15000 });
	await source.focus();
	await primary.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page.getByRole('button', { name: 'Switch', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /second-emerald\.sav/ })
		.click();
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for second-emerald.sav' })
	).toBeVisible();
	await expect(source).toContainText('ARON');
	await primary.getByRole('grid').focus();
	const copy = page.locator('.transfer-controls').getByRole('button', { name: 'Copy' });
	await expect(copy).toBeEnabled();
	await copy.click();
	await expect(source.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'copy ARON');
});

test('transfer controls ignore a stale active descendant after pointer focus cache expires', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	const panes = await openDuplicateEmeraldPanes(page);
	const pane = panes.first();
	const pointerSource = pane.locator('[id$="box-0-slot-0"]');
	const controllerSource = pane.locator('[id$="box-0-slot-1"]');

	await pointerSource.focus();
	await page.keyboard.press('ArrowRight');
	await expect(controllerSource).toHaveAttribute('aria-selected', 'true');
	await pointerSource.click();
	await expect(pointerSource).toBeFocused();
	await pane.getByRole('grid').evaluate((grid) => {
		grid.setAttribute('aria-activedescendant', 'box-0-slot-1');
	});
	await page.waitForTimeout(2_100);
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'copy ARON');
});

test('transfer controls use current Controller Focus in Pokemon Storage', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();

	const panes = page.locator('.box-pane');
	const savePane = panes.first();
	const storagePane = panes.nth(1);
	await savePane.locator('[id$="box-0-slot-0"]').focus();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await storagePane.locator('[id$="box-0-slot-0"]').click();
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await savePane.locator('[id$="box-0-slot-1"]').focus();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await storagePane.locator('[id$="box-0-slot-1"]').click();
	await expect(storagePane.locator('[id$="box-0-slot-1"]')).toContainText('ILLUMISE');
	await storagePane.locator('[id$="box-0-slot-0"]').focus();
	await page.keyboard.press('ArrowRight');
	await expect(storagePane.locator('[id$="box-0-slot-1"]')).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ILLUMISE');
});

test('switching panes preserves deferred Controller Focus in each pane', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	const panes = await openDuplicateEmeraldPanes(page);
	const firstPane = panes.first();
	const secondPane = panes.nth(1);

	await firstPane.locator('[id$="box-0-slot-0"]').focus();
	await page.keyboard.press('ArrowRight');
	await expect(firstPane.getByRole('grid')).toHaveAttribute(
		'aria-activedescendant',
		'box-0-slot-1'
	);
	await secondPane.getByRole('grid').focus();
	await expect(secondPane).toHaveClass(/active-pane/);
	await firstPane.getByRole('grid').focus();
	await expect(firstPane).toHaveClass(/active-pane/);
	await expect(firstPane.getByRole('grid')).toHaveAttribute(
		'aria-activedescendant',
		'box-0-slot-1'
	);
	const firstSlot = firstPane.locator('[id$="box-0-slot-0"]');
	await secondPane.getByRole('grid').focus();
	await firstSlot.evaluate((slot: HTMLButtonElement) => slot.click());
	await expect(firstSlot).toBeFocused();
	await expect(firstPane).toHaveClass(/active-pane/);
});

test('pending Box loads suspend actions for the previously displayed slots', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await installWorkspaceResponseHold(page);
	const pane = (await openDuplicateEmeraldPanes(page)).nth(1);
	const staleSlot = pane.locator('[id$="box-0-slot-0"]');
	const copy = page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' });

	await staleSlot.focus();
	await expect(copy).toBeEnabled();
	await holdWorkspaceResponses(page, 1, 'listBoxSlots');
	await page.evaluate(() => {
		window.dispatchEvent(
			new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true, cancelable: true })
		);
	});
	await pane.getByRole('button', { name: 'Next Location' }).click();
	await expect(pane.getByRole('heading', { name: /Box 03|BOX3/ })).toBeVisible();
	await waitForHeldWorkspaceResponses(page);

	await expect(pane.locator('[id$="box-1-slot-0"]')).toBeDisabled();
	await expect(copy).toBeDisabled();
	await pane.getByRole('grid').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toHaveCount(0);

	await releaseWorkspaceResponses(page);
	await expect(pane.locator('[id$="box-2-slot-0"]')).toBeEnabled();
});

test('switching panes preserves a requested Box while its slots load', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await installWorkspaceResponseHold(page);
	const panes = await openDuplicateEmeraldPanes(page);
	const firstPane = panes.first();
	const requestedPane = panes.nth(1);

	await holdWorkspaceResponses(page, 1, 'loadSaveWorkspace');
	await requestedPane.getByRole('button', { name: /Open Box Picker/ }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /^Box 14: BOX14/ })
		.click();
	await waitForHeldWorkspaceResponses(page);
	await expect(requestedPane.locator('[id$="box-0-slot-0"]')).toBeDisabled();
	await expect(
		page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' })
	).toBeDisabled();
	await firstPane.getByRole('grid').focus();
	await expect(firstPane).toHaveClass(/active-pane/);
	await releaseWorkspaceResponses(page);
	await requestedPane.getByRole('grid').focus();

	await expect(requestedPane).toHaveClass(/active-pane/);
	await expect(requestedPane).toHaveAttribute('data-location', 'box-13');
	await expect(requestedPane.getByRole('heading', { name: 'BOX14' })).toBeVisible();
	await expect(requestedPane.locator('[id$="box-13-slot-0"]')).toBeEnabled();
});

test('duplicate Save panes retain a published Party mutation while refreshing another Box', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await installWorkspaceResponseHold(page);
	const panes = await openDuplicateEmeraldPanes(page);
	const partyPane = panes.first();
	const boxPane = panes.nth(1);

	await boxPane.getByRole('button', { name: 'Next Location' }).click();
	await expect(boxPane).toHaveAttribute('data-location', 'box-1');
	await partyPane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(partyPane).toHaveAttribute('data-location', 'party');
	const source = partyPane.locator('[id$="party-slot-0"]');
	await expect(source).toContainText('1-UP');

	await holdWorkspaceResponses(page, -1, 'listBoxSlots');
	await source.focus();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await boxPane.locator('[id$="box-1-slot-0"]').click();
	await waitForHeldWorkspaceResponses(page);
	await partyPane.getByRole('grid').focus();
	await page.keyboard.press('PageDown');
	await waitForHeldWorkspaceResponses(page, 2);
	await releaseWorkspaceResponses(page);

	await expect(boxPane.locator('[id$="box-1-slot-0"]')).toContainText('1-UP', { timeout: 15000 });
	await partyPane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(partyPane.getByRole('heading', { name: 'Party' })).toBeVisible();
	await expect(source).not.toContainText('1-UP', { timeout: 15000 });
});

test('Party never paints a fabricated Pokemon while a Box projection is pending', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const pane = page.locator('.box-pane.active-pane');

	await pane.getByRole('button', { name: 'Next Location' }).click();
	await expect(pane.getByRole('heading', { name: 'Box 02' })).toBeVisible({ timeout: 15000 });
	await expect(pane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await holdWorkspaceResponses(page, 1, 'listBoxSlots');
	await pane.getByRole('button', { name: 'Next Location' }).click();
	await waitForHeldWorkspaceResponses(page);
	await pane.getByRole('button', { name: 'Previous Location' }).click();
	await pane.getByRole('button', { name: 'Previous Location' }).click();
	await pane.getByRole('button', { name: 'Previous Location' }).click();

	await expect(pane.getByRole('heading', { name: 'Party' })).toBeVisible();
	await expect(pane).not.toContainText('Pikachu');
	await releaseWorkspaceResponses(page);
	await expect(pane.locator('[id$="party-slot-0"]')).toContainText('1-UP', { timeout: 15000 });
	await expect(pane.locator('[id$="party-slot-0"]')).toContainText('Lv. 25');
});

test('an unopened Save source cannot page beyond its unknown Box range', async ({ page }) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await importScarletThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await holdWorkspaceResponses(page);
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();

	const openedPane = page.locator('.box-pane.active-pane');
	await waitForHeldWorkspaceResponses(page);
	await expect(openedPane).toHaveAttribute('aria-busy', 'true');
	for (let index = 0; index < 15; index += 1) {
		await openedPane.getByRole('button', { name: 'Next Location' }).click();
	}
	await expect(openedPane).toHaveAttribute('data-location', 'box-0');
	await expect(openedPane.getByRole('heading', { name: 'Box 01' })).toBeVisible();

	await releaseWorkspaceResponses(page);
	await expect(openedPane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await openedPane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(openedPane).toHaveAttribute('data-location', 'party');
	await openedPane.getByRole('button', { name: 'Next Location' }).click();
	for (let index = 0; index < 13; index += 1) {
		await openedPane.getByRole('button', { name: 'Next Location' }).click();
	}
	await expect(openedPane.getByRole('heading', { name: 'Box 14' })).toBeVisible({ timeout: 15000 });
	await expect(openedPane).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await openedPane.getByRole('button', { name: 'Next Location' }).click();
	await expect(openedPane).toHaveAttribute('data-location', 'party');
});

test('two Box Panes keep Controller Focus and Carry through rotation, mutation, and close', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();

	const panes = page.locator('.box-pane');
	await expect(panes).toHaveCount(2);
	const paneIds = await panes.evaluateAll((elements) =>
		elements.map((pane) => pane.dataset.paneId)
	);
	expect(new Set(paneIds).size).toBe(2);
	const sourceId = await panes.first().getAttribute('data-source-id');
	expect(sourceId).not.toBeNull();
	expect(
		await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.sourceId))
	).toEqual([sourceId, sourceId]);
	await panes.nth(1).getByRole('button', { name: 'Next Location' }).click();
	await expect(panes.nth(1)).toHaveAttribute('data-location', 'box-1');
	await expect(panes.nth(1).getByRole('heading', { name: 'Box 02' })).toBeVisible();
	await expect(panes.nth(1)).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
	await expect(panes.nth(0)).toHaveAttribute('data-location', 'box-0');
	await expect(panes.nth(0).getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expect(panes.nth(0).locator('[id$="box-0-slot-0"]')).toContainText('ARON');

	await panes.nth(0).locator('[id$="box-0-slot-0"]').click();
	await expect(panes.nth(0)).toHaveClass(/active-pane/);
	await panes.nth(0).getByRole('button', { name: 'Previous Location' }).click();
	await expect(panes.nth(0)).toHaveAttribute('data-location', 'party');
	await expect(panes.nth(0).locator('[id$="party-slot-0"]')).toContainText('1-UP');
	await expect(panes.nth(1)).toHaveAttribute('data-location', 'box-1');
	await expect(panes.nth(1).locator('[id$="box-1-slot-0"]')).toHaveAccessibleName(/Empty/);

	await panes.nth(0).getByRole('button', { name: 'Next Location' }).click();
	await expect(panes.nth(0)).toHaveAttribute('data-location', 'box-0');
	await panes.nth(1).locator('[id$="box-1-slot-0"]').click();
	await expect(panes.nth(1)).toHaveClass(/active-pane/);
	await panes.nth(1).getByRole('button', { name: 'Previous Location' }).click();
	await expect(panes.nth(1)).toHaveAttribute('data-location', 'box-0');
	await expect(panes.nth(1).locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(panes.nth(0)).toHaveAttribute('data-location', 'box-0');
	await expect(panes.nth(0).locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(page.locator('.shared-detail .detail-rail')).toHaveCount(1);
	const transferControls = page.getByLabel('Transfer controls');
	await expect(page.locator('.shared-detail')).toBeHidden();
	await page.setViewportSize({ width: 1800, height: 900 });
	await expect(transferControls.getByRole('button')).toHaveCount(2);
	await expect(transferControls).toBeVisible();
	await expect(page.locator('.shared-detail .detail-heading h2')).toHaveText('ARON');
	await expect(transferControls.getByRole('button').first()).toHaveAttribute('tabindex', '-1');
	const sideBySide = await panes.evaluateAll((elements) =>
		elements.map((pane) => {
			const rect = pane.getBoundingClientRect();
			return { top: rect.top, left: rect.left, width: rect.width };
		})
	);
	expect(Math.abs(sideBySide[0].top - sideBySide[1].top)).toBeLessThan(2);
	expect(sideBySide[0].left).toBeLessThan(sideBySide[1].left);
	expect(Math.max(...sideBySide.map(({ width }) => width))).toBeLessThanOrEqual(640);
	await expect
		.poll(() =>
			page.locator('.shared-detail').evaluate((rail) => rail.getBoundingClientRect().width)
		)
		.toBeLessThanOrEqual(260);
	for (const height of [360, 480]) {
		await page.setViewportSize({ width: 640, height });
		const sideInset = height === 360 ? 12 : 0;
		await setSafeArea(page, { top: 12, right: sideInset, bottom: 12, left: sideInset });
		await expect(page.locator('.shared-detail')).toBeHidden();
		await expect(transferControls).toBeHidden();
	}
	await page.setViewportSize({ width: 1800, height: 900 });
	await setSafeArea(page, { top: 0, right: 0, bottom: 0, left: 0 });

	await panes.nth(1).getByRole('button', { name: 'Previous Location' }).click();
	await expect(panes.nth(1)).toHaveAttribute('data-location', 'party');
	await panes.nth(0).locator('[id$="box-0-slot-29"]').click();
	await page.keyboard.press('ArrowRight');
	await expect(page.locator('#party-slot-3')).toBeFocused();
	await expect(panes.nth(1)).toHaveClass(/active-pane/);

	await page.keyboard.press('PageDown');
	await expect(panes.nth(1)).toHaveAttribute('data-location', 'box-0');
	await expect(panes.nth(0)).toHaveAttribute('data-location', 'box-0');
	await page.locator('#box-0-slot-0').focus();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
	await page.keyboard.press('ArrowLeft');
	await expect(page.locator('#box-0-slot-5')).toBeFocused();

	for (const viewport of [
		{ width: 1800, height: 900 },
		{ width: 640, height: 360 },
		{ width: 640, height: 480 },
		{ width: 640, height: 640 },
		{ width: 393, height: 852 }
	]) {
		await page.setViewportSize(viewport);
		await setSafeArea(
			page,
			viewport.width === 640 && viewport.height === 360
				? { top: 12, right: 12, bottom: 12, left: 12 }
				: viewport.width === 640 && viewport.height === 480
					? { top: 12, right: 0, bottom: 12, left: 0 }
					: { top: 0, right: 0, bottom: 0, left: 0 }
		);
		await expect(panes).toHaveCount(2);
		expect(
			await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.paneId))
		).toEqual(paneIds);
		expect(
			await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.sourceId))
		).toEqual([sourceId, sourceId]);
		expect(
			await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.location))
		).toEqual(['box-0', 'box-0']);
		await expect(page.locator('#box-0-slot-5')).toBeFocused();
		await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
		await expect
			.poll(() =>
				page.locator('#box-0-slot-5').evaluate((slot) => {
					const slotBounds = slot.getBoundingClientRect();
					const gridBounds = slot.closest('.location-grid')?.getBoundingClientRect();
					return Boolean(
						gridBounds &&
						slotBounds.top >= gridBounds.top - 1 &&
						slotBounds.right <= gridBounds.right + 1 &&
						slotBounds.bottom <= gridBounds.bottom + 1 &&
						slotBounds.left >= gridBounds.left - 1
					);
				})
			)
			.toBe(true);
		const minimumSlot = await panes
			.locator('.slot')
			.first()
			.evaluate((slot) => slot.getBoundingClientRect().width);
		expect(minimumSlot).toBeGreaterThanOrEqual(36);

		if (viewport.width === 640 && viewport.height <= 480) {
			const compact = await page.evaluate(() => {
				const bounds = (selector: string) =>
					document.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
				return {
					paneWidths: Array.from(document.querySelectorAll<HTMLElement>('.box-pane')).map(
						(pane) => pane.getBoundingClientRect().width
					),
					railWidth: bounds('.shared-detail').width,
					gridWidths: Array.from(document.querySelectorAll<HTMLElement>('.location-grid')).map(
						(grid) => ({ client: grid.clientWidth, scroll: grid.scrollWidth })
					)
				};
			});
			expect(compact.railWidth).toBe(0);
			expect(Math.min(...compact.paneWidths)).toBeGreaterThanOrEqual(275);
			expect(compact.gridWidths.every(({ client, scroll }) => client >= scroll)).toBe(true);
			await expect(page.locator('.shared-detail')).toBeHidden();
			await expect(transferControls).toBeHidden();
		}

		if (viewport.width === 1800) {
			const large = await page.evaluate(() => {
				const route = document.querySelector<HTMLElement>('.boxes-route')!.getBoundingClientRect();
				const workspace = document
					.querySelector<HTMLElement>('.storage-workspace')!
					.getBoundingClientRect();
				const paneWidths = Array.from(document.querySelectorAll<HTMLElement>('.box-pane')).map(
					(pane) => pane.getBoundingClientRect().width
				);
				const railWidth = document
					.querySelector<HTMLElement>('.shared-detail')!
					.getBoundingClientRect().width;
				return {
					workspaceWidth: workspace.width,
					leftGap: workspace.left - route.left,
					rightGap: route.right - workspace.right,
					paneWidths,
					railWidth
				};
			});
			expect(large.workspaceWidth).toBeLessThanOrEqual(1552);
			expect(Math.abs(large.leftGap - large.rightGap)).toBeLessThan(2);
			expect(Math.max(...large.paneWidths)).toBeLessThanOrEqual(640);
			expect(large.railWidth).toBeLessThanOrEqual(260);
		}

		if (viewport.width === viewport.height) {
			await expect(page.locator('.shared-detail')).toBeHidden();
		}

		if (viewport.width < viewport.height) {
			await expect(page.locator('.shared-detail')).toBeHidden();
			await expect(transferControls).toBeHidden();
		}
	}

	const stacked = await panes.evaluateAll((elements) =>
		elements.map((pane) => {
			const rect = pane.getBoundingClientRect();
			return { top: rect.top, left: rect.left };
		})
	);
	expect(stacked[0].top).toBeLessThan(stacked[1].top);
	for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowDown');
	await expect(page.locator('#box-0-slot-29')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#box-0-slot-5')).toBeFocused();
	await expect(panes.nth(1)).toHaveClass(/active-pane/);
	await page.keyboard.press('Escape');
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(page.locator('.carry-at-focus')).toHaveCount(0);
	await expect(page.locator('.shared-detail')).toBeHidden();

	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Copy', exact: true })
		.click();
	await panes.nth(0).locator('[id$="box-0-slot-2"]').click();
	await expect(panes.nth(0).locator('[id$="box-0-slot-2"]')).toContainText('ARON', {
		timeout: 15000
	});
	await expect(panes.nth(1).locator('[id$="box-0-slot-2"]')).toContainText('ARON', {
		timeout: 15000
	});

	await panes.nth(0).getByRole('button', { name: 'Previous Location' }).click();
	await expect(panes.nth(0)).toHaveAttribute('data-location', 'party');
	await panes.nth(1).locator('[id$="box-0-slot-29"]').click();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Close' })
		.click();
	await expect(panes).toHaveCount(1);
	await expect(panes.first()).toHaveAttribute('data-location', 'party');
	await expect(page.locator('#box-grid')).toHaveAttribute('aria-activedescendant', 'party-slot-5');
	await page.setViewportSize({ width: 1280, height: 720 });
	await expect(panes).toHaveCount(1);
});

test('Pokemon Storage opens as an independent second pane and persists copied Pokemon', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await seedPokemonStorageBoxes(page, 3);
	await reloadRoute(page);
	await importEmeraldThroughSaves(page);
	await page.evaluate(() => localStorage.removeItem('pksx-last-storage-location-v1'));
	await page.locator('#box-grid').focus();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();

	const panes = page.locator('.box-pane');
	const savePane = panes.nth(0);
	const storagePane = panes.nth(1);
	await expect(panes).toHaveCount(2);
	const paneIds = await panes.evaluateAll((elements) =>
		elements.map((pane) => pane.dataset.paneId)
	);
	expect(new Set(paneIds).size).toBe(2);
	expect(
		await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.sourceId))
	).toEqual([expect.not.stringMatching(/^pokemon-storage$/), 'pokemon-storage']);

	await expect(storagePane).toHaveAttribute('data-location', 'all-pokemon');
	await storagePane.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /Box 01: Box 01/ }).click();
	await storagePane.getByRole('button', { name: 'Next Location' }).click();
	await expect(storagePane).toHaveAttribute('data-location', 'box-1');
	await storagePane.locator('[id$="box-1-slot-8"]').click();
	await expect(page.locator('#box-1-slot-8')).toBeFocused();

	await savePane.locator('[id$="box-0-slot-0"]').click();
	await expect(savePane).toHaveClass(/active-pane/);
	await expect(storagePane).toHaveAttribute('data-location', 'box-1');
	const saveBeforeCopy = await persistedSavesStateSnapshot(page);
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await expect(storagePane).toHaveClass(/active-pane/);
	await expect(page.locator('#box-1-slot-0')).toBeFocused();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'copy ARON');

	for (const viewport of [
		{ width: 640, height: 640 },
		{ width: 393, height: 852 }
	]) {
		await page.setViewportSize(viewport);
		await expect(panes).toHaveCount(2);
		expect(
			await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.paneId))
		).toEqual(paneIds);
		expect(
			await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.sourceId))
		).toEqual([expect.not.stringMatching(/^pokemon-storage$/), 'pokemon-storage']);
		expect(
			await panes.evaluateAll((elements) => elements.map((pane) => pane.dataset.location))
		).toEqual(['box-0', 'box-1']);
		await expect(page.locator('#box-1-slot-0')).toBeFocused();
		await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'copy ARON');
		const stacked = await panes.evaluateAll((elements) =>
			elements.map((pane) => pane.getBoundingClientRect().top)
		);
		expect(stacked[0]).toBeLessThan(stacked[1]);
	}

	await page.keyboard.press('Enter');
	await expect(storagePane.locator('[id$="box-1-slot-0"]')).toContainText('ARON', {
		timeout: 15000
	});
	expect(await persistedSavesStateSnapshot(page)).toBe(saveBeforeCopy);
	await page.setViewportSize({ width: 1800, height: 900 });
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await storagePane.locator('[id$="box-1-slot-1"]').focus();
	await page.keyboard.press('Enter');
	await expect(storagePane.locator('[id$="box-1-slot-1"]')).toContainText('ARON', {
		timeout: 15000
	});
	expect(await persistedSavesStateSnapshot(page)).toBe(saveBeforeCopy);
	const records = await page.evaluate(async () => {
		const database = await new Promise<IDBDatabase>((resolve, reject) => {
			const opening = indexedDB.open('pksx-saves');
			opening.onsuccess = () => resolve(opening.result);
			opening.onerror = () => reject(opening.error);
		});
		try {
			return await new Promise<
				Array<{
					recordId: string;
					identityFingerprint: string;
					origin: {
						entryMode: string;
						originSaveFileId: string | null;
						originSaveFileName: string | null;
						originSaveSlot: { zone: string; box: number; slot: number };
						enteredAt: string;
					};
				}>
			>((resolve, reject) => {
				const request = database.transaction('manifest').objectStore('manifest').get('current');
				request.onsuccess = () => resolve(request.result.records);
				request.onerror = () => reject(request.error);
			});
		} finally {
			database.close();
		}
	});
	expect(records).toHaveLength(2);
	expect(records[0].recordId).not.toBe(records[1].recordId);
	expect(records[0].identityFingerprint).toBe(records[1].identityFingerprint);
	for (const record of records) {
		expect(record.origin).toMatchObject({
			entryMode: 'copied-in',
			originSaveFileId: expect.any(String),
			originSaveFileName: 'emerald-011020251345.sav',
			originSaveSlot: { zone: 'box', box: 0, slot: 0 },
			enteredAt: expect.any(String)
		});
	}
	await savePane.getByRole('button', { name: 'Previous Location' }).click();
	await expect(savePane).toHaveAttribute('data-location', 'party');
	await storagePane.locator('[id$="box-1-slot-0"]').focus();
	await expect(storagePane).toHaveAttribute('data-location', 'box-1');
	await expect(page.locator('#box-1-slot-0')).toBeFocused();
	await page.keyboard.press('x');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Close' })
		.click();
	await expect(panes).toHaveCount(1);
	await expect(panes.first()).toHaveAttribute('data-location', 'party');
	await expect(page.locator('#party-slot-0')).toBeFocused();

	await page.setViewportSize({ width: 1800, height: 900 });
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' })
	).toBeVisible();
	await page.getByRole('button', { name: 'Next Location' }).click();
	await expect(page.getByRole('heading', { name: 'Box 02' })).toBeVisible();
	await expect(page.locator('#box-1-slot-0')).toContainText('ARON');
	await expect(page.locator('#box-1-slot-1')).toContainText('ARON');
});

test('a committed Storage move cannot be retried when its projection refresh fails', async ({
	page
}) => {
	await installPreservationReadFailure(page);
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const panes = page.locator('.box-pane');
	const storagePane = panes.nth(1);
	await panes.nth(0).locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await storagePane.locator('[id$="box-0-slot-0"]').click();
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await storagePane.locator('[id$="box-0-slot-0"]').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Dismiss Slot actions' }).click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await page.evaluate(() => {
		(
			window as typeof window & { __failNextPreservationRead?: boolean }
		).__failNextPreservationRead = true;
	});
	await storagePane.locator('[id$="box-0-slot-1"]').click();
	await expect(page.locator('.toast-error')).toContainText('Reload Boxes to refresh its Slots.');
	await expect(page.locator('.carry-at-focus')).toHaveCount(0);
	await storagePane.locator('[id$="box-0-slot-1"]').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toHaveCount(0);
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-1')).toContainText('ARON');
});

test('Save File Carry rejects an occupied Pokemon Storage destination', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	await reloadRoute(page);
	await expectActiveSaveOwner(page, 'emerald-011020251345.sav');

	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();

	const panes = page.locator('.box-pane');
	const savePane = panes.nth(0);
	const storagePane = panes.nth(1);
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	const before = await persistedSavesStateSnapshot(page);

	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toBeFocused();
	await page.keyboard.press('Enter');

	await expect(page.locator('.toast-error')).toContainText(
		'Choose an empty Pokemon Storage Slot before moving from a Save File.'
	);
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toBeFocused();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
	expect(await persistedSavesStateSnapshot(page)).toBe(before);
});

test('moves a Save File Pokemon into durable Storage and clears its source', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const originalHash = await workspaceBytesHashForFile(page, 'emerald-011020251345.sav');
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const [savePane, storagePane] = [
		page.locator('.box-pane').nth(0),
		page.locator('.box-pane').nth(1)
	];
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await storagePane.locator('[id$="box-0-slot-0"]').focus();
	await page.keyboard.press('Enter');
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('Empty');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toBeFocused();
	await expect(page.locator('.toast-success')).toContainText('Moved ARON to Pokemon Storage.');
	await expect
		.poll(() => workspaceBytesHashForFile(page, 'emerald-011020251345.sav'))
		.not.toBe(originalHash);
	expect((await backupRecords(page)).map(({ reason }) => reason)).toEqual(['pokemon-movement']);

	await reloadRoute(page);
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('Empty');
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	const persisted = await page.evaluate(async () => {
		const saves = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('pksx-saves');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const workspace = await new Promise<Array<{ dirty: boolean }>>((resolve, reject) => {
			const request = saves.transaction('workspaces').objectStore('workspaces').getAll();
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		saves.close();
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('pksx-saves');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		try {
			const records = await new Promise<
				Array<{
					recordId: string;
					origin: {
						entryMode: string;
						originSaveSlot: { zone: string; box: number; slot: number };
					};
				}>
			>((resolve, reject) => {
				const request = db.transaction('manifest').objectStore('manifest').get('current');
				request.onsuccess = () => resolve(request.result.records);
				request.onerror = () => reject(request.error);
			});
			return { workspace, records };
		} finally {
			db.close();
		}
	});
	expect(persisted.workspace).toMatchObject([{ dirty: true }]);
	expect(persisted.records).toHaveLength(1);
	expect(persisted.records[0]).toMatchObject({
		recordId: expect.any(String),
		origin: { entryMode: 'moved-in', originSaveSlot: { zone: 'box', box: 0, slot: 0 } }
	});
});

for (const mode of ['Move', 'Duplicate'] as const) {
	test(`Storage-to-Save ${mode} rejects source changes from another tab before writing`, async ({
		page
	}) => {
		await page.setViewportSize({ width: 1800, height: 900 });
		await openEmptySaves(page);
		await importEmeraldThroughSaves(page);
		await seedOccupiedPokemonStorageSlot(page);
		await reloadRoute(page);
		await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
		await page
			.getByRole('dialog', { name: 'Box Menu' })
			.getByRole('button', { name: 'Open another collection', exact: true })
			.click();
		await page
			.getByRole('dialog', { name: 'Open another collection' })
			.getByRole('button', { name: /Pokemon Storage/ })
			.click();
		const savePane = page.locator('.box-pane').nth(0);
		const storagePane = page.locator('.box-pane').nth(1);
		const destination = savePane.locator('.box-slot.empty').first();
		await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
		await expect(destination).toContainText('Empty');
		const secondTab = await page.context().newPage();
		await loadRoute(secondTab, '/settings');
		// A click is a first or second Slot tap depending on focus timing; use the keyboard.
		const source = storagePane.locator('[id$="box-0-slot-0"]');
		await source.focus();
		await expect(source).toBeFocused();
		await expect(storagePane).toHaveClass(/active-pane/);
		await page.keyboard.press('Enter');
		const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
		await expect(slotActions).toBeVisible();
		await settleMotion(page);
		await slotActions.getByRole('button', { name: mode, exact: true }).click();
		await secondTab.evaluate(
			() =>
				new Promise<void>((resolve, reject) => {
					const open = indexedDB.open('pksx-saves');
					open.onerror = () => reject(open.error);
					open.onsuccess = () => {
						const db = open.result;
						const transaction = db.transaction('manifest', 'readwrite');
						const store = transaction.objectStore('manifest');
						const read = store.get('current');
						read.onsuccess = () => {
							const manifest = read.result;
							manifest.records[0].revision += 1;
							manifest.revision += 1;
							store.put(manifest, 'current');
						};
						transaction.oncomplete = () => {
							db.close();
							resolve();
						};
						transaction.onerror = () => reject(transaction.error);
					};
				})
		);
		const before = await persistedSavesStateSnapshot(page);
		await destination.click();
		await expect(page.locator('.toast-error').last()).toContainText(
			'Pokemon Storage source changed.'
		);
		await expect(destination).toContainText('Empty');
		expect(await persistedSavesStateSnapshot(page)).toBe(before);
		await secondTab.close();
	});
}

test('virtual Carry keeps Save Box locations available but blocks Box edits', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	await reloadRoute(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const savePane = page.locator('.box-pane').nth(0);
	const storagePane = page.locator('.box-pane').nth(1);
	await storagePane.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /All Pokemon: All Pokemon/ }).click();
	await storagePane.getByRole('gridcell', { name: 'ARON, level 11' }).click();
	await storagePane.locator('.carry-actions').getByRole('button', { name: 'Move' }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Choose a Box' })).toHaveCount(0);
	await storagePane.locator('[data-record-id]').first().focus();
	await page.keyboard.press('ArrowLeft');
	await expect(savePane).toHaveClass(/active-pane/);
	await savePane
		.getByRole('button', { name: 'Open Box Picker for emerald-011020251345.sav' })
		.click();
	const picker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(picker).toContainText('Finish or cancel Carry before renaming a Box.');
	await expect(picker).toContainText('Finish or cancel Carry before moving a Box.');
	await expect(picker.getByRole('button', { name: 'Rename Box' })).toHaveCount(0);
	await expect(picker.getByRole('button', { name: 'Move Box' })).toHaveCount(0);
	await picker.getByRole('button', { name: /^Box 02:/ }).click();
	await expect(savePane).toHaveAttribute('data-location', 'box-1');
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
});

test('keeps a virtual Storage source after Save commits but retirement fails', async ({ page }) => {
	await installWorkspaceResponseHold(page);
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const [savePane, storagePane] = [
		page.locator('.box-pane').nth(0),
		page.locator('.box-pane').nth(1)
	];
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await storagePane.locator('[id$="box-0-slot-0"]').click();
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('Empty');
	await storagePane.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /All Pokemon: All Pokemon/ }).click();
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await expect(savePane).toHaveClass(/active-pane/);
	await page.setViewportSize({ width: 1400, height: 900 });
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toBeFocused();
	await storagePane.getByRole('gridcell', { name: 'ARON, level 11' }).click();
	await expect(storagePane).toHaveClass(/active-pane/);
	await storagePane.locator('.carry-actions').getByRole('button', { name: 'Move' }).click();
	await expect(page.getByRole('dialog', { name: 'Choose a Box' })).toBeVisible();
	await page.keyboard.press('Escape');
	await page.evaluate(() => {
		const original = IDBDatabase.prototype.transaction;
		IDBDatabase.prototype.transaction = function (names, mode, options) {
			const stores = typeof names === 'string' ? [names] : Array.from(names);
			if (
				this.name === 'pksx-saves' &&
				mode === 'readwrite' &&
				stores.length === 2 &&
				stores.includes('manifest') &&
				stores.includes('blobs')
			) {
				throw new Error('Injected retirement failure');
			}
			return original.call(this, names, mode, options);
		};
	});
	await holdWorkspaceResponses(page, 1, 'readPreservationPayload');
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await waitForHeldWorkspaceResponses(page);
	await expect(page.getByRole('button', { name: 'Cancel Carry' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('button', { name: 'Cancel Carry' })).toBeDisabled();
	await releaseWorkspaceResponses(page);
	await expect(page.locator('.toast-error')).toContainText('remains in Pokemon Storage');
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(
		storagePane.getByRole('grid', { name: 'All Pokemon' }).getByRole('gridcell')
	).toHaveCount(1);
	await expect(page.locator('.carry-at-focus')).toHaveCount(0);
	await reloadRoute(page);
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page.locator('.box-pane.active-pane')).toHaveAttribute(
		'data-source-id',
		'pokemon-storage'
	);
	await expect(
		page.getByRole('grid', { name: 'All Pokemon' }).getByRole('gridcell', {
			name: 'ARON, level 11'
		})
	).toBeVisible();
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /^Box 01: Box 01, 1 of 1$/ })
		.click();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
});

test('shared Carry and arrows use the focused virtual record in a Save and Storage layout', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const [savePane, storagePane] = [
		page.locator('.box-pane').nth(0),
		page.locator('.box-pane').nth(1)
	];
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Copy' }).click();
	await storagePane.locator('[id$="box-0-slot-0"]').click();
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const opening = indexedDB.open('pksx-saves');
			opening.onsuccess = () => resolve(opening.result);
			opening.onerror = () => reject(opening.error);
		});
		const manifest = await new Promise<{ records: Array<Record<string, unknown>> }>(
			(resolve, reject) => {
				const request = db.transaction('manifest').objectStore('manifest').get('current');
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error);
			}
		);
		const template = manifest.records[0];
		manifest.records.push(
			...Array.from({ length: 15 }, (_, index) => ({
				...template,
				recordId: `virtual-${String(index).padStart(3, '0')}`,
				placement: null,
				createdAt: '2030-01-01T00:00:00Z',
				projection: {
					...(template.projection as Record<string, unknown>),
					nickname: `CLONE ${String(index).padStart(2, '0')}`
				}
			}))
		);
		await new Promise<void>((resolve, reject) => {
			const transaction = db.transaction('manifest', 'readwrite');
			transaction.objectStore('manifest').put(manifest, 'current');
			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
		});
		db.close();
	});
	await reloadRoute(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await storagePane.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /All Pokemon: All Pokemon/ }).click();
	const grid = storagePane.getByRole('grid', { name: 'All Pokemon' });
	await savePane.locator('[id$="box-0-slot-0"]').click();
	const filter = storagePane.getByRole('searchbox', { name: 'Filter Pokemon' });
	await filter.focus();
	await page.keyboard.type('x');
	await expect(filter).toHaveValue('x');
	await expect(page.getByRole('dialog', { name: 'Box Menu' })).toBeHidden();
	await filter.fill('');
	const columns = Number(await grid.getAttribute('aria-colcount'));
	expect(columns).toBeGreaterThan(1);
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await storagePane
		.locator(`[data-record-id="virtual-${String(columns + 1).padStart(3, '0')}"]`)
		.click();
	await page.keyboard.press('ArrowLeft');
	await expect(
		storagePane.locator(`[data-record-id="virtual-${String(columns).padStart(3, '0')}"]`)
	).toBeFocused();
	await expect(storagePane).toHaveClass(/active-pane/);
	await storagePane.locator('[data-record-id="virtual-007"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	await page.getByRole('button', { name: /Box 01: Box 01/ }).click();
	await storagePane.locator('[id$="box-0-slot-1"]').click();
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(storagePane.locator('[id$="box-0-slot-1"]')).toContainText('ARON');
	const placements = await page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const opening = indexedDB.open('pksx-saves');
			opening.onsuccess = () => resolve(opening.result);
			opening.onerror = () => reject(opening.error);
		});
		const records = await new Promise<
			Array<{ recordId: string; placement: { slot: number } | null }>
		>((resolve, reject) => {
			const request = db.transaction('manifest').objectStore('manifest').get('current');
			request.onsuccess = () => resolve(request.result.records);
			request.onerror = () => reject(request.error);
		});
		db.close();
		return records;
	});
	expect(placements.find((record) => record.recordId === 'virtual-007')?.placement?.slot).toBe(1);
	expect(placements.filter((record) => record.placement?.slot === 0)).toHaveLength(1);
	await storagePane.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /All Pokemon: All Pokemon/ }).click();
	const dropRejected = page.locator('.toast-error', {
		hasText: 'Choose a physical Storage Box before dropping Pokemon.'
	});
	for (const mode of ['Copy', 'Move'] as const) {
		await savePane.locator('[id$="box-0-slot-0"]').click();
		await expect(savePane).toHaveClass(/active-pane/);
		await page.getByLabel('Transfer controls').getByRole('button', { name: mode }).click();
		await expect(page.locator('[data-destination-state="source"]')).toHaveAttribute(
			'id',
			/box-0-slot-0$/
		);
		await storagePane.locator('[data-record-id="virtual-008"]').click();
		await page.keyboard.press('Enter');
		await expect(dropRejected.last()).toBeVisible();
		await expect(page.locator('[data-destination-state="source"]')).toHaveAttribute(
			'id',
			/box-0-slot-0$/
		);
		await expect(storagePane).toHaveAttribute('data-location', 'all-pokemon');
		if (mode === 'Copy') {
			await page.keyboard.press('Escape');
			await expect(page.locator('[data-destination-state="source"]')).toHaveCount(0);
		}
	}
	await expect(storagePane).toHaveClass(/active-pane/);
	await storagePane.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /Box 01: Box 01/ }).click();
	await storagePane.locator('[id$="box-0-slot-2"]').click();
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('Empty');
	await expect(storagePane.locator('[id$="box-0-slot-2"]')).toContainText('ARON');
});

test('moves a Party Pokemon into an empty Storage Slot and keeps focus on its source Slot', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await showPartyFromFirstBox(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const [savePane, storagePane] = [
		page.locator('.box-pane').nth(0),
		page.locator('.box-pane').nth(1)
	];
	await savePane.locator('[id$="party-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await storagePane.locator('[id$="box-0-slot-1"]').focus();
	await page.keyboard.press('Enter');
	await expect(storagePane.locator('[id$="box-0-slot-1"]')).toContainText('1-UP');
	await expect(savePane.locator('[id$="party-slot-0"]')).not.toContainText('1-UP');
	await expect(savePane.locator('[id$="party-slot-0"]')).toBeFocused();
	expect((await backupRecords(page)).map(({ reason }) => reason)).toEqual(['pokemon-movement']);
});

test('keeps both Pokemon recoverable when Save clearing fails after Storage commits', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const [savePane, storagePane] = [
		page.locator('.box-pane').nth(0),
		page.locator('.box-pane').nth(1)
	];
	await page.evaluate(() => {
		const original = IDBDatabase.prototype.transaction;
		IDBDatabase.prototype.transaction = function (names, mode, options) {
			if (
				this.name === 'pksx-saves' &&
				mode === 'readwrite' &&
				Array.from(typeof names === 'string' ? [names] : names).includes('backups')
			) {
				throw new Error('Injected Backup failure');
			}
			return original.call(this, names, mode, options);
		};
	});
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await storagePane.locator('[id$="box-0-slot-0"]').focus();
	await page.keyboard.press('Enter');
	await expect(
		page.locator('.toast-error', { hasText: 'Save File Slot was not cleared' })
	).toBeVisible();
	await expect(page.locator('.toast-success', { hasText: 'Moved ARON' })).toHaveCount(0);
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	expect(await backupCount(page)).toBe(0);

	await reloadRoute(page);
	await expect(page.locator('.box-pane.active-pane')).toHaveAttribute(
		'aria-label',
		/emerald-011020251345\.sav/
	);
	const recoveredSlot = page.locator('#box-0-slot-0');
	await expect(recoveredSlot).toContainText('ARON');
	await expect(recoveredSlot).toBeEnabled({ timeout: 15000 });
	await recoveredSlot.focus();
	await recoveredSlot.click();
	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(slotActions).toBeVisible();
	await expect(slotActions.locator('.slot-context')).not.toHaveAttribute('aria-busy', 'true', {
		timeout: 15000
	});
	await expect(slotActions).toContainText('Clear Slot');
	await slotActions.getByRole('button', { name: 'Clear Slot' }).click();
	await page.getByRole('button', { name: 'Confirm Clear' }).click();
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	expect((await backupRecords(page)).map(({ reason }) => reason)).toEqual(['pokemon-movement']);
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
});

test('retries a move after Pokemon Storage persistence fails without clearing the Save', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const [savePane, storagePane] = [
		page.locator('.box-pane').nth(0),
		page.locator('.box-pane').nth(1)
	];
	await page.evaluate(() => {
		const original = IDBDatabase.prototype.transaction;
		IDBDatabase.prototype.transaction = function (names, mode, options) {
			if (
				this.name === 'pksx-saves' &&
				mode === 'readwrite' &&
				(typeof names === 'string' ? names === 'manifest' : Array.from(names).includes('manifest'))
			) {
				throw new Error('Injected Storage failure');
			}
			return original.call(this, names, mode, options);
		};
	});
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await storagePane.locator('[id$="box-0-slot-0"]').focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('.toast-error')).toContainText('Injected Storage failure');
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('Empty');
	expect(await backupCount(page)).toBe(0);

	await reloadRoute(page);
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await savePane.locator('[id$="box-0-slot-0"]').click();
	await page.getByLabel('Transfer controls').getByRole('button', { name: 'Move' }).click();
	for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowRight');
	await storagePane.locator('[id$="box-0-slot-0"]').focus();
	await page.keyboard.press('Enter');
	await expect(savePane.locator('[id$="box-0-slot-0"]')).toContainText('Empty');
	await expect(storagePane.locator('[id$="box-0-slot-0"]')).toContainText('ARON');
	expect((await backupRecords(page)).map(({ reason }) => reason)).toEqual(['pokemon-movement']);
});

test('Box Menu and related picker Cancel restore focus at both viewport floors', async ({
	page
}) => {
	for (const viewport of [
		{ width: 640, height: 360 },
		{ width: 360, height: 640 }
	]) {
		await page.setViewportSize(viewport);
		await openEmptySaves(page);
		await page.locator('#box-0-slot-2').click();
		await page.keyboard.press('x');
		await page
			.getByRole('button', { name: 'Dismiss Box Menu' })
			.click({ position: { x: 1, y: 1 } });
		await expect(page.locator('#box-0-slot-2')).toBeFocused();

		await page.keyboard.press('x');
		const menu = page.getByRole('dialog', { name: 'Box Menu' });
		await menu.getByRole('button', { name: 'Switch', exact: true }).click();
		await expect(page.getByRole('dialog', { name: 'Switch collection' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(menu).toBeVisible();
		await expect(menu.getByRole('button', { name: 'Switch', exact: true })).toBeFocused();

		await menu.getByRole('button', { name: 'Switch', exact: true }).click();
		await page.locator('.source-picker-backdrop').click({ position: { x: 1, y: 1 } });
		await expect(menu).toBeVisible();
		await expect(menu.getByRole('button', { name: 'Switch', exact: true })).toBeFocused();
		await page.keyboard.press('x');
		await expect(page.locator('#box-0-slot-2')).toBeFocused();
	}
});

test('Carry suppresses the Box Menu and Y only toggles Move and Copy', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await page.locator('#pane-primary-box-0-slot-0').click();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	const sourceSpriteUrl = await page.locator('#box-0-slot-0 img.slot-sprite').getAttribute('src');
	expect(sourceSpriteUrl).not.toBeNull();
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	const slotMenu = page.getByRole('dialog', { name: 'Slot actions' });
	await slotMenu.getByRole('button', { name: 'Move', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toHaveAccessibleName(
		'Box Slot 1, row 1, column 1: ARON, Lv. 11. Carry Move ARON'
	);
	const collectionControl = page.getByRole('button', {
		name: 'Open Box Menu for Pokemon Storage'
	});
	await expect(collectionControl).toHaveAttribute('aria-disabled', 'true');
	await expect(collectionControl).toHaveAttribute('tabindex', '-1');
	await collectionControl.focus();
	await expect(
		page.locator('.box-pane').filter({ has: collectionControl }).locator('.location-grid')
	).toHaveCount(1);
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await collectionControl.click({ force: true });
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByRole('dialog', { name: 'Open another collection' })).toBeHidden();

	await page.keyboard.press('x');
	await expect(page.getByRole('dialog', { name: 'Box Menu' })).toBeHidden();
	const boxPicker = page.getByRole('dialog', { name: 'Choose a Box' });
	await expect(boxPicker).toBeVisible();
	await expect(boxPicker.getByRole('button', { name: /^Box 01/ })).toBeFocused();
	await pressController(page, 'ArrowRight');
	await pressController(page, 'Enter');
	await expect(
		page.locator('.box-pane.active-pane').getByRole('heading', { name: 'Box 02' })
	).toBeVisible({ timeout: 15000 });
	await expect(page.locator('#box-1-slot-0')).toBeFocused();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
	await page.keyboard.press('x');
	await expect(boxPicker).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#box-1-slot-0')).toBeFocused();
	await page.keyboard.press('Control+Shift+k');
	await pressController(page, 'Menu');
	await expect(page.getByRole('dialog', { name: 'Main Menu' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Open Main Menu' })).toHaveCount(0);
	await page.keyboard.press('y');
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'copy ARON');
	await expect(page.locator('#box-1-slot-0')).toHaveAccessibleName(
		'Box Slot 1, row 1, column 1: Empty. Carry Copy ARON'
	);
	await page.keyboard.press('y');
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
	await expect(page.locator('.carry-at-focus img')).toHaveAttribute('src', sourceSpriteUrl!);
	expect(
		await page
			.locator('.carry-at-focus strong')
			.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))
	).toBeGreaterThanOrEqual(10);
	const closeControl = page.getByRole('button', { name: 'Close Pokemon Storage pane' });
	await expect(closeControl).toHaveAttribute('aria-disabled', 'true');
	await expect(closeControl).toHaveAttribute('tabindex', '-1');
	await closeControl.focus();
	await expect(page.locator('#box-1-slot-0')).toBeFocused();
	await closeControl.click({ force: true });
	await expect(page.locator('.box-pane')).toHaveCount(2);

	await pressController(page, 'PageDown');
	await expect(
		page.locator('.box-pane.active-pane').getByRole('heading', { name: 'Box 03' })
	).toBeVisible();
	await expect(page.locator('#box-2-slot-0')).toBeFocused();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
	await expect(page.locator('.carry-at-focus img')).toHaveAttribute('src', sourceSpriteUrl!);
	await page.setViewportSize({ width: 360, height: 640 });
	await expect(page.locator('#box-2-slot-0')).toBeFocused();
	await expect(page.locator('.carry-at-focus')).toHaveAttribute('aria-label', 'move ARON');
	await expect(page.locator('.carry-at-focus img')).toHaveAttribute('src', sourceSpriteUrl!);
	await page.keyboard.press('Escape');
	await expect(
		page.locator('.box-pane.active-pane').getByRole('heading', { name: 'Box 01' })
	).toBeVisible();
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
	await expect(page.locator('.carry-at-focus')).toHaveCount(0);
	await page.keyboard.press('Enter');
	await slotMenu.getByRole('button', { name: 'Move', exact: true }).click();
	await pressController(page, 'PageUp');
	await expect(page.getByRole('heading', { name: 'Party' })).toBeVisible();
	await expect(page.locator('#party-slot-0')).toBeFocused();
	await pressController(page, 'ArrowUp');
	await expect(page.locator('#party-slot-0')).toBeFocused();
	await pressController(page, 'PageDown');
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await page.locator('#box-0-slot-2').click();
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-2')).toContainText('ARON');
});

test('confirm opens slot actions and back restores the grid focus', async ({ page }) => {
	await openEmptySaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('ArrowRight');
	await expectControllerSlot(page, 'box-0-slot-1');
	await page.keyboard.press('Enter');

	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toContainText('Box 1, slot 2');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).not.toContainText('Slot Menu');
	await expect(page.locator('.slot-command-row strong')).toHaveText(['Close']);
	await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
	for (const unavailableAction of [
		'Create Pokemon',
		'Edit',
		'Move',
		'Copy',
		'Copy to Storage',
		'Move to Storage',
		'Clear Slot',
		'Legality Check',
		'Evolve'
	]) {
		await expect(page.getByRole('button', { name: unavailableAction, exact: true })).toHaveCount(0);
	}
	await expect(page.locator('.toast-error')).toHaveCount(0);

	await expect(page.locator('#slot-action-0')).toBeFocused();
	await expect(page.getByRole('button', { name: 'Open Main Menu' })).toHaveCount(0);
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#slot-action-0')).toBeFocused();
	await expect(page.locator('#slot-action-0')).toHaveCSS('outline-style', 'solid');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();
	await expect(page.locator('#box-0-slot-1')).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('#box-0-slot-1')).toBeFocused();

	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await page.locator('.edge-menu-backdrop:not([inert])').click({ position: { x: 8, y: 8 } });
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();
	await expect(page.locator('#box-0-slot-1')).toBeFocused();

	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();
	await expect(page.locator('#box-0-slot-1')).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('#box-0-slot-1')).toBeFocused();
});

test('occupied slot actions expose Edit and Close dismisses', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');

	const dialog = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole('button', { name: 'Evolve', exact: true })).toBeVisible({
		timeout: 15000
	});
	await expect(dialog.locator('.slot-command-row strong')).toHaveText([
		'Edit',
		'Move',
		'Copy',
		'Copy to Storage',
		'Move to Storage',
		'Clear Slot',
		'Legality Check',
		'Evolve',
		'Trade with Switch',
		'Close'
	]);
	await expect(dialog.locator('.slot-command-row button:disabled')).toHaveCount(0);
	for (const unavailableAction of ['Export', 'Quick Actions', 'Create Pokemon']) {
		await expect(dialog.getByRole('button', { name: unavailableAction, exact: true })).toHaveCount(
			0
		);
	}

	await page.getByRole('button', { name: 'Close' }).click();
	await expect(dialog).toBeHidden();
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
});

test('async Evolve availability preserves Close focus by command identity', async ({ page }) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const now = Date.now();
	await page.clock.setFixedTime(now);
	await page.clock.pauseAt(now);
	await page.clock.setSystemTime(now);
	await holdWorkspaceResponses(page, 1, 'previewPokemonActions');
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');

	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	const close = slotActions.getByRole('button', { name: 'Close', exact: true });
	await waitForHeldWorkspaceResponses(page);
	await expect(slotActions.locator('.slot-context')).toHaveAttribute('aria-busy', 'true');
	await close.focus();
	await expect(close).toBeFocused();
	await expect(slotActions.getByRole('button', { name: 'Evolve', exact: true })).toHaveCount(0);
	const progress = slotActions.getByRole('status').filter({ hasText: 'Loading Slot actions' });
	await page.clock.runFor(499);
	await expect(progress).toHaveCount(0);
	await page.clock.runFor(1);
	await expect(progress).toBeVisible();
	await page.clock.resume();

	await releaseWorkspaceResponses(page);
	await expect(slotActions.getByRole('button', { name: 'Evolve', exact: true })).toBeVisible();
	await expect(slotActions.locator('.slot-context')).not.toHaveAttribute('aria-busy', 'true');
	await expect(progress).toHaveCount(0);
	await expect(close).toBeFocused();
});

test('Evolve cancels without mutation and explicitly applies an evolution', async ({ page }) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const backupsBefore = await backupCount(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	const evolveCommand = slotActions.getByRole('button', { name: 'Evolve', exact: true });
	await expect(evolveCommand).toBeVisible({ timeout: 15000 });
	const now = Date.now();
	await page.clock.setFixedTime(now);
	await page.clock.pauseAt(now);
	await page.clock.setSystemTime(now);
	await holdWorkspaceResponses(page, 1, 'previewPokemonActions');
	await evolveCommand.click();

	const actions = page.getByRole('dialog', { name: 'Evolve' });
	await expect(actions).toBeVisible();
	await waitForHeldWorkspaceResponses(page);
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await expect(page.locator('.boxes-route')).toHaveAttribute('inert', '');
	await expect(actions.locator('.action-scroll')).toHaveCSS('overflow-y', 'auto');
	await expect(actions.locator('#pokemon-action-close')).toBeFocused();
	await expect(actions.getByLabel('Evolution source')).toContainText('ARON');
	await expect(actions).not.toContainText(/Loading|PKHeX Engine/);
	const progress = actions.getByRole('status').filter({ hasText: 'Loading evolutions' });
	await page.clock.runFor(499);
	await expect(progress).toHaveCount(0);
	await page.clock.runFor(1);
	await expect(progress).toBeVisible();
	await page.clock.resume();
	await releaseWorkspaceResponses(page);
	await expect(progress).toHaveCount(0);
	const evolve = actions.getByRole('button', { name: /Lairon.*Level 32/i });
	await expect(evolve).toBeEnabled({ timeout: 15000 });
	await evolve.click();
	const preview = actions.getByLabel('Evolution preview');
	await expect(preview).toContainText('Aron');
	await expect(preview).toContainText('Lairon');

	await page.locator('.takeover-backdrop').click({ position: { x: 20, y: 20 } });
	await expect(actions.getByLabel('Evolution preview')).toHaveCount(0);
	await expect(evolve).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
	await page.locator('.takeover-backdrop').click({ position: { x: 20, y: 20 } });
	await expect(actions).toBeHidden();
	await expect(slotActions).toBeVisible();
	await expect(evolveCommand).toBeFocused();
	await evolveCommand.click();
	await expect(actions.locator('#pokemon-action-close')).toBeFocused({ timeout: 15000 });

	await actions.getByRole('button', { name: /Lairon.*Level 32/i }).click();
	await actions.getByRole('button', { name: 'Cancel' }).click();
	await expect(actions.getByLabel('Evolution preview')).toHaveCount(0);
	await expect(actions.locator('#pokemon-action-close')).toBeFocused();

	await actions.getByRole('button', { name: /Lairon.*Level 32/i }).click();
	await actions.getByRole('button', { name: 'Apply evolution' }).click();
	await expect(actions).toBeHidden({ timeout: 15000 });
	await expect(page.locator('#box-0-slot-0')).toContainText('LAIRON');
	await expect(page.locator('#box-0-slot-0')).toContainText('Lv 32');
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
	await expect(evolveCommand).toBeFocused();
	expect(await backupCount(page)).toBe(backupsBefore + 1);
});

test('creates a Pokemon from an empty Slot after explicit apply and preserves cancel', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	const destination = page.locator('#box-0-slot-2');
	const backupsBefore = await backupCount(page);
	await destination.click();
	await page.keyboard.press('Enter');
	const createCommand = page.getByRole('button', { name: 'Create Pokemon' });
	await expect(createCommand).toBeEnabled();
	await createCommand.click();

	const dialog = page.getByRole('dialog', { name: 'New Pokemon' });
	await expect(dialog).toBeVisible();
	await expect(dialog.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await expect(
		dialog.getByRole('navigation', { name: 'Pokemon Editor sections' }).getByRole('button')
	).toHaveCount(11);
	await expect(dialog.locator('#pokemon-editor-species')).toHaveAttribute(
		'data-combobox-value',
		'1'
	);
	await expect(
		dialog.locator('#pokemon-editor-species').getByText('Bulbasaur', { exact: true })
	).toBeVisible();
	await expect(dialog.locator('#pokemon-editor-apply')).toHaveText('Create Pokemon');
	await expect(dialog.locator('#pokemon-editor-apply')).toBeEnabled();

	await page.locator('.takeover-backdrop').click({ position: { x: 20, y: 20 } });
	await expect(dialog.getByRole('heading', { name: 'Discard this new Pokemon?' })).toBeVisible();
	await dialog.getByRole('button', { name: 'Keep editing' }).click();
	await expect(dialog.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await dialog.getByRole('button', { name: 'Close Pokemon Editor' }).click();
	await dialog.getByRole('button', { name: 'Discard edits' }).click();
	await expect(dialog).toBeHidden();
	await expect(destination).toContainText('Empty');
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
	expect(await backupCount(page)).toBe(backupsBefore);

	await createCommand.click();
	await expect(dialog.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await chooseComboboxOption(dialog.locator('#pokemon-editor-species'), 'Pikachu');
	await choosePokemonEditorSection(page, 'level-experience');
	await fillEditorInput(dialog.locator('#pokemon-editor-level'), '5');
	await dialog.getByRole('button', { name: 'Create Pokemon' }).click();

	await expect(dialog).toBeHidden({ timeout: 15000 });
	await expect(destination).toContainText('PIKACHU');
	await expect(destination).toContainText('Lv 5');
	await expect(destination).toBeFocused();
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
	expect(await backupCount(page)).toBe(backupsBefore + 1);

	const browser = await openBackupBrowser(page);
	await expect(browser).toContainText('Pokemon creation');
});

test('Pokemon Creation preserves its legality report for a compatible staged Move Set edit', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const fileName = 'emerald-011020251345.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);

	await page.locator('#box-0-slot-2').click();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Create Pokemon' }).click();

	const editor = page.getByRole('dialog', { name: 'New Pokemon' });
	await expect(
		editor.locator('#pokemon-editor-species').getByText('Bulbasaur', { exact: true })
	).toBeVisible();
	await editor.getByRole('button', { name: 'Legality' }).click();

	const report = page.getByRole('dialog', { name: 'Legality Check' });
	await expect(report).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
	await expect(report).not.toContainText(/PKHeX|Engine/);
	const originalReport = await report.locator('.report-scroll').innerText();
	await report.getByRole('button', { name: 'Close report' }).click();

	await editor.locator('#pokemon-editor-section-move-set').click();
	const compatibleMoves = ['Toxic', 'Protect', 'Giga Drain', 'Hidden Power', 'Sunny Day'];
	const currentMoves = await Promise.all(
		([1, 2, 3, 4] as const).map((slot) =>
			editor
				.getByRole('combobox', { name: `Move ${slot}` })
				.locator('span')
				.innerText()
		)
	);
	const stagedMove = compatibleMoves.find((move) => !currentMoves.includes(move));
	expect(stagedMove).toBeDefined();
	const move = editor.getByRole('combobox', { name: 'Move 1' });
	await move.click();
	await editor.getByRole('searchbox', { name: 'Search moves for Move 1' }).fill(stagedMove!);
	await editor.getByRole('option', { name: new RegExp(`^${stagedMove}`) }).click();
	await expect(move).toContainText(stagedMove!);
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');
	await editor.getByRole('button', { name: 'Legality' }).click();

	await expect(report).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
	expect(await report.locator('.report-scroll').innerText()).toBe(originalReport);
	await expect(report).not.toContainText('Move Set edit makes this Pokemon illegal');
	await expect(report).not.toContainText(stagedMove!);
	await expect(report.getByRole('button', { name: 'Quick Fix', exact: true })).toHaveCount(0);
	await report.getByRole('button', { name: 'Close report' }).click();
	await editor.getByRole('button', { name: 'Create Pokemon' }).click();
	await expect(editor.locator('#pokemon-editor-status')).toContainText(
		'Move Set edit makes this Pokemon illegal for its current format.'
	);
	await expect(editor.locator('#pokemon-editor-status')).toContainText(
		'PID+ correlation does not match'
	);
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
	await expect(page.locator('#box-0-slot-2')).toContainText('Empty');
});

test('Pokemon Creation reports a repair for a private duplicate Move Set draft', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const fileName = 'emerald-011020251345.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);

	await page.locator('#box-0-slot-2').click();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Create Pokemon' }).click();

	const editor = page.getByRole('dialog', { name: 'New Pokemon' });
	await expect(
		editor.locator('#pokemon-editor-species').getByText('Bulbasaur', { exact: true })
	).toBeVisible();
	await editor.getByRole('button', { name: 'Legality' }).click();

	const report = page.getByRole('dialog', { name: 'Legality Check' });
	await expect(report).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
	await expect(report).not.toContainText(/PKHeX|Engine/);
	await expect(report.locator('.report-scroll')).toContainText(/PID\+ correlation does not match/);
	await expect(report.locator('.report-scroll')).toContainText('Encryption Constant is not set.');
	await report.getByRole('button', { name: 'Close report' }).click();

	await editor.locator('#pokemon-editor-section-move-set').click();
	for (const slot of [1, 2] as const) {
		const move = editor.getByRole('combobox', { name: `Move ${slot}` });
		await move.click();
		await editor
			.getByRole('searchbox', { name: `Search moves for Move ${slot}` })
			.fill('Swords Dance');
		await editor.getByRole('option', { name: /^Swords Dance/ }).click();
		await expect(move).toContainText('Swords Dance');
	}
	await editor.getByRole('button', { name: 'Legality' }).click();

	const reportScroll = report.locator('.report-scroll');
	await expect(reportScroll).toContainText(/Move [12]: Duplicate Move\./, { timeout: 15000 });
	await expect(reportScroll).toContainText(/PID\+ correlation does not match/);
	await expect(reportScroll).toContainText('Encryption Constant is not set.');
	const proposedFixes = report.locator('[data-legality-proposed-fixes]');
	await expect(proposedFixes.first()).toBeVisible();
	await expect(proposedFixes.first()).toContainText(/Move [1-4]: Swords Dance →/);
	await expect(report.getByRole('button', { name: 'Apply Move Set Fix' })).toHaveCount(1);
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toHaveCount(1);
	await expect(report).not.toContainText('Unavailable');
	await expect(report).not.toContainText('Move Set edit makes this Pokemon illegal');
	await expect(report.getByRole('button', { name: 'Quick Fix', exact: true })).toHaveCount(0);
	await report.getByRole('button', { name: 'Close report' }).click();
	await editor.getByRole('button', { name: 'Create Pokemon' }).click();
	await expect(editor.locator('#pokemon-editor-status')).toContainText(
		'Move Set edit makes this Pokemon illegal for its current format.'
	);
	await expect(editor.locator('#pokemon-editor-status')).toContainText(
		'PID+ correlation does not match'
	);
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
	await expect(page.locator('#box-0-slot-2')).toContainText('Empty');
});

test('pending Create cannot reopen an Editor after its Slot Menu is dismissed', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const now = Date.now();
	await page.clock.setFixedTime(now);
	await page.clock.pauseAt(now);
	await page.clock.setSystemTime(now);
	await holdWorkspaceResponses(page, 1, 'getPokemonCreationCatalogue');

	await page.locator('#box-0-slot-2').click();
	await page.keyboard.press('Enter');
	const create = page.getByRole('button', { name: 'Create Pokemon' });
	await create.dblclick();
	await waitForHeldWorkspaceResponses(page);
	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(slotActions.locator('.slot-context')).toHaveAttribute('aria-busy', 'true');
	const progress = slotActions.getByRole('status').filter({ hasText: 'Opening Pokemon Editor' });
	await page.clock.runFor(499);
	await expect(progress).toHaveCount(0);
	await page.clock.runFor(1);
	await expect(progress).toBeVisible();
	await expect(page.getByRole('dialog', { name: 'New Pokemon' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(progress).toHaveCount(0);
	await page.clock.resume();

	await page.locator('#box-0-slot-3').click();
	await page.keyboard.press('Enter');
	await releaseWorkspaceResponses(page);
	await expect(page.getByRole('dialog', { name: 'New Pokemon' })).toHaveCount(0);
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(page.locator('#box-0-slot-2')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-3')).toContainText('Empty');
});

test('Pokemon Creation uses the shared Takeover bounds and preserves its draft through reflow', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const destination = page.locator('#box-0-slot-2');
	await destination.click();
	const landscape = { width: 640, height: 360 };
	const landscapeInsets = { top: 12, right: 12, bottom: 12, left: 12 };
	await page.setViewportSize(landscape);
	await setSafeArea(page, landscapeInsets);
	const landscapeBaseline = await shellExtents(page);
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Create Pokemon' }).click();

	const dialog = page.getByRole('dialog', { name: 'New Pokemon' });
	await expect(dialog).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await expect(page.locator('.boxes-route')).toHaveAttribute('inert', '');
	let bounds = await takeoverBounds(page);
	expectSafeCanvas(bounds, landscape, landscapeInsets);
	expect(bounds.panel).toEqual(bounds.layer);
	expect(await shellExtents(page)).toEqual(landscapeBaseline);

	const species = dialog.locator('#pokemon-editor-species');
	await expect(species).toHaveAttribute('data-combobox-value', '1');
	await expect(species.getByText('Bulbasaur', { exact: true })).toBeVisible();
	await chooseComboboxOption(species, 'Pikachu');
	await choosePokemonEditorSection(page, 'level-experience');
	const level = dialog.locator('#pokemon-editor-level');
	await fillEditorInput(level, '12');
	await level.focus();

	const portrait = { width: 360, height: 640 };
	const portraitInsets = { top: 24, right: 0, bottom: 72, left: 0 };
	await page.setViewportSize(portrait);
	await setSafeArea(page, portraitInsets);
	await expect(species).toHaveAttribute('data-combobox-value', '25');
	await expect(level).toHaveValue('12');
	await expect(level).toBeFocused();
	bounds = await takeoverBounds(page);
	expectSafeCanvas(bounds, portrait, portraitInsets);
	expect(bounds.panel).toEqual(bounds.layer);

	const large = { width: 920, height: 720 };
	const largeInsets = { top: 10, right: 10, bottom: 10, left: 10 };
	await page.setViewportSize(large);
	await setSafeArea(page, largeInsets);
	bounds = await takeoverBounds(page);
	expectSafeCanvas(bounds, large, largeInsets);
	expect(bounds.panel).toEqual(bounds.layer);
	await expect(level).toBeFocused();

	const backupsBefore = await backupCount(page);
	await page.locator('.takeover-backdrop').click({ position: { x: 20, y: 20 } });
	await expect(dialog.getByRole('heading', { name: 'Discard this new Pokemon?' })).toBeVisible();
	await dialog.getByRole('button', { name: 'Keep editing' }).click();
	await expect(level).toBeFocused();
	await page.locator('.takeover-backdrop').click({ position: { x: 20, y: 20 } });
	await dialog.getByRole('button', { name: 'Discard edits' }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(page.locator('#slot-action-0')).toBeFocused();
	await expect(destination).toContainText('Empty');
	expect(await backupCount(page)).toBe(backupsBefore);

	await page.getByRole('button', { name: 'Create Pokemon' }).click();
	await expect(dialog.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await expect(dialog.locator('#pokemon-editor-species')).toHaveAttribute(
		'data-combobox-value',
		'1'
	);
	await expect(dialog.locator('#pokemon-editor-level')).toHaveValue('5');
	await dialog.getByRole('button', { name: 'Create Pokemon' }).click();
	await expect(dialog).toBeHidden({ timeout: 15000 });
	await expect(destination).toContainText('BULBASAUR');
	await expect(destination).toContainText('Lv 5');
	await expect(destination).toBeFocused();
	expect(await backupCount(page)).toBe(backupsBefore + 1);
});

test('Edit opens Pokemon Editor and returns focus to the command stack', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await expect(editor).toBeVisible();
	await expect(editor).toHaveAttribute('aria-describedby', 'pokemon-editor-status');
	await expect(editor.locator('#pokemon-editor-status')).toBeAttached();
	await expect(editor).not.toContainText('Save File Pokemon');
	await expect(editor).not.toContainText(/Engine|Editable/);
	await expect(editor).toContainText('BOX1 · Slot 1 · Row A / Col 1');
	await expect(editor).toContainText('Species #0304');
	await expect(editor.locator('[data-editor-rail-section]')).toHaveCount(11);
	await expect(page.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await expect(page.getByRole('button', { name: 'Apply edits' })).toBeDisabled();

	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#pokemon-editor-section-nickname')).toBeFocused();
	await expect(editor.locator('[data-editor-active="true"]')).toHaveAttribute(
		'aria-label',
		'Nickname Editing'
	);
	await pressController(page, 'PageDown');
	await expect(page.locator('#pokemon-editor-section-nature')).toBeFocused();
	await pressController(page, 'PageUp');
	await expect(page.locator('#pokemon-editor-section-nickname')).toBeFocused();

	await choosePokemonEditorSection(page, 'species-form');
	await expect(editor.locator('#pokemon-editor-species')).toBeEnabled();
	await page.keyboard.press('ArrowRight');
	await expect(editor.locator('#pokemon-editor-species')).toBeFocused();
	await pressController(page, 'ArrowLeft');
	await expect(page.locator('#pokemon-editor-section-species-form')).toBeFocused();

	await choosePokemonEditorSection(page, 'nature');
	await page.locator('#pokemon-editor-section-nature').focus();
	await editor.locator('#pokemon-editor-nature').evaluate((control) => {
		(control as HTMLSelectElement).disabled = true;
	});
	await pressController(page, 'ArrowRight');
	await expect(page.locator('#pokemon-editor-content-nature')).toBeFocused();
	await pressController(page, 'ArrowLeft');
	await expect(page.locator('#pokemon-editor-section-nature')).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(editor).toBeHidden();
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(page.locator('#slot-action-0')).toBeFocused();
});

test('Pokemon Editor preserves arrow navigation until an editable field is entered', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	const editorRoot = editor.locator('.pokemon-editor');
	const species = editor.locator('#pokemon-editor-species');
	await expect(species).toBeEnabled({ timeout: 15000 });
	const originalSpecies = await comboboxValue(species);

	await page.keyboard.press('ArrowRight');
	await expect(species).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(page.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await expect(species).toHaveAttribute('data-combobox-value', originalSpecies);

	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Enter');
	await expect(editorRoot).toHaveAttribute('data-editor-entered-field', 'pokemon-editor-species');
	await page.keyboard.press('Escape');
	await expect(editorRoot).not.toHaveAttribute('data-editor-entered-field');
	await expect(species).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(page.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await expect(species).toHaveAttribute('data-combobox-value', originalSpecies);
	await expect(editor).toBeVisible();

	for (const section of ['held-item', 'ability'] as const) {
		await choosePokemonEditorSection(page, section);
		const field = editor.locator(`#pokemon-editor-${section}`);
		const originalValue = await comboboxValue(field);
		await field.focus();
		await page.keyboard.press('ArrowLeft');
		await expect(page.locator(`#pokemon-editor-section-${section}`)).toBeFocused();
		await expect(field).toHaveAttribute('data-combobox-value', originalValue);
	}

	await choosePokemonEditorSection(page, 'nickname');
	const nickname = editor.locator('#pokemon-editor-nickname');
	await nickname.focus();
	await page.keyboard.press('ArrowLeft');
	await expect(page.locator('#pokemon-editor-section-nickname')).toBeFocused();
	await expect(nickname).toHaveValue('ARON');

	await choosePokemonEditorSection(page, 'met-data');
	const metLevel = editor.locator('#pokemon-editor-met-level');
	await metLevel.focus();
	const originalMetLevel = Number(await metLevel.inputValue());
	await pressController(page, 'Enter');
	await expect(metLevel).toHaveAttribute('data-controller-editing', 'true');
	await pressController(page, 'ArrowUp');
	await expect(metLevel).toHaveValue(String(originalMetLevel + 1));
	await pressController(page, 'Escape');
	await expect(metLevel).toHaveAttribute('data-controller-editing', 'false');

	await choosePokemonEditorSection(page, 'move-set');
	const move = editor.getByRole('combobox', { name: 'Move 1' });
	await move.focus();
	await page.keyboard.press('ArrowDown');
	await expect(move).toHaveAttribute('aria-expanded', 'false');
	await expect(editor.getByRole('searchbox', { name: 'Search moves for Move 1' })).toHaveCount(0);
	await move.focus();
	await pressController(page, 'Enter');
	await expect(move).toHaveAttribute('aria-expanded', 'true');
	await pressController(page, 'Escape');
	await expect(move).toHaveAttribute('aria-expanded', 'false');
	await expect(move).toBeFocused();
	await expect(editor).toBeVisible();

	await page.setViewportSize({ width: 360, height: 640 });
	await setSafeArea(page, { top: 24, right: 0, bottom: 72, left: 0 });
	await choosePokemonEditorSection(page, 'species-form');
	await species.focus();
	await expect(species).toBeFocused();
	await pressController(page, 'PageUp');
	const activeTab = page.locator('#pokemon-editor-section-stats');
	await expect(activeTab).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('#pokemon-editor-content-stats')).toBeFocused();
	const tabBounds = await activeTab.boundingBox();
	const railBounds = await page.locator('.editor-rail').boundingBox();
	expect(tabBounds).not.toBeNull();
	expect(railBounds).not.toBeNull();
	expect(tabBounds!.x).toBeGreaterThanOrEqual(railBounds!.x - 1);
	expect(tabBounds!.x + tabBounds!.width).toBeLessThanOrEqual(
		railBounds!.x + railBounds!.width + 1
	);

	await activeTab.focus();
	await expect(activeTab).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	const previousTab = page.locator('#pokemon-editor-section-move-set');
	await expect(previousTab).toHaveAttribute('aria-current', 'page');
	const previousTabBounds = await previousTab.boundingBox();
	expect(previousTabBounds).not.toBeNull();
	expect(previousTabBounds!.x).toBeGreaterThanOrEqual(railBounds!.x - 1);
	expect(previousTabBounds!.x + previousTabBounds!.width).toBeLessThanOrEqual(
		railBounds!.x + railBounds!.width + 1
	);

	await page.setViewportSize({ width: 640, height: 360 });
	await setSafeArea(page, { top: 12, right: 12, bottom: 12, left: 12 });
	await choosePokemonEditorSection(page, 'stats');
	const hpIv = editor.locator('#pokemon-editor-hp-iv');
	await hpIv.focus();
	await expect(hpIv).toBeFocused();
	await page.setViewportSize({ width: 360, height: 640 });
	await setSafeArea(page, { top: 24, right: 0, bottom: 72, left: 0 });
	await expect(hpIv).toBeFocused();
	await expect
		.poll(async () => {
			const resizedTab = await activeTab.boundingBox();
			const resizedRail = await page.locator('.editor-rail').boundingBox();
			return (
				resizedTab !== null &&
				resizedRail !== null &&
				resizedTab.x >= resizedRail.x - 1 &&
				resizedTab.x + resizedTab.width <= resizedRail.x + resizedRail.width + 1
			);
		})
		.toBe(true);

	const originalHpIv = Number(await hpIv.inputValue());
	await page.keyboard.press(' ');
	await hpIv.fill(String(originalHpIv + 1));
	await expect(activeTab.getByLabel('Staged edits')).toBeVisible();
	await expect(hpIv).toBeFocused();
	await expect
		.poll(async () => {
			const stagedTab = await activeTab.boundingBox();
			const stagedRail = await page.locator('.editor-rail').boundingBox();
			return (
				stagedTab !== null &&
				stagedRail !== null &&
				stagedTab.x >= stagedRail.x - 1 &&
				stagedTab.x + stagedTab.width <= stagedRail.x + stagedRail.width + 1
			);
		})
		.toBe(true);
});

test('Pokemon Editor keeps staged state through review, Legality, guarded Back, and rotation', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.setViewportSize({ width: 640, height: 360 });
	await setSafeArea(page, { top: 12, right: 12, bottom: 12, left: 12 });
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await expect(editor).toBeVisible();
	await expect(page.locator('.takeover-frame')).toHaveCSS('width', '616px');
	await expect(page.locator('.takeover-frame')).toHaveCSS('height', '336px');
	await expect(page.locator('.editor-rail')).toHaveCSS('width', '148px');

	await choosePokemonEditorSection(page, 'stats');
	const dimensions = await editor.evaluate((dialog) => {
		const editorElement = dialog.querySelector<HTMLElement>('.pokemon-editor')!;
		const input = dialog.querySelector<HTMLElement>('#pokemon-editor-hp-iv')!;
		const label = input.closest('label')!.querySelector<HTMLElement>('span')!;
		const sectionLabel = dialog.querySelector<HTMLElement>(
			'[aria-label="IV and EV Editing"] .panel-title span'
		)!;
		return {
			editorClientWidth: editorElement.clientWidth,
			editorScrollWidth: editorElement.scrollWidth,
			controlHeight: input.getBoundingClientRect().height,
			columnHeaderSize: parseFloat(getComputedStyle(label).fontSize),
			labelSize: parseFloat(getComputedStyle(sectionLabel).fontSize)
		};
	});
	expect(dimensions.editorScrollWidth).toBeLessThanOrEqual(dimensions.editorClientWidth);
	expect(dimensions.controlHeight).toBe(32);
	expect(dimensions.columnHeaderSize).toBe(12);
	expect(dimensions.labelSize).toBe(12);

	await choosePokemonEditorSection(page, 'nickname');
	const nickname = editor.locator('#pokemon-editor-nickname');
	await fillEditorInput(nickname, 'STAGED');
	await expect(page.locator('#pokemon-editor-section-nickname i')).toBeVisible();

	await choosePokemonEditorSection(page, 'stats');
	const hpIv = editor.locator('#pokemon-editor-hp-iv');
	const originalIv = Number(await hpIv.inputValue());
	const nextIv = originalIv === 31 ? 30 : originalIv + 1;
	await fillEditorInput(hpIv, String(nextIv));
	const evInputs = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((stat) =>
		editor.locator(`#pokemon-editor-${stat}-ev`)
	);
	const evValues = await Promise.all(evInputs.map((input) => input.inputValue()));
	const evIndex = evValues.findIndex((value) => Number(value) > 0);
	const changedEvIndex = evIndex >= 0 ? evIndex : 0;
	const originalEv = Number(evValues[changedEvIndex]);
	const nextEv = originalEv > 0 ? originalEv - 1 : 1;
	await fillEditorInput(evInputs[changedEvIndex], String(nextEv));

	await choosePokemonEditorSection(page, 'move-set');
	const movePpInputs = [0, 1, 2, 3].map((index) =>
		editor.locator(`#pokemon-editor-move-${index}-pp`)
	);
	const movePpValues = await Promise.all(movePpInputs.map((input) => input.inputValue()));
	const moveIndex = movePpValues.findIndex((value) => Number(value) > 0);
	if (moveIndex < 0) throw new Error('Expected an occupied Move Set slot.');
	const originalPp = Number(movePpValues[moveIndex]);
	await fillEditorInput(movePpInputs[moveIndex], String(originalPp - 1));

	await choosePokemonEditorSection(page, 'met-data');
	const ball = editor.locator('#pokemon-editor-ball');
	const originalBallId = await comboboxValue(ball);
	await ball.click();
	const ballOptions = await comboboxList(ball);
	const originalBallLabel = await ballOptions.getByRole('option', { selected: true }).innerText();
	const nextBall = ballOptions.getByRole('option').nth(1);
	const nextBallValue = (await nextBall.getAttribute('data-combobox-option-value')) ?? '';
	const nextBallLabel = (await nextBall.textContent())?.trim() ?? '';
	if (!nextBallValue || nextBallValue === originalBallId)
		throw new Error('Expected another Ball choice.');
	await nextBall.click();

	await choosePokemonEditorSection(page, 'original-trainer');
	const trainerId = editor.locator('#pokemon-editor-trainer-id');
	const originalTrainerId = Number(await trainerId.inputValue());
	const nextTrainerId =
		originalTrainerId === 65_535 ? originalTrainerId - 1 : originalTrainerId + 1;
	await fillEditorInput(trainerId, String(nextTrainerId));

	await choosePokemonEditorSection(page, 'nickname');
	const stagedCount = editor.getByRole('button', { name: '6 staged' });
	await stagedCount.click();
	await expect(editor.getByRole('heading', { name: 'Staged edit review' })).toBeVisible();
	await expect(editor.locator('.delta-list')).toContainText('ARON');
	await expect(editor.locator('.delta-list')).toContainText('STAGED');
	const ivDelta = editor.locator('.delta-list article').filter({ hasText: 'Set IVs' });
	await expect(ivDelta).toContainText(`HP ${originalIv}`);
	await expect(ivDelta).toContainText(`HP ${nextIv}`);
	const evDelta = editor.locator('.delta-list article').filter({ hasText: 'Set EVs' });
	await expect(evDelta).toContainText(String(originalEv));
	await expect(evDelta).toContainText(String(nextEv));
	const moveDelta = editor.locator('.delta-list article').filter({ hasText: 'Set Move Set' });
	await expect(moveDelta).toContainText(`Move ${moveIndex + 1} PP: ${originalPp}`);
	await expect(moveDelta).toContainText(`Move ${moveIndex + 1} PP: ${originalPp - 1}`);
	const metDelta = editor.locator('.delta-list article').filter({ hasText: 'Set Met Data' });
	await expect(metDelta).toContainText(`Ball: ${originalBallLabel}`);
	await expect(metDelta).toContainText(`Ball: ${nextBallLabel}`);
	const trainerDelta = editor
		.locator('.delta-list article')
		.filter({ hasText: 'Set Original Trainer data' });
	await expect(trainerDelta).toContainText(`Trainer ID: ${originalTrainerId}`);
	await expect(trainerDelta).toContainText(`Trainer ID: ${nextTrainerId}`);
	await pressController(page, 'PageDown');
	await expect(editor.getByRole('heading', { name: 'Staged edit review' })).toBeVisible();
	await expect(page.locator('#pokemon-editor-section-nature')).toHaveAttribute(
		'aria-current',
		'page'
	);
	await pressController(page, 'Escape');
	await expect(editor.getByRole('heading', { name: 'Discard staged edits?' })).toBeVisible();
	await expect(editor).toHaveAttribute('aria-describedby', 'pokemon-editor-status');
	await expect(editor.locator('#pokemon-editor-status')).toContainText(
		'6 staged changes will be lost.'
	);
	await pressController(page, 'Escape');
	await expect(page.locator('#pokemon-editor-content-nature')).toBeFocused();

	await stagedCount.click();
	await editor.getByRole('button', { name: 'Done' }).click();
	await expect(stagedCount).toBeFocused();
	await choosePokemonEditorSection(page, 'nickname');

	await editor.getByRole('button', { name: 'Legality' }).click();
	const report = page.getByRole('dialog', { name: 'Legality Check' });
	await expect(report).toBeVisible({ timeout: 15000 });
	await expect(editor).toBeHidden();
	const closeReport = report.getByRole('button', { name: 'Close report' });
	await expect(closeReport).toBeFocused();
	await closeReport.click();
	await expect(editor).toBeVisible();
	await expect(editor.locator('#pokemon-editor-nickname')).toHaveValue('STAGED');
	await expect(editor.getByRole('button', { name: 'Legality' })).toBeFocused();

	await page.setViewportSize({ width: 360, height: 640 });
	await setSafeArea(page, { top: 24, right: 0, bottom: 72, left: 0 });
	await expect(page.locator('.editor-rail')).toHaveCSS('overflow-x', 'auto');
	const headerBounds = await editor.evaluate((dialog) => {
		const editorElement = dialog.querySelector<HTMLElement>('.pokemon-editor')!;
		const identity = dialog.querySelector<HTMLElement>('.editor-identity')!;
		const close = dialog.querySelector<HTMLElement>('#pokemon-editor-close')!;
		return {
			editorClientWidth: editorElement.clientWidth,
			editorScrollWidth: editorElement.scrollWidth,
			identityRight: identity.getBoundingClientRect().right,
			closeLeft: close.getBoundingClientRect().left,
			textRights: Array.from(
				identity.querySelectorAll<HTMLElement>('p, h2, .identity-line span, .identity-line strong'),
				(element) => element.getBoundingClientRect().right
			)
		};
	});
	expect(headerBounds.editorScrollWidth).toBeLessThanOrEqual(headerBounds.editorClientWidth);
	expect(headerBounds.identityRight).toBeLessThan(headerBounds.closeLeft);
	for (const right of headerBounds.textRights) expect(right).toBeLessThan(headerBounds.closeLeft);
	await pressController(page, 'PageDown');
	await expect(page.locator('#pokemon-editor-section-nature')).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(page.locator('#pokemon-editor-content-nature')).toBeFocused();

	await pressController(page, 'Escape');
	await expect(editor.getByRole('heading', { name: 'Discard staged edits?' })).toBeVisible();
	await expect(page.locator('#pokemon-editor-keep-editing')).toBeFocused();
	await pressController(page, 'Escape');
	await expect(page.locator('#pokemon-editor-content-nature')).toBeFocused();
	await page.locator('.takeover-backdrop').click({ position: { x: 8, y: 8 } });
	await expect(editor.getByRole('heading', { name: 'Discard staged edits?' })).toBeVisible();
	await editor.getByRole('button', { name: 'Keep editing' }).click();
	await expect(page.locator('#pokemon-editor-content-nature')).toBeFocused();

	await page.setViewportSize({ width: 920, height: 720 });
	await setSafeArea(page, { top: 10, right: 10, bottom: 10, left: 10 });
	await expect(page.locator('.takeover-frame')).toHaveCSS('width', '760px');
	await expect(page.locator('.takeover-frame')).toHaveCSS('height', '560px');
	await editor.getByRole('button', { name: 'Close Pokemon Editor' }).click();
	await editor.getByRole('button', { name: 'Discard edits' }).click();
	await expect(editor).toBeHidden();
	await expect(page.locator('#slot-action-0')).toBeFocused();
});

test('Pokemon Editor identifies the invalid staged control before Apply', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await choosePokemonEditorSection(page, 'stats');
	const hpIv = editor.locator('#pokemon-editor-hp-iv');
	const atkIv = editor.locator('#pokemon-editor-atk-iv');
	const backupsBefore = await backupCount(page);
	const originalHpIv = Number(await hpIv.inputValue());
	await fillEditorInput(hpIv, String(originalHpIv === 31 ? 30 : originalHpIv + 1));
	await fillEditorInput(atkIv, '99');
	await expect(hpIv).not.toHaveAttribute('aria-invalid', 'true');
	await expect(atkIv).toHaveAttribute('aria-invalid', 'true');
	await expect(editor.locator('#pokemon-editor-status')).toContainText('IV / EV, ATK IV:');
	const apply = editor.getByRole('button', { name: 'Apply edits' });
	await expect(apply).toBeDisabled();
	await expect(apply).toHaveAttribute('title', /IV \/ EV, ATK IV:/);
	expect(await backupCount(page)).toBe(backupsBefore);
});

test('Pokemon Editor exposes Move Set, IV, and EV projection sections', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await expect(page.locator('#box-0-slot-0')).toHaveAttribute('aria-selected', 'true');
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();

	await page.getByRole('button', { name: 'Edit' }).click();
	const editor = page.getByRole('dialog', { name: 'ARON' });
	await expect(editor).toBeVisible();
	await expect(editor).toContainText('Move Set');
	await expect(editor).toContainText('Current Moves');
	await expect(editor).toContainText('IV / EV');
	await expect(editor).toContainText('Stats');
	await expect(editor.locator('#pokemon-editor-status')).toBeEmpty();
	await expect(editor.getByRole('button', { name: 'Apply edits' })).toBeDisabled();
	await choosePokemonEditorSection(page, 'move-set');
	await editor.getByRole('combobox', { name: 'Move 1' }).click();
	await expect(editor.getByRole('searchbox', { name: 'Search moves for Move 1' })).toBeVisible();
	await expect(
		page.locator('#pokemon-editor-move-0-list [data-combobox-option]').first()
	).toBeVisible();
});

test('Pokemon Editor applies nickname changes and refreshes Slot labels', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await expect(editor).toBeVisible();
	await choosePokemonEditorSection(page, 'nickname');

	const nickname = editor.locator('#pokemon-editor-nickname');
	await fillEditorInput(nickname, 'RO');
	await nickname.press('x');
	await nickname.press('y');
	await expect(nickname).toHaveValue('ROxy');
	await pressController(page, 'x');
	await expect(nickname).toHaveValue('ROxy');
	await fillEditorInput(nickname, 'RON');
	await nickname.press('Backspace');
	await expect(page.getByRole('dialog', { name: 'ARON' })).toBeVisible();
	await expect(nickname).toHaveValue('RO');
	await fillEditorInput(nickname, 'RON');
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');

	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(page.locator('#box-0-slot-0')).toContainText('RON', { timeout: 15000 });
	const updatedEditor = page.getByRole('dialog', { name: 'RON' });
	await expect(updatedEditor).toBeVisible();
	await expect(updatedEditor).toContainText('Pokemon nickname updated.');
	await expect(updatedEditor.getByRole('button', { name: 'Apply edits' })).toBeDisabled();
	const updatedNickname = updatedEditor.locator('#pokemon-editor-nickname');
	await fillEditorInput(updatedNickname, 'RONA');
	await expect(updatedEditor.locator('#pokemon-editor-status')).toBeEmpty();
	await expect(updatedEditor).not.toContainText('Pokemon nickname updated.');
});

test('Pokemon Editor previews and applies a Species and Form change', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await expect(page.locator('#box-0-slot-0')).toHaveAttribute('aria-selected', 'true');
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await page.getByRole('button', { name: 'Edit' }).click();

	const editor = page.getByRole('dialog', { name: 'ARON' });
	const species = editor.locator('#pokemon-editor-species');
	await expect(species).toBeEnabled({ timeout: 15000 });
	await chooseComboboxOption(species, 'Lairon');
	await expect(editor).toContainText('Lairon · Default', { timeout: 15000 });
	await expect(editor).toContainText('Sprite Identity');
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');

	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(page.locator('#box-0-slot-0')).toContainText('LAIRON', { timeout: 15000 });
	const updatedEditor = page.getByRole('dialog', { name: 'LAIRON' });
	await expect(updatedEditor).toContainText('Pokemon edits applied.');
	await expect(updatedEditor).toContainText('Species #0305');
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
	await expect(page.locator('#pokemon-editor-close')).toBeFocused();
});

test('Pokemon Editor applies Original Trainer name changes and returns focus', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await choosePokemonEditorSection(page, 'original-trainer');
	const trainerName = editor.locator('#pokemon-editor-original-trainer-name');
	await expect(editor).toContainText('Original Trainer');
	await fillEditorInput(trainerName, 'RAJAN');
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');

	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(trainerName).toHaveValue('RAJAN', { timeout: 15000 });
	await expect(editor).toContainText('Pokemon edits applied.');
	await expect(page.locator('#pokemon-editor-close')).toBeFocused();
});

test('Pokemon Editor changes Held Item and returns focus to the command stack', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await choosePokemonEditorSection(page, 'held-item');
	const heldItem = page.locator('#pokemon-editor-held-item');
	await expect(editor).toContainText('Held Item');
	await expect(heldItem).toBeEnabled();
	await expect(editor.locator('#pokemon-editor-species')).toBeEnabled({ timeout: 15000 });
	const originalItem = await comboboxValue(heldItem);

	await heldItem.focus();
	await pressController(page, 'Enter');
	await expect(editor.locator('[data-combobox-option] img').first()).toHaveAttribute(
		'src',
		/^\/sprites\/items\//
	);
	await expect(editor.locator('[data-combobox-option] img').first()).toHaveAttribute('alt', '');
	await expect(editor.locator('.pokemon-editor')).toHaveAttribute(
		'data-editor-entered-field',
		'pokemon-editor-held-item'
	);
	await pressController(page, 'ArrowDown');
	await pressController(page, 'ArrowDown');
	const selectedSpriteSrc = await editor
		.locator('[data-combobox-option].active img')
		.getAttribute('src');
	expect(selectedSpriteSrc).toMatch(/^\/sprites\/items\//);
	await pressController(page, 'Enter');
	await expect(heldItem).not.toHaveAttribute('data-combobox-value', originalItem);
	const changedItem = await comboboxValue(heldItem);
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');

	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect(heldItem).toHaveAttribute('data-combobox-value', changedItem);
	await expect(heldItem.locator('img')).toHaveAttribute('src', selectedSpriteSrc!);
	await expect(page.locator('#pokemon-editor-close')).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(editor).toBeHidden();
	await expect(page.locator('#slot-action-0')).toBeFocused();
	await expect(
		page.getByTestId('active-slot-detail-rail').locator('.item-value img')
	).toHaveAttribute('src', selectedSpriteSrc!);
});

test('Pokemon Editor changes Ability and returns focus to the command stack', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await choosePokemonEditorSection(page, 'ability');
	const ability = page.locator('#pokemon-editor-ability');
	await expect(editor).toContainText('Ability');
	await expect(ability).toBeEnabled();
	await expect(editor.locator('#pokemon-editor-species')).toBeEnabled({ timeout: 15000 });
	const originalAbility = await comboboxValue(ability);

	await ability.focus();
	await pressController(page, 'Enter');
	await expect(editor.locator('.pokemon-editor')).toHaveAttribute(
		'data-editor-entered-field',
		'pokemon-editor-ability'
	);
	await expect(editor.locator('[data-combobox-option]:focus')).toHaveCount(1);
	await pressController(page, 'ArrowDown');
	await pressController(page, 'Enter');
	await expect(ability).not.toHaveAttribute('data-combobox-value', originalAbility);
	const changedAbility = await comboboxValue(ability);
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');

	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect(ability).toHaveAttribute('data-combobox-value', changedAbility);
	await expect(page.locator('#pokemon-editor-close')).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(editor).toBeHidden();
	await expect(page.locator('#slot-action-0')).toBeFocused();
});

test('Pokemon Editor applies Met Data and returns focus to Edit', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('Enter');

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await choosePokemonEditorSection(page, 'met-data');
	const ball = editor.locator('#pokemon-editor-ball');
	await expect(ball).toBeVisible();
	const nextBall = await chooseAnotherComboboxOption(ball);
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');
	await editor.getByRole('button', { name: 'Apply edits' }).click();

	const updatedEditor = page.getByRole('dialog', { name: 'ARON' });
	await expect(updatedEditor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect(updatedEditor.locator('#pokemon-editor-ball')).toHaveAttribute(
		'data-combobox-value',
		nextBall
	);
	await updatedEditor.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(updatedEditor).toBeHidden();
	await expect(page.locator('#slot-action-0')).toBeFocused();
});

test('Legality Check opens an engine report from an occupied Slot and dismisses cleanly', async ({
	page
}) => {
	await page.setViewportSize({ width: 640, height: 360 });
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const fileName = 'pokemon-platinum-eu.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);
	await page.locator('#box-2-slot-18').focus();
	await page.keyboard.press('Enter');
	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	const legalityCommand = slotActions.getByRole('button', { name: 'Legality Check' });
	await legalityCommand.focus();
	await expect(legalityCommand).toBeFocused();
	await legalityCommand.click();

	const report = page.getByRole('dialog', { name: 'Legality Check' });
	await expect(report).toBeVisible({ timeout: 15000 });
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await expect(page.locator('.boxes-route')).toHaveAttribute('inert', '');
	await expect(report.locator('.report-scroll')).toHaveCSS('overflow-y', 'auto');
	await expect(report).toContainText('MEW');
	await expect(report).toContainText('This Pokemon has legality issues.');
	await expect(report).not.toContainText(/PKHeX|Engine/);
	const reportRows = async (label: string) =>
		report
			.getByLabel(label)
			.getByRole('listitem')
			.evaluateAll((items) =>
				items.map((item) => {
					const identifier = item.querySelector(':scope > span')?.textContent ?? '';
					const message = item.querySelector(':scope > p')?.textContent ?? '';
					return `${identifier} ${message}`.replace(/\s+/g, ' ').trim();
				})
			);
	const warningRows = await reportRows('Warnings');
	const messageRows = await reportRows('Messages');
	expect(messageRows.filter((message) => warningRows.includes(message))).toEqual([]);
	await expect(page.getByText('Dirty Workspace')).toHaveCount(0);
	const proposals = report.locator('[data-legality-proposed-fixes]');
	await expect(proposals.first()).toBeVisible();
	await expect(proposals.first()).toContainText(/Move [1-4]:/);
	await expect.poll(() => proposals.locator('p').count()).toBeGreaterThan(1);
	const applyAll = report.getByRole('button', { name: 'Apply all Fixes' });
	await expect(applyAll).toHaveCount(1);
	await expect(report.getByRole('button', { name: 'Quick Fix', exact: true })).toHaveCount(0);
	await expect(report.getByLabel('Quick Fix preview')).toHaveCount(0);
	await expect(page.locator('#box-2-slot-18')).toContainText('MEW');
	expect(await backupCount(page)).toBe(backupsBefore);
	await expect(report.getByRole('button', { name: 'Close report' })).toBeFocused();
	const scrollport = report.locator('.report-scroll');
	await expect
		.poll(() => scrollport.evaluate((node) => node.scrollHeight > node.clientHeight))
		.toBe(true);
	const lastProposal = proposals.last().locator('p').last();
	let reachedLastProposal = false;
	for (let step = 0; step < 20; step += 1) {
		const atBottom = await scrollport.evaluate(
			(node) => node.scrollTop + node.clientHeight >= node.scrollHeight - 1
		);
		if (atBottom) break;
		await page.keyboard.press('ArrowDown');
		reachedLastProposal ||= await lastProposal.evaluate((node) => {
			const bounds = node.getBoundingClientRect();
			const scrollBounds = node.closest('.report-scroll')?.getBoundingClientRect();
			return Boolean(
				scrollBounds && bounds.top < scrollBounds.bottom && bounds.bottom > scrollBounds.top
			);
		});
	}
	expect(reachedLastProposal).toBe(true);
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
	const pinReportBottom = async () => {
		await scrollport.evaluate((node) => {
			node.scrollTop = node.scrollHeight - node.clientHeight - 0.5;
		});
		await expect
			.poll(() =>
				scrollport.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop)
			)
			.toBeLessThanOrEqual(1);
	};
	const enabledReportControls = report.locator('[data-legality-report-control]:not(:disabled)');
	const individualFixes = report.locator(
		'button.apply-fix[data-legality-report-control]:not(:disabled)'
	);
	const enabledControlCount = await enabledReportControls.count();
	expect(await individualFixes.count()).toBeGreaterThan(0);
	expect(enabledControlCount).toBeGreaterThan(2);
	await expect(enabledReportControls.first()).toHaveAttribute('id', 'legality-report-close');
	await pinReportBottom();
	await page.keyboard.press('ArrowDown');
	await expect(individualFixes.first()).toBeFocused();
	for (let index = 2; index < enabledControlCount; index += 1) {
		await pinReportBottom();
		await page.keyboard.press('ArrowDown');
		await expect(enabledReportControls.nth(index)).toBeFocused();
	}
	await expect(applyAll).toBeFocused();
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);

	await page.keyboard.press('Escape');
	await expect(report).toBeHidden();
	await expect(slotActions).toBeVisible();
	await expect(legalityCommand).toBeFocused();

	await legalityCommand.click();
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toBeVisible({
		timeout: 15000
	});
	await report.locator('#legality-quick-fix-apply').click();
	await expect(report).toBeVisible({ timeout: 15000 });
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toHaveCount(0);
	await expect(report.locator('#legality-report-close')).toBeFocused();
	await report.getByRole('button', { name: 'Close report' }).click();
	await expect(report).toBeHidden();
	await expect(slotActions).toBeVisible();
	await expect(legalityCommand).toBeFocused();
	await expect(page.locator('#box-2-slot-18')).toContainText('MEW');
	expect(await backupCount(page)).toBe(backupsBefore + 1);
});

test('Back cancels Carry and guards a dirty Pokemon Editor before it leaves Boxes', async ({
	page
}) => {
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const slot = page.locator('#box-2-slot-18');
	await expect(slot).toContainText('MEW');
	for (const destination of ['Saves', 'Boxes']) {
		await page.getByRole('button', { name: 'Open Main Menu' }).click();
		await page
			.getByRole('dialog', { name: 'Main Menu' })
			.getByRole('button', { name: new RegExp(`^${destination}`) })
			.click();
	}
	await expect(slot).toContainText('MEW');

	await slot.focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Move', exact: true })
		.click();
	await expect(page.locator('.carry-at-focus')).toHaveCount(1);
	await page.goBack();
	await expect(page.locator('.carry-at-focus')).toHaveCount(0);
	await expect(page).toHaveURL(/\/boxes$/);

	await slot.focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Edit' })
		.click();
	const editor = page.getByRole('dialog', { name: 'MEW' });
	const apply = editor.getByRole('button', { name: 'Apply edits' });
	await applyMoveSetQuickFixToEditorDraft(page, editor);
	await pressController(page, 'Escape');
	await expect(editor.getByRole('heading', { name: 'Discard staged edits?' })).toBeVisible();
	await editor.getByRole('button', { name: 'Keep editing' }).click();
	await expect(apply).toBeEnabled();
	await pressController(page, 'Escape');
	await editor.getByRole('button', { name: 'Discard edits' }).click();
	await expect(editor).toBeHidden();
	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(slotActions).toBeVisible();
	await pressController(page, 'Escape');
	await expect(slotActions).toBeHidden();
	await expect(page).toHaveURL(/\/boxes$/);
	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/$/);
});

test('Pokemon Editor keeps a Quick Fix private until Apply and guards discard', async ({
	page
}) => {
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const fileName = 'pokemon-platinum-eu.sav';
	const backupsBefore = await backupCount(page);
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	expect(workspaceBefore).not.toBeNull();
	const slot = page.locator('#box-2-slot-18');
	await expect(slot).toContainText('MEW');
	await slot.focus();
	await page.keyboard.press('Enter');
	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	await slotActions.getByRole('button', { name: 'Edit' }).click();

	let editor = page.getByRole('dialog', { name: 'MEW' });
	const apply = editor.getByRole('button', { name: 'Apply edits' });
	await expect(apply).toBeDisabled();
	await applyMoveSetQuickFixToEditorDraft(page, editor);
	await expect(apply).toBeEnabled();
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
	await expect(slot).toContainText('MEW');

	await editor.getByRole('button', { name: 'Close Pokemon Editor' }).click();
	await expect(editor.getByRole('heading', { name: 'Discard staged edits?' })).toBeVisible();
	await editor.getByRole('button', { name: 'Discard edits' }).click();
	await expect(editor).toBeHidden();
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
	await expect(slot).toContainText('MEW');

	await slotActions.getByRole('button', { name: 'Edit' }).click();
	editor = page.getByRole('dialog', { name: 'MEW' });
	await applyMoveSetQuickFixToEditorDraft(page, editor);
	const finalApply = editor.getByRole('button', { name: 'Apply edits' });
	await expect(finalApply).toBeEnabled();
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);

	await finalApply.click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect(finalApply).toBeDisabled();
	await expect.poll(() => workspaceBytesHashForFile(page, fileName)).not.toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore + 1);
});

test('Pokemon Editor reports and fixes a staged illegal Move Set before Apply', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const fileName = 'emerald-011020251345.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);
	const slot = page.locator('#box-0-slot-0');

	await slot.focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Edit' }).click();
	const editor = page.getByRole('dialog', { name: 'ARON' });
	await choosePokemonEditorSection(page, 'move-set');
	const duplicateMove = await editor
		.getByRole('combobox', { name: 'Move 2' })
		.locator('span')
		.innerText();
	await editor.getByRole('combobox', { name: 'Move 1' }).click();
	await editor.getByRole('searchbox', { name: 'Search moves for Move 1' }).fill(duplicateMove);
	await editor.getByRole('option', { name: new RegExp(`^${duplicateMove}`) }).click();
	await choosePokemonEditorSection(page, 'nickname');
	await fillEditorInput(editor.locator('#pokemon-editor-nickname'), 'IRON');
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('2 staged');
	await editor.getByRole('button', { name: 'Legality' }).click();

	const report = page.getByRole('dialog', { name: 'Legality Check' });
	await expect(report.locator('.report-scroll')).toContainText('Move 1: Duplicate Move.', {
		timeout: 15000
	});
	await expect(report.locator('[data-legality-proposed-fixes]').first()).toBeVisible();
	const applyMoveSet = report.getByRole('button', { name: 'Apply Move Set Fix' });
	const applyAll = report.getByRole('button', { name: 'Apply all Fixes' });
	await expect(applyMoveSet).toHaveCount(1);
	await expect(applyAll).toHaveCount(1);
	await holdWorkspaceResponses(page, 1, 'applyPokemonAction');
	await applyMoveSet.click();
	await waitForHeldWorkspaceResponses(page);
	await expect(applyMoveSet).toBeDisabled();
	await expect(applyAll).toBeDisabled();
	await releaseWorkspaceResponses(page);
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toHaveCount(0, {
		timeout: 15000
	});
	await report.getByRole('button', { name: 'Close report' }).click();

	const updatedEditor = page.getByRole('dialog', { name: 'IRON' });
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
	await updatedEditor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(updatedEditor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect.poll(() => workspaceBytesHashForFile(page, fileName)).not.toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore + 1);
});

test('Pokemon Editor Quick Fix cannot publish a rejected staged Met Data edit', async ({
	page
}) => {
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const fileName = 'pokemon-platinum-eu.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);
	const slot = page.locator('#box-2-slot-18');

	await slot.focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Edit' }).click();
	const editor = page.getByRole('dialog', { name: 'MEW' });
	await choosePokemonEditorSection(page, 'met-data');
	await fillEditorInput(editor.locator('#pokemon-editor-met-level'), '100');
	await editor.getByRole('button', { name: 'Legality' }).click();

	const report = page.getByRole('dialog', { name: 'Legality Check' });
	await expect(report).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
	await expect(report.locator('.report-scroll')).toContainText('Invalid');
	await expect(report.locator('[data-legality-proposed-fixes]').first()).toBeVisible();
	await report.locator('#legality-quick-fix-apply').click();
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toHaveCount(0, {
		timeout: 15000
	});
	await report.getByRole('button', { name: 'Close report' }).click();

	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor.locator('#pokemon-editor-status')).toContainText('Met Data edit', {
		timeout: 15000
	});
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
	await expect(slot).toContainText('MEW');
});

test('Pokemon Editor holds Close while Apply is still writing', async ({ page }) => {
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const editor = await stageHpIvEdit(page, page.locator('#box-2-slot-13'));
	await holdWorkspaceResponses(page, 1, 'applyPokemonEditOperation');
	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await waitForHeldWorkspaceResponses(page);

	await pressController(page, 'Escape');
	await page.locator('.takeover-backdrop').click({ position: { x: 8, y: 8 } });
	await expect(page.getByRole('heading', { name: 'Discard staged edits?' })).toHaveCount(0);
	await expect(editor.getByRole('button', { name: 'Close Pokemon Editor' })).toBeDisabled();
	await expect(editor.locator('#pokemon-editor-close-footer')).toBeDisabled();

	await releaseWorkspaceResponse(page, 'applyPokemonEditOperation');
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await editor.getByRole('button', { name: 'Close Pokemon Editor' }).click();
	await expect(editor).toBeHidden();
});

async function stageHpIvEdit(page: Page, slot: Locator) {
	await slot.focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Edit' })
		.click();
	const editor = page.getByRole('dialog').filter({ has: page.locator('#pokemon-editor-apply') });
	await expect(editor).toBeVisible({ timeout: 15000 });
	await choosePokemonEditorSection(page, 'stats');
	const hpIv = editor.locator('#pokemon-editor-hp-iv');
	const original = Number(await hpIv.inputValue());
	await fillEditorInput(hpIv, String(original === 31 ? 30 : original + 1));
	return editor;
}

async function reviewAutoLegal(report: Locator) {
	await report.getByRole('button', { name: 'Auto Legal' }).click();
	const changes = report.locator('[data-auto-legal-changes]');
	await expect(changes).toBeVisible({ timeout: 15000 });
	await expect(report.getByRole('heading', { name: 'Auto Legal' })).toBeVisible();
	await expect(changes).toContainText('PID');
	await expect(changes).toContainText('IVs');
	await expect(changes).not.toContainText('Original Trainer');
	await expect(report.locator('#auto-legal-apply')).toBeFocused();
}

test('Auto Legal repairs a staged edit only in the Pokemon Editor draft until Editor Apply', async ({
	page
}) => {
	await page.setViewportSize({ width: 640, height: 360 });
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const fileName = 'pokemon-platinum-eu.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);
	const editor = await stageHpIvEdit(page, page.locator('#box-2-slot-13'));
	await editor.getByRole('button', { name: 'Legality' }).click();

	const report = page.getByRole('dialog', { name: /Legality Check|Auto Legal/ });
	await expect(report).toContainText('This Pokemon has legality issues.', { timeout: 15000 });
	await reviewAutoLegal(report);
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await report.locator('#auto-legal-apply').click();
	await expect(report).toContainText('This Pokemon is legal.', { timeout: 15000 });
	await expect(report.getByRole('button', { name: 'Auto Legal' })).toHaveCount(0);
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);

	await report.getByRole('button', { name: 'Close report' }).click();
	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect.poll(() => workspaceBytesHashForFile(page, fileName)).not.toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore + 1);
});

test('Auto Legal previews, cancels and applies one candidate to a Save File Slot with a Backup', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const fileName = 'pokemon-platinum-eu.sav';
	const editor = await stageHpIvEdit(page, page.locator('#box-2-slot-13'));
	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await editor.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(editor).toBeHidden();
	const illegal = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);

	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	await slotActions.getByRole('button', { name: 'Legality Check' }).click();
	const report = page.getByRole('dialog', { name: /Legality Check|Auto Legal/ });
	await expect(report.getByRole('button', { name: 'Auto Legal' })).toBeVisible({ timeout: 15000 });

	await holdWorkspaceResponses(page, 1, 'previewAutoLegal');
	await report.getByRole('button', { name: 'Auto Legal' }).click();
	await waitForHeldWorkspaceResponses(page);
	await expect(report.locator('#auto-legal-back')).toHaveText('Cancel');
	await expect(report.locator('#auto-legal-apply')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(report.getByRole('button', { name: 'Auto Legal' })).toBeFocused();
	await releaseWorkspaceResponses(page);
	await expect(report.locator('[data-auto-legal-review]')).toHaveCount(0);
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(illegal);
	expect(await backupCount(page)).toBe(backupsBefore);

	await reviewAutoLegal(report);
	const applyBox = await report.locator('#auto-legal-apply').boundingBox();
	expect(applyBox && applyBox.y + applyBox.height).toBeLessThanOrEqual(640);
	await report.locator('#auto-legal-back').click();
	await expect(report).toContainText('This Pokemon has legality issues.');
	expect(await backupCount(page)).toBe(backupsBefore);

	await reviewAutoLegal(report);
	await report.locator('#auto-legal-apply').click();
	await expect(report).toContainText('This Pokemon is legal.', { timeout: 15000 });
	await expect.poll(() => workspaceBytesHashForFile(page, fileName)).not.toBe(illegal);
	// The staged edit already made this Workspace's automatic Backup.
	expect(backupsBefore).toBeGreaterThan(0);
	expect(await backupCount(page)).toBe(backupsBefore);
});

test('Auto Legal leaves an unrepairable Pokemon unchanged and lists the remaining findings', async ({
	page
}) => {
	await openEmptySaves(page);
	await importPlatinumThroughSaves(page);
	const fileName = 'pokemon-platinum-eu.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);
	await page.locator('#box-2-slot-18').focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Legality Check' })
		.click();
	const report = page.getByRole('dialog', { name: /Legality Check|Auto Legal/ });
	await report.getByRole('button', { name: 'Auto Legal' }).click({ timeout: 15000 });
	await expect(report).toContainText('Not repaired', { timeout: 15000 });
	await expect(report).toContainText('Nothing changes.');
	await expect(report.getByLabel('Remaining findings')).toContainText('Encounter');
	await expect(report.locator('#auto-legal-apply')).toHaveCount(0);
	await expect(report.locator('#auto-legal-back')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(report.getByRole('button', { name: 'Apply all Fixes' })).toBeVisible();
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
});

test('Boxes navigation clamps at workspace edges while Main Menu owns destinations', async ({
	page
}) => {
	await openEmptySaves(page);
	await page.locator('#box-0-slot-24').focus();
	await page.keyboard.press('ArrowDown');
	await expect(page.locator('#box-0-slot-24')).toBeFocused();

	await page.setViewportSize({ width: 420, height: 860 });
	await page.locator('#box-0-slot-0').focus();
	await page.keyboard.press('ArrowUp');
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
	await expect(page.locator('.section-pills')).toBeHidden();
	await expect(page.locator('.top-bar, .mobile-tabbar')).toHaveCount(0);
	await page.keyboard.press('Control+Shift+k');
	await expect(page.getByRole('dialog', { name: 'Main Menu' })).toBeVisible();
});

test('controller moves actual focus through Slot Menu commands', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await pressController(page, 'Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(page.locator('#slot-action-0')).toBeFocused();
	await pressController(page, 'ArrowDown');
	await expect(page.locator('#slot-action-1')).toBeFocused();
	await pressController(page, 'ArrowDown');
	await expect(page.locator('#slot-action-2')).toBeFocused();
	await pressController(page, 'ArrowUp');
	await expect(page.locator('#slot-action-1')).toBeFocused();
});

test('controller input follows the keyboard navigation path', async ({ page }) => {
	await openEmptySaves(page);
	await page.locator('#box-grid').focus();

	await pressController(page, 'ArrowRight');
	await expectControllerSlot(page, 'box-0-slot-1');

	await pressController(page, 'Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(page.locator('.boxes-route')).toHaveAttribute('inert', '');
	await pressController(page, 'x');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(page.getByRole('dialog', { name: 'Box Menu' })).toBeHidden();

	await pressController(page, 'ArrowDown');
	await expect(page.locator('#slot-action-0')).toBeFocused();
	await expect(page.locator('#slot-action-0')).toHaveClass(/controller-focused/);
	await expect(page.locator('#slot-action-0')).toHaveCSS('outline-style', 'solid');

	await pressController(page, 'Escape');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();
	await expect(page.locator('.boxes-route')).not.toHaveAttribute('inert', '');
	await expectControllerSlot(page, 'box-0-slot-1');

	await pressController(page, 'x');
	await expect(page.getByRole('dialog', { name: 'Box Menu' })).toBeVisible();
	await expect(page.locator('.boxes-route')).toHaveAttribute('inert', '');
	await expect(page.locator('#box-menu-command-0')).toBeFocused();
	await expect
		.poll(() =>
			page
				.locator('#box-menu-command-0')
				.evaluate((control) => getComputedStyle(control).outlineStyle)
		)
		.toBe('solid');
	await pressController(page, 'Escape');
	await expect(page.locator('.boxes-route')).not.toHaveAttribute('inert', '');
	await expectControllerSlot(page, 'box-0-slot-1');
});

test('exports the displayed Save File through the edit coordinator boundary', async ({ page }) => {
	await importEmeraldThroughSaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	const download = page.waitForEvent('download');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Export', exact: true })
		.click();

	expect((await download).suggestedFilename()).toBe('emerald-011020251345.pksx.sav');
	await expect(page.locator('.toast-success')).toContainText(
		'Export ready for emerald-011020251345.sav.'
	);
});

test('controller focus framework covers every interactive surface', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await openEmptySaves(page);
	await page.locator('#box-grid').focus();
	await pressController(page, 'ArrowRight');
	await expect(page.locator('html')).toHaveAttribute('data-input-modality', 'controller');

	await pressController(page, 'Enter');
	const slotActions = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(slotActions).toBeVisible();
	await expectControllerHighlights(page, slotActions);
	await pressController(page, 'Escape');

	await pressController(page, 'x');
	const boxMenu = page.getByRole('dialog', { name: 'Box Menu' });
	await expect(boxMenu).toBeVisible();
	await expectControllerHighlights(page, boxMenu);
	await boxMenu.getByRole('button', { name: 'Switch', exact: true }).click();
	const sourcePicker = page.getByRole('dialog', { name: 'Switch collection' });
	await expect(sourcePicker).toBeVisible();
	await expectControllerHighlights(page, sourcePicker);
	await pressController(page, 'Escape');

	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await pressController(page, 'Enter');
	await pressController(page, 'Enter');
	const editor = page.getByRole('dialog', { name: 'ARON' });
	await expect(editor).toBeVisible();
	await expect(editor.locator('#pokemon-editor-species')).toBeEnabled({ timeout: 15000 });
	await expectControllerHighlights(page, editor);
	await pressController(page, 'Escape');
	await pressController(page, 'Escape');

	await chooseMainMenu(page, 'Trainer');
	await expect(page).toHaveURL(/\/trainer$/);
	const trainerRoot = page.locator('[data-destination-root="trainer"]');
	await expect(trainerRoot).toHaveAttribute('data-initial-state', 'ready');
	await pressController(page, 'ArrowDown');
	await expect(trainerRoot.locator(':focus')).toHaveCount(1);
	await expectControllerHighlights(page, trainerRoot);
	const money = page.getByRole('spinbutton', { name: 'Money' });
	await money.focus();
	await pressController(page, 'ArrowRight');
	await expect(page.getByRole('button', { name: 'Increase Money' })).toBeFocused();
	await expect(page.getByRole('button', { name: 'Increase Money' })).toHaveCSS(
		'outline-style',
		'solid'
	);
	await chooseMainMenu(page, 'Bag');
	await expect(page).toHaveURL(/\/bag$/);
	const bagRoot = page.locator('[data-destination-root="bag"]');
	await expect(bagRoot).toHaveAttribute('data-initial-state', 'ready');
	await pressController(page, 'ArrowDown');
	await expectControllerHighlights(page, bagRoot);

	await chooseMainMenu(page, 'Saves');
	await expect(page).toHaveURL(/\/$/);
	await pressController(page, 'ArrowDown');
	await expectControllerHighlights(page, page.locator('.saves-route'));
	await page
		.locator('.save-card.active')
		.getByRole('button', { name: /Open Save File Menu/ })
		.click();
	const saveFileMenu = page.getByRole('dialog', { name: 'Save File Menu' });
	await saveFileMenu.getByRole('button', { name: 'Delete from Saves' }).click();
	const confirmDialog = page.getByRole('dialog', { name: /^Delete .+\?$/ });
	await expect(confirmDialog).toBeVisible();
	await pressController(page, 'ArrowRight');
	await expectControllerHighlights(page, confirmDialog);
});

test('controller shoulders cycle Party and Boxes while collection focus is retained', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.locator('#box-0-slot-7').focus();
	await pressController(page, 'PageUp');
	await expect(page.locator('#party-slot-4')).toBeFocused();
	await pressController(page, 'PageDown');
	await expect(page.locator('#box-0-slot-7')).toBeFocused();
	await page.locator('#box-0-slot-0').focus();

	await pressController(page, 'PageDown');
	await expect(page.getByRole('heading', { name: 'Box 02' })).toBeVisible();
	await pressController(page, 'PageUp');
	await expect(page.getByRole('heading', { name: 'Box 01' })).toBeVisible();

	await pressController(page, 'PageUp');
	await expect(page.getByRole('heading', { name: 'Party' })).toBeVisible();
	await expect(page.locator('#party-slot-0')).toBeFocused();
	await pressController(page, 'ArrowUp');
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
	await pressController(page, 'ArrowUp');
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
	await pressController(page, 'PageDown');
	await expect(page.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expect(page.locator('#collection-control-pane-primary')).toBeFocused();
	await pressController(page, 'ArrowDown');
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await pressController(page, 'PageUp');
	await expect(page.locator('#party-slot-0')).toBeFocused();
	await pressController(page, 'Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await pressController(page, 'Enter');
	await expect(page.locator('.pokemon-editor')).toBeVisible();
	await pressController(page, 'Escape');
	await expect(page.locator('.pokemon-editor')).toBeHidden();
	await pressController(page, 'Escape');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();
	await expect(page.locator('#party-slot-0')).toBeFocused();
});

test('Box Pane owns the viewport budget at floors, target, and large thresholds', async ({
	page
}) => {
	await openEmptySaves(page);

	await page.setViewportSize({ width: 640, height: 360 });
	await setSafeArea(page, { top: 12, right: 12, bottom: 12, left: 12 });
	let metrics = await boxLayoutMetrics(page);
	expect(metrics.route).toMatchObject({ width: 616, height: 336 });
	expect(metrics.slotCount).toBe(30);
	expect(metrics.slotWidth).toBeGreaterThanOrEqual(57);
	expect(metrics.slotWidth).toBeLessThanOrEqual(60);
	expect(metrics.slotHeight).toBe(metrics.slotWidth);
	expect(metrics.lastSlotRight).toBeLessThanOrEqual(metrics.grid.right + 0.5);
	expect(metrics.lastSlotBottom).toBeLessThanOrEqual(metrics.grid.bottom + 0.5);
	expect(metrics.control.height).toBeGreaterThan(0);
	expect(metrics.rail.right).toBeLessThanOrEqual(metrics.route.right);
	expect(metrics.title.top).toBeGreaterThanOrEqual(metrics.header.top);
	expect(metrics.occupancy.bottom).toBeLessThanOrEqual(metrics.header.bottom);
	expect(metrics.header.bottom).toBeLessThanOrEqual(metrics.grid.top);
	await expect(page.locator('#box-0-slot-0 .slot-number')).toHaveCSS('display', 'block');
	await expect(page.locator('#box-0-slot-0 .slot-label')).toHaveCSS('display', 'none');
	expect(await shellExtents(page)).toMatchObject({
		bodyHeight: 360,
		bodyWidth: 640,
		htmlHeight: 360,
		htmlWidth: 640,
		shellHeight: 360,
		shellWidth: 640
	});

	await page.setViewportSize({ width: 360, height: 640 });
	await setSafeArea(page, { top: 24, right: 0, bottom: 72, left: 0 });
	metrics = await boxLayoutMetrics(page);
	expect(metrics.pane.bottom).toBeLessThanOrEqual(metrics.rail.top);
	expect(metrics.route.scrollHeight).toBe(metrics.route.clientHeight);
	expect(metrics.route.scrollWidth).toBe(metrics.route.clientWidth);
	expect(metrics.grid.overflowY).toBe('auto');
	expect(metrics.rail.width).toBeLessThanOrEqual(260);
	expect(metrics.title.top).toBeGreaterThanOrEqual(metrics.header.top);
	expect(metrics.occupancy.bottom).toBeLessThanOrEqual(metrics.header.bottom);
	expect(metrics.header.bottom).toBeLessThanOrEqual(metrics.grid.top);

	await page.setViewportSize({ width: 360, height: 400 });
	await setSafeArea(page, { top: 10, right: 10, bottom: 10, left: 10 });
	metrics = await boxLayoutMetrics(page);
	expect(metrics.workspace.scrollHeight).toBeGreaterThan(metrics.workspace.clientHeight);
	await page.locator('.storage-workspace').evaluate((workspace) => {
		workspace.scrollTop = workspace.scrollHeight;
	});
	await expect(page.getByTestId('active-slot-detail-rail')).toBeInViewport();

	await page.setViewportSize({ width: 640, height: 480 });
	await setSafeArea(page, { top: 12, right: 0, bottom: 12, left: 0 });
	metrics = await boxLayoutMetrics(page);
	expect(metrics.pane.right).toBeLessThanOrEqual(metrics.rail.left);
	expect(metrics.lastSlotBottom).toBeLessThanOrEqual(metrics.grid.bottom + 0.5);

	for (const allocation of [
		{ viewport: { width: 919, height: 720 }, type: { caption: 10, label: 12 } },
		{ viewport: { width: 920, height: 719 }, type: { caption: 10, label: 12 } },
		{ viewport: { width: 920, height: 720 }, type: { caption: 11, label: 13 } }
	]) {
		await page.setViewportSize(allocation.viewport);
		await setSafeArea(page, { top: 10, right: 10, bottom: 10, left: 10 });
		metrics = await boxLayoutMetrics(page);
		expect({ caption: metrics.caption, label: metrics.label }).toEqual(allocation.type);
		expect(metrics.pane.width).toBeLessThanOrEqual(800);
		expect(metrics.rail.width).toBeLessThanOrEqual(260);
	}
	await expect(page.locator('.location-grid').first()).toHaveAttribute('data-slot-density', 'full');
});

test('Box slot density follows pane allocation without a viewport resize', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.setViewportSize({ width: 560, height: 360 });
	const primary = page.locator('.box-pane').first();
	const grid = primary.getByRole('grid');
	const firstSlot = grid.getByRole('gridcell').first();
	const number = firstSlot.locator('.slot-number');
	const label = firstSlot.locator('.slot-label');
	await expect(grid).toHaveAttribute('data-slot-density', 'number');
	await expect(number).toHaveCSS('display', 'block');
	await expect(label).toHaveCSS('display', 'none');

	await primary.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' }).click();
	await page.getByRole('button', { name: 'Open another collection' }).click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(page.locator('.box-pane')).toHaveCount(2);
	await expect
		.poll(() =>
			grid
				.locator('.slot')
				.first()
				.evaluate((slot) => slot.getBoundingClientRect().width)
		)
		.toBeLessThan(46);
	await expect(grid).toHaveAttribute('data-slot-density', 'compact');
	await expect(number).toHaveCSS('display', 'none');
	await expect(label).toHaveCSS('display', 'none');

	await page.setViewportSize({ width: 360, height: 360 });
	// Without a Controller Guide, the 360px square grid must scroll to reveal row 5.
	await page.evaluate(() =>
		window.dispatchEvent(
			new CustomEvent('pksxcontrollerconnection', { detail: { connected: false } })
		)
	);
	const storageGrid = page.locator('.box-pane').nth(1).getByRole('grid');
	await page.locator('#box-0-slot-7').focus();
	await storageGrid.evaluate((element) => (element.scrollTop = 0));
	for (let step = 0; step < 3; step += 1) await pressController(page, 'ArrowDown');
	await expect(storageGrid).toHaveAttribute('aria-activedescendant', 'box-0-slot-25');
	const reveal = await storageGrid.evaluate((element) => {
		const target = document.getElementById(element.getAttribute('aria-activedescendant') ?? '');
		const gridBounds = element.getBoundingClientRect();
		const targetBounds = target?.getBoundingClientRect();
		return {
			bottomGap: targetBounds ? gridBounds.bottom - targetBounds.bottom : Number.NaN,
			scrollTop: element.scrollTop
		};
	});
	expect(reveal.scrollTop).toBeGreaterThan(0);
	expect(reveal.bottomGap).toBeGreaterThanOrEqual(-1);
	expect(reveal.bottomGap).toBeLessThanOrEqual(2);
	await page.setViewportSize({ width: 560, height: 360 });

	await page.getByRole('button', { name: 'Close Pokemon Storage pane' }).click();
	await expect(page.locator('.box-pane')).toHaveCount(1);
	await expect(grid).toHaveAttribute('data-slot-density', 'number');
	await expect(number).toHaveCSS('display', 'block');
});

test('Box and Party grids expose rows and size real sprites against the Slot', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.setViewportSize({ width: 640, height: 360 });
	await setSafeArea(page, { top: 24, right: 12, bottom: 72, left: 12 });
	await expect(page.locator('#box-0-slot-0 .slot-number')).toHaveCSS('display', 'none');
	await expect(page.locator('#box-0-slot-0')).toHaveAccessibleName(
		'Box Slot 1, row 1, column 1: ARON, Lv. 11'
	);
	await expect(page.locator('#box-0-slot-2')).toHaveAccessibleName(
		'Box Slot 3, row 1, column 3: Empty'
	);

	for (const viewport of [
		{ width: 640, height: 360 },
		{ width: 920, height: 720 }
	]) {
		await page.setViewportSize(viewport);
		await setSafeArea(
			page,
			viewport.width === 640
				? { top: 12, right: 12, bottom: 12, left: 12 }
				: { top: 10, right: 10, bottom: 10, left: 10 }
		);
		const rows = page.getByRole('grid').getByRole('row');
		await expect(rows).toHaveCount(5);
		for (let row = 0; row < 5; row += 1) {
			await expect(rows.nth(row).getByRole('gridcell')).toHaveCount(6);
		}
		const ratio = await page.locator('#box-0-slot-0').evaluate((slot) => {
			const sprite = slot.querySelector<HTMLElement>('img.slot-sprite');
			if (!sprite) throw new Error('Expected a fixture sprite.');
			return sprite.getBoundingClientRect().width / slot.getBoundingClientRect().width;
		});
		expect(ratio).toBeGreaterThanOrEqual(0.78);
		expect(ratio).toBeLessThanOrEqual(0.92);
	}

	await showPartyFromFirstBox(page);
	await expect(page.locator('#party-slot-0')).toHaveAccessibleName(
		'Party Slot 1, row 1, column 1: 1-UP, Lv. 25'
	);
	const partyRows = page.getByRole('grid').getByRole('row');
	await expect(partyRows).toHaveCount(2);
	for (let row = 0; row < 2; row += 1) {
		await expect(partyRows.nth(row).getByRole('gridcell')).toHaveCount(3);
	}
});

test('landscape-floor Slot Menu uses the trailing Safe Canvas edge without shell growth', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const viewport = { width: 640, height: 360 };
	const insets = { top: 12, right: 12, bottom: 12, left: 12 };
	await page.setViewportSize(viewport);
	await setSafeArea(page, insets);
	await page.locator('#box-grid').focus();
	const beforeOpen = await shellExtents(page);
	await page.keyboard.press('Enter');

	const dialog = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(dialog).toContainText('Clear Slot');
	await expectLastSlotCommandVisible(page);
	await expectSmallSlotCommandControls(page);
	const menuBounds = await edgeSurfaceBounds(page);
	expectSafeCanvas(menuBounds, viewport, insets);
	expectBackdropCoversViewport(menuBounds, viewport);
	expect(menuBounds.panel?.right).toBe(viewport.width);
	expect(menuBounds.panel?.top).toBe(0);
	expect(menuBounds.panel?.bottom).toBe(viewport.height);
	expect(menuBounds.panel?.width ?? 0).toBeLessThan(menuBounds.layer.width);
	expect(await shellExtents(page)).toEqual(beforeOpen);

	await page.getByRole('button', { name: 'Clear Slot' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await expect(page.getByRole('dialog', { name: 'Clear ARON?' })).toContainText('BOX1 Slot 1');
	const clearBounds = await edgeSurfaceBounds(page);
	expectSafeCanvas(clearBounds, viewport, insets);
	expect(clearBounds.panel?.right).toBe(viewport.width);
	expect(clearBounds.panel?.top).toBe(0);
	expect(clearBounds.panel?.bottom).toBe(viewport.height);
	expect(await shellExtents(page)).toEqual(beforeOpen);
});

test('small widescreen viewports use destination-owned layout without persistent chrome', async ({
	page
}) => {
	await openEmptySaves(page);
	await page.setViewportSize({ width: 960, height: 540 });

	await expect(page.locator('.top-bar, .mobile-tabbar')).toHaveCount(0);
	await expect(page.locator('.section-pills')).toBeHidden();
	await expect(page.locator('.box-sidebar')).toBeHidden();
});

test('portrait-floor Slot Menu uses the bottom Safe Canvas edge without shell growth', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const viewport = { width: 360, height: 640 };
	const insets = { top: 24, right: 0, bottom: 72, left: 0 };
	await page.setViewportSize(viewport);
	await setSafeArea(page, insets);
	await page.locator('#box-grid').focus();
	const beforeOpen = await shellExtents(page);
	await page.keyboard.press('Enter');

	const dialog = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(dialog).toContainText('Clear Slot');
	await expectLastSlotCommandVisible(page);
	await expectSmallSlotCommandControls(page);
	const menuBounds = await edgeSurfaceBounds(page);
	expectSafeCanvas(menuBounds, viewport, insets);
	expectBackdropCoversViewport(menuBounds, viewport);
	expect(menuBounds.panel?.left).toBe(0);
	expect(menuBounds.panel?.right).toBe(viewport.width);
	expect(menuBounds.panel?.bottom).toBe(viewport.height);
	expect(await shellExtents(page)).toEqual(beforeOpen);

	await page.getByRole('button', { name: 'Clear Slot' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await expect(page.getByRole('dialog', { name: 'Clear ARON?' })).toContainText('BOX1 Slot 1');
	const clearBounds = await edgeSurfaceBounds(page);
	expectSafeCanvas(clearBounds, viewport, insets);
	expect(clearBounds.panel?.left).toBe(0);
	expect(clearBounds.panel?.right).toBe(viewport.width);
	expect(clearBounds.panel?.bottom).toBe(viewport.height);
	expect(await shellExtents(page)).toEqual(beforeOpen);
});

test('large allocated Edge Menu applies the shared density type refinement', async ({ page }) => {
	await openEmptySaves(page);
	const viewport = { width: 920, height: 720 };
	const insets = { top: 10, right: 10, bottom: 10, left: 10 };
	await page.setViewportSize(viewport);
	await setSafeArea(page, insets);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');

	const bounds = await edgeSurfaceBounds(page);
	expectSafeCanvas(bounds, viewport, insets);
	const type = await page.getByRole('dialog', { name: 'Slot actions' }).evaluate((dialog) => {
		const style = getComputedStyle(dialog);
		return {
			caption: parseFloat(style.getPropertyValue('--pksx-type-caption')),
			label: parseFloat(style.getPropertyValue('--pksx-type-label'))
		};
	});
	expect(type).toEqual({ caption: 11, label: 13 });
});

test('square Safe Canvas keeps the bottom Menu edge and preserves a pending Clear on reflow', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const squareViewport = { width: 384, height: 408 };
	const landscapeViewport = { width: 640, height: 360 };
	const insets = { top: 12, right: 0, bottom: 12, left: 0 };
	await page.setViewportSize(squareViewport);
	await setSafeArea(page, insets);
	const squareBaseline = await shellExtents(page);
	await page.setViewportSize(landscapeViewport);
	const landscapeBaseline = await shellExtents(page);
	await page.setViewportSize(squareViewport);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');

	const dialog = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(dialog).toContainText('011020251345.sav, Box 1, slot 1');
	let edges = await edgeSurfaceBounds(page);
	expectSafeCanvas(edges, squareViewport, insets);
	expect(edges.layer.width).toBe(edges.layer.height);
	expect(edges.panel?.left).toBe(0);
	expect(edges.panel?.right).toBe(squareViewport.width);
	expect(edges.panel?.bottom).toBe(squareViewport.height);
	expect(await shellExtents(page)).toEqual(squareBaseline);

	await page.getByRole('button', { name: 'Clear Slot' }).click();
	const clear = page.getByRole('dialog', { name: 'Clear ARON?' });
	await expect(clear).toContainText('Clear ARON?');
	await expect(page.getByRole('dialog')).toHaveCount(1);
	expect(await shellExtents(page)).toEqual(squareBaseline);
	await page.setViewportSize(landscapeViewport);

	await expect(clear).toContainText('BOX1 Slot 1');
	await expect(page.getByRole('dialog')).toHaveCount(1);
	edges = await edgeSurfaceBounds(page);
	expectSafeCanvas(edges, landscapeViewport, insets);
	expect(edges.panel?.right).toBe(landscapeViewport.width);
	expect(edges.panel?.top).toBe(0);
	expect(edges.panel?.bottom).toBe(landscapeViewport.height);
	expect(await shellExtents(page)).toEqual(landscapeBaseline);

	await page.keyboard.press('Escape');
	await expect(dialog).toBeVisible();
	await expect(
		page
			.getByRole('dialog', { name: 'Slot actions' })
			.getByRole('button', { name: 'Clear Slot', exact: true })
	).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	expect(await shellExtents(page)).toEqual(landscapeBaseline);
});

test('each Clear and Slot Menu backdrop tap dismisses exactly one level without mutation', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const backupsBefore = await backupCount(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Clear Slot' }).click();

	await page.getByRole('button', { name: 'Dismiss Clear ARON?' }).click();
	await expect(page.getByRole('dialog', { name: 'Clear ARON?' })).toBeHidden();
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await expect(
		page
			.getByRole('dialog', { name: 'Slot actions' })
			.getByRole('button', { name: 'Clear Slot', exact: true })
	).toBeFocused();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	expect(await backupCount(page)).toBe(backupsBefore);

	await page.getByRole('button', { name: 'Dismiss Slot actions' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	expect(await backupCount(page)).toBe(backupsBefore);
});

test('dragging the bottom Menu handle snaps back on a short drag and dismisses on a long one', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	const dialog = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(dialog).toBeVisible();
	const handle = dialog.locator('.edge-menu-handle');
	const drag = async (distance: number) => {
		// The menu grows when Pokemon actions finish loading, which moves the 20px handle.
		await expect(dialog.locator('[aria-busy="true"]')).toHaveCount(0);
		await settleMotion(page);
		const box = (await handle.boundingBox())!;
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x, y + distance, { steps: 8 });
		await page.waitForTimeout(150);
		await page.mouse.up();
	};

	await drag(20);
	await expect(dialog).toBeVisible();
	await drag(300);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
});

test('the first Slot tap moves Controller Focus and the second opens the Slot Menu', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await showPartyFromFirstBox(page);
	const slotId = await page
		.locator('.party-grid [role="gridcell"][aria-selected="false"]')
		.first()
		.getAttribute('id');
	if (!slotId) throw new Error('Expected an unfocused Party Slot.');
	const slot = page.locator(`#${slotId}`);
	const slotNumber = Number(slotId.split('-').at(-1)) + 1;
	await slot.click();

	await expect(slot).toHaveAttribute('aria-selected', 'true');
	await expect(slot).toHaveCSS('touch-action', 'manipulation');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();

	await slot.click();
	const dialog = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(dialog).toBeVisible();
	await expect(dialog).toContainText(`Party slot ${slotNumber}`);
	await settleMotion(page);

	const menuState = await dialog.evaluate((element) => {
		const rect = element.getBoundingClientRect();
		const x = rect.left + rect.width / 2;
		const y = rect.top + rect.height / 2;
		return {
			top: rect.top,
			left: rect.left,
			bottom: rect.bottom,
			right: rect.right,
			viewportWidth: window.innerWidth,
			viewportHeight: window.innerHeight,
			menuOwnsTopPoint: element.contains(document.elementFromPoint(x, y))
		};
	});

	expect(menuState.left).toBeGreaterThanOrEqual(0);
	expect(menuState.top).toBeGreaterThanOrEqual(0);
	expect(menuState.right).toBeLessThanOrEqual(menuState.viewportWidth);
	expect(menuState.bottom).toBeLessThanOrEqual(menuState.viewportHeight);
	expect(menuState.menuOwnsTopPoint).toBe(true);
});

test('@mobile-touch the web viewport preserves browser zoom', async ({ page }) => {
	await loadRoute(page, '/');
	await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
		'content',
		'width=device-width, initial-scale=1, viewport-fit=cover'
	);
});

test('@mobile-touch Slot selection, Menu commands, and dismissal remain touch accessible', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await showPartyFromFirstBox(page);
	const slotId = await page
		.locator('.party-grid [role="gridcell"][aria-selected="false"]')
		.first()
		.getAttribute('id');
	if (!slotId) throw new Error('Expected an unfocused Party Slot.');
	const slot = page.locator(`#${slotId}`);

	await slot.tap();
	await expect(slot).toHaveAttribute('aria-selected', 'true');
	await expect(slot).toHaveCSS('touch-action', 'manipulation');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();

	await slot.tap();
	let menu = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(menu).toBeVisible();
	await menu.getByRole('button', { name: 'Close' }).tap();
	await expect(menu).toBeHidden();

	await slot.tap();
	menu = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(menu).toBeVisible();
	await page.locator('.edge-menu-backdrop').tap({ position: { x: 1, y: 1 } });
	await expect(menu).toBeHidden();

	await slot.tap();
	menu = page.getByRole('dialog', { name: 'Slot actions' });
	await menu.getByRole('button', { name: 'Move', exact: true }).tap();
	await expect(menu).toBeHidden();
	await expect(slot).toHaveAccessibleName(/Carry Move/);
});

test('active slot detail rail follows controller focus', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	const rail = page.getByTestId('active-slot-detail-rail');

	await page.locator('#box-grid').focus();
	await expect(rail).toContainText('ARON');
	await expect(rail).toContainText('Species #0304');
	await expect(rail).toContainText('Level');
	await expect(rail).toContainText('11');
	await expect(rail).toContainText('BOX1 · Slot 1 · Row A / Col 1');
	await expect(rail).toContainText('Sassy');
	await expect(rail).toContainText('Rock Head');
	await expect(rail).toContainText('Move Set');
	await expect(rail).toContainText('Tackle');
	await expect(rail).toContainText('Stats');

	await page.keyboard.press('ArrowRight');
	await expect(page.locator('#box-0-slot-1')).toHaveAttribute('aria-selected', 'true');
	await expect(rail).toContainText('ILLUMISE');
	await expect(rail).toContainText('Species #0314');
	await expect(rail).toContainText('BOX1 · Slot 2 · Row A / Col 2');
	await expect(rail).not.toContainText('Not available');
	await expect(rail).toContainText('Move Set');

	await showPartyFromFirstBox(page);
	await page.locator('#party-slot-0').click();
	await expect(page.locator('#party-slot-0')).toHaveAttribute('aria-selected', 'true');
	await expect(rail).toContainText('1-UP');
	await expect(rail).toContainText('Party · Slot 1');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();
});

test('imports the Emerald Save File, renders engine data, and exports serialized bytes', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await expect(page.getByText('DIXIE', { exact: true })).toBeVisible();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	const detailRail = page.getByTestId('active-slot-detail-rail');
	await expect(detailRail).toContainText('Steel');
	await expect(detailRail).toContainText('Rock');
	await expect(detailRail).toContainText('Sassy');
	await expect(detailRail).toContainText('Rock Head');
	await expect(detailRail).toContainText('Stats');
	await expect(detailRail).toContainText('HP');
	await expect(detailRail).toContainText('+0');
	await expect(detailRail).toContainText('Move Set');
	await expect(detailRail).not.toContainText('Not available');

	await showPartyFromFirstBox(page);
	await expect(page.locator('#party-slot-0')).toContainText('1-UP');
	await expect(detailRail).toContainText('Party · Slot 1');
	await showFirstBoxFromParty(page);
	await chooseMainMenu(page, 'Boxes');
	await page.locator('#box-grid').focus();
	await pressController(page, 'x');
	const downloadPromise = page.waitForEvent('download');
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Export' })
		.click();
	const download = await downloadPromise;
	const exported = await readFile(await download.path());
	const fixture = await readFile(emeraldFixturePath);

	expect(download.suggestedFilename()).toBe('emerald-011020251345.pksx.sav');
	expect(exported.byteLength).toBe(fixture.byteLength);
});

test('Bag Combobox owns controller navigation until an item is selected', async ({ page }) => {
	await importEmeraldThroughSaves(page);
	await chooseMainMenu(page, 'Bag');
	await expect(page.locator('.item-copy img').first()).toHaveAttribute(
		'src',
		/^\/sprites\/items\//
	);

	const fileName = 'emerald-011020251345.sav';
	const workspaceBefore = await workspaceBytesHashForFile(page, fileName);
	const backupsBefore = await backupCount(page);
	const firstPocket = page.locator('.pocket-section').first();
	await firstPocket.getByRole('button', { name: 'Add Item', exact: true }).click();
	const addCommand = firstPocket.locator('[data-ledger-command]');
	const itemPicker = addCommand.getByRole('combobox', { name: /Item to add to/ });
	await expect(itemPicker).toBeFocused();
	await pressController(page, 'Enter');

	const search = addCommand.getByRole('searchbox', { name: /Search items to add to/ });
	await expect(search).toBeFocused();
	await search.fill('mail');
	await search.evaluate((input) => {
		const searchInput = input as HTMLInputElement;
		searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
	});
	await page.keyboard.press('ArrowLeft');
	await expect(search).toBeFocused();
	expect(await search.evaluate((input) => (input as HTMLInputElement).selectionStart)).toBe(3);
	const options = (await comboboxList(itemPicker)).getByRole('option');
	expect(await options.count()).toBeGreaterThan(1);
	await expect(options.locator('img').first()).toHaveAttribute('src', /^\/sprites\/items\//);
	await expect(options.locator('img').first()).toHaveAttribute('alt', '');

	await pressController(page, 'ArrowRight');
	await expect(options.first()).toBeFocused();
	await expect(itemPicker).toHaveAttribute('aria-expanded', 'true');
	await pressController(page, 'ArrowLeft');
	await expect(options.last()).toBeFocused();
	await pressController(page, 'ArrowRight');
	await expect(options.first()).toBeFocused();

	const selectedValue = await options.first().getAttribute('data-combobox-option-value');
	expect(selectedValue).toBeTruthy();
	await pressController(page, 'Enter');
	await expect(itemPicker).toHaveAttribute('aria-expanded', 'false');
	await expect(itemPicker).toBeFocused();
	await expect(itemPicker).toHaveAttribute('data-combobox-value', selectedValue!);
	await expect(itemPicker.locator('img')).toHaveAttribute('src', /^\/sprites\/items\//);
	await expect(addCommand).toBeVisible();
	expect(await workspaceBytesHashForFile(page, fileName)).toBe(workspaceBefore);
	expect(await backupCount(page)).toBe(backupsBefore);
});

test('Trainer and Bag destinations apply their Save File edits', async ({ page }) => {
	await importEmeraldThroughSaves(page);
	await page.setViewportSize({ width: 1280, height: 800 });
	await chooseMainMenu(page, 'Trainer');
	await expect(page).toHaveURL(/\/trainer$/);

	const trainerName = page.getByLabel('Trainer name');
	await expect(trainerName).toHaveValue('DIXIE');
	await trainerName.fill('');
	await trainerName.pressSequentially('kyx');
	await expect(trainerName).toHaveValue('kyx');
	await pressController(page, 'Menu');
	await expect(page.getByRole('dialog', { name: 'Main Menu' })).toBeVisible();
	await pressController(page, 'Menu');
	await expect(trainerName).toBeFocused();
	await expect(trainerName).toHaveValue('kyx');
	await trainerName.fill('RAJ');
	await trainerName.press('Enter');
	const money = page.getByRole('spinbutton', { name: 'Money' });
	await money.fill('12345');
	await money.press('Enter');
	await expect(page.getByText(/staged edit/i)).toHaveCount(0);
	await expect(page.getByRole('button', { name: /Apply edits|Cancel all/i })).toHaveCount(0);

	await chooseMainMenu(page, 'Bag');
	const firstPocket = page.locator('.pocket-section').first();
	const itemRows = firstPocket.locator('.item-row');
	await expect(itemRows.first()).toBeVisible({ timeout: 15000 });
	const originalItemCount = await itemRows.count();
	const addLauncher = firstPocket.getByRole('button', { name: 'Add Item', exact: true });
	await expect(addLauncher).toBeVisible({ timeout: 15000 });
	await addLauncher.click();
	const addCommand = firstPocket.locator('[data-ledger-command]');
	const itemSelect = addCommand.getByRole('combobox', { name: /Item to add to/ });
	await itemSelect.click();
	await (await comboboxList(itemSelect)).getByRole('option').nth(1).click();
	await expect(itemRows).toHaveCount(originalItemCount);
	await addCommand.getByRole('button', { name: 'Add Item', exact: true }).click();
	await expect(addCommand).toHaveCount(0, { timeout: 15000 });
	await expect(itemRows).toHaveCount(originalItemCount + 1);

	const quantity = firstPocket.locator('input[data-ledger-draft="item-quantity"]').first();
	const originalQuantity = Number(await quantity.inputValue());
	const maximumQuantity = Number(await quantity.getAttribute('max'));
	const committedQuantity =
		originalQuantity === maximumQuantity ? originalQuantity - 1 : originalQuantity + 1;
	const quantityLabel = await quantity.getAttribute('aria-label');
	await quantity.fill(String(committedQuantity));
	await quantity.press('Enter');
	await expect(quantity).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15000 });

	const removable = itemRows.nth(1);
	await removable.getByRole('button', { name: 'Remove', exact: true }).click();
	await removable.getByRole('button', { name: 'Confirm', exact: true }).click();
	await expect(itemRows).toHaveCount(originalItemCount, { timeout: 15000 });

	await chooseMainMenu(page, 'Trainer');
	await expect(trainerName).toHaveValue('RAJ');
	await expect(money).toHaveValue('12345');
	expect(await backupCount(page)).toBe(1);

	await chooseMainMenu(page, 'Bag');
	await expect(page.getByRole('spinbutton', { name: quantityLabel! })).toHaveValue(
		String(committedQuantity)
	);
	await chooseMainMenu(page, 'Trainer');
	await expect(trainerName).toHaveValue('RAJ');
	await trainerName.fill('TEMP');
	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/trainer$/);
	await expect(trainerName).toHaveValue('RAJ');

	await chooseMainMenu(page, 'Boxes');
	const activeSaveMenu = page.getByRole('button', {
		name: 'Open Box Menu for emerald-011020251345.sav'
	});
	await expect(activeSaveMenu).toBeVisible({ timeout: 15000 });
	await activeSaveMenu.click();
	const exportButton = page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Export' });
	await expect(exportButton).not.toHaveAttribute('aria-disabled', 'true');
	const downloadPromise = page.waitForEvent('download');
	await exportButton.click();
	const download = await downloadPromise;
	const exported = await readFile(await download.path());
	const fixture = await readFile(emeraldFixturePath);
	expect(exported).not.toEqual(fixture);
});

for (const destination of actualRouteSaveFileDestinations) {
	test(`${destination.label} route Back distinguishes Controller Focus from active editing`, async ({
		page
	}) => {
		await importEmeraldThroughSaves(page);
		let field = await actualRouteSaveFileDestination(page, destination, true);
		const accepted = await field.inputValue();

		await pressController(page, 'Escape');
		await expect(page).toHaveURL(/\/boxes$/);

		field = await actualRouteSaveFileDestination(page, destination);
		await pressController(page, 'Enter');
		await pressController(page, 'Escape');
		await expect(page).toHaveURL(destination.path);
		await expect(field).toBeFocused();
		await expect(field).toHaveValue(accepted);

		await pressController(page, 'Escape');
		await expect(page).toHaveURL(/\/boxes$/);
	});
}

test('Trainer route keeps an Engine-rejected Enter draft active until Back abandons it', async ({
	page
}) => {
	await importEmeraldThroughSaves(page);
	const trainer = actualRouteSaveFileDestinations[0];
	const field = await actualRouteSaveFileDestination(page, trainer, true);
	const accepted = await field.inputValue();
	const rejected = '\u{1f600}';

	await pressController(page, 'Enter');
	await field.fill(rejected);
	await pressController(page, 'Enter');
	await expect(field).toHaveAttribute('aria-invalid', 'true', { timeout: 15000 });
	await expect(field).toHaveValue(rejected);
	await expect(page.getByText(/not valid for this Save File format or language/)).toBeVisible();

	await pressController(page, 'Escape');
	await expect(page).toHaveURL(trainer.path);
	await expect(field).toBeFocused();
	await expect(field).toHaveValue(accepted);
	await expect(field).toHaveAttribute('aria-invalid', 'true');

	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/boxes$/);
});

test('pending Money reaches Boxes Export and the exported bytes contain the confirmed edit', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await importEmeraldThroughSaves(page);
	await chooseMainMenu(page, 'Trainer');
	const money = page.getByRole('spinbutton', { name: 'Money' });
	await expect(money).toBeVisible({ timeout: 15000 });
	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await money.fill('12345');
	await money.press('Enter');
	await waitForHeldWorkspaceResponses(page);
	await expect(money).toHaveAttribute('readonly', '');
	await expect(money).toHaveAttribute('aria-disabled', 'true');

	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/boxes$/);
	const activeSaveMenu = page.getByRole('button', {
		name: 'Open Box Menu for emerald-011020251345.sav'
	});
	await expect(activeSaveMenu).toBeVisible({ timeout: 15000 });
	await activeSaveMenu.click();
	const boxMenu = page.getByRole('dialog', { name: 'Box Menu' });
	const downloadPromise = page.waitForEvent('download');
	await boxMenu.getByRole('button', { name: 'Export' }).click();
	await expect(boxMenu).toBeVisible();
	await expect(page.locator('.toast-success', { hasText: 'Export ready' })).toHaveCount(0);

	await releaseWorkspaceResponses(page);
	const download = await downloadPromise;
	const exported = await readFile(await download.path());
	await expect(boxMenu).toBeHidden();

	await loadRoute(page, '/');
	await importSaveAsNewThroughSaves(page, {
		name: 'confirmed-money.sav',
		mimeType: 'application/octet-stream',
		buffer: exported
	});

	await chooseMainMenu(page, 'Trainer');
	await expect(page.getByRole('spinbutton', { name: 'Money' })).toHaveValue('12345');
});

test('a remounted Trainer reconstructs pending Money and adopts its published result', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await importEmeraldThroughSaves(page);
	await chooseMainMenu(page, 'Trainer');
	let money = page.getByRole('spinbutton', { name: 'Money' });
	await expect(money).toBeVisible({ timeout: 15000 });
	const acceptedMoney = await money.inputValue();
	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await money.fill('23456');
	await money.press('Enter');
	await waitForHeldWorkspaceResponses(page);

	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/boxes$/);
	await chooseMainMenu(page, 'Trainer');
	money = page.getByRole('spinbutton', { name: 'Money' });
	await expect(money).toHaveValue(acceptedMoney);
	await expect(money).toHaveAttribute('readonly', '');
	await expect(money).toHaveAttribute('aria-disabled', 'true');
	await expect(money).toHaveAttribute('aria-busy', 'true');

	await releaseWorkspaceResponses(page);
	await expect(money).toHaveValue('23456', { timeout: 15000 });
	await expect(money).not.toHaveAttribute('readonly', '');
	await expect(money).not.toHaveAttribute('aria-disabled', 'true');
	await expect(money).not.toHaveAttribute('aria-busy', 'true');
});

test('a remounted Bag adopts a pending quantity and publishes conflict recovery', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await importEmeraldThroughSaves(page);
	await chooseMainMenu(page, 'Bag');
	let quantity = page.locator('input[data-ledger-draft="item-quantity"]').first();
	await expect(quantity).toBeVisible({ timeout: 15000 });
	const quantityLabel = await quantity.getAttribute('aria-label');
	const acceptedQuantity = Number(await quantity.inputValue());
	const maximumQuantity = Number(await quantity.getAttribute('max'));
	const confirmedQuantity =
		acceptedQuantity === maximumQuantity ? acceptedQuantity - 1 : acceptedQuantity + 1;

	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await quantity.fill(String(confirmedQuantity));
	await quantity.press('Enter');
	await waitForHeldWorkspaceResponses(page);
	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/boxes$/);
	await chooseMainMenu(page, 'Bag');
	quantity = page.getByRole('spinbutton', { name: quantityLabel! });
	await expect(quantity).toHaveValue(String(acceptedQuantity));
	await expect(quantity).toHaveAttribute('readonly', '');
	await expect(quantity).toHaveAttribute('aria-disabled', 'true');
	await expect(quantity).toHaveAttribute('aria-busy', 'true');

	await releaseWorkspaceResponses(page);
	await expect(quantity).toHaveValue(String(confirmedQuantity), { timeout: 15000 });
	await expect(quantity).not.toHaveAttribute('readonly', '');
	await expect(quantity).not.toHaveAttribute('aria-disabled', 'true');
	await expect(quantity).not.toHaveAttribute('aria-busy', 'true');
	await expect.poll(() => backupCount(page)).toBe(1);

	const conflictingQuantity = confirmedQuantity === 1 ? 2 : confirmedQuantity - 1;
	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await quantity.fill(String(conflictingQuantity));
	await quantity.press('Enter');
	await waitForHeldWorkspaceResponses(page);
	await restoreEditingBackup(page);
	await releaseWorkspaceResponses(page);

	const retry = page.getByRole('button', { name: 'Retry', exact: true });
	await expect(retry).toBeVisible({ timeout: 15000 });
	await expect(quantity).toHaveValue(String(acceptedQuantity));
	await retry.click();
	await expect(retry).toHaveCount(0, { timeout: 15000 });
	await expect(quantity).toHaveValue(String(acceptedQuantity));

	await quantity.locator('..').getByRole('button').first().focus();
	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/boxes$/);
	await chooseMainMenu(page, 'Bag');
	await expect(page.getByRole('spinbutton', { name: quantityLabel! })).toHaveValue(
		String(acceptedQuantity)
	);
	await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
});

test('Trainer Retry publishes its recovered Workspace for navigation and remount', async ({
	page
}) => {
	await installWorkspaceResponseHold(page);
	await importEmeraldThroughSaves(page);
	await chooseMainMenu(page, 'Trainer');
	const money = page.getByRole('spinbutton', { name: 'Money' });
	const originalMoney = await money.inputValue();
	await money.fill('12345');
	await money.press('Enter');
	await expect(money).toHaveAttribute('aria-disabled', 'true');
	await expect(money).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15000 });
	await expect.poll(() => backupCount(page)).toBe(1);

	const trainerName = page.getByLabel('Trainer name');
	await holdWorkspaceResponses(page, 1, 'applySaveFileEditOperation');
	await trainerName.fill('RAJ');
	await trainerName.press('Enter');
	await waitForHeldWorkspaceResponses(page);
	await restoreEditingBackup(page);
	await releaseWorkspaceResponses(page);

	const retry = page.getByRole('button', { name: 'Retry', exact: true });
	await expect(retry).toBeVisible({ timeout: 15000 });
	await expect(trainerName).toHaveValue('DIXIE');
	await expect(money).toHaveValue(originalMoney);
	await retry.click();
	await expect(retry).toHaveCount(0, { timeout: 15000 });
	await expect(trainerName).not.toHaveAttribute('aria-disabled', 'true');
	await expect(money).toHaveValue(originalMoney);

	await page.getByRole('button', { name: 'Decrease Money' }).focus();
	await pressController(page, 'Escape');
	await expect(page).toHaveURL(/\/boxes$/);
	await chooseMainMenu(page, 'Trainer');
	await expect(page.getByLabel('Trainer name')).toHaveValue('DIXIE');
	await expect(page.getByRole('spinbutton', { name: 'Money' })).toHaveValue(originalMoney);
	await expect(page.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
});

test('Trainer and Bag stay inside the Safe Canvas and keep focused targets visible on rotation', async ({
	page
}) => {
	await importEmeraldThroughSaves(page);
	await page.setViewportSize({ width: 640, height: 360 });
	const landscapeInsets = { top: 12, right: 12, bottom: 12, left: 12 };
	await setSafeArea(page, landscapeInsets);
	await chooseMainMenu(page, 'Trainer');
	const money = page.getByRole('spinbutton', { name: 'Money' });
	await money.focus();
	await expectLedgerShellGeometry(page, 'trainer', landscapeInsets);

	await page.setViewportSize({ width: 360, height: 640 });
	const portraitInsets = { top: 0, right: 0, bottom: 96, left: 0 };
	await setSafeArea(page, portraitInsets);
	await expect(money).toBeFocused();
	await expectLedgerShellGeometry(page, 'trainer', portraitInsets);

	await chooseMainMenu(page, 'Bag');
	const quantity = page.locator('input[data-ledger-draft="item-quantity"]').last();
	await expect(quantity).toBeVisible({ timeout: 15000 });
	await quantity.focus();
	await expectLedgerShellGeometry(page, 'bag', portraitInsets);

	await page.setViewportSize({ width: 640, height: 360 });
	await setSafeArea(page, landscapeInsets);
	await expect(quantity).toBeFocused();
	await expectLedgerShellGeometry(page, 'bag', landscapeInsets);
});

test('Pokemon Editor changes level through Apply and keeps editor focus', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Edit' }).click();

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await expect(editor).toBeVisible();
	await expect(editor).toContainText('Level / Experience');
	await expect(editor.locator('#pokemon-editor-species')).toBeEnabled({ timeout: 15000 });
	await choosePokemonEditorSection(page, 'level-experience');
	await expect(editor.locator('[aria-label="Level and Experience Editing"]')).toContainText(
		'Current level 11'
	);
	await page.locator('#pokemon-editor-mode').focus();
	await expect(page.locator('#pokemon-editor-mode')).toBeFocused();
	await expect(page.locator('#pokemon-editor-mode')).toHaveAttribute('aria-label', 'Editing Level');
	await page.keyboard.press('Enter');
	await expect(page.locator('#pokemon-editor-mode')).toHaveAttribute(
		'aria-label',
		'Editing Experience'
	);
	await page.keyboard.press('Enter');
	await expect(page.locator('#pokemon-editor-mode')).toHaveAttribute('aria-label', 'Editing Level');
	await page.keyboard.press('ArrowDown');
	const levelInput = editor.getByRole('spinbutton', { name: /^Level/ });
	await expect(levelInput).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(page.locator('#pokemon-editor-mode')).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await expect(levelInput).toBeFocused();
	await page.keyboard.press(' ');
	await expect(levelInput).toHaveAttribute('data-controller-editing', 'true');
	await levelInput.fill('13');
	await expect(levelInput).toHaveValue('13');
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');
	await expect(editor.getByRole('button', { name: 'Apply edits' })).toBeEnabled();

	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect(editor.locator('[aria-label="Level and Experience Editing"]')).toContainText(
		'Current level 13'
	);
	await expect(page.locator('#box-0-slot-0')).toContainText('Lv 13');
	await expect(page.locator('#pokemon-editor-close')).toBeFocused();
});

test('Pokemon Editor stages, cancels, and applies an engine-projected Tera Type', async ({
	page
}) => {
	await openEmptySaves(page);
	await importScarletThroughSaves(page);

	await showPartyFromFirstBox(page);
	await page.locator('#party-slot-0').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Edit' }).click();

	const editor = page.getByRole('dialog').filter({ hasText: 'Battle Fields' });
	const teraType = editor.locator('#pokemon-editor-battle-field-tera-type');
	await expect(teraType).toBeVisible({ timeout: 60000 });
	await expect(teraType).toHaveAttribute('role', 'combobox');
	await teraType.click();
	await expect(editor.getByRole('searchbox', { name: 'Search Tera Type' })).toBeFocused();
	expect(await (await comboboxList(teraType)).getByRole('option').count()).toBeGreaterThanOrEqual(
		7
	);
	await page.keyboard.press('Escape');
	await expect(teraType).toBeFocused();
	const original = await comboboxValue(teraType);
	const next = await chooseAnotherComboboxOption(teraType);
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');
	await editor.getByRole('button', { name: 'Cancel edits' }).click();
	await expect(teraType).toHaveAttribute('data-combobox-value', original);

	await chooseComboboxValue(teraType, next);
	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 60000 });
	await expect(editor.locator('#pokemon-editor-battle-field-tera-type')).toHaveAttribute(
		'data-combobox-value',
		next
	);
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
});

test('Pokemon Editor makes a Pokemon shiny and updates its sprite and label', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Edit' }).click();

	const editor = page.getByRole('dialog', { name: 'ARON' });
	const shiny = editor.locator('#pokemon-editor-shiny');
	const identity = editor.locator('.identity-line');
	const nature = await editor.locator('#pokemon-editor-nature').getAttribute('data-combobox-value');
	await expect(shiny).toHaveAttribute('aria-checked', 'false');
	await expect(identity).not.toContainText('Shiny');

	await shiny.focus();
	await page.keyboard.press('Enter');
	await expect(shiny).toHaveAttribute('aria-checked', 'true');
	await page.keyboard.press('Enter');
	await expect(shiny).toHaveAttribute('aria-checked', 'false');
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveCount(0);
	await shiny.click();
	await expect(shiny).toHaveAttribute('aria-checked', 'true');
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');
	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 60000 });

	await expect(identity).toContainText('Shiny');
	await expect(editor.locator('.editor-identity img')).toHaveAttribute('src', /-shiny\.png$/);
	await expect(page.locator('#box-0-slot-0 img')).toHaveAttribute('src', /-shiny\.png$/);
	await expect(editor.locator('#pokemon-editor-nature')).toHaveAttribute(
		'data-combobox-value',
		nature!
	);
});

test('controller reaches and applies a Pokemon Editor change', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Edit' }).click();

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await expect(page.locator('#pokemon-editor-section-species-form')).toBeFocused();
	await pressController(page, 'PageDown');
	await pressController(page, 'PageDown');
	await expect(page.locator('#pokemon-editor-section-nature')).toBeFocused();
	await pressController(page, 'ArrowRight');
	const nature = editor.locator('#pokemon-editor-nature');
	await expect(nature).toBeFocused();
	const originalNature = await comboboxValue(nature);
	await pressController(page, 'Enter');
	await expect(editor.locator('.pokemon-editor')).toHaveAttribute(
		'data-editor-entered-field',
		'pokemon-editor-nature'
	);
	await pressController(page, 'ArrowDown');
	await pressController(page, 'Enter');
	await expect(nature).not.toHaveAttribute('data-combobox-value', originalNature);
	const nextNature = await comboboxValue(nature);
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');

	await pressController(page, 'ArrowDown');
	await expect(page.locator('#pokemon-editor-staged-count')).toBeFocused();
	await pressController(page, 'ArrowRight');
	await expect(page.locator('#pokemon-editor-legality')).toBeFocused();
	await pressController(page, 'ArrowRight');
	await expect(page.locator('#pokemon-editor-cancel')).toBeFocused();
	await pressController(page, 'ArrowRight');
	await expect(page.locator('#pokemon-editor-close-footer')).toBeFocused();
	await pressController(page, 'ArrowRight');
	await expect(page.locator('#pokemon-editor-apply')).toBeFocused();
	await pressController(page, 'Enter');
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect(nature).toHaveAttribute('data-combobox-value', nextNature);
	await expect(page.locator('#pokemon-editor-close')).toBeFocused();
});

test('Pokemon Editor stages and applies Friendship while restoring focus', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Edit' }).click();

	const editor = page.getByRole('dialog', { name: 'ARON' });
	await choosePokemonEditorSection(page, 'friendship');
	const friendship = editor.getByRole('spinbutton', { name: /^Friendship/ });
	await expect(friendship).toBeEnabled();
	const original = Number(await friendship.inputValue());
	const updated = original === 255 ? 254 : original + 1;

	await fillEditorInput(friendship, String(updated));
	await expect(editor.locator('#pokemon-editor-staged-count')).toHaveText('1 staged');
	await editor.getByRole('button', { name: 'Cancel edits' }).click();
	await expect(friendship).toHaveValue(String(original));

	await fillEditorInput(friendship, String(updated));
	await editor.getByRole('button', { name: 'Apply edits' }).click();
	await expect(editor).toContainText('Pokemon edits applied.', { timeout: 15000 });
	await expect(editor.getByRole('spinbutton', { name: /^Friendship/ })).toHaveValue(
		String(updated)
	);
	await expect(page.locator('#pokemon-editor-close')).toBeFocused();
});

test('creates and restores a manual backup for the loaded Save File', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	const browser = await openBackupBrowser(page);
	await expect(browser).toContainText('No Backups yet');
	await browser.getByRole('button', { name: 'Create Backup' }).click();
	const manualBackup = browser.locator('article').filter({ hasText: 'Manual' }).first();
	await expect(manualBackup).toBeVisible();
	await manualBackup.getByRole('button', { name: 'Restore' }).click();
	await browser.locator('#backup-browser-confirm-restore').click();
	await expectActiveSaveOwner(page, 'emerald-011020251345.sav');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
});

test('Backup Browser owns active Save File recovery, fresh focus, guarded Back, and floor geometry', async ({
	page
}) => {
	await page.setViewportSize({ width: 640, height: 360 });
	await openEmptySaves(page);
	await loadRoute(page, '/');
	await setSafeArea(page, { top: 12, right: 12, bottom: 12, left: 12 });
	let browser = await openBackupBrowser(page);
	await expect(browser).toContainText('No active Save File');
	await expect(browser.getByRole('button', { name: 'Close Backup Browser' })).toBeFocused();
	await expect(browser).toHaveCSS('width', '616px');
	await expect(browser).toHaveCSS('height', '336px');
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();

	await importSaveThroughSaves(page, emeraldFixturePath);

	browser = await openBackupBrowser(page);
	await expect(browser).toContainText('No Backups yet');
	await expect(browser.getByRole('button', { name: 'Create Backup' })).toBeFocused();
	await browser.getByRole('button', { name: 'Create Backup' }).click();
	const manualBackup = browser.locator('article').filter({ hasText: 'Manual' }).first();
	await expect(manualBackup).toBeVisible();
	await expect(manualBackup.getByRole('button', { name: 'Restore' })).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
	browser = await openBackupBrowser(page);
	await expect(manualBackup.getByRole('button', { name: 'Restore' })).toBeFocused();

	await manualBackup.getByRole('button', { name: 'Delete' }).click();
	await expect(browser).toContainText('Delete this Backup?');
	await expect(page.getByRole('dialog')).toHaveCount(1);
	await pressController(page, 'ArrowLeft');
	await expect(browser.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
	await pressController(page, 'ArrowLeft');
	await expect(browser.getByRole('button', { name: 'Delete', exact: true }).last()).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(manualBackup.getByRole('button', { name: 'Restore' })).toBeFocused();
	await expect(manualBackup).toBeVisible();
	await manualBackup.getByRole('button', { name: 'Delete' }).click();
	await browser.getByRole('button', { name: 'Delete' }).last().click();
	await expect(browser).toContainText('No Backups yet');
	await browser.getByRole('button', { name: 'Create Backup' }).click();
	await expect(browser.locator('article').filter({ hasText: 'Manual' })).toBeVisible();
	await page.keyboard.press('Escape');

	await loadRoute(page, '/boxes');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
	await moveFirstEmeraldBoxSlotToThirdSlot(page);
	await loadRoute(page, '/');
	await page.setViewportSize({ width: 1280, height: 800 });
	await setSafeArea(page, { top: 0, right: 0, bottom: 0, left: 0 });
	browser = await openBackupBrowser(page);
	const newestBackup = browser.locator('article').filter({ hasText: 'Pokemon movement' });
	await expect(newestBackup.getByRole('button', { name: 'Restore' })).toBeFocused();
	await expect(browser.locator('.takeover-content')).toHaveCSS('--pksx-space-unit', '5.04px');
	await expect(browser.locator('.takeover-content')).toHaveCSS('--pksx-type-display', '24px');
	const restorableManual = browser.locator('article').filter({ hasText: 'Manual' });
	await restorableManual.getByRole('button', { name: 'Restore' }).click();
	await expect(browser).toContainText('This replaces the Dirty Workspace.');
	await page.locator('.takeover-backdrop').click({ position: { x: 8, y: 8 } });
	await expect(restorableManual.getByRole('button', { name: 'Restore' })).toBeFocused();
	await restorableManual.getByRole('button', { name: 'Restore' }).click();
	await browser.locator('#backup-browser-confirm-restore').click();
	await expect(browser).toBeHidden();
	await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
	const restoredCard = page.locator('.save-card.active');
	await expect(restoredCard).toContainText('Pokemon Emerald', { timeout: 15_000 });
	await expect(restoredCard.locator('.trainer')).toHaveText(/\S+/);
	await expect(restoredCard).toContainText('7 Pokemon');
	await loadRoute(page, '/boxes');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
	await expect(page.locator('#box-0-slot-2')).toContainText('Empty');

	await loadRoute(page, '/');
	browser = await openBackupBrowser(page);

	await page.setViewportSize({ width: 360, height: 640 });
	await setSafeArea(page, { top: 0, right: 0, bottom: 96, left: 0 });
	await expect(browser).toHaveCSS('width', '360px');
	await expect(browser).toHaveCSS('height', '544px');
	const extentsBeforeLongList = await shellExtents(page);
	for (let count = 3; count <= 9; count += 1) {
		await browser.getByRole('button', { name: 'Create Backup' }).click();
		await expect(browser.locator('article')).toHaveCount(count);
	}
	await expect
		.poll(() =>
			browser.locator('.backup-list').evaluate((list) => list.scrollHeight > list.clientHeight)
		)
		.toBe(true);
	expect(await shellExtents(page)).toMatchObject({
		bodyHeight: extentsBeforeLongList.bodyHeight,
		bodyWidth: extentsBeforeLongList.bodyWidth,
		htmlHeight: extentsBeforeLongList.htmlHeight,
		htmlWidth: extentsBeforeLongList.htmlWidth
	});
	await expect(browser.getByRole('button', { name: 'Create Backup' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();

	await page.setViewportSize({ width: 1280, height: 800 });
	await setSafeArea(page, { top: 0, right: 0, bottom: 0, left: 0 });
	await chooseMainMenu(page, 'Boxes');
	await expect(page).toHaveURL(/\/boxes$/);
	const boxesRoute = page.locator('.boxes-route');
	await expectBoxesReady(page);
	await expect(boxesRoute).toHaveAttribute('data-active-save-file-id', /.+/);
	const previousOwnerId = await boxesRoute.getAttribute('data-active-save-file-id');
	expect(previousOwnerId).toBeTruthy();

	await page.getByRole('button', { name: /Open Box Menu for/ }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(page).toHaveURL(/\/boxes$/);
	await expectBoxesReady(page);
	const storageGrid = page.getByRole('grid', { name: 'Pokemon Storage Box 01' });
	await expect(storageGrid).toBeVisible();
	const preMenuSlot = storageGrid.getByRole('gridcell').first();
	await preMenuSlot.focus();
	await chooseMainMenu(page, 'Backup Browser');
	browser = page.getByRole('dialog', { name: 'Backup Browser' });
	await expect(browser).toBeVisible();
	await expect(storageGrid).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(preMenuSlot).toBeFocused();
	await chooseMainMenu(page, 'Backup Browser');
	await expect(browser).toBeVisible();
	await browser.locator('article').first().getByRole('button', { name: 'Restore' }).click();
	await browser.locator('#backup-browser-confirm-restore').click();
	await expect(browser).toBeHidden();
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(storageGrid).toBeVisible();
	await expect(preMenuSlot).toBeFocused();
	await chooseMainMenu(page, 'Backup Browser');
	await expect(browser).toBeVisible();

	await browser
		.locator('article')
		.filter({ hasText: 'Manual' })
		.first()
		.getByRole('button', { name: 'Keep as Save File' })
		.click();
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(boxesRoute).toHaveAttribute('data-active-save-file-id', /.+/);
	await expect(boxesRoute).not.toHaveAttribute('data-active-save-file-id', previousOwnerId!);
	await expect(
		page.getByRole('button', { name: /Open Box Menu for .*011020251345\.restored\.sav/ })
	).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('#box-0-slot-0')).toBeFocused();

	await page.setViewportSize({ width: 1280, height: 800 });
	await setSafeArea(page, { top: 0, right: 0, bottom: 0, left: 0 });
	await chooseMainMenu(page, 'Settings');
	await page.getByRole('button', { name: 'Use dark theme' }).click();
	await chooseMainMenu(page, 'Trainer');
	const trainerName = page.getByLabel('Trainer name');
	await expect(trainerName).toBeVisible({ timeout: 15000 });
	await trainerName.focus();
	await chooseMainMenu(page, 'Backup Browser');
	await expect(page).toHaveURL(/\/trainer$/);
	await expect(
		page.locator('.app-shell.dark').getByRole('dialog', { name: 'Backup Browser' })
	).toBeVisible();
	await pressController(page, 'Escape');
	await expect(trainerName).toBeFocused();

	await loadRoute(page, '/boxes');
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await loadRoute(page, '/');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeHidden();
	await openBackupBrowser(page);
	await expect(page.getByRole('dialog', { name: 'Backup Browser' })).toBeVisible();
});

test('deletes an active Dirty Save File and all Backups after confirmation', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await moveFirstEmeraldBoxSlotToThirdSlot(page);
	const browser = await openBackupBrowser(page);
	await browser.getByRole('button', { name: 'Create Backup' }).click();
	await expect(browser.locator('article').filter({ hasText: 'Manual' })).toBeVisible();
	await page.keyboard.press('Escape');

	await chooseMainMenu(page, 'Saves');
	const activeCard = page.locator('.save-card.active');
	await activeCard.getByRole('button', { name: /Open Save File Menu/ }).click();
	let menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await menu.getByRole('button', { name: 'Delete from Saves' }).click();
	let saveDialog = page.getByRole('dialog', {
		name: 'Delete emerald-011020251345.sav?'
	});
	await expect(saveDialog).toBeVisible();
	await expect(saveDialog).toContainText('all of its Backups');
	await expect(saveDialog).toContainText('active Workspace');
	await expect(saveDialog).toContainText('Dirty Workspace contains unexported changes');
	await saveDialog.getByRole('button', { name: 'Keep Save File' }).click();
	menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await expect(menu.getByRole('button', { name: 'Delete from Saves' })).toBeFocused();
	await menu.getByRole('button', { name: 'Delete from Saves' }).click();
	saveDialog = page.getByRole('dialog', { name: 'Delete emerald-011020251345.sav?' });
	await saveDialog.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByText('emerald-011020251345.sav deleted.')).toBeVisible();
	await expect(page.locator('.save-card')).toHaveCount(0);
	await expect(page.locator('#saves-target-pokemon-storage')).toContainText('Pokemon Storage');
	await expect(page.locator('[data-destination-focus="saves-grid"]')).toHaveAttribute(
		'aria-activedescendant',
		'saves-target-pokemon-storage'
	);
	await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
});

test('moves an occupied box slot into an empty destination slot', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await moveFirstEmeraldBoxSlotToThirdSlot(page);
	await expect(page.locator('#box-0-slot-2')).toBeFocused();
	await expect(page.locator('.toast-error')).toHaveCount(0);
});

test('reload preserves unexported slot changes from the active workspace', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await moveFirstEmeraldBoxSlotToThirdSlot(page);
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);

	await reloadRoute(page);
	await expectActiveSaveOwner(page, 'emerald-011020251345.sav');
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for emerald-011020251345.sav' })
	).toBeVisible({ timeout: 15000 });
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-2')).toContainText('ARON');
	await expect(page.locator('.toolbar-status-strip')).toHaveCount(0);
});

test('can perform another slot mutation after the first move changes workspace bytes', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await moveFirstEmeraldBoxSlotToThirdSlot(page);
	await page.locator('#box-0-slot-1').click();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Copy', exact: true }).click();
	await page.locator('#box-0-slot-3').click();

	await expect(page.locator('#box-0-slot-3')).toContainText('ILLUMISE');
	await expect(page.locator('.toast-error')).toHaveCount(0);
});

test('copies an occupied box slot into an empty destination slot', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await expect(page.locator('#box-0-slot-3')).toContainText('ARON');
	await expect(page.locator('#box-0-slot-3')).toBeFocused();
});

test('copy keeps destination selection active and shows an error toast for occupied destinations', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await expect(page.locator('#box-0-slot-1')).toBeFocused();
	await expect(page.locator('.toast-error')).toContainText('Copy needs an empty destination Slot.');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await expect(page.locator('#box-0-slot-1')).toContainText('ILLUMISE');
});

test('clear slot cancellation and confirmation use the in-app confirmation surface', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	const backupsBefore = await backupCount(page);

	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	const slotMenu = page.getByRole('dialog', { name: 'Slot actions' });
	await expect(slotMenu.getByRole('button', { name: 'Evolve' })).toBeVisible();
	const clearCommand = slotMenu.getByRole('button', { name: 'Clear Slot' });
	await clearCommand.click();

	const confirmDialog = page.getByRole('dialog', { name: 'Clear ARON?' });
	await expect(confirmDialog).toBeVisible();
	expect(
		await confirmDialog.evaluate((dialog) =>
			dialog.getAnimations().map((animation) => animation.effect?.getTiming().duration)
		)
	).toEqual([]);
	await expect(confirmDialog).not.toContainText('Clear Slot');
	await expect(confirmDialog).toContainText('BOX1 Slot 1');
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(confirmDialog).toBeHidden();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await expect(slotMenu).toBeVisible();
	await expect(clearCommand).toBeFocused();
	await expect(slotMenu.getByRole('button', { name: 'Evolve' })).toBeVisible();
	await expect(clearCommand).toBeFocused();
	expect(await backupCount(page)).toBe(backupsBefore);

	await page.getByRole('button', { name: 'Clear Slot' }).click();
	await page.getByRole('button', { name: 'Confirm Clear' }).click();

	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	expect(await backupCount(page)).toBe(backupsBefore + 1);

	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /Recently Deleted: Recently Deleted/ }).click();
	const deleted = page.getByRole('grid', { name: 'Recently Deleted Pokemon' });
	await expect(deleted.getByRole('gridcell')).toHaveCount(1);
	await deleted.getByRole('gridcell').click();
	await page
		.getByRole('dialog', { name: 'Recently Deleted actions' })
		.getByRole('button', { name: 'Restore' })
		.click();
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /Unfiled: Unfiled/ }).click();
	await expect(
		page.getByRole('grid', { name: 'Unfiled Pokemon' }).getByRole('gridcell')
	).toHaveCount(1);
});

test('two Recently Deleted panes keep distinct focus targets and location headers', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page).toHaveURL(/\/boxes$/);
	await expectBoxesReady(page);
	await expect(page.locator('.box-pane.active-pane')).toHaveAttribute(
		'data-source-id',
		'pokemon-storage'
	);
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await page.locator('#box-0-slot-0').click();
	await page.getByRole('button', { name: 'Clear Slot' }).click();
	await page.getByRole('button', { name: 'Confirm Clear' }).click();
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /Recently Deleted: Recently Deleted/ }).click();
	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection', exact: true })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const [primary, secondary] = [page.locator('.box-pane').nth(0), page.locator('.box-pane').nth(1)];
	await secondary.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /Recently Deleted: Recently Deleted/ }).click();
	const secondaryId = await secondary.getAttribute('data-pane-id');
	expect(secondaryId).toBeTruthy();
	const secondaryCard = secondary
		.getByRole('grid', { name: 'Recently Deleted Pokemon' })
		.getByRole('gridcell');
	await expect(secondaryCard).toHaveCount(1);
	const recordId = (await secondaryCard.getAttribute('id'))?.replace(
		`virtual-record-${secondaryId}-`,
		''
	);
	expect(recordId).toBeTruthy();
	await expect(primary.locator(`#virtual-record-pane-primary-${recordId}`)).toBeVisible();
	await expect(primary.locator('#pane-primary-recently-deleted-empty')).toBeVisible();
	await expect(secondary.locator(`#${secondaryId}-recently-deleted-empty`)).toBeVisible();
	await secondaryCard.focus();
	await page.keyboard.press('ArrowLeft');
	await expect(primary).toHaveClass(/active-pane/);
	await expect(primary.locator(`#virtual-record-pane-primary-${recordId}`)).toBeFocused();
	await expect(secondary.locator(`#virtual-record-${secondaryId}-${recordId}`)).toBeVisible();
	await expect(primary.locator('#pane-primary-recently-deleted-empty')).toBeVisible();
	await expect(secondary.locator(`#${secondaryId}-recently-deleted-empty`)).toBeVisible();
	await secondary.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page.getByRole('button', { name: /All Pokemon: All Pokemon/ }).click();
	await expect(primary.locator('.location-header')).toContainText('Recently Deleted');
	await expect(secondary.locator('.location-header')).toContainText('All Pokemon');
});

test('Clear uses its Pokemon Storage owner without mutating the loaded Save File or Backup state', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	const backupsBefore = await backupCount(page);

	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Clear Slot' }).click();
	await expect(page.getByRole('dialog', { name: 'Clear ARON?' })).toContainText(
		'This removes the Pokemon from Pokemon Storage.'
	);
	await page.getByRole('button', { name: 'Confirm Clear' }).click();

	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.locator('#box-0-slot-0')).toContainText('Empty');
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	expect(await backupCount(page)).toBe(backupsBefore);

	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another' })
		.click();
	await page.getByRole('button', { name: /011020251345.sav/ }).click();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
});

test('Store Automatically keeps Record ID and starts from the last physical Storage Box after reload', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	await loadRoute(page, '/?source=pokemon-storage');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	const savesBefore = await persistedSavesStateSnapshot(page);
	const readManifest = () =>
		page.evaluate(async () => {
			const database = await new Promise<IDBDatabase>((resolve, reject) => {
				const opening = indexedDB.open('pksx-saves');
				opening.onsuccess = () => resolve(opening.result);
				opening.onerror = () => reject(opening.error);
			});
			try {
				return await new Promise<{
					boxOrder: string[];
					records: Array<{ recordId: string; placement: { storageBoxId: string; slot: number } }>;
				}>((resolve, reject) => {
					const request = database.transaction('manifest').objectStore('manifest').get('current');
					request.onsuccess = () => resolve(request.result);
					request.onerror = () => reject(request.error);
				});
			} finally {
				database.close();
			}
		});
	const original = await readManifest();
	await page.locator('#box-grid').focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Store Automatically' })
		.click();
	await expect(page.locator('#box-0-slot-1')).toContainText('ARON');
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /Box 03/ })
		.click();
	await expect(page.getByRole('heading', { name: 'Box 03' })).toBeVisible();
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /All Pokemon/ })
		.click();
	await reloadRoute(page);
	const card = page
		.getByRole('grid', { name: 'All Pokemon' })
		.getByRole('gridcell', { name: /ARON/ });
	await card.focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Store Automatically' })
		.click();
	await expect(page.locator('.toast-success').last()).toContainText('Storage Box 3, Slot 1');
	await expect(page.locator('#box-2-slot-0')).toBeFocused();
	const stored = await readManifest();
	expect(stored.boxOrder).toEqual(original.boxOrder);
	expect(stored.records).toHaveLength(1);
	expect(stored.records[0].recordId).toBe(original.records[0].recordId);
	expect(stored.records[0].placement).toEqual({ storageBoxId: stored.boxOrder[2], slot: 0 });
	expect(await persistedSavesStateSnapshot(page)).toBe(savesBefore);
});

test('Store Automatically follows physical Storage source switches and activation', async ({
	page
}) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	await reloadRoute(page);
	const primary = page.locator('.box-pane').first();
	await primary.getByRole('button', { name: /Open Box Menu for .*\.sav/ }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /011020251345\.sav/ })
		.click();
	const peer = page.locator('.box-pane').nth(1);
	const [firstBoxId, thirdBoxId] = await page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const opening = indexedDB.open('pksx-saves');
			opening.onsuccess = () => resolve(opening.result);
			opening.onerror = () => reject(opening.error);
		});
		const boxOrder = await new Promise<string[]>((resolve, reject) => {
			const request = db.transaction('manifest').objectStore('manifest').get('current');
			request.onsuccess = () => resolve(request.result.boxOrder);
			request.onerror = () => reject(request.error);
		});
		db.close();
		return [boxOrder[0], boxOrder[2]];
	});
	const lastBox = () =>
		page.evaluate(() => localStorage.getItem('pksx-last-physical-storage-box-id-v1'));
	await page.evaluate(
		(id) => localStorage.setItem('pksx-last-physical-storage-box-id-v1', id),
		thirdBoxId
	);
	await peer.getByRole('button', { name: /Open Box Menu for .*\.sav/ }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Switch' })
		.click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(page.getByRole('dialog', { name: 'Switch collection' })).toBeHidden();
	await expect(peer.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	expect(await lastBox()).toBe(firstBoxId);
	await page.evaluate(
		(id) => localStorage.setItem('pksx-last-physical-storage-box-id-v1', id),
		thirdBoxId
	);
	await primary.locator('[id$="box-0-slot-0"]').click();
	await peer.locator('[id$="box-0-slot-0"]').click();
	expect(await lastBox()).toBe(firstBoxId);
	await peer.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /All Pokemon/ })
		.click();
	expect(await lastBox()).toBe(firstBoxId);
	const card = peer.getByRole('grid', { name: 'All Pokemon' }).getByRole('gridcell', {
		name: /ARON/
	});
	await card.getByRole('button', { name: /ARON/ }).focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Store Automatically' })
		.click();
	await expect(peer.locator('[id$="box-0-slot-1"]')).toContainText('ARON');
	await expect(peer.locator('[id$="box-0-slot-1"]')).toBeFocused();
	await page.evaluate((id) => {
		localStorage.setItem('pksx-last-physical-storage-box-id-v1', id);
		localStorage.setItem('pksx-last-storage-location-v1', 'all-pokemon');
	}, thirdBoxId);
	await primary.getByRole('button', { name: /Open Box Menu for .*\.sav/ }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Switch' })
		.click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(primary.getByRole('grid', { name: 'All Pokemon' })).toBeVisible();
	expect(await lastBox()).toBe(thirdBoxId);
});

test('Store Automatically follows the active physical pane when both panes show Storage', async ({
	page
}) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	await reloadRoute(page);
	const primary = page.locator('.box-pane').first();
	await primary.getByRole('button', { name: /Open Box Menu for .*\.sav/ }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const peer = page.locator('.box-pane').nth(1);
	await expect(peer.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await primary.getByRole('button', { name: /Open Box Menu for .*\.sav/ }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Switch' })
		.click();
	await page
		.getByRole('dialog', { name: 'Switch collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	await expect(page.getByRole('dialog', { name: 'Switch collection' })).toBeHidden();
	await expect(primary.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	const lastBox = () =>
		page.evaluate(() => localStorage.getItem('pksx-last-physical-storage-box-id-v1'));
	const firstBoxId = await lastBox();
	await primary.getByRole('button', { name: 'Next Location' }).click();
	await primary.getByRole('button', { name: 'Next Location' }).click();
	await expect(primary.getByRole('heading', { name: 'Box 03' })).toBeVisible();
	expect(await lastBox()).not.toBe(firstBoxId);
	await peer.locator('[id$="box-0-slot-0"]').click();
	expect(await lastBox()).toBe(firstBoxId);
	await peer.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /All Pokemon/ })
		.click();
	expect(await lastBox()).toBe(firstBoxId);
	const card = peer.getByRole('grid', { name: 'All Pokemon' }).getByRole('gridcell', {
		name: /ARON/
	});
	await card.getByRole('button', { name: /ARON/ }).focus();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Store Automatically' })
		.click();
	await expect(peer.locator('[id$="box-0-slot-0"]')).toContainText('Empty');
	await expect(peer.locator('[id$="box-0-slot-1"]')).toContainText('ARON');
	await expect(peer.locator('[id$="box-0-slot-1"]')).toBeFocused();
});

test('Store Automatically restores virtual focus after a failed write and focuses the destination on success', async ({
	page
}) => {
	await openEmptySaves(page);
	await seedOccupiedPokemonStorageSlot(page);
	await loadRoute(page, '/?source=pokemon-storage');
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /All Pokemon/ })
		.click();
	let card = page.getByRole('grid', { name: 'All Pokemon' }).getByRole('gridcell', {
		name: /ARON/
	});
	await card.getByRole('button', { name: /ARON/ }).focus();
	await expect(card.getByRole('button', { name: /ARON/ })).toBeFocused();
	await page.keyboard.press('Enter');
	await page
		.getByRole('dialog', { name: 'Slot actions' })
		.getByRole('button', { name: 'Move to Unfiled' })
		.click();
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /Unfiled/ })
		.click();
	card = page.getByRole('grid', { name: 'Unfiled' }).getByRole('gridcell', {
		name: /ARON/
	});
	await expect(card).toBeVisible();
	await page.evaluate(() => {
		const original = IDBDatabase.prototype.transaction;
		IDBDatabase.prototype.transaction = function (names, mode, options) {
			if (
				this.name === 'pksx-saves' &&
				mode === 'readwrite' &&
				(typeof names === 'string' ? names === 'manifest' : Array.from(names).includes('manifest'))
			) {
				throw new Error('Injected catalog write failure');
			}
			return original.call(this, names, mode, options);
		};
	});
	await card.getByRole('button', { name: /ARON/ }).focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Store Automatically' }).click();
	await expect(page.locator('.toast-error').last()).toContainText('Injected catalog write failure');
	await expect(card.getByRole('button', { name: /ARON/ })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Slot actions' })).toBeVisible();
	await page.keyboard.press('Escape');
	await reloadRoute(page);
	card = page.getByRole('grid', { name: 'Unfiled' }).getByRole('gridcell', { name: /ARON/ });
	await card.getByRole('button', { name: /ARON/ }).focus();
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: 'Store Automatically' }).click();
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	await expect(page.getByRole('grid', { name: 'Unfiled' })).toHaveCount(0);
});

test('Box Menu undoes a Storage Box rename in the session', async ({ page }) => {
	await openEmptySaves(page);
	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	const menu = page.getByRole('dialog', { name: 'Box Menu' });
	const undo = menu.getByRole('button', { name: 'Undo Storage organization' });
	await expect(undo).toHaveAttribute('aria-disabled', 'true');
	await menu.getByRole('button', { name: 'Organize Storage Boxes' }).click();
	const organizer = page.locator('.organizer');
	await organizer.locator('.row').first().getByRole('button', { name: 'Rename' }).click();
	await organizer.getByRole('textbox', { name: /Name for Box 01/ }).fill('Favorites');
	await organizer.getByRole('button', { name: 'Save name' }).click();
	await expect(organizer.locator('.row').first()).toContainText('Favorites');
	await organizer.getByRole('button', { name: 'Close' }).click();
	await menu.getByRole('button', { name: 'Undo Storage organization' }).click();
	await expect(menu).toBeHidden();
	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await expect(menu.getByRole('button', { name: 'Undo Storage organization' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await reloadRoute(page);
	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await expect(menu.getByRole('button', { name: 'Undo Storage organization' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
});

test('Undo from one Storage pane refreshes both panes and returns focus', async ({ page }) => {
	await page.setViewportSize({ width: 1800, height: 900 });
	await openEmptySaves(page);
	const primary = page.locator('.box-pane').first();
	await primary.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Open another collection' })
		.click();
	await page
		.getByRole('dialog', { name: 'Open another collection' })
		.getByRole('button', { name: /Pokemon Storage/ })
		.click();
	const peer = page.locator('.box-pane').nth(1);
	await peer.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Organize Storage Boxes' })
		.click();
	const organizer = page.locator('.organizer');
	await organizer.locator('.row').first().getByRole('button', { name: 'Rename' }).click();
	await organizer.getByRole('textbox', { name: /Name for Box 01/ }).fill('Favorites');
	await organizer.getByRole('button', { name: 'Save name' }).click();
	await organizer.getByRole('button', { name: 'Close' }).click();
	await expect(primary.getByRole('heading', { name: 'Favorites' })).toBeVisible();
	await expect(peer.getByRole('heading', { name: 'Favorites' })).toBeVisible();
	await page.getByRole('button', { name: 'Dismiss Box Menu' }).click();
	await primary.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Box Menu' })
		.getByRole('button', { name: 'Undo Storage organization' })
		.click();
	await expect(primary.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expect(peer.getByRole('heading', { name: 'Box 01' })).toBeVisible();
	await expect(
		primary.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' })
	).toBeFocused();
});

test('organizes physical Storage Boxes without mixing navigation and editing', async ({ page }) => {
	await openEmptySaves(page);
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await page
		.getByRole('dialog', { name: 'Choose a Box' })
		.getByRole('button', { name: /Box 01/ })
		.click();
	await page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' }).click();
	await page.getByRole('button', { name: 'Organize Storage Boxes' }).click();
	const organizer = page.locator('.organizer');
	await expect(organizer).toBeVisible();
	await expect(organizer.getByRole('button', { name: 'Close' })).toBeFocused();
	await pressController(page, 'ArrowUp');
	await expect(organizer.getByRole('button', { name: 'Close' })).toBeFocused();
	await pressController(page, 'ArrowDown');
	await expect(
		organizer.locator('.row').first().getByRole('button', { name: 'Rename' })
	).toBeFocused();
	await expect(organizer.getByRole('button', { name: 'Delete Box 01' })).toBeDisabled();
	await organizer.getByRole('button', { name: 'Add Storage Box' }).click();
	await expect(organizer.locator('.row')).toHaveCount(2);
	await expect(organizer.getByRole('button', { name: 'Add Storage Box' })).toBeFocused();
	await pressController(page, 'ArrowDown');
	await expect(organizer.getByRole('button', { name: 'Add Storage Box' })).toBeFocused();
	await organizer.locator('.row').nth(1).getByRole('button', { name: 'Rename' }).click();
	const nameInput = organizer.getByRole('textbox', { name: /Name for Box 02/ });
	await expect(nameInput).toBeFocused();
	await nameInput.fill('FavoritesX');
	await page.keyboard.press('Backspace');
	await expect(nameInput).toHaveValue('Favorites');
	await expect(nameInput).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(
		organizer.locator('.row').nth(1).getByRole('button', { name: 'Rename' })
	).toBeFocused();
	await organizer.locator('.row').nth(1).getByRole('button', { name: 'Rename' }).click();
	await organizer.getByRole('textbox', { name: /Name for Box 02/ }).fill('Favorites');
	await organizer.getByRole('button', { name: 'Save name' }).click();
	await expect(organizer.locator('.row').nth(1)).toContainText('Favorites');
	await expect(
		organizer.locator('.row').nth(1).getByRole('button', { name: 'Rename' })
	).toBeFocused();
	await organizer.locator('.row').nth(1).getByRole('button', { name: 'Move up' }).click();
	await expect(organizer.locator('.row').first()).toContainText('Favorites');
	await expect(
		organizer.locator('.row').first().getByRole('button', { name: 'Rename' })
	).toBeFocused();
	await expect(
		page.locator('.box-pane.active-pane').getByRole('heading', { name: /Box 02/ })
	).toBeVisible();
	await organizer.getByRole('button', { name: 'Delete Box 02' }).click();
	await expect(organizer.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await pressController(page, 'Escape');
	await expect(organizer.getByRole('button', { name: 'Delete Box 02' })).toBeFocused();
	await organizer.getByRole('button', { name: 'Delete Box 02' }).click();
	await organizer.getByRole('button', { name: 'Delete Storage Box' }).click();
	await expect(organizer.locator('.row')).toHaveCount(1);
	await expect(
		organizer.locator('.row').first().getByRole('button', { name: 'Rename' })
	).toBeFocused();
	await expect(organizer.getByRole('button', { name: 'Delete Favorites' })).toBeDisabled();
	await organizer.getByRole('button', { name: 'Close' }).click();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Open Box Picker for Pokemon Storage' }).click();
	await expect(page.getByRole('dialog', { name: 'Choose a Box' })).toContainText('Favorites');
});

test('Saves opens Pokemon Storage as the focused single Boxes collection', async ({ page }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);
	await loadRoute(page, '/');

	const grid = page.getByRole('grid', { name: 'Saves collections' });
	const activeSaveFileId = (await page.locator('.save-card.active').getAttribute('id'))?.replace(
		'saves-target-',
		''
	);
	await page.getByRole('button', { name: 'Open Pokemon Storage in Boxes' }).click();

	await expect(page).toHaveURL(/\/boxes$/);
	await expect(
		page.getByRole('button', { name: 'Open Box Menu for Pokemon Storage' })
	).toBeVisible();
	await expect(page.locator('.box-pane')).toHaveCount(1);
	await expect(page.locator('#box-0-slot-0')).toBeFocused();
	const persistedActiveSaveFileId = await page.evaluate(
		() =>
			new Promise<string | null>((resolve, reject) => {
				const open = indexedDB.open('pksx-saves');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const database = open.result;
					const request = database
						.transaction('appState', 'readonly')
						.objectStore('appState')
						.get('activeSaveFileId');
					request.onerror = () => reject(request.error);
					request.onsuccess = () => {
						database.close();
						resolve((request.result as { value?: string } | undefined)?.value ?? null);
					};
				};
			})
	);
	expect(persistedActiveSaveFileId).toBe(activeSaveFileId);

	await chooseMainMenu(page, 'Saves');
	await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-pokemon-storage');
	await expect(page.locator('.save-card.active')).toContainText('emerald-011020251345.sav');
});

test('Saves uses one identity grid with internal scrolling at the landscape floor', async ({
	page
}) => {
	await openEmptySaves(page);
	await page.setViewportSize({ width: 640, height: 360 });
	await loadRoute(page, '/');
	await setSafeArea(page, { top: 12, right: 12, bottom: 12, left: 12 });

	const grid = page.getByRole('grid', { name: 'Saves collections' });
	await expect(grid).toBeFocused();
	await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-import');
	const storageCard = page.locator('#saves-target-pokemon-storage');
	await expect(storageCard).toContainText('0 Pokemon');
	await expect(storageCard).toContainText('1 Storage Box');
	await expect(storageCard).toContainText('Automatically saved by PKSX');

	const fixture = await readFile(emeraldFixturePath);
	for (const name of ['alpha.sav', 'beta.sav', 'gamma.sav', 'delta.sav']) {
		await (name === 'alpha.sav' ? importSaveThroughSaves : importSaveAsNewThroughSaves)(page, {
			name,
			mimeType: 'application/octet-stream',
			buffer: fixture
		});
	}
	await expect(page.locator('.save-card')).toHaveCount(4);
	await expect(grid).toHaveAttribute('aria-colcount', '4');
	await expect(grid).toHaveAttribute('aria-activedescendant', /saves-target-.+/);
	const floorFit = await page.locator('.saves-scrollport').evaluate((scrollport) => {
		const viewport = scrollport.getBoundingClientRect();
		const targets = Array.from(scrollport.querySelectorAll<HTMLElement>('[role="gridcell"]'));
		const importCard = scrollport.querySelector('.import-cell')?.getBoundingClientRect();
		return {
			firstFourTargetsVisible: targets
				.slice(0, 4)
				.every((target) => target.getBoundingClientRect().bottom <= viewport.bottom),
			fifthTarget: targets[4]?.id,
			fifthTargetNeedsScroll: Boolean(
				targets[4] && targets[4].getBoundingClientRect().bottom > viewport.bottom + 1
			),
			importNeedsScroll: Boolean(importCard && importCard.bottom > viewport.bottom + 1)
		};
	});
	expect(floorFit).toEqual({
		firstFourTargetsVisible: true,
		fifthTarget: 'saves-target-pokemon-storage',
		fifthTargetNeedsScroll: true,
		importNeedsScroll: true
	});
	await page.locator('#save-file-input').dispatchEvent('cancel');
	await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-import');
	await expect
		.poll(() => page.locator('.saves-scrollport').evaluate((panel) => panel.scrollTop))
		.toBeGreaterThan(0);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	await page.keyboard.press('ArrowUp');
	await expect(grid).toHaveAttribute('aria-activedescendant', /saves-target-.+/);
	await expect(grid).not.toHaveAttribute('aria-activedescendant', 'saves-target-import');
	await page.keyboard.press('ArrowDown');
	await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-import');
	await page.keyboard.press('ArrowUp');
	const targetBeforeResize = await grid.getAttribute('aria-activedescendant');
	await page.setViewportSize({ width: 360, height: 640 });
	await expect(grid).toHaveAttribute('aria-colcount', '2');
	await expect(grid).toHaveAttribute('aria-activedescendant', targetBeforeResize!);

	const scrollState = await page.locator('.saves-scrollport').evaluate((panel) => ({
		clientHeight: panel.clientHeight,
		scrollHeight: panel.scrollHeight
	}));
	expect(scrollState.scrollHeight).toBeGreaterThan(scrollState.clientHeight);
	await page.locator('.saves-scrollport').evaluate((panel) => {
		panel.scrollTop = 120;
	});
	await expect
		.poll(() => page.locator('.saves-scrollport').evaluate((panel) => panel.scrollTop))
		.toBeGreaterThan(0);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('portrait Saves keeps the document fixed and the grid at two columns', async ({ page }) => {
	await openEmptySaves(page);
	await page.setViewportSize({ width: 360, height: 640 });
	await loadRoute(page, '/');
	await setSafeArea(page, { top: 0, right: 0, bottom: 96, left: 0 });

	const fixture = await readFile(emeraldFixturePath);
	for (const name of ['alpha.sav', 'beta.sav', 'gamma.sav']) {
		await (name === 'alpha.sav' ? importSaveThroughSaves : importSaveAsNewThroughSaves)(page, {
			name,
			mimeType: 'application/octet-stream',
			buffer: fixture
		});
	}

	await expect(page.locator('.save-card')).toHaveCount(3);
	await page.evaluate(() => window.scrollTo(0, 0));
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	const mobileGutters = await page.evaluate(() => {
		const shell = document.querySelector('.app-shell')?.getBoundingClientRect();
		const panel = document.querySelector('.saves-density')?.getBoundingClientRect();

		if (!shell || !panel) {
			throw new Error('Could not measure Saves route gutters.');
		}

		return {
			left: panel.left - shell.left,
			right: shell.right - panel.right
		};
	});
	expect(Math.abs(mobileGutters.left - mobileGutters.right)).toBeLessThanOrEqual(1);
	expect(mobileGutters.left).toBeGreaterThanOrEqual(9);

	await expect
		.poll(() =>
			page.evaluate(() => ({
				innerHeight,
				gridColumns: getComputedStyle(document.querySelector('.saves-grid')!).gridTemplateColumns,
				panelOverflowY: getComputedStyle(document.querySelector('.saves-scrollport')!).overflowY,
				scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
				scrollTop: document.scrollingElement?.scrollTop ?? 0
			}))
		)
		.toMatchObject({
			panelOverflowY: 'auto',
			scrollTop: 0
		});
	const gridColumns = await page
		.locator('.saves-grid')
		.evaluate((gridElement) => getComputedStyle(gridElement).gridTemplateColumns);
	expect(gridColumns.trim().split(/\s+/)).toHaveLength(2);

	const scrollState = await page.evaluate(() => ({
		innerHeight,
		scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
		gridScrollHeight: document.querySelector('.saves-scrollport')?.scrollHeight ?? 0,
		gridClientHeight: document.querySelector('.saves-scrollport')?.clientHeight ?? 0
	}));
	expect(scrollState.scrollHeight).toBeLessThanOrEqual(scrollState.innerHeight);
	expect(scrollState.gridScrollHeight).toBeGreaterThan(scrollState.gridClientHeight);

	await page.evaluate(() => window.scrollTo(0, 480));
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
	await expect(page.getByText('Offline - all local')).toHaveCount(0);
});

test('Saves imports distinct cards, opens cards and menus, and preserves failure state', async ({
	page
}) => {
	await openEmptySaves(page);

	await chooseMainMenu(page, 'Saves');
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByRole('heading', { name: 'Saves' })).toBeVisible();
	const grid = page.getByRole('grid', { name: 'Saves collections' });
	await expect(grid).toBeFocused();

	const fixture = await readFile(emeraldFixturePath);
	await importSaveThroughSaves(page, {
		name: 'alpha.sav',
		mimeType: 'application/octet-stream',
		buffer: fixture
	});

	const alphaToast = page.locator('.toast-success').filter({
		hasText: 'alpha.sav imported and made active.'
	});
	await expect(alphaToast).toBeVisible({
		timeout: 15000
	});
	await expect(grid).toBeFocused();
	const alphaTarget = await grid.getAttribute('aria-activedescendant');
	await page.keyboard.press('ArrowLeft');
	await expect(grid).toBeFocused();
	await expect(grid).toHaveAttribute('aria-activedescendant', alphaTarget!);
	await page.keyboard.press('x');
	await expect(page.getByRole('dialog', { name: 'Save File Menu' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(grid).toBeFocused();
	await expect(page).toHaveURL(/\/$/);
	const alphaCard = page.locator('.save-card').filter({ hasText: 'alpha.sav' });
	await expect(alphaCard).toContainText('Pokemon Emerald');
	await expect(alphaCard.locator('.trainer')).toHaveText(/\S+/);
	await expect(alphaCard).toContainText('14 boxes');
	await expect(alphaCard).toContainText('7 Pokemon');
	await expect(page.locator('.save-card.active').getByText('Active')).toBeVisible();

	await expect(grid).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-pokemon-storage');
	await page.keyboard.press('x');
	await expect(page.getByRole('dialog', { name: 'Save File Menu' })).toBeHidden();
	const storageBackup = page.getByRole('dialog', { name: 'Pokemon Storage Backup' });
	await expect(storageBackup).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(storageBackup).toBeHidden();
	await expect(grid).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(grid).toHaveAttribute('aria-activedescendant', alphaTarget!);
	await page.getByRole('heading', { name: 'Saves', exact: true }).click();
	await expect(page.locator('body')).toBeFocused();
	await page.keyboard.press('x');
	await expect(page.getByRole('dialog', { name: 'Save File Menu' })).toBeVisible();
	await page.keyboard.press('Escape');
	await page.getByRole('heading', { name: 'Saves', exact: true }).click();
	await expect(page.locator('body')).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/boxes$/);
	await chooseMainMenu(page, 'Saves');
	await expect(grid).toHaveAttribute('aria-activedescendant', alphaTarget!);

	await importSaveAsNewThroughSaves(page, {
		name: 'beta.sav',
		mimeType: 'application/octet-stream',
		buffer: fixture
	});

	await expect(
		page.locator('.toast-success').filter({ hasText: 'beta.sav imported and made active.' })
	).toBeVisible({
		timeout: 15000
	});
	await expect(grid).toBeFocused();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.locator('.save-card')).toHaveCount(2);
	await expect(page.locator('.save-card.active')).toContainText('beta.sav');
	expect(
		await grid
			.getByRole('gridcell')
			.evaluateAll((cells) =>
				cells.every((cell) => cell.parentElement?.getAttribute('role') === 'row')
			)
	).toBe(true);

	const betaTarget = await grid.getAttribute('aria-activedescendant');
	const modifiedShortcutsPrevented = await page.evaluate(() => {
		const altLeft = new KeyboardEvent('keydown', {
			key: 'ArrowLeft',
			altKey: true,
			bubbles: true,
			cancelable: true
		});
		const commandX = new KeyboardEvent('keydown', {
			key: 'x',
			metaKey: true,
			bubbles: true,
			cancelable: true
		});
		window.dispatchEvent(altLeft);
		window.dispatchEvent(commandX);
		return [altLeft.defaultPrevented, commandX.defaultPrevented];
	});
	expect(modifiedShortcutsPrevented).toEqual([false, false]);
	await page.locator('#save-file-input').focus();
	await page.keyboard.press('x');
	await expect(page.getByRole('dialog', { name: 'Save File Menu' })).toBeHidden();
	await grid.focus();
	await pressController(page, 'x');
	let menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await expect(menu).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(grid).toHaveAttribute('aria-activedescendant', betaTarget!);
	await expect(grid).toBeFocused();

	await alphaCard.getByRole('button', { name: /Open Save File Menu/ }).click();
	await expect(grid).toHaveAttribute('aria-activedescendant', betaTarget!);
	menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await expect(menu.getByRole('button', { name: 'Open Trainer' })).toBeFocused();
	await page.locator('.edge-menu-backdrop:not([inert])').click({ position: { x: 8, y: 8 } });
	await expect(grid).toBeFocused();
	await expect(grid).toHaveAttribute('aria-activedescendant', betaTarget!);
	await alphaCard.getByRole('button', { name: /Open Save File Menu/ }).focus();
	await pressController(page, 'Enter');
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(page.getByRole('button', { name: 'Open Box Menu for beta.sav' })).toBeVisible();
	await chooseMainMenu(page, 'Saves');
	await expect(grid).toHaveAttribute('aria-activedescendant', betaTarget!);

	await alphaCard.getByRole('button', { name: /Open Save File Menu/ }).click();
	menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await menu.getByRole('button', { name: 'Delete' }).click();
	await page
		.getByRole('dialog', { name: 'Delete alpha.sav?' })
		.getByRole('button', { name: 'Keep Save File' })
		.click();
	await page.locator('.edge-menu-backdrop:not([inert])').click({ position: { x: 8, y: 8 } });
	await expect(grid).toHaveAttribute('aria-activedescendant', betaTarget!);
	await expect(grid).toBeFocused();

	await alphaCard.getByRole('button', { name: /Open Save File Menu/ }).click();
	menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await page.evaluate(() => {
		const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete');
		if (!descriptor?.get || !descriptor.set) throw new Error('Missing IDB completion accessors.');
		let armed = true;
		Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
			...descriptor,
			set: function (this: IDBTransaction, handler: IDBTransaction['oncomplete']) {
				if (!armed || !this.objectStoreNames.contains('saveFiles')) {
					descriptor.set!.call(this, handler);
					return;
				}
				armed = false;
				descriptor.set!.call(this, (event: Event) => {
					const testWindow = window as typeof window & {
						__pksxSaveReadHeld?: boolean;
						__pksxReleaseSaveRead?: () => void;
						__pksxSaveReadSettled?: boolean;
					};
					testWindow.__pksxSaveReadHeld = true;
					testWindow.__pksxReleaseSaveRead = () => {
						Object.defineProperty(IDBTransaction.prototype, 'oncomplete', descriptor);
						handler?.call(this, event);
						setTimeout(() => (testWindow.__pksxSaveReadSettled = true), 0);
					};
				});
			}
		});
	});
	await menu.getByRole('button', { name: 'Delete from Saves' }).click();
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window as typeof window & { __pksxSaveReadHeld?: boolean }).__pksxSaveReadHeld === true
			)
		)
		.toBe(true);
	await page.keyboard.press('Escape');
	await expect(menu).toBeHidden();
	await page.evaluate(() =>
		(window as typeof window & { __pksxReleaseSaveRead?: () => void }).__pksxReleaseSaveRead?.()
	);
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(window as typeof window & { __pksxSaveReadSettled?: boolean }).__pksxSaveReadSettled ===
					true
			)
		)
		.toBe(true);
	await expect(page.getByRole('dialog', { name: 'Delete alpha.sav?' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Open Main Menu' })).toBeVisible();

	await alphaCard.getByRole('button', { name: /Open Save File Menu/ }).click();
	menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await menu.getByRole('button', { name: 'Open Trainer' }).click();
	await expect(page).toHaveURL(/\/trainer$/);
	await loadRoute(page, '/boxes');
	await expectActiveSaveOwner(page, 'alpha.sav');

	await loadRoute(page, '/');
	await importSaveThroughSaves(
		page,
		{
			name: 'broken.sav',
			mimeType: 'application/octet-stream',
			buffer: Buffer.from([1, 2, 3, 4])
		},
		'Import failed. Current active Save File was not changed.'
	);

	await expect(
		page.getByText('Import failed. Current active Save File was not changed.')
	).toBeVisible({
		timeout: 15000
	});
	await expect(page.locator('.save-card.active')).toContainText('alpha.sav');
	await expect(page.locator('.save-card')).toHaveCount(2);
	await expect(grid).toBeFocused();

	await page.locator('.save-card').filter({ hasText: 'beta.sav' }).locator('.card-main').click();
	await expect(page).toHaveURL(/\/boxes$/);
	await expect(page.getByRole('button', { name: 'Open Box Menu for beta.sav' })).toBeVisible({
		timeout: 15_000
	});
});

test('Saves menu activates its Save File before opening Trainer or Bag', async ({ page }) => {
	await page.clock.install({ time: Date.now() });
	await installWorkspaceResponseHold(page);
	await openEmptySaves(page);
	await chooseMainMenu(page, 'Saves');
	const fixture = await readFile(emeraldFixturePath);
	await importSaveThroughSaves(page, {
		name: 'alpha.sav',
		mimeType: 'application/octet-stream',
		buffer: fixture
	});

	await expect(page.locator('.save-card')).toHaveCount(1);
	await expect(page.locator('.save-card[aria-busy="true"]')).toHaveCount(0);

	await importSaveAsNewThroughSaves(page, {
		name: 'beta.sav',
		mimeType: 'application/octet-stream',
		buffer: fixture
	});

	await expect(page.locator('.save-card')).toHaveCount(2);
	await expect(page.locator('.save-card[aria-busy="true"]')).toHaveCount(0);

	const grid = page.getByRole('grid', { name: 'Saves collections' });
	const alphaCard = page.locator('.save-card').filter({ hasText: 'alpha.sav' });
	const alphaTarget = await alphaCard.getAttribute('id');
	await grid.focus();
	await page.keyboard.press('ArrowLeft');
	await expect(grid).toHaveAttribute('aria-activedescendant', alphaTarget!);
	await page.keyboard.press('x');
	let menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await expect(menu.getByRole('button', { name: 'Open Trainer' })).toBeFocused();
	await pressController(page, 'ArrowDown');
	await expect(menu.getByRole('button', { name: 'Open Bag' })).toBeFocused();
	await pressController(page, 'ArrowUp');
	const pauseTime = await page.evaluate(() => Date.now());
	await page.clock.pauseAt(pauseTime + 1_000);
	await holdWorkspaceResponses(page, 1);
	await menu.getByRole('button', { name: 'Open Trainer' }).click();
	await expect(menu.locator('.save-file-menu')).toHaveAttribute('aria-busy', 'true');
	await waitForHeldWorkspaceResponses(page);
	const progress = menu.getByRole('status').filter({ hasText: 'Opening Save File' });
	await expect(menu.getByRole('button', { name: 'Open Trainer' })).toHaveText('Open Trainer');
	await expect(menu.getByRole('button', { name: 'Open Bag' })).toHaveText('Open Bag');
	await page.clock.runFor(499);
	await expect(progress).toHaveCount(0);
	await page.clock.runFor(1);
	await expect(progress).toBeVisible();
	await page.clock.resume();
	await releaseWorkspaceResponses(page);

	await expect(page).toHaveURL(/\/trainer$/);
	await expect(progress).toHaveCount(0);
	const trainer = page.locator('[data-destination-root="trainer"]');
	await expect(trainer).toHaveAttribute('data-initial-state', 'ready');
	await expect(trainer).toContainText('alpha.sav');
	await loadRoute(page, '/');
	await expect(alphaCard).toHaveClass(/active/);
	await alphaCard.getByRole('button', { name: /Open Save File Menu/ }).click();
	menu = page.getByRole('dialog', { name: 'Save File Menu' });
	await menu.getByRole('button', { name: 'Open Bag' }).click();
	await expect(page).toHaveURL(/\/bag$/);
	const bag = page.locator('[data-destination-root="bag"]');
	await expect(bag).toHaveAttribute('data-initial-state', 'ready');
	await expect(bag).toContainText('alpha.sav');
	await loadRoute(page, '/');
	await expect(alphaCard).toHaveClass(/active/);
	await expect(grid).toHaveAttribute('aria-activedescendant', alphaTarget!);
});

test('Saves keeps unavailable cards actionable and restores semantic focus after navigation', async ({
	page
}) => {
	await openEmptySaves(page);
	await loadRoute(page, '/');
	const fixture = await readFile(emeraldFixturePath);
	await importSaveThroughSaves(page, {
		name: 'unavailable.sav',
		mimeType: 'application/octet-stream',
		buffer: fixture
	});

	await removeSaveBytes(page, 'unavailable.sav');
	await reloadRoute(page);

	const grid = page.getByRole('grid', { name: 'Saves collections' });
	const card = page.locator('.save-card').filter({ hasText: 'unavailable.sav' });
	await expect(card).toContainText('Details unavailable', { timeout: 15_000 });
	await expect(card.locator('.file-name')).toHaveText('unavailable.sav');
	await card.getByRole('button', { name: /Open Save File Menu/ }).click();
	await expect(page.getByRole('dialog', { name: 'Save File Menu' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(grid).toBeFocused();

	await page.locator('#save-file-input').dispatchEvent('cancel');
	await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-import');
	await expect(grid).toBeFocused();
	await chooseMainMenu(page, 'Settings');
	await chooseMainMenu(page, 'Saves');
	await expect(grid).toHaveAttribute('aria-activedescendant', 'saves-target-import');
	await expect(grid).toBeFocused();

	await page.setViewportSize({ width: 1920, height: 1080 });
	await expect(grid).toHaveAttribute('aria-colcount', '5');
	await expect
		.poll(() => page.locator('.saves-density').evaluate((element) => element.clientWidth))
		.toBeLessThanOrEqual(1200);
});

test('reloads the most recent imported Save File while offline', async ({ page, context }) => {
	await openEmptySaves(page);
	await importEmeraldThroughSaves(page);

	await expect(page.locator('#box-0-slot-0')).toContainText('ARON');

	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	await reloadRoute(page);
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });

	await context.setOffline(true);
	await reloadRoute(page);

	await expectActiveSaveOwner(page, 'emerald-011020251345.sav');
	await expect(page.locator('#box-0-slot-0')).toContainText('ARON', { timeout: 15000 });
	await chooseMainMenu(page, 'Bag');
	const offlineItem = page.locator('.item-copy img').first();
	await expect(offlineItem).toHaveAttribute('src', /^\/sprites\/items\//);
	await expect
		.poll(() =>
			offlineItem.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)
		)
		.toBe(true);

	await context.setOffline(false);
});

test.describe('Owner Backups with touch', () => {
	test.use({ hasTouch: true });
	for (const height of [360, 800]) {
		test(`Saves opens owner-bound Backups at height ${height}`, async ({ page }) => {
			await page.setViewportSize({ width: 900, height });
			await openEmptySaves(page);
			await loadRoute(page, '/');
			await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
			await page.getByLabel('Import Save File', { exact: true }).setInputFiles(emeraldFixturePath);
			const emerald = page.getByRole('button', {
				name: 'Open Save File Menu for emerald-011020251345.sav',
				exact: true
			});
			await expect(emerald).toBeVisible({ timeout: 60000 });
			await emerald.tap();
			await page.getByRole('button', { name: 'Backups', exact: true }).tap();
			let browser = page.getByRole('dialog', { name: 'Backup Browser' });
			await browser.getByRole('button', { name: 'Create Backup' }).tap();
			await expect(browser.locator('article')).toHaveCount(1);
			const preview = browser.getByRole('region', { name: 'Backup preview' });
			await expect(preview).toContainText('DIXIE');
			await expect(preview).toContainText('5ː45ː26');
			await expect(preview.locator('dd').last()).toHaveText('7');
			await settleMotion(page);
			await page.screenshot({ path: '/tmp/pksx-owner-backups-' + height + '.png' });
			await page.keyboard.press('Escape');
			await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
			await page.getByLabel('Import Save File', { exact: true }).setInputFiles(platinumFixturePath);
			await expect(
				page.getByRole('button', {
					name: 'Open Save File Menu for pokemon-platinum-eu.sav',
					exact: true
				})
			).toBeVisible();
			const platinumId = await activeSaveFileId(page);
			const platinumMenu = page.getByRole('button', {
				name: 'Open Save File Menu for pokemon-platinum-eu.sav',
				exact: true
			});
			await platinumMenu.tap();
			await page.getByRole('button', { name: 'Backups', exact: true }).tap();
			const platinumBrowser = page.getByRole('dialog', { name: 'Backup Browser' });
			await platinumBrowser.getByRole('button', { name: 'Create Backup' }).tap();
			await expect(platinumBrowser.locator('article')).toHaveCount(1);
			await pressController(page, 'Escape');
			const cleanPlatinumHash = await workspaceBytesHashForFile(page, 'pokemon-platinum-eu.sav');
			await chooseMainMenu(page, 'Trainer');
			const platinumTrainer = page.getByLabel('Trainer name');
			await expect(platinumTrainer).toBeVisible();
			const originalPlatinumTrainer = await platinumTrainer.inputValue();
			await platinumTrainer.fill('DIRTY');
			await platinumTrainer.press('Enter');
			await expect
				.poll(() => workspaceBytesHashForFile(page, 'pokemon-platinum-eu.sav'))
				.not.toBeNull();
			await chooseMainMenu(page, 'Saves');
			await expect(page.locator('.save-card.active')).toContainText('DIRTY');
			const dirtyPlatinumHash = await workspaceBytesHashForFile(page, 'pokemon-platinum-eu.sav');
			expect(dirtyPlatinumHash).not.toBe(cleanPlatinumHash);
			await emerald.tap();
			await page.getByRole('button', { name: 'Backups', exact: true }).tap();
			browser = page.getByRole('dialog', { name: 'Backup Browser' });
			await expect(browser.locator('article')).toHaveCount(1);
			await expect(browser).toContainText('emerald-011020251345.sav');
			await settleMotion(page);
			await page.screenshot({ path: '/tmp/pksx-inactive-owner-' + height + '.png' });
			await browser.getByRole('button', { name: 'Create Backup' }).tap();
			await expect(browser.locator('article')).toHaveCount(2);
			await browser.getByRole('button', { name: 'Restore', exact: true }).first().tap();
			await expect(browser).toContainText('Restore this Backup?');
			await expect(browser).toContainText('This replaces the current Workspace.');
			await page.keyboard.press('Escape');
			await expect(browser).not.toContainText('Restore this Backup?');
			expect(await activeSaveFileId(page)).toBe(platinumId);
			await browser.getByRole('button', { name: 'Delete', exact: true }).first().tap();
			await browser.getByRole('button', { name: 'Delete', exact: true }).last().tap();
			await expect(browser.locator('article')).toHaveCount(1);
			expect(await activeSaveFileId(page)).toBe(platinumId);
			await page.keyboard.press('Escape');
			await page
				.getByRole('button', {
					name: 'Open Save File Menu for pokemon-platinum-eu.sav',
					exact: true
				})
				.tap();
			await page.getByRole('button', { name: 'Backups', exact: true }).tap();
			await expect(browser.locator('article')).toHaveCount(2);
			await expect(browser.locator('article').filter({ hasText: 'Manual' })).toHaveCount(1);
			await expect(browser.locator('article').filter({ hasText: 'Save File editing' })).toHaveCount(
				1
			);
			await browser.getByRole('button', { name: 'Create Backup' }).tap();
			await expect(browser.locator('article')).toHaveCount(3);
			await expect(preview.getByText('DIRTY', { exact: true })).toBeVisible();
			await settleMotion(page);
			await page.screenshot({ path: '/tmp/pksx-backup-dirty-' + height + '.png' });
			await browser
				.locator('article')
				.filter({ hasText: 'Manual' })
				.last()
				.getByRole('button', { name: 'Preview', exact: true })
				.tap();
			await expect(preview.getByText(originalPlatinumTrainer, { exact: true })).toBeVisible();
			expect(await workspaceBytesHashForFile(page, 'pokemon-platinum-eu.sav')).toBe(
				dirtyPlatinumHash
			);
			await settleMotion(page);
			await page.screenshot({ path: '/tmp/pksx-backup-original-' + height + '.png' });
			await browser.getByRole('button', { name: 'Close Backup Browser' }).tap();
			await emerald.tap();
			await page.getByRole('button', { name: 'Backups', exact: true }).tap();
			await pressController(page, 'Escape');
			await pressController(page, 'x');
			await expect(page.getByRole('dialog', { name: 'Save File Menu' })).toBeVisible();
			for (let step = 0; step < 3; step++) await pressController(page, 'ArrowDown');
			await pressController(page, 'Enter');
			await expect(browser).toContainText('emerald-011020251345.sav');
			await expect(browser.locator('article')).toHaveCount(1);
			await browser.getByRole('button', { name: 'Restore', exact: true }).tap();
			await browser.locator('#backup-browser-confirm-restore').tap();
			await expect(browser).toBeHidden();
			expect(await activeSaveFileId(page)).not.toBe(platinumId);
			expect(await workspaceBytesHashForFile(page, 'pokemon-platinum-eu.sav')).toBe(
				dirtyPlatinumHash
			);
			await chooseMainMenu(page, 'Trainer');
			await expect(page.getByLabel('Trainer name')).toHaveValue('DIXIE');
			await chooseMainMenu(page, 'Saves');
			await page.evaluate(
				() =>
					new Promise<void>((resolve, reject) => {
						const request = indexedDB.open('pksx-saves');
						request.onsuccess = () => {
							const db = request.result;
							const transaction = db.transaction('appState', 'readwrite');
							transaction.objectStore('appState').delete('activeSaveFileId');
							transaction.oncomplete = () => {
								db.close();
								resolve();
							};
							transaction.onerror = () => reject(transaction.error);
						};
						request.onerror = () => reject(request.error);
					})
			);
			await reloadRoute(page);
			await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
			await emerald.tap();
			await page.getByRole('button', { name: 'Backups', exact: true }).tap();
			await expect(browser.locator('article')).toHaveCount(1);
			await browser.getByRole('button', { name: 'Create Backup' }).tap();
			await expect(browser.locator('article')).toHaveCount(2);
			expect(await activeSaveFileId(page)).toBeNull();
			await browser.getByRole('button', { name: 'Restore', exact: true }).first().tap();
			await browser.locator('#backup-browser-confirm-restore').tap();
			await expect(browser).toBeHidden();
			expect(await activeSaveFileId(page)).not.toBeNull();
			await chooseMainMenu(page, 'Boxes');
			await expectActiveSaveOwner(page, 'emerald-011020251345.sav');
			await expect(page.locator('#box-0-slot-0')).toContainText('ARON');
			await chooseMainMenu(page, 'Saves');
			await emerald.tap();
			await page.getByRole('button', { name: 'Backups', exact: true }).tap();
			const otherPage = await page.context().newPage();
			try {
				await loadRoute(otherPage, '/');
				await expect(otherPage.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
				await otherPage
					.getByRole('button', {
						name: 'Open Save File Menu for emerald-011020251345.sav',
						exact: true
					})
					.click();
				await otherPage.getByRole('button', { name: 'Delete from Saves', exact: true }).click();
				await otherPage.getByRole('button', { name: 'Delete', exact: true }).click();
				await expect(otherPage.getByText('emerald-011020251345.sav deleted.')).toBeVisible();
			} finally {
				await otherPage.close();
			}
			await browser.getByRole('button', { name: 'Create Backup' }).tap();
			await expect(browser).toContainText('The Save File bytes are no longer available.');
			await pressController(page, 'Escape');
			const returningGrid = page.locator('[data-destination-focus="saves-grid"]');
			await expect(returningGrid).toBeFocused();
			await expect(returningGrid).toHaveAttribute(
				'aria-activedescendant',
				'saves-target-' + platinumId
			);
			await settleMotion(page);
			await page.screenshot({ path: '/tmp/pksx-owner-deleted-' + height + '.png' });
		});
	}

	test('Pokemon Box Backup preview exposes unavailable metadata without mutation', async ({
		page
	}) => {
		await page.setViewportSize({ width: 900, height: 360 });
		await openEmptySaves(page);
		await chooseMainMenu(page, 'Saves');
		await page
			.getByLabel('Import Save File', { exact: true })
			.setInputFiles(
				path.resolve('test-fixtures/save-files/pkmds-blazor/pokemon-box-ruby-sapphire.gci')
			);
		await page
			.getByRole('button', {
				name: 'Open Save File Menu for pokemon-box-ruby-sapphire.gci',
				exact: true
			})
			.tap();
		const ownerId = await activeSaveFileId(page);
		await page.getByRole('button', { name: 'Backups', exact: true }).tap();
		const browser = page.getByRole('dialog', { name: 'Backup Browser' });
		await browser.getByRole('button', { name: 'Create Backup' }).tap();
		const fields = browser.getByRole('region', { name: 'Backup preview' }).locator('dd');
		await expect(fields.nth(1)).toHaveText('Unavailable');
		await expect(fields.nth(2)).toHaveText('Unavailable');
		await expect(fields.last()).toHaveText(/^[1-9]\d*$/);
		expect(await activeSaveFileId(page)).toBe(ownerId);
		await settleMotion(page);
		await page.screenshot({ path: '/tmp/pksx-backup-unavailable.png' });
		await pressController(page, 'Escape');
		await expect(page.locator('[data-destination-focus="saves-grid"]')).toBeFocused();
	});
});
