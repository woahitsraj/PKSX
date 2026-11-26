import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { EngineApi } from '$lib/engine';
import SavesGrid from './SavesGrid.svelte';
import { createSummonedWorkflowHost } from '$lib/pksx/summoned-workflow/host.svelte';
import {
	createEmptyPokemonStorage,
	deleteIndexedDbSaves,
	type StoredSaveFile
} from '$lib/pksx/saves';
import { deleteBrowserCatalog } from '$lib/pksx/pokemon-storage-catalog';
import {
	getSaveFileEditCoordinator,
	getSavesSnapshot,
	getSavesStorage,
	getPokemonStorageCatalog,
	ensurePokemonStorageCatalog,
	forgetSaveCardDetails,
	invalidateSavesCache
} from '$lib/pksx/saves-cache';

type CardResult = Awaited<ReturnType<EngineApi['summarizeSaveCard']>>;

const fakes = vi.hoisted(() => ({
	databaseName: 'pksx-grid-test-' + crypto.randomUUID(),
	host: null as ReturnType<typeof createSummonedWorkflowHost> | null,
	detailsRequest: null as Promise<CardResult> | null,
	mockCards: false,
	toastHost: {
		success: vi.fn(),
		error: vi.fn()
	}
}));

vi.mock('$lib/pksx/saves', async (importOriginal) => {
	const original = await importOriginal<typeof import('$lib/pksx/saves')>();
	return {
		...original,
		createSavesStorage: () =>
			new original.IndexedDbSavesStorage({ databaseName: fakes.databaseName })
	};
});
vi.mock('$lib/pksx/summoned-workflow/host.svelte', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/pksx/summoned-workflow/host.svelte')>()),
	getSummonedWorkflowHost: () => fakes.host
}));
vi.mock('$lib/pksx/toast/host.svelte', () => ({
	getToastHost: () => fakes.toastHost
}));
vi.mock('$lib/engine', async (importOriginal) => {
	const { createMockEngine } = await import('$lib/engine/mock-engine');
	return {
		...(await importOriginal<typeof import('$lib/engine')>()),
		createPkhexWorkerEngine: () => {
			const engine = createMockEngine();
			return {
				...engine,
				summarizeSaveCard: (bytes: Uint8Array, fileName?: string) =>
					fakes.mockCards && !fileName?.startsWith('missing')
						? engine.summarizeSaveCard(bytes, fileName)
						: (fakes.detailsRequest ?? Promise.resolve({ ok: false } as CardResult))
			};
		}
	};
});
vi.mock('$lib/pksx/linked-save-folders', async (original) => ({
	...(await original<typeof import('$lib/pksx/linked-save-folders')>()),
	supportsSaveFolders: () => true,
	saveFolders: {
		status: async () => ({ folders: [{ tree: 'content://fixture/tree/saves', name: 'Fixture' }] }),
		pick: async () => ({ cancelled: true }),
		unlink: async () => {},
		cancel: async () => {},
		list: async () => ({
			entries: [{ id: 'new', name: 'discovered.sav', directory: false, size: 4 }],
			truncated: false
		}),
		read: async () => ({ identity: 'fixture:new', base64: 'AQIDBA==' })
	}
}));

let component: ReturnType<typeof mount> | null = null;
let container: HTMLElement;

afterEach(async () => {
	if (component) await unmount(component);
	component = null;
	container?.remove();
	fakes.detailsRequest = null;
	fakes.mockCards = false;
	localStorage.removeItem('pksx-saves-view-v1');
	await ensurePokemonStorageCatalog();
	await deleteIndexedDbSaves(fakes.databaseName);
	await deleteIndexedDbSaves('pksx-saves');
	await deleteBrowserCatalog('pksx-pokemon-storage-catalog');
	invalidateSavesCache();
	vi.useRealTimers();
});

it.each(['save-file-menu', 'save-file-delete', 'main-menu'] as const)(
	'reconciles a missing menu target while %s owns the workflow',
	async (kind) => {
		const storage = getSavesStorage();
		const removed = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'removed.sav'
		});
		const survivor = await storage.importSave({
			bytes: new Uint8Array([2]),
			originalFileName: 'survivor.sav'
		});
		const host = createSummonedWorkflowHost();
		fakes.host = host;
		container = document.createElement('div');
		document.body.append(container);
		component = mount(SavesGrid, { target: container });
		await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(2);
		const grid = container.querySelector<HTMLElement>('#saves-grid')!;
		await expect.poll(() => document.activeElement).toBe(grid);
		container
			.querySelector<HTMLButtonElement>('[aria-label="Open Save File Menu for removed.sav"]')!
			.click();
		await tick();
		if (kind === 'save-file-delete') {
			host.openRelated(kind, { type: 'control', id: 'save-file-menu-command-2' });
		} else if (kind === 'main-menu') {
			host.closeAll();
			host.open(kind, { type: 'control', id: 'saves-grid' });
		}
		await storage.deleteSave(removed.id);
		await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(1);

		expect(host.active?.kind ?? null).toBe(kind === 'main-menu' ? 'main-menu' : null);
		expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-' + survivor.id);
		if (kind !== 'main-menu') {
			await expect.poll(() => document.activeElement).toBe(grid);
			await expect.poll(() => container.querySelector('[inert]')).toBeNull();
		}
	}
);

it('includes Pokemon Storage in grid navigation', async () => {
	fakes.host = createSummonedWorkflowHost();
	await getSavesStorage().putPokemonStorage(createEmptyPokemonStorage(4));
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });

	const grid = container.querySelector<HTMLElement>('#saves-grid')!;
	const findStorageCard = () =>
		container.querySelector<HTMLElement>('#saves-target-pokemon-storage')!;
	await expect
		.poll(() => findStorageCard().textContent?.replace(/\s+/g, ' '))
		.toContain('4 Storage Boxes');
	const storageCard = findStorageCard();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-import');
	const storageText = storageCard.textContent?.replace(/\s+/g, ' ');
	expect(storageCard.getAttribute('role')).toBe('gridcell');
	expect(storageText).toContain('0 Pokemon');
	expect(storageText).toContain('4 Storage Boxes');
	expect(storageText).toContain('Automatically saved by PKSX');

	// Pokemon Storage is before Import: above it in one column, left of it in more.
	const [back, forward] =
		grid.getAttribute('aria-colcount') === '1'
			? ['ArrowUp', 'ArrowDown']
			: ['ArrowLeft', 'ArrowRight'];
	grid.dispatchEvent(new KeyboardEvent('keydown', { key: back, bubbles: true }));
	await tick();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-pokemon-storage');
	grid.dispatchEvent(new KeyboardEvent('keydown', { key: forward, bubbles: true }));
	await tick();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-import');

	grid.dispatchEvent(new KeyboardEvent('keydown', { key: back, bubbles: true }));
	grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
	await expect.poll(() => fakes.host?.active?.kind).toBe('storage-backup-menu');
});

it('marks a Save File card busy only while its details are loading', async () => {
	let resolveDetails!: (result: CardResult) => void;
	fakes.detailsRequest = new Promise((resolve) => (resolveDetails = resolve));
	fakes.host = createSummonedWorkflowHost();
	await getSavesStorage().importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'loading.sav'
	});
	await getSavesSnapshot({ force: true });
	vi.useFakeTimers();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	flushSync();

	const card = container.querySelector<HTMLElement>('.save-card')!;
	expect(card.getAttribute('aria-busy')).toBe('true');
	expect(card.querySelector('[data-game-art="fallback"]')).not.toBeNull();
	expect(card.textContent).toContain('loading.sav');
	const progress = card.querySelector<HTMLElement>('[role="status"]')!;
	vi.advanceTimersByTime(499);
	flushSync();
	expect(progress.textContent).toBe('');
	vi.advanceTimersByTime(1);
	flushSync();
	expect(progress.textContent?.trim()).toBe('Reading loading.sav');

	resolveDetails({
		ok: true,
		error: null,
		value: {
			summary: {
				gameVersion: 'E',
				trainerName: 'CASS',
				partyCount: 0,
				boxCount: 1
			},
			pokemonCount: 0
		}
	} as unknown as CardResult);

	await expect.poll(() => card.getAttribute('aria-busy')).toBe('false');
	expect(card.querySelector('[role="status"]')).toBeNull();
	expect(card.textContent).toContain('CASS');
	expect(card.querySelector('img')?.getAttribute('src')).toBe('/game-art/emerald.webp');

	// A later session knows the game before it reads the bytes again.
	forgetSaveCardDetails();
	invalidateSavesCache();
	const snapshot = await getSavesSnapshot({ force: true });
	expect(Object.values(snapshot.detailsBySaveFileId)).toEqual([
		{ status: 'loading', gameVersion: 'E' }
	]);
});

it('sends confirmed deletion through the Save File edit coordinator', async () => {
	const storage = getSavesStorage();
	const saveFile = await storage.importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'delete-me.sav'
	});
	const deleteSave = vi.spyOn(getSaveFileEditCoordinator(), 'deleteSave');
	fakes.host = createSummonedWorkflowHost();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(1);

	container
		.querySelector<HTMLButtonElement>('[aria-label="Open Save File Menu for delete-me.sav"]')!
		.click();
	await tick();
	container.querySelector<HTMLButtonElement>('#save-file-menu-command-2')!.click();
	await expect.poll(() => container.querySelector('#save-file-delete-command-1')).not.toBeNull();
	container.querySelector<HTMLButtonElement>('#save-file-delete-command-1')!.click();

	await expect.poll(() => deleteSave).toHaveBeenCalledWith(saveFile);
	await expect.poll(() => storage.getSave(saveFile.id)).toBeNull();
});

it('starts one recovery request and ignores results after its menu closes', async () => {
	const host = createSummonedWorkflowHost();
	fakes.host = host;
	await getSavesStorage().putPokemonStorage(createEmptyPokemonStorage(1));
	await ensurePokemonStorageCatalog();
	const snapshot = { createdAt: '2026-11-01T00:00:00Z' } as Awaited<
		ReturnType<ReturnType<typeof getPokemonStorageCatalog>['preRestoreRecovery']>
	>;
	let release = () => {};
	const read = vi
		.spyOn(getPokemonStorageCatalog(), 'preRestoreRecovery')
		.mockResolvedValueOnce(snapshot)
		.mockImplementation(() => new Promise((resolve) => (release = () => resolve(snapshot))));
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	const openMenu = async () => {
		container
			.querySelector<HTMLButtonElement>('[aria-label="Open Pokemon Storage Backup Menu"]')!
			.click();
		await expect
			.poll(() => document.querySelector<HTMLButtonElement>('#storage-backup-command-2')?.disabled)
			.toBe(false);
	};
	await expect
		.poll(() => container.querySelector('[aria-label="Open Pokemon Storage Backup Menu"]'))
		.not.toBeNull();
	await openMenu();
	const recover = document.querySelector<HTMLButtonElement>('#storage-backup-command-2')!;
	recover.click();
	recover.click();
	release();
	await expect.poll(() => host.active?.kind).toBe('storage-backup-confirmation');
	expect(host.active?.returnTo?.kind).toBe('storage-backup-menu');
	expect(host.active?.returnTo?.returnTo).toBeNull();
	expect(read).toHaveBeenCalledTimes(2);

	host.closeAll();
	flushSync();
	read.mockResolvedValueOnce(snapshot);
	await openMenu();
	document.querySelector<HTMLButtonElement>('#storage-backup-command-2')!.click();
	host.closeAll();
	release();
	await tick();
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(host.active).toBeNull();
});

it('ignores backup keyboard commands while an export is pending', async () => {
	fakes.host = createSummonedWorkflowHost();
	await getSavesStorage().putPokemonStorage(createEmptyPokemonStorage(1));
	await ensurePokemonStorageCatalog();
	let finish = () => {};
	const exportArchive = vi
		.spyOn(getPokemonStorageCatalog(), 'exportArchive')
		.mockImplementation(() => new Promise((resolve) => (finish = () => resolve(new Uint8Array()))));
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	const menuButton = () =>
		container.querySelector<HTMLButtonElement>('[aria-label="Open Pokemon Storage Backup Menu"]');
	await expect.poll(menuButton).not.toBeNull();
	menuButton()!.click();
	await expect.poll(() => document.querySelector('#storage-backup-command-0')).not.toBeNull();
	const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
	press();
	await tick();
	press();
	press();
	expect(exportArchive).toHaveBeenCalledTimes(1);
	finish();
});

it('stages, cancels and applies a duplicate display name without losing target identity', async () => {
	const storage = getSavesStorage();
	const file = await storage.importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'first.sav'
	});
	const other = await storage.importSave({
		bytes: new Uint8Array([2]),
		originalFileName: 'second.sav'
	});
	await storage.renameSave(other.id, 'Adventure');
	fakes.host = createSummonedWorkflowHost();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(2);
	const rename = async () => {
		container
			.querySelector<HTMLButtonElement>('[aria-label="Open Save File Menu for first.sav"]')!
			.click();
		await tick();
		container.querySelector<HTMLButtonElement>('#save-file-menu-command-5')!.click();
		await tick();
	};
	await rename();
	let input = container.querySelector<HTMLInputElement>('#save-display-name')!;
	input.value = 'Discard me';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	Array.from(container.querySelectorAll('button'))
		.find((button) => button.textContent === 'Cancel')!
		.click();
	await tick();
	expect(await storage.getSave(file.id)).toEqual(file);
	container.querySelector<HTMLButtonElement>('#save-file-menu-command-5')!.click();
	await tick();
	input = container.querySelector<HTMLInputElement>('#save-display-name')!;
	input.value = '  Adventure  ';
	input.dispatchEvent(new Event('input', { bubbles: true }));
	await tick();
	container.querySelector<HTMLFormElement>('form')!.requestSubmit();
	await expect.poll(async () => (await storage.getSave(file.id))?.displayName).toBe('Adventure');
	await expect
		.poll(() => container.querySelector('#saves-grid')?.getAttribute('aria-activedescendant'))
		.toBe('saves-target-' + file.id);
	expect(container.querySelectorAll('[aria-label="Open Adventure in Boxes"]').length).toBe(2);
});

it('hides to a surviving neighbor and unhides back to the restored card', async () => {
	const storage = getSavesStorage();
	const first = await storage.importSave({ bytes: new Uint8Array([1]), originalFileName: 'a.sav' });
	const second = await storage.importSave({
		bytes: new Uint8Array([2]),
		originalFileName: 'b.sav'
	});
	await storage.setActiveSaveFileId(first.id);
	fakes.host = createSummonedWorkflowHost();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(2);
	const grid = container.querySelector<HTMLElement>('#saves-grid')!;
	const hide = async (file: StoredSaveFile) => {
		container
			.querySelector<HTMLButtonElement>(
				`[aria-label="Open Save File Menu for ${file.originalFileName}"]`
			)!
			.click();
		await tick();
		container.querySelector<HTMLButtonElement>('#save-file-menu-command-6')!.click();
	};
	await hide(first);
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(1);
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-' + second.id);
	await expect.poll(() => document.activeElement).toBe(grid);
	expect(await storage.getActiveSaveFileId()).toBe(first.id);
	await hide(second);
	await expect.poll(() => container.textContent).toContain('Every Save File is hidden');
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-pokemon-storage');
	container.querySelector<HTMLButtonElement>('[aria-label="Add saves"]')!.click();
	const show = page.getByRole('button', { name: /Show hidden saves/ });
	await expect.element(show).toBeVisible();
	(show.element() as HTMLButtonElement).click();
	await expect.element(page.getByRole('heading', { name: 'Hidden saves' })).toBeVisible();
	(page.getByRole('button', { name: 'Unhide b.sav' }).element() as HTMLButtonElement).click();
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(1);
	expect(fakes.host.active).toBeNull();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-' + second.id);
	expect(await storage.getSaveBytes(second.id)).toEqual(new Uint8Array([2]));
});

it('retains target identity through filtering and sorting and keeps empty-result actions reachable', async () => {
	const storage = getSavesStorage();
	const file = await storage.importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'z-last.sav'
	});
	await storage.importSave({ bytes: new Uint8Array([2]), originalFileName: 'a-first.sav' });
	fakes.host = createSummonedWorkflowHost();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(2);
	const search = container.querySelector<HTMLInputElement>('#saves-search')!;
	const filter = async (value: string) => {
		search.value = value;
		search.dispatchEvent(new Event('input', { bubbles: true }));
		await tick();
	};
	await filter('z-last');
	const grid = container.querySelector<HTMLElement>('[role="grid"]')!;
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-' + file.id);
	await filter('');
	container.querySelector<HTMLButtonElement>('[aria-label="Sort"] [aria-pressed="false"]')!.click();
	await tick();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-' + file.id);
	await filter('no-such-save');
	expect(container.querySelectorAll('.save-card').length).toBe(0);
	expect(container.textContent).toContain('filename contains');
	expect(container.querySelector('.library-count')?.textContent).toContain('0 of 2');
	expect(container.querySelector('#saves-target-import')).not.toBeNull();
	expect(container.querySelector('#saves-target-pokemon-storage')).not.toBeNull();
	expect(container.querySelector('#' + grid.getAttribute('aria-activedescendant'))).not.toBeNull();
	const clear = container.querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!;
	clear.focus();
	const arrow = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }));
	arrow('ArrowRight');
	expect(document.activeElement?.getAttribute('aria-pressed')).toBe('false');
	arrow('ArrowLeft');
	expect(document.activeElement).toBe(clear);
	clear.click();
	await tick();
	expect(document.activeElement).toBe(search);
	expect(container.querySelector('[aria-label="Clear search"]')).toBeNull();
	expect(container.querySelectorAll('.save-card').length).toBe(2);
	expect((await storage.getSave(file.id))?.lastOpenedAt).toBeUndefined();
});

it('returns pointer menus to the remembered grid target', async () => {
	const storage = getSavesStorage();
	const file = await storage.importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'menu-owner.sav'
	});
	fakes.host = createSummonedWorkflowHost();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(1);
	const grid = container.querySelector<HTMLElement>('[role="grid"]')!;
	container.querySelector<HTMLInputElement>('#save-file-input')!.dispatchEvent(new Event('cancel'));
	await tick();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-import');
	container
		.querySelector<HTMLButtonElement>('[aria-label="Open Save File Menu for menu-owner.sav"]')!
		.click();
	await tick();
	window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	await tick();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-import');
	expect((await storage.getSave(file.id))?.originalFileName).toBe('menu-owner.sav');
});

it('opens Backups for the chosen inactive Save File without activating it', async () => {
	const storage = getSavesStorage();
	const owner = await storage.importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'owner.sav'
	});
	const active = await storage.importSave({
		bytes: new Uint8Array([2]),
		originalFileName: 'active.sav'
	});
	await storage.setActiveSaveFileId(active.id);
	const host = createSummonedWorkflowHost();
	fakes.host = host;
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(2);
	container
		.querySelector<HTMLButtonElement>('[aria-label="Open Save File Menu for owner.sav"]')!
		.click();
	await tick();
	container.querySelector<HTMLButtonElement>('#save-file-menu-command-3')!.click();
	await tick();
	expect(host.active).toMatchObject({
		kind: 'backup-browser',
		backupOwner: { id: owner.id },
		launcher: { id: 'saves-grid' },
		returnTo: null
	});
	expect(container.querySelector('#saves-grid')?.getAttribute('aria-activedescendant')).toBe(
		'saves-target-' + owner.id
	);
	expect(await storage.getActiveSaveFileId()).toBe(active.id);
});

it('publishes background discovery into a mounted grid without changing selection or focus', async () => {
	const storage = getSavesStorage();
	const active = await storage.importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'active.sav'
	});
	fakes.host = createSummonedWorkflowHost();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(1);
	const grid = container.querySelector<HTMLElement>('#saves-grid')!;
	grid.focus();
	const selected = grid.getAttribute('aria-activedescendant');
	const { linkedSaveDiscovery } = await import('$lib/pksx/linked-save-folders/runtime.svelte');
	await linkedSaveDiscovery.initialize();
	await expect.poll(() => container.querySelectorAll('.save-card').length).toBe(2);
	expect(container.textContent).toContain('discovered.sav');
	expect(await storage.getActiveSaveFileId()).toBe(active.id);
	expect(grid.getAttribute('aria-activedescendant')).toBe(selected);
	expect(document.activeElement).toBe(grid);
});

it('opens Add saves with file and folder options and labels discovered saves by emulator', async () => {
	await getSavesStorage().importSave({
		bytes: new Uint8Array([1]),
		originalFileName: 'xd.gci',
		linkedDocumentId: 'fixture:xd',
		emulator: 'dolphin'
	});
	fakes.host = createSummonedWorkflowHost();
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	await expect.element(page.getByText('Dolphin', { exact: true })).toBeVisible();
	container.querySelector<HTMLButtonElement>('[aria-label="Add saves"]')!.click();
	await expect.element(page.getByRole('button', { name: /^Import file/ })).toBeVisible();
	await expect.element(page.getByRole('button', { name: /^Link folder/ })).toBeVisible();
});

it('groups Save Files by game and returns focus along the chooser chain', async () => {
	fakes.mockCards = true;
	localStorage.setItem('pksx-saves-view-v1', 'by-game');
	const host = createSummonedWorkflowHost();
	fakes.host = host;
	const storage = getSavesStorage();
	for (const [index, name] of ['a.sav', 'b.sav', 'missing.sav'].entries()) {
		await storage.importSave({ bytes: new Uint8Array([index + 1]), originalFileName: name });
	}
	container = document.createElement('div');
	document.body.append(container);
	component = mount(SavesGrid, { target: container });
	const grid = container.querySelector<HTMLElement>('#saves-grid')!;
	const key = (key: string) =>
		window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

	await expect.poll(() => container.querySelectorAll('.game-card').length).toBe(1);
	expect(container.querySelectorAll('.save-card:not(.game-card)')).toHaveLength(1);
	expect(
		container.querySelector('[aria-label="Open Save File Menu for missing.sav"]')
	).not.toBeNull();
	container.querySelector<HTMLButtonElement>('.game-card .card-main')!.click();
	await expect.poll(() => host.active?.kind).toBe('save-file-chooser');
	key('Escape');
	await expect.poll(() => host.active).toBeNull();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-game-SV');
	key('x');
	await tick();
	expect(host.active).toBeNull();
	key('Enter');
	await expect.poll(() => host.active?.kind).toBe('save-file-chooser');
	await expect.poll(() => document.activeElement?.id).toBe('save-file-chooser-row-0');
	key('ArrowDown');
	await expect.poll(() => document.activeElement?.id).toBe('save-file-chooser-row-1');
	key('x');
	await expect.poll(() => host.active?.kind).toBe('save-file-menu');
	key('Escape');
	await expect.poll(() => host.active?.kind).toBe('save-file-chooser');
	await expect.poll(() => document.activeElement?.id).toBe('save-file-chooser-row-1');
	key('Escape');
	await expect.poll(() => host.active).toBeNull();
	expect(grid.getAttribute('aria-activedescendant')).toBe('saves-target-game-SV');
});
