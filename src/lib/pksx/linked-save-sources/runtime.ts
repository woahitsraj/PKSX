import { Capacitor } from '@capacitor/core';
import type { StoredSaveFile } from '$lib/pksx/saves';
import { LinkedSaveSources, linkedSavesPlugin } from './index';
import {
	getCachedActiveWorkspace,
	getCachedActiveWorkspaceBox,
	getPkhexEngine,
	getSaveFileEditCoordinator,
	getSavesStorage
} from '$lib/pksx/saves-cache';

let sources: LinkedSaveSources | undefined;
export function getLinkedSaveSources() {
	return (sources ??= new LinkedSaveSources({
		storage: getSavesStorage(),
		engine: getPkhexEngine(),
		edits: getSaveFileEditCoordinator(),
		plugin: linkedSavesPlugin,
		boxForSave: (id) =>
			getCachedActiveWorkspace()?.file.id === id ? getCachedActiveWorkspaceBox() : 0
	}));
}

export function guardLinkedDelete<T>(
	file: StoredSaveFile,
	remove: () => Promise<T>,
	backupId?: string
) {
	if (Capacitor.getPlatform() !== 'android' || !file.linkedDocumentId) return remove();
	return getLinkedSaveSources().guardDelete(file, remove, backupId);
}
