import { afterEach, describe, expect, it } from 'vitest';
import type { BoxSlotSummary, PartySlotSummary, SaveWorkspace } from '$lib/engine';
import type { StoredSaveFile } from '$lib/pksx/saves';
import { createCleanWorkspaceState } from '$lib/pksx/backup-workflow';
import { getBoxesSession } from '$lib/pksx/boxes-session';
import {
	consumeActiveSaveAdoption,
	getCachedActiveWorkspace,
	getCachedSavesSnapshot,
	getCachedActiveWorkspaceBox,
	getActiveWorkspaceService,
	invalidateActiveWorkspaceCache,
	invalidateSavesCache,
	isCachedSavesSnapshotSeeded,
	projectCachedActiveWorkspace,
	seedSavesSnapshotFromActiveWorkspace,
	publishActiveWorkspace,
	subscribeSavesSnapshot
} from './saves-cache';

const saveFile: StoredSaveFile = {
	id: 'save-1',
	originalFileName: 'emerald.sav',
	byteLength: 4,
	importedAt: '2026-06-01T10:00:00.000Z',
	updatedAt: '2026-06-02T10:00:00.000Z'
};

const summary: SaveWorkspace['summary'] = {
	fileName: 'emerald.sav',
	saveType: 'SAV3',
	gameVersion: 'E',
	gameVersionId: 3,
	generation: 3,
	trainerName: 'CASS',
	trainerId: 41203,
	rawTrainerId: 0,
	rawSecretId: 0,
	playTime: '47:12',
	playedHours: 47,
	playedMinutes: 12,
	partyCount: 1,
	boxCount: 14,
	boxSlotCount: 30
};

const partySlot: PartySlotSummary = {
	slot: 0,
	speciesId: 304,
	form: 0,
	format: 3,
	level: 12,
	experience: 100,
	experienceProjection: null,
	nickname: 'ARON',
	isEgg: false,
	isEmpty: false,
	types: [],
	stats: [],
	moves: [],
	originalTrainerEditConstraints: {
		supported: false,
		currentName: '',
		currentTrainerId: 0,
		currentSecretId: 0,
		currentGenderId: 0,
		currentLanguageId: 0,
		maxNameLength: 0,
		minTrainerId: 0,
		maxTrainerId: 65535,
		maxSecretId: 65535,
		supportsSecretId: false,
		supportsGender: false,
		supportsLanguage: false,
		genders: [],
		languages: [],
		unsupportedReason: 'Fixture'
	},
	natureEditConstraints: {
		supported: false,
		currentNatureId: -1,
		originalNatureId: -1,
		statNatureId: -1,
		usesStatNature: false,
		options: [],
		unsupportedReason: 'Nature Editing is unavailable.'
	},
	heldItemEditConstraints: {
		supported: true,
		currentItemId: 0,
		options: [{ id: 0, name: 'No item', available: true }]
	},
	abilityEditConstraints: {
		supported: false,
		currentAbilityIndex: -1,
		options: [],
		unsupportedReason: 'Fixture'
	},
	metDataEditConstraints: {
		supported: false,
		currentLocationId: 0,
		currentMetLevel: 0,
		currentOriginGameId: 0,
		currentBallId: 0,
		minMetLevel: 0,
		maxMetLevel: 100,
		supportsMetDate: false,
		supportsOriginGame: false,
		supportsBall: false,
		locationGroups: [],
		originGames: [],
		balls: [],
		unsupportedReason: 'Fixture'
	},
	statEditConstraints: {
		supported: false,
		minIv: 0,
		maxIv: 31,
		minEv: 0,
		maxEv: 255,
		maxTotalEv: 510,
		unsupportedReason: 'Fixture'
	},
	moveSetEditConstraints: {
		supported: false,
		maxMoveSlots: 4,
		availableMoves: [],
		unsupportedReason: 'Fixture'
	},
	friendshipEditConstraints: {
		supported: true,
		fields: [{ key: 'friendship', label: 'Friendship', value: 70, min: 0, max: 255 }]
	},
	battleFields: [],
	spriteIdentity: {
		speciesId: 304,
		form: 0,
		isEgg: false,
		isShiny: false,
		displaySex: 'default'
	}
};

const boxSlot: BoxSlotSummary = {
	...partySlot,
	box: 0,
	slot: 0
};

const workspace: SaveWorkspace = {
	summary,
	partySlots: [partySlot],
	boxSlots: [boxSlot, { ...boxSlot, slot: 1, isEmpty: true, nickname: '' }],
	boxNames: { supported: true, names: ['BOX 1'], unsupportedReason: null }
};

describe('Saves cache', () => {
	afterEach(() => {
		invalidateSavesCache();
		invalidateActiveWorkspaceCache();
	});

	it('seeds a Saves snapshot from the already-loaded active workspace', () => {
		expect.assertions(6);

		const activeWorkspace = createCleanWorkspaceState({
			file: saveFile,
			bytes: new Uint8Array([1, 2, 3, 4]),
			workspace
		});

		publishActiveWorkspace(activeWorkspace);
		const seeded = seedSavesSnapshotFromActiveWorkspace([saveFile]);

		expect(seeded).not.toBeNull();
		expect(isCachedSavesSnapshotSeeded()).toBe(true);
		expect(getCachedSavesSnapshot()).toBe(seeded);
		expect(seeded?.activeSaveFileId).toBe(saveFile.id);
		expect(seeded?.saveFiles).toEqual([saveFile]);
		expect(seeded?.detailsBySaveFileId[saveFile.id]).toEqual({ status: 'loading' });
	});

	it('replays loading state and later updates to a remounted Saves subscriber', () => {
		const activeWorkspace = createCleanWorkspaceState({
			file: saveFile,
			bytes: new Uint8Array([1, 2, 3, 4]),
			workspace
		});
		publishActiveWorkspace(activeWorkspace);
		seedSavesSnapshotFromActiveWorkspace([saveFile]);

		const firstUpdates: unknown[] = [];
		const secondUpdates: unknown[] = [];
		const unsubscribeFirst = subscribeSavesSnapshot((snapshot) => firstUpdates.push(snapshot));
		unsubscribeFirst();
		const unsubscribeSecond = subscribeSavesSnapshot((snapshot) => secondUpdates.push(snapshot));

		publishActiveWorkspace(activeWorkspace);
		unsubscribeSecond();

		expect(firstUpdates).toHaveLength(1);
		expect(secondUpdates).toHaveLength(2);
		expect(secondUpdates.at(-1)).toBe(getCachedSavesSnapshot());
	});

	it('publishes an active workspace projection with its Box number', () => {
		const boxTwoWorkspace = createCleanWorkspaceState({
			file: saveFile,
			bytes: new Uint8Array([1, 2, 3, 4]),
			workspace: {
				...workspace,
				boxSlots: [{ ...boxSlot, box: 1, nickname: 'MAKUHITA' }]
			}
		});
		const observed: Array<{ box: number; nickname: string }> = [];
		const unsubscribe = getActiveWorkspaceService().subscribe((state) => {
			if (!state) return;
			observed.push({
				box: getCachedActiveWorkspaceBox(),
				nickname: state.workspace.boxSlots[0]?.nickname ?? ''
			});
		});

		publishActiveWorkspace(boxTwoWorkspace);
		unsubscribe();

		expect(observed.at(-1)).toEqual({ box: 1, nickname: 'MAKUHITA' });
	});

	it('does not seed when no active workspace is cached', () => {
		expect.assertions(2);

		expect(seedSavesSnapshotFromActiveWorkspace([saveFile])).toBeNull();
		expect(getCachedSavesSnapshot()).toBeNull();
	});
});

describe('active Workspace Box', () => {
	const otherSaveFile: StoredSaveFile = { ...saveFile, id: 'save-2' };
	const stateAtBox = (box: number, file = saveFile) =>
		createCleanWorkspaceState({
			file,
			bytes: new Uint8Array([1, 2, 3, 4]),
			workspace: { ...workspace, boxSlots: [{ ...boxSlot, box }] }
		});
	const published = () => ({
		box: getCachedActiveWorkspaceBox(),
		slotBox: getCachedActiveWorkspace()?.workspace.boxSlots[0]?.box,
		saveFileId: getCachedActiveWorkspace()?.file.id
	});

	afterEach(() => {
		invalidateSavesCache();
		invalidateActiveWorkspaceCache();
	});

	it('keeps Box 2 when the active Save File is renamed', () => {
		publishActiveWorkspace(stateAtBox(1));

		const current = getCachedActiveWorkspace()!;
		publishActiveWorkspace({ ...current, file: { ...current.file, displayName: 'Renamed' } });

		expect(published()).toEqual({ box: 1, slotBox: 1, saveFileId: saveFile.id });
		expect(getCachedActiveWorkspace()?.file.displayName).toBe('Renamed');
	});

	it('opens Box 1 of the owner when a Backup is restored from Saves', () => {
		publishActiveWorkspace(stateAtBox(1));

		const restored = stateAtBox(0, otherSaveFile);
		getBoxesSession().selectPrimary(
			{ type: 'save-file', id: otherSaveFile.id, label: 'Other', dirty: false },
			14
		);
		publishActiveWorkspace(restored, { adoptAsActiveSave: true });

		expect(published()).toEqual({ box: 0, slotBox: 0, saveFileId: otherSaveFile.id });
		expect(consumeActiveSaveAdoption(otherSaveFile.id)).toBe(true);
	});

	it('keeps the open Box when a Backup is restored from Boxes', () => {
		publishActiveWorkspace(stateAtBox(1));

		publishActiveWorkspace(stateAtBox(getCachedActiveWorkspaceBox()), { adoptAsActiveSave: false });

		expect(published()).toEqual({ box: 1, slotBox: 1, saveFileId: saveFile.id });
		expect(consumeActiveSaveAdoption(saveFile.id)).toBe(false);
	});

	it('follows a Box switch', () => {
		publishActiveWorkspace(stateAtBox(0));

		projectCachedActiveWorkspace(stateAtBox(2));

		expect(published()).toEqual({ box: 2, slotBox: 2, saveFileId: saveFile.id });
	});

	it('rejects a Box number from callers', () => {
		const state = stateAtBox(1);
		// @ts-expect-error The Box comes from the Workspace slots, never from the caller.
		expect(() => publishActiveWorkspace(state, 0)).not.toThrow();
		expect(getCachedActiveWorkspaceBox()).toBe(1);
	});
});
