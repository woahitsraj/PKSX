import { beforeEach, describe, expect, it } from 'vitest';
import { bytesEqual } from './bytes';
import { stableAutomaticBackupId } from './automatic-backup';
import { CapacitorSavesStorage, type NativeFileStore } from './capacitor-storage';
import { WorkspaceRevisionConflictError } from './workspace-revision';
import { NativeCatalogPersistence } from '$lib/pksx/pokemon-storage-catalog/native';
import { emptyManifest, referenceFor } from '$lib/pksx/pokemon-storage-catalog/types';

describe('CapacitorSavesStorage', () => {
	let files: Map<string, string | Uint8Array>;
	let storage: CapacitorSavesStorage;
	let fileStore: NativeFileStore;
	let failCatalogWrites: number;
	let failBackupDeletes: number;
	let failWorkspaceReads: number;
	let failWorkspaceWrites: number;
	let failWorkspaceDeletes: number;
	let partialBackupWrites: number;
	let completeBackupWriteFailures: number;
	let deniedBackupWrites: number;
	let catalogWriteFailure: 'after' | 'partial' | null;
	let failCatalogReads: number;
	let failCatalogReadback: boolean;
	let failPayloadWrites: number;

	beforeEach(() => {
		files = new Map();
		failCatalogWrites = 0;
		failBackupDeletes = 0;
		failWorkspaceReads = 0;
		failWorkspaceWrites = 0;
		failWorkspaceDeletes = 0;
		partialBackupWrites = 0;
		completeBackupWriteFailures = 0;
		deniedBackupWrites = 0;
		catalogWriteFailure = null;
		failCatalogReads = 0;
		failCatalogReadback = false;
		failPayloadWrites = 0;
		const ids = ['save-1', 'backup-1'];
		fileStore = {
			async readText(path) {
				if (path.startsWith('catalog.') && failCatalogReads > 0) {
					failCatalogReads -= 1;
					throw new Error('catalog read unavailable');
				}
				const value = files.get(path);
				return typeof value === 'string' ? value : null;
			},
			async writeText(path, value) {
				if (path.startsWith('catalog.') && failCatalogWrites > 0) {
					failCatalogWrites -= 1;
					throw new Error('catalog unavailable');
				}
				if (path.startsWith('catalog.') && catalogWriteFailure) {
					files.set(path, catalogWriteFailure === 'after' ? value : value.slice(0, 23));
					catalogWriteFailure = null;
					if (failCatalogReadback) {
						failCatalogReadback = false;
						failCatalogReads = 1;
					}
					throw new Error('catalog acknowledgement unavailable');
				}
				files.set(path, value);
			},
			async readBytes(path) {
				if (path.startsWith('workspaces/') && failWorkspaceReads > 0) {
					failWorkspaceReads -= 1;
					throw new Error('workspace read unavailable');
				}
				const value = files.get(path);
				return value instanceof Uint8Array ? new Uint8Array(value) : null;
			},
			async writeBytes(path, value) {
				if (path.startsWith('pokemon-storage-catalog/blobs/') && failPayloadWrites > 0) {
					failPayloadWrites -= 1;
					throw new Error('payload write unavailable');
				}
				if (path.startsWith('backups/') && deniedBackupWrites > 0) {
					deniedBackupWrites -= 1;
					throw new Error('Backup write unavailable');
				}
				if (path.startsWith('backups/') && partialBackupWrites > 0) {
					partialBackupWrites -= 1;
					files.set(path, new Uint8Array(value.slice(0, 1)));
					throw new Error('partial Backup write');
				}
				files.set(path, new Uint8Array(value));
				if (path.startsWith('backups/') && completeBackupWriteFailures > 0) {
					completeBackupWriteFailures -= 1;
					throw new Error('Backup acknowledgement unavailable');
				}
				if (path.startsWith('workspaces/') && failWorkspaceWrites > 0) {
					failWorkspaceWrites -= 1;
					throw new Error('workspace write unavailable');
				}
			},
			async delete(path) {
				if (path.startsWith('backups/') && failBackupDeletes > 0) {
					failBackupDeletes -= 1;
					throw new Error('backup cleanup unavailable');
				}
				if (path.startsWith('workspaces/') && failWorkspaceDeletes > 0) {
					failWorkspaceDeletes -= 1;
					throw new Error('workspace cleanup unavailable');
				}
				files.delete(path);
			},
			async list(path) {
				return listChildren(files, path);
			}
		};
		storage = new CapacitorSavesStorage({
			fileStore,
			idFactory: () => {
				const id = ids.shift();
				if (!id) throw new Error('Test id sequence exhausted');
				return id;
			},
			now: () => '2026-05-16T12:00:00.000Z'
		});
	});

	it('keeps the active Save File when discovery imports another document in the background', async () => {
		const active = await storage.importSave({ bytes: new Uint8Array([1]) });
		await storage.importSave({
			bytes: new Uint8Array([2]),
			linkedDocumentId: 'other-document',
			activate: false
		});
		expect(await storage.getActiveSaveFileId()).toBe(active.id);
		expect(await storage.listSaves()).toHaveLength(2);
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
		const restarted = new CapacitorSavesStorage({ fileStore });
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
		const restarted = new CapacitorSavesStorage({ fileStore });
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
		const restarted = new CapacitorSavesStorage({ fileStore });
		expect(await restarted.getSave(file.id)).toEqual({ ...file, displayName: 'Adventure' });
		expect(await restarted.getWorkspace(file.id)).toEqual(workspace);
		expect(await restarted.listBackups(file.id)).toEqual(backups);
		expect(await restarted.getSaveBytes(file.id)).toEqual(bytes);
		await expect(restarted.renameSave(file.id, '   ')).rejects.toThrow('Enter a name');
		await restarted.renameSave(file.id, null);
		expect(await restarted.getSave(file.id)).toEqual({ ...file, displayName: null });
	});

	it('preserves imported, exported, and backup bytes with their metadata', async () => {
		const importedBytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
		const saveFile = await storage.importSave({
			bytes: importedBytes,
			originalFileName: 'pokemon.sav'
		});
		importedBytes[0] = 99;

		const backup = await storage.createBackup({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([8, 6, 7, 5, 3, 0, 9]),
			reason: 'manual'
		});
		const retrievedBytes = await storage.getSaveBytes(saveFile.id);
		const exportedBytes = await storage.exportSave(saveFile.id);
		const backupBytes = await storage.getBackupBytes(backup.id);

		expect(saveFile).toStrictEqual({
			id: 'save-1',
			originalFileName: 'pokemon.sav',
			byteLength: 6,
			importedAt: '2026-05-16T12:00:00.000Z',
			updatedAt: '2026-05-16T12:00:00.000Z'
		});
		expect(await storage.listBackups(saveFile.id)).toStrictEqual([backup]);
		expect(
			bytesEqual(retrievedBytes ?? new Uint8Array(), new Uint8Array([0, 1, 2, 253, 254, 255]))
		).toBe(true);
		expect(bytesEqual(exportedBytes ?? new Uint8Array(), retrievedBytes ?? new Uint8Array())).toBe(
			true
		);
		expect(bytesEqual(backupBytes ?? new Uint8Array(), new Uint8Array([8, 6, 7, 5, 3, 0, 9]))).toBe(
			true
		);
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

	it('restores Workspace bytes when catalog persistence fails', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		const persisted = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		failCatalogWrites = 1;

		await expect(
			storage.putWorkspace({
				saveFileId: saveFile.id,
				bytes: new Uint8Array([3]),
				dirty: true,
				automaticBackupCreated: true,
				expectedUpdatedAt: persisted.updatedAt
			})
		).rejects.toThrow('catalog unavailable');
		expect(await storage.getWorkspace(saveFile.id)).toEqual(persisted);
	});

	it('accepts a complete catalog write whose acknowledgement fails', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		catalogWriteFailure = 'after';

		const persisted = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});

		expect(await storage.getWorkspace(saveFile.id)).toEqual(persisted);
	});

	it('ignores a partial inactive catalog and preserves the selected generation', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		const persisted = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		catalogWriteFailure = 'partial';

		await expect(
			storage.putWorkspace({
				saveFileId: saveFile.id,
				bytes: new Uint8Array([3]),
				dirty: true,
				automaticBackupCreated: true,
				expectedUpdatedAt: persisted.updatedAt
			})
		).rejects.toThrow('catalog acknowledgement unavailable');

		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.getWorkspace(saveFile.id)).toEqual(persisted);
	});

	it('falls back only when the newest catalog envelope checksum is invalid', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		const newest = JSON.parse(files.get('catalog.0.json') as string) as { checksum: string };
		newest.checksum = '00000000';
		files.set('catalog.0.json', JSON.stringify(newest));

		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.listSaves()).toHaveLength(1);
		expect(await recreated.getWorkspace(saveFile.id)).toBeNull();
	});

	it('preserves an ambiguously acknowledged candidate for recreation', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		catalogWriteFailure = 'after';
		failCatalogReadback = true;

		await expect(
			storage.putWorkspace({
				saveFileId: saveFile.id,
				bytes: new Uint8Array([2]),
				dirty: true,
				automaticBackupCreated: false
			})
		).rejects.toThrow('catalog acknowledgement unavailable');

		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.getWorkspace(saveFile.id)).toMatchObject({
			bytes: new Uint8Array([2]),
			dirty: true
		});
	});

	it('survives a modified Workspace candidate and failed cleanup', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		const persisted = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		failWorkspaceWrites = 1;
		failWorkspaceDeletes = 1;

		await expect(
			storage.putWorkspace({
				saveFileId: saveFile.id,
				bytes: new Uint8Array([3]),
				dirty: true,
				automaticBackupCreated: true,
				expectedUpdatedAt: persisted.updatedAt
			})
		).rejects.toThrow('workspace cleanup unavailable');

		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.getWorkspace(saveFile.id)).toEqual(persisted);
		expect(workspaceRevisionPaths(files)).toHaveLength(1);
	});

	it('does not turn post-commit cleanup failure into a failed Workspace write', async () => {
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
		failWorkspaceDeletes = 1;

		const second = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([3]),
			dirty: true,
			automaticBackupCreated: true,
			expectedUpdatedAt: first.updatedAt
		});

		expect(await storage.getWorkspace(saveFile.id)).toEqual(second);
		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.getWorkspace(saveFile.id)).toEqual(second);
		expect(workspaceRevisionPaths(files)).toHaveLength(1);
	});

	it('distinguishes a malformed committed-only catalog from a fresh store', async () => {
		files.set('catalog.0.json', '{"envelopeVersion":1');
		const recreated = new CapacitorSavesStorage({ fileStore });

		await expect(recreated.listSaves()).rejects.toThrow('native Saves catalog is malformed');
	});

	it('migrates legacy Workspace bytes before the first envelope commit', async () => {
		seedLegacyWorkspace(files);
		const recreated = new CapacitorSavesStorage({
			fileStore,
			now: () => '2026-05-16T12:00:00.000Z'
		});

		await recreated.setActiveSaveFileId('legacy-save');

		expect(await recreated.getWorkspace('legacy-save')).toMatchObject({
			bytes: new Uint8Array([7, 8]),
			dirty: true
		});
		expect(files.has('workspaces/legacy-save.bin')).toBe(false);
		expect(workspaceRevisionPaths(files)).toHaveLength(1);
	});

	it('retains the legacy generation when its Workspace copy fails', async () => {
		seedLegacyWorkspace(files);
		failWorkspaceWrites = 1;
		const recreated = new CapacitorSavesStorage({ fileStore });

		await expect(recreated.setActiveSaveFileId('legacy-save')).rejects.toThrow(
			'workspace write unavailable'
		);
		expect(await recreated.getWorkspace('legacy-save')).toMatchObject({
			bytes: new Uint8Array([7, 8]),
			dirty: true
		});
		expect(files.has('catalog.json')).toBe(true);
	});

	it('cleans failed automatic Backup bytes and creates one Backup after recreation', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1, 2, 3]),
			originalFileName: null
		});
		failCatalogWrites = 1;

		await expect(
			storage.ensureAutomaticBackup({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: null,
				reason: 'inventory-editing'
			})
		).rejects.toThrow('catalog unavailable');
		expect(await storage.getWorkspace(saveFile.id)).toBeNull();
		expect(await storage.listBackups(saveFile.id)).toEqual([]);
		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toEqual([]);

		const recreated = new CapacitorSavesStorage({
			fileStore,
			now: () => '2026-05-16T12:00:00.000Z'
		});
		const prepared = await recreated.ensureAutomaticBackup({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: null,
			reason: 'inventory-editing'
		});

		expect(prepared.established).toBe(true);
		expect(await recreated.listBackups(saveFile.id)).toHaveLength(1);
		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toHaveLength(1);
	});

	it('atomically commits risky Workspace bytes with their automatic Backup', async () => {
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

		expect(committed.workspace).toMatchObject({
			bytes: new Uint8Array([3, 2, 1]),
			dirty: true,
			automaticBackupCreated: true
		});
		const [backup] = await storage.listBackups(saveFile.id);
		expect(await storage.getBackupBytes(backup.id)).toEqual(original);
	});

	it('rejects a queued Storage Carry after another catalog writer changes its source', async () => {
		const persistence = new NativeCatalogPersistence(fileStore);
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
		await persistence.commit(null, manifest, [{ reference, bytes: payload }]);
		const save = await storage.importSave({ bytes: new Uint8Array([1]), originalFileName: null });
		const changed = structuredClone(manifest);
		changed.revision += 1;
		changed.records[0].revision += 1;
		const changing = persistence.commit(0, changed, []);
		const committing = storage.commitRiskyWorkspaceMutation({
			saveFileId: save.id,
			importedAt: save.importedAt,
			expectedUpdatedAt: null,
			bytes: new Uint8Array([2]),
			dirty: true,
			reason: 'pokemon-movement',
			carrySource: {
				storageId: manifest.storageId,
				recordId: 'record-id',
				revision: 0,
				payloadId: reference.id,
				placement: { storageBoxId: 'box-id', slot: 0 }
			}
		});
		await changing;
		await expect(committing).rejects.toThrow('Pokemon Storage source changed.');
		expect(await storage.getWorkspace(save.id)).toBeNull();
		expect(await storage.listBackups(save.id)).toEqual([]);
		expect((await persistence.read())?.records[0].revision).toBe(1);
	});

	it('leaves Backup and Workspace state unchanged when a risky mutation commit fails', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1, 2, 3]),
			originalFileName: null
		});
		failCatalogWrites = 1;

		await expect(
			storage.commitRiskyWorkspaceMutation({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: null,
				bytes: new Uint8Array([3, 2, 1]),
				dirty: true,
				reason: 'save-file-editing'
			})
		).rejects.toThrow('catalog unavailable');
		expect(await storage.getWorkspace(saveFile.id)).toBeNull();
		expect(await storage.listBackups(saveFile.id)).toEqual([]);
		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toEqual([]);
	});

	it.each([
		['Workspace baseline read', () => (failWorkspaceReads = 1), 'workspace read unavailable'],
		['Workspace baseline write', () => (failWorkspaceWrites = 1), 'workspace write unavailable']
	])('cleans new Backup bytes after a failed %s', async (_label, fail, message) => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1, 2, 3]),
			originalFileName: null
		});
		const persisted = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([1, 2, 3]),
			dirty: false,
			automaticBackupCreated: false
		});
		fail();

		await expect(
			storage.ensureAutomaticBackup({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: persisted.updatedAt,
				reason: 'inventory-editing'
			})
		).rejects.toThrow(message);
		expect(await storage.getWorkspace(saveFile.id)).toEqual(persisted);
		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toEqual([]);
	});

	it('keeps the newest catalog authoritative when one Save byte file is unavailable', async () => {
		const first = await storage.importSave({ bytes: new Uint8Array([1]), originalFileName: null });
		const second = await storage.importSave({ bytes: new Uint8Array([2]), originalFileName: null });
		await storage.createBackup({
			id: 'second-backup',
			saveFileId: second.id,
			bytes: new Uint8Array([9]),
			reason: 'manual'
		});
		files.delete(`saves/${second.id}.bin`);

		const recreated = new CapacitorSavesStorage({ fileStore });
		expect((await recreated.listSaves()).map(({ id }) => id)).toEqual([first.id, second.id]);
		expect(await recreated.getSaveBytes(second.id)).toBeNull();
		expect(await recreated.listBackups(second.id)).toHaveLength(1);
		expect(files.has('backups/second-backup.bin')).toBe(true);
	});

	it('rejects missing bytes for the selected modern Workspace without using an older generation', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2, 3]),
			dirty: true,
			automaticBackupCreated: false
		});
		for (const path of workspaceRevisionPaths(files)) files.delete(path);

		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.listSaves()).toHaveLength(1);
		await expect(recreated.getWorkspace(saveFile.id)).rejects.toThrow(
			'persisted Workspace bytes are missing or truncated'
		);
	});

	it('deletes an unavailable Save whose modern Workspace and import bytes are missing', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		files.delete(`saves/${saveFile.id}.bin`);
		for (const path of workspaceRevisionPaths(files)) files.delete(path);

		await expect(storage.deleteSave(saveFile.id)).resolves.toBeUndefined();
		expect(await storage.getSave(saveFile.id)).toBeNull();
	});

	it('commits Workspace clearing before cleanup and sweeps its orphan after recreation', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1]),
			originalFileName: null
		});
		await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: new Uint8Array([2]),
			dirty: true,
			automaticBackupCreated: false
		});
		failWorkspaceDeletes = 1;

		await expect(storage.clearWorkspace(saveFile.id)).resolves.toBeUndefined();
		expect(await storage.getWorkspace(saveFile.id)).toBeNull();
		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.getWorkspace(saveFile.id)).toBeNull();
		expect(workspaceRevisionPaths(files)).toEqual([]);
	});

	it('deletes identifiable interrupted automatic Backup bytes after cleanup failure', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1, 2, 3]),
			originalFileName: null
		});
		failCatalogWrites = 1;
		failBackupDeletes = 1;

		await expect(
			storage.ensureAutomaticBackup({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: null,
				reason: 'inventory-editing'
			})
		).rejects.toThrow('backup cleanup unavailable');
		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toHaveLength(1);

		await storage.deleteSave(saveFile.id);

		expect(await storage.getSave(saveFile.id)).toBeNull();
		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toEqual([]);
	});

	it('retries one automatic Backup identity after orphan cleanup and recreation', async () => {
		const saveFile = await storage.importSave({
			bytes: new Uint8Array([1, 2, 3]),
			originalFileName: null
		});
		failCatalogWrites = 1;
		failBackupDeletes = 1;

		await expect(
			storage.ensureAutomaticBackup({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: null,
				reason: 'inventory-editing'
			})
		).rejects.toThrow('backup cleanup unavailable');
		const [orphanPath] = [...files.keys()].filter((path) => path.startsWith('backups/'));

		const recreated = new CapacitorSavesStorage({
			fileStore,
			now: () => '2026-05-16T12:00:00.000Z'
		});
		await recreated.ensureAutomaticBackup({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: null,
			reason: 'inventory-editing'
		});

		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toEqual([orphanPath]);
		expect(await recreated.listBackups(saveFile.id)).toHaveLength(1);
	});

	it('repairs a truncated uncatalogued automatic Backup on the same adapter retry', async () => {
		const baseline = new Uint8Array([1, 2, 3]);
		const saveFile = await storage.importSave({ bytes: baseline, originalFileName: null });
		const workspace = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: baseline,
			dirty: false,
			automaticBackupCreated: false
		});
		const input = {
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: workspace.updatedAt,
			reason: 'save-file-editing' as const
		};
		partialBackupWrites = 1;
		failBackupDeletes = 1;

		await expect(storage.ensureAutomaticBackup(input)).rejects.toThrow(
			'backup cleanup unavailable'
		);
		await expect(storage.ensureAutomaticBackup(input)).resolves.toMatchObject({
			established: true
		});

		const [backup] = await storage.listBackups(saveFile.id);
		expect(await storage.getBackupBytes(backup.id)).toEqual(baseline);
		expect((await storage.getWorkspace(saveFile.id))?.automaticBackupCreated).toBe(true);
		const recreated = new CapacitorSavesStorage({ fileStore });
		expect(await recreated.listBackups(saveFile.id)).toEqual([backup]);
		expect(await recreated.getBackupBytes(backup.id)).toEqual(baseline);
	});

	it('reuses a complete uncatalogued automatic Backup without a second byte write', async () => {
		const baseline = new Uint8Array([1, 2, 3]);
		const saveFile = await storage.importSave({ bytes: baseline, originalFileName: null });
		const workspace = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: baseline,
			dirty: false,
			automaticBackupCreated: false
		});
		const input = {
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: workspace.updatedAt,
			reason: 'save-file-editing' as const
		};
		completeBackupWriteFailures = 1;
		failBackupDeletes = 1;

		await expect(storage.ensureAutomaticBackup(input)).rejects.toThrow(
			'backup cleanup unavailable'
		);
		deniedBackupWrites = 1;
		await expect(storage.ensureAutomaticBackup(input)).resolves.toMatchObject({
			established: true
		});

		expect(deniedBackupWrites).toBe(1);
		const [backup] = await storage.listBackups(saveFile.id);
		expect(await storage.getBackupBytes(backup.id)).toEqual(baseline);
		expect((await storage.getWorkspace(saveFile.id))?.automaticBackupCreated).toBe(true);
	});

	it('preserves a complete pending automatic Backup through recreation and terminal deletion', async () => {
		const baseline = new Uint8Array([1, 2, 3]);
		const saveFile = await storage.importSave({ bytes: baseline, originalFileName: null });
		const workspace = await storage.putWorkspace({
			saveFileId: saveFile.id,
			bytes: baseline,
			dirty: false,
			automaticBackupCreated: false
		});
		const input = {
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: workspace.updatedAt,
			reason: 'save-file-editing' as const
		};
		completeBackupWriteFailures = 1;
		failBackupDeletes = 1;
		await expect(storage.ensureAutomaticBackup(input)).rejects.toThrow(
			'backup cleanup unavailable'
		);

		const recreated = new CapacitorSavesStorage({ fileStore });
		await recreated.listSaves();
		deniedBackupWrites = 1;
		await expect(recreated.ensureAutomaticBackup(input)).resolves.toMatchObject({
			established: true
		});
		expect(deniedBackupWrites).toBe(1);
		const [backup] = await recreated.listBackups(saveFile.id);
		expect(await recreated.getBackupBytes(backup.id)).toEqual(baseline);

		await recreated.deleteSave(saveFile.id);
		expect(await recreated.getSave(saveFile.id)).toBeNull();
		expect([...files.keys()].filter((path) => path.startsWith('backups/'))).toEqual([]);
	});

	it('lists Saves without reading Save File bytes when every Backup file is catalogued', async () => {
		await storage.importSave({ bytes: new Uint8Array([1, 2, 3]), originalFileName: null });
		const reads: string[] = [];
		const recreated = new CapacitorSavesStorage({
			fileStore: {
				...fileStore,
				readBytes: (path) => (reads.push(path), fileStore.readBytes(path))
			}
		});

		await expect(recreated.listSaves()).resolves.toHaveLength(1);
		expect(reads).toEqual([]);
	});

	it('does not overwrite mismatched bytes for a catalogued automatic Backup identity', async () => {
		const baseline = new Uint8Array([1, 2, 3]);
		const saveFile = await storage.importSave({ bytes: baseline, originalFileName: null });
		const backupId = stableAutomaticBackupId({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			persistedRevision: saveFile.importedAt,
			bytes: baseline
		});
		await storage.createBackup({
			id: backupId,
			saveFileId: saveFile.id,
			bytes: new Uint8Array([9, 9, 9]),
			reason: 'save-file-editing'
		});

		await expect(
			storage.ensureAutomaticBackup({
				saveFileId: saveFile.id,
				importedAt: saveFile.importedAt,
				expectedUpdatedAt: null,
				reason: 'save-file-editing'
			})
		).rejects.toThrow('automatic Backup bytes do not match their identity');
		expect(await storage.getBackupBytes(backupId)).toEqual(new Uint8Array([9, 9, 9]));
	});

	it('preserves reconciled automatic Backup metadata and distinguishes a byte-identical Restore', async () => {
		const bytes = new Uint8Array([4, 5, 6]);
		const saveFile = await storage.importSave({ bytes, originalFileName: null });
		const stableId = stableAutomaticBackupId({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			persistedRevision: saveFile.importedAt,
			bytes
		});
		const existing = await storage.createBackup({
			id: stableId,
			saveFileId: saveFile.id,
			bytes,
			reason: 'trainer-editing'
		});
		const first = await storage.ensureAutomaticBackup({
			saveFileId: saveFile.id,
			importedAt: saveFile.importedAt,
			expectedUpdatedAt: null,
			reason: 'inventory-editing'
		});
		expect(await storage.listBackups(saveFile.id)).toEqual([existing]);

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

		const backups = await storage.listBackups(saveFile.id);
		expect(backups).toHaveLength(2);
		expect(backups.map(({ id }) => id)).toContain(stableId);
		expect(new Set(backups.map(({ id }) => id)).size).toBe(2);
	});

	it.each(['success', 'copy', 'payload', 'backup', 'workspace', 'catalog', 'ambiguous'])(
		'commits preserved payloads through one journal boundary, %s',
		async (stage) => {
			const persistence = new NativeCatalogPersistence(fileStore);
			const original = emptyManifest('storage-id', '2026-05-16T12:00:00.000Z', 'box-id');
			await persistence.commit(null, original, []);
			const save = await storage.importSave({
				bytes: new Uint8Array([1, 2]),
				originalFileName: 'save.sav'
			});
			const payloadBytes = new Uint8Array([4, 5, 6]);
			const reference = await referenceFor(payloadBytes, 1);
			const extraBytes = new Uint8Array([7, 8, 9]);
			const extraReference = await referenceFor(extraBytes, 1);
			const recovery = {
				recordId: 'new-id',
				payload: reference,
				identityFingerprint: 'fingerprint',
				projection: {} as never,
				origin: {
					entryMode: 'deleted-from-save' as const,
					originSaveFileId: save.id,
					originSaveSlot: { zone: 'party' as const, slot: 0 },
					originSaveFileName: save.originalFileName,
					originGame: 'Emerald',
					originalTrainer: 'Trainer',
					trainerId: '1',
					enteredAt: '2026-05-16T12:00:00.000Z'
				},
				placement: null,
				revision: 0,
				createdAt: 'now',
				updatedAt: 'now'
			};
			const manifest = {
				...original,
				revision: 1,
				tombstones: [
					{
						recordId: 'new-id',
						reason: 'cleared' as const,
						destinationSaveFileId: null,
						deletedAt: '2026-05-16T12:00:00.000Z',
						revision: 1,
						recovery
					}
				]
			};
			if (stage === 'payload') failPayloadWrites = 1;
			if (stage === 'backup') deniedBackupWrites = 1;
			if (stage === 'workspace') failWorkspaceWrites = 1;
			if (stage === 'catalog') failCatalogWrites = 1;
			if (stage === 'ambiguous') {
				catalogWriteFailure = 'after';
				failCatalogReadback = true;
			}
			const committing = storage.commitPreservedSaveDeletion({
				saveFileId: save.id,
				importedAt: save.importedAt,
				expectedUpdatedAt: null,
				expectedBytes: new Uint8Array([1, 2]),
				expectedDirty: false,
				bytes: new Uint8Array([9, 9]),
				dirty: true,
				reason: 'pokemon-movement',
				expectedCatalogRevision: 0,
				manifest,
				payload: { reference, bytes: payloadBytes },
				additionalPayloads: [{ reference: extraReference, bytes: extraBytes }],
				preserveWorkspace: stage === 'copy'
			});
			if (stage === 'success' || stage === 'copy')
				await expect(committing).resolves.toMatchObject({ backupEstablished: stage !== 'copy' });
			else await expect(committing).rejects.toThrow();
			const reopened = new CapacitorSavesStorage({ fileStore });
			const reopenedCatalog = new NativeCatalogPersistence(fileStore);
			const persisted = stage === 'success' || stage === 'copy' || stage === 'ambiguous';
			expect((await reopenedCatalog.read())?.revision).toBe(persisted ? 1 : 0);
			expect(await reopened.listBackups(save.id)).toHaveLength(
				persisted && stage !== 'copy' ? 1 : 0
			);
			if (persisted) expect(await reopenedCatalog.readBlob(extraReference)).toEqual(extraBytes);
			if (persisted && stage !== 'copy')
				expect(await reopened.getWorkspace(save.id)).toMatchObject({
					dirty: true,
					bytes: new Uint8Array([9, 9])
				});
			else expect(await reopened.getWorkspace(save.id)).toBeNull();
			if (!persisted) expect(await reopened.getSaveBytes(save.id)).toEqual(new Uint8Array([1, 2]));
		}
	);
});

function listChildren(files: Map<string, string | Uint8Array>, directory: string) {
	const prefix = `${directory}/`;
	return [
		...new Set(
			[...files.keys()]
				.filter((path) => path.startsWith(prefix))
				.map((path) => path.slice(prefix.length).split('/')[0])
		)
	];
}

function workspaceRevisionPaths(files: Map<string, string | Uint8Array>) {
	return [...files.keys()].filter((path) => path.startsWith('workspaces/revisions/'));
}

function seedLegacyWorkspace(files: Map<string, string | Uint8Array>) {
	const timestamp = '2026-05-16T12:00:00.000Z';
	files.set('saves/legacy-save.bin', new Uint8Array([1]));
	files.set('workspaces/legacy-save.bin', new Uint8Array([7, 8]));
	files.set(
		'catalog.json',
		JSON.stringify({
			version: 1,
			saves: [
				{
					id: 'legacy-save',
					originalFileName: null,
					byteLength: 1,
					importedAt: timestamp,
					updatedAt: timestamp
				}
			],
			backups: [],
			workspaces: {
				'legacy-save': {
					saveFileId: 'legacy-save',
					dirty: true,
					automaticBackupCreated: false,
					updatedAt: timestamp
				}
			},
			activeSaveFileId: 'legacy-save'
		})
	);
}
