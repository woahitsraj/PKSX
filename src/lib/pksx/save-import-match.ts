import type { EngineApi, SaveSummary } from '$lib/engine';
import { getSaveGameTitle } from '$lib/pksx/saves-library';
import {
	bytesEqual,
	getSaveDisplayName,
	type SavesStorage,
	type StoredSaveFile
} from '$lib/pksx/saves';

type IdentitySummary = Pick<
	SaveSummary,
	'saveType' | 'gameVersionId' | 'rawTrainerId' | 'rawSecretId'
>;

/** A stored Save File that likely is another copy of the file being imported. */
export type SaveImportMatch = {
	saveFile: StoredSaveFile;
	summary: SaveSummary;
	/** The stored imported bytes equal the incoming bytes. */
	exact: boolean;
};

export function saveImportIdentity(summary: IdentitySummary) {
	return [summary.saveType, summary.gameVersionId, summary.rawTrainerId, summary.rawSecretId].join(
		':'
	);
}

type LibraryEntry = { saveFile: StoredSaveFile; bytes: Uint8Array; summary: SaveSummary | null };
type LibrarySource = {
	storage: Pick<SavesStorage, 'listSaves' | 'getSaveBytes'>;
	engine: Pick<EngineApi, 'summarizeSave'>;
};

/** Reads every stored Save File's imported bytes and identity once, for one or many imports. */
export async function loadSaveImportLibrary({ storage, engine }: LibrarySource) {
	const library: LibraryEntry[] = [];
	for (const saveFile of await storage.listSaves()) {
		const bytes = await storage.getSaveBytes(saveFile.id);
		if (!bytes) continue;
		const summary = await engine.summarizeSave(bytes, saveFile.originalFileName ?? undefined);
		library.push({ saveFile, bytes, summary: summary.ok ? summary.value : null });
	}
	return library;
}

export function matchSaveImport(
	library: LibraryEntry[],
	bytes: Uint8Array,
	summary: SaveSummary
): SaveImportMatch[] {
	const identity = saveImportIdentity(summary);
	return library.flatMap((entry): SaveImportMatch[] =>
		bytesEqual(entry.bytes, bytes)
			? [{ saveFile: entry.saveFile, summary, exact: true }]
			: entry.summary && saveImportIdentity(entry.summary) === identity
				? [{ saveFile: entry.saveFile, summary: entry.summary, exact: false }]
				: []
	);
}

/** Checks every stored Save File's imported bytes against the incoming Save File. */
export async function findSaveImportMatches(
	input: LibrarySource & { bytes: Uint8Array; summary: SaveSummary }
) {
	return matchSaveImport(await loadSaveImportLibrary(input), input.bytes, input.summary);
}

/** Short text for a list row that names the Save Files an incoming file matches. */
export function describeSaveImportMatches(matches: SaveImportMatch[]) {
	if (!matches.length) return undefined;
	const exact = matches.find((match) => match.exact);
	return exact
		? 'Already in Saves as ' + matchName(exact.saveFile)
		: 'Another revision of ' + matches.map((match) => matchName(match.saveFile)).join(', ');
}

function matchName(saveFile: StoredSaveFile) {
	return getSaveDisplayName(saveFile) + (saveFile.hidden ? ' (hidden)' : '');
}

/** What the import dialog shows for one match. */
export type SaveImportMatchChoice = {
	id: string;
	name: string;
	fileName: string | null;
	game: string;
	trainer: string;
	exact: boolean;
	dirty: boolean;
	linked: boolean;
	hidden: boolean;
};

export function saveImportMatchChoice(
	match: SaveImportMatch,
	dirty: boolean
): SaveImportMatchChoice {
	const { saveFile, summary } = match;
	return {
		id: saveFile.id,
		name: getSaveDisplayName(saveFile),
		fileName: saveFile.originalFileName,
		game: getSaveGameTitle(summary.gameVersion),
		trainer: `${summary.trainerName || 'Unknown Trainer'} · ID ${summary.trainerId}`,
		exact: match.exact,
		dirty,
		linked: Boolean(saveFile.linkedDocumentId),
		hidden: Boolean(saveFile.hidden)
	};
}
