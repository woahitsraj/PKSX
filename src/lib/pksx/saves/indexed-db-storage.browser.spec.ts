import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bytesEqual } from './bytes';
import { deleteIndexedDbSaves, IndexedDbSavesStorage } from './indexed-db-storage';
import { createEmptyPokemonStorage } from './pokemon-storage';
import { WorkspaceRevisionConflictError } from './workspace-revision';
import { BrowserCatalogPersistence } from '$lib/pksx/pokemon-storage-catalog/browser';
import { emptyManifest, referenceFor } from '$lib/pksx/pokemon-storage-catalog/types';
import { openSavesDatabase } from './indexed-db-storage';

describe('IndexedDbSavesStorage', () => {
	let databaseName: string;
	let ids: string[];
	let storage: IndexedDbSavesStorage;

	beforeEach(() => {
		databaseName = `pksx-saves-test-${crypto.randomUUID()}`;
		ids = ['save-1', 'backup-1'];
		storage = new IndexedDbSavesStorage({
			databaseName,
			idFactory: () => {
				const id = ids.shift();
				if (!id) {
					throw new Error('Test id sequence exhausted');
				}
				return id;
			},
			now: () => '2026-05-16T12:00:00.000Z'
		});
	});

	afterEach(async () => {
		await deleteIndexedDbSaves(databaseName);
	});

	it('replaces imported bytes in place and removes the Workspace', async () => {
		const file = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'a.sav'
		});
		await storage.renameSave(file.id, 'Main');
		const workspace = await storage.putWorkspace({
			saveFileId: file.id,
			bytes: new Uint8Array([9]),
			dirty: true,
			automaticBackupCreated: false
		});
		const input = {
			saveFileId: file.id,
			expectedImportedAt: file.importedAt,
			expectedWorkspaceUpdatedAt: null,
			bytes: new Uint8Array([2, 3]),
			originalFileName: 'b.sav'
		};
		await expect(storage.replaceSave(input)).rejects.toBeInstanceOf(WorkspaceRevisionConflictError);
		const replaced = await storage.replaceSave({
			...input,
			expectedWorkspaceUpdatedAt: workspace.updatedAt
		});
		expect(replaced).toMatchObject({
			id: file.id,
			displayName: 'Main',
			originalFileName: 'b.sav',
			byteLength: 2
		});
		expect(await storage.getSaveBytes(file.id)).toEqual(new Uint8Array([2, 3]));
		expect(await storage.getWorkspace(file.id)).toBeNull();
		expect(await storage.listSaves()).toHaveLength(1);
		await expect(storage.replaceSave({ ...input, expectedImportedAt: 'stale' })).rejects.toThrow(
			'no longer available'
		);
	});

	it('keeps open history separate from import, activation and metadata changes', async () => {
		const file = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'history.sav'
		});
		await storage.setActiveSaveFileId(file.id);
		await storage.renameSave(file.id, 'History');
		expect((await storage.getSave(file.id))?.lastOpenedAt).toBeUndefined();
		const opened = await storage.recordSuccessfulOpen(file.id);
		const restarted = new IndexedDbSavesStorage({ databaseName });
		expect(opened.lastOpenedAt).toBeDefined();
		expect((await restarted.getSave(file.id))?.lastOpenedAt).toBe(opened.lastOpenedAt);
		expect(await restarted.getSaveBytes(file.id)).toEqual(new Uint8Array([1]));
	});

	it('hides and unhides without touching artifacts across restart', async () => {
		const bytes = new Uint8Array([1, 2, 3]);
		const file = await storage.importSave({ bytes, originalFileName: 'original.sav' });
		await storage.putWorkspace({
			saveFileId: file.id,
			bytes: new Uint8Array([4, 5]),
			dirty: true,
			automaticBackupCreated: false
		});
		await storage.createBackup({ saveFileId: file.id, bytes, reason: 'manual' });
		await storage.setActiveSaveFileId(file.id);
		const workspace = await storage.getWorkspace(file.id);
		const backups = await storage.listBackups(file.id);
		await storage.setSaveHidden(file.id, true);
		const restarted = new IndexedDbSavesStorage({ databaseName });
		expect(await restarted.getSave(file.id)).toEqual({ ...file, hidden: true });
		expect(await restarted.getActiveSaveFileId()).toBe(file.id);
		expect(await restarted.getWorkspace(file.id)).toEqual(workspace);
		expect(await restarted.listBackups(file.id)).toEqual(backups);
		expect(await restarted.getSaveBytes(file.id)).toEqual(bytes);
		await restarted.setSaveHidden(file.id, false);
		expect(await restarted.getSave(file.id)).toEqual({ ...file, hidden: false });
	});

	it('renames legacy metadata and resets without touching artifacts across restart', async () => {
		const bytes = new Uint8Array([1, 2, 3]);
		const file = await storage.importSave({ bytes, originalFileName: 'original.sav' });
		await storage.putWorkspace({
			saveFileId: file.id,
			bytes: new Uint8Array([4, 5]),
			dirty: true,
			automaticBackupCreated: false
		});
		await storage.createBackup({ saveFileId: file.id, bytes, reason: 'manual' });
		const workspace = await storage.getWorkspace(file.id);
		const backups = await storage.listBackups(file.id);
		await storage.renameSave(file.id, '  Adventure  ');
		const restarted = new IndexedDbSavesStorage({ databaseName });
		expect(await restarted.getSave(file.id)).toEqual({ ...file, displayName: 'Adventure' });
		expect(await restarted.getWorkspace(file.id)).toEqual(workspace);
		expect(await restarted.listBackups(file.id)).toEqual(backups);
		expect(await restarted.getSaveBytes(file.id)).toEqual(bytes);
		await expect(restarted.renameSave(file.id, '   ')).rejects.toThrow('Enter a name');
		await restarted.renameSave(file.id, null);
		expect(await restarted.getSave(file.id)).toEqual({ ...file, displayName: null });
	});

	it('imports save bytes and retrieves them unchanged', async () => {
		const importedBytes = new Uint8Array([0, 1, 2, 253, 254, 255]);

		const saveFile = await storage.importSave({
			bytes: importedBytes,
			originalFileName: 'pokemon.sav'
		});
		importedBytes[0] = 99;

		const retrievedSave = await storage.getSave(saveFile.id);
		const retrievedBytes = await storage.getSaveBytes(saveFile.id);

		expect(saveFile).toStrictEqual({
			id: 'save-1',
			originalFileName: 'pokemon.sav',
			byteLength: 6,
			importedAt: '2026-05-16T12:00:00.000Z',
			updatedAt: '2026-05-16T12:00:00.000Z'
		});
		expect(retrievedSave).toStrictEqual(saveFile);
		expect(retrievedBytes).not.toBeNull();
		expect(
			bytesEqual(retrievedBytes ?? new Uint8Array(), new Uint8Array([0, 1, 2, 253, 254, 255]))
		).toBe(true);
		await expect(storage.getActiveSaveFileId()).resolves.toBe(saveFile.id);
	});

	it('exports the original bytes for an unchanged save', async () => {
		const originalBytes = new Uint8Array([10, 20, 30, 40]);
		const saveFile = await storage.importSave({
			bytes: originalBytes,
			originalFileName: 'clean.sav'
		});

		const exportedBytes = await storage.exportSave(saveFile.id);
		exportedBytes?.set([99], 0);
		const exportedAgain = await storage.exportSave(saveFile.id);

		expect(exportedBytes).not.toBeNull();
		expect(bytesEqual(exportedBytes ?? new Uint8Array(), originalBytes)).toBe(false);
		expect(bytesEqual(exportedAgain ?? new Uint8Array(), originalBytes)).toBe(true);
	});

	it('persists workspace bytes separately from the imported save artifact', async () => {
		const originalBytes = new Uint8Array([10, 20, 30, 40]);
		const workspaceBytes = new Uint8Array([10, 99, 30, 40]);
		const saveFile = await storage.importSave({
			bytes: originalBytes,
			originalFileName: 'dirty.sav'
		});

		const storedWorkspace = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: workspaceBytes,
			dirty: true,
			automaticBackupCreated: true
		});
		workspaceBytes[1] = 55;

		const retrievedWorkspace = await storage.getWorkspace(saveFile.id);
		const originalAgain = await storage.getSaveBytes(saveFile.id);

		expect(storedWorkspace).toStrictEqual({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([10, 99, 30, 40]),
			dirty: true,
			automaticBackupCreated: true,
			updatedAt: '2026-05-16T12:00:00.000Z'
		});
		expect(retrievedWorkspace).toStrictEqual(storedWorkspace);
		expect(bytesEqual(originalAgain ?? new Uint8Array(), originalBytes)).toBe(true);
	});

	it('reconciles a Backup written again with the same stable identity', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		await storage.createBackup({
			id: 'stable-edit-backup',
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			reason: 'save-file-editing'
		});
		const reconciled = await storage.createBackup({
			id: 'stable-edit-backup',
			saveFileId: saveFile.id,
			bytes: new Uint8Array([3]),
			reason: 'save-file-editing'
		});

		expect(await storage.listBackups(saveFile.id)).toEqual([reconciled]);
		expect(await storage.getBackupBytes(reconciled.id)).toEqual(new Uint8Array([3]));
	});

	it('assigns distinct Workspace revisions when the clock does not advance', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		const first = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		const second = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});

		expect(first.updatedAt).toBe('2026-05-16T12:00:00.000Z');
		expect(second.updatedAt).toBe('2026-05-16T12:00:00.001Z');
	});

	it('rejects a Workspace write based on an obsolete persisted revision', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		const first = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		const second = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([3]),
			dirty: true,
			automaticBackupCreated: true,
			expectedUpdatedAt: first.updatedAt
		});

		await expect(
			storage.putWorkspace({
				saveFileId: saveFile.id,
				bytes: new Uint8Array([4]),
				dirty: true,
				automaticBackupCreated: true,
				expectedUpdatedAt: first.updatedAt
			})
		).rejects.toBeInstanceOf(WorkspaceRevisionConflictError);
		expect(await storage.getWorkspace(saveFile.id)).toEqual(second);
	});

	it('atomically prepares one automatic Backup and preserves it across a byte-identical Restore', async () => {
		const bytes = new Uint8Array([1, 2, 3]);
		const saveFile = await storage.importSave({ bytes, originalFileName: null });
		const first = await storage.ensureAutomaticBackup({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: null,
			reason: 'trainer-editing'
		});
		const repeated = await storage.ensureAutomaticBackup({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: first.workspace.updatedAt,
			reason: 'inventory-editing'
		});
		expect(first.established).toBe(true);
		expect(repeated).toEqual({ workspace: first.workspace, established: false });
		expect(await storage.listBackups(saveFile.id)).toEqual([
			expect.objectContaining({
				reason: 'trainer-editing',
				createdAt: '2026-05-16T12:00:00.000Z'
			})
		]);

		const restored = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes,
			dirty: false,
			automaticBackupCreated: false,
			expectedUpdatedAt: first.workspace.updatedAt
		});
		await storage.ensureAutomaticBackup({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: restored.updatedAt,
			reason: 'inventory-editing'
		});
		expect(new Set((await storage.listBackups(saveFile.id)).map(({ id }) => id)).size).toBe(2);
	});

	it('rejects obsolete automatic Backup preparation without changing Backup or Workspace state', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		const current = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});

		await expect(
			storage.ensureAutomaticBackup({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: null,
				reason: 'save-file-editing'
			})
		).rejects.toBeInstanceOf(WorkspaceRevisionConflictError);
		expect(await storage.getWorkspace(saveFile.id)).toEqual(current);
		expect(await storage.listBackups(saveFile.id)).toEqual([]);
	});

	it('commits risky Workspace bytes and their automatic Backup in one transaction', async () => {
		const original = new Uint8Array([1, 2, 3]);
		const saveFile = await storage.importSave({ bytes: original, originalFileName: null });
		const committed = await storage.commitRiskyWorkspaceMutation({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: null,
			bytes: new Uint8Array([3, 2, 1]),
			dirty: true,
			reason: 'save-file-editing'
		});

		expect(committed.backupEstablished).toBe(true);
		expect(committed.workspace).toMatchObject({
			bytes: new Uint8Array([3, 2, 1]),
			dirty: true,
			automaticBackupCreated: true
		});
		const [backup] = await storage.listBackups(saveFile.id);
		expect(backup.reason).toBe('save-file-editing');
		expect(await storage.getBackupBytes(backup.id)).toEqual(original);
	});

	it('rejects a Storage Carry changed while its Save commit waits, without Backup or Workspace writes', async () => {
		const save = await storage.importSave({ bytes: new Uint8Array([1]), originalFileName: null });
		const catalog = new BrowserCatalogPersistence(databaseName, null);
		const payload = new Uint8Array([7]);
		const reference = await referenceFor(payload, 1);
		const manifest = emptyManifest('storage-id', '2026-05-16T12:00:00.000Z', 'box-id');
		manifest.records.push({
			recordId: 'record-id',
			payload: reference,
			identityFingerprint: 'fingerprint',
			projection: {} as never,
			origin: {
				entryMode: 'imported',
				originSaveFileId: null,
				originSaveFileName: null,
				originGame: null,
				originalTrainer: null,
				trainerId: null,
				enteredAt: manifest.createdAt
			},
			placement: { storageBoxId: 'box-id', slot: 0 },
			revision: 0,
			createdAt: manifest.createdAt,
			updatedAt: manifest.updatedAt
		});
		await catalog.commit(null, manifest, [{ reference, bytes: payload }]);
		const source = {
			storageId: manifest.storageId,
			recordId: 'record-id',
			revision: 0,
			payloadId: reference.id,
			placement: { storageBoxId: 'box-id', slot: 0 }
		};
		const db = await openSavesDatabase(databaseName);
		const mutation = db.transaction('manifest', 'readwrite');
		const read = mutation.objectStore('manifest').get('current');
		const committing = storage.commitRiskyWorkspaceMutation({
			saveFileId: save.id,
			importedAt: save.importedAt,
			expectedUpdatedAt: null,
			bytes: new Uint8Array([2]),
			dirty: true,
			reason: 'pokemon-movement',
			carrySource: source
		});
		read.onsuccess = () => {
			const changed = read.result;
			changed.records[0].revision += 1;
			changed.revision += 1;
			mutation.objectStore('manifest').put(changed, 'current');
		};
		await new Promise<void>((resolve, reject) => {
			mutation.oncomplete = () => resolve();
			mutation.onerror = () => reject(mutation.error);
		});
		db.close();
		await expect(committing).rejects.toThrow('Pokemon Storage source changed.');
		expect(await storage.getWorkspace(save.id)).toBeNull();
		expect(await storage.listBackups(save.id)).toEqual([]);
		expect((await catalog.read())?.records[0].revision).toBe(1);
	});

	it('rejects an obsolete risky mutation without creating a Backup or changing Workspace bytes', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		const current = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: false,
			automaticBackupCreated: false
		});

		await expect(
			storage.commitRiskyWorkspaceMutation({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: null,
				bytes: new Uint8Array([3]),
				dirty: true,
				reason: 'save-file-editing'
			})
		).rejects.toBeInstanceOf(WorkspaceRevisionConflictError);
		expect(await storage.getWorkspace(saveFile.id)).toEqual(current);
		expect(await storage.listBackups(saveFile.id)).toEqual([]);
	});

	it('clears persisted workspace bytes for a save artifact', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1, 2, 3]),
			originalFileName: 'workspace.sav'
		});

		await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([3, 2, 1]),
			dirty: true,
			automaticBackupCreated: false
		});
		await storage.clearWorkspace(saveFile.id);

		await expect(storage.getWorkspace(saveFile.id)).resolves.toBeNull();
	});

	it('persists empty Pokemon Storage across Saves instances', async () => {
		const emptyStorage = createEmptyPokemonStorage(2, 4, () => '2026-05-16T11:00:00.000Z');
		await storage.putPokemonStorage(emptyStorage);
		emptyStorage.boxes[0]!.name = 'Changed after write';

		const reloaded = await new IndexedDbSavesStorage({ databaseName }).getPokemonStorage();

		expect(reloaded).toStrictEqual({
			...createEmptyPokemonStorage(2, 4, () => '2026-05-16T11:00:00.000Z'),
			updatedAt: '2026-05-16T12:00:00.000Z'
		});
	});

	it('rejects workspace persistence for an unknown save file', async () => {
		await expect(
			storage.putWorkspace({
				saveFileId: 'missing-save',
				bytes: new Uint8Array([1]),
				dirty: true,
				automaticBackupCreated: false
			})
		).rejects.toThrow('Cannot persist workspace for unknown save file: missing-save');
	});

	it('lists the most recently imported save first', async () => {
		ids = ['older-save', 'newer-save'];
		storage = new IndexedDbSavesStorage({
			databaseName,
			idFactory: () => {
				const id = ids.shift();
				if (!id) {
					throw new Error('Test id sequence exhausted');
				}
				return id;
			},
			now: (() => {
				const timestamps = ['2026-05-16T12:00:00.000Z', '2026-05-16T13:00:00.000Z'];
				return () => timestamps.shift() ?? '2026-05-16T14:00:00.000Z';
			})()
		});

		const older = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'older.sav'
		});
		const newer = await storage.importSave({
			bytes: new Uint8Array([2]),
			originalFileName: 'newer.sav'
		});

		await expect(storage.listSaves()).resolves.toStrictEqual([newer, older]);
	});

	it('activates an existing save and updates its opened timestamp', async () => {
		ids = ['older-save', 'newer-save'];
		storage = new IndexedDbSavesStorage({
			databaseName,
			idFactory: () => {
				const id = ids.shift();
				if (!id) {
					throw new Error('Test id sequence exhausted');
				}
				return id;
			},
			now: (() => {
				const timestamps = [
					'2026-05-16T12:00:00.000Z',
					'2026-05-16T13:00:00.000Z',
					'2026-05-16T14:00:00.000Z'
				];
				return () => timestamps.shift() ?? '2026-05-16T15:00:00.000Z';
			})()
		});

		const older = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'older.sav'
		});
		await storage.importSave({
			bytes: new Uint8Array([2]),
			originalFileName: 'newer.sav'
		});

		const activated = await storage.setActiveSaveFileId(older.id);

		expect(activated.updatedAt).toBe('2026-05-16T14:00:00.000Z');
		await expect(storage.getActiveSaveFileId()).resolves.toBe(older.id);
		await expect(storage.getSave(older.id)).resolves.toStrictEqual(activated);
	});

	it('rejects activating an unknown save file without keeping its database open', async () => {
		await expect(storage.setActiveSaveFileId('missing-save')).rejects.toThrow(
			'Cannot activate unknown save file: missing-save'
		);
		await deleteIndexedDbSaves(databaseName);
	});

	it('creates and lists backup metadata for a save file', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1, 3, 3, 7]),
			originalFileName: 'backup-source.sav'
		});

		const backup = await storage.createBackup({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([8, 6, 7, 5, 3, 0, 9]),
			reason: 'manual'
		});
		const backups = await storage.listBackups(saveFile.id);
		const backupBytes = await storage.getBackupBytes(backup.id);

		expect(backup).toStrictEqual({
			id: 'backup-1',
			saveFileId: 'save-1',
			reason: 'manual',
			byteLength: 7,
			createdAt: '2026-05-16T12:00:00.000Z'
		});
		expect(backups).toStrictEqual([backup]);
		expect(bytesEqual(backupBytes ?? new Uint8Array(), new Uint8Array([8, 6, 7, 5, 3, 0, 9]))).toBe(
			true
		);
	});

	it('rejects backup creation for an unknown save file', async () => {
		await expect(
			storage.createBackup({
				saveFileId: 'missing-save',
				bytes: new Uint8Array([1]),
				reason: 'manual'
			})
		).rejects.toThrow('Cannot create backup for unknown save file: missing-save');
	});

	it('lists newest backups first', async () => {
		ids = ['save-1', 'older-backup', 'newer-backup'];
		storage = new IndexedDbSavesStorage({
			databaseName,
			idFactory: () => {
				const id = ids.shift();
				if (!id) {
					throw new Error('Test id sequence exhausted');
				}
				return id;
			},
			now: (() => {
				const timestamps = [
					'2026-05-16T12:00:00.000Z',
					'2026-05-16T12:30:00.000Z',
					'2026-05-16T13:00:00.000Z'
				];
				return () => timestamps.shift() ?? '2026-05-16T14:00:00.000Z';
			})()
		});

		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'backup-source.sav'
		});
		const older = await storage.createBackup({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			reason: 'manual'
		});
		const newer = await storage.createBackup({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([3]),
			reason: 'pokemon-editing'
		});

		await expect(storage.listBackups(saveFile.id)).resolves.toStrictEqual([newer, older]);
	});

	it('deletes a backup metadata and bytes record', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'backup-source.sav'
		});
		const backup = await storage.createBackup({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			reason: 'manual'
		});

		await storage.deleteBackup(backup.id);

		await expect(storage.listBackups(saveFile.id)).resolves.toStrictEqual([]);
		await expect(storage.getBackupBytes(backup.id)).resolves.toBeNull();
	});

	it('deletes save metadata, bytes, backups, and moves active save when needed', async () => {
		ids = ['older-save', 'newer-save', 'backup-1'];
		storage = new IndexedDbSavesStorage({
			databaseName,
			idFactory: () => {
				const id = ids.shift();
				if (!id) {
					throw new Error('Test id sequence exhausted');
				}
				return id;
			},
			now: (() => {
				const timestamps = [
					'2026-05-16T12:00:00.000Z',
					'2026-05-16T13:00:00.000Z',
					'2026-05-16T14:00:00.000Z'
				];
				return () => timestamps.shift() ?? '2026-05-16T15:00:00.000Z';
			})()
		});

		const older = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: 'older.sav'
		});
		const newer = await storage.importSave({
			bytes: new Uint8Array([2]),
			originalFileName: 'newer.sav'
		});
		const backup = await storage.createBackup({
			saveFileId: newer.id,
			bytes: new Uint8Array([3]),
			reason: 'manual'
		});

		await storage.deleteSave(newer.id);

		await expect(storage.getSave(newer.id)).resolves.toBeNull();
		await expect(storage.getSaveBytes(newer.id)).resolves.toBeNull();
		await expect(storage.getBackupBytes(backup.id)).resolves.toBeNull();
		await expect(storage.listBackups(newer.id)).resolves.toStrictEqual([]);
		await expect(storage.getActiveSaveFileId()).resolves.toBe(older.id);
	});
});
