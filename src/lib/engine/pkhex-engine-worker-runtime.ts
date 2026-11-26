import { parseEngineResult } from './pkhex-engine';
import type {
	SaveFileSearchProjection,
	BoxSlotSummary,
	EngineResult,
	EngineVersion,
	LegalityReport,
	PartySlotSummary,
	AutoLegalPreview,
	PokemonActionPreview,
	PokemonActionResult,
	PokemonCreationCatalogue,
	PokemonCreationResult,
	PokemonEditOperationResult,
	PokemonSpeciesFormEditProjection,
	PreservationPayload,
	PreservationPayloadSummary,
	PreservedPokemon,
	OutgoingLinkTrade,
	LinkTradePartnerPokemon,
	SaveFileEditOperationResult,
	SaveFileInventoryCatalogue,
	SaveCardSummary,
	SaveSummary,
	SaveWorkspace,
	SlotOperationResult,
	StoredPokemonImportResult,
	StoredPokemonActionResult,
	SerializedSave
} from './types';
import {
	createEngineWorkerProtocolError,
	createEngineWorkerResponse,
	parseEngineWorkerInitMessage,
	parseEngineWorkerRequest,
	type EngineWorkerApplySlotOperationRequest,
	type EngineWorkerApplyPokemonEditOperationRequest,
	type EngineWorkerPreviewPokemonEditOperationRequest,
	type EngineWorkerValidatePokemonEditPreviewRequest,
	type EngineWorkerCreatePokemonRequest,
	type EngineWorkerGetPokemonCreationCatalogueRequest,
	type EngineWorkerPreviewPokemonSpeciesFormEditRequest,
	type EngineWorkerApplySaveFileEditOperationRequest,
	type EngineWorkerGetSaveFileInventoryCatalogueRequest,
	type EngineWorkerImportStoredPokemonRequest,
	type EngineWorkerCheckSlotLegalityRequest,
	type EngineWorkerListSearchEntriesRequest,
	type EngineWorkerPreviewPokemonActionsRequest,
	type EngineWorkerApplyPokemonActionRequest,
	type EngineWorkerPreviewStoredPokemonActionsRequest,
	type EngineWorkerApplyStoredPokemonActionRequest,
	type EngineWorkerCreatePreservationPayloadRequest,
	type EngineWorkerForkPreservationPayloadRequest,
	type EngineWorkerReplacePreservationPayloadCurrentRequest,
	type EngineWorkerReadPreservationPayloadRequest,
	type EngineWorkerProjectPreservationPayloadRequest,
	type EngineWorkerPrepareOutgoingLinkTradeRequest,
	type EngineWorkerReadLinkTradePartnerPokemonRequest,
	type EngineWorkerLoadSaveWorkspaceRequest,
	type EngineWorkerLoadSlotEditDataRequest,
	type EngineWorkerListBoxSlotsRequest,
	type EngineWorkerMessage,
	type EngineWorkerRequest,
	type EngineWorkerSerializeSaveRequest,
	type EngineWorkerStatusMessage,
	type EngineWorkerSummarizeSaveRequest,
	type EngineWorkerSummarizeSaveCardRequest
} from './worker-protocol';

export type DotnetPkhexEngineExports = {
	GetVersionJson(): string;
	ParseSaveSmoke(bytes: Uint8Array, fileName?: string): string;
	SummarizeSaveCardJson?(bytes: Uint8Array, fileName?: string): string;
	ListBoxSmoke(bytes: Uint8Array, fileName: string | undefined, box: number): string;
	LoadSaveWorkspaceJson(bytes: Uint8Array, fileName: string | undefined, box: number): string;
	SerializeSaveJson(bytes: Uint8Array, fileName?: string): string;
	ApplySlotOperationJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		operationJson: string
	): string;
	ApplyPokemonEditOperationJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		operationJson: string
	): string;
	PreviewPokemonEditOperationJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		operationJson: string
	): string;
	ValidatePokemonEditPreviewJson(
		baselineBytes: Uint8Array,
		candidateBytes: Uint8Array,
		fileName: string | undefined,
		requestJson: string
	): string;
	CreatePokemonJson(bytes: Uint8Array, fileName: string | undefined, operationJson: string): string;
	GetPokemonCreationCatalogueJson?(bytes: Uint8Array, fileName: string | undefined): string;
	PreviewPokemonSpeciesFormEditJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		requestJson: string
	): string;
	ApplySaveFileEditOperationJson?(
		bytes: Uint8Array,
		fileName: string | undefined,
		operationJson: string
	): string;
	GetSaveFileInventoryCatalogueJson?(bytes: Uint8Array, fileName: string | undefined): string;
	ImportStoredPokemonJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		importJson: string
	): string;
	LoadSlotEditDataJson?(
		bytes: Uint8Array,
		fileName: string | undefined,
		sourceJson: string
	): string;
	CheckSlotLegalityJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		sourceJson: string
	): string;
	ListSaveFileSearchEntriesJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		includeLegality: boolean
	): string;
	PreviewPokemonActionsJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		sourceJson: string
	): string;
	ApplyPokemonActionJson(
		bytes: Uint8Array,
		fileName: string | undefined,
		actionJson: string
	): string;
	PreviewStoredPokemonActionsJson(entityBytesBase64: string): string;
	PreviewAutoLegalJson(bytes: Uint8Array, fileName: string | undefined, sourceJson: string): string;
	PreviewStoredAutoLegalJson(entityBytesBase64: string): string;
	ApplyStoredPokemonActionJson(entityBytesBase64: string, actionJson: string): string;
	CreatePreservationPayloadJson(entityBytes: Uint8Array): string;
	ForkPreservationPayloadJson(payloadBytes: Uint8Array): string;
	ReplacePreservationPayloadCurrentJson(payloadBytes: Uint8Array, entityBytes: Uint8Array): string;
	ReadPreservationPayloadJson(payloadBytes: Uint8Array): string;
	ProjectPreservationPayloadJson(payloadBytes: Uint8Array, targetFormat: number): string;
	PrepareOutgoingLinkTradeJson(sourceBytes: Uint8Array, requestJson: string): string;
	ReadLinkTradePartnerPokemonJson(partnerBytes: Uint8Array, destinationGame: string): string;
};

type RawSlotOperationResult = Omit<SlotOperationResult, 'bytes'> & {
	bytesBase64: string;
	byteLength: number;
};
type RawPokemonEditOperationResult = Omit<PokemonEditOperationResult, 'bytes'> & {
	bytesBase64: string;
	byteLength: number;
};
type RawPokemonCreationResult = Omit<PokemonCreationResult, 'bytes'> & {
	bytesBase64: string;
	byteLength: number;
};
type RawSaveFileEditOperationResult = Omit<SaveFileEditOperationResult, 'bytes'> & {
	bytesBase64: string;
	byteLength: number;
};
type RawStoredPokemonImportResult = Omit<StoredPokemonImportResult, 'bytes'> & {
	bytesBase64: string;
	byteLength: number;
};
type RawPokemonActionResult = Omit<PokemonActionResult, 'bytes'> & {
	bytesBase64: string;
	byteLength: number;
};
type RawPreservationPayloadResult = {
	payloadBytesBase64: string;
	payloadByteLength: number;
	summary: PreservationPayloadSummary;
};
type RawOutgoingLinkTradeResult = Omit<OutgoingLinkTrade, 'outgoingBytes'> & {
	outgoingBytesBase64: string | null;
	outgoingByteLength: number;
};
type RawLinkTradePartnerPokemonResult = Omit<LinkTradePartnerPokemon, 'entityBytes'> & {
	entityBytesBase64: string | null;
	entityByteLength: number;
};
type RawPreservedPokemonResult = {
	entityBytesBase64: string;
	entityByteLength: number;
	summary: PreservationPayloadSummary;
	projection: BoxSlotSummary;
};

export type PkhexEngineWorkerRuntimeOptions = {
	loadEngine(basePath: string): Promise<DotnetPkhexEngineExports>;
	postMessage(
		message: EngineWorkerMessage | EngineWorkerStatusMessage,
		transfer?: Transferable[]
	): void;
};

export type PkhexEngineWorkerRuntime = {
	handleMessage(message: unknown): void;
};

export function createPkhexEngineWorkerRuntime({
	loadEngine,
	postMessage
}: PkhexEngineWorkerRuntimeOptions): PkhexEngineWorkerRuntime {
	let startup: Promise<DotnetPkhexEngineExports> | undefined;
	let ready = false;
	let failed = false;
	const queues = { user: [] as EngineWorkerRequest[], background: [] as EngineWorkerRequest[] };
	let draining = false;

	function handleMessage(message: unknown) {
		const init = parseEngineWorkerInitMessage(message);
		if (init.ok) {
			startEngine(init.value.basePath);
			return;
		}

		const request = parseEngineWorkerRequest(message);
		if (!request.ok) {
			postMessage(createEngineWorkerProtocolError(request.error, request.id));
			return;
		}

		const background =
			request.value.method === 'summarizeSaveCard' ||
			(request.value.method === 'loadSaveWorkspace' && request.value.payload.background);
		const lane = background ? 'background' : 'user';
		queues[lane].push(request.value);
		void drainQueues();
	}

	async function drainQueues() {
		if (draining) return;
		draining = true;
		try {
			if (!ready && startup && !failed) {
				await startup.catch(() => undefined);
				// The failed status already answers requests that waited on startup.
				if (failed) queues.user.length = queues.background.length = 0;
			}
			let next: EngineWorkerRequest | undefined;
			while ((next = queues.user.shift() ?? queues.background.shift())) {
				await handleRequest(next).catch((error: unknown) => postFailedStatus(error));
			}
		} finally {
			draining = false;
		}
	}

	function startEngine(basePath: string) {
		if (startup !== undefined) {
			return;
		}

		postMessage({ type: 'status', status: 'loading' });
		startup = loadEngine(basePath)
			.then((engine) => {
				ready = true;
				postMessage({ type: 'status', status: 'ready' });

				return engine;
			})
			.catch((error: unknown) => {
				postFailedStatus(error);
				throw error;
			});

		startup.catch(() => {
			// The failed status is the worker protocol surface; keep the rejected startup promise observed.
		});
	}

	async function handleRequest(request: EngineWorkerRequest) {
		if (startup === undefined || failed) {
			postMessage(createEngineWorkerResponse(request, unavailableResult(request)));
			return;
		}

		if (!ready) {
			await startup;
		}

		const engine = await startup;

		switch (request.method) {
			case 'getVersion':
				postMessage(
					createEngineWorkerResponse(
						request,
						parseEngineResult<EngineVersion>(engine.GetVersionJson())
					)
				);
				return;
			case 'summarizeSave':
				postMessage(createEngineWorkerResponse(request, summarizeSave(engine, request)));
				return;
			case 'summarizeSaveCard':
				postMessage(createEngineWorkerResponse(request, summarizeSaveCard(engine, request)));
				return;
			case 'listBoxSlots':
				postMessage(createEngineWorkerResponse(request, listBoxSlots(engine, request)));
				return;
			case 'loadSaveWorkspace':
				postMessage(createEngineWorkerResponse(request, loadSaveWorkspace(engine, request)));
				return;
			case 'serializeSave':
				postMessage(createEngineWorkerResponse(request, serializeSave(engine, request)));
				return;
			case 'applySlotOperation':
				postSlotOperationResponse(postMessage, request, applySlotOperation(engine, request));
				return;
			case 'applyPokemonEditOperation':
				postPokemonEditOperationResponse(
					postMessage,
					request,
					applyPokemonEditOperation(engine, request)
				);
				return;
			case 'previewPokemonEditOperation':
				postPokemonEditOperationResponse(
					postMessage,
					request,
					previewPokemonEditOperation(engine, request)
				);
				return;
			case 'validatePokemonEditPreview':
				postMessage(
					createEngineWorkerResponse(request, validatePokemonEditPreview(engine, request))
				);
				return;
			case 'createPokemon':
				postPokemonCreationResponse(postMessage, request, createPokemon(engine, request));
				return;
			case 'getPokemonCreationCatalogue':
				postMessage(
					createEngineWorkerResponse(request, getPokemonCreationCatalogue(engine, request))
				);
				return;
			case 'previewPokemonSpeciesFormEdit':
				postMessage(
					createEngineWorkerResponse(request, previewPokemonSpeciesFormEdit(engine, request))
				);
				return;
			case 'applySaveFileEditOperation':
				postSaveFileEditOperationResponse(
					postMessage,
					request,
					applySaveFileEditOperation(engine, request)
				);
				return;
			case 'getSaveFileInventoryCatalogue':
				postMessage(
					createEngineWorkerResponse(request, getSaveFileInventoryCatalogue(engine, request))
				);
				return;
			case 'importStoredPokemon':
				postStoredPokemonImportResponse(postMessage, request, importStoredPokemon(engine, request));
				return;
			case 'loadSlotEditData':
				postMessage(createEngineWorkerResponse(request, loadSlotEditData(engine, request)));
				return;
			case 'checkSlotLegality':
				postMessage(createEngineWorkerResponse(request, checkSlotLegality(engine, request)));
				return;
			case 'listSearchEntries':
				postMessage(createEngineWorkerResponse(request, listSearchEntries(engine, request)));
				return;
			case 'previewPokemonActions':
				postMessage(createEngineWorkerResponse(request, previewPokemonActions(engine, request)));
				return;
			case 'applyPokemonAction':
				postPokemonActionResponse(postMessage, request, applyPokemonAction(engine, request));
				return;
			case 'previewStoredPokemonActions':
				postMessage(
					createEngineWorkerResponse(request, previewStoredPokemonActions(engine, request))
				);
				return;
			case 'previewAutoLegal':
				postMessage(
					createEngineWorkerResponse(
						request,
						parseEngineResult<AutoLegalPreview>(
							engine.PreviewAutoLegalJson(
								new Uint8Array(request.payload.bytes),
								request.payload.fileName,
								JSON.stringify(request.payload.source)
							)
						)
					)
				);
				return;
			case 'previewStoredAutoLegal':
				postMessage(
					createEngineWorkerResponse(
						request,
						parseEngineResult<AutoLegalPreview>(
							engine.PreviewStoredAutoLegalJson(request.payload.entityBytesBase64)
						)
					)
				);
				return;
			case 'applyStoredPokemonAction':
				postMessage(createEngineWorkerResponse(request, applyStoredPokemonAction(engine, request)));
				return;
			case 'createPreservationPayload':
				postPreservationPayloadResponse(
					postMessage,
					request,
					createPreservationPayload(engine, request)
				);
				return;
			case 'forkPreservationPayload':
				postPreservationPayloadResponse(
					postMessage,
					request,
					forkPreservationPayload(engine, request)
				);
				return;
			case 'replacePreservationPayloadCurrent':
				postPreservationPayloadResponse(
					postMessage,
					request,
					replacePreservationPayloadCurrent(engine, request)
				);
				return;
			case 'readPreservationPayload':
				postPreservedPokemonResponse(
					postMessage,
					request,
					readPreservationPayload(engine, request)
				);
				return;
			case 'projectPreservationPayload':
				postPreservationPayloadResponse(
					postMessage,
					request,
					projectPreservationPayload(engine, request)
				);
				return;
			case 'prepareOutgoingLinkTrade':
				postOutgoingLinkTradeResponse(
					postMessage,
					request,
					prepareOutgoingLinkTrade(engine, request)
				);
				return;
			case 'readLinkTradePartnerPokemon':
				postLinkTradePartnerPokemonResponse(
					postMessage,
					request,
					readLinkTradePartnerPokemon(engine, request)
				);
				return;
		}
	}

	function postFailedStatus(error: unknown) {
		if (failed) {
			return;
		}

		failed = true;
		postMessage({
			type: 'status',
			status: 'failed',
			error: {
				code: 'engine-unavailable',
				message: getErrorMessage(error)
			}
		});
	}

	return { handleMessage };
}

function summarizeSave(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerSummarizeSaveRequest
): EngineResult<SaveSummary> {
	return parseEngineResult<SaveSummary>(
		engine.ParseSaveSmoke(new Uint8Array(request.payload.bytes), request.payload.fileName)
	);
}

function summarizeSaveCard(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerSummarizeSaveCardRequest
): EngineResult<SaveCardSummary> {
	const bytes = new Uint8Array(request.payload.bytes);
	const { fileName } = request.payload;
	if (engine.SummarizeSaveCardJson) {
		return parseEngineResult<SaveCardSummary>(engine.SummarizeSaveCardJson(bytes, fileName));
	}

	// An older service worker can still serve an engine without the card export.
	const summary = parseEngineResult<SaveSummary>(engine.ParseSaveSmoke(bytes, fileName));
	if (!summary.ok) return summary;
	let pokemonCount = summary.value.partyCount;
	for (let box = 0; box < summary.value.boxCount; box += 1) {
		const slots = parseEngineResult<BoxSlotSummary[]>(engine.ListBoxSmoke(bytes, fileName, box));
		if (!slots.ok) return slots;
		pokemonCount += slots.value.filter((slot) => !slot.isEmpty).length;
	}
	return { ok: true, value: { summary: summary.value, pokemonCount }, error: null };
}

function loadSlotEditData(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerLoadSlotEditDataRequest
): EngineResult<BoxSlotSummary | PartySlotSummary> {
	// Engines without this export always return edit data with the Workspace.
	if (!engine.LoadSlotEditDataJson) return unavailableResult(request);
	return parseEngineResult<BoxSlotSummary | PartySlotSummary>(
		engine.LoadSlotEditDataJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify(request.payload.source)
		)
	);
}

function listBoxSlots(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerListBoxSlotsRequest
): EngineResult<BoxSlotSummary[]> {
	return parseEngineResult<BoxSlotSummary[]>(
		engine.ListBoxSmoke(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			request.payload.box
		)
	);
}

function loadSaveWorkspace(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerLoadSaveWorkspaceRequest
): EngineResult<SaveWorkspace> {
	return parseEngineResult<SaveWorkspace>(
		engine.LoadSaveWorkspaceJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			request.payload.box
		)
	);
}

function serializeSave(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerSerializeSaveRequest
): EngineResult<SerializedSave> {
	return parseEngineResult<SerializedSave>(
		engine.SerializeSaveJson(new Uint8Array(request.payload.bytes), request.payload.fileName)
	);
}

function applySlotOperation(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerApplySlotOperationRequest
): EngineResult<RawSlotOperationResult> {
	return parseEngineResult<RawSlotOperationResult>(
		engine.ApplySlotOperationJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				...request.payload.operation,
				activeBox: request.payload.activeBox
			})
		)
	);
}

function applyPokemonEditOperation(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerApplyPokemonEditOperationRequest
): EngineResult<RawPokemonEditOperationResult> {
	return parseEngineResult<RawPokemonEditOperationResult>(
		engine.ApplyPokemonEditOperationJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				...request.payload.operation,
				activeBox: request.payload.activeBox
			})
		)
	);
}

function previewPokemonEditOperation(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerPreviewPokemonEditOperationRequest
): EngineResult<RawPokemonEditOperationResult> {
	return parseEngineResult<RawPokemonEditOperationResult>(
		engine.PreviewPokemonEditOperationJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				...request.payload.operation,
				activeBox: request.payload.activeBox
			})
		)
	);
}

function validatePokemonEditPreview(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerValidatePokemonEditPreviewRequest
): EngineResult<boolean> {
	return parseEngineResult<boolean>(
		engine.ValidatePokemonEditPreviewJson(
			new Uint8Array(request.payload.baselineBytes),
			new Uint8Array(request.payload.candidateBytes),
			request.payload.fileName,
			JSON.stringify({ source: request.payload.source, ...request.payload.scope })
		)
	);
}

function createPokemon(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerCreatePokemonRequest
): EngineResult<RawPokemonCreationResult> {
	return parseEngineResult<RawPokemonCreationResult>(
		engine.CreatePokemonJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				...request.payload.operation,
				activeBox: request.payload.activeBox
			})
		)
	);
}

function getPokemonCreationCatalogue(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerGetPokemonCreationCatalogueRequest
): EngineResult<PokemonCreationCatalogue> {
	if (!engine.GetPokemonCreationCatalogueJson) {
		return {
			ok: false,
			value: null,
			error: {
				code: 'unsupported-pokemon-creation',
				message: 'Pokemon species names are not available in this version.'
			}
		};
	}

	return parseEngineResult<PokemonCreationCatalogue>(
		engine.GetPokemonCreationCatalogueJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName
		)
	);
}

function previewPokemonSpeciesFormEdit(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerPreviewPokemonSpeciesFormEditRequest
): EngineResult<PokemonSpeciesFormEditProjection> {
	return parseEngineResult<PokemonSpeciesFormEditProjection>(
		engine.PreviewPokemonSpeciesFormEditJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				source: request.payload.source,
				speciesId: request.payload.speciesId,
				form: request.payload.form
			})
		)
	);
}

function applySaveFileEditOperation(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerApplySaveFileEditOperationRequest
): EngineResult<RawSaveFileEditOperationResult> {
	if (!engine.ApplySaveFileEditOperationJson) {
		return {
			ok: false,
			value: null,
			error: {
				code: 'unsupported-save-file-edit',
				message: 'Save File editing is not available in this version.'
			}
		};
	}

	return parseEngineResult<RawSaveFileEditOperationResult>(
		engine.ApplySaveFileEditOperationJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				...request.payload.operation,
				activeBox: request.payload.activeBox
			})
		)
	);
}

function getSaveFileInventoryCatalogue(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerGetSaveFileInventoryCatalogueRequest
): EngineResult<SaveFileInventoryCatalogue> {
	if (!engine.GetSaveFileInventoryCatalogueJson) {
		return {
			ok: false,
			value: null,
			error: {
				code: 'unsupported-save-file-edit',
				message: 'Save File editing is not available in this version.'
			}
		};
	}

	return parseEngineResult<SaveFileInventoryCatalogue>(
		engine.GetSaveFileInventoryCatalogueJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName
		)
	);
}

function importStoredPokemon(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerImportStoredPokemonRequest
): EngineResult<RawStoredPokemonImportResult> {
	return parseEngineResult<RawStoredPokemonImportResult>(
		engine.ImportStoredPokemonJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				...request.payload.operation,
				activeBox: request.payload.activeBox
			})
		)
	);
}

function checkSlotLegality(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerCheckSlotLegalityRequest
): EngineResult<LegalityReport> {
	return parseEngineResult<LegalityReport>(
		engine.CheckSlotLegalityJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify(request.payload.source)
		)
	);
}

function listSearchEntries(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerListSearchEntriesRequest
): EngineResult<SaveFileSearchProjection> {
	return parseEngineResult<SaveFileSearchProjection>(
		engine.ListSaveFileSearchEntriesJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			request.payload.includeLegality
		)
	);
}

function previewPokemonActions(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerPreviewPokemonActionsRequest
): EngineResult<PokemonActionPreview> {
	return parseEngineResult<PokemonActionPreview>(
		engine.PreviewPokemonActionsJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify(request.payload.source)
		)
	);
}

function applyPokemonAction(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerApplyPokemonActionRequest
): EngineResult<RawPokemonActionResult> {
	return parseEngineResult<RawPokemonActionResult>(
		engine.ApplyPokemonActionJson(
			new Uint8Array(request.payload.bytes),
			request.payload.fileName,
			JSON.stringify({
				...request.payload.operation,
				activeBox: request.payload.activeBox
			})
		)
	);
}

function previewStoredPokemonActions(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerPreviewStoredPokemonActionsRequest
): EngineResult<PokemonActionPreview> {
	return parseEngineResult<PokemonActionPreview>(
		engine.PreviewStoredPokemonActionsJson(request.payload.entityBytesBase64)
	);
}

function applyStoredPokemonAction(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerApplyStoredPokemonActionRequest
): EngineResult<StoredPokemonActionResult> {
	return parseEngineResult<StoredPokemonActionResult>(
		engine.ApplyStoredPokemonActionJson(
			request.payload.entityBytesBase64,
			JSON.stringify(request.payload.operation)
		)
	);
}

function createPreservationPayload(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerCreatePreservationPayloadRequest
): EngineResult<RawPreservationPayloadResult> {
	return parseEngineResult<RawPreservationPayloadResult>(
		engine.CreatePreservationPayloadJson(new Uint8Array(request.payload.bytes))
	);
}

function forkPreservationPayload(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerForkPreservationPayloadRequest
): EngineResult<RawPreservationPayloadResult> {
	return parseEngineResult<RawPreservationPayloadResult>(
		engine.ForkPreservationPayloadJson(new Uint8Array(request.payload.bytes))
	);
}

function replacePreservationPayloadCurrent(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerReplacePreservationPayloadCurrentRequest
): EngineResult<RawPreservationPayloadResult> {
	return parseEngineResult<RawPreservationPayloadResult>(
		engine.ReplacePreservationPayloadCurrentJson(
			new Uint8Array(request.payload.bytes),
			new Uint8Array(request.payload.entityBytes)
		)
	);
}

function readPreservationPayload(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerReadPreservationPayloadRequest
): EngineResult<RawPreservedPokemonResult> {
	return parseEngineResult<RawPreservedPokemonResult>(
		engine.ReadPreservationPayloadJson(new Uint8Array(request.payload.bytes))
	);
}

function projectPreservationPayload(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerProjectPreservationPayloadRequest
): EngineResult<RawPreservationPayloadResult> {
	return parseEngineResult<RawPreservationPayloadResult>(
		engine.ProjectPreservationPayloadJson(
			new Uint8Array(request.payload.bytes),
			request.payload.targetFormat
		)
	);
}

function postSlotOperationResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerApplySlotOperationRequest,
	result: EngineResult<RawSlotOperationResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const bytes = base64ToArrayBuffer(result.value.bytesBase64, result.value.byteLength);
	const response = createEngineWorkerResponse(request, {
		ok: true,
		value: {
			bytes,
			mutated: result.value.mutated,
			workspace: result.value.workspace
		},
		error: null
	});

	postMessage(response, [bytes]);
}

function postPokemonEditOperationResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request:
		| EngineWorkerApplyPokemonEditOperationRequest
		| EngineWorkerPreviewPokemonEditOperationRequest,
	result: EngineResult<RawPokemonEditOperationResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const bytes = base64ToArrayBuffer(result.value.bytesBase64, result.value.byteLength);
	const response = createEngineWorkerResponse(request, {
		ok: true,
		value: {
			bytes,
			mutated: result.value.mutated,
			workspace: result.value.workspace
		},
		error: null
	});

	postMessage(response, [bytes]);
}

function postPokemonCreationResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerCreatePokemonRequest,
	result: EngineResult<RawPokemonCreationResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const bytes = base64ToArrayBuffer(result.value.bytesBase64, result.value.byteLength);
	const response = createEngineWorkerResponse(request, {
		ok: true,
		value: {
			bytes,
			mutated: result.value.mutated,
			workspace: result.value.workspace
		},
		error: null
	});

	postMessage(response, [bytes]);
}

function postSaveFileEditOperationResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerApplySaveFileEditOperationRequest,
	result: EngineResult<RawSaveFileEditOperationResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const bytes = base64ToArrayBuffer(result.value.bytesBase64, result.value.byteLength);
	const response = createEngineWorkerResponse(request, {
		ok: true,
		value: {
			bytes,
			mutated: result.value.mutated,
			workspace: result.value.workspace
		},
		error: null
	});

	postMessage(response, [bytes]);
}

function postStoredPokemonImportResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerImportStoredPokemonRequest,
	result: EngineResult<RawStoredPokemonImportResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const bytes = base64ToArrayBuffer(result.value.bytesBase64, result.value.byteLength);
	const response = createEngineWorkerResponse(request, {
		ok: true,
		value: {
			bytes,
			mutated: result.value.mutated,
			workspace: result.value.workspace
		},
		error: null
	});

	postMessage(response, [bytes]);
}

function postPokemonActionResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerApplyPokemonActionRequest,
	result: EngineResult<RawPokemonActionResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const bytes = base64ToArrayBuffer(result.value.bytesBase64, result.value.byteLength);
	const response = createEngineWorkerResponse(request, {
		ok: true,
		value: {
			bytes,
			mutated: result.value.mutated,
			workspace: result.value.workspace,
			changes: result.value.changes
		},
		error: null
	});

	postMessage(response, [bytes]);
}

function prepareOutgoingLinkTrade(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerPrepareOutgoingLinkTradeRequest
): EngineResult<RawOutgoingLinkTradeResult> {
	const { bytes, ...outgoingRequest } = request.payload;
	return parseEngineResult<RawOutgoingLinkTradeResult>(
		engine.PrepareOutgoingLinkTradeJson(new Uint8Array(bytes), JSON.stringify(outgoingRequest))
	);
}

function readLinkTradePartnerPokemon(
	engine: DotnetPkhexEngineExports,
	request: EngineWorkerReadLinkTradePartnerPokemonRequest
): EngineResult<RawLinkTradePartnerPokemonResult> {
	return parseEngineResult<RawLinkTradePartnerPokemonResult>(
		engine.ReadLinkTradePartnerPokemonJson(
			new Uint8Array(request.payload.bytes),
			request.payload.destinationGame
		)
	);
}

function postOutgoingLinkTradeResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerPrepareOutgoingLinkTradeRequest,
	result: EngineResult<RawOutgoingLinkTradeResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const { outgoingBytesBase64, outgoingByteLength, ...outgoing } = result.value;
	const outgoingBytes = outgoingBytesBase64
		? base64ToArrayBuffer(outgoingBytesBase64, outgoingByteLength)
		: null;
	postMessage(
		createEngineWorkerResponse(request, {
			ok: true,
			value: { ...outgoing, outgoingBytes },
			error: null
		}),
		outgoingBytes ? [outgoingBytes] : []
	);
}

function postLinkTradePartnerPokemonResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerReadLinkTradePartnerPokemonRequest,
	result: EngineResult<RawLinkTradePartnerPokemonResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const { entityBytesBase64, entityByteLength, ...partner } = result.value;
	const entityBytes = entityBytesBase64
		? base64ToArrayBuffer(entityBytesBase64, entityByteLength)
		: null;
	postMessage(
		createEngineWorkerResponse(request, {
			ok: true,
			value: { ...partner, entityBytes },
			error: null
		}),
		entityBytes ? [entityBytes] : []
	);
}

function postPreservationPayloadResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request:
		| EngineWorkerCreatePreservationPayloadRequest
		| EngineWorkerForkPreservationPayloadRequest
		| EngineWorkerReplacePreservationPayloadCurrentRequest
		| EngineWorkerProjectPreservationPayloadRequest,
	result: EngineResult<RawPreservationPayloadResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const bytes = base64ToArrayBuffer(
		result.value.payloadBytesBase64,
		result.value.payloadByteLength
	);
	postMessage(
		createEngineWorkerResponse(request, {
			ok: true,
			value: { bytes, summary: result.value.summary },
			error: null
		}),
		[bytes]
	);
}

function postPreservedPokemonResponse(
	postMessage: PkhexEngineWorkerRuntimeOptions['postMessage'],
	request: EngineWorkerReadPreservationPayloadRequest,
	result: EngineResult<RawPreservedPokemonResult>
) {
	if (!result.ok) {
		postMessage(createEngineWorkerResponse(request, result));
		return;
	}

	const entityBytes = base64ToArrayBuffer(
		result.value.entityBytesBase64,
		result.value.entityByteLength
	);
	postMessage(
		createEngineWorkerResponse(request, {
			ok: true,
			value: {
				entityBytes,
				summary: result.value.summary,
				projection: result.value.projection
			},
			error: null
		}),
		[entityBytes]
	);
}

function unavailableResult(request: EngineWorkerRequest) {
	const result = {
		ok: false,
		value: null,
		error: {
			code: 'engine-unavailable',
			message: 'Pokemon data is still loading. Try again.'
		}
	} as const;

	switch (request.method) {
		case 'getVersion':
			return result satisfies EngineResult<EngineVersion>;
		case 'summarizeSave':
			return result satisfies EngineResult<SaveSummary>;
		case 'summarizeSaveCard':
			return result satisfies EngineResult<SaveCardSummary>;
		case 'listBoxSlots':
			return result satisfies EngineResult<BoxSlotSummary[]>;
		case 'loadSaveWorkspace':
			return result satisfies EngineResult<SaveWorkspace>;
		case 'serializeSave':
			return result satisfies EngineResult<SerializedSave>;
		case 'applySlotOperation':
			return result satisfies EngineResult<SlotOperationResult>;
		case 'applyPokemonEditOperation':
		case 'previewPokemonEditOperation':
			return result satisfies EngineResult<PokemonEditOperationResult>;
		case 'validatePokemonEditPreview':
			return result satisfies EngineResult<boolean>;
		case 'createPokemon':
			return result satisfies EngineResult<PokemonCreationResult>;
		case 'getPokemonCreationCatalogue':
			return result satisfies EngineResult<PokemonCreationCatalogue>;
		case 'previewPokemonSpeciesFormEdit':
			return result satisfies EngineResult<PokemonSpeciesFormEditProjection>;
		case 'applySaveFileEditOperation':
			return result satisfies EngineResult<SaveFileEditOperationResult>;
		case 'getSaveFileInventoryCatalogue':
			return result satisfies EngineResult<SaveFileInventoryCatalogue>;
		case 'importStoredPokemon':
			return result satisfies EngineResult<StoredPokemonImportResult>;
		case 'loadSlotEditData':
			return result satisfies EngineResult<BoxSlotSummary | PartySlotSummary>;
		case 'checkSlotLegality':
			return result satisfies EngineResult<LegalityReport>;
		case 'listSearchEntries':
			return result satisfies EngineResult<SaveFileSearchProjection>;
		case 'previewPokemonActions':
		case 'previewStoredPokemonActions':
			return result satisfies EngineResult<PokemonActionPreview>;
		case 'previewAutoLegal':
		case 'previewStoredAutoLegal':
			return result satisfies EngineResult<AutoLegalPreview>;
		case 'applyPokemonAction':
			return result satisfies EngineResult<PokemonActionResult>;
		case 'applyStoredPokemonAction':
			return result satisfies EngineResult<StoredPokemonActionResult>;
		case 'createPreservationPayload':
		case 'forkPreservationPayload':
		case 'replacePreservationPayloadCurrent':
		case 'projectPreservationPayload':
			return result satisfies EngineResult<PreservationPayload>;
		case 'readPreservationPayload':
			return result satisfies EngineResult<PreservedPokemon>;
		case 'prepareOutgoingLinkTrade':
			return result satisfies EngineResult<OutgoingLinkTrade>;
		case 'readLinkTradePartnerPokemon':
			return result satisfies EngineResult<LinkTradePartnerPokemon>;
	}
}

function base64ToArrayBuffer(base64: string, byteLength: number): ArrayBuffer {
	const binary = atob(base64);
	const bytes = new Uint8Array(byteLength);

	for (let index = 0; index < bytes.length; index += 1) {
		bytes[index] = binary.charCodeAt(index);
	}

	return bytes.buffer;
}

function getErrorMessage(error: unknown): string {
	if (error instanceof Error && error.message.length > 0) {
		return error.message;
	}

	return 'Pokemon data could not be loaded.';
}
