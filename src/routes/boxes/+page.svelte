<script lang="ts">
	import StorageBatch from '$lib/components/pksx/StorageBatch.svelte';
	import {
		previewSaveStorageBatch,
		BatchCommitUncertainError,
		applySaveStorageBatch,
		type SaveStorageBatch
	} from '$lib/pksx/save-storage-batch';

	import { getSaveDisplayName } from '$lib/pksx/saves';
	import { asset } from '$app/paths';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import {
		type BoxSlotSummary,
		type EngineApi,
		type SaveWorkspace,
		base64ToBytes,
		type EngineError,
		type PokemonActionOperation,
		type PokemonActionPreview,
		type PokemonEditOperation,
		type StoredPokemonActionResult,
		type PokemonEditOperationResult,
		type PokemonEditPreviewValidationScope,
		type PokemonSpeciesFormEditProjection,
		type SaveSlotRef,
		type SlotOperation,
		type StoredPokemonActionOperation
	} from '$lib/engine';
	import {
		applyNavigationAction,
		BOX_COLUMNS,
		BOX_ROWS,
		BOX_SLOT_COUNT,
		crossPaneSharedEdge,
		createInitialNavigationState,
		focusBoxSlot,
		focusPaneControl,
		focusPartySlot,
		getBoxSlotPosition,
		getPartySlotPosition,
		getFocusId,
		PARTY_SLOT_COUNT,
		PARTY_COLUMNS,
		PARTY_ROWS,
		projectSlotCoordinate,
		selectActiveBox,
		setLocationFocus,
		type BoxNavigationState,
		type ControllerFocus,
		type NavigationAction,
		type SlotFocus
	} from '$lib/pksx/box-navigation';
	import {
		createCleanWorkspaceState,
		createManualBackup,
		prepareAutomaticBackup,
		type WorkspaceState
	} from '$lib/pksx/backup-workflow';
	import {
		boxIndexAfterMove,
		boxNameFor as projectedBoxNameFor,
		createPhysicalBoxPickerLocations,
		createStorageBoxPickerLocations,
		moveBoxPickerControllerFocus,
		type BoxPickerControllerFocus,
		type BoxPickerLocation
	} from '$lib/pksx/box-picker';
	import {
		applyStorageOperation,
		destinationStateForStorageOperation,
		type PendingStorageSlotOperation
	} from '$lib/pksx/storage-operations';
	import { updateAppChrome } from '$lib/pksx/app-chrome.svelte';
	import { requestFocus } from '$lib/pksx/focus-owner';
	import { getBoxesSession, type BoxesVirtualPaneView } from '$lib/pksx/boxes-session';
	import { preserveAndClearSaveSlot, SaveDeletionPendingError } from '$lib/pksx/save-deletion';
	import {
		commitStorageToSaveCarry,
		StorageCarryPendingError
	} from '$lib/pksx/storage-to-save-carry';
	import {
		addBoxPane,
		closeBoxPane,
		createBoxPane,
		createSourcePickerCards,
		destinationStateForEvaluation,
		evaluateDestination,
		focusSurvivingPaneAfterClose,
		getStoragePokemon,
		setPaneActiveBox,
		setPaneFocus,
		switchPaneSource,
		toggleCarryMode,
		type BoxPaneState,
		type BoxSourceRef,
		type BoxSourceType,
		type CarryState,
		type SourcePickerCard,
		type WorkbenchSlotRef
	} from '$lib/pksx/storage-workbench';
	import { resolvePokemonSpritePath } from '$lib/pksx/sprite-catalog';
	import {
		catalogLegacyView,
		type PokemonStorageManifest
	} from '$lib/pksx/pokemon-storage-catalog';
	import {
		defaultVirtualViewPreferences,
		moveVirtualFocus,
		readVirtualViewPreferences,
		virtualRecords,
		type VirtualLocation,
		type VirtualViewPreferences
	} from '$lib/pksx/pokemon-storage-catalog/virtual-views';
	import {
		bytesEqual,
		createEmptyPokemonStorage,
		type StoredPokemonStorage,
		type StoredPokemonStoragePokemon,
		type StoredSaveFile
	} from '$lib/pksx/saves';
	import {
		getActiveWorkspaceService,
		consumeActiveSaveAdoption,
		getCachedActiveWorkspaceBox,
		getSaveFileEditCoordinator,
		getSavesStorage,
		getPokemonStorageCatalog,
		ensurePokemonStorageCatalog,
		getPkhexEngine,
		loadActiveWorkspaceFromSaves,
		projectCachedActiveWorkspace,
		seedSavesSnapshotFromActiveWorkspace,
		publishActiveWorkspace
	} from '$lib/pksx/saves-cache';
	import BoxMenu from '$lib/components/pksx/BoxMenu.svelte';
	import SaveImportMatchMenu from '$lib/components/pksx/SaveImportMatchMenu.svelte';
	import {
		findSaveImportMatches,
		saveImportMatchChoice,
		type SaveImportMatchChoice
	} from '$lib/pksx/save-import-match';
	import { confirmReplaceDirty } from '$lib/pksx/save-file-edit-coordinator';
	import BoxPicker from '$lib/components/pksx/BoxPicker.svelte';
	import BoxSourceControls from '$lib/components/pksx/BoxSourceControls.svelte';
	import StorageBoxOrganizer from '$lib/components/pksx/StorageBoxOrganizer.svelte';
	import ClearSlotConfirm from '$lib/components/pksx/ClearSlotConfirm.svelte';
	import DelayedSpinner from '$lib/components/pksx/DelayedSpinner.svelte';
	import DetailRail from '$lib/components/pksx/DetailRail.svelte';
	import LegalityReportDialog from '$lib/components/pksx/LegalityReportDialog.svelte';
	import PokemonActionDialog from '$lib/components/pksx/PokemonActionDialog.svelte';
	import PokemonEditor from '$lib/components/pksx/PokemonEditor.svelte';
	import SlotActionMenu from '$lib/components/pksx/SlotActionMenu.svelte';
	import StorageSlot from '$lib/components/pksx/StorageSlot.svelte';
	import RecentlyDeletedGrid from '$lib/components/pksx/RecentlyDeletedGrid.svelte';
	import RecentlyDeletedMenu from '$lib/components/pksx/RecentlyDeletedMenu.svelte';
	import VirtualPokemonGrid from '$lib/components/pksx/VirtualPokemonGrid.svelte';
	import {
		VIRTUAL_POKEMON_ROW_HEIGHT,
		virtualRecordControlId
	} from '$lib/components/pksx/virtual-pokemon-grid-layout';
	import TakeoverFrame from '$lib/components/pksx/TakeoverFrame.svelte';
	import TradeWithSwitch from '$lib/components/pksx/TradeWithSwitch.svelte';
	import { TradeJournal, browserTradeJournal } from '$lib/link-trade/trade-journal';
	import type { SlotView } from '$lib/components/pksx/types';
	import {
		createPokemonCreationOperation,
		pokemonCreationAvailability
	} from '$lib/pksx/pokemon-creation';
	import {
		applyPokemonEditorEdits,
		cancelPokemonEditor,
		createPokemonEditOperation,
		createPokemonEditorState,
		isSamePokemonEditorSourceIdentity,
		type PokemonEditorDraftEdits,
		type PokemonEditorMutationResult,
		type PokemonEditorSourceVerification,
		type PokemonEditorState
	} from '$lib/pksx/pokemon-editor';
	import {
		createPokemonEditorSession,
		enterPokemonEditorContent,
		focusPokemonEditorApply as setPokemonEditorApplyFocus,
		pagePokemonEditorSection,
		pokemonEditorSectionControls,
		requestPokemonEditorDismiss,
		returnFromPokemonEditorInternalState,
		selectPokemonEditorSection,
		showPokemonEditorReview,
		type PokemonEditorDraftSnapshot,
		type PokemonEditorFocus,
		type PokemonEditorSectionId,
		type PokemonEditorSession
	} from '$lib/pksx/pokemon-editor/session';
	import {
		createLegalityReportLoadingState,
		createLegalityReportUnavailableState,
		type LegalityReportState
	} from '$lib/pksx/legality-report';
	import {
		allLegalityFixOperation,
		applyPokemonAction,
		autoLegalOperation,
		clearPokemonActionSelection,
		createPokemonActionLoadingState,
		createPokemonActionReadyState,
		legalityFixOperation,
		requestAutoLegalPreview,
		requestPokemonActionPreview,
		selectPokemonAction,
		selectedPokemonActionOperation,
		type AutoLegalState,
		type PokemonActionState,
		type PokemonActionTarget
	} from '$lib/pksx/pokemon-actions';
	import {
		createBoxSlotViews,
		createPartySlotViews,
		createSlotView,
		hasSlotEditData,
		isNativeEditorActivation,
		keyboardAction,
		pokemonEditorDraftResetKey,
		pokemonEditSuccessMessage,
		stagePokemonEditorDraftEdits
	} from '$lib/pksx/box-shell';
	import { destinationBack, isControllerKeyboardEvent } from '$lib/pksx/controller-input';
	import {
		dispatchSlotMenuAction,
		getLaunchingSlot,
		isDestinationInputSuspended,
		type SummonedWorkflowKind,
		type SummonedWorkflowLauncher
	} from '$lib/pksx/summoned-workflow';
	import { getSummonedWorkflowHost } from '$lib/pksx/summoned-workflow/host.svelte';
	import { getToastHost } from '$lib/pksx/toast/host.svelte';
	import {
		createSaveFileQuickSearchResults,
		createVirtualQuickSearchResults,
		type QuickSearchResult
	} from '$lib/pksx/quick-search';
	import {
		getQuickSearchHost,
		type QuickSearchCollection,
		type QuickSearchSaveFile
	} from '$lib/pksx/quick-search/host.svelte';
	import {
		applySaveFileLegalityFixBatch,
		previewSaveFileLegalityFixBatch,
		saveFileLegalityOpenControlId,
		scanSaveFileLegality,
		type SaveFileLegalityResult
	} from '$lib/pksx/save-file-legality-report';
	import {
		getSaveFileLegalityReportHost,
		type SaveFileLegalityReportProvider,
		type SaveFileLegalityReportTarget
	} from '$lib/pksx/save-file-legality-report/host.svelte';
	import { supportsSaveFolders } from '$lib/pksx/linked-save-folders';
	import { fileEmulator } from '$lib/pksx/linked-save-folders/profiles';
	import { getLinkedSaveSources } from '$lib/pksx/linked-save-sources/runtime';
	import { createBoxMenuCommands, type BoxMenuCommandKey } from '$lib/pksx/box-menu';
	import type { TradeSource } from '$lib/link-trade/trade-setup';
	import {
		createSlotMenuCommands,
		storageTransferCommands,
		type SlotMenuCommand,
		type SlotMenuCommandKey
	} from '$lib/pksx/slot-menu';
	import { layerFade, panelSettle } from '$lib/pksx/motion';

	const sourcePickerFade = layerFade('.source-picker-backdrop');
	const sourcePickerSettle = panelSettle('.source-picker-backdrop');

	type ClearSlotConfirmation = {
		source: SaveSlotRef;
		sourceOwner: BoxSourceRef;
		paneId: string;
		location: string;
		pokemonLabel: string;
	};

	type PokemonCreationView = {
		destination: SaveSlotRef;
		location: string;
		paneId: string;
		baseBytes: Uint8Array;
		workspace: WorkspaceState;
	};

	type SavePaneWorkspace = {
		state: WorkspaceState;
		loadedBox: number;
	};

	type BoxMenuTarget = {
		paneId: string;
		source: BoxSourceRef;
	};

	type BoxPickerTarget = BoxMenuTarget;

	type PokemonActionContext = {
		target: PokemonActionTarget;
		storageRef: SaveSlotRef | null;
		editorPreviewValidation?: PokemonEditorPreviewValidation;
	};

	type PokemonEditorPreviewValidation = {
		baselineBytes: Uint8Array;
		scope: PokemonEditPreviewValidationScope;
	};

	type PendingPaneBoxLoad = {
		paneId: string;
		sourceId: string;
		box: number;
		state: WorkspaceState;
		request: number;
	};

	type PaneBoxLoadQueue = {
		paneId: string;
		generation: number;
		running: boolean;
		pending: PendingPaneBoxLoad | null;
	};

	const noSelectedSlot: SlotView = {
		slot: 0,
		label: 'No slot selected',
		detail: '',
		level: null,
		experience: null,
		experienceProjection: null,
		speciesId: null,
		form: null,
		isEgg: false,
		spriteIdentity: null,
		kind: 'empty'
	};

	const placeholderBoxCount = 3;
	const primaryPaneId = 'pane-primary';
	const storage = getSavesStorage();
	const workspaceService = getActiveWorkspaceService();
	const boxesSession = getBoxesSession();
	const summonedWorkflow = getSummonedWorkflowHost();
	const quickSearchHost = getQuickSearchHost();
	const saveFileLegalityReportHost = getSaveFileLegalityReportHost();
	const toastHost = getToastHost();

	const slotPalette = [16, 28, 48, 100, 140, 180, 195, 210, 220, 260, 280, 295, 330, 52];

	function fallbackSlotHue(box: number, slot: number, speciesId: number | null): number {
		const seed = speciesId && speciesId > 0 ? speciesId : slot * 31 + box * 7;
		return slotPalette[seed % slotPalette.length];
	}

	function fallbackSlotHueSecondary(
		box: number,
		slot: number,
		speciesId: number | null
	): number | null {
		const seed = speciesId && speciesId > 0 ? speciesId : slot * 31 + box * 7;
		if (seed % 3 !== 0) return null;
		const offset = ((seed * 7) % (slotPalette.length - 1)) + 1;
		return slotPalette[(seed + offset) % slotPalette.length];
	}

	function slotTypeHues(
		slot: SlotView,
		box: number
	): {
		primaryHue: number;
		primaryChroma: number;
		secondaryHue: number | null;
		secondaryChroma: number;
	} {
		const [primaryType, secondaryType] = slot.kind === 'pokemon' ? (slot.types ?? []) : [];
		const fallbackBox = slot.kind === 'empty' ? 0 : box;
		const primaryHue =
			typeof primaryType?.hue === 'number'
				? primaryType.hue
				: fallbackSlotHue(fallbackBox, slot.slot, slot.speciesId);
		const primaryChroma = primaryType?.chroma ?? 0.09;
		const secondaryHue =
			typeof secondaryType?.hue === 'number' && secondaryType.hue !== primaryHue
				? secondaryType.hue
				: slot.kind === 'pokemon' && primaryType
					? null
					: fallbackSlotHueSecondary(fallbackBox, slot.slot, slot.speciesId);
		const secondaryChroma = secondaryType?.chroma ?? primaryChroma;

		return { primaryHue, primaryChroma, secondaryHue, secondaryChroma };
	}

	function slotStyle(slot: SlotView, box: number): string {
		const { primaryHue, primaryChroma, secondaryHue, secondaryChroma } = slotTypeHues(slot, box);
		if (secondaryHue === null) {
			return `--slot-hue: ${primaryHue}; --slot-chroma: ${primaryChroma}`;
		}
		return `--slot-hue: ${primaryHue}; --slot-chroma: ${primaryChroma}; --slot-hue-2: ${secondaryHue}; --slot-chroma-2: ${secondaryChroma}`;
	}

	function slotHasDualType(slot: SlotView, box: number): boolean {
		return slot.kind === 'pokemon' && slotTypeHues(slot, box).secondaryHue !== null;
	}

	function boxNameFor(box: number, pane: BoxPaneState | undefined = activePane): string {
		if (pane?.source.type === 'pokemon-storage')
			return pokemonStorage?.boxes.find((item) => item.index === box)?.name ?? `Box ${box + 1}`;
		return projectedBoxNameFor(box, saveWorkspaceForPane(pane)?.state.workspace.boxNames ?? null);
	}

	const pendingPartySlots: SlotView[] = Array.from({ length: PARTY_SLOT_COUNT }, (_, slot) => ({
		slot,
		label: 'Empty',
		detail: '',
		level: null,
		experience: null,
		experienceProjection: null,
		speciesId: null,
		form: null,
		isEgg: false,
		spriteIdentity: null,
		kind: 'empty'
	}));

	let navigation = $state.raw<BoxNavigationState>(
		createInitialNavigationState(placeholderBoxCount)
	);
	let loadedSave = $state.raw<WorkspaceState | null>(null);
	let pokemonEditorPaneId = $state<string | null>(null);
	let pokemonEditorOpenedSlot: SlotView | null = null;
	let openingPokemonEditor = false;
	let importError = $state<string | null>(null);
	let statusMessage = $state('Import a Save File to begin.');
	let busy = $state(false);
	let initialStateReady = $state(false);
	let pokemonCreation = $state<PokemonCreationView | null>(null);
	let pokemonCreationRequest = 0;
	let pokemonCreationBusyRequest = $state<number | null>(null);
	let pokemonEditor = $state<PokemonEditorState | null>(null);
	let pokemonEditorFeedback = $state<string | null>(null);
	let pokemonEditorSession = $state<PokemonEditorSession>(createPokemonEditorSession());
	let pokemonEditorDraft = $state<PokemonEditorDraftSnapshot | null>(null);
	let pokemonEditorDraftEdits = $state<PokemonEditorDraftEdits>({});
	let pokemonEditorDraftDirty = $state(false);
	let pokemonEditorScratchWorkspace = $state<WorkspaceState | null>(null);
	let pokemonEditorBaseBytes = $state<Uint8Array | null>(null);
	let pokemonEditorPreviewValidation = $state<PokemonEditorPreviewValidation | null>(null);
	let pokemonEditorApplyRequest = 0;
	let pokemonEditorPreparedRevision: string | null = null;
	let pokemonSpeciesFormProjection = $state<PokemonSpeciesFormEditProjection | null>(null);
	let pokemonSpeciesFormError = $state<string | null>(null);
	let pokemonSpeciesFormLoading = $state(false);
	let pokemonSpeciesFormRequest = 0;
	let legalityReport = $state<LegalityReportState>({ status: 'idle' });
	let tradeWithSwitch = $state<TradeWithSwitch>();
	let tradeTarget = $state.raw<{
		pokemonLabel: string;
		location: string;
		source: TradeSource;
		paneId: string;
		bytes: Uint8Array;
	} | null>(null);
	let legalityReportRequest = 0;
	let pokemonAction = $state<PokemonActionState>({ status: 'idle' });
	let pokemonActionRequest = 0;
	let autoLegal = $state<AutoLegalState>({ status: 'idle' });
	let autoLegalRequest = 0;
	let pokemonActionContext = $state<PokemonActionContext | null>(null);
	let pokemonActionReturnsToEditor = $state(false);
	let slotMenuPokemonActionPreview = $state<PokemonActionPreview | null>(null);
	let slotMenuPokemonActionsLoading = $state(false);
	let slotMenuPokemonActionRequest = 0;
	let pendingSlotOperation = $state<PendingStorageSlotOperation | null>(null);
	let carryState = $state<CarryState | null>(null);
	let clearSlotConfirmation = $state<ClearSlotConfirmation | null>(null);
	let clearSlotConfirmFocusIndex = $state(0);
	let boxMenuTarget = $state<BoxMenuTarget | null>(null);
	let boxPickerTarget = $state<BoxPickerTarget | null>(null);
	let boxPickerControllerFocus = $state<BoxPickerControllerFocus>({
		zone: 'locations',
		locationIndex: 0,
		formIndex: 0
	});
	let boxPickerColumnCount = $state(1);
	let workbenchPanes = $state<BoxPaneState[]>([
		createBoxPane('pane-pokemon-storage', pokemonStorageSource(), { boxCount: placeholderBoxCount })
	]);
	let activePaneId = $state('pane-pokemon-storage');
	let sourcePickerTargetPaneId = $state<string | null>(null);
	let sourcePickerFocusIndex = $state(0);
	let saveFiles = $state<StoredSaveFile[]>([]);
	let savePaneWorkspaces = $state.raw<Record<string, SavePaneWorkspace>>({});
	let pokemonStorage = $state<StoredPokemonStorage | null>(null);
	let catalogManifest = $state<PokemonStorageManifest | null>(null);
	let virtualPaneViews = $state<Record<string, BoxesVirtualPaneView>>({});
	let virtualPaneIds = $state<string[]>([]);
	const virtualPreferences = $derived(virtualViewFor(activePaneId).preferences);
	const virtualFocusedId = $derived(virtualViewFor(activePaneId).focusedId);
	const virtualColumns = $derived(virtualViewFor(activePaneId).columns);
	function virtualViewFor(paneId: string): BoxesVirtualPaneView {
		return (
			virtualPaneViews[paneId] ?? {
				preferences: defaultVirtualViewPreferences,
				focusedId: null,
				columns: 1
			}
		);
	}
	function updateVirtualView(paneId: string, change: Partial<BoxesVirtualPaneView>) {
		virtualPaneViews = { ...virtualPaneViews, [paneId]: { ...virtualViewFor(paneId), ...change } };
	}
	function virtualRecordsFor(paneId: string) {
		return virtualRecords(catalogManifest, virtualViewFor(paneId).preferences);
	}
	let virtualMenuRecordId = $state<string | null>(null);
	let virtualMenuIndex = $state(0);
	let deletedMenuRecordId = $state<string | null>(null);
	let deletedMenuIndex = $state(0);
	let deletedConfirmIndex = $state(0);
	let virtualCarry = $state<{
		recordId: string;
		source: import('$lib/pksx/pokemon-storage-catalog').CatalogCarrySource;
		mode: 'move' | 'copy';
		paneId: string;
		location: VirtualLocation;
	} | null>(null);
	let catalogViewStale = $state(false);
	let engine: EngineApi | null = null;
	let workspaceLoadRequest = 0;
	let paneSwitchRequest = 0;
	let installingActiveBoxProjection = false;
	let destroyed = false;
	const paneWorkspaceRequests: Record<string, number> = {};
	const paneShownRequests: Record<string, number> = {};
	const paneBoxLoadQueues: Record<string, PaneBoxLoadQueue> = {};
	const boxSlotLoads = new WeakMap<
		Uint8Array,
		Record<number, Promise<BoxSlotSummary[]> | undefined>
	>();
	const slotEditDataLoads: Record<
		string,
		{
			bytes: Uint8Array;
			loads: Record<string, ReturnType<EngineApi['loadSlotEditData']> | undefined>;
		}
	> = {};
	let paneWorkspaceLoadingRequests = $state<Record<string, number>>({});
	let boxesSessionPersistTimer: ReturnType<typeof setTimeout> | null = null;
	let navigationProjectionTimer: ReturnType<typeof setTimeout> | null = null;
	let slotDomFocusTimer: ReturnType<typeof setTimeout> | null = null;
	let applyingSlotDomFocus = false;
	let slotNavigationRevision = 0;
	type DomFocusedSaveSlot = {
		pane: BoxPaneState;
		ref: SaveSlotRef;
		slot: SlotView;
	};
	let transferDomSource: DomFocusedSaveSlot | null = null;
	let lastDomFocusedSaveSlot:
		| (DomFocusedSaveSlot & {
				at: number;
				navigationRevision: number;
		  })
		| null = null;

	const activeSummonedWorkflow = $derived(summonedWorkflow.active);
	const sourcePickerOpen = $derived(activeSummonedWorkflow?.kind === 'source-picker');
	const slotMenuOpen = $derived(activeSummonedWorkflow?.kind === 'slot-menu');
	const boxMenuOpen = $derived(activeSummonedWorkflow?.kind === 'box-menu');
	const boxPickerOpen = $derived(activeSummonedWorkflow?.kind === 'box-picker');
	const storageBoxOrganizerOpen = $derived(
		activeSummonedWorkflow?.kind === 'storage-box-organizer'
	);
	const boxPickerFocusIndex = $derived(boxPickerControllerFocus.locationIndex);
	const destinationInputSuspended = $derived(isDestinationInputSuspended(summonedWorkflow));
	const summonedSlotLauncher = $derived(getLaunchingSlot(summonedWorkflow));
	const activePane = $derived(
		workbenchPanes.find((pane) => pane.id === activePaneId) ?? workbenchPanes[0]
	);
	const boxMenuPane = $derived.by(() => {
		const target = boxMenuTarget;
		return target ? workbenchPanes.find((pane) => matchesBoxMenuTarget(pane, target)) : undefined;
	});
	const boxMenuLinkedFile = $derived.by(() => {
		const file = saveWorkspaceForPane(boxMenuPane)?.state.file;
		return supportsSaveFolders() && file?.linkedDocumentId ? file : null;
	});
	let exportTarget = $state<BoxMenuTarget | null>(null);
	const exportConfirmation = $derived(exportTarget !== null && exportTarget === boxMenuTarget);
	const boxMenuCommands = $derived(
		createBoxMenuCommands({
			source: boxMenuTarget?.source ?? pokemonStorageSource(),
			workspaceReady: saveWorkspaceForPane(boxMenuPane) !== null,
			linkedSource: boxMenuLinkedFile ? (fileEmulator(boxMenuLinkedFile) ?? 'emulator') : undefined,
			confirmExport: exportConfirmation,
			paneCount: workbenchPanes.length,
			selectionUnavailableReason:
				boxMenuPane && virtualPaneIds.includes(boxMenuPane.id)
					? 'Choose a physical Storage Box to select Pokemon.'
					: null,
			undoAvailable:
				Boolean(catalogManifest) &&
				getPokemonStorageCatalog().canUndo &&
				!busy &&
				!catalogViewStale &&
				!pendingSlotOperation &&
				!carryState &&
				!virtualCarry
		})
	);
	const boxPickerPane = $derived.by(() => {
		const target = boxPickerTarget;
		return target ? workbenchPanes.find((pane) => matchesBoxMenuTarget(pane, target)) : undefined;
	});
	const storageBoxes = $derived(
		catalogManifest?.boxOrder.map((id) => catalogManifest!.boxes.find((box) => box.id === id)!) ??
			[]
	);
	const storageBoxOccupancy = $derived.by(() => {
		const counts: Record<string, number> = {};
		if (!catalogManifest) return counts;
		for (const item of getPokemonStorageCatalog().listResolvedPlacements()) {
			const id = item.placement?.storageBoxId;
			if (id) counts[id] = (counts[id] ?? 0) + 1;
		}
		return counts;
	});
	const storageBoxDeleteBlocked = $derived.by(() => {
		const blocked: Record<string, boolean> = {};
		if (!catalogManifest) return blocked;
		for (const record of catalogManifest.records) {
			if (record.placement) blocked[record.placement.storageBoxId] = true;
		}
		for (const item of getPokemonStorageCatalog().listResolvedPlacements()) {
			if (item.placement) blocked[item.placement.storageBoxId] = true;
		}
		return blocked;
	});
	const overflowCount = $derived(
		catalogManifest
			? getPokemonStorageCatalog()
					.listResolvedPlacements()
					.filter((item) => item.overflow).length
			: 0
	);
	const boxPickerLocations = $derived([
		...(boxPickerPane?.source.type === 'pokemon-storage' && !pendingSlotOperation && !virtualCarry
			? [
					{
						id: 'all-pokemon',
						label: 'All Pokemon',
						detail: 'Every Pokemon',
						location: { kind: 'virtual' as const, id: 'all-pokemon' }
					},
					{
						id: 'unfiled',
						label: 'Unfiled',
						detail: 'Without a Box',
						location: { kind: 'virtual' as const, id: 'unfiled' }
					},
					{
						id: 'recently-deleted',
						label: 'Recently Deleted',
						detail: 'Restore deleted Pokemon',
						location: { kind: 'virtual' as const, id: 'recently-deleted' }
					}
				]
			: []),
		...(boxPickerPane?.source.type === 'pokemon-storage'
			? createStorageBoxPickerLocations(
					storageBoxes,
					pendingSlotOperation || virtualCarry ? 0 : overflowCount
				)
			: createPhysicalBoxPickerLocations(
					boxPickerPane?.boxCount ?? 0,
					saveWorkspaceForPane(boxPickerPane)?.state.workspace.boxNames ?? null
				))
	]);
	const activeVirtualLocation = $derived(
		activePane?.source.type === 'pokemon-storage' && virtualPaneIds.includes(activePane.id)
			? virtualViewFor(activePane.id).preferences.location
			: null
	);
	const activeVirtualRecords = $derived(virtualRecordsFor(activePaneId));
	const deletedMenuRecord = $derived(
		activeVirtualRecords.find((record) => record.recordId === deletedMenuRecordId)
	);
	const virtualFocusedRecord = $derived(
		activeVirtualLocation
			? activeVirtualRecords.find((record) => record.recordId === virtualFocusedId)
			: null
	);
	const virtualCarryRecord = $derived.by(() => {
		const pending = virtualCarry;
		return pending
			? catalogManifest?.records.find((record) => record.recordId === pending.recordId)
			: null;
	});
	const virtualMenuRecord = $derived(
		catalogManifest?.records.find((record) => record.recordId === virtualMenuRecordId)
	);
	const virtualMenuCommands = $derived<SlotMenuCommand[]>([
		{ key: 'move', label: 'Move', availability: 'available', reason: null },
		{ key: 'copy', label: 'Duplicate', availability: 'available', reason: null },
		{
			key: 'store-automatically',
			label: 'Store Automatically',
			availability: 'available',
			reason: null
		},
		...(virtualMenuRecord?.placement
			? ([
					{ key: 'clear', label: 'Move to Unfiled', availability: 'available', reason: null }
				] satisfies SlotMenuCommand[])
			: [])
	]);
	const boxPickerNameUnavailableReason = $derived.by(() => {
		if (boxPickerPane?.source.type !== 'save-file') return null;
		const boxNames = saveWorkspaceForPane(boxPickerPane)?.state.workspace.boxNames;
		if (!boxNames?.renameSupported) {
			return (
				boxNames?.renameUnsupportedReason ??
				boxNames?.unsupportedReason ??
				'Box Name editing is not supported for this Save File format.'
			);
		}
		return pendingSlotOperation || virtualCarry
			? 'Finish or cancel Carry before renaming a Box.'
			: null;
	});
	const boxPickerRenameProjection = $derived.by(() => {
		if (boxPickerPane?.source.type !== 'save-file' || pendingSlotOperation || virtualCarry)
			return null;
		const boxNames = saveWorkspaceForPane(boxPickerPane)?.state.workspace.boxNames;
		return boxNames?.renameSupported ? boxNames : null;
	});
	const boxPickerReorderUnavailableReason = $derived.by(() => {
		if (boxPickerPane?.source.type !== 'save-file') return null;
		const boxNames = saveWorkspaceForPane(boxPickerPane)?.state.workspace.boxNames;
		if (!boxNames?.reorderSupported) {
			return (
				boxNames?.reorderUnsupportedReason ??
				'Box reordering is not supported for this Save File format.'
			);
		}
		return pendingSlotOperation || virtualCarry
			? 'Finish or cancel Carry before moving a Box.'
			: null;
	});
	const boxPickerReorderAvailable = $derived.by(() => {
		if (boxPickerPane?.source.type !== 'save-file' || pendingSlotOperation || virtualCarry)
			return false;
		return saveWorkspaceForPane(boxPickerPane)?.state.workspace.boxNames.reorderSupported === true;
	});
	const activePaneBox = $derived(navigation.activeBox);
	const displayedActivePaneBox = $derived(
		(activePane && savePaneWorkspaces[activePane.id]?.loadedBox) ?? activePaneBox
	);
	const summonedSlotPane = $derived(
		summonedSlotLauncher
			? workbenchPanes.find((pane) => pane.id === summonedSlotLauncher.paneId)
			: undefined
	);
	const summonedSlotBox = $derived(
		summonedSlotLauncher?.focus.zone === 'box'
			? (summonedSlotLauncher.box ?? summonedSlotPane?.activeBox ?? activePaneBox)
			: null
	);
	const boxCount = $derived(loadedSave?.workspace.summary.boxCount ?? placeholderBoxCount);
	const partyAvailable = $derived(paneHasParty(activePane));
	const activeBoxSlots = $derived(paneBoxSlots(activePane, displayedActivePaneBox));
	const activeFocusId = $derived(getFocusId(navigation.focus, activePaneBox));
	const activeSlotFocus = $derived<SlotFocus | null>(
		sourcePickerOpen
			? null
			: (navigation.focus.zone === 'party' && partyAvailable) || navigation.focus.zone === 'box'
				? navigation.focus
				: summonedSlotLauncher &&
					  (summonedSlotLauncher.focus.zone !== 'party' || paneHasParty(summonedSlotPane))
					? summonedSlotLauncher.focus
					: null
	);
	const navigationFocusedSlot = $derived(
		activeSlotFocus === null
			? noSelectedSlot
			: activeSlotFocus.zone === 'party'
				? (panePartySlots(activePane)[activeSlotFocus.slot] ?? noSelectedSlot)
				: (activeBoxSlots[activeSlotFocus.slot] ?? noSelectedSlot)
	);
	const summonedSlot = $derived(
		summonedSlotLauncher?.focus.zone === 'party'
			? (panePartySlots(summonedSlotPane)[summonedSlotLauncher.focus.slot] ?? noSelectedSlot)
			: summonedSlotLauncher?.focus.zone === 'box' && summonedSlotBox !== null
				? (paneBoxSlots(summonedSlotPane, summonedSlotBox)[summonedSlotLauncher.focus.slot] ??
					noSelectedSlot)
				: null
	);
	const focusedSlot = $derived(summonedSlot ?? navigationFocusedSlot);
	const sharedFocusedSlot = $derived(
		activeVirtualLocation
			? virtualFocusedRecord
				? createSlotView({ ...virtualFocusedRecord.projection, entityBytesBase64: null })
				: noSelectedSlot
			: focusedSlot
	);
	const focusedSlotPane = $derived(summonedSlotLauncher ? summonedSlotPane : activePane);
	const carriedSpriteUrl = $derived(carryState?.spriteUrl ?? null);
	const virtualCarrySprite = $derived(
		virtualCarryRecord
			? resolvePokemonSpritePath(virtualCarryRecord.projection.spriteIdentity)
			: null
	);
	const carriedAtFocus = $derived(
		carryState
			? {
					label: carryState.pokemonLabel,
					mode: carryState.mode,
					spriteUrl: carriedSpriteUrl
				}
			: virtualCarry && virtualCarryRecord
				? {
						label:
							virtualCarryRecord.projection.nickname ||
							virtualCarryRecord.projection.speciesName ||
							'Pokemon',
						mode: virtualCarry.mode,
						spriteUrl: virtualCarrySprite ? asset(virtualCarrySprite) : null
					}
				: null
	);
	const focusedSlotOwner = $derived(focusedSlotPane?.source ?? pokemonStorageSource());
	const focusedPaneWorkspace = $derived(saveWorkspaceForPane(focusedSlotPane));
	// PKSX cannot create Pokemon for Unbound saves.
	const focusedPaneCanCreate = $derived(
		focusedPaneWorkspace !== null &&
			focusedPaneWorkspace.state.workspace.summary.saveType !== 'SAV3Unbound'
	);
	const createPokemonAvailability = $derived(
		pokemonCreationAvailability(focusedSlotOwner.type, focusedSlot, focusedPaneCanCreate)
	);
	const slotMenuCommands = $derived(
		createSlotMenuCommands(focusedSlot, createPokemonAvailability.reason, {
			edit: focusedSlotOwner.type === 'save-file' && focusedPaneWorkspace !== null,
			legality:
				(focusedSlotOwner.type === 'save-file' && focusedPaneWorkspace !== null) ||
				(focusedSlotOwner.type === 'pokemon-storage' && Boolean(focusedSlot.entityBytesBase64)),
			evolve:
				slotMenuPokemonActionPreview?.actions.some(
					(action) => action.kind === 'evolve' && action.available
				) ?? false,
			// The review has no start action until #437, so production builds hide the entry.
			trade: focusedSlot.kind === 'pokemon' && Boolean(focusedSlot.entityBytesBase64),
			storage: focusedSlotOwner.type === 'pokemon-storage',
			saveStorage:
				focusedSlotOwner.type === 'save-file' &&
				focusedPaneWorkspace !== null &&
				Boolean(focusedSlot.entityBytesBase64)
		}).map((command) =>
			command.key === 'copy' && focusedSlotOwner.type === 'pokemon-storage'
				? { ...command, label: 'Duplicate' }
				: command
		)
	);
	const saveSummary = $derived(focusedPaneWorkspace?.state.workspace.summary ?? null);
	const activeSlotPositionLabel = $derived(
		activeSlotFocus === null
			? 'No slot selected'
			: activeSlotFocus.zone === 'box'
				? (() => {
						const position = getBoxSlotPosition(activeSlotFocus.slot);
						return `${boxNameFor(summonedSlotBox ?? activePaneBox, focusedSlotPane)} · Slot ${activeSlotFocus.slot + 1} · Row ${String.fromCharCode(65 + position.row)} / Col ${position.column + 1}`;
					})()
				: `Party · Slot ${activeSlotFocus.slot + 1}`
	);
	const activePaneControlCount = $derived(activePane ? paneControlCountFor() : 0);
	const sourcePickerCards = $derived<SourcePickerCard[]>(
		createSourcePickerCards({
			saveFiles:
				saveFiles.length > 0
					? saveFiles.map((saveFile) => ({
							id: saveFile.id,
							fileName: getSaveDisplayName(saveFile),
							originalFileName: saveFile.originalFileName,
							gameLabel:
								loadedSave?.file.id === saveFile.id
									? (loadedSave.workspace.summary.gameVersion ?? null)
									: null,
							boxCount:
								loadedSave?.file.id === saveFile.id ? loadedSave.workspace.summary.boxCount : null,
							pokemonCount:
								loadedSave?.file.id === saveFile.id
									? loadedSave.workspace.summary.partyCount +
										activeBoxSlots.filter((slot) => slot.kind === 'pokemon').length
									: null,
							active: loadedSave?.file.id === saveFile.id
						}))
					: loadedSave
						? [
								{
									id: loadedSave.file.id,
									fileName: getSaveDisplayName(loadedSave.file),
									originalFileName: loadedSave.file.originalFileName,
									gameLabel: loadedSave.workspace.summary.gameVersion ?? null,
									boxCount,
									pokemonCount:
										loadedSave.workspace.summary.partyCount +
										activeBoxSlots.filter((slot) => slot.kind === 'pokemon').length,
									active: true
								}
							]
						: []
		})
	);
	const pokemonStorageBoxCount = $derived(pokemonStorage?.boxCount ?? placeholderBoxCount);

	$effect(syncAppChrome);
	$effect(syncBoxesSession);

	function syncAppChrome() {
		updateAppChrome({
			hasLoadedSave: loadedSave !== null,
			carryActive: carryState !== null || virtualCarry !== null,
			selectionActive: selection !== null
		});

		return () => {
			updateAppChrome({ carryActive: false, selectionActive: false });
		};
	}

	function syncBoxesSession() {
		if (!initialStateReady) return;
		void workbenchPanes;
		void activePaneId;
		void virtualPaneIds;
		void virtualPaneViews;
		untrack(scheduleBoxesSessionPersist);
	}

	function persistBoxesSession() {
		if (boxesSessionPersistTimer) clearTimeout(boxesSessionPersistTimer);
		boxesSessionPersistTimer = null;
		const panes = untrack(() =>
			setPaneFocus(workbenchPanes, activePaneId, navigation.locationFocus)
		);
		boxesSession.set({ panes, activePaneId, virtualPaneIds, virtualPaneViews });
	}

	function scheduleBoxesSessionPersist() {
		if (boxesSessionPersistTimer) clearTimeout(boxesSessionPersistTimer);
		boxesSessionPersistTimer = setTimeout(persistBoxesSession, 750);
	}

	function scheduleNavigationProjection() {
		if (navigationProjectionTimer) clearTimeout(navigationProjectionTimer);
		navigationProjectionTimer = setTimeout(() => {
			navigationProjectionTimer = null;
			navigation = { ...navigation };
		}, 750);
	}

	function dispatch(action: NavigationAction) {
		if (
			action === 'confirm' &&
			!activeSummonedWorkflow &&
			!busy &&
			document.activeElement instanceof HTMLButtonElement &&
			document.activeElement.matches('[data-virtual-action], [data-cancel-virtual-carry]')
		) {
			document.activeElement.click();
			return;
		}
		if (dispatchToActiveSurface(action)) return;
		dispatchNavigation(action);
	}

	function dispatchToActiveSurface(action: NavigationAction): boolean {
		if (activeSummonedWorkflow?.kind === 'selection-actions') {
			const result = dispatchSlotMenuAction(
				{ zone: 'actions', index: selectionMenuIndex },
				action,
				storageTransferCommands.length + 1
			);
			selectionMenuIndex = result.focus.zone === 'actions' ? result.focus.index : 0;
			if (result.effect === 'dismiss') dismissActiveWorkflow();
			else if (result.effect === 'activate')
				openStorageBatch(selectionMenuIndex === 0 ? 'copy' : 'move');
			else
				queueMicrotask(() =>
					document.getElementById(`selection-action-${selectionMenuIndex}`)?.focus()
				);
			return true;
		}
		if (activeSummonedWorkflow?.kind === 'recently-deleted-menu') {
			if (action === 'back' || action === 'sourceAction') closeDeletedMenu();
			else if (action === 'up' || action === 'down')
				focusDeletedMenuCommand(
					Math.max(0, Math.min(3, deletedMenuIndex + (action === 'down' ? 1 : -1)))
				);
			else if (action === 'confirm') selectDeletedMenuCommand(deletedMenuIndex);
			return true;
		}
		if (activeSummonedWorkflow?.kind === 'recently-deleted-confirmation') {
			if (action === 'back' || action === 'sourceAction') cancelDeletedConfirmation();
			else if (['up', 'down', 'left', 'right'].includes(action))
				focusDeletedConfirmCommand(deletedConfirmIndex === 0 ? 1 : 0);
			else if (action === 'confirm') selectDeletedConfirmCommand(deletedConfirmIndex);
			return true;
		}
		if (activeSummonedWorkflow?.kind === 'virtual-record-menu' && virtualMenuRecordId) {
			if (action === 'back' || action === 'sourceAction') closeVirtualActionMenu();
			else if (action === 'up' || action === 'down') {
				virtualMenuIndex = Math.max(
					0,
					Math.min(virtualMenuCommands.length, virtualMenuIndex + (action === 'down' ? 1 : -1))
				);
				document.getElementById(`slot-action-${virtualMenuIndex}`)?.focus();
			} else if (action === 'confirm')
				selectVirtualAction(virtualMenuCommands[virtualMenuIndex]?.key ?? 'close');
			return true;
		}
		if (activeSummonedWorkflow?.kind === 'backup-browser') return true;
		if (action === 'sourceAction') {
			if (boxPickerOpen) {
				closeBoxPicker();
				return true;
			}
			if (boxMenuOpen) {
				closeBoxMenu();
				return true;
			}
			if ((pendingSlotOperation || virtualCarry) && activePane) {
				openBoxPicker(activePane);
				return true;
			}
			handleSourceAction();
			return true;
		}
		if (selection && !activeSummonedWorkflow && action === 'carryMode') {
			if (selection.source.type === 'save-file' && selection.slots.length) openSelectionActions();
			else focusSelectionControls();
			return true;
		}
		if (action === 'carryMode') {
			if (pendingSlotOperation) togglePendingSlotOperationMode();
			if (virtualCarry)
				virtualCarry = { ...virtualCarry, mode: virtualCarry.mode === 'move' ? 'copy' : 'move' };
			return true;
		}

		switch (activeSummonedWorkflow?.kind) {
			case 'storage-box-organizer':
				dispatchStorageBoxOrganizer(action);
				return true;
			case 'box-menu':
				dispatchBoxMenu(action);
				return true;
			case 'slot-menu':
				dispatchSlotMenu(action);
				return true;
			case 'source-picker':
				dispatchSourcePicker(action);
				return true;
			case 'box-picker':
				dispatchBoxPicker(action);
				return true;
			case 'clear-slot-confirmation':
				dispatchClearSlotConfirmation(action);
				return true;
			case 'pokemon-actions':
				dispatchPokemonAction(action);
				return true;
			case 'pokemon-editor':
				dispatchPokemonEditor(action);
				return true;
			case 'legality-report':
				dispatchLegalityReport(action);
				return true;
			case 'save-file-legality-report':
				return true;
			case 'trade-with-switch':
				tradeWithSwitch?.dispatch(action);
				return true;
		}

		if (pendingSlotOperation && action === 'back') {
			void cancelPendingSlotOperation();
			return true;
		}
		if (virtualCarry && action === 'back') {
			cancelVirtualCarry();
			return true;
		}
		if (virtualCarry && action === 'confirm') {
			if (!activeVirtualLocation && isSlotFocus(navigation.focus))
				void completeVirtualCarry(slotRefForFocus());
			return true;
		}

		if (pendingSlotOperation && action === 'confirm') {
			if (activeVirtualLocation)
				toastHost.error('Choose a physical Storage Box before dropping Pokemon.');
			else if (isSlotFocus(navigation.focus))
				void completePendingSlotOperation(slotRefForFocus(navigation.focus));
			return true;
		}

		return activeVirtualLocation
			? tryNavigateFromVirtualPane(action)
			: tryNavigateBetweenPanes(action);
	}

	function dispatchNavigation(action: NavigationAction) {
		if (selection && action === 'back') {
			selection = null;
			return;
		}
		if (action === 'back') {
			destinationBack();
			return;
		}
		if (selection && action === 'confirm' && isSlotFocus(navigation.focus)) {
			toggleSelectedSlot(slotRefForFocus(navigation.focus));
			return;
		}
		if (activeVirtualLocation === 'recently-deleted' && activePane && action === 'confirm') {
			if (document.activeElement?.id === `${activePane.id}-recently-deleted-empty`) {
				requestEmptyRecentlyDeleted();
				return;
			}
			if (document.activeElement?.id === locationControlId(activePane.id)) {
				openBoxPicker(activePane);
				return;
			}
		}
		if (activeVirtualLocation && activePane && navigation.focus.zone !== 'paneControls') {
			if (action === 'confirm' && virtualFocusedId) {
				if (activeVirtualLocation === 'recently-deleted') openDeletedMenu(virtualFocusedId);
				else openVirtualActionMenu(virtualFocusedId);
				return;
			}
			if (action === 'sourceAction' || action === 'previousBox' || action === 'nextBox') {
				openBoxPicker(activePane);
				return;
			}
			if (['up', 'down', 'left', 'right'].includes(action)) {
				const index = Math.max(
					0,
					activeVirtualRecords.findIndex((record) => record.recordId === virtualFocusedId)
				);
				if (action === 'up' && index < virtualColumns && !pendingSlotOperation && !virtualCarry) {
					navigation = { ...navigation, focus: focusPaneControl(0, activePaneControlCount) };
					queueMicrotask(focusActiveControl);
					return;
				}
				const next = moveVirtualFocus(
					index,
					activeVirtualRecords.length,
					virtualColumns,
					action as 'up' | 'down' | 'left' | 'right'
				);
				focusVirtualRecord(activeVirtualRecords[next]?.recordId ?? null);
			}
			return;
		}
		const previousFocus = navigation.focus;
		if (action === 'confirm' && isSlotFocus(previousFocus)) {
			openSlotMenu(slotRefForFocus(previousFocus));
			return;
		}

		const pane = activePane;
		const previousBox = activePaneBox;
		const nextNavigation = applyNavigationAction(navigation, action, {
			paneControlCount: activePaneControlCount,
			partyAvailable,
			carryActive: pendingSlotOperation !== null || virtualCarry !== null
		});
		const slotFocusChanged =
			nextNavigation.activeBox === previousBox &&
			isSlotFocus(previousFocus) &&
			isSlotFocus(nextNavigation.focus) &&
			nextNavigation.focus !== previousFocus;
		const slotFocusMoved = slotFocusChanged && nextNavigation.focus.zone === previousFocus.zone;
		const boxChanged = nextNavigation.activeBox !== previousBox;
		if (slotFocusChanged || boxChanged) slotNavigationRevision += 1;
		const deferredBoxChange = boxChanged && pane?.source.type === 'save-file';
		if (deferredBoxChange) {
			navigation.activeBox = nextNavigation.activeBox;
			navigation.boxCount = nextNavigation.boxCount;
			navigation.focus = nextNavigation.focus;
			navigation.locationFocus = nextNavigation.locationFocus;
		} else if (slotFocusMoved) {
			navigation.focus = nextNavigation.focus;
			navigation.locationFocus = nextNavigation.locationFocus;
			scheduleNavigationProjection();
			paintSlotFocus(true);
		} else {
			navigation = nextNavigation;
		}

		if (action === 'confirm') {
			activateFocusedControl(previousFocus);
		}

		const zoneChanged = Boolean(pane && navigation.locationFocus.zone !== pane.focus.zone);
		if (boxChanged && pane?.source.type === 'pokemon-storage' && !virtualPaneIds.includes(pane.id))
			rememberPhysicalStorageBox(navigation.activeBox);
		if (pane) {
			if (zoneChanged || (boxChanged && !deferredBoxChange)) {
				workbenchPanes = setPaneFocus(
					boxChanged && !deferredBoxChange
						? setPaneActiveBox(workbenchPanes, pane.id, navigation.activeBox)
						: workbenchPanes,
					pane.id,
					navigation.locationFocus
				);
			} else if (!boxChanged) {
				scheduleBoxesSessionPersist();
			}
		}

		if (
			pane &&
			loadedSave &&
			pane.source.type === 'save-file' &&
			pane.source.id === loadedSave.file.id &&
			navigation.activeBox !== previousBox
		) {
			queuePaneBoxLoad(pane.id, navigation.activeBox);
		}

		if (
			pane?.source.type === 'save-file' &&
			pane.source.id !== loadedSave?.file.id &&
			navigation.activeBox !== previousBox
		) {
			queuePaneBoxLoad(pane.id, navigation.activeBox);
		}

		if (navigation.activeBox === previousBox && !slotFocusMoved) {
			queueMicrotask(focusActiveControl);
		}
	}

	function dispatchSlotMenu(action: NavigationAction) {
		const result = dispatchSlotMenuAction(navigation.focus, action, slotMenuCommands.length + 1);
		navigation = { ...navigation, focus: result.focus };

		if (result.effect === 'dismiss') {
			closeSlotMenu();
		} else if (result.effect === 'activate') {
			activateFocusedControl();
		} else {
			queueMicrotask(focusActiveControl);
		}
	}

	function dispatchBoxMenu(action: NavigationAction) {
		const index = navigation.focus.zone === 'actions' ? navigation.focus.index : 0;
		switch (action) {
			case 'left':
			case 'up':
				focusBoxMenuCommand(index - 1);
				break;
			case 'right':
			case 'down':
				focusBoxMenuCommand(index + 1);
				break;
			case 'confirm': {
				const command = boxMenuCommands[index];
				if (command && !command.reason) selectBoxMenuCommand(command.key);
				break;
			}
			case 'back':
				closeBoxMenu();
				break;
			case 'previousBox':
			case 'nextBox':
			case 'sourceAction':
			case 'carryMode':
				break;
		}
	}

	function dispatchStorageBoxOrganizer(action: NavigationAction) {
		const controls = [
			...document.querySelectorAll<HTMLElement>('[data-organizer-control]:not(:disabled)')
		];
		const current = controls.indexOf(document.activeElement as HTMLElement);
		switch (action) {
			case 'left':
			case 'up':
				controls[Math.max(0, current - 1)]?.focus();
				break;
			case 'right':
			case 'down':
				controls[Math.min(controls.length - 1, current + 1)]?.focus();
				break;
			case 'confirm':
				if (document.activeElement instanceof HTMLButtonElement) document.activeElement.click();
				break;
			case 'back':
				document.querySelector<HTMLElement>('[data-organizer-back]')?.click();
				break;
			case 'previousBox':
			case 'nextBox':
			case 'sourceAction':
			case 'carryMode':
				break;
		}
	}

	function dispatchSourcePicker(action: NavigationAction) {
		const controls = sourcePickerControls();

		switch (action) {
			case 'left':
			case 'up':
				focusSourcePickerControl(sourcePickerFocusIndex - 1, controls);
				break;
			case 'right':
			case 'down':
				focusSourcePickerControl(sourcePickerFocusIndex + 1, controls);
				break;
			case 'confirm':
				controls[sourcePickerFocusIndex]?.click();
				break;
			case 'back':
				closeSourcePicker();
				break;
			case 'previousBox':
			case 'nextBox':
			case 'sourceAction':
				break;
		}
	}

	function dispatchBoxPicker(action: NavigationAction) {
		switch (action) {
			case 'left':
			case 'right':
			case 'up':
			case 'down':
				focusBoxPickerTarget(
					moveBoxPickerControllerFocus(
						boxPickerControllerFocus,
						action,
						boxPickerLocations.length,
						boxPickerColumnCount,
						boxPickerRenameProjection !== null,
						boxPickerReorderAvailable
					)
				);
				break;
			case 'confirm': {
				if (boxPickerControllerFocus.zone === 'rename-command') {
					document.getElementById('box-picker-rename-command')?.click();
					break;
				}
				if (boxPickerControllerFocus.zone === 'reorder-command') {
					document.getElementById('box-picker-reorder-command')?.click();
					break;
				}
				if (boxPickerControllerFocus.zone === 'rename-form') {
					if (boxPickerControllerFocus.formIndex > 0) {
						document
							.getElementById(
								boxPickerControllerFocus.formIndex === 1 ? 'box-name-cancel' : 'box-name-submit'
							)
							?.click();
					}
					break;
				}
				if (boxPickerControllerFocus.zone === 'reorder-targets') {
					document
						.getElementById(`box-picker-location-${boxPickerControllerFocus.locationIndex}`)
						?.click();
					break;
				}
				const location = boxPickerLocations[boxPickerFocusIndex];
				if (location) selectBoxPickerLocation(location);
				break;
			}
			case 'back':
				if (boxPickerControllerFocus.zone === 'rename-form') {
					document.getElementById('box-name-cancel')?.click();
				} else if (boxPickerControllerFocus.zone === 'reorder-targets') {
					document.getElementById('box-picker-reorder-cancel')?.click();
				} else closeBoxPicker();
				break;
			case 'previousBox':
			case 'nextBox':
			case 'sourceAction':
			case 'carryMode':
				break;
		}
	}

	function handleSourceAction() {
		if (pendingSlotOperation || virtualCarry || activeSummonedWorkflow || !activePane) {
			return;
		}

		if (
			navigation.focus.zone === 'party' ||
			navigation.focus.zone === 'box' ||
			navigation.focus.zone === 'paneControls'
		) {
			openBoxMenu(activePane);
		}
	}

	function sourcePickerControls() {
		return [
			...Array.from(document.querySelectorAll<HTMLButtonElement>('.source-card-grid button')),
			...Array.from(document.querySelectorAll<HTMLButtonElement>('.source-picker-close'))
		].filter((control) => !control.disabled);
	}

	function focusSourcePickerControl(index: number, controls = sourcePickerControls()) {
		if (controls.length === 0) {
			return;
		}

		sourcePickerFocusIndex = ((index % controls.length) + controls.length) % controls.length;
		controls[sourcePickerFocusIndex]?.focus();
	}

	function tryNavigateBetweenPanes(action: NavigationAction): boolean {
		if (
			(action !== 'left' && action !== 'right' && action !== 'up' && action !== 'down') ||
			!isSlotFocus(navigation.focus) ||
			workbenchPanes.length !== 2
		) {
			return false;
		}

		const paneElements = Array.from(document.querySelectorAll<HTMLElement>('.box-pane'));
		if (paneElements.length !== 2) return false;
		const paneGeometry = workbenchPanes.map((pane, index) => {
			const bounds = paneElements[index]?.getBoundingClientRect();
			return bounds
				? {
						id: pane.id,
						location: pane.focus.zone,
						bounds: {
							top: bounds.top,
							right: bounds.right,
							bottom: bounds.bottom,
							left: bounds.left
						}
					}
				: null;
		});
		if (!paneGeometry[0] || !paneGeometry[1]) return false;
		const crossing = crossPaneSharedEdge({
			panes: [paneGeometry[0], paneGeometry[1]],
			activePaneId,
			direction: action,
			focus: navigation.focus
		});
		if (!crossing) return false;
		const nextPane = workbenchPanes.find((pane) => pane.id === crossing.paneId);
		if (!nextPane) return false;

		activatePane(nextPane);
		navigation = {
			...navigation,
			activeBox: nextPane.activeBox,
			boxCount: Math.max(1, nextPane.boxCount),
			focus: crossing.focus,
			locationFocus: crossing.focus
		};
		workbenchPanes = setPaneFocus(workbenchPanes, nextPane.id, crossing.focus);
		return true;
	}

	function tryNavigateFromVirtualPane(action: NavigationAction): boolean {
		if (
			navigation.focus.zone === 'paneControls' ||
			!['up', 'down', 'left', 'right'].includes(action) ||
			workbenchPanes.length !== 2 ||
			!activePane ||
			!virtualFocusedId
		)
			return false;
		const index = activeVirtualRecords.findIndex((record) => record.recordId === virtualFocusedId);
		if (index < 0) return false;
		const source = document.querySelector<HTMLElement>('.box-pane.active-pane');
		const destination = Array.from(document.querySelectorAll<HTMLElement>('.box-pane')).find(
			(element) => element.dataset.paneId !== activePane.id
		);
		const nextPane = workbenchPanes.find((pane) => pane.id === destination?.dataset.paneId);
		if (!source || !destination || !nextPane) return false;
		const sourceBounds = source.getBoundingClientRect();
		const destinationBounds = destination.getBoundingClientRect();
		const dx =
			(destinationBounds.left + destinationBounds.right - sourceBounds.left - sourceBounds.right) /
			2;
		const dy =
			(destinationBounds.top + destinationBounds.bottom - sourceBounds.top - sourceBounds.bottom) /
			2;
		const columns = Math.max(1, virtualColumns);
		const row = Math.floor(index / columns);
		const column = index % columns;
		const rows = Math.ceil(activeVirtualRecords.length / columns);
		const sideBySide = Math.abs(dx) > Math.abs(dy);
		if (sideBySide) {
			if (
				(action !== 'left' || dx >= 0 || column !== 0) &&
				(action !== 'right' ||
					dx <= 0 ||
					column !== Math.min(columns - 1, activeVirtualRecords.length - row * columns - 1))
			)
				return false;
		} else if (
			(action !== 'up' || dy >= 0 || row !== 0) &&
			(action !== 'down' || dy <= 0 || row !== rows - 1)
		)
			return false;
		const destinationColumns = nextPane.focus.zone === 'party' ? PARTY_COLUMNS : BOX_COLUMNS;
		const destinationRows = nextPane.focus.zone === 'party' ? PARTY_ROWS : BOX_ROWS;
		const destinationRow = sideBySide
			? Math.min(row, destinationRows - 1)
			: dy > 0
				? 0
				: destinationRows - 1;
		const destinationColumn = sideBySide
			? dx > 0
				? 0
				: destinationColumns - 1
			: Math.min(column, destinationColumns - 1);
		const focus =
			nextPane.focus.zone === 'party'
				? focusPartySlot(destinationRow * destinationColumns + destinationColumn)
				: focusBoxSlot(destinationRow * destinationColumns + destinationColumn);
		activatePane(nextPane);
		navigation = { ...navigation, focus, locationFocus: focus };
		workbenchPanes = setPaneFocus(workbenchPanes, nextPane.id, focus);
		return true;
	}

	async function focusActiveControl() {
		await tick();
		if (
			activeVirtualLocation &&
			!activeVirtualRecords.some((record) => record.recordId === virtualFocusedId)
		) {
			updateVirtualView(activePaneId, { focusedId: activeVirtualRecords[0]?.recordId ?? null });
		}
		if (activeVirtualLocation && !virtualFocusedId && navigation.focus.zone !== 'paneControls') {
			navigation = { ...navigation, focus: focusPaneControl(1, activePaneControlCount) };
		}
		if (activeVirtualLocation && virtualFocusedId && navigation.focus.zone !== 'paneControls') {
			focusVirtualRecord(virtualFocusedId);
			return;
		}
		const target = document.getElementById(focusIdForNavigation(navigation.focus));
		if (!target) return;
		if (isSlotFocus(navigation.focus)) return paintSlotFocus(true);
		target.focus();
	}

	function paintSlotFocus(focusGrid: boolean) {
		const target = document.getElementById(focusIdForNavigation(navigation.focus));
		if (!target) return;
		const grid = target.closest<HTMLElement>('[role="grid"]');
		grid?.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
		target.setAttribute('aria-selected', 'true');
		grid?.setAttribute('aria-activedescendant', target.id);
		if (focusGrid && grid && document.activeElement !== grid) grid.focus({ preventScroll: true });
		if (focusGrid) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		if (slotDomFocusTimer) clearTimeout(slotDomFocusTimer);
		slotDomFocusTimer = setTimeout(() => {
			slotDomFocusTimer = null;
			applyingSlotDomFocus = true;
			try {
				document
					.getElementById(focusIdForNavigation(navigation.focus))
					?.focus({ preventScroll: true });
			} finally {
				applyingSlotDomFocus = false;
			}
		}, 500);
	}

	function focusVirtualRecord(recordId: string | null, restoreAfterResize = false) {
		updateVirtualView(activePaneId, { focusedId: recordId });
		if (!recordId) return;
		navigation = {
			...navigation,
			focus: navigation.focus.zone === 'paneControls' ? focusBoxSlot(0) : navigation.focus,
			locationFocus: focusBoxSlot(0)
		};
		scheduleBoxesSessionPersist();
		if (
			!restoreAfterResize &&
			document.activeElement?.id === virtualRecordControlId(activePaneId, recordId)
		)
			return;
		if (activeVirtualLocation === 'recently-deleted') {
			void tick().then(() =>
				document.getElementById(virtualRecordControlId(activePaneId, recordId))?.focus()
			);
			return;
		}
		const index = activeVirtualRecords.findIndex((record) => record.recordId === recordId);
		const viewport = document.querySelector<HTMLElement>('.active-pane .virtual-browser .viewport');
		if (viewport && index >= 0) {
			const top = Math.floor(index / virtualColumns) * VIRTUAL_POKEMON_ROW_HEIGHT;
			if (top < viewport.scrollTop) viewport.scrollTop = top;
			else if (top + VIRTUAL_POKEMON_ROW_HEIGHT > viewport.scrollTop + viewport.clientHeight)
				viewport.scrollTop = top + VIRTUAL_POKEMON_ROW_HEIGHT - viewport.clientHeight;
			viewport.dispatchEvent(new Event('scroll'));
		}
		void tick().then(() =>
			document.getElementById(virtualRecordControlId(activePaneId, recordId))?.focus()
		);
	}

	function persistVirtualPreferences() {
		localStorage.setItem('pksx-virtual-view-v1', JSON.stringify(virtualPreferences));
	}

	function setVirtualPreferences(preferences: VirtualViewPreferences) {
		updateVirtualView(activePaneId, { preferences });
		persistVirtualPreferences();
		if (!activeVirtualRecords.some((record) => record.recordId === virtualFocusedId))
			updateVirtualView(activePaneId, { focusedId: activeVirtualRecords[0]?.recordId ?? null });
	}

	function openVirtualActionMenu(recordId: string) {
		if (
			busy ||
			catalogViewStale ||
			pendingSlotOperation ||
			virtualCarry ||
			activeSummonedWorkflow ||
			!getPokemonStorageCatalog().getRecord(recordId)
		)
			return;
		if (
			!summonedWorkflow.open(
				'virtual-record-menu',
				controlLauncher(virtualRecordControlId(activePaneId, recordId))
			)
		)
			return;
		virtualMenuRecordId = recordId;
		virtualMenuIndex = 0;
		void tick().then(() => document.getElementById('slot-action-0')?.focus());
	}

	function closeVirtualActionMenu() {
		virtualMenuRecordId = null;
		dismissActiveWorkflow();
	}

	function selectVirtualAction(command: SlotMenuCommandKey | 'close') {
		const recordId = virtualMenuRecordId;
		const paneId = activePane?.id;
		if (!recordId || command === 'close') {
			closeVirtualActionMenu();
			return;
		}
		virtualMenuRecordId = null;
		summonedWorkflow.dismiss();
		if (command === 'move' || command === 'copy') beginVirtualCarry(recordId, command);
		else if (command === 'store-automatically')
			void storeRecordAutomatically(recordId, paneId, true);
		else if (command === 'clear') {
			void moveToUnfiled(recordId);
			queueMicrotask(() => focusVirtualRecord(recordId));
		}
	}

	async function moveToUnfiled(recordId: string) {
		if (busy || catalogViewStale || pendingSlotOperation || virtualCarry) return;
		const catalog = getPokemonStorageCatalog();
		if (!catalog.getRecord(recordId)?.placement) return;
		busy = true;
		try {
			await catalog.place(recordId, null);
			if (!(await refreshCommittedCatalogView())) return;
			statusMessage = 'Pokemon moved to Unfiled.';
			toastHost.success(statusMessage);
		} catch (error) {
			toastHost.error(getErrorMessage(error));
		} finally {
			busy = false;
		}
	}

	function rememberPhysicalStorageBox(index: number) {
		const id = getPokemonStorageCatalog().listBoxes()[index]?.id;
		if (id) localStorage.setItem('pksx-last-physical-storage-box-id-v1', id);
	}

	function restoreVirtualFocusAfterAutomaticStore(recordId: string, paneId: string | undefined) {
		if (!paneId || activePaneId !== paneId || !virtualPaneIds.includes(paneId)) return;
		if (activeVirtualRecords.some((record) => record.recordId === recordId)) {
			focusVirtualRecord(recordId);
		} else {
			updateVirtualView(paneId, { focusedId: null });
			queueMicrotask(() => document.getElementById(locationControlId(paneId))?.focus());
		}
	}

	async function storeRecordAutomatically(recordId: string, paneId?: string, fromVirtual = false) {
		if (busy || catalogViewStale || pendingSlotOperation || virtualCarry) return;
		const catalog = getPokemonStorageCatalog();
		const record = catalog.getRecord(recordId);
		if (!record) {
			if (fromVirtual) restoreVirtualFocusAfterAutomaticStore(recordId, paneId);
			return;
		}
		busy = true;
		try {
			const destination = await catalog.storeAutomatically(
				recordId,
				localStorage.getItem('pksx-last-physical-storage-box-id-v1'),
				record.revision
			);
			if (!(await refreshCommittedCatalogView())) {
				if (fromVirtual) restoreVirtualFocusAfterAutomaticStore(recordId, paneId);
				return;
			}
			const boxes = catalog.listBoxes();
			const box = boxes.findIndex((item) => item.id === destination.storageBoxId);
			workbenchPanes = workbenchPanes.map((pane) =>
				pane.source.type === 'pokemon-storage' ? { ...pane, boxCount: boxes.length } : pane
			);
			if (paneId && box >= 0) {
				workbenchPanes = setPaneFocus(
					setPaneActiveBox(workbenchPanes, paneId, box),
					paneId,
					focusBoxSlot(destination.slot)
				);
				activePaneId = paneId;
				virtualPaneIds = virtualPaneIds.filter((id) => id !== paneId);
				navigation = {
					...navigation,
					activeBox: box,
					boxCount: boxes.length,
					focus: focusBoxSlot(destination.slot),
					locationFocus: focusBoxSlot(destination.slot)
				};
				localStorage.setItem('pksx-last-storage-location-v1', `physical-box-${box}`);
				rememberPhysicalStorageBox(box);
				queueMicrotask(focusActiveControl);
			}
			statusMessage = `Stored Pokemon in Storage Box ${box + 1}, Slot ${destination.slot + 1}.`;
			toastHost.success(statusMessage);
		} catch (error) {
			toastHost.error(getErrorMessage(error));
			if (fromVirtual) restoreVirtualFocusAfterAutomaticStore(recordId, paneId);
		} finally {
			busy = false;
		}
	}

	function openDeletedMenu(recordId: string) {
		if (
			busy ||
			catalogViewStale ||
			pendingSlotOperation ||
			virtualCarry ||
			activeSummonedWorkflow ||
			!activeVirtualRecords.some((record) => record.recordId === recordId)
		)
			return;
		if (
			!summonedWorkflow.open(
				'recently-deleted-menu',
				controlLauncher(virtualRecordControlId(activePaneId, recordId))
			)
		)
			return;
		deletedMenuRecordId = recordId;
		focusDeletedMenuCommand(0);
	}

	function closeDeletedMenu() {
		if (busy) return;
		dismissActiveWorkflow();
		deletedMenuRecordId = null;
	}

	function focusDeletedMenuCommand(index: number) {
		deletedMenuIndex = index;
		void tick().then(() => document.getElementById(`recently-deleted-command-${index}`)?.focus());
	}

	function focusDeletedConfirmCommand(index: number) {
		deletedConfirmIndex = index;
		void tick().then(() => document.getElementById(`recently-deleted-confirm-${index}`)?.focus());
	}

	function requestEmptyRecentlyDeleted() {
		if (busy || catalogViewStale || activeVirtualRecords.length === 0) return;
		if (activeSummonedWorkflow?.kind === 'recently-deleted-menu')
			openRelatedWorkflow('recently-deleted-confirmation', 'recently-deleted-command-2');
		else if (
			!summonedWorkflow.open(
				'recently-deleted-confirmation',
				controlLauncher(`${activePaneId}-recently-deleted-empty`)
			)
		)
			return;
		focusDeletedConfirmCommand(0);
	}

	function cancelDeletedConfirmation() {
		if (busy) return;
		dismissActiveWorkflow();
	}

	function selectDeletedMenuCommand(index: number) {
		if (index === 3) return closeDeletedMenu();
		if (index === 2) return requestEmptyRecentlyDeleted();
		const recordId = deletedMenuRecordId;
		if (!recordId) return;
		void changeDeletedRecords(
			index === 0
				? () =>
						getPokemonStorageCatalog()
							.restore(recordId)
							.then(() => undefined)
				: () => getPokemonStorageCatalog().deletePermanently(recordId),
			index === 0 ? 'Pokemon restored.' : 'Pokemon permanently deleted.',
			recordId
		);
	}

	function selectDeletedConfirmCommand(index: number) {
		if (index === 0) return cancelDeletedConfirmation();
		void changeDeletedRecords(
			() => getPokemonStorageCatalog().emptyRecentlyDeleted(),
			'Recently Deleted emptied.'
		);
	}

	async function changeDeletedRecords(
		action: () => Promise<void>,
		message: string,
		removedId?: string
	): Promise<boolean> {
		if (busy || catalogViewStale || !activePane) return false;
		const paneId = activePane.id;
		const previousRecords = virtualRecords(catalogManifest, virtualPreferences);
		const previousIndex = Math.max(
			0,
			previousRecords.findIndex((record) => record.recordId === removedId)
		);
		busy = true;
		try {
			await action();
			if (!(await refreshCommittedCatalogView())) return false;
			const remaining = virtualRecords(catalogManifest, virtualPreferences);
			const nextId = remaining[Math.min(previousIndex, remaining.length - 1)]?.recordId ?? null;
			updateVirtualView(activePaneId, { focusedId: nextId });
			summonedWorkflow.closeAll();
			deletedMenuRecordId = null;
			statusMessage = message;
			toastHost.success(message);
			await tick();
			if (nextId) focusVirtualRecord(nextId);
			else document.getElementById(locationControlId(paneId))?.focus();
			return true;
		} catch (error) {
			toastHost.error(getErrorMessage(error));
			return false;
		} finally {
			busy = false;
		}
	}

	function beginVirtualCarry(recordId: string, mode: 'move' | 'copy') {
		if (
			busy ||
			catalogViewStale ||
			pendingSlotOperation ||
			virtualCarry ||
			!activePane ||
			!activeVirtualLocation
		)
			return;
		if (!getPokemonStorageCatalog().getRecord(recordId)) return;
		virtualCarry = {
			recordId,
			source: getPokemonStorageCatalog().carrySource(recordId),
			mode,
			paneId: activePane.id,
			location: activeVirtualLocation
		};
		updateVirtualView(activePaneId, { focusedId: recordId });
		statusMessage = `${mode === 'move' ? 'Move' : 'Duplicate'} Pokemon, choose a physical destination.`;
		openBoxPicker(activePane);
	}

	function cancelVirtualCarry() {
		if (busy) return;
		const source = virtualCarry;
		if (!source) return;
		virtualCarry = null;
		virtualPaneIds = [...new Set([...virtualPaneIds, source.paneId])];
		updateVirtualView(source.paneId, {
			preferences: { ...virtualViewFor(source.paneId).preferences, location: source.location }
		});
		localStorage.setItem('pksx-last-storage-location-v1', source.location);
		activePaneId = source.paneId;
		statusMessage = 'Carry cancelled.';
		queueMicrotask(() => focusVirtualRecord(source.recordId));
	}

	async function completeVirtualCarry(
		destination: SaveSlotRef,
		destinationPane: BoxPaneState | undefined = activePane
	) {
		const pending = virtualCarry;
		if (!pending || busy || catalogViewStale) return;
		const catalog = getPokemonStorageCatalog();
		try {
			catalog.assertCarrySource(pending.source);
		} catch (error) {
			toastHost.error(getErrorMessage(error));
			return;
		}
		if (destinationPane?.source.type === 'save-file') {
			const destinationSlot = slotForRef(destination, destinationPane);
			if (
				destinationSlot?.kind !== 'empty' ||
				isInvalidPartyAppendDestination(destination, destinationSlot, destinationPane)
			) {
				toastHost.error('Choose an available empty Save File Slot.');
				return;
			}
			busy = true;
			try {
				const activeEngine = engine;
				if (!activeEngine) throw new Error('PKHeX Engine is unavailable.');
				const parsed = await activeEngine.readPreservationPayload(
					await catalog.readPayload(pending.recordId)
				);
				if (!parsed.ok) throw parsed.error;
				const sourceSlot = createSlotView({
					...parsed.value.projection,
					entityBytesBase64: btoa(String.fromCharCode(...parsed.value.entityBytes))
				});
				await applyStorageToSaveOperation(
					{
						kind: pending.mode,
						source: { zone: 'box', box: 0, slot: 0 },
						sourceLabel: pending.location,
						sourcePokemonLabel: sourceSlot.label
					},
					destination,
					destinationPane,
					{ recordId: pending.recordId, slot: sourceSlot }
				);
			} catch (error) {
				toastHost.error(getErrorMessage(error));
			} finally {
				busy = false;
			}
			return;
		}
		if (destinationPane?.source.type !== 'pokemon-storage' || destination.zone !== 'box') return;
		const placement = { storageBoxId: catalogBoxId(destination.box), slot: destination.slot };
		const current = catalog
			.listResolvedPlacements()
			.find((item) => item.recordId === pending.recordId)?.placement;
		const destinationId = catalogRecordAt(destination);
		if (current?.storageBoxId === placement.storageBoxId && current.slot === placement.slot) {
			cancelVirtualCarry();
			return;
		}
		if (destinationId && (pending.mode === 'copy' || !current)) {
			toastHost.error('Choose an empty destination Slot.');
			return;
		}
		busy = true;
		try {
			await catalog.commitCarry(pending.source, pending.mode, placement);
			virtualCarry = null;
			const refreshed = await refreshCommittedCatalogView();
			if (refreshed) {
				statusMessage = `${pending.mode === 'copy' ? 'Duplicated' : 'Moved'} Pokemon to ${boxNameFor(destination.box, destinationPane)}.`;
				toastHost.success(statusMessage);
			}
			queueMicrotask(focusActiveControl);
		} catch (error) {
			toastHost.error(getErrorMessage(error));
		} finally {
			busy = false;
		}
	}

	async function keepFocusedSlotVisible() {
		if (destinationInputSuspended || !isSlotFocus(navigation.focus)) return;
		await tick();
		document
			.getElementById(focusIdForNavigation(navigation.focus))
			?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function updateSlotDensity(grid: HTMLElement) {
		const slot = grid.querySelector<HTMLElement>('.slot');
		if (!slot) return;
		const { width, height } = slot.getBoundingClientRect();
		const size = Math.min(width, height);
		grid.dataset.slotDensity = size >= 66 ? 'full' : size >= 46 ? 'number' : 'compact';
	}

	function observeSlotDensity(grid: HTMLElement) {
		const slot = grid.querySelector<HTMLElement>('.slot');
		if (!slot) return;
		const resizeObserver = new ResizeObserver(() => updateSlotDensity(grid));
		resizeObserver.observe(slot);
		updateSlotDensity(grid);
		return () => resizeObserver.disconnect();
	}

	function focusIdForNavigation(focus: ControllerFocus) {
		if (focus.zone !== 'paneControls') return getFocusId(focus, activePaneBox);
		if (focus.index === 0) return collectionControlId(activePaneId);
		if (focus.index === 1) return locationControlId(activePaneId);
		return `close-pane-${activePaneId}`;
	}

	function dispatchPokemonEditor(action: NavigationAction) {
		if (action === 'previousBox' || action === 'nextBox') {
			exitPokemonEditorEnteredField();
			pageActivePokemonEditorSection(action === 'previousBox' ? -1 : 1);
			return;
		}

		if (pokemonEditorSession.view === 'discard') {
			dispatchPokemonEditorDiscard(action);
			return;
		}

		if (pokemonEditorSession.view === 'review') {
			if (action === 'back') requestClosePokemonEditor();
			else if (action === 'confirm') {
				const focus = pokemonEditorSession.focus;
				if (focus.zone === 'review') document.getElementById(focus.control)?.click();
			}
			return;
		}

		if (dispatchPokemonEditorEnteredField(action)) {
			return;
		}

		if (action === 'back') {
			requestClosePokemonEditor();
			return;
		}

		if (pokemonEditorSession.focus.zone === 'rail') {
			dispatchPokemonEditorRail(action);
			return;
		}

		if (pokemonEditorSession.focus.zone === 'content') {
			if (
				document.activeElement instanceof HTMLElement &&
				document.activeElement.closest('.editor-actions')
			) {
				dispatchPokemonEditorActions(action);
			} else {
				dispatchPokemonEditorContent(action);
			}
		}
	}

	function dispatchPokemonEditorRail(action: NavigationAction) {
		if (action === 'confirm') {
			focusPokemonEditorContent();
			return;
		}
		if (action !== 'left' && action !== 'right' && action !== 'up' && action !== 'down') return;

		const active = document.getElementById(
			`pokemon-editor-section-${pokemonEditorSession.section}`
		);
		const controls = Array.from(
			document.querySelectorAll<HTMLElement>('.pokemon-editor [data-editor-rail-section]')
		);
		if (!(active instanceof HTMLElement)) return;
		const candidate = closestDirectionalControl(active, controls, action);
		if (candidate) {
			candidate.click();
			return;
		}

		const content = pokemonEditorContentControls()[0];
		if (content && closestDirectionalControl(active, [content], action)) {
			focusPokemonEditorContent();
		}
	}

	function dispatchPokemonEditorContent(action: NavigationAction) {
		if (action === 'confirm') {
			activatePokemonEditorControl();
			return;
		}
		if (action !== 'left' && action !== 'right' && action !== 'up' && action !== 'down') return;

		const controls = pokemonEditorContentControls();
		const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		if (!active || !controls.includes(active)) {
			focusPokemonEditorContent();
			return;
		}
		const candidate = closestDirectionalControl(active, controls, action);
		if (candidate) {
			candidate.focus();
			candidate.scrollIntoView({ block: 'nearest', inline: 'nearest' });
			return;
		}
		if (document.querySelector('.pokemon-editor [data-combobox-open="true"]')) {
			const wrapped = action === 'down' || action === 'right' ? controls[0] : controls.at(-1);
			wrapped?.focus();
			wrapped?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
			return;
		}
		const rail = document.getElementById(`pokemon-editor-section-${pokemonEditorSession.section}`);
		if (rail instanceof HTMLElement && closestDirectionalControl(active, [rail], action)) {
			focusPokemonEditorRail();
			return;
		}
		if (action === 'down') focusPokemonEditorActions();
	}

	function dispatchPokemonEditorActions(action: NavigationAction) {
		if (action === 'confirm') {
			activatePokemonEditorControl();
			return;
		}
		const controls = pokemonEditorActionControls();
		const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const index = active instanceof HTMLButtonElement ? controls.indexOf(active) : -1;
		if (action === 'left' || action === 'right') {
			const offset = action === 'left' ? -1 : 1;
			controls[(Math.max(0, index) + offset + controls.length) % controls.length]?.focus();
		} else if (action === 'up') {
			focusPokemonEditorContent(true);
		}
	}

	function dispatchPokemonEditorDiscard(action: NavigationAction) {
		const controls = ['pokemon-editor-keep-editing', 'pokemon-editor-discard-edits']
			.map((id) => document.getElementById(id))
			.filter((element): element is HTMLButtonElement => element instanceof HTMLButtonElement);
		const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const index = active ? controls.indexOf(active as HTMLButtonElement) : -1;
		if (action === 'left' || action === 'right' || action === 'up' || action === 'down') {
			controls[index === 0 ? 1 : 0]?.focus();
		} else if (action === 'confirm') {
			controls[Math.max(0, index)]?.click();
		} else if (action === 'back') {
			keepEditingPokemonEditor();
		}
	}

	function dispatchPokemonAction(action: NavigationAction) {
		const controls = pokemonActionControls();
		const activeElement = document.activeElement;
		const currentIndex =
			activeElement instanceof HTMLButtonElement ? controls.indexOf(activeElement) : -1;

		switch (action) {
			case 'left':
			case 'up':
				focusPokemonActionControl(currentIndex - 1, controls);
				break;
			case 'right':
			case 'down':
				focusPokemonActionControl(currentIndex + 1, controls);
				break;
			case 'confirm':
				if (activeElement instanceof HTMLButtonElement && !activeElement.disabled) {
					activeElement.click();
				} else {
					focusPokemonActionControl(0, controls);
				}
				break;
			case 'back':
				backPokemonActions();
				break;
			case 'previousBox':
			case 'nextBox':
			case 'sourceAction':
				break;
		}
	}

	function dispatchLegalityReport(action: NavigationAction) {
		const controls = Array.from(
			document.querySelectorAll<HTMLElement>('[data-legality-report-control]:not(:disabled)')
		);
		const active = document.activeElement;
		const index = active instanceof HTMLElement ? controls.indexOf(active) : -1;
		const report = document.querySelector<HTMLElement>('.report-scroll');
		if (report && (action === 'up' || action === 'down')) {
			const maximum = report.scrollHeight - report.clientHeight;
			const next = Math.max(
				0,
				Math.min(
					maximum,
					report.scrollTop + (action === 'down' ? 1 : -1) * report.clientHeight * 0.75
				)
			);
			if (Math.abs(next - report.scrollTop) > 1) {
				report.scrollTop = next;
				return;
			}
		}
		if (action === 'left' || action === 'up') {
			controls[(Math.max(0, index) - 1 + controls.length) % controls.length]?.focus();
		} else if (action === 'right' || action === 'down') {
			controls[(Math.max(0, index) + 1) % controls.length]?.focus();
		} else if (action === 'confirm') {
			const control = controls[Math.max(0, index)];
			if (control instanceof HTMLButtonElement) control.click();
		} else if (action === 'back') {
			backLegalityReport();
		}
	}

	function pokemonActionControls() {
		return Array.from(
			document.querySelectorAll<HTMLButtonElement>('[data-pokemon-action-control]')
		).filter((control) => !control.disabled);
	}

	function focusPokemonActionControl(index: number, controls = pokemonActionControls()) {
		if (controls.length === 0) {
			return;
		}

		const nextIndex = ((index % controls.length) + controls.length) % controls.length;
		controls[nextIndex]?.focus();
	}

	function pokemonEditorContentControls() {
		const openCombobox = document.querySelector<HTMLElement>(
			'.pokemon-editor [data-combobox-open="true"]'
		);
		if (openCombobox) {
			return Array.from(
				openCombobox.querySelectorAll<HTMLElement>('input, [data-combobox-option]')
			).filter((control) => control.getClientRects().length > 0 && !control.matches(':disabled'));
		}

		const controls = Array.from(
			document.querySelectorAll<HTMLElement>(
				'.pokemon-editor .editor-content button:not([disabled]), .pokemon-editor .editor-content input:not([disabled]), .pokemon-editor .editor-content [tabindex="0"]'
			)
		).filter((control) => {
			return (
				control.getClientRects().length > 0 && !control.closest('[data-editor-active="false"]')
			);
		});
		if (controls.length > 0) return controls;

		const fallback = document.getElementById(
			`pokemon-editor-content-${pokemonEditorSession.section}`
		);
		return fallback instanceof HTMLElement && fallback.getClientRects().length > 0
			? [fallback]
			: [];
	}

	function pokemonEditorActionControls() {
		return Array.from(
			document.querySelectorAll<HTMLButtonElement>(
				'.pokemon-editor .editor-actions button:not([disabled])'
			)
		).filter((control) => control.getClientRects().length > 0);
	}

	function focusPokemonEditorActions() {
		const target = pokemonEditorActionControls()[0];
		if (!target) return;
		target.focus();
		target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function closestDirectionalControl(
		origin: HTMLElement,
		controls: HTMLElement[],
		direction: Extract<NavigationAction, 'left' | 'right' | 'up' | 'down'>
	) {
		const source = origin.getBoundingClientRect();
		const sourceX = source.left + source.width / 2;
		const sourceY = source.top + source.height / 2;
		let best: { control: HTMLElement; score: number } | null = null;

		for (const control of controls) {
			if (control === origin) continue;
			const rect = control.getBoundingClientRect();
			const dx = rect.left + rect.width / 2 - sourceX;
			const dy = rect.top + rect.height / 2 - sourceY;
			const primary =
				direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy;
			if (primary <= 1) continue;
			const cross = direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
			const score = primary + cross * 2;
			if (!best || score < best.score) best = { control, score };
		}
		return best?.control ?? null;
	}

	function dispatchPokemonEditorEnteredField(action: NavigationAction) {
		const editor = document.querySelector<HTMLElement>('.pokemon-editor');
		const enteredId = editor?.dataset.editorEnteredField;
		if (!editor || !enteredId) return false;

		const field = document.getElementById(enteredId);
		if (!(field instanceof HTMLElement) || !editor.contains(field)) return false;

		if (action === 'back') {
			exitPokemonEditorEnteredField();
			return true;
		}

		if (
			field instanceof HTMLInputElement &&
			field.type === 'number' &&
			(action === 'up' || action === 'down')
		) {
			if (action === 'up') field.stepUp();
			else field.stepDown();
			field.dispatchEvent(new Event('input', { bubbles: true }));
			return true;
		}

		return (
			field instanceof HTMLInputElement &&
			(action === 'left' || action === 'right' || action === 'up' || action === 'down')
		);
	}

	function exitPokemonEditorEnteredField() {
		const editor = document.querySelector<HTMLElement>('.pokemon-editor');
		const enteredId = editor?.dataset.editorEnteredField;
		const field = enteredId ? document.getElementById(enteredId) : null;
		if (!(field instanceof HTMLElement) || !editor?.contains(field)) return;

		if (field.closest('[data-combobox-open="true"]')) {
			field.click();
			return;
		}

		const active = document.activeElement;
		if (active instanceof HTMLElement && editor.contains(active)) active.blur();
		field.focus();
	}

	function activatePokemonEditorControl() {
		const activeElement = document.activeElement;
		if (
			activeElement instanceof HTMLElement &&
			activeElement.hasAttribute('data-combobox-search')
		) {
			document
				.querySelector<HTMLButtonElement>(
					'.pokemon-editor [data-combobox-open="true"] [data-combobox-option].active'
				)
				?.click();
			return;
		}
		if (activeElement instanceof HTMLButtonElement && !activeElement.disabled) {
			activeElement.click();
			return;
		}

		if (activeElement instanceof HTMLInputElement && activeElement.closest('.pokemon-editor')) {
			if (activeElement.dataset.controllerEditing === 'false') {
				activeElement.click();
				return;
			}
			return;
		}
	}

	function isSlotFocus(focus: typeof navigation.focus): focus is SlotFocus {
		return focus.zone === 'party' || focus.zone === 'box';
	}

	function dispatchClearSlotConfirmation(action: NavigationAction) {
		switch (action) {
			case 'left':
			case 'up':
				focusClearSlotCommand(clearSlotConfirmFocusIndex - 1);
				break;
			case 'right':
			case 'down':
				focusClearSlotCommand(clearSlotConfirmFocusIndex + 1);
				break;
			case 'confirm':
				if (clearSlotConfirmFocusIndex === 0) {
					cancelClearSlot();
				} else {
					confirmClearSlot();
				}
				break;
			case 'back':
				cancelClearSlot();
				break;
			case 'previousBox':
			case 'nextBox':
			case 'sourceAction':
				break;
		}
	}

	let selection = $state<{
		source: BoxSourceRef;
		bytes: Uint8Array | null;
		revision: number | null;
		slots: { box: number; slot: number }[];
	} | null>(null);

	type SelectedBoxSlot = { box: number; slot: number };
	let rangeAnchor = $state.raw<{
		paneId: string;
		box: number;
		slot: number;
		end: number;
		controller: boolean;
		base: SelectedBoxSlot[];
	} | null>(null);
	let boxDrag = $state.raw<{
		pane: BoxPaneState;
		box: number;
		grid: HTMLElement;
		pointerId: number;
		startX: number;
		startY: number;
		x: number;
		y: number;
		base: SelectedBoxSlot[];
		moved: boolean;
		keepPanes: boolean;
	} | null>(null);
	const singlePaneSelection = $derived(selection !== null && !boxDrag?.keepPanes);
	let suppressDragClick = false;
	function applySelectionRange(slots: SelectedBoxSlot[], base: SelectedBoxSlot[]) {
		if (selection)
			selection.slots = [
				...base.filter(
					(item) => !slots.some((ref) => ref.box === item.box && ref.slot === item.slot)
				),
				...slots
			];
	}
	function extendBoxSelection(from: number, to: number, controller = false) {
		const pane = activePane;
		if (!pane) return;
		if (!selection) beginSelection(pane);
		if (!selection) return;
		if (
			!rangeAnchor ||
			rangeAnchor.paneId !== pane.id ||
			rangeAnchor.box !== activePaneBox ||
			rangeAnchor.controller !== controller
		)
			rangeAnchor = {
				paneId: pane.id,
				box: activePaneBox,
				slot: from,
				end: from,
				controller,
				base: selection.slots.slice()
			};
		rangeAnchor = { ...rangeAnchor, end: to };
		const start = rangeAnchor.slot,
			slots: SelectedBoxSlot[] = [];
		for (
			let row = Math.min(Math.floor(start / BOX_COLUMNS), Math.floor(to / BOX_COLUMNS));
			row <= Math.max(Math.floor(start / BOX_COLUMNS), Math.floor(to / BOX_COLUMNS));
			row++
		)
			for (
				let col = Math.min(start % BOX_COLUMNS, to % BOX_COLUMNS);
				col <= Math.max(start % BOX_COLUMNS, to % BOX_COLUMNS);
				col++
			) {
				const slot = row * BOX_COLUMNS + col;
				if (slotForRef({ zone: 'box', box: activePaneBox, slot }, pane)?.kind === 'pokemon')
					slots.push({ box: activePaneBox, slot });
			}
		applySelectionRange(slots, rangeAnchor.base);
	}
	function beginBoxDrag(event: PointerEvent, pane: BoxPaneState, party: boolean) {
		suppressDragClick = false;
		if (
			event.pointerType !== 'mouse' ||
			event.button !== 0 ||
			party ||
			busy ||
			activeSummonedWorkflow ||
			pendingSlotOperation ||
			virtualCarry ||
			!(event.currentTarget instanceof HTMLElement)
		)
			return;
		if (
			selection &&
			(selection.source.id !== pane.source.id || selection.source.type !== pane.source.type)
		)
			return;
		activatePane(pane, false);
		rangeAnchor = null;
		boxDrag = {
			pane,
			box: pane.activeBox,
			grid: event.currentTarget,
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			x: event.clientX,
			y: event.clientY,
			base: selection?.slots.slice() ?? [],
			moved: false,
			keepPanes: !selection
		};
	}
	function moveBoxDrag(event: PointerEvent) {
		const drag = boxDrag;
		if (!drag || event.pointerId !== drag.pointerId) return;
		if (
			busy ||
			activeSummonedWorkflow ||
			!drag.grid.isConnected ||
			activePane?.source.type !== drag.pane.source.type ||
			activePane?.source.id !== drag.pane.source.id ||
			activePaneBox !== drag.box
		) {
			boxDrag = null;
			return;
		}
		if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4)
			return;
		if (!selection) beginSelection(drag.pane);
		if (!selection) return;
		drag.grid.setPointerCapture(event.pointerId);
		const left = Math.min(drag.startX, event.clientX),
			right = Math.max(drag.startX, event.clientX),
			top = Math.min(drag.startY, event.clientY),
			bottom = Math.max(drag.startY, event.clientY);
		const slots = [...drag.grid.querySelectorAll<HTMLButtonElement>('.slot.pokemon[data-box-slot]')]
			.filter((button) => {
				const rect = button.getBoundingClientRect();
				return rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top;
			})
			.map((button) => ({ box: drag.box, slot: Number(button.dataset.boxSlot) }));
		applySelectionRange(slots, drag.base);
		boxDrag = { ...drag, x: event.clientX, y: event.clientY, moved: true };
	}
	function endBoxDrag(event: PointerEvent) {
		if (!boxDrag || event.pointerId !== boxDrag.pointerId) return;
		suppressDragClick = boxDrag.moved;
		const button = document
			.elementFromPoint(event.clientX, event.clientY)
			?.closest<HTMLButtonElement>('[data-box-slot]');
		if (boxDrag.moved && button && boxDrag.grid.contains(button))
			focusBox(Number(button.dataset.boxSlot));
		boxDrag = null;
	}
	function consumeDragClick(event: MouseEvent) {
		const suppress = suppressDragClick;
		suppressDragClick = false;
		if (
			suppress &&
			event.detail > 0 &&
			event.target instanceof Element &&
			event.target.closest('.location-grid')
		) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}

	$effect(reconcileSelection);

	function reconcileSelection() {
		if (!selection || activeSummonedWorkflow) rangeAnchor = null;
		if (!selection) {
			if (activeSummonedWorkflow?.kind === 'selection-actions') dismissActiveWorkflow();
			return;
		}
		const pane = activePane;
		if (
			!pane ||
			virtualPaneIds.includes(pane.id) ||
			pane.source.type !== selection.source.type ||
			pane.source.id !== selection.source.id
		) {
			selection = null;
			statusMessage = 'Selection cleared after leaving its collection.';
			return;
		}
		const state = saveWorkspaceForPane(pane)?.state;
		if (
			(state && selection.bytes && !bytesEqual(state.bytes, selection.bytes)) ||
			(selection.revision !== null && catalogManifest?.revision !== selection.revision)
		) {
			selection = null;
			statusMessage = 'Selection cleared because its contents changed. Select Pokemon again.';
		}
	}

	function focusSelectionControls() {
		if (slotDomFocusTimer) clearTimeout(slotDomFocusTimer);
		slotDomFocusTimer = null;
		document
			.querySelector<HTMLButtonElement>('[data-selection-controls] button:not(:disabled)')
			?.focus();
	}

	let selectionMenuIndex = $state(0);
	function openSelectionActions() {
		if (
			!selection?.slots.length ||
			selection.source.type !== 'save-file' ||
			busy ||
			activeSummonedWorkflow
		)
			return;
		if (summonedWorkflow.open('selection-actions', controlLauncher('selection-actions'))) {
			if (slotDomFocusTimer) clearTimeout(slotDomFocusTimer);
			slotDomFocusTimer = null;
			selectionMenuIndex = 0;
			queueMicrotask(() => document.getElementById('selection-action-0')?.focus());
		}
	}
	let batchMode = $state<'copy' | 'move'>('copy');
	let batchSource = $state.raw<{
		paneId: string;
		state: WorkspaceState;
		sources: SaveSlotRef[];
	} | null>(null);
	function openStorageBatch(mode: 'copy' | 'move', single = false) {
		const pane = single ? summonedSlotPane : activePane;
		const state = saveWorkspaceForPane(pane)?.state;
		const launcher = summonedSlotLauncher;
		const sources: SaveSlotRef[] | undefined =
			single && launcher
				? [slotRefForLauncher(launcher)]
				: selection?.slots.map((ref) => ({ zone: 'box', ...ref }));
		if (
			!pane ||
			!state ||
			!sources?.length ||
			busy ||
			(!single && (!selection?.bytes || !bytesEqual(state.bytes, selection.bytes)))
		)
			return;
		batchSource = { paneId: pane.id, state, sources };
		batchMode = mode;
		if (activeSummonedWorkflow)
			openRelatedWorkflow(
				'storage-batch',
				single
					? slotCommandLauncherId(mode === 'copy' ? 'copy-to-storage' : 'move-to-storage')
					: `selection-action-${selectionMenuIndex}`
			);
		else summonedWorkflow.open('storage-batch', controlLauncher('selection-actions'));
		queueMicrotask(() => document.querySelector<HTMLButtonElement>('.batch button')?.focus());
	}
	function closeStorageBatch() {
		if (busy) return;
		batchSource = null;
		dismissActiveWorkflow();
	}
	function currentBatchState() {
		const state = saveWorkspaceForPane(
			workbenchPanes.find((pane) => pane.id === batchSource?.paneId)
		)?.state;
		if (
			!batchSource ||
			!state ||
			state.file.id !== batchSource.state.file.id ||
			!bytesEqual(state.bytes, batchSource.state.bytes)
		)
			throw new Error('Source changed. Preview again.');
		return state;
	}
	async function previewSelectedStorageBatch(startingBoxId: string) {
		const state = currentBatchState();
		if (!engine || !batchSource) throw new Error('Source unavailable.');
		return previewSaveStorageBatch({
			state,
			sources: batchSource.sources,
			mode: batchMode,
			startingBoxId,
			engine,
			catalog: getPokemonStorageCatalog()
		});
	}

	async function applySelectedStorageBatch(batch: SaveStorageBatch) {
		const state = currentBatchState();
		if (!bytesEqual(state.bytes, batch.state.bytes))
			throw new Error('Selection changed. Preview again.');
		busy = true;
		try {
			const next = await applySaveStorageBatch(batch, storage, getPokemonStorageCatalog());
			selection = null;
			batchSource = null;
			summonedWorkflow.closeAll();
			if (loadedSave?.file.id === next.file.id) {
				loadedSave = next;
				publishActiveWorkspace(next);
			}
			installMutatedSaveProjection(next, next.workspace.boxSlots[0]?.box ?? activePaneBox);
			await refreshCommittedCatalogView();
			toastHost.success(
				`${batch.mode === 'copy' ? 'Copied' : 'Moved'} ${batch.labels.length} Pokemon to Storage.`
			);
			navigation = { ...navigation, focus: navigation.locationFocus };
			queueMicrotask(focusActiveControl);
		} catch (error) {
			if (error instanceof BatchCommitUncertainError) window.location.reload();
			throw error;
		} finally {
			busy = false;
		}
	}

	function beginSelection(pane: BoxPaneState | undefined = activePane) {
		if (!pane || busy || pendingSlotOperation || virtualCarry || virtualPaneIds.includes(pane.id))
			return;
		rangeAnchor = null;
		const state = saveWorkspaceForPane(pane)?.state;
		if (pane.source.type === 'save-file' && !state) return;
		selection = {
			source: pane.source,
			bytes: state?.bytes.slice() ?? null,
			revision: pane.source.type === 'pokemon-storage' ? (catalogManifest?.revision ?? null) : null,
			slots: []
		};
		statusMessage = 'Select mode. Confirm or tap Pokemon to toggle selection.';
	}

	function toggleSelectedSlot(ref: SaveSlotRef, pane: BoxPaneState | undefined = activePane) {
		if (
			!selection ||
			!pane ||
			virtualPaneIds.includes(pane.id) ||
			ref.zone !== 'box' ||
			busy ||
			pane.source.type !== selection.source.type ||
			pane.source.id !== selection.source.id ||
			slotForRef(ref, pane)?.kind !== 'pokemon'
		)
			return;
		rangeAnchor = null;
		const found = selection.slots.some((item) => item.box === ref.box && item.slot === ref.slot);
		selection.slots = found
			? selection.slots.filter((item) => item.box !== ref.box || item.slot !== ref.slot)
			: [...selection.slots, { box: ref.box, slot: ref.slot }];
	}

	function selectCurrentBox() {
		if (!selection || !activePane || navigation.locationFocus.zone !== 'box') return;
		for (let slot = 0; slot < BOX_SLOT_COUNT; slot++) {
			const ref = { zone: 'box' as const, box: activePaneBox, slot };
			if (!selection.slots.some((item) => item.box === ref.box && item.slot === slot))
				toggleSelectedSlot(ref);
		}
	}

	function handleAppKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') boxDrag = null;
		if (activeSummonedWorkflow?.kind === 'storage-batch') return;
		if (
			activeSummonedWorkflow?.kind === 'backup-browser' ||
			activeSummonedWorkflow?.kind === 'quick-search' ||
			activeSummonedWorkflow?.kind === 'save-import-match'
		)
			return;
		if (
			(event.key === '-' || event.key === 'Select') &&
			!activeSummonedWorkflow &&
			!(event.target instanceof HTMLInputElement)
		) {
			event.preventDefault();
			if (selection) selection = null;
			else beginSelection();
			return;
		}
		if (
			selection &&
			!activeSummonedWorkflow &&
			document.activeElement instanceof HTMLElement &&
			document.activeElement.closest('[data-selection-controls]')
		) {
			const action = keyboardAction(event);
			if (action === 'previousBox' || action === 'nextBox' || action === 'carryMode') {
				event.preventDefault();
				dispatch(action);
			} else if (event.key === 'Escape') {
				event.preventDefault();
				selection = null;
				queueMicrotask(focusActiveControl);
			}
			return;
		}
		const action = keyboardAction(event);
		if (
			storageBoxOrganizerOpen &&
			event.target instanceof HTMLInputElement &&
			!isControllerKeyboardEvent(event) &&
			event.key !== 'Escape'
		)
			return;
		if (event.target instanceof HTMLElement && event.target.closest('.virtual-browser .filters'))
			return;

		if (!action) {
			return;
		}
		if (
			selection &&
			!activeSummonedWorkflow &&
			!busy &&
			isControllerKeyboardEvent(event) &&
			action === 'confirm' &&
			rangeAnchor?.controller
		) {
			event.preventDefault();
			rangeAnchor = null;
			return;
		}
		const controllerRange =
			isControllerKeyboardEvent(event) &&
			selection !== null &&
			navigation.focus.zone === 'box' &&
			Boolean(document.activeElement?.closest('.location-grid'));
		const rangeMovement = event.key.startsWith('Arrow') && (event.shiftKey || controllerRange);
		if (!rangeMovement) rangeAnchor = null;
		if (
			rangeMovement &&
			!event.ctrlKey &&
			!event.metaKey &&
			!event.altKey &&
			event.key.startsWith('Arrow') &&
			!busy &&
			!activeSummonedWorkflow &&
			!activeVirtualLocation &&
			!pendingSlotOperation &&
			!virtualCarry &&
			navigation.focus.zone === 'box' &&
			document.activeElement?.closest('.location-grid')
		) {
			event.preventDefault();
			syncNavigationFocusFromActiveElement();
			const from = navigation.locationFocus.slot;
			if (action !== 'up' || from >= BOX_COLUMNS) dispatchNavigation(action);
			if (navigation.focus.zone === 'box')
				extendBoxSelection(from, navigation.focus.slot, controllerRange);
			return;
		}

		if (
			(pokemonEditor || pokemonCreation) &&
			!isControllerKeyboardEvent(event) &&
			isNativeEditorActivation(event, action)
		) {
			return;
		}

		event.preventDefault();
		syncNavigationFocusFromActiveElement();
		if (pokemonEditor || pokemonCreation) {
			dispatch(action);
			return;
		}

		dispatch(action);
	}

	function syncNavigationFocusFromActiveElement() {
		const activeElement = document.activeElement;
		if (!(activeElement instanceof HTMLElement)) {
			return;
		}
		if (activeElement.getAttribute('role') === 'grid') {
			const activeDescendant = activeElement.getAttribute('aria-activedescendant') ?? '';
			const partySlot = /^party-slot-(\d+)$/.exec(activeDescendant);
			const boxSlot = /^box-\d+-slot-(\d+)$/.exec(activeDescendant);
			if (partySlot)
				navigation = setLocationFocus(navigation, focusPartySlot(Number(partySlot[1])));
			if (boxSlot) navigation = setLocationFocus(navigation, focusBoxSlot(Number(boxSlot[1])));
			return;
		}

		const paneControlIndex = activeElement.dataset.paneControlIndex;
		if (paneControlIndex !== undefined) {
			navigation = {
				...navigation,
				focus: focusPaneControl(Number(paneControlIndex), activePaneControlCount)
			};
			return;
		}

		const partySlotMatch = activeElement.id.match(/^party-slot-(\d+)$/);
		if (partySlotMatch) {
			navigation = setLocationFocus(navigation, focusPartySlot(Number(partySlotMatch[1])));
			return;
		}

		const boxSlotMatch = activeElement.id.match(/^box-\d+-slot-(\d+)$/);
		if (boxSlotMatch) {
			navigation = setLocationFocus(navigation, focusBoxSlot(Number(boxSlotMatch[1])));
		}
	}

	function focusParty(slot: number) {
		lastDomFocusedSaveSlot = null;
		const focus = focusPartySlot(slot);
		if (navigation.locationFocus.zone === 'party' && navigation.locationFocus.slot === slot) return;
		navigation = setLocationFocus(navigation, focus);
		if (activePane?.focus.zone !== navigation.locationFocus.zone) {
			workbenchPanes = setPaneFocus(workbenchPanes, activePaneId, navigation.locationFocus);
		} else {
			scheduleBoxesSessionPersist();
		}
		queueMicrotask(focusActiveControl);
	}

	function focusBox(slot: number) {
		lastDomFocusedSaveSlot = null;
		const focus = focusBoxSlot(slot);
		if (navigation.locationFocus.zone === 'box' && navigation.locationFocus.slot === slot) return;
		navigation = setLocationFocus(navigation, focus);
		if (activePane?.focus.zone !== navigation.locationFocus.zone) {
			workbenchPanes = setPaneFocus(workbenchPanes, activePaneId, navigation.locationFocus);
		} else {
			scheduleBoxesSessionPersist();
		}
		queueMicrotask(focusActiveControl);
	}

	function changePaneLocation(pane: BoxPaneState, action: 'previousBox' | 'nextBox') {
		lastDomFocusedSaveSlot = null;
		const paneActive = pane.id === activePaneId;
		const previousBox = paneActive ? navigation.activeBox : pane.activeBox;
		const locationFocus = paneActive ? navigation.locationFocus : pane.focus;
		const state = applyNavigationAction(
			{
				...navigation,
				activeBox: previousBox,
				boxCount: Math.max(1, pane.boxCount),
				focus: paneActive ? navigation.focus : pane.focus,
				locationFocus
			},
			action,
			{
				paneControlCount: paneControlCountFor(),
				partyAvailable: paneHasParty(pane),
				carryActive: pendingSlotOperation !== null
			}
		);
		workbenchPanes = setPaneFocus(
			setPaneActiveBox(workbenchPanes, pane.id, state.activeBox),
			pane.id,
			state.locationFocus
		);
		if (paneActive) navigation = state;

		if (state.locationFocus.zone === 'box' && state.activeBox !== previousBox) {
			if (pane.source.type === 'pokemon-storage') rememberPhysicalStorageBox(state.activeBox);
			if (
				loadedSave &&
				paneActive &&
				pane.source.type === 'save-file' &&
				pane.source.id === loadedSave.file.id
			) {
				queuePaneBoxLoad(pane.id, state.activeBox);
			} else if (pane.source.type === 'save-file') {
				queuePaneBoxLoad(pane.id, state.activeBox);
			}
		}
		queueMicrotask(focusActiveControl);
	}

	function slotLauncher(
		focus: SlotFocus,
		pane: BoxPaneState | undefined = activePane,
		box: number | null = focus.zone === 'box' ? (pane?.activeBox ?? activePaneBox) : null
	): SummonedWorkflowLauncher {
		return {
			type: 'slot',
			id:
				focus.zone === 'party'
					? `party-slot-${focus.slot}`
					: `box-${box ?? activePaneBox}-slot-${focus.slot}`,
			paneId: pane?.id ?? activePaneId,
			box,
			focus
		};
	}

	function controlLauncher(id: string): SummonedWorkflowLauncher {
		return { type: 'control', id };
	}

	function launcherForFocus(focus: ControllerFocus): SummonedWorkflowLauncher {
		return isSlotFocus(focus) ? slotLauncher(focus) : controlLauncher(focusIdForNavigation(focus));
	}

	function openSlotMenu(source: SaveSlotRef, pane: BoxPaneState | undefined = activePane) {
		if (selection) {
			toggleSelectedSlot(source, pane);
			return;
		}
		if (!paneSlotActionsReady(pane, source)) return;
		if (catalogViewStale && pane?.source.type === 'pokemon-storage') {
			toastHost.error('Reload Boxes before changing Pokemon Storage Slots.');
			return;
		}
		const focus = source.zone === 'party' ? focusPartySlot(source.slot) : focusBoxSlot(source.slot);
		if (
			!summonedWorkflow.open(
				'slot-menu',
				slotLauncher(focus, pane, source.zone === 'box' ? source.box : null)
			)
		)
			return;
		slotMenuPokemonActionRequest += 1;
		slotMenuPokemonActionPreview = null;
		slotMenuPokemonActionsLoading = false;
		navigation = { ...navigation, focus: { zone: 'actions', index: 0 } };
		queueMicrotask(focusActiveControl);
		if (focusedSlot.kind === 'pokemon') void loadSlotMenuPokemonActions();
	}

	function currentSlotMenuCommandKey(): SlotMenuCommandKey | 'close' {
		if (navigation.focus.zone !== 'actions') return 'close';
		return slotMenuCommands[navigation.focus.index]?.key ?? 'close';
	}

	function restoreSlotMenuCommandFocus(command: SlotMenuCommandKey | 'close') {
		const index =
			command === 'close'
				? slotMenuCommands.length
				: slotMenuCommands.findIndex((candidate) => candidate.key === command);
		navigation = {
			...navigation,
			focus: { zone: 'actions', index: index < 0 ? slotMenuCommands.length : index }
		};
		queueMicrotask(focusActiveControl);
	}

	async function loadSlotMenuPokemonActions() {
		const activeEngine = engine;
		const context = pokemonActionContextForFocusedSlot();
		if (!activeEngine || !context) return;

		const request = (slotMenuPokemonActionRequest += 1);
		slotMenuPokemonActionsLoading = true;
		try {
			const result = await requestPokemonActionPreview(activeEngine, context.target);
			if (
				request !== slotMenuPokemonActionRequest ||
				activeSummonedWorkflow?.kind !== 'slot-menu'
			) {
				return;
			}
			if (result.ok) {
				const focusedCommand = currentSlotMenuCommandKey();
				slotMenuPokemonActionPreview = result.value;
				await tick();
				restoreSlotMenuCommandFocus(focusedCommand);
			}
		} finally {
			if (request === slotMenuPokemonActionRequest) slotMenuPokemonActionsLoading = false;
		}
	}

	function openRelatedWorkflow(kind: SummonedWorkflowKind, launcherId?: string) {
		const launcherFocus = navigation.focus;
		summonedWorkflow.openRelated(
			kind,
			controlLauncher(launcherId ?? getFocusId(launcherFocus, activePaneBox))
		);
	}

	function slotCommandLauncherId(command: SlotMenuCommandKey) {
		const index = slotMenuCommands.findIndex((candidate) => candidate.key === command);
		return index >= 0 ? `slot-action-${index}` : getFocusId(navigation.focus, activePaneBox);
	}

	function dismissActiveWorkflow() {
		const launcher = summonedWorkflow.dismiss();
		if (!launcher) return;
		if (launcher.type === 'slot') {
			const pane = workbenchPanes.find(({ id }) => id === launcher.paneId);
			if (pane) {
				activePaneId = pane.id;
				workbenchPanes = setPaneFocus(
					setPaneActiveBox(workbenchPanes, pane.id, launcher.box ?? pane.activeBox),
					pane.id,
					launcher.focus
				);
				navigation = {
					...navigation,
					activeBox: launcher.box ?? pane.activeBox,
					boxCount: pane.boxCount,
					focus: launcher.focus,
					locationFocus: launcher.focus
				};
			}
		}
		requestFocus(launcher.id, { orElse: focusActiveControl });
	}

	function closeSlotMenu() {
		if (pokemonCreationBusyRequest !== null) {
			busy = false;
			pokemonCreationBusyRequest = null;
		}
		pokemonCreationRequest += 1;
		slotMenuPokemonActionRequest += 1;
		slotMenuPokemonActionPreview = null;
		slotMenuPokemonActionsLoading = false;
		dismissActiveWorkflow();
	}

	function collectionControlId(paneId: string) {
		return `collection-control-${paneId}`;
	}

	function locationControlId(paneId: string) {
		return `location-control-${paneId}`;
	}

	function focusPaneHeaderControl(pane: BoxPaneState, index: number, controlCount: number) {
		const locationFocus = pane.id === activePaneId ? navigation.locationFocus : pane.focus;
		activatePane(pane);
		navigation = {
			...navigation,
			focus: focusPaneControl(index, controlCount),
			locationFocus
		};
	}

	function matchesBoxMenuTarget(pane: BoxPaneState, target: BoxMenuTarget) {
		return (
			pane.id === target.paneId &&
			pane.source.type === target.source.type &&
			pane.source.id === target.source.id
		);
	}

	function openBoxMenu(pane: BoxPaneState) {
		if (pendingSlotOperation || virtualCarry || activeSummonedWorkflow) return;

		const launcher = isSlotFocus(navigation.focus)
			? slotLauncher(navigation.focus, pane)
			: launcherForFocus(navigation.focus);
		if (!summonedWorkflow.open('box-menu', launcher)) return;
		boxMenuTarget = { paneId: pane.id, source: { ...pane.source } };
		navigation = { ...navigation, focus: { zone: 'actions', index: 0 } };
		queueMicrotask(() => focusBoxMenuCommand(0));
	}

	function closeBoxMenu() {
		boxMenuTarget = null;
		dismissActiveWorkflow();
	}

	function openBoxPicker(pane: BoxPaneState) {
		if (
			activeSummonedWorkflow ||
			pane.boxCount < 1 ||
			((pendingSlotOperation || virtualCarry) && pane.id !== activePaneId)
		)
			return;

		const launcher =
			(pendingSlotOperation || (virtualCarry && !activeVirtualLocation)) &&
			isSlotFocus(navigation.focus)
				? slotLauncher(navigation.focus, pane)
				: controlLauncher(locationControlId(pane.id));
		if (!summonedWorkflow.open('box-picker', launcher)) return;
		boxPickerTarget = { paneId: pane.id, source: { ...pane.source } };
		const selectedIndex = virtualPaneIds.includes(pane.id)
			? boxPickerLocations.findIndex(
					(item) => item.id === virtualViewFor(pane.id).preferences.location
				)
			: boxPickerLocations.findIndex((item) => item.id === `physical-box-${pane.activeBox}`);
		boxPickerControllerFocus = {
			zone: 'locations',
			locationIndex: Math.max(0, selectedIndex),
			formIndex: 0
		};
		queueMicrotask(() => focusBoxPickerLocation(Math.max(0, selectedIndex)));
	}

	function closeBoxPicker() {
		boxPickerTarget = null;
		boxPickerControllerFocus = { zone: 'locations', locationIndex: 0, formIndex: 0 };
		boxPickerColumnCount = 1;
		dismissActiveWorkflow();
	}

	function focusBoxPickerLocation(index: number) {
		if (boxPickerLocations.length === 0) return;
		focusBoxPickerTarget({
			zone: 'locations',
			locationIndex: Math.max(0, Math.min(index, boxPickerLocations.length - 1)),
			formIndex: 0
		});
	}

	function focusBoxPickerTarget(focus: BoxPickerControllerFocus) {
		boxPickerControllerFocus = focus;
		const id =
			focus.zone === 'locations' || focus.zone === 'reorder-targets'
				? `box-picker-location-${focus.locationIndex}`
				: focus.zone === 'rename-command'
					? 'box-picker-rename-command'
					: focus.zone === 'reorder-command'
						? 'box-picker-reorder-command'
						: ['box-name-input', 'box-name-cancel', 'box-name-submit'][focus.formIndex];
		if (id) queueMicrotask(() => document.getElementById(id)?.focus());
	}

	function setBoxPickerControllerFocus(focus: BoxPickerControllerFocus) {
		boxPickerControllerFocus = focus;
	}

	function selectBoxPickerLocation(location: BoxPickerLocation) {
		const pane = boxPickerPane;
		if (!pane) return;
		if (location.location.kind === 'virtual') {
			if (pane.source.type !== 'pokemon-storage' || pendingSlotOperation || virtualCarry) return;
			virtualPaneIds = [...new Set([...virtualPaneIds, pane.id])];
			updateVirtualView(pane.id, {
				preferences: {
					...virtualViewFor(pane.id).preferences,
					location: location.location.id as VirtualLocation
				}
			});
			activePaneId = pane.id;
			persistVirtualPreferences();
			localStorage.setItem('pksx-last-storage-location-v1', location.location.id);
			updateVirtualView(pane.id, { focusedId: virtualRecordsFor(pane.id)[0]?.recordId ?? null });
			closeBoxPicker();
			queueMicrotask(() => focusVirtualRecord(virtualFocusedId));
			return;
		}
		virtualPaneIds = virtualPaneIds.filter((id) => id !== pane.id);
		if (pane.source.type === 'pokemon-storage') {
			localStorage.setItem('pksx-last-storage-location-v1', location.id);
			rememberPhysicalStorageBox(location.location.box);
		}

		const box = Math.min(location.location.box, Math.max(0, pane.boxCount - 1));
		const locationFocus = projectSlotCoordinate(
			pane.id === activePaneId ? navigation.locationFocus : pane.focus,
			'box'
		);
		const returnFocus =
			pendingSlotOperation || virtualCarry
				? locationFocus
				: focusPaneControl(1, paneControlCountFor());
		summonedWorkflow.dismiss();
		boxPickerTarget = null;
		boxPickerControllerFocus = { zone: 'locations', locationIndex: 0, formIndex: 0 };
		boxPickerColumnCount = 1;
		activePaneId = pane.id;
		workbenchPanes = setPaneFocus(
			setPaneActiveBox(workbenchPanes, pane.id, box),
			pane.id,
			locationFocus
		);
		navigation = {
			...navigation,
			activeBox: box,
			boxCount: Math.max(1, pane.boxCount),
			focus: returnFocus,
			locationFocus
		};

		if (pane.source.type === 'save-file' && box !== pane.activeBox) {
			if (loadedSave?.file.id === pane.source.id)
				void loadWorkspaceForSave(loadedSave, box, pane.id);
			else void refreshPaneWorkspace(pane.id, box);
		}
		queueMicrotask(focusActiveControl);
	}

	async function renameBoxPickerLocation(location: BoxPickerLocation, name: string) {
		if (pendingSlotOperation || virtualCarry)
			return 'Finish or cancel Carry before renaming a Box.';
		const target = boxPickerTarget;
		const pane = boxPickerPane;
		const paneWorkspace = saveWorkspaceForPane(pane);
		if (
			!target ||
			!pane ||
			!paneWorkspace ||
			target.source.type !== 'save-file' ||
			location.location.kind !== 'physical-box'
		) {
			return 'The Save File Workspace is no longer available.';
		}

		const coordinator = getSaveFileEditCoordinator();
		const origin = coordinator.openWorkspace(paneWorkspace.state, pane.activeBox);
		const result = await coordinator.enqueueEdit(origin, {
			key: `box-name:${location.location.box}`,
			operation: { boxName: { box: location.location.box, name } },
			isResultCurrent: () => true,
			publish: (state, publishedBox) => installBoxMutation(state, publishedBox)
		});
		if (!result.ok) return result.message;
		return null;
	}

	async function reorderBoxPickerLocation(
		source: BoxPickerLocation,
		destination: BoxPickerLocation
	) {
		if (pendingSlotOperation || virtualCarry) return 'Finish or cancel Carry before moving a Box.';
		const target = boxPickerTarget;
		const pane = boxPickerPane;
		const paneWorkspace = saveWorkspaceForPane(pane);
		if (
			!target ||
			!pane ||
			!paneWorkspace ||
			target.source.type !== 'save-file' ||
			source.location.kind !== 'physical-box' ||
			destination.location.kind !== 'physical-box'
		) {
			return 'The Save File Workspace is no longer available.';
		}

		const box = source.location.box;
		const destinationBox = destination.location.box;
		if (box === destinationBox) return null;
		const coordinator = getSaveFileEditCoordinator();
		const activeBox = boxIndexAfterMove(pane.activeBox, box, destinationBox);
		const origin = coordinator.openWorkspace(paneWorkspace.state, activeBox);
		const result = await coordinator.enqueueEdit(origin, {
			key: `box-move:${box}:${destinationBox}`,
			operation: { boxMove: { box, destination: destinationBox } },
			isResultCurrent: () => true,
			publish: (state, publishedBox) =>
				installBoxMutation(state, publishedBox, (index) =>
					boxIndexAfterMove(index, box, destinationBox)
				)
		});
		if (!result.ok) return result.message;
		return null;
	}

	function installBoxMutation(
		state: WorkspaceState,
		publishedBox: number,
		remap: (index: number) => number = (index) => index
	) {
		const previousPanes = workbenchPanes;
		for (const pane of previousPanes) {
			if (pane.source.type === 'save-file' && pane.source.id === state.file.id) {
				beginPaneWorkspaceRequest(pane.id, false);
			}
		}
		workbenchPanes = previousPanes.map((pane) =>
			pane.source.type === 'save-file' && pane.source.id === state.file.id
				? {
						...pane,
						activeBox: remap(pane.activeBox),
						source: { ...pane.source, dirty: state.dirty }
					}
				: pane
		);

		const activeBefore = previousPanes.find((pane) => pane.id === activePaneId);
		if (activeBefore?.source.type === 'save-file' && activeBefore.source.id === state.file.id) {
			navigation = { ...navigation, activeBox: remap(navigation.activeBox) };
		}

		const nextPaneWorkspaces = { ...savePaneWorkspaces };
		const missingProjections: Array<{ paneId: string; box: number }> = [];
		for (const pane of previousPanes) {
			if (pane.source.type !== 'save-file' || pane.source.id !== state.file.id) continue;
			const current = nextPaneWorkspaces[pane.id];
			if (!current) {
				missingProjections.push({ paneId: pane.id, box: remap(pane.activeBox) });
				continue;
			}
			const loadedBox = remap(current.loadedBox);
			nextPaneWorkspaces[pane.id] =
				loadedBox === publishedBox
					? { state, loadedBox }
					: {
							loadedBox,
							state: {
								...current.state,
								bytes: state.bytes,
								dirty: state.dirty,
								automaticBackupCreated: state.automaticBackupCreated,
								workspace: {
									...current.state.workspace,
									boxNames: state.workspace.boxNames
								}
							}
						};
		}
		savePaneWorkspaces = nextPaneWorkspaces;

		if (loadedSave?.file.id === state.file.id) {
			loadedSave = state;
			publishActiveWorkspace(state);
		}
		for (const projection of missingProjections) {
			void loadWorkspaceForSave(state, projection.box, projection.paneId);
		}
	}

	function focusBoxMenuCommand(index: number) {
		const clamped = Math.max(0, Math.min(index, boxMenuCommands.length - 1));
		navigation = { ...navigation, focus: { zone: 'actions', index: clamped } };
		requestFocus(`box-menu-command-${clamped}`);
	}

	function selectBoxMenuCommand(command: BoxMenuCommandKey) {
		if (busy || !boxMenuCommands.some(({ key, reason }) => key === command && !reason)) return;

		switch (command) {
			case 'select':
				beginSelection(boxMenuPane ?? activePane);
				closeBoxMenu();
				break;
			case 'organize-storage-boxes':
				openStorageBoxOrganizer();
				break;
			case 'undo-storage-organization':
				void undoStorageOrganization();
				break;
			case 'export-copy':
				void exportBoxMenuSave(true);
				break;
			case 'export':
				if (boxMenuLinkedFile) {
					exportTarget = boxMenuTarget;
					focusBoxMenuCommand(0);
				} else void exportBoxMenuSave();
				break;
			case 'export-confirm':
				exportTarget = null;
				void exportBoxMenuSave();
				break;
			case 'export-cancel':
				exportTarget = null;
				focusBoxMenuCommand(0);
				break;
			case 'save-backup':
				void saveBoxMenuBackup();
				break;
			case 'legality-report':
				openSaveFileLegalityReport();
				break;
			case 'switch':
				openRelatedSourcePicker(boxMenuTarget?.paneId ?? null);
				break;
			case 'open-another':
				openRelatedSourcePicker(null);
				break;
			case 'close':
				closeBoxMenuPane();
				break;
		}
	}

	function openStorageBoxOrganizer() {
		if (
			pendingSlotOperation ||
			carryState ||
			virtualCarry ||
			boxMenuTarget?.source.type !== 'pokemon-storage'
		)
			return;
		const index = boxMenuCommands.findIndex(({ key }) => key === 'organize-storage-boxes');
		summonedWorkflow.openRelated(
			'storage-box-organizer',
			controlLauncher(`box-menu-command-${index}`)
		);
		queueMicrotask(() => document.querySelector<HTMLElement>('[data-organizer-control]')?.focus());
	}

	async function changeStorageBoxes(change: () => Promise<unknown>): Promise<string | null> {
		if (busy || pendingSlotOperation || carryState || virtualCarry || catalogViewStale)
			return 'Storage Box editing is unavailable.';
		busy = true;
		const catalog = getPokemonStorageCatalog();
		const before = catalog.listBoxes();
		const selectedIds = new Map(
			workbenchPanes
				.filter((pane) => pane.source.type === 'pokemon-storage')
				.map((pane) => [pane.id, before[pane.activeBox]?.id])
		);
		try {
			await change();
			if (!(await refreshCommittedCatalogView()))
				return 'Storage Boxes changed. Reload Boxes to refresh.';
			if (!catalog.listResolvedPlacements().some((item) => item.overflow)) leaveEmptyOverflow();
			const after = catalog.listBoxes();
			workbenchPanes = workbenchPanes.map((pane) => {
				if (pane.source.type !== 'pokemon-storage') return pane;
				const selectedId = selectedIds.get(pane.id);
				const index = after.findIndex((box) => box.id === selectedId);
				return {
					...pane,
					boxCount: after.length,
					activeBox: index >= 0 ? index : Math.min(pane.activeBox, after.length - 1)
				};
			});
			if (activePane?.source.type === 'pokemon-storage') {
				const pane = workbenchPanes.find((item) => item.id === activePaneId)!;
				navigation = { ...navigation, activeBox: pane.activeBox, boxCount: after.length };
			}
			summonedWorkflow.remapLaunchers((launcher) => {
				if (launcher.type !== 'slot' || launcher.box === null || !selectedIds.has(launcher.paneId))
					return launcher;
				const index = after.findIndex((box) => box.id === before[launcher.box!]?.id);
				const box = index >= 0 ? index : Math.min(launcher.box, after.length - 1);
				return { ...launcher, box, id: launcher.id.replace(/box-\d+-slot-/, `box-${box}-slot-`) };
			});
			return null;
		} catch (error) {
			return getErrorMessage(error);
		} finally {
			busy = false;
		}
	}

	function addStorageBox() {
		return changeStorageBoxes(() => getPokemonStorageCatalog().addBox());
	}

	function renameStorageBox(id: string, name: string | null) {
		return changeStorageBoxes(() => getPokemonStorageCatalog().renameBox(id, name));
	}

	function moveStorageBox(id: string, destination: number) {
		const order = getPokemonStorageCatalog()
			.listBoxes()
			.map((box) => box.id);
		const from = order.indexOf(id);
		if (from < 0 || destination < 0 || destination >= order.length)
			return Promise.resolve('Storage Box is unavailable.');
		order.splice(from, 1);
		order.splice(destination, 0, id);
		return changeStorageBoxes(() => getPokemonStorageCatalog().reorderBoxes(order));
	}

	function deleteStorageBox(id: string) {
		return changeStorageBoxes(() => getPokemonStorageCatalog().removeBox(id));
	}

	async function undoStorageOrganization() {
		const error = await changeStorageBoxes(() => getPokemonStorageCatalog().undo());
		if (error) {
			toastHost.error(error);
			return;
		}
		statusMessage = 'Storage organization undone.';
		toastHost.success(statusMessage);
		closeBoxMenu();
	}

	function openSaveFileLegalityReport() {
		const target = boxMenuTarget;
		if (!target) return;
		const commandIndex = boxMenuCommands.findIndex(({ key }) => key === 'legality-report');
		saveFileLegalityReportHost.open(
			controlLauncher(`box-menu-command-${commandIndex}`),
			'active-collection'
		);
	}

	function resolveBoxMenuSaveTarget(target: BoxMenuTarget | null = boxMenuTarget) {
		if (!target || target.source.type !== 'save-file' || !target.source.id) return null;
		const pane = workbenchPanes.find((candidate) => matchesBoxMenuTarget(candidate, target));
		const workspace = saveWorkspaceForPane(pane);
		return pane && workspace ? { pane, workspace } : null;
	}

	async function exportBoxMenuSave(copy = false) {
		const target = boxMenuTarget;
		const resolved = resolveBoxMenuSaveTarget(target);
		if (!target || !resolved) return;

		busy = true;
		importError = null;
		try {
			const editCoordinator = getSaveFileEditCoordinator();
			const origin = editCoordinator.openWorkspace(
				resolved.workspace.state,
				resolved.pane.activeBox
			);
			const file = resolved.workspace.state.file;
			if (!copy && supportsSaveFolders() && file.linkedDocumentId) {
				const exported = await getLinkedSaveSources().export(file, () =>
					editCoordinator.export(origin)
				);
				statusMessage = exported.written
					? `Exported ${exported.name}`
					: `${exported.name} is up to date`;
			} else {
				const bytes = await editCoordinator.export(origin);
				if (!resolveBoxMenuSaveTarget(target)) return;
				downloadBytes(bytes, createExportFileName(file.originalFileName));
				statusMessage = `Export ready for ${getSaveDisplayName(file)}.`;
			}
			toastHost.success(statusMessage);
			if (boxMenuTarget === target) closeBoxMenu();
		} catch (error) {
			importError = getErrorMessage(error);
			statusMessage = 'Export failed.';
			toastHost.error(importError);
		} finally {
			busy = false;
		}
	}

	async function saveBoxMenuBackup() {
		const target = boxMenuTarget;
		const resolved = resolveBoxMenuSaveTarget(target);
		if (!target || !resolved) return;

		busy = true;
		try {
			await createManualBackup({
				storage,
				owner: resolved.workspace.state.file,
				workspaceBytes: resolved.workspace.state.bytes
			});
			if (!resolveBoxMenuSaveTarget(target)) return;
			statusMessage = `Backup saved for ${getSaveDisplayName(resolved.workspace.state.file)}.`;
			toastHost.success(statusMessage);
			closeBoxMenu();
		} catch (error) {
			statusMessage = getErrorMessage(error);
			toastHost.error(statusMessage);
		} finally {
			busy = false;
		}
	}

	function closeBoxMenuPane() {
		const target = boxMenuTarget;
		const pane = target
			? workbenchPanes.find((candidate) => matchesBoxMenuTarget(candidate, target))
			: undefined;
		if (!pane || workbenchPanes.length <= 1) return;
		boxMenuTarget = null;
		summonedWorkflow.closeAll();
		void closePane(pane.id);
	}

	function slotRefForFocus(
		focus: SlotFocus = activeSlotFocus ?? { zone: 'box', slot: 0 }
	): SaveSlotRef {
		return focus.zone === 'party'
			? { zone: 'party', slot: focus.slot }
			: {
					zone: 'box',
					box:
						summonedSlotLauncher?.focus.zone === 'box' &&
						summonedSlotLauncher.focus.slot === focus.slot
							? (summonedSlotLauncher.box ?? activePaneBox)
							: activePaneBox,
					slot: focus.slot
				};
	}

	function slotRefForLauncher(
		launcher: Extract<SummonedWorkflowLauncher, { type: 'slot' }>
	): SaveSlotRef {
		return launcher.focus.zone === 'party'
			? { zone: 'party', slot: launcher.focus.slot }
			: { zone: 'box', box: launcher.box ?? 0, slot: launcher.focus.slot };
	}

	function slotRefKey(ref: SaveSlotRef): string {
		return ref.zone === 'party' ? `party:${ref.slot}` : `box:${ref.box}:${ref.slot}`;
	}

	function isSamePendingDestination(
		source: SaveSlotRef,
		destination: SaveSlotRef,
		destinationPane: BoxPaneState | undefined
	): boolean {
		if (!carryState || !destinationPane) {
			return slotRefKey(source) === slotRefKey(destination);
		}

		return (
			slotRefKey(source) === slotRefKey(destination) &&
			carryState.sourceOwner.type === destinationPane.source.type &&
			carryState.sourceOwner.id === destinationPane.source.id
		);
	}

	function locationForSlotRef(ref: SaveSlotRef): string {
		return ref.zone === 'party'
			? `Party Slot ${ref.slot + 1}`
			: `${boxNameFor(ref.box)} Slot ${ref.slot + 1}`;
	}

	function slotForRef(
		ref: SaveSlotRef,
		pane: BoxPaneState | undefined = activePane
	): SlotView | null {
		if (ref.zone === 'party') {
			return panePartySlots(pane)[ref.slot] ?? null;
		}

		if (pane?.source.type === 'pokemon-storage') {
			return storageSlotForRef(ref);
		}

		return paneBoxSlots(pane, ref.box)[ref.slot] ?? null;
	}

	function storageSlotForRef(ref: SaveSlotRef): SlotView | null {
		if (ref.zone === 'party') {
			return null;
		}

		return storageSlotsForBox(ref.box)[ref.slot] ?? null;
	}

	function destinationStateFor(
		ref: SaveSlotRef,
		slot: SlotView,
		pane: BoxPaneState | undefined = activePane
	): 'valid' | 'invalid' | 'source' | null {
		if (!pendingSlotOperation) {
			return null;
		}

		const destinationPane = pane;

		if (carryState && destinationPane) {
			return destinationStateForEvaluation(
				evaluateDestination({
					carry: carryState,
					destinationPane,
					destination: workbenchSlotRefForSaveRef(destinationPane.id, ref),
					destinationSlot: slot
				})
			);
		}

		if (slotRefKey(ref) === slotRefKey(pendingSlotOperation.source)) {
			return 'source';
		}

		return destinationStateForStorageOperation({
			pending: pendingSlotOperation,
			destination: ref,
			destinationSlot: slot,
			partyCount: saveWorkspaceForPane(pane)?.state.workspace.summary.partyCount ?? 0
		});
	}

	function virtualDestinationState(
		ref: SaveSlotRef,
		slot: SlotView,
		pane: BoxPaneState
	): 'valid' | 'invalid' {
		if (!virtualCarry) return 'invalid';
		if (pane.source.type === 'save-file')
			return slot.kind === 'empty' && !isInvalidPartyAppendDestination(ref, slot, pane)
				? 'valid'
				: 'invalid';
		if (ref.zone !== 'box') return 'invalid';
		if (slot.kind === 'empty') return 'valid';
		const current = getPokemonStorageCatalog()
			.listResolvedPlacements()
			.find((item) => item.recordId === virtualCarry?.recordId)?.placement;
		return virtualCarry.mode === 'move' && current ? 'valid' : 'invalid';
	}

	function isInvalidPartyAppendDestination(
		ref: SaveSlotRef,
		slot: SlotView | null,
		pane: BoxPaneState | undefined
	): boolean {
		const partyCount = saveWorkspaceForPane(pane)?.state.workspace.summary.partyCount;
		return (
			ref.zone === 'party' &&
			slot?.kind === 'empty' &&
			partyCount !== undefined &&
			ref.slot > partyCount
		);
	}

	async function completePendingSlotOperation(
		destination: SaveSlotRef,
		destinationPane: BoxPaneState | undefined = activePane
	) {
		if (!pendingSlotOperation || busy || !paneSlotActionsReady(destinationPane, destination)) {
			return;
		}
		if (
			destinationPane?.source.type === 'pokemon-storage' &&
			virtualPaneIds.includes(destinationPane.id)
		) {
			toastHost.error('Choose a physical Storage Box before dropping Pokemon.');
			return;
		}
		if (
			catalogViewStale &&
			(carryState?.sourceOwner.type === 'pokemon-storage' ||
				destinationPane?.source.type === 'pokemon-storage')
		) {
			toastHost.error('Reload Boxes before changing Pokemon Storage Slots.');
			return;
		}

		const pending = pendingSlotOperation;
		const ownerPane = destinationPane;
		const destinationSlot = slotForRef(destination, ownerPane);

		if (isSamePendingDestination(pending.source, destination, ownerPane)) {
			pendingSlotOperation = null;
			carryState = null;
			statusMessage = 'No Slot change made.';
			queueMicrotask(focusActiveControl);
			return;
		}

		if (pending.kind === 'copy' && destinationSlot?.kind === 'pokemon') {
			toastHost.error('Copy needs an empty destination Slot.');
			statusMessage = 'Copy needs an empty destination Slot.';
			return;
		}

		if (isInvalidPartyAppendDestination(destination, destinationSlot, ownerPane)) {
			toastHost.error('That Party Slot cannot be used yet.');
			statusMessage = 'That Party Slot cannot be used yet.';
			return;
		}

		if (carryState && ownerPane) {
			const evaluation = evaluateDestination({
				carry: carryState,
				destinationPane: ownerPane,
				destination: workbenchSlotRefForSaveRef(ownerPane.id, destination),
				destinationSlot
			});
			if (!evaluation.valid) {
				toastHost.error(evaluation.consequence);
				statusMessage = evaluation.consequence;
				return;
			}
		}

		if (ownerPane?.source.type === 'pokemon-storage') {
			await applySaveToStorageOperation(pending, destination, ownerPane);
			return;
		}

		if (carryState?.sourceOwner.type === 'pokemon-storage') {
			await applyStorageToSaveOperation(pending, destination, ownerPane);
			return;
		}

		if (carryState?.sourceOwner.type === 'save-file' && ownerPane?.source.type === 'save-file') {
			if (carryState.sourceOwner.id !== ownerPane.source.id) {
				toastHost.error('Moving Pokemon between Save Files is not available yet.');
				statusMessage = 'Cross-save movement is not available yet.';
				return;
			}
			const sourcePaneId = carryState.source.paneId;
			const sourcePane = workbenchPanes.find((pane) => pane.id === sourcePaneId);
			const workspace = saveWorkspaceForPane(sourcePane)?.state;
			if (!workspace) {
				toastHost.error('The source Save File is no longer available.');
				return;
			}
			await applySlotOperation(
				{ kind: pending.kind, source: pending.source, destination },
				{ state: workspace, paneId: ownerPane.id }
			);
			return;
		}

		await applySlotOperation({ kind: pending.kind, source: pending.source, destination });
	}

	async function applyStorageToSaveOperation(
		pending: PendingStorageSlotOperation,
		destination: SaveSlotRef,
		destinationPane: BoxPaneState | undefined,
		virtualSource?: { recordId: string; slot: SlotView }
	) {
		const carrySource = virtualSource ? virtualCarry?.source : pending.storageSource;
		if (!carrySource) {
			toastHost.error('Pokemon Storage source changed.');
			return;
		}
		try {
			getPokemonStorageCatalog().assertCarrySource(carrySource);
		} catch (error) {
			toastHost.error(getErrorMessage(error));
			return;
		}
		const destinationWorkspace = saveWorkspaceForPane(destinationPane)?.state ?? null;
		if (!destinationWorkspace || !engine) {
			toastHost.error('Load a Save File before changing Slots.');
			return;
		}

		const sourcePane = workbenchPanes.find((pane) => pane.id === carryState?.source.paneId);
		const sourceSlot = virtualSource?.slot ?? slotForRef(pending.source, sourcePane);
		const destinationSlot = slotForRef(destination, destinationPane);

		if (!sourceSlot || sourceSlot.kind !== 'pokemon') {
			toastHost.error('Move and Copy need an occupied source Slot.');
			statusMessage = 'Slot change failed.';
			return;
		}

		if (!sourceSlot.entityBytesBase64) {
			toastHost.error('This Pokemon Storage entry was saved before transfer data existed.');
			statusMessage = 'Pokemon Storage entry cannot be moved back into a Save File.';
			return;
		}

		if (destinationSlot?.kind === 'pokemon') {
			toastHost.error('Moving from Pokemon Storage needs an empty destination Slot.');
			statusMessage = 'Moving from Pokemon Storage needs an empty destination Slot.';
			return;
		}

		const activeEngine = engine;
		const operationBox =
			destination.zone === 'box' ? destination.box : (destinationPane?.activeBox ?? 0);
		busy = true;
		importError = null;
		let pendingReconciliation = false;

		try {
			const payload = await getPokemonStorageCatalog().readPayload(carrySource.recordId);
			const result = await activeEngine.importStoredPokemon(
				destinationWorkspace.bytes,
				destinationWorkspace.file.originalFileName ?? undefined,
				{
					preservationPayloadBase64: btoa(String.fromCharCode(...payload)),
					destination
				},
				operationBox
			);

			if (!result.ok) {
				throw result.error;
			}
			const nextState = await commitStorageToSaveCarry({
				storage,
				state: destinationWorkspace,
				source: carrySource,
				bytes: result.value.bytes,
				workspace: result.value.workspace
			});

			if (loadedSave?.file.id === nextState.file.id) loadedSave = nextState;
			installMutatedSaveProjection(nextState, operationBox);
			if (loadedSave?.file.id === nextState.file.id) {
				publishActiveWorkspace(nextState);
			}
			pendingSlotOperation = null;
			carryState = null;
			if (virtualSource) virtualCarry = null;
			if (destinationPane) activePaneId = destinationPane.id;
			navigation = {
				...navigation,
				activeBox: destination.zone === 'box' ? destination.box : operationBox,
				boxCount: Math.max(1, result.value.workspace.summary.boxCount),
				focus:
					destination.zone === 'party'
						? focusPartySlot(destination.slot)
						: focusBoxSlot(destination.slot),
				locationFocus:
					destination.zone === 'party'
						? focusPartySlot(destination.slot)
						: focusBoxSlot(destination.slot)
			};
			if (destinationPane) {
				workbenchPanes = setPaneFocus(workbenchPanes, destinationPane.id, navigation.locationFocus);
			}
			if (pending.kind === 'move') {
				try {
					await getPokemonStorageCatalog().retire(
						carrySource.recordId,
						'moved-to-save',
						nextState.file.id
					);
				} catch (error) {
					statusMessage = `${sourceSlot.label} was saved, but remains in Pokemon Storage. Remove the Storage copy after checking the Save File.`;
					toastHost.error(`${statusMessage} ${getErrorMessage(error)}`);
					queueMicrotask(focusActiveControl);
					return;
				}
				if (!(await refreshCommittedCatalogView())) return;
			}
			statusMessage =
				pending.kind === 'move'
					? `Moved ${sourceSlot.label} to ${locationForSlotRef(destination)}.`
					: `Copied ${sourceSlot.label} to ${locationForSlotRef(destination)}.`;
			if (!catalogViewStale) toastHost.success(statusMessage);
			queueMicrotask(focusActiveControl);
		} catch (error) {
			const message = getErrorMessage(error);
			importError = null;
			pendingReconciliation = error instanceof StorageCarryPendingError;
			statusMessage = pendingReconciliation ? message : 'Slot change failed.';
			toastHost.error(message);
			if (pendingReconciliation) window.location.reload();
		} finally {
			busy = pendingReconciliation;
		}
	}

	async function applySaveToStorageOperation(
		pending: PendingStorageSlotOperation,
		destination: SaveSlotRef,
		destinationPane: BoxPaneState
	) {
		const sourceSlot = slotForRef(
			pending.source,
			workbenchPanes.find((pane) => pane.id === carryState?.source.paneId)
		);
		const destinationSlot = slotForRef(destination, destinationPane);

		if (!sourceSlot || sourceSlot.kind !== 'pokemon') {
			toastHost.error('Move and Copy need an occupied source Slot.');
			statusMessage = 'Slot change failed.';
			return;
		}

		if (destinationSlot?.kind === 'pokemon' && carryState?.sourceOwner.type !== 'pokemon-storage') {
			toastHost.error('Moving into Pokemon Storage needs an empty destination Slot.');
			statusMessage = 'Moving into Pokemon Storage needs an empty destination Slot.';
			return;
		}

		if (destination.zone !== 'box') throw new Error('Pokemon Storage destination is unavailable.');
		const storageSource = carryState?.sourceOwner.type === 'pokemon-storage';
		const sourcePaneId = carryState?.source.paneId;
		const sourcePane = workbenchPanes.find((pane) => pane.id === sourcePaneId);
		const sourceWorkspace = storageSource ? null : saveWorkspaceForPane(sourcePane)?.state;
		if (!storageSource && (!sourcePane || !sourceWorkspace || !engine)) {
			toastHost.error('The source Save File is no longer available.');
			statusMessage = 'Slot change failed.';
			return;
		}
		busy = true;
		try {
			const catalog = getPokemonStorageCatalog();
			const placement = { storageBoxId: catalogBoxId(destination.box), slot: destination.slot };
			if (storageSource) {
				if (!pending.storageSource) throw new Error('Pokemon Storage source changed.');
				await catalog.commitCarry(pending.storageSource, pending.kind, placement);
			} else {
				if (!sourceSlot.entityBytesBase64)
					throw new Error('Pokemon Storage cannot hold Pokemon from this Save File.');
				const sourcePokemon = storedPokemonFromSlot(sourceSlot, carryState);
				await catalog.add(
					base64ToBytes(sourceSlot.entityBytesBase64),
					{
						...sourcePokemon.origin,
						entryMode: pending.kind === 'move' ? 'moved-in' : 'copied-in',
						originSaveFileId: carryState?.sourceOwner.id ?? null,
						originSaveSlot:
							pending.source.zone === 'party'
								? { zone: 'party', slot: pending.source.slot }
								: { zone: 'box', box: pending.source.box, slot: pending.source.slot },
						enteredAt: new Date().toISOString()
					},
					placement
				);
			}
			pendingSlotOperation = null;
			carryState = null;
			const refreshed = await refreshCommittedCatalogView();

			if (storageSource) {
				activePaneId = destinationPane.id;
				if (destination.zone === 'box') {
					workbenchPanes = setPaneActiveBox(workbenchPanes, destinationPane.id, destination.box);
				}
				const destinationFocus = focusBoxSlot(destination.slot);
				navigation = {
					...navigation,
					activeBox: destination.zone === 'box' ? destination.box : activePaneBox,
					focus: destinationFocus,
					locationFocus: destinationFocus
				};
				workbenchPanes = setPaneFocus(workbenchPanes, destinationPane.id, destinationFocus);
				if (refreshed) {
					statusMessage = `${pending.kind === 'move' ? 'Moved' : 'Duplicated'} ${sourceSlot.label} to Pokemon Storage.`;
					toastHost.success(statusMessage);
				}
				queueMicrotask(focusActiveControl);
				return;
			}

			if (pending.kind === 'move') {
				if (!sourcePane || !sourceWorkspace) {
					statusMessage =
						'Pokemon Storage saved the Pokemon, but its Save File Slot was not cleared. Clear the source Slot to finish.';
					toastHost.error(statusMessage);
					return;
				}
				const cleared = await applySlotOperation(
					{ kind: 'clear', source: pending.source },
					{ state: sourceWorkspace, paneId: sourcePane.id }
				);
				if (!cleared) {
					statusMessage =
						'Pokemon Storage saved the Pokemon, but its Save File Slot was not cleared. Clear the source Slot to finish.';
					toastHost.error(statusMessage);
					return;
				}
				if (refreshed) {
					statusMessage = `Moved ${sourceSlot.label} to Pokemon Storage.`;
					toastHost.success(statusMessage);
				} else {
					statusMessage = 'Pokemon Storage changed. Reload Boxes to refresh its Slots.';
				}
				return;
			}

			if (refreshed) {
				statusMessage = `Copied ${sourceSlot.label} to Pokemon Storage.`;
				toastHost.success(statusMessage);
			}
			queueMicrotask(focusActiveControl);
		} catch (error) {
			statusMessage = 'Slot change failed.';
			toastHost.error(getErrorMessage(error));
		} finally {
			busy = false;
		}
	}

	async function applySlotOperation(
		operation: SlotOperation,
		context?: { state: WorkspaceState; paneId: string; preserveDeletion?: boolean }
	): Promise<boolean> {
		const navigationRevision = slotNavigationRevision;
		const operationState = context?.state ?? loadedSave;
		if (!operationState) {
			toastHost.error('Load a Save File before changing Slots.');
			return false;
		}

		const activeEngine = engine;
		if (!activeEngine) {
			toastHost.error('Pokemon data is still loading. Try again.');
			return false;
		}

		busy = true;
		importError = null;
		let pendingReconciliation = false;

		try {
			const sourceSlot = slotViewForRefFromWorkspace(operationState.workspace, operation.source);
			const destinationSlot =
				operation.kind === 'clear'
					? null
					: slotViewForRefFromWorkspace(operationState.workspace, operation.destination);
			const operationBox =
				operation.kind !== 'clear' && operation.destination.zone === 'box'
					? operation.destination.box
					: operation.source.zone === 'box'
						? operation.source.box
						: activePaneBox;

			const result =
				context?.preserveDeletion && operation.kind === 'clear'
					? {
							ok: true as const,
							state: await preserveAndClearSaveSlot({
								state: operationState,
								source: operation.source,
								activeBox: operationBox,
								engine: activeEngine,
								storage,
								catalog: getPokemonStorageCatalog()
							}),
							focusRef: operation.source,
							message: `Moved ${sourceSlot?.label ?? 'Pokemon'} to Recently Deleted.`
						}
					: await applyStorageOperation({
							state: operationState,
							operation,
							activeBox: operationBox,
							sourceSlot,
							destinationSlot,
							partyCount: operationState.workspace.summary.partyCount,
							services: {
								engine: activeEngine,
								prepareAutomaticBackup: (state) =>
									prepareAutomaticBackup({ storage, state, reason: 'pokemon-movement' }),
								persistWorkspace,
								locationForSlotRef
							}
						});

			if (!result.ok) {
				statusMessage = result.reason === 'noop' ? result.message : 'Slot change failed.';
				if (result.reason !== 'noop') {
					toastHost.error(result.message);
				} else {
					pendingSlotOperation = null;
				}
				queueMicrotask(focusActiveControl);
				return false;
			}

			const nextState: WorkspaceState = result.state;
			if (loadedSave?.file.id === nextState.file.id) {
				loadedSave = nextState;
				publishActiveWorkspace(nextState);
			}
			installMutatedSaveProjection(nextState, operationBox);
			if (context?.preserveDeletion) void refreshCommittedCatalogView();
			pendingSlotOperation = null;
			carryState = null;
			if (slotNavigationRevision === navigationRevision) {
				const focusRef = result.focusRef;
				if (focusRef.zone === 'box') {
					const focusPane = context?.paneId
						? workbenchPanes.find((pane) => pane.id === context.paneId)
						: (workbenchPanes.find(
								(pane) => pane.source.type === 'save-file' && pane.source.id === nextState.file.id
							) ?? activePane);
					if (focusPane) {
						workbenchPanes = setPaneActiveBox(workbenchPanes, focusPane.id, focusRef.box);
					}
				}
				const resultFocus =
					focusRef.zone === 'party' ? focusPartySlot(focusRef.slot) : focusBoxSlot(focusRef.slot);
				navigation = {
					...navigation,
					activeBox: focusRef.zone === 'box' ? focusRef.box : operationBox,
					boxCount: Math.max(1, result.state.workspace.summary.boxCount),
					focus: resultFocus,
					locationFocus: resultFocus
				};
				const resultPane = context?.paneId
					? workbenchPanes.find((pane) => pane.id === context.paneId)
					: workbenchPanes.find(
							(pane) => pane.source.type === 'save-file' && pane.source.id === nextState.file.id
						);
				if (resultPane) {
					activePaneId = resultPane.id;
					workbenchPanes = setPaneFocus(workbenchPanes, resultPane.id, resultFocus);
				}
				queueMicrotask(focusActiveControl);
			}
			statusMessage = result.message;
			return true;
		} catch (error) {
			const message = getErrorMessage(error);
			importError = null;
			pendingReconciliation = error instanceof SaveDeletionPendingError;
			statusMessage = pendingReconciliation ? message : 'Slot change failed.';
			toastHost.error(message);
			if (pendingReconciliation) window.location.reload();
			return false;
		} finally {
			busy = pendingReconciliation;
		}
	}

	function beginPendingSlotOperation(kind: 'move' | 'copy') {
		if (selection) return;
		const domSource = validateTransferSource(transferDomSource ?? focusedDomSaveSlot());
		transferDomSource = null;
		const slot = domSource?.slot ?? focusedSlot;

		if (slot.kind !== 'pokemon') {
			return;
		}

		const source = domSource?.ref ?? slotRefForFocus();
		const sourcePane = domSource?.pane ?? activePane;
		if (!paneSlotActionsReady(sourcePane, source)) return;
		const sourcePaneId = sourcePane?.id ?? activePaneId;
		const sourceOwner = sourcePane?.source ?? saveFileSource(loadedSave);
		if (sourceOwner.type === 'pokemon-storage' && (catalogViewStale || source.zone !== 'box'))
			return;
		const sourceRecordId = sourceOwner.type === 'pokemon-storage' ? catalogRecordAt(source) : null;
		if (sourceOwner.type === 'pokemon-storage' && !sourceRecordId) {
			toastHost.error('Pokemon Storage source changed.');
			return;
		}
		const sourceWorkspace = saveWorkspaceForPane(sourcePane)?.state ?? null;
		pendingSlotOperation = {
			kind,
			source,
			sourceLabel: locationForSlotRef(source),
			sourcePokemonLabel: slot.label,
			...(sourceRecordId
				? { storageSource: getPokemonStorageCatalog().carrySource(sourceRecordId) }
				: {})
		};
		carryState = {
			mode: kind,
			source: workbenchSlotRefForSaveRef(sourcePaneId, source),
			sourceOwner,
			pokemonLabel: slot.label,
			spriteUrl: spriteUrlFor(slot),
			sourceLabel: locationForSlotRef(source),
			origin: {
				entryMode: kind === 'copy' ? 'copied-in' : 'moved-in',
				originSaveFileName: sourceWorkspace?.file.originalFileName ?? null,
				originGame: sourceWorkspace?.workspace.summary.gameVersion ?? null,
				originalTrainer:
					slot.originalTrainer ?? sourceWorkspace?.workspace.summary.trainerName ?? null,
				trainerId: null,
				enteredAt: new Date().toISOString()
			}
		};
		pokemonEditorApplyRequest += 1;
		pokemonEditor = null;
		pokemonEditorPaneId = null;
		pokemonEditorFeedback = null;
		const sourceFocus =
			source.zone === 'party' ? focusPartySlot(source.slot) : focusBoxSlot(source.slot);
		summonedWorkflow.closeAll();
		navigation = {
			...navigation,
			focus: sourceFocus,
			locationFocus: sourceFocus
		};
		queueMicrotask(focusActiveControl);
	}

	function focusedDomSaveSlot() {
		const activeElement = document.activeElement;
		const element =
			activeElement instanceof HTMLElement && activeElement.getAttribute('role') === 'grid'
				? document.getElementById(activeElement.getAttribute('aria-activedescendant') ?? '')
				: activeElement;
		return domSaveSlot(element);
	}

	function domSaveSlot(element: Element | null): DomFocusedSaveSlot | null {
		if (!(element instanceof HTMLElement) || element.getAttribute('role') !== 'gridcell')
			return null;
		const paneId = element.closest<HTMLElement>('[data-pane-id]')?.dataset.paneId;
		const pane = workbenchPanes.find((candidate) => candidate.id === paneId);
		if (!pane) return null;

		const party = element.id.match(/party-slot-(\d+)$/);
		const box = element.id.match(/box-(\d+)-slot-(\d+)$/);
		const ref: SaveSlotRef | null = party
			? { zone: 'party', slot: Number(party[1]) }
			: box
				? { zone: 'box', box: Number(box[1]), slot: Number(box[2]) }
				: null;
		if (!ref) return null;
		const slot = slotForRef(ref, pane);
		return slot ? { pane, ref, slot } : null;
	}

	function controllerFocusedSaveSlot(): DomFocusedSaveSlot | null {
		const pane = activePane;
		const focus = isSlotFocus(navigation.focus) ? navigation.focus : navigation.locationFocus;
		if (!pane || !isSlotFocus(focus)) return null;
		const ref: SaveSlotRef =
			focus.zone === 'party'
				? { zone: 'party', slot: focus.slot }
				: { zone: 'box', box: navigation.activeBox, slot: focus.slot };
		const slot = slotForRef(ref, pane);
		return slot ? { pane, ref, slot } : null;
	}

	function validateTransferSource(source: DomFocusedSaveSlot | null) {
		const recentSource =
			lastDomFocusedSaveSlot?.navigationRevision === slotNavigationRevision &&
			performance.now() - lastDomFocusedSaveSlot.at < 2_000
				? lastDomFocusedSaveSlot
				: source;
		const controllerSource = controllerFocusedSaveSlot();
		if (!controllerSource) return recentSource && currentSaveSlot(recentSource);
		return recentSource?.pane.id === controllerSource.pane.id &&
			recentSource.pane.source.type === controllerSource.pane.source.type &&
			recentSource.pane.source.id === controllerSource.pane.source.id &&
			slotRefKey(recentSource.ref) === slotRefKey(controllerSource.ref)
			? currentSaveSlot(recentSource)
			: controllerSource;
	}

	// A remembered source keeps its pane and Slot, but the Slot contents can change after focus.
	function currentSaveSlot(source: DomFocusedSaveSlot): DomFocusedSaveSlot | null {
		const pane = workbenchPanes.find((candidate) => candidate.id === source.pane.id);
		const slot = pane && slotForRef(source.ref, pane);
		return pane && slot ? { pane, ref: source.ref, slot } : null;
	}

	function captureTransferSource(event: PointerEvent) {
		event.preventDefault();
		transferDomSource = validateTransferSource(
			focusedDomSaveSlot() ??
				(lastDomFocusedSaveSlot && performance.now() - lastDomFocusedSaveSlot.at < 2_000
					? lastDomFocusedSaveSlot
					: null)
		);
	}

	async function cancelPendingSlotOperation() {
		if (!pendingSlotOperation) {
			return;
		}

		const source = carryState?.source;
		pendingSlotOperation = null;
		carryState = null;
		const sourcePane = source
			? workbenchPanes.find((pane) => pane.id === source.paneId)
			: undefined;
		const fallbackPane = sourcePane ?? activePane ?? workbenchPanes[0];
		if (fallbackPane) {
			activePaneId = fallbackPane.id;
			const requestedFocus = source
				? source.zone === 'party'
					? focusPartySlot(source.slot)
					: focusBoxSlot(source.slot)
				: fallbackPane.focus;
			const sourceFocus =
				requestedFocus.zone === 'party' && !paneHasParty(fallbackPane)
					? projectSlotCoordinate(requestedFocus, 'box')
					: requestedFocus;
			const sourceBox =
				source?.zone === 'box' ? (source.box ?? fallbackPane.activeBox) : fallbackPane.activeBox;
			workbenchPanes = setPaneFocus(
				setPaneActiveBox(workbenchPanes, fallbackPane.id, sourceBox),
				fallbackPane.id,
				sourceFocus
			);
			navigation = {
				...navigation,
				activeBox: sourceBox,
				boxCount: Math.max(1, fallbackPane.boxCount),
				focus: sourceFocus,
				locationFocus: sourceFocus
			};
			if (fallbackPane.source.type === 'save-file' && source?.zone === 'box') {
				if (loadedSave?.file.id === fallbackPane.source.id) {
					await loadWorkspaceForSave(loadedSave, sourceBox, fallbackPane.id);
				} else {
					await refreshPaneWorkspace(fallbackPane.id, sourceBox);
				}
			}
		}
		statusMessage = 'Slot action cancelled.';
		queueMicrotask(focusActiveControl);
	}

	function togglePendingSlotOperationMode() {
		if (!pendingSlotOperation || !carryState) {
			return;
		}

		pendingSlotOperation = {
			...pendingSlotOperation,
			kind: pendingSlotOperation.kind === 'move' ? 'copy' : 'move'
		};
		carryState = toggleCarryMode(carryState);
		statusMessage =
			pendingSlotOperation.kind === 'copy'
				? 'Carry mode changed to Copy.'
				: 'Carry mode changed to Move.';
	}

	function requestClearFocusedSlot() {
		const slot = focusedSlot;
		const launcher = summonedSlotLauncher;

		if (activeSummonedWorkflow?.kind !== 'slot-menu' || slot.kind !== 'pokemon' || !launcher) {
			return;
		}

		const source = slotRefForLauncher(launcher);
		const sourcePane = workbenchPanes.find((pane) => pane.id === launcher.paneId);
		const sourceOwner = sourcePane?.source ?? pokemonStorageSource();
		clearSlotConfirmation = {
			source,
			sourceOwner,
			paneId: launcher.paneId,
			location: locationForSlotRef(source),
			pokemonLabel: slot.label
		};
		clearSlotConfirmFocusIndex = 0;
		openRelatedWorkflow('clear-slot-confirmation');
		queueMicrotask(focusClearSlotConfirmation);
	}

	async function focusClearSlotConfirmation() {
		await tick();
		document.getElementById(`clear-confirm-${clearSlotConfirmFocusIndex}`)?.focus();
	}

	function focusClearSlotCommand(index: number) {
		clearSlotConfirmFocusIndex = Math.max(0, Math.min(index, 1));
		queueMicrotask(focusClearSlotConfirmation);
	}

	function setClearSlotCommandFocus(index: number) {
		clearSlotConfirmFocusIndex = Math.max(0, Math.min(index, 1));
	}

	function cancelClearSlot() {
		if (busy) return;

		clearSlotConfirmation = null;
		clearSlotConfirmFocusIndex = 0;
		dismissActiveWorkflow();
		refreshReturnedSlotMenuAvailability();
	}

	async function confirmClearSlot() {
		const pending = clearSlotConfirmation;
		if (!pending || busy) {
			return;
		}

		const cleared =
			pending.sourceOwner.type === 'pokemon-storage'
				? await clearPokemonStorageSlot(pending)
				: await clearSaveFileSlot(pending);
		if (!cleared || clearSlotConfirmation !== pending) {
			queueMicrotask(focusClearSlotConfirmation);
			return;
		}

		clearSlotConfirmation = null;
		clearSlotConfirmFocusIndex = 0;
		summonedWorkflow.closeAll();
		activePaneId = pending.paneId;
		if (pending.source.zone === 'box') {
			workbenchPanes = setPaneActiveBox(workbenchPanes, pending.paneId, pending.source.box);
		}
		const clearedFocus =
			pending.source.zone === 'party'
				? focusPartySlot(pending.source.slot)
				: focusBoxSlot(pending.source.slot);
		navigation = {
			...navigation,
			activeBox: pending.source.zone === 'box' ? pending.source.box : navigation.activeBox,
			focus: clearedFocus,
			locationFocus: clearedFocus
		};
		workbenchPanes = setPaneFocus(workbenchPanes, pending.paneId, clearedFocus);
		queueMicrotask(focusActiveControl);
	}

	async function clearPokemonStorageSlot(pending: ClearSlotConfirmation): Promise<boolean> {
		if (pending.source.zone !== 'box') return false;

		busy = true;
		try {
			const recordId = catalogRecordAt(pending.source);
			if (!recordId) throw new Error('Pokemon Storage source changed.');
			await getPokemonStorageCatalog().retire(recordId, 'cleared');
			if (await refreshCommittedCatalogView()) {
				statusMessage = `Cleared ${pending.pokemonLabel} from ${pending.location}.`;
				toastHost.success(statusMessage);
			}
			return true;
		} catch (error) {
			statusMessage = 'Slot change failed.';
			toastHost.error(getErrorMessage(error));
			return false;
		} finally {
			busy = false;
		}
	}

	async function clearSaveFileSlot(pending: ClearSlotConfirmation): Promise<boolean> {
		const pane = workbenchPanes.find((candidate) => candidate.id === pending.paneId);
		const workspace = saveWorkspaceForPane(pane)?.state ?? null;
		if (!workspace || workspace.file.id !== pending.sourceOwner.id) {
			toastHost.error('The source Save File is no longer available.');
			return false;
		}
		// Pokemon Storage cannot hold Unbound Pokemon, so they clear after the automatic backup instead.
		const preserveDeletion = workspace.workspace.summary.saveType !== 'SAV3Unbound';
		if (preserveDeletion) {
			try {
				await ensurePokemonStorageCatalog();
			} catch (error) {
				toastHost.error(getErrorMessage(error));
				return false;
			}
		}

		return applySlotOperation(
			{ kind: 'clear', source: pending.source },
			{ state: workspace, paneId: pending.paneId, preserveDeletion }
		);
	}

	function focusActionCommand(index: number) {
		navigation = { ...navigation, focus: { zone: 'actions', index } };
		queueMicrotask(focusActiveControl);
	}

	function activateFocusedControl(focus = navigation.focus) {
		if (focus.zone === 'paneControls') {
			document.getElementById(focusIdForNavigation(focus))?.click();
		}

		if (focus.zone === 'actions') {
			const command = slotMenuCommands[focus.index];
			if (command && !command.reason) {
				selectSlotActionCommand(command.key);
			}
		}
	}

	function saveFileSource(save: WorkspaceState | null): BoxSourceRef {
		return {
			type: 'save-file',
			id: save?.file.id ?? null,
			label: save ? getSaveDisplayName(save.file) : 'Save File',
			dirty: save?.dirty ?? false
		};
	}

	function pokemonStorageSource(): BoxSourceRef {
		return { type: 'pokemon-storage', id: 'pokemon-storage', label: 'Pokemon Storage' };
	}

	function paneControlCountFor(): number {
		return workbenchPanes.length > 1 ? 3 : 2;
	}

	function installActiveSavePane(save: WorkspaceState, activeBox = 0) {
		const clampedBox = Math.min(activeBox, Math.max(0, save.workspace.summary.boxCount - 1));
		const existingPane = workbenchPanes.find((pane) => pane.id === primaryPaneId);
		const preservedFocus =
			existingPane?.source.type === 'save-file' && existingPane.source.id === save.file.id
				? existingPane.focus
				: focusBoxSlot(0);
		const primaryPane = createBoxPane(primaryPaneId, saveFileSource(save), {
			boxCount: save.workspace.summary.boxCount,
			activeBox: clampedBox,
			focus: preservedFocus
		});
		const hadActiveSavePane = workbenchPanes.some((pane) => pane.id === primaryPaneId);
		const rightPanes = hadActiveSavePane
			? workbenchPanes.filter((pane) => pane.id !== primaryPaneId).slice(0, 1)
			: [];

		workbenchPanes = [primaryPane, ...rightPanes];
		savePaneWorkspaces = {
			...savePaneWorkspaces,
			[primaryPaneId]: { state: save, loadedBox: clampedBox }
		};
		activePaneId = primaryPaneId;
		navigation = setLocationFocus(
			selectActiveBox(createInitialNavigationState(save.workspace.summary.boxCount), clampedBox),
			preservedFocus
		);
		primeBoxSlots(save, clampedBox);
	}

	function openRelatedSourcePicker(targetPaneId: string | null) {
		if (!boxMenuOpen) return;
		const commandIndex = navigation.focus.zone === 'actions' ? navigation.focus.index : 0;
		sourcePickerTargetPaneId = targetPaneId;
		sourcePickerFocusIndex = 0;
		summonedWorkflow.openRelated(
			'source-picker',
			controlLauncher(`box-menu-command-${commandIndex}`)
		);
		queueMicrotask(() => focusSourcePickerControl(0));
	}

	function closeSourcePicker() {
		sourcePickerTargetPaneId = null;
		sourcePickerFocusIndex = 0;
		dismissActiveWorkflow();
	}

	function closeSourcePickerFromBackdrop(event: MouseEvent) {
		if (event.target === event.currentTarget) {
			closeSourcePicker();
		}
	}

	function openImportFromSourcePicker() {
		const returnsToBoxMenu = activeSummonedWorkflow?.returnTo?.kind === 'box-menu';
		closeSourcePicker();
		if (returnsToBoxMenu) closeBoxMenu();
		document.getElementById('quick-save-import')?.click();
	}

	function leaveEmptyOverflow() {
		for (const [id, view] of Object.entries(virtualPaneViews)) {
			if (view.preferences.location === 'overflow')
				updateVirtualView(id, {
					preferences: { ...view.preferences, location: 'all-pokemon' }
				});
		}
		if (localStorage.getItem('pksx-last-storage-location-v1') === 'overflow')
			localStorage.setItem('pksx-last-storage-location-v1', 'all-pokemon');
	}

	function initializeStorageLocation(paneId: string) {
		const location = (localStorage.getItem('pksx-last-storage-location-v1') ??
			'all-pokemon') as VirtualLocation;
		virtualPaneIds = virtualPaneIds.filter((id) => id !== paneId);
		if (!['all-pokemon', 'unfiled', 'overflow', 'recently-deleted'].includes(location)) return;
		virtualPaneIds = [...virtualPaneIds, paneId];
		const preferences = { ...structuredClone(defaultVirtualViewPreferences), location };
		updateVirtualView(paneId, {
			preferences,
			focusedId: virtualRecords(catalogManifest, preferences)[0]?.recordId ?? null
		});
	}

	function openSourceAsPane(type: BoxSourceType, saveFileId: string | null = null) {
		if (pendingSlotOperation || virtualCarry) return;
		if (sourcePickerTargetPaneId) {
			void switchPaneToSource(sourcePickerTargetPaneId, type, saveFileId);
			return;
		}

		const id = `pane-${type}-${Date.now()}-${workbenchPanes.length}`;
		const source = boxSourceForSelection(type, saveFileId);
		const sourceBoxCount =
			type === 'pokemon-storage'
				? pokemonStorageBoxCount
				: loadedSave?.file.id === source.id
					? loadedSave.workspace.summary.boxCount
					: 1;
		workbenchPanes = addBoxPane(workbenchPanes, source, {
			id,
			boxCount: sourceBoxCount
		});
		if (source.type === 'pokemon-storage') initializeStorageLocation(id);
		const openedPane = workbenchPanes.find((pane) => pane.id === id);
		activePaneId = id;
		if (source.type === 'pokemon-storage' && openedPane && !virtualPaneIds.includes(id))
			rememberPhysicalStorageBox(openedPane.activeBox);
		navigation = {
			...navigation,
			boxCount: Math.max(1, openedPane?.boxCount ?? sourceBoxCount),
			activeBox: openedPane?.activeBox ?? 0,
			focus: openedPane?.focus ?? focusBoxSlot(0),
			locationFocus: openedPane?.focus ?? focusBoxSlot(0)
		};
		sourcePickerTargetPaneId = null;
		boxMenuTarget = null;
		summonedWorkflow.closeAll();
		if (source.type === 'save-file') {
			void refreshPaneWorkspace(id, 0).then(() => {
				if (source.id && savePaneWorkspaces[id]?.state.file.id === source.id)
					void rememberSaveOpen(source.id);
			});
		}
		statusMessage = `${source.label} opened in another pane.`;
		queueMicrotask(focusActiveControl);
	}

	async function switchPaneToSource(
		paneId: string,
		type: BoxSourceType,
		saveFileId: string | null = null
	) {
		if (pendingSlotOperation || virtualCarry) return;
		const source = boxSourceForSelection(type, saveFileId);
		const pane = workbenchPanes.find((candidate) => candidate.id === paneId);
		if (!pane) return;
		const switchingPrimaryPane = workbenchPanes[0]?.id === paneId;
		const request = ++paneSwitchRequest;
		const pickerOwner = activeSummonedWorkflow;
		const paneSource = { ...pane.source };
		const selectionIsCurrent = () =>
			request === paneSwitchRequest &&
			activeSummonedWorkflow === pickerOwner &&
			sourcePickerOpen &&
			sourcePickerTargetPaneId === paneId &&
			workbenchPanes.some(
				(candidate) =>
					candidate.id === paneId &&
					candidate.source.type === paneSource.type &&
					candidate.source.id === paneSource.id
			);

		let targetBoxCount = pokemonStorageBoxCount;
		let targetWorkspace: SavePaneWorkspace | null = null;
		if (source.type === 'save-file' && source.id) {
			try {
				const firstBoxState = await loadWorkspaceStateForSaveFile(source.id, 0);
				if (!firstBoxState || !selectionIsCurrent()) return;
				targetBoxCount = firstBoxState.workspace.summary.boxCount;
				const targetBox = Math.min(pane.activeBox, Math.max(0, targetBoxCount - 1));
				const state =
					targetBox === 0
						? firstBoxState
						: await loadWorkspaceStateForSaveFile(source.id, targetBox);
				if (!state) return;
				targetWorkspace = { state, loadedBox: targetBox };
			} catch (error) {
				if (!selectionIsCurrent()) return;
				toastHost.error(getErrorMessage(error));
				statusMessage = 'Could not load that Save File pane.';
				return;
			}
		}
		if (!selectionIsCurrent()) return;

		const panesForSwitch =
			paneId === activePaneId
				? setPaneFocus(
						setPaneActiveBox(workbenchPanes, paneId, navigation.activeBox),
						paneId,
						navigation.locationFocus
					)
				: workbenchPanes;
		workbenchPanes = switchPaneSource(panesForSwitch, paneId, source, targetBoxCount);
		if (source.type === 'pokemon-storage') initializeStorageLocation(paneId);
		const switchedPane = workbenchPanes.find((candidate) => candidate.id === paneId);
		activePaneId = paneId;
		if (switchedPane?.source.type === 'pokemon-storage' && !virtualPaneIds.includes(paneId))
			rememberPhysicalStorageBox(switchedPane.activeBox);
		navigation = {
			...navigation,
			boxCount: Math.max(1, switchedPane?.boxCount ?? targetBoxCount),
			activeBox: switchedPane?.activeBox ?? 0,
			focus: switchedPane?.focus ?? focusBoxSlot(0),
			locationFocus: switchedPane?.focus ?? focusBoxSlot(0)
		};
		if (targetWorkspace) {
			savePaneWorkspaces = { ...savePaneWorkspaces, [paneId]: targetWorkspace };
		} else {
			const remaining = { ...savePaneWorkspaces };
			delete remaining[paneId];
			savePaneWorkspaces = remaining;
		}
		saveFileLegalityReportHost.validate();
		if (switchingPrimaryPane && source.type === 'save-file' && source.id && targetWorkspace) {
			await storage.setActiveSaveFileId(source.id);
			loadedSave = targetWorkspace.state;
			publishActiveWorkspace(targetWorkspace.state);
		}
		sourcePickerTargetPaneId = null;
		boxMenuTarget = null;
		summonedWorkflow.closeAll();
		statusMessage = `Pane switched to ${source.label}.`;
		if (source.type === 'save-file' && source.id && targetWorkspace)
			void rememberSaveOpen(source.id);
		queueMicrotask(focusActiveControl);
	}

	async function rememberSaveOpen(saveFileId: string) {
		try {
			await storage.recordSuccessfulOpen(saveFileId);
		} catch (error) {
			toastHost.error('Could not store recently opened history. ' + getErrorMessage(error), {
				haptic: false
			});
		}
	}

	function boxSourceForSelection(type: BoxSourceType, saveFileId: string | null): BoxSourceRef {
		if (type === 'pokemon-storage') {
			return pokemonStorageSource();
		}

		const selectedSave = saveFiles.find((saveFile) => saveFile.id === saveFileId) ?? null;
		return {
			type: 'save-file',
			id: selectedSave?.id ?? loadedSave?.file.id ?? null,
			label: selectedSave
				? getSaveDisplayName(selectedSave)
				: loadedSave
					? getSaveDisplayName(loadedSave.file)
					: 'Save File',
			dirty:
				loadedSave !== null && loadedSave.file.id === selectedSave?.id ? loadedSave.dirty : false
		};
	}

	async function closePane(paneId: string) {
		if (pendingSlotOperation || virtualCarry) {
			return;
		}

		const closingPane = workbenchPanes.find((pane) => pane.id === paneId);
		if (!closingPane) return;
		const closingPrimaryPane = workbenchPanes[0]?.id === paneId;
		const closingActivePane = paneId === activePaneId;
		let focusSurvivingPane = false;
		const promotedPane = closingPrimaryPane
			? workbenchPanes.find((pane) => pane.id !== paneId)
			: undefined;
		if (closingPrimaryPane && promotedPane?.source.type === 'save-file' && promotedPane.source.id) {
			try {
				await storage.setActiveSaveFileId(promotedPane.source.id);
			} catch (error) {
				statusMessage = getErrorMessage(error);
				toastHost.error(statusMessage);
				return;
			}
			const promotedWorkspace = savePaneWorkspaces[promotedPane.id];
			if (promotedWorkspace) {
				loadedSave = promotedWorkspace.state;
				publishActiveWorkspace(promotedWorkspace.state);
			}
		}
		workbenchPanes = closeBoxPane(workbenchPanes, paneId);
		virtualPaneIds = virtualPaneIds.filter((id) => id !== paneId);
		const remainingVirtualViews = { ...virtualPaneViews };
		delete remainingVirtualViews[paneId];
		virtualPaneViews = remainingVirtualViews;
		if (closingActivePane || !workbenchPanes.some((pane) => pane.id === activePaneId)) {
			const nextPane = workbenchPanes[0];
			const nextFocus: SlotFocus = nextPane
				? closingActivePane
					? focusSurvivingPaneAfterClose(
							{ ...closingPane, focus: navigation.locationFocus },
							nextPane,
							{
								partyAvailable: paneHasParty(nextPane)
							}
						)
					: nextPane.focus
				: { zone: 'box', slot: 0 };
			activePaneId = nextPane?.id ?? 'pane-pokemon-storage';
			navigation = {
				...navigation,
				activeBox: nextPane?.activeBox ?? 0,
				boxCount: Math.max(1, nextPane?.boxCount ?? placeholderBoxCount),
				focus: nextFocus,
				locationFocus: nextFocus
			};
			if (nextPane) workbenchPanes = setPaneFocus(workbenchPanes, nextPane.id, nextFocus);
			if (nextPane?.source.type === 'pokemon-storage' && !virtualPaneIds.includes(nextPane.id))
				rememberPhysicalStorageBox(nextPane.activeBox);
			focusSurvivingPane = true;
		}
		const remaining = { ...savePaneWorkspaces };
		delete remaining[paneId];
		savePaneWorkspaces = remaining;
		if (focusSurvivingPane) {
			await tick();
			paintSlotFocus(false);
			document.getElementById(focusIdForNavigation(navigation.focus))?.focus();
		}
	}

	function activatePane(pane: BoxPaneState, restoreFocus = true) {
		if (pane.id === activePaneId) return;
		slotNavigationRevision += 1;
		transferDomSource = null;
		lastDomFocusedSaveSlot = null;
		preserveActivePaneNavigation();
		activePaneId = pane.id;
		if (pane.source.type === 'pokemon-storage' && !virtualPaneIds.includes(pane.id))
			rememberPhysicalStorageBox(pane.activeBox);
		navigation = selectActiveBox(
			{
				...navigation,
				boxCount: Math.max(1, pane.boxCount),
				focus: pane.focus,
				locationFocus: pane.focus
			},
			Math.min(pane.activeBox, Math.max(1, pane.boxCount) - 1)
		);
		if (restoreFocus) queueMicrotask(focusActiveControl);
	}

	function preserveActivePaneNavigation() {
		workbenchPanes = setPaneFocus(
			setPaneActiveBox(workbenchPanes, activePaneId, navigation.activeBox),
			activePaneId,
			navigation.locationFocus
		);
	}

	function sourceForCard(card: SourcePickerCard): BoxSourceType {
		return card.type;
	}

	function workbenchSlotRefForSaveRef(paneId: string, ref: SaveSlotRef): WorkbenchSlotRef {
		return {
			paneId,
			zone: ref.zone,
			box: ref.zone === 'box' ? ref.box : null,
			slot: ref.slot
		};
	}

	function storageSlotsForBox(box: number): SlotView[] {
		const stored = pokemonStorage ?? createEmptyPokemonStorage();
		const storedBox = stored.boxes.find((candidate) => candidate.index === box);
		const slots = storedBox?.slots ?? [];
		return Array.from({ length: BOX_SLOT_COUNT }, (_, slotIndex) => {
			const storedSlot = slots.find((candidate) => candidate.slot === slotIndex);
			return slotViewFromStoredPokemon(storedSlot?.pokemon ?? null, slotIndex);
		});
	}

	function paneBoxSlots(pane: BoxPaneState | undefined, box: number): SlotView[] {
		if (pane?.source.type === 'pokemon-storage') {
			return storageSlotsForBox(box);
		}

		const paneWorkspace = saveWorkspaceForPane(pane);
		if (!paneWorkspace || paneWorkspace.loadedBox !== box) {
			return emptyBoxSlots();
		}

		return normalizeBoxSlots(createBoxSlotViews(paneWorkspace.state.workspace.boxSlots));
	}

	function paneSlotActionsReady(
		pane: BoxPaneState | undefined,
		focus: Pick<SaveSlotRef, 'zone'> | null = pane?.focus ?? null
	): boolean {
		const requestedBox = pane?.id === activePaneId ? navigation.activeBox : pane?.activeBox;
		const displayedWorkspace = pane ? savePaneWorkspaces[pane.id] : null;
		return (
			focus?.zone !== 'box' ||
			pane?.source.type !== 'save-file' ||
			(displayedWorkspace?.state.file.id === pane.source.id &&
				displayedWorkspace.loadedBox === requestedBox)
		);
	}

	function paneHasParty(pane: BoxPaneState | undefined): boolean {
		if (pane?.source.type !== 'save-file') return false;
		return (
			savePaneWorkspaces[pane.id]?.state.file.id === pane.source.id ||
			saveWorkspaceForPane(pane) !== null
		);
	}

	function panePartySlots(pane: BoxPaneState | undefined): SlotView[] {
		const paneWorkspace = pane ? savePaneWorkspaces[pane.id] : null;
		return paneWorkspace
			? createPartySlotViews(paneWorkspace.state.workspace.partySlots)
			: pendingPartySlots;
	}

	function saveWorkspaceForPane(pane: BoxPaneState | undefined): SavePaneWorkspace | null {
		if (!pane || pane.source.type !== 'save-file') {
			return null;
		}
		if (paneWorkspaceLoadingRequests[pane.id] !== undefined) {
			return null;
		}

		const cached = savePaneWorkspaces[pane.id];
		if (cached?.state.file.id === pane.source.id) {
			return cached;
		}

		if (
			loadedSave &&
			pane.source.id === loadedSave.file.id &&
			pane.id === activePaneId &&
			getCachedActiveWorkspaceBox() === pane.activeBox
		) {
			return { state: loadedSave, loadedBox: activePaneBox };
		}

		return null;
	}

	function emptyBoxSlots(): SlotView[] {
		return Array.from({ length: BOX_SLOT_COUNT }, (_, slot) => emptySlotView(slot));
	}

	function normalizeBoxSlots(slots: SlotView[]): SlotView[] {
		return slots.length >= BOX_SLOT_COUNT
			? slots.slice(0, BOX_SLOT_COUNT)
			: [
					...slots,
					...Array.from({ length: BOX_SLOT_COUNT - slots.length }, (_, slot) =>
						emptySlotView(slots.length + slot)
					)
				];
	}

	function slotViewFromStoredPokemon(
		pokemon: StoredPokemonStoragePokemon | null,
		slot: number
	): SlotView {
		if (!pokemon) {
			return emptySlotView(slot);
		}

		return {
			slot,
			label: pokemon.label,
			speciesName: pokemon.speciesName,
			detail: pokemon.detail,
			level: pokemon.level,
			experience: pokemon.experience,
			experienceProjection: null,
			speciesId: pokemon.speciesId,
			form: pokemon.form,
			isEgg: pokemon.isEgg,
			spriteIdentity: pokemon.spriteIdentity,
			kind: 'pokemon',
			gender: pokemon.gender,
			nature: pokemon.nature,
			ability: pokemon.ability,
			heldItem: pokemon.heldItem,
			heldItemSpriteIdentity: pokemon.heldItemSpriteIdentity ?? null,
			originalTrainer: pokemon.originalTrainer,
			metLabel: pokemon.metLabel,
			entityBytesBase64: pokemon.entityBytesBase64 ?? null
		};
	}

	function emptySlotView(slot: number): SlotView {
		return {
			slot,
			label: 'Empty',
			detail: '',
			level: null,
			experience: null,
			experienceProjection: null,
			speciesId: null,
			form: null,
			isEgg: false,
			spriteIdentity: null,
			kind: 'empty'
		};
	}

	function storedPokemonFromSlot(
		slot: SlotView,
		carry: CarryState | null
	): StoredPokemonStoragePokemon {
		return {
			label: slot.label,
			speciesName: slot.speciesName,
			detail: slot.detail,
			level: slot.level,
			experience: slot.experience,
			speciesId: slot.speciesId,
			form: slot.form,
			isEgg: slot.isEgg,
			spriteIdentity: slot.spriteIdentity,
			gender: slot.gender,
			nature: slot.nature,
			ability: slot.ability,
			heldItem: slot.heldItem,
			heldItemSpriteIdentity: slot.heldItemSpriteIdentity ?? null,
			originalTrainer: slot.originalTrainer,
			metLabel: slot.metLabel,
			entityBytesBase64: slot.entityBytesBase64 ?? undefined,
			origin: carry?.origin ?? {
				entryMode: 'imported',
				originSaveFileName: loadedSave?.file.originalFileName ?? null,
				originGame: loadedSave?.workspace.summary.gameVersion ?? null,
				originalTrainer: slot.originalTrainer ?? null,
				trainerId: null,
				enteredAt: new Date().toISOString()
			}
		};
	}

	function selectSlotActionCommand(command: SlotMenuCommandKey) {
		switch (command) {
			case 'create-pokemon':
				openPokemonCreation();
				break;
			case 'pokemon-action':
				void openPokemonEditor();
				break;
			case 'move':
				beginPendingSlotOperation('move');
				break;
			case 'copy':
				beginPendingSlotOperation('copy');
				break;
			case 'copy-to-storage':
				openStorageBatch('copy', true);
				break;
			case 'move-to-storage':
				openStorageBatch('move', true);
				break;
			case 'store-automatically': {
				const launcher = summonedSlotLauncher;
				if (launcher?.type !== 'slot' || launcher.focus.zone !== 'box') break;
				const recordId = catalogRecordAt(slotRefForLauncher(launcher));
				if (!recordId) break;
				closeSlotMenu();
				void storeRecordAutomatically(recordId, launcher.paneId);
				break;
			}
			case 'clear':
				requestClearFocusedSlot();
				break;
			case 'legality-check':
				if (focusedSlot.kind === 'pokemon') {
					void openLegalityReport();
				}
				break;
			case 'evolve':
				void openPokemonEvolution();
				break;
			case 'trade-with-switch':
				openTradeWithSwitch();
				break;
			default:
				break;
		}
	}

	function pokemonActionContextForFocusedSlot(): PokemonActionContext | null {
		if (focusedSlot.kind !== 'pokemon') return null;
		const source = slotRefForFocus();
		if (source.zone === 'box' && focusedSlotOwner.type === 'pokemon-storage') {
			return focusedSlot.entityBytesBase64
				? {
						target: { owner: 'pokemon-storage', entityBytesBase64: focusedSlot.entityBytesBase64 },
						storageRef: source
					}
				: null;
		}

		const paneWorkspace = saveWorkspaceForPane(focusedSlotPane);
		return paneWorkspace
			? {
					target: {
						owner: 'save-file',
						workspace: paneWorkspace.state,
						source,
						activeBox: focusedSlotPane?.activeBox ?? activePaneBox
					},
					storageRef: null
				}
			: null;
	}

	async function openPokemonEvolution() {
		const activeEngine = engine;
		if (
			activeSummonedWorkflow?.kind !== 'slot-menu' ||
			focusedSlot.kind !== 'pokemon' ||
			!activeEngine
		) {
			return;
		}

		const location = activeSlotPositionLabel;
		const context = pokemonActionContextForFocusedSlot();

		if (!context) {
			toastHost.error('Evolution is unavailable for this source.');
			return;
		}

		const request = (pokemonActionRequest += 1);
		pokemonActionContext = context;
		pokemonActionReturnsToEditor = false;
		pokemonAction = createPokemonActionLoadingState(location, focusedSlot.label);
		openRelatedWorkflow('pokemon-actions', slotCommandLauncherId('evolve'));

		const resultPromise = requestPokemonActionPreview(activeEngine, context.target);
		await tick();
		focusPokemonActionControl(0);
		const result = await resultPromise;
		if (request !== pokemonActionRequest) {
			return;
		}

		if (!result.ok) {
			pokemonAction = {
				status: 'error',
				location,
				pokemonLabel: focusedSlot.label,
				message: result.error.message
			};
			toastHost.error(result.error.message);
			return;
		}

		pokemonAction = createPokemonActionReadyState(location, focusedSlot.label, result.value);
		await tick();
		focusPokemonActionControl(0);
	}

	function selectPokemonActionPreview(kind: 'legality-fix' | 'evolve', choiceId?: string) {
		if (pokemonAction.status !== 'ready') {
			return;
		}

		pokemonAction = selectPokemonAction(pokemonAction, kind, choiceId);
		void tick().then(() =>
			document
				.getElementById(
					kind === 'legality-fix' ? 'legality-quick-fix-apply' : 'pokemon-action-apply'
				)
				?.focus()
		);
	}

	function clearPokemonActionPreview() {
		if (pokemonAction.status !== 'ready') {
			return;
		}

		pokemonAction = clearPokemonActionSelection(pokemonAction);
		void tick().then(() => {
			focusPokemonActionControl(0);
		});
	}

	async function applyAllLegalityFixes() {
		if (pokemonAction.status !== 'ready') return;
		const operation = allLegalityFixOperation(pokemonAction);
		if (operation) await applySelectedPokemonAction(operation);
	}

	async function startAutoLegal() {
		const activeEngine = engine;
		const context = pokemonActionContext;
		if (!activeEngine || !context || pokemonAction.status !== 'ready') return;
		const request = (autoLegalRequest += 1);
		autoLegal = { status: 'loading' };
		await tick();
		requestFocus('auto-legal-back');
		try {
			const result = await requestAutoLegalPreview(activeEngine, context.target);
			if (request !== autoLegalRequest) return;
			autoLegal = result.ok
				? { status: 'ready', preview: result.value }
				: { status: 'error', message: result.error.message };
		} catch (error) {
			if (request !== autoLegalRequest) return;
			autoLegal = { status: 'error', message: getErrorMessage(error) };
		}
		await tick();
		requestFocus(
			() =>
				document.getElementById('auto-legal-apply') ?? document.getElementById('auto-legal-back')
		);
	}

	function leaveAutoLegal() {
		if (pokemonAction.status === 'applying') return;
		autoLegalRequest += 1;
		autoLegal = { status: 'idle' };
		void tick().then(() =>
			requestFocus(
				() =>
					document.getElementById('legality-auto-legal') ??
					document.getElementById('legality-report-close')
			)
		);
	}

	async function applyAutoLegal() {
		const operation = autoLegalOperation(autoLegal);
		if (!operation || pokemonAction.status !== 'ready') return;
		await applySelectedPokemonAction(operation);
		autoLegalRequest += 1;
		autoLegal = { status: 'idle' };
		await tick();
		requestFocus(
			() =>
				document.getElementById('legality-quick-fix-apply') ??
				document.getElementById('legality-auto-legal') ??
				document.getElementById('legality-report-close')
		);
	}

	async function applyLegalityFix(fixId: string) {
		if (pokemonAction.status !== 'ready') return;
		const operation = legalityFixOperation(pokemonAction, fixId);
		if (operation) await applySelectedPokemonAction(operation);
	}

	async function applySelectedPokemonAction(operationOverride?: StoredPokemonActionOperation) {
		const activeEngine = engine;
		const context = pokemonActionContext;
		if (!activeEngine || !context || pokemonAction.status !== 'ready') {
			return;
		}
		if (catalogViewStale && context.target.owner === 'pokemon-storage') {
			toastHost.error('Reload Boxes before changing Pokemon Storage Slots.');
			return;
		}

		const operation = operationOverride ?? selectedPokemonActionOperation(pokemonAction);
		if (!operation) {
			return;
		}
		if (pokemonActionReturnsToEditor) {
			await applyPokemonEditorQuickFix(activeEngine, context, operation);
			return;
		}
		const actionLocation = pokemonAction.location;
		const actionPokemonLabel = pokemonAction.pokemonLabel;

		pokemonAction = { ...pokemonAction, status: 'applying' };
		busy = true;
		const request = pokemonActionRequest;

		try {
			const result = await applyPokemonAction(activeEngine, context.target, operation, {
				prepareAutomaticBackup: (state, reason) =>
					prepareAutomaticBackup({ storage, state, reason }),
				persistWorkspace,
				persistStoredPokemon: (storedResult) => persistStoredPokemonAction(context, storedResult)
			});

			if (!result.ok) {
				if (result.workspace) {
					installPokemonActionWorkspace(result.workspace, context.target);
					refreshPokemonActionContextWorkspace(context, result.workspace);
				}
				if (request !== pokemonActionRequest) {
					return;
				}
				if (pokemonAction.status === 'applying') {
					pokemonAction = { ...pokemonAction, status: 'ready' };
				}
				toastHost.error(result.error.message);
				return;
			}

			if (result.owner === 'save-file') {
				installPokemonActionWorkspace(result.workspace, context.target);
				refreshPokemonActionContextWorkspace(context, result.workspace);
			} else {
				if (catalogViewStale) {
					pokemonActionRequest += 1;
					pokemonAction = { status: 'idle' };
					pokemonActionContext = null;
					summonedWorkflow.closeAll();
					queueMicrotask(focusActiveControl);
					return;
				}
				refreshPokemonActionContextStored(context, result.result);
			}

			const actionLabel = operation.kind === 'legality-fix' ? 'Legality Fix' : 'Evolution';
			if (operation.kind === 'legality-fix') {
				await refreshLegalityReportAfterApply(
					request,
					context,
					actionLocation,
					actionPokemonLabel,
					`${actionLabel} applied.`
				);
				return;
			}
			toastHost.success(`${actionLabel} applied.`);
			if (request === pokemonActionRequest) {
				await completePokemonActions();
			}
		} catch (error) {
			const message = getErrorMessage(error);
			if (request !== pokemonActionRequest) {
				return;
			}
			if (pokemonAction.status === 'applying') {
				pokemonAction = { ...pokemonAction, status: 'ready' };
			}
			toastHost.error(message);
		} finally {
			busy = false;
		}
	}

	async function refreshLegalityReportAfterApply(
		request: number,
		fallbackContext: PokemonActionContext,
		location: string,
		pokemonLabel: string,
		message: string
	) {
		const activeEngine = engine;
		const context = pokemonActionContext ?? fallbackContext;
		if (!activeEngine) return;
		const preview = await requestPokemonActionPreview(activeEngine, context.target);
		if (request !== pokemonActionRequest) return;
		if (!preview.ok) {
			legalityReport = {
				status: 'error',
				location,
				pokemonLabel,
				message: preview.error.message
			};
			pokemonAction = {
				status: 'error',
				location,
				pokemonLabel,
				message: preview.error.message
			};
			toastHost.success(message);
			await tick();
			document.getElementById('legality-report-close')?.focus();
			return;
		}
		legalityReport = {
			status: 'ready',
			location,
			pokemonLabel,
			report: preview.value.legalityReport
		};
		pokemonAction = createPokemonActionReadyState(location, pokemonLabel, preview.value);
		toastHost.success(message);
		await tick();
		(
			document.getElementById('legality-quick-fix-apply') ??
			document.getElementById('legality-report-close')
		)?.focus();
	}

	async function applyPokemonEditorQuickFix(
		activeEngine: EngineApi,
		context: PokemonActionContext,
		operation: ReturnType<typeof selectedPokemonActionOperation> & {}
	) {
		const editor = pokemonEditor;
		if (!editor || context.target.owner !== 'save-file' || operation.kind !== 'legality-fix') {
			return;
		}

		pokemonAction = { ...pokemonAction, status: 'applying' } as PokemonActionState;
		busy = true;
		const request = pokemonActionRequest;
		try {
			const saveOperation: PokemonActionOperation = {
				...operation,
				source: context.target.source
			};
			const result = await activeEngine.applyPokemonAction(
				context.target.workspace.bytes,
				context.target.workspace.file.originalFileName ?? undefined,
				saveOperation,
				context.target.activeBox
			);
			if (request !== pokemonActionRequest) return;
			if (!result.ok) {
				if (pokemonAction.status === 'applying')
					pokemonAction = { ...pokemonAction, status: 'ready' };
				toastHost.error(result.error.message);
				return;
			}

			const scratchWorkspace: WorkspaceState = {
				...context.target.workspace,
				bytes: result.value.bytes,
				workspace: result.value.workspace
			};
			const updatedSlot = slotViewForRefFromWorkspace(
				scratchWorkspace.workspace,
				context.target.source
			);
			if (!updatedSlot) throw new Error('The fixed Pokemon projection was unavailable.');
			const refreshedEditor = createPokemonEditorState(editor.source, updatedSlot);
			if (!refreshedEditor.ok) throw new Error(refreshedEditor.reason);
			const previewValidation = context.editorPreviewValidation ?? null;
			if (previewValidation) {
				const validation = await validatePokemonEditorPreview(
					activeEngine,
					editor,
					scratchWorkspace,
					previewValidation
				);
				if (request !== pokemonActionRequest) return;
				pokemonEditorPreviewValidation = validation.ok ? null : previewValidation;
			}

			pokemonEditor = refreshedEditor.state;
			pokemonEditorScratchWorkspace = scratchWorkspace;
			pokemonEditorDraft = null;
			pokemonEditorDraftEdits = {};
			pokemonEditorDraftDirty = true;
			const nextContext: PokemonActionContext = {
				...context,
				target: { ...context.target, workspace: scratchWorkspace }
			};
			pokemonActionContext = nextContext;
			const preview = await requestPokemonActionPreview(activeEngine, nextContext.target);
			if (request !== pokemonActionRequest) return;
			if (!preview.ok) {
				legalityReport = {
					status: 'error',
					location: editor.source.location,
					pokemonLabel: updatedSlot.label,
					message: preview.error.message
				};
				pokemonAction = {
					status: 'error',
					location: editor.source.location,
					pokemonLabel: updatedSlot.label,
					message: preview.error.message
				};
				toastHost.error(preview.error.message);
				await tick();
				document.getElementById('legality-report-close')?.focus();
				return;
			}
			legalityReport = {
				status: 'ready',
				location: editor.source.location,
				pokemonLabel: updatedSlot.label,
				report: preview.value.legalityReport
			};
			pokemonAction = createPokemonActionReadyState(
				editor.source.location,
				updatedSlot.label,
				preview.value
			);
			toastHost.success('Legality Fix applied to the Editor draft.', { haptic: false });
			await tick();
			(
				document.getElementById('legality-quick-fix-apply') ??
				document.getElementById('legality-report-close')
			)?.focus();
		} catch (error) {
			if (request !== pokemonActionRequest) return;
			if (pokemonAction.status === 'applying')
				pokemonAction = { ...pokemonAction, status: 'ready' };
			toastHost.error(getErrorMessage(error));
		} finally {
			busy = false;
		}
	}

	function validatePokemonEditorPreview(
		activeEngine: EngineApi,
		editor: PokemonEditorState,
		workspace: WorkspaceState,
		validation: PokemonEditorPreviewValidation
	) {
		if (editor.source.owner !== 'save-file')
			throw new Error('The Pokemon Editor draft source is unavailable.');
		return activeEngine.validatePokemonEditPreview(
			validation.baselineBytes,
			workspace.bytes,
			workspace.file.originalFileName ?? undefined,
			editor.source.slotRef,
			validation.scope
		);
	}

	function refreshPokemonActionContextWorkspace(
		context: PokemonActionContext,
		nextState: WorkspaceState
	) {
		if (context.target.owner !== 'save-file' || pokemonActionContext !== context) {
			return;
		}

		pokemonActionContext = {
			...context,
			target: { ...context.target, workspace: nextState }
		};
	}

	function refreshPokemonActionContextStored(
		context: PokemonActionContext,
		result: StoredPokemonActionResult
	) {
		if (context.target.owner !== 'pokemon-storage' || pokemonActionContext !== context) return;
		pokemonActionContext = {
			...context,
			target: { owner: 'pokemon-storage', entityBytesBase64: result.entityBytesBase64 }
		};
	}

	function installPokemonActionWorkspace(nextState: WorkspaceState, target: PokemonActionTarget) {
		if (target.owner !== 'save-file') {
			return;
		}

		if (loadedSave?.file.id === nextState.file.id) {
			loadedSave = nextState;
			publishActiveWorkspace(nextState);
		}

		installMutatedSaveProjection(nextState, target.activeBox);
	}

	async function persistStoredPokemonAction(
		context: PokemonActionContext,
		result: StoredPokemonActionResult
	) {
		const ref = context.storageRef;
		if (!ref || ref.zone !== 'box' || context.target.owner !== 'pokemon-storage') {
			throw new Error('The Pokemon Storage target is unavailable.');
		}

		const stored = pokemonStorage ?? createEmptyPokemonStorage();
		const existing = getStoragePokemon(stored, ref);
		if (!existing) {
			throw new Error('The Pokemon Storage slot is empty.');
		}

		// The slot may have been reused while the engine ran; only write back the same Pokemon.
		if (existing.entityBytesBase64 !== context.target.entityBytesBase64) {
			throw new Error('The Pokemon Storage Slot changed while the action was applied.');
		}

		const recordId = catalogRecordAt(ref);
		if (!recordId) throw new Error('Pokemon Storage source changed.');
		await getPokemonStorageCatalog().replaceCurrent(
			recordId,
			base64ToBytes(result.entityBytesBase64)
		);
		await refreshCommittedCatalogView();
	}

	function backPokemonActions() {
		if (busy || pokemonAction.status === 'applying') {
			return;
		}

		if (pokemonAction.status === 'ready' && pokemonAction.selection) {
			clearPokemonActionPreview();
			return;
		}

		resetPokemonActions();
	}

	async function completePokemonActions() {
		const launcherFocus = summonedSlotLauncher?.focus ?? null;
		const context = pokemonActionContext;
		const request = (slotMenuPokemonActionRequest += 1);
		slotMenuPokemonActionPreview = null;
		if (engine && context) {
			try {
				const preview = await requestPokemonActionPreview(engine, context.target);
				if (
					request !== slotMenuPokemonActionRequest ||
					activeSummonedWorkflow?.kind !== 'pokemon-actions' ||
					pokemonActionContext !== context
				) {
					return;
				}
				if (preview.ok) {
					slotMenuPokemonActionPreview = preview.value;
				}
			} catch {
				// The applied result remains valid even when refreshed availability cannot be loaded.
			}
		}
		await tick();
		const commandIndex = slotMenuCommands.findIndex(
			(command) => command.key === 'evolve' && command.reason === null
		);
		pokemonActionRequest += 1;
		pokemonAction = { status: 'idle' };
		pokemonActionContext = null;
		pokemonActionReturnsToEditor = false;

		if (commandIndex >= 0) {
			dismissActiveWorkflow();
			navigation = {
				...navigation,
				focus: { zone: 'actions', index: commandIndex }
			};
			queueMicrotask(focusActiveControl);
			return;
		}

		summonedWorkflow.closeAll();
		if (launcherFocus) {
			navigation = { ...navigation, focus: launcherFocus };
		}
		queueMicrotask(focusActiveControl);
	}

	function resetPokemonActions() {
		pokemonActionRequest += 1;
		pokemonAction = { status: 'idle' };
		pokemonActionContext = null;
		pokemonActionReturnsToEditor = false;
		dismissActiveWorkflow();
	}

	function openPokemonCreation() {
		if (
			activeSummonedWorkflow?.kind !== 'slot-menu' ||
			focusedSlot.kind !== 'empty' ||
			pokemonCreationBusyRequest !== null
		) {
			return;
		}

		if (!createPokemonAvailability.available) {
			toastHost.error(createPokemonAvailability.reason);
			return;
		}

		void initializePokemonCreation();
	}

	async function initializePokemonCreation() {
		const activeEngine = engine;
		const destination = slotRefForFocus();
		const location = activeSlotPositionLabel;
		const paneId = focusedSlotPane?.id ?? activePaneId;
		const workflow = summonedWorkflow.active;
		const destinationPane = workbenchPanes.find((pane) => pane.id === paneId);
		const workingState = saveWorkspaceForPane(destinationPane)?.state ?? null;
		if (!workingState || !activeEngine) {
			toastHost.error(
				workingState
					? 'Pokemon creation is unavailable. Try again.'
					: 'Load a Save File before creating Pokemon.'
			);
			return;
		}

		const request = (pokemonCreationRequest += 1);
		pokemonCreationBusyRequest = request;
		busy = true;
		try {
			const catalogue = await activeEngine.getPokemonCreationCatalogue(
				workingState.bytes,
				workingState.file.originalFileName ?? undefined
			);
			if (!isCurrentPokemonCreation(request, workflow)) return;
			if (!catalogue.ok) throw catalogue.error;
			const defaultSpecies = catalogue.value.availableSpecies[0] ?? catalogue.value.defaultSpecies;
			if (!defaultSpecies) throw new Error('This Save File has no supported Pokemon species.');
			const operation = createPokemonCreationOperation(destination, {
				speciesId: defaultSpecies.id,
				level: 5
			});
			if (!operation.ok) throw new Error(operation.reason);
			const result = await activeEngine.createPokemon(
				workingState.bytes,
				workingState.file.originalFileName ?? undefined,
				operation.operation,
				destinationPane?.activeBox ?? activePaneBox
			);
			if (!result.ok) throw result.error;
			if (!isCurrentPokemonCreation(request, workflow)) return;

			const scratchWorkspace: WorkspaceState = {
				...workingState,
				bytes: result.value.bytes,
				workspace: result.value.workspace,
				dirty: workingState.dirty
			};
			const createdSlot = slotViewForRefFromWorkspace(scratchWorkspace.workspace, destination);
			if (!createdSlot) throw new Error('The created Pokemon projection was unavailable.');
			const editorResult = createPokemonEditorState(
				{
					owner: 'save-file',
					saveFileId: workingState.file.id,
					slotRef: destination,
					location
				},
				createdSlot
			);
			if (!editorResult.ok) throw new Error(editorResult.reason);

			pokemonCreation = {
				destination,
				location,
				paneId,
				baseBytes: workingState.bytes,
				workspace: scratchWorkspace
			};
			pokemonEditor = editorResult.state;
			pokemonEditorPaneId = paneId;
			pokemonEditorFeedback = null;
			pokemonEditorSession = createPokemonEditorSession();
			pokemonEditorDraft = null;
			pokemonEditorDraftEdits = {};
			pokemonEditorDraftDirty = true;
			pokemonEditorScratchWorkspace = scratchWorkspace;
			pokemonEditorBaseBytes = workingState.bytes;
			pokemonEditorPreviewValidation = null;
			openRelatedWorkflow('pokemon-editor', slotCommandLauncherId('create-pokemon'));
			pokemonSpeciesFormProjection = null;
			pokemonSpeciesFormError = null;
			void previewPokemonSpeciesFormEdit({
				speciesId: createdSlot.speciesId ?? 0,
				form: createdSlot.form ?? 0
			});
			void tick().then(focusPokemonEditorRail);
		} catch (error) {
			if (isCurrentPokemonCreation(request, workflow)) {
				toastHost.error(getErrorMessage(error));
			}
		} finally {
			if (pokemonCreationBusyRequest === request) {
				pokemonCreationBusyRequest = null;
				busy = false;
			}
		}
	}

	function isCurrentPokemonCreation(
		request: number,
		workflow: ReturnType<typeof getSummonedWorkflowHost>['active']
	) {
		return (
			request === pokemonCreationRequest &&
			workflow !== null &&
			summonedWorkflow.active === workflow &&
			workflow.kind === 'slot-menu'
		);
	}

	async function openPokemonEditor() {
		if (
			openingPokemonEditor ||
			activeSummonedWorkflow?.kind !== 'slot-menu' ||
			focusedSlot.kind !== 'pokemon'
		) {
			return;
		}

		const launchingWorkflow = activeSummonedWorkflow;
		const paneWorkspace = saveWorkspaceForPane(focusedSlotPane);
		const slotRef = slotRefForFocus();
		let slot = focusedSlot;
		if (paneWorkspace && engine && !hasSlotEditData(slot)) {
			openingPokemonEditor = true;
			const loaded = await loadCachedSlotEditData(paneWorkspace.state, slotRef).finally(
				() => (openingPokemonEditor = false)
			);
			if (activeSummonedWorkflow !== launchingWorkflow) return;
			if (!loaded.ok) {
				statusMessage = loaded.error.message;
				toastHost.error(loaded.error.message);
				return;
			}
			slot = createSlotView(loaded.value);
		}
		const result = createPokemonEditorState(
			{
				owner: 'save-file',
				saveFileId: paneWorkspace?.state.file.id ?? null,
				slotRef,
				location: activeSlotPositionLabel
			},
			slot
		);

		if (!result.ok) {
			statusMessage = result.reason;
			return;
		}

		pokemonEditorApplyRequest += 1;
		pokemonEditor = result.state;
		pokemonEditorOpenedSlot = slot;
		pokemonEditorPaneId = focusedSlotPane?.id ?? null;
		pokemonEditorFeedback = null;
		pokemonEditorSession = createPokemonEditorSession();
		pokemonEditorDraft = null;
		pokemonEditorDraftEdits = {};
		pokemonEditorDraftDirty = false;
		pokemonEditorScratchWorkspace = null;
		pokemonEditorBaseBytes = null;
		pokemonEditorPreviewValidation = null;
		openRelatedWorkflow('pokemon-editor', slotCommandLauncherId('pokemon-action'));
		pokemonSpeciesFormProjection = null;
		pokemonSpeciesFormError = null;
		void previewPokemonSpeciesFormEdit({
			speciesId: result.state.slot.speciesId ?? 0,
			form: result.state.slot.form ?? 0
		});
		void tick().then(focusPokemonEditorRail);
	}

	function closePokemonEditor() {
		pokemonCreationRequest += 1;
		pokemonCreation = null;
		pokemonEditorApplyRequest += 1;
		pokemonEditor = null;
		pokemonEditorPaneId = null;
		pokemonEditorFeedback = null;
		pokemonEditorSession = createPokemonEditorSession();
		pokemonEditorDraft = null;
		pokemonEditorDraftEdits = {};
		pokemonEditorDraftDirty = false;
		pokemonEditorScratchWorkspace = null;
		pokemonEditorBaseBytes = null;
		pokemonEditorPreviewValidation = null;
		pokemonSpeciesFormRequest += 1;
		pokemonSpeciesFormProjection = null;
		pokemonSpeciesFormError = null;
		pokemonSpeciesFormLoading = false;
		dismissActiveWorkflow();
		refreshReturnedSlotMenuAvailability();
	}

	function requestClosePokemonEditor() {
		if (busy) return;
		const result = requestPokemonEditorDismiss(pokemonEditorSession, pokemonEditorDraftDirty);
		pokemonEditorSession = result.session;
		if (result.effect === 'dismiss') {
			closePokemonEditor();
			return;
		}
		queueMicrotask(focusPokemonEditorSession);
	}

	function discardPokemonEditorEdits() {
		pokemonEditorDraft = null;
		pokemonEditorDraftDirty = false;
		closePokemonEditor();
	}

	function keepEditingPokemonEditor() {
		pokemonEditorSession = returnFromPokemonEditorInternalState(pokemonEditorSession);
		queueMicrotask(focusPokemonEditorSession);
	}

	function showPokemonEditorDeltaReview() {
		pokemonEditorSession = showPokemonEditorReview(pokemonEditorSession);
		queueMicrotask(focusPokemonEditorSession);
	}

	function rememberPokemonEditorDraft(
		draft: PokemonEditorDraftSnapshot,
		dirty: boolean,
		edits: PokemonEditorDraftEdits
	) {
		pokemonEditorDraft = draft;
		pokemonEditorDraftDirty = dirty || pokemonEditorScratchWorkspace !== null;
		pokemonEditorDraftEdits = edits;
	}

	function rememberPokemonEditorFocus(focus: PokemonEditorFocus) {
		pokemonEditorSession = { ...pokemonEditorSession, focus };
	}

	function choosePokemonEditorSection(section: PokemonEditorSectionId) {
		pokemonEditorSession = selectPokemonEditorSection(pokemonEditorSession, section);
		queueMicrotask(focusPokemonEditorSession);
	}

	function pageActivePokemonEditorSection(offset: -1 | 1) {
		pokemonEditorSession = pagePokemonEditorSection(pokemonEditorSession, offset);
		void tick().then(focusPokemonEditorSession);
	}

	function focusPokemonEditorRail() {
		pokemonEditorSession = {
			...pokemonEditorSession,
			focus: { zone: 'rail', section: pokemonEditorSession.section }
		};
		revealPokemonEditorRailSection(pokemonEditorSession.section);
	}

	function focusPokemonEditorContent(preferLast = false) {
		const controls = pokemonEditorContentControls();
		const preferred = pokemonEditorSectionControls[pokemonEditorSession.section]
			.map((id) => document.getElementById(id))
			.find(
				(element): element is HTMLElement =>
					element instanceof HTMLElement && controls.includes(element)
			);
		const control = preferLast ? controls.at(-1) : (preferred ?? controls[0]);
		const fallback = document.getElementById(
			`pokemon-editor-content-${pokemonEditorSession.section}`
		);
		const target = control ?? fallback;
		if (!(target instanceof HTMLElement)) return;
		pokemonEditorSession = enterPokemonEditorContent(pokemonEditorSession, target.id);
		target.focus();
		target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function focusPokemonEditorSession() {
		const focus = pokemonEditorSession.focus;
		keepPokemonEditorRailSectionVisible(pokemonEditorSession.section);
		if (focus.zone === 'rail') {
			document.getElementById(`pokemon-editor-section-${focus.section}`)?.focus();
			return;
		}
		document.getElementById(focus.control)?.focus();
	}

	function revealPokemonEditorRailSection(section: PokemonEditorSectionId) {
		const target = document.getElementById(`pokemon-editor-section-${section}`);
		target?.focus();
		keepPokemonEditorRailSectionVisible(section);
	}

	function keepPokemonEditorRailSectionVisible(section: PokemonEditorSectionId) {
		const target = document.getElementById(`pokemon-editor-section-${section}`);
		target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	async function openLegalityReport() {
		if (activeSummonedWorkflow?.kind !== 'slot-menu') {
			return;
		}
		await openFocusedSlotLegalityReport(controlLauncher(slotCommandLauncherId('legality-check')));
	}

	async function openFocusedSlotLegalityReport(launcher: SummonedWorkflowLauncher) {
		const activeEngine = engine;
		const context = pokemonActionContextForFocusedSlot();
		if (!activeEngine || !context) return;
		const request = (legalityReportRequest += 1);
		pokemonActionRequest += 1;
		const slot = focusedSlot;
		const location = activeSlotPositionLabel;
		legalityReport = createLegalityReportLoadingState(slot, location);
		pokemonActionContext = context;
		pokemonActionReturnsToEditor = false;
		pokemonAction = createPokemonActionLoadingState(location, slot.label);
		summonedWorkflow.openRelated('legality-report', launcher);

		const result = await requestPokemonActionPreview(activeEngine, context.target);

		if (request !== legalityReportRequest) {
			return;
		}

		if (!result.ok) {
			legalityReport = {
				status: 'error',
				location,
				pokemonLabel: slot.label,
				message: result.error.message
			};
			pokemonAction = {
				status: 'error',
				location,
				pokemonLabel: slot.label,
				message: result.error.message
			};
			toastHost.error(result.error.message);
			return;
		}

		legalityReport = {
			status: 'ready',
			location,
			pokemonLabel: slot.label,
			report: result.value.legalityReport
		};
		pokemonAction = createPokemonActionReadyState(location, slot.label, result.value);
	}

	async function openPokemonEditorLegalityReport() {
		const editor = pokemonEditor;
		const activeEngine = engine;
		if (activeSummonedWorkflow?.kind !== 'pokemon-editor' || !editor || !activeEngine) return;

		const request = (legalityReportRequest += 1);
		pokemonActionRequest += 1;
		legalityReport = createLegalityReportLoadingState(editor.slot, editor.source.location);
		const focus = pokemonEditorSession.focus;
		const launcherId =
			focus.zone === 'rail'
				? `pokemon-editor-section-${focus.section}`
				: focus.control || `pokemon-editor-content-${pokemonEditorSession.section}`;
		summonedWorkflow.openRelated('legality-report', controlLauncher(launcherId));
		if (editor.source.owner !== 'save-file') {
			legalityReport = createLegalityReportUnavailableState(editor.slot, editor.source.location);
			return;
		}

		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		const previewBaseBytes =
			pokemonEditorBaseBytes ?? saveWorkspaceForPane(editorPane)?.state.bytes ?? null;
		const scratch = await createPokemonEditorPreviewWorkspace(editor);
		if (
			request !== legalityReportRequest ||
			summonedWorkflow.active?.kind !== 'legality-report' ||
			pokemonEditor !== editor
		) {
			return;
		}
		if (!scratch.ok) {
			legalityReport = {
				status: 'error',
				location: editor.source.location,
				pokemonLabel: editor.slot.label,
				message: scratch.message
			};
			return;
		}
		if (!pokemonEditorBaseBytes && previewBaseBytes) pokemonEditorBaseBytes = previewBaseBytes;
		const context: PokemonActionContext = {
			target: {
				owner: 'save-file',
				workspace: scratch.workspace,
				source: editor.source.slotRef,
				activeBox: editorPane?.activeBox ?? activePaneBox
			},
			storageRef: null,
			editorPreviewValidation: scratch.validation ?? undefined
		};
		pokemonActionContext = context;
		pokemonActionReturnsToEditor = true;
		pokemonAction = createPokemonActionLoadingState(editor.source.location, editor.slot.label);
		const result = await requestPokemonActionPreview(activeEngine, context.target);

		if (request !== legalityReportRequest) return;
		if (!result.ok) {
			legalityReport = {
				status: 'error',
				location: editor.source.location,
				pokemonLabel: editor.slot.label,
				message: result.error.message
			};
			pokemonAction = {
				status: 'error',
				location: editor.source.location,
				pokemonLabel: editor.slot.label,
				message: result.error.message
			};
			return;
		}
		legalityReport = {
			status: 'ready',
			location: editor.source.location,
			pokemonLabel: editor.slot.label,
			report: result.value.legalityReport
		};
		pokemonAction = createPokemonActionReadyState(
			editor.source.location,
			editor.slot.label,
			result.value
		);
	}

	async function createPokemonEditorPreviewWorkspace(editor: PokemonEditorState) {
		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		const workspace =
			pokemonEditorScratchWorkspace ?? saveWorkspaceForPane(editorPane)?.state ?? null;
		if (!workspace || !engine)
			return { ok: false as const, message: 'The Pokemon Editor source is unavailable.' };
		if (Object.keys(pokemonEditorDraftEdits).length === 0)
			return {
				ok: true as const,
				workspace,
				validation: pokemonEditorPreviewValidation
			};

		const staged = stagePokemonEditorDraftEdits(editor, pokemonEditorDraftEdits);
		const operation = createPokemonEditOperation(staged);
		if (!operation.ok) return { ok: false as const, message: operation.message };
		const result = await engine.previewPokemonEditOperation(
			workspace.bytes,
			workspace.file.originalFileName ?? undefined,
			operation.operation,
			editorPane?.activeBox ?? activePaneBox
		);
		const scope = previewValidationScope(operation.operation);
		return result.ok
			? {
					ok: true as const,
					workspace: { ...workspace, bytes: result.value.bytes, workspace: result.value.workspace },
					validation:
						hasPreviewValidationScope(scope) || pokemonEditorPreviewValidation
							? mergePokemonEditorPreviewValidation(
									pokemonEditorPreviewValidation,
									workspace.bytes,
									scope
								)
							: pokemonEditorPreviewValidation
				}
			: { ok: false as const, message: result.error.message };
	}

	function previewValidationScope(
		operation: PokemonEditOperation
	): PokemonEditPreviewValidationScope {
		return {
			moves: operation.moves !== undefined,
			metData: operation.metData !== undefined,
			originalTrainer: operation.originalTrainer !== undefined,
			otherEdits: Object.entries(operation).some(
				([key, value]) =>
					value !== undefined && !['source', 'moves', 'metData', 'originalTrainer'].includes(key)
			)
		};
	}

	function hasPreviewValidationScope(scope: PokemonEditPreviewValidationScope) {
		return scope.moves || scope.metData || scope.originalTrainer;
	}

	function mergePokemonEditorPreviewValidation(
		pending: PokemonEditorPreviewValidation | null,
		baselineBytes: Uint8Array,
		scope: PokemonEditPreviewValidationScope
	): PokemonEditorPreviewValidation {
		return {
			baselineBytes: pending?.baselineBytes ?? baselineBytes,
			scope: {
				moves: pending?.scope.moves === true || scope.moves,
				metData: pending?.scope.metData === true || scope.metData,
				originalTrainer: pending?.scope.originalTrainer === true || scope.originalTrainer,
				otherEdits: pending?.scope.otherEdits === true || scope.otherEdits
			}
		};
	}

	function openTradeWithSwitch() {
		if (focusedSlot.kind !== 'pokemon' || !focusedSlot.entityBytesBase64) return;
		const ref = slotRefForFocus();
		const recordId =
			focusedSlotOwner.type === 'pokemon-storage' && ref.zone === 'box'
				? getPokemonStorageCatalog()
						.listResolvedPlacements()
						.find(
							(item) =>
								item.placement?.storageBoxId === storageBoxes[ref.box]?.id &&
								item.placement?.slot === ref.slot
						)?.recordId
				: undefined;
		tradeTarget = {
			paneId: focusedSlotPane?.id ?? activePaneId,
			pokemonLabel: focusedSlot.label,
			location: activeSlotPositionLabel,
			source: {
				recordId,
				owner: focusedSlotOwner.type === 'pokemon-storage' ? 'pokemon-storage' : 'save-file',
				collectionId: focusedSlotOwner.id,
				slot: slotRefForFocus()
			},
			bytes: base64ToBytes(focusedSlot.entityBytesBase64)
		};
		openRelatedWorkflow('trade-with-switch', slotCommandLauncherId('trade-with-switch'));
	}

	function closeTradeWithSwitch() {
		tradeTarget = null;
		dismissActiveWorkflow();
		void refreshCommittedCatalogView();
		refreshReturnedSlotMenuAvailability();
	}

	function closeLegalityReport() {
		if (pokemonAction.status === 'applying') return;
		legalityReportRequest += 1;
		legalityReport = { status: 'idle' };
		autoLegalRequest += 1;
		autoLegal = { status: 'idle' };
		pokemonActionRequest += 1;
		pokemonAction = { status: 'idle' };
		pokemonActionContext = null;
		pokemonActionReturnsToEditor = false;
		dismissActiveWorkflow();
		refreshReturnedSlotMenuAvailability();
	}

	function refreshReturnedSlotMenuAvailability() {
		if (summonedWorkflow.active?.kind !== 'slot-menu') return;
		const focusedCommand = currentSlotMenuCommandKey();
		slotMenuPokemonActionRequest += 1;
		slotMenuPokemonActionPreview = null;
		slotMenuPokemonActionsLoading = false;
		void tick().then(() => {
			restoreSlotMenuCommandFocus(focusedCommand);
			if (focusedSlot.kind === 'pokemon') void loadSlotMenuPokemonActions();
		});
	}

	function backLegalityReport() {
		if (autoLegal.status !== 'idle') {
			leaveAutoLegal();
			return;
		}
		if (pokemonAction.status === 'ready' && pokemonAction.selection) {
			clearPokemonActionPreview();
			return;
		}
		closeLegalityReport();
	}

	function focusPokemonEditorApply() {
		const apply = document.getElementById('pokemon-editor-apply');
		if (apply instanceof HTMLButtonElement && !apply.disabled) {
			pokemonEditorSession = setPokemonEditorApplyFocus(
				pokemonEditorSession,
				'pokemon-editor-apply'
			);
			apply.focus();
			return;
		}

		document.getElementById('pokemon-editor-close')?.focus();
	}

	function cancelPokemonEditorEdits() {
		if (!pokemonEditor) {
			return;
		}

		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		const resetWorkspace = pokemonCreation?.workspace ?? saveWorkspaceForPane(editorPane)?.state;
		const paneSlot =
			resetWorkspace && pokemonEditor.source.owner === 'save-file'
				? slotViewForRefFromWorkspace(resetWorkspace.workspace, pokemonEditor.source.slotRef)
				: null;
		const resetSlot =
			paneSlot && !hasSlotEditData(paneSlot) && !pokemonCreation
				? pokemonEditorOpenedSlot
				: paneSlot;
		const resetEditor = resetSlot
			? createPokemonEditorState(pokemonEditor.source, resetSlot)
			: null;
		pokemonEditor = resetEditor?.ok ? resetEditor.state : cancelPokemonEditor(pokemonEditor);
		pokemonEditorScratchWorkspace = pokemonCreation?.workspace ?? null;
		pokemonEditorBaseBytes = pokemonCreation?.baseBytes ?? null;
		pokemonEditorPreviewValidation = null;
		pokemonEditorFeedback = null;
		pokemonEditorDraft = null;
		pokemonEditorDraftEdits = {};
		pokemonEditorDraftDirty = pokemonCreation !== null;
		void previewPokemonSpeciesFormEdit({
			speciesId: pokemonEditor.slot.speciesId ?? 0,
			form: pokemonEditor.slot.form ?? 0
		});
		queueMicrotask(focusPokemonEditorApply);
	}

	async function previewPokemonSpeciesFormEdit(target: { speciesId: number; form: number }) {
		const editor = pokemonEditor;
		const activeEngine = engine;
		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		const workingState =
			pokemonEditorScratchWorkspace ?? saveWorkspaceForPane(editorPane)?.state ?? null;
		if (editor?.source.owner === 'pokemon-storage') {
			pokemonSpeciesFormProjection = null;
			pokemonSpeciesFormError =
				'Species and Form preview is not available for Pokemon Storage Pokemon yet.';
			return;
		}

		if (
			!editor ||
			editor.source.owner !== 'save-file' ||
			!activeEngine ||
			!workingState ||
			target.speciesId <= 0
		) {
			pokemonSpeciesFormProjection = null;
			pokemonSpeciesFormError = 'Species and Form Editing is still loading. Try again.';
			return;
		}

		const request = (pokemonSpeciesFormRequest += 1);
		pokemonSpeciesFormLoading = true;
		pokemonSpeciesFormError = null;
		const result = await activeEngine.previewPokemonSpeciesFormEdit(
			workingState.bytes,
			workingState.file.originalFileName ?? undefined,
			editor.source.slotRef,
			target.speciesId,
			target.form
		);

		if (request !== pokemonSpeciesFormRequest || pokemonEditor !== editor) return;
		pokemonSpeciesFormLoading = false;
		if (!result.ok) {
			pokemonSpeciesFormProjection = null;
			pokemonSpeciesFormError = result.error.message;
			return;
		}

		pokemonSpeciesFormProjection = result.value;
	}

	async function applyPokemonEditor(draft: PokemonEditorDraftEdits) {
		const currentEditor = pokemonEditor;
		const editor = currentEditor ? stagePokemonEditorDraftEdits(currentEditor, draft) : null;
		if (!editor) {
			return;
		}

		pokemonEditor = editor;
		busy = true;
		pokemonEditorFeedback = null;
		const applyRequest = (pokemonEditorApplyRequest += 1);
		pokemonEditorPreparedRevision = null;

		try {
			if (pokemonEditorScratchWorkspace) {
				await applyPokemonEditorScratch(applyRequest, editor);
				return;
			}
			const result = await applyPokemonEditorEdits(editor, {
				verifySource: verifyPokemonEditorSource,
				validate: validatePokemonEditor,
				ensureSaveFileBackup: ensurePokemonEditorBackup,
				mutateSaveFilePokemon,
				mutateStoragePokemon: async (): Promise<PokemonEditorMutationResult> => ({
					ok: false,
					status: 'unsupported',
					message: 'Pokemon Storage editing is not available yet.',
					reason: 'storage-unavailable'
				})
			});

			settlePokemonEditorApply(applyRequest, result);
		} catch (error) {
			handlePokemonEditorApplyError(applyRequest, error);
		} finally {
			if (applyRequest === pokemonEditorApplyRequest) {
				busy = false;
				queueMicrotask(focusPokemonEditorApply);
			}
		}
	}

	async function applyPokemonEditorScratch(applyRequest: number, editor: PokemonEditorState) {
		const activeEngine = engine;
		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		let scratch = pokemonEditorScratchWorkspace;
		if (
			!activeEngine ||
			!editorPane ||
			!scratch ||
			!pokemonEditorBaseBytes ||
			editor.source.owner !== 'save-file'
		) {
			throw new Error('The Pokemon Editor draft source is unavailable.');
		}

		if (editor.stagedEdits.length > 0) {
			const operation = createPokemonEditOperation(editor);
			if (!operation.ok) {
				pokemonEditorFeedback = operation.message;
				toastHost.error(operation.message);
				return;
			}
			const result = await activeEngine.applyPokemonEditOperation(
				scratch.bytes,
				scratch.file.originalFileName ?? undefined,
				operation.operation,
				editorPane.activeBox
			);
			if (!result.ok) throw result.error;
			scratch = { ...scratch, bytes: result.value.bytes, workspace: result.value.workspace };
		}
		if (pokemonEditorPreviewValidation) {
			const validation = await validatePokemonEditorPreview(
				activeEngine,
				editor,
				scratch,
				pokemonEditorPreviewValidation
			);
			if (!validation.ok) throw validation.error;
		}
		const updatedSlot = slotViewForRefFromWorkspace(scratch.workspace, editor.source.slotRef);
		if (!updatedSlot) throw new Error('The updated Pokemon projection was unavailable.');
		const refreshed = createPokemonEditorState(
			{
				owner: 'save-file',
				saveFileId: editor.source.saveFileId,
				slotRef: editor.source.slotRef,
				location: editor.source.location
			},
			updatedSlot
		);
		if (!refreshed.ok) throw new Error(refreshed.reason);

		let liveWorkspace = currentPokemonEditorWorkspace(editor, editorPane);
		if (!liveWorkspace) {
			pokemonEditorFeedback = 'Pokemon Editor source changed before Apply.';
			toastHost.error(pokemonEditorFeedback);
			return;
		}
		const prepared = await prepareAutomaticBackup({
			storage,
			state: liveWorkspace,
			reason: pokemonCreation ? 'pokemon-creation' : 'pokemon-editing'
		});
		liveWorkspace = currentPokemonEditorWorkspace(editor, editorPane);
		if (!liveWorkspace || liveWorkspace.bytes !== prepared.state.bytes) {
			pokemonEditorFeedback = 'Pokemon Editor source changed before Apply.';
			toastHost.error(pokemonEditorFeedback);
			return;
		}
		liveWorkspace = prepared.state;
		if (loadedSave?.file.id === liveWorkspace.file.id) loadedSave = liveWorkspace;
		savePaneWorkspaces = {
			...savePaneWorkspaces,
			[editorPane.id]: { state: liveWorkspace, loadedBox: editorPane.activeBox }
		};

		const nextState: WorkspaceState = {
			...liveWorkspace,
			bytes: scratch.bytes,
			workspace: scratch.workspace,
			dirty: true,
			restoredFromBackup: null
		};
		await persistWorkspace(nextState, prepared.revision);
		installPokemonEditorWorkspace(nextState);
		if (applyRequest !== pokemonEditorApplyRequest) return;
		if (pokemonCreation) {
			completePokemonCreation(updatedSlot, editorPane.activeBox);
			return;
		}

		pokemonEditor = {
			...refreshed.state,
			applyOutcome: { status: 'success', message: 'Pokemon edits applied.' }
		};
		pokemonEditorFeedback = 'Pokemon edits applied.';
		pokemonEditorDraft = null;
		pokemonEditorDraftEdits = {};
		pokemonEditorDraftDirty = false;
		pokemonEditorScratchWorkspace = null;
		pokemonEditorBaseBytes = null;
		pokemonEditorPreviewValidation = null;
		toastHost.success('Pokemon edits applied.');
		void previewPokemonSpeciesFormEdit({
			speciesId: updatedSlot.speciesId ?? 0,
			form: updatedSlot.form ?? 0
		});
	}

	function completePokemonCreation(createdSlot: SlotView, destinationBox: number) {
		const view = pokemonCreation;
		if (!view) return;
		const destinationFocus =
			view.destination.zone === 'party'
				? focusPartySlot(view.destination.slot)
				: focusBoxSlot(view.destination.slot);
		pokemonCreation = null;
		pokemonEditor = null;
		pokemonEditorPaneId = null;
		pokemonEditorFeedback = null;
		pokemonEditorDraft = null;
		pokemonEditorDraftEdits = {};
		pokemonEditorDraftDirty = false;
		pokemonEditorScratchWorkspace = null;
		pokemonEditorBaseBytes = null;
		pokemonEditorPreviewValidation = null;
		summonedWorkflow.closeAll();
		activePaneId = view.paneId;
		navigation = {
			...navigation,
			activeBox: view.destination.zone === 'box' ? view.destination.box : destinationBox,
			focus: destinationFocus,
			locationFocus: destinationFocus
		};
		workbenchPanes = setPaneFocus(workbenchPanes, view.paneId, destinationFocus);
		toastHost.success(`${createdSlot.label} created in ${view.location}.`);
		queueMicrotask(focusActiveControl);
	}

	function currentPokemonEditorWorkspace(
		editor: PokemonEditorState,
		editorPane: BoxPaneState
	): WorkspaceState | null {
		if (editor.source.owner !== 'save-file') return null;
		const current = saveWorkspaceForPane(editorPane)?.state ?? null;
		if (pokemonCreation) {
			return current &&
				current.file.id === editor.source.saveFileId &&
				current.bytes === pokemonEditorBaseBytes &&
				slotForRef(pokemonCreation.destination, editorPane)?.kind === 'empty'
				? current
				: null;
		}
		return current &&
			current.file.id === editor.source.saveFileId &&
			current.bytes === pokemonEditorBaseBytes &&
			isSamePokemonEditorSourceIdentity(editor, slotForRef(editor.source.slotRef, editorPane))
			? current
			: null;
	}

	async function verifyPokemonEditorSource(
		state: PokemonEditorState
	): Promise<PokemonEditorSourceVerification> {
		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		return {
			ok:
				state.source.owner === 'save-file' &&
				state.source.saveFileId === editorPane?.source.id &&
				isSamePokemonEditorSourceIdentity(state, slotForRef(state.source.slotRef, editorPane))
		};
	}

	async function validatePokemonEditor(state: PokemonEditorState) {
		const operation = createPokemonEditOperation(state);
		return operation.ok ? ({ ok: true } as const) : operation;
	}

	async function ensurePokemonEditorBackup() {
		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		const editorWorkspace = saveWorkspaceForPane(editorPane)?.state ?? null;
		if (!editorPane || !editorWorkspace) return saveFileUnavailable();
		const prepared = await prepareAutomaticBackup({
			storage,
			state: editorWorkspace,
			reason: 'pokemon-editing'
		});
		pokemonEditorPreparedRevision = prepared.revision;
		const backedUpWorkspace = prepared.state;
		if (loadedSave?.file.id === backedUpWorkspace.file.id) loadedSave = backedUpWorkspace;
		savePaneWorkspaces = {
			...savePaneWorkspaces,
			[editorPane.id]: {
				state: backedUpWorkspace,
				loadedBox: editorPane.activeBox
			}
		};
		return { ok: true } as const;
	}

	async function mutateSaveFilePokemon(
		state: PokemonEditorState
	): Promise<PokemonEditorMutationResult> {
		const operation = createPokemonEditOperation(state);
		if (!operation.ok) return operation;
		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		const workingState = saveWorkspaceForPane(editorPane)?.state ?? null;
		if (!editorPane || !workingState) return saveFileUnavailable();
		if (!engine) return engineUnavailable();
		const preparedRevision = pokemonEditorPreparedRevision;
		if (!preparedRevision) return saveFileUnavailable();

		const mutation = await engine.applyPokemonEditOperation(
			workingState.bytes,
			workingState.file.originalFileName ?? undefined,
			operation.operation,
			editorPane.activeBox
		);
		if (!mutation.ok) {
			return {
				ok: false,
				status: mutation.error.code === 'unsupported-pokemon-edit' ? 'unsupported' : 'rejected',
				message: mutation.error.message,
				reason: mutation.error.code
			};
		}

		return commitPokemonEditorMutation(
			workingState,
			operation.operation,
			mutation.value,
			preparedRevision
		);
	}

	async function commitPokemonEditorMutation(
		workingState: WorkspaceState,
		operation: PokemonEditOperation,
		mutation: PokemonEditOperationResult,
		expectedUpdatedAt: string
	): Promise<PokemonEditorMutationResult> {
		const nextState: WorkspaceState = {
			...workingState,
			bytes: mutation.bytes,
			workspace: mutation.workspace,
			dirty: workingState.dirty || mutation.mutated,
			restoredFromBackup: null
		};
		if (nextState.dirty) await persistWorkspace(nextState, expectedUpdatedAt);
		installPokemonEditorWorkspace(nextState);

		const updatedSlot = slotViewForRefFromWorkspace(nextState.workspace, operation.source);
		if (!updatedSlot) {
			return {
				ok: false,
				status: 'failed',
				message: 'Pokemon edits applied, but the updated Slot projection was unavailable.',
				reason: 'invalid-engine-response'
			};
		}

		return {
			ok: true,
			slot: updatedSlot,
			message: pokemonEditSuccessMessage(operation, mutation.mutated)
		};
	}

	function installPokemonEditorWorkspace(nextState: WorkspaceState) {
		const editorPane = workbenchPanes.find((pane) => pane.id === pokemonEditorPaneId);
		const editorBox = editorPane?.activeBox ?? activePaneBox;
		if (loadedSave?.file.id === nextState.file.id) loadedSave = nextState;
		installMutatedSaveProjection(nextState, editorBox);
		if (loadedSave?.file.id === nextState.file.id) {
			publishActiveWorkspace(nextState);
		}
		// Cancel resets to this slot if the pane later reloads without edit data.
		if (pokemonEditor?.source.owner === 'save-file') {
			const slot = slotViewForRefFromWorkspace(nextState.workspace, pokemonEditor.source.slotRef);
			if (slot && hasSlotEditData(slot)) pokemonEditorOpenedSlot = slot;
		}
	}

	function settlePokemonEditorApply(
		applyRequest: number,
		result: Awaited<ReturnType<typeof applyPokemonEditorEdits>>
	) {
		statusMessage = result.outcome.message ?? statusMessage;
		if (applyRequest !== pokemonEditorApplyRequest) {
			if (result.outcome.status === 'success') toastHost.success(result.outcome.message);
			return;
		}

		pokemonEditor = result.state;
		pokemonEditorFeedback = result.outcome.message;
		if (result.outcome.status === 'success') {
			pokemonEditorDraft = null;
			pokemonEditorDraftEdits = {};
			pokemonEditorDraftDirty = false;
			pokemonEditorScratchWorkspace = null;
			pokemonEditorBaseBytes = null;
			pokemonEditorPreviewValidation = null;
			toastHost.success(result.outcome.message);
			void previewPokemonSpeciesFormEdit({
				speciesId: result.state.slot.speciesId ?? 0,
				form: result.state.slot.form ?? 0
			});
		} else if (result.outcome.status !== 'noop') {
			toastHost.error(result.outcome.message ?? 'Pokemon edit failed.');
		}
	}

	function handlePokemonEditorApplyError(applyRequest: number, error: unknown) {
		const message = getErrorMessage(error);
		if (applyRequest !== pokemonEditorApplyRequest) {
			statusMessage = message;
			return;
		}

		pokemonEditorFeedback = message;
		statusMessage = 'Pokemon edit failed.';
		toastHost.error(message);
	}

	function saveFileUnavailable() {
		return {
			ok: false,
			status: 'failed',
			message: 'Load a Save File before applying Pokemon edits.',
			reason: 'save-file-unavailable'
		} as const;
	}

	function engineUnavailable(): PokemonEditorMutationResult {
		return {
			ok: false,
			status: 'failed',
			message: 'Pokemon data is still loading. Try again.',
			reason: 'engine-unavailable'
		};
	}

	function captureActiveQuickSearchSaveFile(): QuickSearchSaveFile | null {
		const pane = workbenchPanes.find(({ id }) => id === activePaneId);
		if (
			initialStateReady &&
			pane?.source.type === 'pokemon-storage' &&
			activeVirtualLocation &&
			activeVirtualLocation !== 'recently-deleted'
		) {
			const paneId = pane.id;
			const location = activeVirtualLocation;
			return {
				scope: 'pokemon-storage',
				fileName: 'Pokemon Storage',
				isAvailable: async () => Boolean(getPokemonStorageCatalog().current),
				loadResults: async () => ({
					results: createVirtualQuickSearchResults(
						virtualRecords(getPokemonStorageCatalog().current, {
							...defaultVirtualViewPreferences,
							location
						}),
						paneId,
						location
					),
					unavailable: {
						form: 'Pokemon Storage does not list form names.',
						legality: 'Pokemon Storage does not keep legality results.'
					}
				}),
				focusResult: async (result) => {
					if (!result.recordId || !getPokemonStorageCatalog().getRecord(result.recordId))
						return null;
					const target = workbenchPanes.find(
						(candidate) => candidate.id === paneId && candidate.source.type === 'pokemon-storage'
					);
					if (!target) return null;
					activePaneId = paneId;
					virtualPaneIds = [...new Set([...virtualPaneIds, paneId])];

					const record = getPokemonStorageCatalog().getRecord(result.recordId)!;
					updateVirtualView(paneId, {
						preferences: {
							...virtualViewFor(paneId).preferences,
							location:
								(location === 'unfiled' && record.placement) ||
								(location === 'overflow' &&
									!getPokemonStorageCatalog()
										.listResolvedPlacements()
										.some((item) => item.recordId === result.recordId && item.overflow))
									? 'all-pokemon'
									: location,
							filters: defaultVirtualViewPreferences.filters
						}
					});
					persistVirtualPreferences();
					catalogManifest = getPokemonStorageCatalog().current;
					await tick();
					focusVirtualRecord(result.recordId);
					await tick();
					return virtualRecordControlId(paneId, result.recordId);
				}
			};
		}
		if (!initialStateReady || pane?.source.type !== 'save-file' || !pane.source.id) return null;
		const source = { ...pane.source };

		return {
			scope: 'save-file',
			fileName: source.label,
			isAvailable: async () => {
				if (!matchesActiveQuickSearchSaveFile(pane.id, source)) return false;
				return Boolean(source.id && (await storage.getSave(source.id)));
			},
			loadResults: (options) =>
				loadQuickSearchResults(pane.id, source, options?.includeLegality ?? false),
			focusResult: (result) => focusQuickSearchResult(result, pane.id, source)
		};
	}

	function captureActiveSaveFileLegalityProvider(
		target: SaveFileLegalityReportTarget
	): SaveFileLegalityReportProvider | null {
		const pane =
			target === 'active-save' && loadedSave
				? workbenchPanes.find(
						(candidate) =>
							candidate.source.type === 'save-file' && candidate.source.id === loadedSave?.file.id
					)
				: workbenchPanes.find(({ id }) => id === activePaneId);
		const paneWorkspace = pane ? saveWorkspaceForPane(pane) : null;
		const snapshot = target === 'active-save' ? loadedSave : paneWorkspace?.state;
		if (
			!initialStateReady ||
			!engine ||
			!snapshot ||
			(target === 'active-collection' &&
				(pane?.source.type !== 'save-file' || !pane.source.id || !paneWorkspace))
		) {
			return null;
		}
		const saveFileId = snapshot.file.id;
		const source = saveFileSource(snapshot);
		const paneId = pane?.id ?? primaryPaneId;
		const activeBox = pane?.activeBox ?? paneWorkspace?.loadedBox ?? 0;
		const activeEngine = engine;
		const isCurrent = () => {
			if (target === 'active-save') {
				return loadedSave?.file.id === saveFileId && bytesEqual(loadedSave.bytes, snapshot.bytes);
			}
			const currentPane = workbenchPanes.find(({ id }) => id === paneId);
			const currentWorkspace = savePaneWorkspaces[paneId]?.state;
			return (
				currentPane?.source.id === saveFileId &&
				currentWorkspace?.file.id === saveFileId &&
				bytesEqual(currentWorkspace.bytes, snapshot.bytes)
			);
		};

		return {
			saveFileId,
			fileName: source.label,
			isCurrent,
			run: (signal, onProgress) =>
				scanSaveFileLegality({ engine: activeEngine, workspace: snapshot, signal, onProgress }),
			previewFixes: (results, signal) =>
				previewSaveFileLegalityFixBatch({
					engine: activeEngine,
					workspace: snapshot,
					results,
					signal
				}),
			applyFixes: async (preview, signal, onCommitting) => {
				const applied = await applySaveFileLegalityFixBatch({
					engine: activeEngine,
					workspace: snapshot,
					preview,
					activeBox,
					signal,
					isCurrent,
					onCommitting,
					prepareAutomaticBackup: (state) =>
						prepareAutomaticBackup({ storage, state, reason: 'legality-fix' }),
					persistWorkspace
				});
				if (applied.status === 'complete') {
					if (loadedSave?.file.id === applied.workspace.file.id) {
						loadedSave = applied.workspace;
						publishActiveWorkspace(applied.workspace);
					}
					installMutatedSaveProjection(applied.workspace, activeBox);
				}
				return applied;
			},
			jumpToSlot: (result) => focusSaveFileLegalityResult(result, paneId, source, snapshot),
			openPokemonReport: (result) => openSaveFileLegalityResult(result, paneId, source, snapshot)
		};
	}

	async function focusSaveFileLegalityResult(
		result: SaveFileLegalityResult,
		paneId: string,
		source: BoxSourceRef,
		snapshot?: WorkspaceState
	) {
		let pane = workbenchPanes.find(
			(candidate) =>
				candidate.id === paneId &&
				candidate.source.type === 'save-file' &&
				candidate.source.id === source.id
		);
		if (!pane && snapshot?.file.id === source.id) {
			installActiveSavePane(snapshot, result.source.zone === 'box' ? result.source.box : 0);
			pane = workbenchPanes.find(({ id }) => id === paneId);
		}
		if (!pane || !source.id || !(await storage.getSave(source.id))) return null;
		const focus =
			result.source.zone === 'party'
				? focusPartySlot(result.source.slot)
				: focusBoxSlot(result.source.slot);
		const activeBox = result.source.zone === 'box' ? result.source.box : pane.activeBox;
		activePaneId = paneId;
		workbenchPanes = setPaneFocus(
			setPaneActiveBox(workbenchPanes, paneId, activeBox),
			paneId,
			focus
		);
		navigation = {
			...navigation,
			activeBox,
			boxCount: Math.max(1, pane.boxCount),
			focus,
			locationFocus: focus
		};
		if (result.source.zone === 'box') await refreshPaneWorkspace(paneId, activeBox);
		return getFocusId(focus, activeBox);
	}

	async function openSaveFileLegalityResult(
		result: SaveFileLegalityResult,
		paneId: string,
		source: BoxSourceRef,
		snapshot?: WorkspaceState
	) {
		const focusId = await focusSaveFileLegalityResult(result, paneId, source, snapshot);
		if (!focusId) return false;
		const pane = workbenchPanes.find(({ id }) => id === paneId);
		const focus =
			result.source.zone === 'party'
				? focusPartySlot(result.source.slot)
				: focusBoxSlot(result.source.slot);
		if (!pane) return false;
		await openFocusedSlotLegalityReport({
			...slotLauncher(focus, pane),
			id: saveFileLegalityOpenControlId(result)
		});
		return summonedWorkflow.active?.kind === 'legality-report';
	}

	function matchesActiveQuickSearchSaveFile(paneId: string, source: BoxSourceRef) {
		return workbenchPanes.some(
			(pane) =>
				pane.id === paneId && pane.source.type === 'save-file' && pane.source.id === source.id
		);
	}

	async function loadQuickSearchResults(
		paneId: string,
		source: BoxSourceRef,
		includeLegality: boolean
	): Promise<QuickSearchCollection> {
		const empty = { results: [], unavailable: {} };
		if (!matchesActiveQuickSearchSaveFile(paneId, source)) return empty;
		if (!source.id || !engine) return empty;

		const [saveFile, saveBytes, persistedWorkspace] = await Promise.all([
			storage.getSave(source.id),
			storage.getSaveBytes(source.id),
			storage.getWorkspace(source.id)
		]);
		if (!saveFile || !saveBytes || !matchesActiveQuickSearchSaveFile(paneId, source)) return empty;
		const result = await engine.listSearchEntries(
			persistedWorkspace?.bytes ?? saveBytes,
			saveFile.originalFileName ?? undefined,
			includeLegality
		);
		if (!result.ok) throw result.error;
		if (!matchesActiveQuickSearchSaveFile(paneId, source)) return empty;

		return {
			results: createSaveFileQuickSearchResults({
				saveFileId: source.id,
				saveFileName: source.label,
				paneId,
				projection: result.value
			}),
			unavailable: Object.fromEntries(
				result.value.unavailable.map(({ criterion, reason }) => [criterion, reason])
			)
		};
	}

	async function focusQuickSearchResult(
		result: QuickSearchResult,
		paneId: string,
		source: BoxSourceRef
	) {
		if (
			result.paneId !== paneId ||
			result.saveFileId !== source.id ||
			!matchesActiveQuickSearchSaveFile(paneId, source)
		) {
			return null;
		}

		if (!source.id || !(await storage.getSave(source.id))) {
			return null;
		}

		const pane = workbenchPanes.find((candidate) => candidate.id === paneId);
		if (!pane) return null;
		const focus = result.zone === 'party' ? focusPartySlot(result.slot) : focusBoxSlot(result.slot);
		const activeBox = result.box ?? pane.activeBox;
		activePaneId = paneId;
		workbenchPanes = setPaneFocus(
			setPaneActiveBox(workbenchPanes, paneId, activeBox),
			paneId,
			focus
		);
		navigation = {
			...navigation,
			activeBox,
			boxCount: Math.max(1, pane.boxCount),
			focus,
			locationFocus: focus
		};

		if (result.zone === 'box') {
			await refreshPaneWorkspace(paneId, activeBox);
		}
		return getFocusId(focus, activeBox);
	}

	onMount(() => {
		const persistSessionBeforeUnload = () => persistBoxesSession();
		window.addEventListener('beforeunload', persistSessionBeforeUnload);
		window.addEventListener('pagehide', persistSessionBeforeUnload);
		const unregisterQuickSearch = quickSearchHost.register({
			captureActiveSaveFile: captureActiveQuickSearchSaveFile
		});
		const unregisterSaveFileLegality = saveFileLegalityReportHost.register(
			captureActiveSaveFileLegalityProvider
		);
		const unsubscribe = workspaceService.subscribe((state) => {
			const adoptAsActiveSave = state ? consumeActiveSaveAdoption(state.file.id) : false;
			loadedSave = state;
			if (!state) return;
			if (installingActiveBoxProjection) return;
			if (initialStateReady && adoptAsActiveSave) {
				installActiveSavePane(state, getCachedActiveWorkspaceBox());
				queueMicrotask(focusActiveControl);
				return;
			}
			void refreshPublishedSavePanes(state);
		});
		const boxesRoute = document.querySelector<HTMLElement>('.boxes-route');
		const resizeObserver = boxesRoute
			? new ResizeObserver(() => queueMicrotask(() => void keepFocusedSlotVisible()))
			: null;
		if (boxesRoute) resizeObserver?.observe(boxesRoute);
		engine = getPkhexEngine();
		void restoreInitialState();
		return () => {
			window.removeEventListener('beforeunload', persistSessionBeforeUnload);
			window.removeEventListener('pagehide', persistSessionBeforeUnload);
			resizeObserver?.disconnect();
			unregisterQuickSearch();
			unregisterSaveFileLegality();
			unsubscribe();
		};
	});

	onDestroy(() => {
		destroyed = true;
		if (boxesSessionPersistTimer) persistBoxesSession();
		if (navigationProjectionTimer) clearTimeout(navigationProjectionTimer);
		if (slotDomFocusTimer) clearTimeout(slotDomFocusTimer);
		if (summonedWorkflow.active?.kind !== 'backup-browser') summonedWorkflow.closeAll();
	});

	function installMutatedSaveProjection(state: WorkspaceState, publishedBox: number) {
		void refreshPublishedSavePanes(state, publishedBox);
	}

	function installActiveBoxProjection(state: WorkspaceState) {
		installingActiveBoxProjection = true;
		try {
			projectCachedActiveWorkspace(state);
		} finally {
			installingActiveBoxProjection = false;
		}
	}

	async function refreshPublishedSavePanes(
		state: WorkspaceState,
		publishedBox = getCachedActiveWorkspaceBox()
	) {
		const panes = workbenchPanes.filter(
			(pane) => pane.source.type === 'save-file' && pane.source.id === state.file.id
		);
		const nextPaneWorkspaces = { ...savePaneWorkspaces };
		for (const pane of panes) {
			const current = nextPaneWorkspaces[pane.id];
			if (!current) continue;
			nextPaneWorkspaces[pane.id] = {
				loadedBox: current.loadedBox,
				state:
					current.loadedBox === publishedBox
						? state
						: {
								...state,
								workspace: {
									...state.workspace,
									boxSlots: current.state.workspace.boxSlots
								}
							}
			};
		}
		savePaneWorkspaces = nextPaneWorkspaces;

		await Promise.all(
			panes.map(async (pane) => {
				const requestedBox = pane.id === activePaneId ? navigation.activeBox : pane.activeBox;
				cancelPaneBoxLoad(pane.id);
				const needsLoad = requestedBox !== publishedBox;
				const request = beginPaneWorkspaceRequest(pane.id, needsLoad);
				if (requestedBox === publishedBox) {
					installPaneWorkspace(pane.id, state.file.id, publishedBox, state, request);
					return;
				}

				try {
					const boxSlots = await loadCachedBoxSlots(state, requestedBox);
					const paneState = {
						...state,
						workspace: {
							...state.workspace,
							boxSlots
						}
					};
					installPaneWorkspace(pane.id, state.file.id, requestedBox, paneState, request);
				} catch (error) {
					const currentPane = workbenchPanes.find((candidate) => candidate.id === pane.id);
					const currentRequestedBox =
						currentPane?.id === activePaneId ? navigation.activeBox : currentPane?.activeBox;
					if (
						paneWorkspaceRequests[pane.id] === request &&
						currentPane?.source.type === 'save-file' &&
						currentPane.source.id === state.file.id &&
						currentRequestedBox === requestedBox
					) {
						const remaining = { ...savePaneWorkspaces };
						delete remaining[pane.id];
						savePaneWorkspaces = remaining;
						toastHost.error(getErrorMessage(error), { haptic: false });
						statusMessage = 'Could not refresh that Save File pane.';
					}
				} finally {
					finishPaneWorkspaceRequest(pane.id, request);
				}
			})
		);
	}

	async function restoreInitialState() {
		busy = true;
		workspaceLoadRequest += 1;
		importError = null;
		const legacyStorageRoute = page.url.searchParams.get('source') === 'pokemon-storage';

		try {
			const restoredPreferences = readVirtualViewPreferences(
				localStorage.getItem('pksx-virtual-view-v1')
			);
			await restorePokemonStorage();
			if (overflowCount === 0) leaveEmptyOverflow();
			const [availableSaveFiles, activeSaveFileId, restoredActiveSave] = await Promise.all([
				storage.listSaves(),
				storage.getActiveSaveFileId(),
				loadActiveWorkspaceFromSaves()
			]);
			saveFiles = availableSaveFiles;
			loadedSave = restoredActiveSave;
			if (restoredActiveSave) seedSavesSnapshotFromActiveWorkspace(saveFiles);

			const session = legacyStorageRoute
				? boxesSession.selectPrimary(pokemonStorageSource(), pokemonStorageBoxCount)
				: boxesSession.restore({
						saveFiles: saveFiles.map((saveFile) => ({
							type: 'save-file' as const,
							id: saveFile.id,
							label: getSaveDisplayName(saveFile),
							dirty: restoredActiveSave?.file.id === saveFile.id && restoredActiveSave.dirty
						})),
						activeSaveFileId,
						pokemonStorageBoxCount
					});
			workbenchPanes = session.panes;
			activePaneId = session.activePaneId;
			virtualPaneViews = session.virtualPaneViews;
			virtualPaneIds = session.virtualPaneIds;
			if (
				!session.virtualPaneIds.length &&
				!session.virtualPaneViews[session.panes[0].id] &&
				session.panes.length === 1 &&
				session.panes[0].source.type === 'pokemon-storage' &&
				['all-pokemon', 'unfiled', 'overflow', 'recently-deleted'].includes(
					localStorage.getItem('pksx-last-storage-location-v1') ?? 'all-pokemon'
				)
			) {
				const paneId = session.panes[0].id;
				virtualPaneIds = [paneId];
				updateVirtualView(paneId, {
					preferences: restoredPreferences,
					focusedId: virtualRecords(catalogManifest, restoredPreferences)[0]?.recordId ?? null
				});
			}

			const restoredPane =
				workbenchPanes.find((pane) => pane.id === activePaneId) ?? workbenchPanes[0];
			if (restoredPane) {
				navigation = setLocationFocus(
					selectActiveBox(
						createInitialNavigationState(Math.max(1, restoredPane.boxCount)),
						restoredPane.activeBox
					),
					restoredPane.focus
				);
			}

			await Promise.all(
				workbenchPanes.map(async (pane) => {
					if (pane.source.type !== 'save-file' || !pane.source.id) return;
					const request = beginPaneWorkspaceRequest(pane.id, true);
					try {
						const state =
							restoredActiveSave?.file.id === pane.source.id &&
							pane.activeBox === getCachedActiveWorkspaceBox()
								? restoredActiveSave
								: await loadWorkspaceStateForSaveFile(pane.source.id, pane.activeBox);
						if (state) {
							installPaneWorkspace(pane.id, pane.source.id, pane.activeBox, state, request);
						}
					} finally {
						finishPaneWorkspaceRequest(pane.id, request);
					}
				})
			);

			statusMessage = restoredPane ? `${restoredPane.source.label} loaded.` : 'Open Saves.';
		} catch (error) {
			importError = getErrorMessage(error);
			statusMessage = 'Could not restore Boxes.';
			toastHost.error(importError, { haptic: false });
		} finally {
			busy = false;
			initialStateReady = true;
		}

		if (legacyStorageRoute) {
			await goto(resolve('/boxes'), { replaceState: true, keepFocus: true, noScroll: true });
		}
		if (activeVirtualLocation) await focusActiveControl();
	}

	async function restorePokemonStorage() {
		await ensurePokemonStorageCatalog();
		await refreshCatalogView();
		workbenchPanes = workbenchPanes.map((pane) =>
			pane.source.type === 'pokemon-storage'
				? { ...pane, boxCount: pokemonStorage?.boxCount ?? placeholderBoxCount }
				: pane
		);
		if (activePane?.source.type === 'pokemon-storage') {
			const nextBox = Math.min(activePaneBox, Math.max(0, (pokemonStorage?.boxCount ?? 1) - 1));
			workbenchPanes = setPaneActiveBox(workbenchPanes, activePane.id, nextBox);
			navigation = selectActiveBox(
				createInitialNavigationState(pokemonStorage?.boxCount ?? placeholderBoxCount),
				nextBox
			);
		}
	}

	async function refreshCatalogView() {
		try {
			pokemonStorage = await catalogLegacyView(getPokemonStorageCatalog(), getPkhexEngine());
			catalogManifest = getPokemonStorageCatalog().current;
			catalogViewStale = false;
		} catch (error) {
			catalogViewStale = true;
			throw error;
		}
	}

	async function refreshCommittedCatalogView(): Promise<boolean> {
		catalogViewStale = true;
		try {
			await refreshCatalogView();
			return true;
		} catch {
			statusMessage = 'Pokemon Storage changed. Reload Boxes to refresh its Slots.';
			toastHost.error(statusMessage);
			return false;
		}
	}

	function catalogBoxId(index: number): string {
		if (catalogViewStale) throw new Error('Reload Boxes before changing Pokemon Storage Slots.');
		const box = getPokemonStorageCatalog().listBoxes()[index];
		if (!box) throw new Error('Storage Box is unavailable.');
		return box.id;
	}

	function catalogRecordAt(ref: SaveSlotRef): string | null {
		if (ref.zone !== 'box') return null;
		const boxId = catalogBoxId(ref.box);
		return (
			getPokemonStorageCatalog()
				.listResolvedPlacements()
				.find((item) => item.placement?.storageBoxId === boxId && item.placement.slot === ref.slot)
				?.recordId ?? null
		);
	}

	async function loadWorkspaceForSave(save: WorkspaceState, box: number, paneId = activePaneId) {
		cancelPaneBoxLoad(paneId);
		const request = (workspaceLoadRequest += 1);
		const paneRequest = beginPaneWorkspaceRequest(paneId, true);
		busy = true;
		importError = null;

		try {
			const workspace = await loadWorkspace(
				save.bytes,
				save.file.originalFileName ?? undefined,
				box
			);
			if (
				paneWorkspaceRequests[paneId] === paneRequest &&
				workbenchPanes.some(
					(pane) =>
						pane.id === paneId &&
						pane.source.type === 'save-file' &&
						pane.source.id === save.file.id &&
						pane.activeBox === box
				)
			) {
				const state = { ...save, workspace };
				installPaneWorkspace(paneId, save.file.id, box, state, paneRequest);
				if (
					request === workspaceLoadRequest &&
					activePaneId === paneId &&
					loadedSave?.file.id === save.file.id
				) {
					loadedSave = state;
					installActiveBoxProjection(state);
				}
			}
		} catch (error) {
			if (request === workspaceLoadRequest && paneWorkspaceRequests[paneId] === paneRequest) {
				importError = getErrorMessage(error);
				toastHost.error(importError, { haptic: false });
			}
		} finally {
			finishPaneWorkspaceRequest(paneId, paneRequest);
			if (request === workspaceLoadRequest) {
				busy = false;
			}
		}
	}

	async function refreshPaneWorkspace(paneId: string, box: number) {
		cancelPaneBoxLoad(paneId);
		const pane = workbenchPanes.find((candidate) => candidate.id === paneId);
		if (!pane || pane.source.type !== 'save-file' || !pane.source.id) {
			return;
		}
		const sourceId = pane.source.id;

		if (loadedSave && pane.source.id === loadedSave.file.id && pane.id === activePaneId) {
			await loadWorkspaceForSave(loadedSave, box, paneId);
			return;
		}
		const request = beginPaneWorkspaceRequest(paneId, true);
		try {
			const state = await loadWorkspaceStateForSaveFile(sourceId, box);
			if (!state) {
				return;
			}
			const currentPane = workbenchPanes.find((candidate) => candidate.id === paneId);
			if (
				paneWorkspaceRequests[paneId] !== request ||
				currentPane?.source.type !== 'save-file' ||
				currentPane.source.id !== sourceId ||
				currentPane.activeBox !== box
			) {
				return;
			}

			installPaneWorkspace(paneId, sourceId, box, state, request);
		} catch (error) {
			const currentPane = workbenchPanes.find((candidate) => candidate.id === paneId);
			if (
				paneWorkspaceRequests[paneId] === request &&
				currentPane?.source.type === 'save-file' &&
				currentPane.source.id === sourceId &&
				currentPane.activeBox === box
			) {
				toastHost.error(getErrorMessage(error), { haptic: false });
				statusMessage = 'Could not load that Save File pane.';
			}
		} finally {
			finishPaneWorkspaceRequest(paneId, request);
		}
	}

	function beginPaneWorkspaceRequest(paneId: string, loading: boolean) {
		const request = (paneWorkspaceRequests[paneId] ?? 0) + 1;
		paneWorkspaceRequests[paneId] = request;
		if (loading) {
			paneWorkspaceLoadingRequests = { ...paneWorkspaceLoadingRequests, [paneId]: request };
		} else if (paneWorkspaceLoadingRequests[paneId] !== undefined) {
			const remainingRequests = { ...paneWorkspaceLoadingRequests };
			delete remainingRequests[paneId];
			paneWorkspaceLoadingRequests = remainingRequests;
		}
		return request;
	}

	function finishPaneWorkspaceRequest(paneId: string, request: number) {
		if (paneWorkspaceLoadingRequests[paneId] !== request) return;
		const remaining = { ...paneWorkspaceLoadingRequests };
		delete remaining[paneId];
		paneWorkspaceLoadingRequests = remaining;
	}

	function queuePaneBoxLoad(paneId: string, box: number) {
		const pane = workbenchPanes.find((candidate) => candidate.id === paneId);
		const state = paneWorkspaceSnapshot(pane);
		if (!pane || pane.source.type !== 'save-file' || !pane.source.id || !state) return;

		const request = beginPaneWorkspaceRequest(paneId, false);
		const queue = (paneBoxLoadQueues[paneId] ??= {
			paneId,
			generation: 0,
			running: false,
			pending: null
		});
		queue.pending = {
			paneId,
			sourceId: pane.source.id,
			box,
			state,
			request
		};
		setPaneBoxLoadPending(paneId, true);
		if (!queue.running) void drainPaneBoxLoads(queue);
	}

	async function drainPaneBoxLoads(queue: PaneBoxLoadQueue) {
		queue.running = true;
		const generation = queue.generation;
		try {
			while (!destroyed && queue.generation === generation && queue.pending) {
				const target = queue.pending;
				queue.pending = null;
				await loadPaneBox(target);
			}
		} finally {
			queue.running = false;
			if (queue.pending && !destroyed) void drainPaneBoxLoads(queue);
			else setPaneBoxLoadPending(queue.paneId, false);
		}
	}

	function setPaneBoxLoadPending(paneId: string | null, pending: boolean) {
		if (!paneId) return;
		document
			.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(paneId)}"]`)
			?.toggleAttribute('data-box-load-pending', pending);
	}

	async function loadPaneBox(target: PendingPaneBoxLoad) {
		if (!engine) return;
		try {
			const boxSlots = await loadCachedBoxSlots(target.state, target.box);

			const pane = workbenchPanes.find((candidate) => candidate.id === target.paneId);
			const current = paneWorkspaceSnapshot(pane);
			const targetBox = pane?.id === activePaneId ? navigation.activeBox : pane?.activeBox;
			if (
				paneWorkspaceRequests[target.paneId] !== target.request ||
				pane?.source.type !== 'save-file' ||
				pane.source.id !== target.sourceId ||
				targetBox !== target.box ||
				!current ||
				!bytesEqual(current.bytes, target.state.bytes)
			) {
				showPassedPaneBox(target, pane, current, boxSlots);
				return;
			}

			const state = {
				...current,
				workspace: { ...current.workspace, boxSlots }
			};
			installPaneWorkspace(target.paneId, target.sourceId, target.box, state, target.request);
			if (
				activePaneId === target.paneId &&
				loadedSave?.file.id === target.sourceId &&
				bytesEqual(loadedSave.bytes, state.bytes)
			) {
				installActiveBoxProjection(state);
			}
		} catch (error) {
			if (paneWorkspaceRequests[target.paneId] === target.request) {
				toastHost.error(getErrorMessage(error), { haptic: false });
				statusMessage = 'Could not load that Box.';
			}
		} finally {
			finishPaneWorkspaceRequest(target.paneId, target.request);
		}
	}

	// A held key can outrun slow Box loads. Show each finished load that is newer than the shown
	// Box so the pane keeps moving; the target Box and the latest-only queue do not change.
	function showPassedPaneBox(
		target: PendingPaneBoxLoad,
		pane: BoxPaneState | undefined,
		current: WorkspaceState | null,
		boxSlots: BoxSlotSummary[]
	) {
		if (
			pane?.id !== activePaneId ||
			pane.source.type !== 'save-file' ||
			pane.source.id !== target.sourceId ||
			navigation.locationFocus.zone !== 'box' ||
			!current ||
			!bytesEqual(current.bytes, target.state.bytes) ||
			target.request <= (paneShownRequests[pane.id] ?? 0)
		) {
			return;
		}
		paneShownRequests[pane.id] = target.request;
		const state = { ...current, workspace: { ...current.workspace, boxSlots } };
		savePaneWorkspaces = { ...savePaneWorkspaces, [pane.id]: { state, loadedBox: target.box } };
		cacheBoxSlots(state, target.box);
		workbenchPanes = setPaneActiveBox(workbenchPanes, pane.id, target.box);
	}

	function loadCachedBoxSlots(state: WorkspaceState, box: number) {
		let loads = boxSlotLoads.get(state.bytes);
		if (!loads) {
			loads = {};
			boxSlotLoads.set(state.bytes, loads);
		}
		const cached = loads[box];
		if (cached) return cached;
		if (!engine) return Promise.reject(new Error('Pokemon data is still loading. Try again.'));

		const load = engine
			.listBoxSlots(state.bytes, state.file.originalFileName ?? undefined, box)
			.then((result) => {
				if (!result.ok) throw result.error;
				return result.value;
			})
			.catch((error) => {
				if (loads) delete loads[box];
				throw error;
			});
		loads[box] = load;
		return load;
	}

	function primeBoxSlots(state: WorkspaceState, box: number, step = 1) {
		cacheBoxSlots(state, box);
		const count = state.workspace.summary.boxCount;
		if (count < 2) return;
		void loadCachedBoxSlots(state, (box + step + count) % count).catch(() => {});
	}

	function cacheBoxSlots(state: WorkspaceState, box: number) {
		let loads = boxSlotLoads.get(state.bytes);
		if (!loads) {
			loads = {};
			boxSlotLoads.set(state.bytes, loads);
		}
		loads[box] ??= Promise.resolve(state.workspace.boxSlots);
	}

	function loadCachedSlotEditData(state: WorkspaceState, source: SaveSlotRef) {
		let cachedState = slotEditDataLoads[state.file.id];
		if (!cachedState || !bytesEqual(cachedState.bytes, state.bytes)) {
			cachedState = { bytes: state.bytes, loads: {} };
			slotEditDataLoads[state.file.id] = cachedState;
		}
		const loads = cachedState.loads;
		const key =
			source.zone === 'box'
				? `${source.zone}:${source.box}:${source.slot}`
				: `${source.zone}:${source.slot}`;
		const cached = loads[key];
		if (cached) return cached;
		if (!engine) return Promise.reject(new Error('Pokemon data is still loading. Try again.'));

		const load = engine
			.loadSlotEditData(state.bytes, state.file.originalFileName ?? undefined, source)
			.then((result) => {
				if (!result.ok && loads) delete loads[key];
				return result;
			})
			.catch((error) => {
				if (loads) delete loads[key];
				throw error;
			});
		loads[key] = load;
		return load;
	}

	function primeFocusedSlotEditData(pane: BoxPaneState, source: SaveSlotRef, slot: SlotView) {
		if (slot.kind !== 'pokemon') return;
		const state = saveWorkspaceForPane(pane)?.state;
		if (state) void loadCachedSlotEditData(state, source).catch(() => {});
	}

	function cancelPaneBoxLoad(paneId: string) {
		const queue = paneBoxLoadQueues[paneId];
		if (!queue) return;
		queue.generation += 1;
		queue.pending = null;
		setPaneBoxLoadPending(paneId, false);
	}

	function paneWorkspaceSnapshot(pane: BoxPaneState | undefined) {
		if (!pane || pane.source.type !== 'save-file') return null;
		const cached = savePaneWorkspaces[pane.id]?.state;
		if (cached?.file.id === pane.source.id) return cached;
		return loadedSave?.file.id === pane.source.id ? loadedSave : null;
	}

	function installPaneWorkspace(
		paneId: string,
		sourceId: string,
		box: number,
		state: WorkspaceState,
		request: number
	) {
		const pane = workbenchPanes.find((candidate) => candidate.id === paneId);
		const targetBox = pane?.id === activePaneId ? navigation.activeBox : pane?.activeBox;
		if (
			destroyed ||
			paneWorkspaceRequests[paneId] !== request ||
			pane?.source.type !== 'save-file' ||
			pane.source.id !== sourceId ||
			targetBox !== box
		) {
			return false;
		}

		paneShownRequests[paneId] = request;
		const boxCount = Math.max(1, state.workspace.summary.boxCount);
		const activeBox = Math.min(box, boxCount - 1);
		const previousBox = savePaneWorkspaces[paneId]?.loadedBox;
		const step = previousBox === (activeBox + 1) % boxCount ? -1 : 1;
		savePaneWorkspaces = {
			...savePaneWorkspaces,
			[paneId]: { state, loadedBox: activeBox }
		};
		cacheBoxSlots(state, activeBox);
		setTimeout(() => {
			const current = savePaneWorkspaces[paneId];
			if (current?.state.bytes === state.bytes && current.loadedBox === activeBox) {
				primeBoxSlots(state, activeBox, step);
			}
		}, 300);
		const label = getSaveDisplayName(state.file);
		if (
			pane.activeBox !== activeBox ||
			pane.boxCount !== boxCount ||
			pane.source.label !== label ||
			pane.source.dirty !== state.dirty
		) {
			workbenchPanes = workbenchPanes.map((candidate) =>
				candidate.id === paneId && candidate.source.type === 'save-file'
					? {
							...candidate,
							activeBox,
							boxCount,
							source: { ...candidate.source, label, dirty: state.dirty }
						}
					: candidate
			);
		}
		if (activePaneId === paneId) {
			navigation = { ...navigation, activeBox, boxCount };
		}
		if (activePaneId === paneId) queueMicrotask(() => paintSlotFocus(false));
		saveFileLegalityReportHost.validate();
		return true;
	}

	async function loadWorkspaceStateForSaveFile(
		saveFileId: string,
		box: number
	): Promise<WorkspaceState | null> {
		const [saveFile, persistedWorkspace] = await Promise.all([
			storage.getSave(saveFileId),
			storage.getWorkspace(saveFileId)
		]);
		const bytes = persistedWorkspace?.bytes ?? (await storage.getSaveBytes(saveFileId));

		if (!saveFile || !bytes) {
			return null;
		}

		const workspace = await loadWorkspace(bytes, saveFile.originalFileName ?? undefined, box);

		return persistedWorkspace
			? {
					file: saveFile,
					bytes,
					workspace,
					dirty: persistedWorkspace.dirty,
					automaticBackupCreated: persistedWorkspace.automaticBackupCreated,
					restoredFromBackup: null
				}
			: createCleanWorkspaceState({ file: saveFile, bytes, workspace });
	}

	async function loadWorkspace(bytes: Uint8Array, fileName: string | undefined, box: number) {
		if (!engine) {
			throw new Error('Pokemon data is still loading. Try again.');
		}

		const result = await engine.loadSaveWorkspace(bytes, fileName, box);

		if (!result.ok) {
			throw result.error;
		}

		return result.value;
	}

	async function persistWorkspace(state: WorkspaceState, expectedUpdatedAt?: string) {
		await storage.putWorkspace({
			saveFileId: state.file.id,
			bytes: state.bytes,
			dirty: state.dirty,
			automaticBackupCreated: state.automaticBackupCreated,
			...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {})
		});
	}

	type PendingImport = {
		fileName: string;
		bytes: Uint8Array;
		workspace: SaveWorkspace;
		matches: SaveImportMatchChoice[];
		confirmDirtyId: string | null;
	};
	let pendingImport = $state<PendingImport | null>(null);

	async function importSaveFile(file: File) {
		const request = (workspaceLoadRequest += 1);
		busy = true;
		importError = null;

		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const workspace = await loadWorkspace(bytes, file.name, 0);
			const matches = engine
				? await findSaveImportMatches({ storage, engine, bytes, summary: workspace.summary })
				: [];
			if (matches.length > 0) {
				if (request !== workspaceLoadRequest) return;
				const choices = await Promise.all(
					matches.map(async (match) =>
						saveImportMatchChoice(
							match,
							loadedSave?.file.id === match.saveFile.id
								? loadedSave.dirty
								: (await storage.getWorkspace(match.saveFile.id))?.dirty === true
						)
					)
				);
				pendingImport = {
					fileName: file.name,
					bytes,
					workspace,
					matches: choices,
					confirmDirtyId: null
				};
				summonedWorkflow.open('save-import-match', controlLauncher('quick-save-import'));
				return;
			}
			const saveFile = await storage.importSave({ bytes, originalFileName: file.name });
			await finishImport(
				request,
				saveFile,
				bytes,
				workspace,
				`${file.name} imported and made active.`
			);
		} catch (error) {
			importFailed(request, error);
		} finally {
			if (request === workspaceLoadRequest) {
				busy = false;
			}
		}
	}

	async function finishImport(
		request: number,
		saveFile: StoredSaveFile,
		bytes: Uint8Array,
		workspace: SaveWorkspace,
		message: string
	) {
		await storage.clearWorkspace(saveFile.id);

		if (request === workspaceLoadRequest) {
			loadedSave = createCleanWorkspaceState({ file: saveFile, bytes, workspace });
			saveFiles = await storage.listSaves();
			publishActiveWorkspace(loadedSave);
			seedSavesSnapshotFromActiveWorkspace(saveFiles);
			installActiveSavePane(loadedSave, 0);
			statusMessage = message;
			queueMicrotask(() => {
				if (
					!destroyed &&
					request === workspaceLoadRequest &&
					loadedSave?.file.id === saveFile.id &&
					activePaneId === primaryPaneId &&
					navigation.focus.zone === 'box' &&
					navigation.focus.slot === 0
				) {
					void focusActiveControl();
				}
			});
		}
	}

	function importFailed(request: number, error: unknown) {
		if (request === workspaceLoadRequest) {
			importError = getErrorMessage(error);
			statusMessage = 'Import failed. Current active Save File was not changed.';
			toastHost.error(importError);
		}
	}

	function closeImportMatch() {
		pendingImport = null;
		dismissActiveWorkflow();
	}

	async function runImportMatch(replaceId: string | null) {
		const pending = pendingImport;
		if (!pending || busy) return;
		const match = pending.matches.find((candidate) => candidate.id === replaceId);
		if (match?.dirty && pending.confirmDirtyId !== match.id) {
			pending.confirmDirtyId = match.id;
			return;
		}
		const request = (workspaceLoadRequest += 1);
		busy = true;
		try {
			let saveFile: StoredSaveFile;
			let message: string;
			if (match) {
				const current = await storage.getSave(match.id);
				if (!current) throw new Error('The selected Save File is no longer available.');
				saveFile = await getSaveFileEditCoordinator().replaceImport(current, {
					bytes: pending.bytes,
					originalFileName: pending.fileName,
					allowDirty: pending.confirmDirtyId === match.id
				});
				saveFile = await storage.setActiveSaveFileId(saveFile.id);
				// The primary pane reopens the replaced Save File; another pane would keep its old bytes.
				for (const pane of workbenchPanes.slice(1))
					if (pane.source.type === 'save-file' && pane.source.id === saveFile.id)
						await closePane(pane.id);
				message = `${match.name} replaced with ${pending.fileName}.${match.hidden ? ' It stays hidden.' : ''}`;
			} else {
				saveFile = await storage.importSave({
					bytes: pending.bytes,
					originalFileName: pending.fileName
				});
				message = `${pending.fileName} imported and made active.`;
			}
			closeImportMatch();
			await finishImport(request, saveFile, pending.bytes, pending.workspace, message);
		} catch (error) {
			if (match && getErrorMessage(error) === confirmReplaceDirty) {
				pending.confirmDirtyId = match.id;
				match.dirty = true;
				return;
			}
			closeImportMatch();
			importFailed(request, error);
		} finally {
			if (request === workspaceLoadRequest) busy = false;
		}
	}

	function downloadBytes(bytes: Uint8Array, fileName: string) {
		const downloadBytes = new Uint8Array(bytes.byteLength);
		downloadBytes.set(bytes);
		const url = URL.createObjectURL(
			new Blob([downloadBytes.buffer], { type: 'application/octet-stream' })
		);
		const link = document.createElement('a');
		link.href = url;
		link.download = fileName;
		document.body.append(link);
		link.click();
		link.remove();
		URL.revokeObjectURL(url);
	}

	function createExportFileName(fileName: string | null) {
		if (!fileName) {
			return 'pksx-export.sav';
		}

		const lastDot = fileName.lastIndexOf('.');
		if (lastDot <= 0) {
			return `${fileName}.pksx`;
		}

		return `${fileName.slice(0, lastDot)}.pksx${fileName.slice(lastDot)}`;
	}

	function slotViewForRefFromWorkspace(
		workspace: WorkspaceState['workspace'],
		ref: SaveSlotRef
	): SlotView | null {
		if (ref.zone === 'party') {
			const slot = workspace.partySlots.find((candidate) => candidate.slot === ref.slot);
			return slot ? createSlotView(slot) : null;
		}

		const slot = workspace.boxSlots.find(
			(candidate) => candidate.box === ref.box && candidate.slot === ref.slot
		);
		return slot ? createSlotView(slot) : null;
	}

	function spriteUrlFor(slot: SlotView): string | null {
		const path = resolvePokemonSpritePath(slot.spriteIdentity);
		return path ? asset(path) : null;
	}

	function getErrorMessage(error: unknown) {
		if (isEngineError(error)) {
			return error.message;
		}

		if (error instanceof Error && error.message.length > 0) {
			return error.message;
		}

		return 'PKSX could not complete the operation.';
	}

	function isEngineError(error: unknown): error is EngineError {
		return (
			typeof error === 'object' &&
			error !== null &&
			'code' in error &&
			'message' in error &&
			typeof error.message === 'string'
		);
	}
</script>

<svelte:window
	onkeydown={handleAppKeydown}
	onkeyup={(event) => {
		if (event.key === 'Shift') rangeAnchor = null;
	}}
	onblur={() => {
		rangeAnchor = null;
		boxDrag = null;
	}}
	onpointermove={moveBoxDrag}
	onpointerup={endBoxDrag}
	onpointercancel={() => {
		boxDrag = null;
	}}
	onclickcapture={consumeDragClick}
/>

<div class="status-announcer" role="status" aria-live="polite">{statusMessage}</div>
<input
	id="quick-save-import"
	data-pksx-control-category="composition"
	class="source-picker-import"
	type="file"
	accept=".sav,.dat,.bin,application/octet-stream"
	aria-label="Quick save import"
	disabled={busy}
	onchange={(event) => {
		const input = event.currentTarget;
		const file = input.files?.[0];
		input.value = '';
		if (file) void importSaveFile(file);
	}}
/>

<section
	class="boxes-route pksx-density-container"
	aria-label="Boxes workspace"
	data-destination-root="boxes"
	data-initial-state={initialStateReady ? 'ready' : 'loading'}
	data-active-save-file-id={loadedSave?.file.id ?? ''}
	inert={destinationInputSuspended}
>
	<section
		class={[
			'storage-workspace pksx-density',
			{ 'two-pane': workbenchPanes.length === 2 && !singlePaneSelection }
		]}
		aria-label="Party and box storage"
	>
		<div
			class={[
				'box-pane-strip',
				{
					'single-pane': workbenchPanes.length === 1 || singlePaneSelection,
					'many-panes': workbenchPanes.length >= 3
				}
			]}
		>
			{#each singlePaneSelection ? workbenchPanes.filter((pane) => pane.id === activePaneId) : workbenchPanes as pane (pane.id)}
				{@const paneActive = pane.id === activePaneId}
				{@const paneBusy =
					(busy && paneActive) || paneWorkspaceLoadingRequests[pane.id] !== undefined}
				{@const paneControlCount = paneControlCountFor()}
				{@const paneBox = pane.activeBox}
				{@const paneGridBox = savePaneWorkspaces[pane.id]?.loadedBox ?? paneBox}
				{@const paneParty = pane.focus.zone === 'party' && paneHasParty(pane)}
				{@const paneVirtual =
					pane.source.type === 'pokemon-storage' && virtualPaneIds.includes(pane.id)}
				{@const panePreferences = virtualViewFor(pane.id).preferences}
				{@const paneSlotsActionable = paneSlotActionsReady(pane)}
				{@const paneSlots = paneParty ? panePartySlots(pane) : paneBoxSlots(pane, paneGridBox)}
				{@const paneColumns = paneParty ? PARTY_COLUMNS : BOX_COLUMNS}
				{@const paneRows = paneParty ? PARTY_ROWS : BOX_ROWS}
				<section
					class={['box-pane', paneActive && 'active-pane']}
					data-pane-id={pane.id}
					data-source-id={pane.source.id}
					data-location={paneVirtual
						? panePreferences.location
						: paneParty
							? 'party'
							: `box-${paneBox}`}
					aria-label={`${pane.source.label}, ${paneVirtual ? (panePreferences.location === 'unfiled' ? 'Unfiled' : panePreferences.location === 'overflow' ? 'Overflow' : panePreferences.location === 'recently-deleted' ? 'Recently Deleted' : 'All Pokemon') : paneParty ? 'Party' : boxNameFor(paneBox, pane)}`}
					aria-busy={paneBusy ? 'true' : undefined}
				>
					<div class="pane-header">
						<div class="pane-source-row">
							<button
								id={collectionControlId(pane.id)}
								data-pane-control-index="0"
								type="button"
								class="source-chip"
								aria-label={`Open Box Menu for ${pane.source.label}`}
								aria-disabled={pendingSlotOperation || virtualCarry ? 'true' : undefined}
								tabindex={pendingSlotOperation || virtualCarry ? -1 : undefined}
								onpointerdown={(event) => {
									if (pendingSlotOperation || virtualCarry) event.preventDefault();
								}}
								onfocus={() => {
									if (pendingSlotOperation || virtualCarry) {
										queueMicrotask(focusActiveControl);
										return;
									}
									focusPaneHeaderControl(pane, 0, paneControlCount);
								}}
								onclick={() => {
									if (pendingSlotOperation || virtualCarry) return;
									activePaneId = pane.id;
									openBoxMenu(pane);
								}}
							>
								<strong>{pane.source.label}</strong>
								<em>▾</em>
							</button>
							<DelayedSpinner active={paneBusy} label={`Loading ${pane.source.label}`} />
							{#if virtualCarry && paneActive}
								<button
									type="button"
									class="pane-close"
									data-pksx-control-category="small"
									aria-label="Cancel Carry"
									data-cancel-virtual-carry
									disabled={busy}
									onclick={cancelVirtualCarry}>×</button
								>
							{/if}
							{#if workbenchPanes.length > 1}
								<button
									id={`close-pane-${pane.id}`}
									data-pane-control-index="2"
									data-pksx-control-category="small"
									type="button"
									class="pane-close"
									aria-label={`Close ${pane.source.label} pane`}
									aria-disabled={pendingSlotOperation || virtualCarry ? 'true' : undefined}
									tabindex={pendingSlotOperation || virtualCarry ? -1 : undefined}
									onpointerdown={(event) => {
										if (pendingSlotOperation || virtualCarry) event.preventDefault();
									}}
									onfocus={() => {
										if (pendingSlotOperation || virtualCarry) {
											queueMicrotask(focusActiveControl);
											return;
										}
										focusPaneHeaderControl(pane, 2, paneControlCount);
									}}
									onclick={() => {
										if (pendingSlotOperation || virtualCarry) return;
										void closePane(pane.id);
									}}
								>
									×
								</button>
							{/if}
						</div>
						<div class="location-header">
							<BoxSourceControls
								source={{
									key: pane.source.type,
									label: pane.source.label,
									activeBoxLabel: paneVirtual
										? panePreferences.location === 'unfiled'
											? 'Unfiled'
											: panePreferences.location === 'overflow'
												? 'Overflow'
												: panePreferences.location === 'recently-deleted'
													? 'Recently Deleted'
													: 'All Pokemon'
										: paneParty
											? 'Party'
											: boxNameFor(paneBox, pane),
									activeBoxNumber: paneBox + 1,
									boxCount:
										pane.source.type === 'pokemon-storage' ? pokemonStorageBoxCount : pane.boxCount,
									occupied: paneVirtual
										? virtualRecordsFor(pane.id).length
										: paneSlots.filter((slot) => slot.kind === 'pokemon').length,
									capacity: paneParty ? PARTY_SLOT_COUNT : BOX_SLOT_COUNT,
									location: paneVirtual ? 'virtual' : paneParty ? 'party' : 'box'
								}}
								pickerId={locationControlId(pane.id)}
								pickerControlIndex={1}
								pickerDisabled={(pendingSlotOperation !== null || virtualCarry !== null) &&
									!paneActive}
								pickerPointerOnly={pendingSlotOperation !== null || virtualCarry !== null}
								onPreviousBox={() =>
									paneVirtual ? openBoxPicker(pane) : changePaneLocation(pane, 'previousBox')}
								onNextBox={() =>
									paneVirtual ? openBoxPicker(pane) : changePaneLocation(pane, 'nextBox')}
								onFocusPicker={() => {
									if (pendingSlotOperation || virtualCarry) return;
									focusPaneHeaderControl(pane, 1, paneControlCount);
								}}
								onOpenPicker={() => openBoxPicker(pane)}
							/>
						</div>
					</div>
					{#if paneVirtual}
						{#if virtualViewFor(pane.id).preferences.location === 'recently-deleted'}
							<RecentlyDeletedGrid
								paneId={pane.id}
								records={virtualRecordsFor(pane.id)}
								focusedId={paneActive ? virtualViewFor(pane.id).focusedId : null}
								{busy}
								onFocus={(id) => {
									activatePane(pane, false);
									focusVirtualRecord(id);
								}}
								onOpen={(id) => {
									activatePane(pane, false);
									openDeletedMenu(id);
								}}
								onEmpty={() => {
									activatePane(pane, false);
									requestEmptyRecentlyDeleted();
								}}
								onColumns={(columns) => updateVirtualView(pane.id, { columns })}
							/>
						{:else}
							<VirtualPokemonGrid
								paneId={pane.id}
								records={virtualRecordsFor(pane.id)}
								allRecords={catalogManifest?.records ?? []}
								preferences={virtualViewFor(pane.id).preferences}
								focusedId={paneActive ? virtualViewFor(pane.id).focusedId : null}
								{busy}
								onPreferences={(preferences) => {
									activatePane(pane, false);
									setVirtualPreferences(preferences);
								}}
								onFocus={(id) => {
									activatePane(pane, false);
									focusVirtualRecord(id);
								}}
								onMoveToUnfiled={(id) => {
									activatePane(pane, false);
									void moveToUnfiled(id);
								}}
								onCarry={(id, mode) => {
									activatePane(pane, false);
									beginVirtualCarry(id, mode);
								}}
								onColumns={(columns) => {
									const restoreRecord =
										paneActive &&
										virtualFocusedId &&
										document.activeElement?.id ===
											virtualRecordControlId(activePaneId, virtualFocusedId)
											? virtualFocusedId
											: null;
									updateVirtualView(pane.id, { columns });
									if (restoreRecord)
										void tick().then(() => {
											if (
												pane.id === activePaneId &&
												(document.activeElement === document.body ||
													document.activeElement?.id ===
														virtualRecordControlId(activePaneId, restoreRecord))
											)
												focusVirtualRecord(restoreRecord, true);
										});
								}}
							/>
						{/if}
					{:else}
						<div
							id={paneActive ? 'box-grid' : `box-grid-${pane.id}`}
							class={['location-grid', paneParty && 'party-grid']}
							onpointerdown={(event) => beginBoxDrag(event, pane, paneParty)}
							oncontextmenu={(event) => {
								if (
									selection?.slots.length &&
									selection.source.id === pane.source.id &&
									selection.source.type === pane.source.type
								) {
									event.preventDefault();
									openSelectionActions();
								}
							}}
							ondragstart={(event) => event.preventDefault()}
							role="grid"
							tabindex={paneActive ? 0 : -1}
							aria-label={`${pane.source.label} ${paneParty ? 'Party' : boxNameFor(paneBox, pane)}`}
							aria-activedescendant={paneActive && isSlotFocus(navigation.focus)
								? activeFocusId
								: undefined}
							aria-rowcount={paneRows}
							aria-colcount={paneColumns}
							{@attach observeSlotDensity}
							onfocus={() => {
								activatePane(pane);
								queueMicrotask(() => paintSlotFocus(false));
							}}
							onfocusin={() => {
								if (!pendingSlotOperation && !virtualCarry && pane.id !== activePaneId)
									activatePane(pane);
							}}
						>
							{#each Array.from(Array(paneRows).keys()) as row (row)}
								<div class="slot-row" role="row">
									{#each paneSlots.slice(row * paneColumns, (row + 1) * paneColumns) as slot (slot.slot)}
										{@const position = paneParty
											? getPartySlotPosition(slot.slot)
											: getBoxSlotPosition(slot.slot)}
										{@const slotRef = paneParty
											? { zone: 'party' as const, slot: slot.slot }
											: { zone: 'box' as const, box: paneGridBox, slot: slot.slot }}
										<div class="slot-cell">
											<StorageSlot
												id={paneActive
													? paneParty
														? `party-slot-${slot.slot}`
														: `box-${paneGridBox}-slot-${slot.slot}`
													: `${pane.id}-${paneParty ? 'party' : `box-${paneGridBox}`}-slot-${slot.slot}`}
												{slot}
												selected={!!selection &&
													selection.source.id === pane.source.id &&
													selection.source.type === pane.source.type &&
													!paneParty &&
													selection.slots.some(
														(item) => item.box === paneGridBox && item.slot === slot.slot
													)}
												disabled={!paneSlotsActionable}
												zone={slotRef.zone}
												dualType={slotHasDualType(slot, paneParty ? -1 : paneGridBox)}
												style={slotStyle(slot, paneParty ? -1 : paneGridBox)}
												rowIndex={position.row + 1}
												colIndex={position.column + 1}
												spriteUrl={spriteUrlFor(slot)}
												carried={paneActive &&
												activeSlotFocus?.zone === slotRef.zone &&
												activeSlotFocus.slot === slot.slot
													? carriedAtFocus
													: null}
												destinationState={pendingSlotOperation
													? destinationStateFor(slotRef, slot, pane)
													: virtualCarry
														? virtualDestinationState(slotRef, slot, pane)
														: null}
												onFocusSlot={() => {
													if (applyingSlotDomFocus) return;
													if (slotDomFocusTimer) clearTimeout(slotDomFocusTimer);
													slotDomFocusTimer = null;
													const focus = paneParty
														? focusPartySlot(slot.slot)
														: focusBoxSlot(slot.slot);
													if (
														pane.id !== activePaneId ||
														navigation.activeBox !== pane.activeBox ||
														navigation.locationFocus.zone !== focus.zone ||
														navigation.locationFocus.slot !== focus.slot
													) {
														slotNavigationRevision += 1;
													}
													if (pane.id !== activePaneId) {
														preserveActivePaneNavigation();
														if (
															pane.source.type === 'pokemon-storage' &&
															!virtualPaneIds.includes(pane.id)
														)
															rememberPhysicalStorageBox(pane.activeBox);
													}
													activePaneId = pane.id;
													navigation = {
														...navigation,
														activeBox: pane.activeBox,
														boxCount: Math.max(1, pane.boxCount),
														focus,
														locationFocus: focus
													};
													workbenchPanes = setPaneFocus(workbenchPanes, pane.id, focus);
													lastDomFocusedSaveSlot = {
														pane,
														ref: slotRef,
														slot,
														at: performance.now(),
														navigationRevision: slotNavigationRevision
													};
													primeFocusedSlotEditData(pane, slotRef, slot);
												}}
												onChooseSlot={selection
													? () => toggleSelectedSlot(slotRef, pane)
													: virtualCarry
														? () => {
																activatePane(pane);
																void completeVirtualCarry(slotRef, pane);
															}
														: pendingSlotOperation
															? () => {
																	activatePane(pane);
																	void completePendingSlotOperation(slotRef, pane);
																}
															: undefined}
												onOpenMenu={!selection && !pendingSlotOperation && !virtualCarry
													? () => {
															activatePane(pane);
															if (paneParty) focusParty(slot.slot);
															else focusBox(slot.slot);
															openSlotMenu(slotRef, pane);
														}
													: undefined}
											/>
										</div>
									{/each}
								</div>
							{/each}
							{#if selection && rangeAnchor && !activeSummonedWorkflow && !paneParty && rangeAnchor.paneId === pane.id && rangeAnchor.box === paneGridBox}
								<div
									class="selection-range-box"
									aria-hidden="true"
									style:grid-column={`${Math.min(rangeAnchor.slot % BOX_COLUMNS, rangeAnchor.end % BOX_COLUMNS) + 1} / ${Math.max(rangeAnchor.slot % BOX_COLUMNS, rangeAnchor.end % BOX_COLUMNS) + 2}`}
									style:grid-row={`${Math.min(Math.floor(rangeAnchor.slot / BOX_COLUMNS), Math.floor(rangeAnchor.end / BOX_COLUMNS)) + 1} / ${Math.max(Math.floor(rangeAnchor.slot / BOX_COLUMNS), Math.floor(rangeAnchor.end / BOX_COLUMNS)) + 2}`}
								></div>
							{/if}
						</div>
					{/if}
				</section>
			{/each}
		</div>

		<div class="shared-detail" aria-label="Shared Slot summary">
			{#if selection}{@render selectionControls()}{:else}
				{#if workbenchPanes.length === 2}
					<div class="transfer-controls" aria-label="Transfer controls">
						<button
							type="button"
							tabindex="-1"
							disabled={activeVirtualLocation === 'recently-deleted' ||
								(activeVirtualLocation
									? !virtualFocusedRecord
									: focusedSlot.kind !== 'pokemon' ||
										!paneSlotActionsReady(activePane, activeSlotFocus)) ||
								pendingSlotOperation !== null ||
								virtualCarry !== null}
							onpointerdown={(event) =>
								activeVirtualLocation ? event.preventDefault() : captureTransferSource(event)}
							onclick={() =>
								virtualFocusedRecord
									? beginVirtualCarry(virtualFocusedRecord.recordId, 'move')
									: beginPendingSlotOperation('move')}>Move</button
						>
						<button
							type="button"
							tabindex="-1"
							disabled={activeVirtualLocation === 'recently-deleted' ||
								(activeVirtualLocation
									? !virtualFocusedRecord
									: focusedSlot.kind !== 'pokemon' ||
										!paneSlotActionsReady(activePane, activeSlotFocus)) ||
								pendingSlotOperation !== null ||
								virtualCarry !== null}
							onpointerdown={(event) =>
								activeVirtualLocation ? event.preventDefault() : captureTransferSource(event)}
							onclick={() =>
								virtualFocusedRecord
									? beginVirtualCarry(virtualFocusedRecord.recordId, 'copy')
									: beginPendingSlotOperation('copy')}
							>{activePane?.source.type === 'pokemon-storage' ? 'Duplicate' : 'Copy'}</button
						>
					</div>
				{/if}
				<DetailRail
					focusedSlot={sharedFocusedSlot}
					focusZone={activeVirtualLocation ? null : (activeSlotFocus?.zone ?? null)}
					focusSlot={activeVirtualLocation ? null : (activeSlotFocus?.slot ?? null)}
					slotHueStyle={slotStyle(sharedFocusedSlot, activePaneBox)}
					spriteUrl={spriteUrlFor(sharedFocusedSlot)}
					{saveSummary}
					activeBoxName={boxNameFor(
						summonedSlotBox ?? focusedSlotPane?.activeBox ?? activePaneBox,
						focusedSlotPane
					)}
					positionLabel={activeVirtualLocation
						? activeVirtualLocation === 'unfiled'
							? 'Unfiled'
							: 'All Pokemon'
						: carryState || virtualCarry
							? `${activeSlotPositionLabel} · ${(carryState?.mode ?? virtualCarry?.mode) === 'move' ? 'Drop' : 'Copy'} target`
							: activeSlotPositionLabel}
				/>
			{/if}
		</div>
	</section>
</section>

{#snippet selectionControls()}
	{#if selection}
		<div
			data-selection-controls
			class="selection-controls"
			role="group"
			aria-label="Selection actions"
		>
			<strong aria-live="polite">{selection.slots.length} selected</strong>
			{#if selection.source.type === 'save-file'}
				<button
					id="selection-actions"
					type="button"
					disabled={!selection.slots.length}
					onclick={openSelectionActions}>Actions</button
				>
			{/if}
			<button
				type="button"
				onclick={() => {
					if (selection) selection.slots = [];
					rangeAnchor = null;
				}}>Clear selection</button
			>
			<button type="button" onclick={selectCurrentBox}>Select box</button>
			<button
				type="button"
				onclick={() => {
					selection = null;
					queueMicrotask(focusActiveControl);
				}}>Exit Select mode</button
			>
		</div>
	{/if}
{/snippet}

{#if boxDrag?.moved}<div
		class="selection-drag-box"
		aria-hidden="true"
		style:left={`${Math.min(boxDrag.startX, boxDrag.x)}px`}
		style:top={`${Math.min(boxDrag.startY, boxDrag.y)}px`}
		style:width={`${Math.abs(boxDrag.x - boxDrag.startX)}px`}
		style:--drag-height={`${Math.abs(boxDrag.y - boxDrag.startY)}px`}
	></div>{/if}

{#if activeSummonedWorkflow?.kind === 'selection-actions' && selection}
	<SlotActionMenu
		label="Selection actions"
		idPrefix="selection-action"
		location={`${selection.slots.length} selected Pokemon`}
		commands={storageTransferCommands}
		activeIndex={selectionMenuIndex}
		onFocusCommand={(index) => (selectionMenuIndex = index)}
		onSelectCommand={(command) => openStorageBatch(command === 'copy-to-storage' ? 'copy' : 'move')}
		onClose={dismissActiveWorkflow}
	/>
{/if}

{#if activeSummonedWorkflow?.kind === 'storage-batch'}
	{#key activeSummonedWorkflow}
		<StorageBatch
			mode={batchMode}
			boxes={storageBoxes}
			onPreview={previewSelectedStorageBatch}
			onApply={applySelectedStorageBatch}
			onClose={closeStorageBatch}
		/>
	{/key}
{/if}

{#if boxMenuOpen && boxMenuTarget}
	<BoxMenu
		collection={exportConfirmation
			? `Overwrite ${boxMenuLinkedFile?.originalFileName ?? 'save'}?`
			: boxMenuTarget.source.label}
		commands={boxMenuCommands}
		activeIndex={navigation.focus.zone === 'actions' ? navigation.focus.index : 0}
		onFocusCommand={focusBoxMenuCommand}
		onSelectCommand={selectBoxMenuCommand}
		onClose={closeBoxMenu}
	/>
{/if}

{#if slotMenuOpen && summonedSlotLauncher}
	<SlotActionMenu
		location={summonedSlotLauncher.focus.zone === 'party'
			? `Party slot ${summonedSlotLauncher.focus.slot + 1}`
			: `${summonedSlotPane?.source.label ?? 'Collection'}, Box ${(summonedSlotBox ?? 0) + 1}, slot ${summonedSlotLauncher.focus.slot + 1}`}
		commands={slotMenuCommands}
		activeIndex={navigation.focus.zone === 'actions' ? navigation.focus.index : 0}
		availabilityPending={slotMenuPokemonActionsLoading}
		pendingLabel={pokemonCreationBusyRequest !== null ? 'Opening Pokemon Editor' : null}
		onFocusCommand={focusActionCommand}
		onSelectCommand={selectSlotActionCommand}
		onClose={closeSlotMenu}
	/>
{/if}

{#if activeSummonedWorkflow?.kind === 'virtual-record-menu' && virtualMenuRecord}
	<SlotActionMenu
		location={`${activeVirtualLocation === 'unfiled' ? 'Unfiled' : 'All Pokemon'}, ${virtualMenuRecord.projection.nickname || virtualMenuRecord.projection.speciesName}`}
		commands={virtualMenuCommands}
		activeIndex={virtualMenuIndex}
		onFocusCommand={(index) => (virtualMenuIndex = index)}
		onSelectCommand={selectVirtualAction}
		onClose={closeVirtualActionMenu}
	/>
{/if}

{#if activeSummonedWorkflow?.kind === 'recently-deleted-menu' || activeSummonedWorkflow?.kind === 'recently-deleted-confirmation'}
	<RecentlyDeletedMenu
		mode={activeSummonedWorkflow.kind === 'recently-deleted-menu' ? 'commands' : 'confirm-empty'}
		pokemonLabel={deletedMenuRecord?.projection.nickname ||
			deletedMenuRecord?.projection.speciesName ||
			'Pokemon'}
		activeIndex={activeSummonedWorkflow.kind === 'recently-deleted-menu'
			? deletedMenuIndex
			: deletedConfirmIndex}
		{busy}
		onFocus={activeSummonedWorkflow.kind === 'recently-deleted-menu'
			? (index) => (deletedMenuIndex = index)
			: (index) => (deletedConfirmIndex = index)}
		onSelect={activeSummonedWorkflow.kind === 'recently-deleted-menu'
			? selectDeletedMenuCommand
			: selectDeletedConfirmCommand}
		onDismiss={activeSummonedWorkflow.kind === 'recently-deleted-menu'
			? closeDeletedMenu
			: cancelDeletedConfirmation}
	/>
{/if}

{#if boxPickerOpen && boxPickerTarget && boxPickerPane}
	<BoxPicker
		collection={boxPickerTarget.source.label}
		locations={boxPickerLocations}
		activeLocationId={virtualPaneIds.includes(boxPickerPane.id)
			? virtualViewFor(boxPickerPane.id).preferences.location
			: `physical-box-${boxPickerPane.activeBox}`}
		activeIndex={boxPickerFocusIndex}
		boxNameUnavailableReason={boxPickerNameUnavailableReason}
		reorderUnavailableReason={boxPickerReorderUnavailableReason}
		renameMaxLength={boxPickerRenameProjection?.renameMaxLength ?? 0}
		renameConstraints={boxPickerRenameProjection?.renameConstraints ?? null}
		onRenameLocation={boxPickerRenameProjection ? renameBoxPickerLocation : undefined}
		onReorderLocation={boxPickerReorderAvailable ? reorderBoxPickerLocation : undefined}
		onFocusTarget={setBoxPickerControllerFocus}
		onFocusLocation={focusBoxPickerLocation}
		onSelectLocation={selectBoxPickerLocation}
		onColumnCountChange={(columnCount) => (boxPickerColumnCount = columnCount)}
		onClose={closeBoxPicker}
	/>
{/if}

{#if storageBoxOrganizerOpen}
	<StorageBoxOrganizer
		boxes={storageBoxes}
		occupied={storageBoxOccupancy}
		deleteBlocked={storageBoxDeleteBlocked}
		onAdd={addStorageBox}
		onRename={renameStorageBox}
		onMove={moveStorageBox}
		onDelete={deleteStorageBox}
		onClose={dismissActiveWorkflow}
	/>
{/if}

{#if activeSummonedWorkflow?.kind === 'save-import-match' && pendingImport}
	<SaveImportMatchMenu
		fileName={pendingImport.fileName}
		matches={pendingImport.matches}
		confirmDirtyId={pendingImport.confirmDirtyId}
		{busy}
		onReplace={(id) => void runImportMatch(id)}
		onImportNew={() => void runImportMatch(null)}
		onCancel={() => !busy && pendingImport && closeImportMatch()}
	/>
{/if}

{#if sourcePickerOpen}
	<div
		class="source-picker-backdrop"
		role="presentation"
		onclick={closeSourcePickerFromBackdrop}
		in:sourcePickerFade
		out:sourcePickerFade
	>
		<div
			class="source-picker"
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-label={sourcePickerTargetPaneId ? 'Switch collection' : 'Open another collection'}
			in:sourcePickerSettle
			out:sourcePickerSettle
		>
			<header>
				<div>
					<h2>{sourcePickerTargetPaneId ? 'Switch collection' : 'Open another collection'}</h2>
					<p>Choose a Save File or Pokemon Storage for this pane.</p>
				</div>
				<button
					type="button"
					data-pksx-control-category="icon-only"
					class="source-picker-close"
					aria-label="Close source picker"
					onfocus={() => (sourcePickerFocusIndex = sourcePickerControls().length - 1)}
					onclick={closeSourcePicker}>×</button
				>
			</header>
			<div class="source-card-grid">
				{#each sourcePickerCards as card, index (card.id)}
					<button
						id={`source-picker-control-${index}`}
						data-source-picker-control
						data-pksx-control-category="card"
						type="button"
						class={['source-card', card.treatment === 'app-owned' && 'app-owned']}
						onfocus={() => (sourcePickerFocusIndex = index)}
						onclick={() => openSourceAsPane(sourceForCard(card), card.id)}
					>
						<strong>{card.label}</strong>
						<em>{card.metadata || 'Saves'}</em>
					</button>
				{/each}
				<button
					id={`source-picker-control-${sourcePickerCards.length}`}
					data-source-picker-control
					data-pksx-control-category="card"
					type="button"
					class="source-card import-row"
					onfocus={() => (sourcePickerFocusIndex = sourcePickerCards.length)}
					onclick={openImportFromSourcePicker}
				>
					<strong>Import Save File</strong>
					<em>Add to Saves and open it as a pane.</em>
				</button>
			</div>
		</div>
	</div>
{/if}

{#if activeSummonedWorkflow?.kind === 'pokemon-editor' && pokemonEditor}
	<TakeoverFrame
		labelledby="pokemon-editor-title"
		fullHeight
		describedby="pokemon-editor-status"
		{busy}
		onBack={requestClosePokemonEditor}
	>
		{#key pokemonEditorDraftResetKey(pokemonEditor)}
			<PokemonEditor
				editor={pokemonEditor}
				mode={pokemonCreation ? 'create' : 'edit'}
				{saveSummary}
				spriteUrl={spriteUrlFor(pokemonEditor.slot)}
				slotHueStyle={slotStyle(pokemonEditor.slot, activePaneBox)}
				feedback={pokemonEditorFeedback}
				applying={busy}
				pendingScratch={pokemonEditorScratchWorkspace !== null && pokemonCreation === null}
				session={pokemonEditorSession}
				initialDraft={pokemonEditorDraft}
				speciesFormProjection={pokemonSpeciesFormProjection}
				speciesFormLoading={pokemonSpeciesFormLoading}
				speciesFormError={pokemonSpeciesFormError}
				onDraftChange={rememberPokemonEditorDraft}
				onFocusChange={rememberPokemonEditorFocus}
				onSelectSection={choosePokemonEditorSection}
				onShowReview={showPokemonEditorDeltaReview}
				onKeepEditing={keepEditingPokemonEditor}
				onDiscard={discardPokemonEditorEdits}
				onOpenLegality={openPokemonEditorLegalityReport}
				onPreviewSpeciesForm={previewPokemonSpeciesFormEdit}
				onApply={applyPokemonEditor}
				onCancelEdits={cancelPokemonEditorEdits}
				onClose={requestClosePokemonEditor}
			/>
		{/key}
	</TakeoverFrame>
{/if}

{#if activeSummonedWorkflow?.kind === 'pokemon-actions' && pokemonAction.status !== 'idle'}
	<TakeoverFrame
		labelledby="pokemon-action-title"
		busy={pokemonAction.status === 'applying'}
		onBack={backPokemonActions}
	>
		<PokemonActionDialog
			state={pokemonAction}
			onSelect={selectPokemonActionPreview}
			onClearSelection={clearPokemonActionPreview}
			onApply={() => applySelectedPokemonAction()}
			onClose={backPokemonActions}
		/>
	</TakeoverFrame>
{/if}

{#if activeSummonedWorkflow?.kind === 'clear-slot-confirmation' && clearSlotConfirmation}
	<ClearSlotConfirm
		location={clearSlotConfirmation.location}
		pokemonLabel={clearSlotConfirmation.pokemonLabel}
		sourceLabel={clearSlotConfirmation.sourceOwner.label}
		activeIndex={clearSlotConfirmFocusIndex}
		applying={busy}
		onFocusCommand={setClearSlotCommandFocus}
		onCancel={cancelClearSlot}
		onConfirm={confirmClearSlot}
	/>
{/if}

{#if activeSummonedWorkflow?.kind === 'trade-with-switch' && tradeTarget}
	{@const target = tradeTarget}
	<TradeWithSwitch
		bind:this={tradeWithSwitch}
		pokemonLabel={target.pokemonLabel}
		location={target.location}
		source={target.source}
		createJournal={async () => {
			await ensurePokemonStorageCatalog();
			if (!engine) throw new Error('The Engine is not ready.');
			return new TradeJournal(browserTradeJournal(), engine, getPokemonStorageCatalog());
		}}
		prepare={async (destinationGame) => {
			if (engine) {
				if (target.source.recordId) {
					await getPokemonStorageCatalog().load();
					const payload = await getPokemonStorageCatalog().readPayload(target.source.recordId);
					return engine.prepareOutgoingLinkTrade(payload, {
						destinationGame,
						sourceKind: 'preservation-payload'
					});
				}
				const pane = workbenchPanes.find((item) => item.id === target.paneId);
				const current =
					pane?.source.id === target.source.collectionId
						? slotForRef(target.source.slot, pane)
						: null;
				if (current?.entityBytesBase64)
					return engine.prepareOutgoingLinkTrade(base64ToBytes(current.entityBytesBase64), {
						destinationGame,
						sourceKind: 'entity'
					});
			}
			return {
				ok: false,
				value: null,
				error: { code: 'engine-unavailable', message: 'The Pokemon source is unavailable.' }
			};
		}}
		onClose={closeTradeWithSwitch}
	/>
{/if}

{#if activeSummonedWorkflow?.kind === 'legality-report' && legalityReport.status !== 'idle'}
	<TakeoverFrame
		labelledby="legality-report-title"
		busy={legalityReport.status === 'loading' || pokemonAction.status === 'applying'}
		onBack={backLegalityReport}
	>
		<LegalityReportDialog
			state={legalityReport}
			actionState={pokemonAction}
			{autoLegal}
			onApplyFix={applyLegalityFix}
			onApplyAllFixes={applyAllLegalityFixes}
			onAutoLegal={startAutoLegal}
			onApplyAutoLegal={applyAutoLegal}
			onLeaveAutoLegal={leaveAutoLegal}
			onClose={closeLegalityReport}
		/>
	</TakeoverFrame>
{/if}

<style>
	.selection-range-box {
		position: absolute;
		inset: 0;
		z-index: 3;
		border: 1px solid var(--rust);
		background: color-mix(in srgb, var(--rust) 15%, transparent);
		pointer-events: none;
	}

	.selection-drag-box {
		height: var(--drag-height);
		position: fixed;
		z-index: 400;
		border: 1px solid var(--rust);
		background: color-mix(in srgb, var(--rust) 15%, transparent);
		pointer-events: none;
	}

	.selection-controls button {
		height: var(--pksx-control-height);
	}

	.selection-controls {
		font-size: var(--pksx-type-label);
		line-height: 1.4;
		height: 100%;
		overflow: auto;
		align-content: start;
		display: grid;
		gap: 8px;
		padding: 14px;
		border-radius: var(--pksx-radius-xl);
		background: var(--paper-hi);
		box-shadow: var(--shadow-deep);
	}

	.selection-controls > button {
		min-height: var(--pksx-control-height);
		padding: var(--pksx-space-1) max(8px, var(--pksx-space-2));
		border-radius: var(--pksx-radius-medium);
		background: transparent;
		color: var(--ink);
		font-weight: 750;
		text-align: left;
	}

	.selection-controls > button:disabled {
		opacity: 0.68;
	}

	.selection-controls > button:enabled:hover,
	.selection-controls > button:focus-visible {
		background: var(--rust-wash);
		color: var(--rust);
	}

	#selection-actions {
		background: var(--rust);
		color: var(--pksx-color-on-accent);
		--pksx-color-accent-ring: var(--pksx-color-on-accent);
	}

	#selection-actions:focus-visible {
		outline: 3px solid var(--pksx-color-accent-ring);
		outline-offset: -3px;
	}

	.selection-controls strong {
		font-size: var(--pksx-type-body);
	}

	.source-picker-import {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}

	:global(html),
	:global(body) {
		margin: 0;
		background: var(--pksx-color-surface-canvas);
		color: var(--pksx-color-text-primary);
		font-family: var(--pksx-font-sans);
		font-weight: 500;
	}

	:global(.app-shell:has(.boxes-route)) {
		height: 100dvh;
		overflow: hidden;
	}

	:global(strong) {
		font-weight: 650;
	}

	button {
		border: 0;
		font: inherit;
		cursor: pointer;
	}

	.status-announcer {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}

	.boxes-route {
		flex: 1 1 auto;
		min-width: 0;
		min-height: 0;
		display: flex;
		container: boxes-route pksx-density / size;
		overflow: hidden;
	}

	.storage-workspace {
		flex: 1 1 auto;
		width: auto;
		height: auto;
		min-width: 0;
		min-height: 0;
		contain: layout paint style;
		display: grid;
		grid-template-areas:
			'panes'
			'rail';
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: minmax(334px, 1fr) minmax(150px, 260px);
		align-items: stretch;
		justify-content: center;
		gap: var(--pksx-space-1);
		overflow: auto;
	}

	.storage-workspace.two-pane {
		--two-pane-detail-size: clamp(56px, calc(20cqw - 68px), 260px);
		--two-pane-inline-size: calc(100cqw - var(--pksx-space-1) * 2);
		--two-pane-block-size: calc((100cqh - var(--pksx-space-1)) / 2 - var(--pksx-space-1) * 2);
		grid-template-areas:
			'leading'
			'trailing';
		grid-template-rows: repeat(2, minmax(0, 1fr));
		margin-inline: auto;
	}

	.box-pane-strip {
		grid-area: panes;
		min-width: 0;
		min-height: 0;
		display: flex;
		align-items: stretch;
		gap: var(--pksx-space-1);
		overflow: auto hidden;
		scroll-snap-type: x proximity;
	}

	.two-pane .box-pane-strip {
		grid-area: 1 / 1 / -1 / -1;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: repeat(2, minmax(0, 1fr));
		overflow: visible;
	}

	.two-pane .box-pane:first-child {
		grid-area: 1 / 1;
	}

	.two-pane .box-pane:last-child {
		grid-area: 2 / 1;
	}

	.box-pane-strip.single-pane {
		justify-content: center;
		overflow: hidden;
	}

	.box-pane {
		container: none;
		flex: 0 0 min(640px, 100%);
		width: 100%;
		height: 100%;
		min-width: 0;
		min-height: 0;
		display: grid;
		grid-template-rows: var(--pksx-control-height) minmax(0, 1fr);
		gap: var(--pksx-space-1);
		padding: var(--pksx-space-1);
		border-radius: var(--pksx-radius-large);
		background: var(--paper-hi);
		box-shadow: var(--shadow-deep);
		color: var(--ink);
		scroll-snap-align: start;
	}

	.single-pane .box-pane {
		flex-basis: min(800px, 100%);
		max-width: 800px;
	}

	.two-pane .box-pane {
		max-width: 640px;
		justify-self: center;
	}

	.two-pane .location-grid {
		align-content: start;
	}

	.box-pane:not(.active-pane) {
		background: color-mix(in srgb, var(--paper-hi), var(--paper-deep) 42%);
		box-shadow: var(--shadow-sm);
	}

	.pane-header {
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--pksx-space-1);
	}

	.pane-source-row {
		flex: 1 1 33%;
		max-width: 33%;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--pksx-space-1);
	}

	.source-chip {
		width: fit-content;
		max-width: 100%;
		min-width: 0;
		height: var(--pksx-control-height);
		display: inline-flex;
		align-items: center;
		gap: var(--pksx-space-1);
		padding: 0 max(8px, var(--pksx-space-2));
		border-radius: var(--pksx-radius-medium);
		background: var(--paper);
		box-shadow: inset 0 0 0 var(--pksx-border-width) var(--rule);
		color: var(--ink);
		text-align: left;
	}

	.source-chip strong {
		min-width: 0;
		max-width: 18ch;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: var(--pksx-type-label);
	}

	.source-chip em {
		color: var(--ink-soft);
		font-style: normal;
	}

	.pane-close {
		flex: 0 0 auto;
		width: var(--pksx-small-control-height);
		height: var(--pksx-small-control-height);
		padding: 0;
		border-radius: var(--pksx-radius-small);
		background: var(--paper);
		box-shadow: inset 0 0 0 var(--pksx-border-width) var(--rule);
		color: var(--ink-soft);
		font-size: var(--pksx-type-title);
		font-weight: 800;
	}

	.location-header {
		min-width: 0;
		flex: 1 1 67%;
		display: flex;
	}

	.location-grid {
		position: relative;
		contain: layout paint style;
		--box-pane-inline-size: calc(min(800px, 100cqw) - var(--pksx-space-1) * 2);
		--box-pane-block-size: calc(
			max(334px, 100cqh - var(--pksx-space-1) - 260px) - var(--pksx-space-1) * 2
		);
		--slot-size: max(
			var(--pksx-slot-minimum),
			min(
				calc((var(--box-pane-inline-size) - var(--pksx-border-width) * 5) / 6),
				calc(
					(
							var(--box-pane-block-size) - var(--pksx-control-height) - var(--pksx-space-unit) -
								var(--pksx-border-width) * 4
						) /
						5
				)
			)
		);
		min-width: 0;
		min-height: 0;
		display: grid;
		grid-template-columns: repeat(6, var(--slot-size));
		grid-template-rows: repeat(5, var(--slot-size));
		align-content: safe center;
		justify-content: safe center;
		gap: var(--pksx-border-width);
		padding: 0;
		overflow: auto;
		outline: none;
	}

	.location-grid.party-grid {
		--slot-size: max(
			var(--pksx-slot-minimum),
			min(
				112px,
				calc((var(--box-pane-inline-size) - var(--pksx-border-width) * 2) / 3),
				calc(
					(
							var(--box-pane-block-size) - var(--pksx-control-height) - var(--pksx-space-unit) -
								var(--pksx-border-width)
						) /
						2
				)
			)
		);
		grid-template-columns: repeat(3, var(--slot-size));
		grid-template-rows: repeat(2, var(--slot-size));
	}

	.two-pane .location-grid {
		--box-pane-inline-size: var(--two-pane-inline-size);
		--box-pane-block-size: var(--two-pane-block-size);
	}

	.slot-row {
		display: contents;
	}

	.slot-cell {
		position: relative;
		width: var(--slot-size);
		height: var(--slot-size);
		min-width: 0;
		min-height: 0;
	}

	.slot-cell:focus-within {
		z-index: 2;
	}

	.shared-detail {
		container: detail-rail / size;
		grid-area: rail;
		width: 100%;
		max-width: 260px;
		height: 100%;
		min-width: 0;
		min-height: 0;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		gap: var(--pksx-space-1);
		justify-self: center;
		overflow: hidden;
	}

	.two-pane .shared-detail {
		display: none;
		max-width: 260px;
	}

	.two-pane .shared-detail :global(.detail-heading h2) {
		font-size: var(--pksx-type-title);
	}

	.transfer-controls {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--pksx-space-1);
	}

	.transfer-controls button {
		min-width: 0;
		height: var(--pksx-control-height);
		padding: 0 var(--pksx-space-2);
		border-radius: var(--pksx-radius-medium);
		background: var(--rust);
		color: var(--paper-hi);
		font: 800 var(--pksx-type-label) / 1 var(--pksx-font-sans);
	}

	.transfer-controls button:disabled {
		opacity: 0.45;
	}

	.shared-detail :global(.detail-rail) {
		width: 100%;
		height: 100%;
		overflow: auto;
	}

	@container boxes-route (orientation: portrait) {
		.box-pane:first-child .pane-header {
			padding-right: calc(var(--pksx-control-height) + var(--pksx-space-2));
		}
	}

	@container boxes-route (orientation: landscape) {
		.storage-workspace {
			grid-template-areas: 'panes rail';
			grid-template-columns: minmax(360px, 800px) minmax(150px, 260px);
			grid-template-rows: minmax(0, 1fr);
		}

		.storage-workspace.two-pane {
			--two-pane-inline-size: calc(
				min(640px, calc((100cqw - var(--two-pane-detail-size) - var(--pksx-space-1) * 2) / 2)) -
					var(--pksx-space-1) * 2
			);
			--two-pane-block-size: calc(100cqh - var(--pksx-space-1) * 2);
			width: 100%;
			max-width: calc(1280px + 260px + var(--pksx-space-1) * 2);
			grid-template-areas: 'leading rail trailing';
			grid-template-columns: minmax(0, 640px) var(--two-pane-detail-size) minmax(0, 640px);
			grid-template-rows: minmax(0, 1fr);
		}

		.single-pane .location-grid {
			--box-pane-inline-size: calc(
				min(
						800px,
						max(
							360px,
							calc((100cqw - var(--pksx-space-1) + 210px) / 2),
							calc(100cqw - var(--pksx-space-1) - 260px)
						)
					) -
					var(--pksx-space-1) * 2
			);
			--box-pane-block-size: calc(100cqh - var(--pksx-space-1) * 2);
		}

		.two-pane .box-pane-strip {
			grid-template-columns: minmax(0, 640px) var(--two-pane-detail-size) minmax(0, 640px);
			grid-template-rows: minmax(0, 1fr);
		}

		.two-pane .box-pane:last-child {
			grid-area: 1 / 3;
		}

		.two-pane .box-pane:last-child .pane-header {
			padding-right: calc(var(--pksx-control-height) + var(--pksx-space-2));
		}

		.two-pane .location-grid {
			align-content: safe center;
		}

		.shared-detail {
			max-width: 260px;
		}

		.two-pane .shared-detail {
			display: grid;
		}
	}

	@container boxes-route (orientation: landscape) and (max-width: 1250px) {
		.storage-workspace.two-pane {
			--two-pane-inline-size: calc(
				min(640px, calc((100cqw - var(--pksx-space-1)) / 2)) - var(--pksx-space-1) * 2
			);
			grid-template-areas: 'leading trailing';
			grid-template-columns: repeat(2, minmax(0, 640px));
		}

		.two-pane .box-pane-strip {
			grid-template-columns: repeat(2, minmax(0, 640px));
		}

		.two-pane .box-pane:last-child {
			grid-area: 1 / 2;
		}

		.two-pane .shared-detail {
			display: none;
		}
	}

	.source-picker-backdrop {
		position: fixed;
		inset: 0;
		z-index: 500;
		display: grid;
		place-items: center;
		padding: 18px 18px calc(18px + var(--pksx-safe-area-bottom));
		background: var(--pksx-color-backdrop);
	}

	.source-picker {
		width: min(780px, 100%);
		max-height: min(760px, 92vh, 100%);
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 16px;
		overflow: auto;
		border-radius: var(--pksx-radius-xl);
		background: var(--paper-hi);
		box-shadow: var(--shadow-deep);
		color: var(--ink);
	}

	.source-picker header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.source-picker h2,
	.source-picker p {
		margin: 0;
	}

	.source-picker h2 {
		font-size: var(--pksx-type-title);
	}

	.source-picker p {
		color: var(--ink-soft);
		font-size: var(--pksx-type-body);
	}

	.source-picker header button {
		padding: 7px 10px;
		border-radius: var(--pksx-radius-sm);
		background: var(--paper);
		box-shadow: inset 0 0 0 1px var(--rule);
		color: var(--ink);
		font-weight: 750;
	}

	.source-picker button:focus {
		outline: 3px solid var(--rust-ring);
		outline-offset: -3px;
	}

	.source-card-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
		gap: 10px;
	}

	.source-card {
		min-height: 118px;
		display: grid;
		align-content: start;
		gap: 8px;
		padding: 12px;
		border-radius: var(--pksx-radius-md);
		background: var(--paper);
		box-shadow:
			inset 0 0 0 1px var(--rule),
			var(--shadow-sm);
		color: var(--ink);
		text-align: left;
	}

	.source-card.app-owned {
		background: color-mix(in srgb, var(--gold), var(--paper-hi) 78%);
	}

	.source-card.import-row {
		border: 1px dashed var(--rule-hi);
		background: transparent;
		box-shadow: none;
	}

	.source-card strong {
		font-size: var(--pksx-type-title);
	}

	.source-card em {
		color: var(--ink-soft);
		font-style: normal;
		font-size: var(--pksx-type-label);
		line-height: 1.35;
	}
</style>
