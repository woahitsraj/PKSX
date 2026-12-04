<script lang="ts">
	import { afterNavigate, beforeNavigate, goto, onNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { App as CapacitorApp } from '@capacitor/app';
	import { Capacitor } from '@capacitor/core';
	import { onMount, tick } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import './layout.css';
	import Seo from '$lib/components/pksx/Seo.svelte';
	import LinkedSaveDiscovery from '$lib/components/pksx/LinkedSaveDiscovery.svelte';
	import AppUpdatePrompt from '$lib/components/pksx/AppUpdatePrompt.svelte';
	import BackupBrowser from '$lib/components/pksx/BackupBrowser.svelte';
	import MainMenu, {
		MAIN_MENU_SEARCH_INSERTION_INDEX,
		type MainMenuEntry
	} from '$lib/components/pksx/MainMenu.svelte';
	import QuickSearch from '$lib/components/pksx/QuickSearch.svelte';
	import SaveFileLegalityReport from '$lib/components/pksx/SaveFileLegalityReport.svelte';
	import ToastRegion from '$lib/components/pksx/ToastRegion.svelte';
	import ControllerGuide from '$lib/components/pksx/ControllerGuide.svelte';
	import {
		controllerConnection,
		trackControllerConnection
	} from '$lib/pksx/controller-connection.svelte';
	import { controllerGuideHints } from '$lib/pksx/controller-guide';
	import { appCommandForEvent } from '$lib/pksx/app-commands';
	import { appChrome } from '$lib/pksx/app-chrome.svelte';
	import { heightBandLock } from '$lib/pksx/height-band-lock';
	import { reducedMotion } from '$lib/pksx/motion';
	import {
		captureDestinationFocus,
		isFocusableTarget,
		resolveDestinationFocus,
		type Destination,
		type DestinationFocus
	} from '$lib/pksx/destination-focus';
	import { setDestinationFocusIdentityGetter } from '$lib/pksx/destination-focus-context.svelte';
	import { getSavesStorage, getCachedActiveWorkspace, getPkhexEngine } from '$lib/pksx/saves-cache';
	import {
		createSaveFileLegalityReportHost,
		setSaveFileLegalityReportHost
	} from '$lib/pksx/save-file-legality-report/host.svelte';
	import type { QuickSearchResult } from '$lib/pksx/quick-search';
	import {
		createQuickSearchHost,
		setQuickSearchHost,
		type QuickSearchSaveFile
	} from '$lib/pksx/quick-search/host.svelte';
	import { setRouteBackRegistrar } from '$lib/pksx/route-back-context.svelte';
	import { theme } from '$lib/pksx/theme.svelte';
	import { spriteStyle } from '$lib/pksx/sprite-style.svelte';
	import { createToastHost, setToastHost } from '$lib/pksx/toast/host.svelte';
	import {
		createSummonedWorkflowHost,
		setSummonedWorkflowHost
	} from '$lib/pksx/summoned-workflow/host.svelte';
	import {
		controllerFocusSystem,
		destinationBack,
		dispatchControllerKey,
		setDestinationBackHandler,
		isControllerKeyboardEvent,
		readGamepadKeys,
		type ControllerKey
	} from '$lib/pksx/controller-input';

	let { children } = $props();
	const summonedWorkflow = setSummonedWorkflowHost(createSummonedWorkflowHost());
	const toastHost = setToastHost(createToastHost());
	const saveFileLegalityReport = setSaveFileLegalityReportHost(
		createSaveFileLegalityReportHost(summonedWorkflow, toastHost)
	);
	const quickSearchHost = setQuickSearchHost(createQuickSearchHost());
	const storage = getSavesStorage();
	const destinationFocus = new SvelteMap<Destination, DestinationFocus>();
	let routeBackHandler: (() => boolean) | null = null;
	setRouteBackRegistrar((handler) => {
		routeBackHandler = handler;
		return () => {
			if (routeBackHandler === handler) routeBackHandler = null;
		};
	});
	setDestinationFocusIdentityGetter(
		(destination) => destinationFocus.get(destination)?.identity ?? null
	);
	let mainMenuIndex = $state(0);
	let skipNextFocusCapture = false;
	let focusRestoreRequest = 0;
	let cancelPendingFocusWait: (() => void) | null = null;
	let startHistoryIndex = 0;
	let backPending = false;
	let hasActiveSaveFile = $state(false);
	let pokedexReason = $state<string | null>(null);
	let quickSearchSaveFile = $state<QuickSearchSaveFile | null>(null);
	let activeSaveAvailabilityRequest = 0;
	let routeTransitionRequest = 0;
	const destinationOrder: Destination[] = [
		'saves',
		'boxes',
		'trainer',
		'bag',
		'pokedex',
		'settings'
	];
	const activeRoute = $derived<Destination>(destinationForPathname(page.url.pathname));
	const controllerGuide = $derived(
		controllerGuideHints({
			destination: activeRoute,
			workflow: summonedWorkflow.active?.kind ?? null,
			carry: appChrome.carryActive,
			selection: activeRoute === 'boxes' && appChrome.selectionActive,
			takeoverBack: appChrome.takeoverBack
		})
	);
	const mainMenuOpen = $derived(summonedWorkflow.active?.kind === 'main-menu');
	const quickSearchOpen = $derived(summonedWorkflow.active?.kind === 'quick-search');
	const saveFileLegalityReportOpen = $derived(
		summonedWorkflow.active?.kind === 'save-file-legality-report'
	);
	const saveFileLegalityReportUnavailableReason = $derived(
		hasActiveSaveFile
			? 'The active Save File is still loading.'
			: 'Import a Save File before running a report.'
	);
	const mainMenuEntries = $derived.by<MainMenuEntry[]>(() => {
		const entriesAfterReservedSearch: MainMenuEntry[] = [
			{
				key: 'trainer',
				label: 'Trainer',
				description: hasActiveSaveFile
					? 'Edit Trainer details and money.'
					: 'No active Save File. Open Trainer to see how to continue.'
			},
			{
				key: 'bag',
				label: 'Bag',
				description: hasActiveSaveFile
					? 'Edit the active Save File Bag.'
					: 'No active Save File. Open Bag to see how to continue.'
			},
			{
				key: 'pokedex',
				label: 'Pokedex',
				description: hasActiveSaveFile
					? (pokedexReason ?? 'Search and edit the active Save File Pokedex.')
					: 'No active Save File. Open Pokedex to see how to continue.'
			},
			{ key: 'saves', label: 'Saves', description: 'Import and choose Save Files.' },
			{ key: 'settings', label: 'Settings', description: 'Theme, controls, and build details.' },
			{
				key: 'backup-browser',
				label: 'Backup Browser',
				description: hasActiveSaveFile
					? 'Create, restore, and delete Backups.'
					: 'No active Save File. Open the empty Backup Browser for next steps.'
			}
		];

		const entries: MainMenuEntry[] = [
			{ key: 'boxes', label: 'Boxes', description: 'Browse the Active Save File.' }
		];
		entries.splice(MAIN_MENU_SEARCH_INSERTION_INDEX, 0, {
			key: 'search',
			label: 'Search',
			description: 'Find a Pokemon in the Active Save File.'
		});
		const reportAvailable =
			activeRoute === 'boxes' ? saveFileLegalityReport.canOpen() : hasActiveSaveFile;
		entries.splice(MAIN_MENU_SEARCH_INSERTION_INDEX + 1, 0, {
			key: 'save-file-legality-report',
			label: 'Legality Report',
			description: reportAvailable
				? 'Check Party and every occupied Box Slot.'
				: saveFileLegalityReportUnavailableReason,
			unavailableReason: reportAvailable ? undefined : saveFileLegalityReportUnavailableReason
		});
		entries.splice(MAIN_MENU_SEARCH_INSERTION_INDEX + 2, 0, ...entriesAfterReservedSearch);
		return entries;
	});

	beforeNavigate((navigation) => {
		backPending = false;
		if (navigation.willUnload) return;
		if (summonedWorkflow.active || (navigation.type === 'popstate' && appChrome.carryActive)) {
			navigation.cancel();
			dispatchControllerKey('Escape');
			return;
		}
		if (skipNextFocusCapture) skipNextFocusCapture = false;
		else rememberDestinationFocus();
	});
	onNavigate((navigation) => {
		if (!document.startViewTransition || reducedMotion() || !navigation.from || !navigation.to) {
			return;
		}

		const from = destinationForPathname(navigation.from.url.pathname);
		const to = destinationForPathname(navigation.to.url.pathname);
		if (from === to) return;

		const request = ++routeTransitionRequest;
		const direction =
			navigation.type === 'popstate'
				? navigation.delta < 0
					? 'backward'
					: 'forward'
				: destinationOrder.indexOf(to) > destinationOrder.indexOf(from)
					? 'forward'
					: 'backward';
		document.documentElement.dataset.pksxRouteDirection = direction;

		return new Promise<void>((resolveTransition) => {
			const transition = document.startViewTransition(async () => {
				resolveTransition();
				await navigation.complete;
			});
			const clearDirection = () => {
				if (routeTransitionRequest === request) {
					delete document.documentElement.dataset.pksxRouteDirection;
				}
			};
			void transition.finished.then(clearDirection, clearDirection);
		});
	});
	afterNavigate((navigation) => {
		if (navigation.type === 'enter') startHistoryIndex = historyIndex();
		queueMicrotask(() => void restoreDestinationFocus(activeRoute));
	});

	onMount(() => {
		theme.restore();
		spriteStyle.restore();
		window.addEventListener('keydown', handleRootKeydown, true);
		const backListener = Capacitor.isNativePlatform()
			? CapacitorApp.addListener('backButton', () => dispatchControllerKey('Escape'))
			: null;
		const unregisterDestinationBack = setDestinationBackHandler(navigateBack);
		void refreshActiveSaveFileAvailability(++activeSaveAvailabilityRequest);
		return () => {
			window.removeEventListener('keydown', handleRootKeydown, true);
			void backListener?.then((listener) => listener.remove());
			unregisterDestinationBack();
			toastHost.dispose();
		};
	});

	function openMainMenu() {
		if (summonedWorkflow.active || appChrome.carryActive) return;
		const launcherId =
			rememberDestinationFocus() ?? ensureDestinationFocus(activeRoute) ?? 'main-menu-opener';
		if (!summonedWorkflow.open('main-menu', { type: 'control', id: launcherId })) return;
		mainMenuIndex = Math.max(
			0,
			mainMenuEntries.findIndex((entry) => entry.key === activeRoute)
		);
		void focusMainMenuEntry(mainMenuIndex);
		void refreshActiveSaveFileAvailability(++activeSaveAvailabilityRequest);
	}

	async function refreshActiveSaveFileAvailability(request: number) {
		try {
			const activeSaveFileId = await storage.getActiveSaveFileId();
			const saveFile = activeSaveFileId ? await storage.getSave(activeSaveFileId) : null;
			if (request !== activeSaveAvailabilityRequest) return;
			hasActiveSaveFile = Boolean(saveFile);
			pokedexReason = null;
			if (!saveFile) return;
			const cached = getCachedActiveWorkspace();
			if (cached?.file.id === saveFile.id) {
				pokedexReason = cached.workspace.saveFile?.pokedex?.reason ?? null;
				return;
			}
			const persisted = await storage.getWorkspace(saveFile.id);
			const bytes = persisted?.bytes ?? (await storage.getSaveBytes(saveFile.id));
			if (!bytes || request !== activeSaveAvailabilityRequest) return;
			const result = await getPkhexEngine().loadSaveWorkspace(
				bytes,
				saveFile.originalFileName ?? undefined,
				0,
				{ background: true }
			);
			if (request === activeSaveAvailabilityRequest && result.ok)
				pokedexReason = result.value.saveFile?.pokedex?.reason ?? null;
		} catch {
			if (request === activeSaveAvailabilityRequest) {
				hasActiveSaveFile = appChrome.hasLoadedSave;
			}
		}
	}

	function closeMainMenu() {
		if (!mainMenuOpen) return;
		const launcher = summonedWorkflow.dismiss();
		queueMicrotask(() => {
			const target = launcher ? document.getElementById(launcher.id) : null;
			const route = destinationRoute(activeRoute);
			if (isFocusableTarget(target) && route?.contains(target)) target.focus();
			else void restoreDestinationFocus(activeRoute);
		});
	}

	async function selectMainMenuEntry(entry: MainMenuEntry) {
		if (!mainMenuOpen) return;
		if (entry.key === 'search') {
			const launcher = summonedWorkflow.active?.launcher;
			summonedWorkflow.closeAll();
			await openQuickSearch(launcher?.type === 'control' ? launcher : undefined);
			return;
		}
		if (entry.key === 'save-file-legality-report') {
			const launcher = summonedWorkflow.active?.launcher;
			summonedWorkflow.closeAll();
			await openSaveFileLegalityReport(launcher?.type === 'control' ? launcher : undefined);
			return;
		}
		if (entry.key === activeRoute) {
			closeMainMenu();
			return;
		}

		const launcher = summonedWorkflow.active?.launcher;
		summonedWorkflow.closeAll();
		if (entry.key === 'backup-browser') {
			if (launcher) summonedWorkflow.open('backup-browser', launcher);
			return;
		}

		skipNextFocusCapture = true;
		await goto(destinationPath(entry.key), { keepFocus: true });
		await restoreDestinationFocus(entry.key);
	}

	async function openQuickSearch(launcher?: { type: 'control'; id: string }) {
		if (summonedWorkflow.active || appChrome.carryActive) return;
		let searchLauncher = launcher;

		if (activeRoute !== 'boxes') {
			skipNextFocusCapture = true;
			await goto(resolve('/boxes'), { keepFocus: true });
			await restoreDestinationFocus('boxes');
			searchLauncher = undefined;
		}

		const saveFile = quickSearchHost.getProvider()?.captureActiveSaveFile() ?? null;
		if (!saveFile) {
			toastHost.error('Import a Save File before searching.');
			await restoreDestinationFocus('boxes');
			return;
		}

		const launcherId =
			searchLauncher?.id ?? rememberDestinationFocus() ?? ensureDestinationFocus('boxes');
		if (!launcherId) return;
		quickSearchSaveFile = saveFile;
		if (!summonedWorkflow.open('quick-search', { type: 'control', id: launcherId })) {
			quickSearchSaveFile = null;
		}
	}

	async function openSaveFileLegalityReport(launcher?: { type: 'control'; id: string }) {
		if (appChrome.carryActive) return;
		let reportLauncher = launcher;
		if (activeRoute !== 'boxes') {
			skipNextFocusCapture = true;
			await goto(resolve('/boxes'), { keepFocus: true });
			await restoreDestinationFocus('boxes');
			reportLauncher = undefined;
		}
		const launcherId =
			reportLauncher?.id ?? rememberDestinationFocus() ?? ensureDestinationFocus('boxes');
		if (!launcherId || !saveFileLegalityReport.open({ type: 'control', id: launcherId })) {
			toastHost.error(saveFileLegalityReportUnavailableReason);
			await restoreDestinationFocus('boxes');
		}
	}

	function closeQuickSearch() {
		if (!quickSearchOpen) return;
		const launcher = summonedWorkflow.dismiss();
		quickSearchSaveFile = null;
		queueMicrotask(() => {
			const target = launcher ? document.getElementById(launcher.id) : null;
			const route = destinationRoute(activeRoute);
			if (isFocusableTarget(target) && route?.contains(target)) target.focus();
			else void restoreDestinationFocus(activeRoute);
		});
	}

	async function selectQuickSearchResult(result: QuickSearchResult) {
		const saveFile = quickSearchSaveFile;
		if (!quickSearchOpen || !saveFile) return false;
		const focusId = await saveFile.focusResult(result);
		if (!focusId) return false;

		summonedWorkflow.dismiss();
		quickSearchSaveFile = null;
		await tick();
		const target = document.getElementById(focusId);
		if (isFocusableTarget(target)) {
			target.focus();
			target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		} else {
			await restoreDestinationFocus('boxes');
		}
		return true;
	}

	function destinationPath(destination: Destination) {
		switch (destination) {
			case 'boxes':
				return resolve('/boxes');
			case 'trainer':
				return resolve('/trainer');
			case 'pokedex':
				return resolve('/pokedex');
			case 'bag':
				return resolve('/bag');
			case 'saves':
				return resolve('/');
			case 'settings':
				return resolve('/settings');
		}
	}

	function destinationForPathname(pathname: string): Destination {
		if (!pathname || pathname === '/' || pathname.startsWith('/saves')) return 'saves';
		if (pathname.startsWith('/trainer') || pathname.startsWith('/save-file')) return 'trainer';
		if (pathname.startsWith('/pokedex')) return 'pokedex';
		if (pathname.startsWith('/bag')) return 'bag';
		if (pathname.startsWith('/settings')) return 'settings';
		return 'boxes';
	}

	function handleRootKeydown(event: KeyboardEvent) {
		const fromController = isControllerKeyboardEvent(event);
		const appCommand = appCommandForEvent(event, fromController);

		if (appCommand === 'main-menu') {
			consumeRootEvent(event);
			if (fromController && mainMenuOpen) closeMainMenu();
			else if (!summonedWorkflow.active && !appChrome.carryActive) void openMainMenu();
			return;
		}

		if (
			appCommand === 'search' &&
			!summonedWorkflow.active &&
			!appChrome.carryActive &&
			!document.querySelector('[data-selection-controls]')
		) {
			consumeRootEvent(event);
			void openQuickSearch();
			return;
		}

		if (mainMenuOpen) {
			if (
				![
					'ArrowUp',
					'ArrowDown',
					'ArrowLeft',
					'ArrowRight',
					'Enter',
					' ',
					'Escape',
					'Backspace'
				].includes(event.key)
			)
				return;
			consumeRootEvent(event);
			if (event.key === 'Escape' || event.key === 'Backspace') {
				closeMainMenu();
				return;
			}
			if (event.key === 'Enter' || event.key === ' ') {
				const entry = mainMenuEntries[mainMenuIndex];
				if (entry) void selectMainMenuEntry(entry);
				return;
			}
			const offset = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
			mainMenuIndex = (mainMenuIndex + offset + mainMenuEntries.length) % mainMenuEntries.length;
			void focusMainMenuEntry(mainMenuIndex);
			return;
		}

		if (
			fromController &&
			event.key === 'Escape' &&
			document.querySelector('[data-combobox-open="true"]')
		) {
			return;
		}

		if (
			fromController &&
			event.key === 'Escape' &&
			!summonedWorkflow.active &&
			!appChrome.carryActive &&
			activeRoute !== 'boxes' &&
			activeRoute !== 'saves'
		) {
			consumeRootEvent(event);
			if (routeBackHandler?.()) return;
			destinationBack();
		}
	}

	function consumeRootEvent(event: KeyboardEvent) {
		event.preventDefault();
		event.stopImmediatePropagation();
	}

	function historyIndex(): number {
		return history.state?.['sveltekit:history'] ?? 0;
	}

	function navigateBack() {
		if (summonedWorkflow.active || appChrome.carryActive || backPending) return;
		if (historyIndex() > startHistoryIndex) {
			backPending = true;
			history.back();
		} else if (Capacitor.getPlatform() === 'android') void CapacitorApp.exitApp();
	}

	async function focusMainMenuEntry(index: number) {
		await tick();
		document.getElementById(`main-menu-entry-${index}`)?.focus();
	}

	function handleShellFocusIn(event: FocusEvent) {
		if (summonedWorkflow.active || !(event.target instanceof HTMLElement)) return;
		const route = event.target.closest<HTMLElement>('[data-destination-root]');
		if (!route) return;
		const id = ensureControlId(event.target, activeRoute);
		if (id) rememberControl(activeRoute, event.target, id);
	}

	function rememberDestinationFocus() {
		const route = destinationRoute(activeRoute);
		if (!route) return null;
		prepareControlIds(route, activeRoute);
		const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const controllerTarget = route.querySelector<HTMLElement>('.controller-focused');
		const target =
			active && route.contains(active) && isFocusableTarget(active)
				? active
				: isFocusableTarget(controllerTarget)
					? controllerTarget
					: (resolveRememberedControl(route, activeRoute) ??
						(isDestinationReady(route) ? fallbackControl(route, activeRoute) : null));
		if (!target) return null;
		const id = ensureControlId(target, activeRoute);
		if (id) rememberControl(activeRoute, target, id);
		return id;
	}

	function ensureDestinationFocus(destination: Destination) {
		const route = destinationRoute(destination);
		if (!route || !isDestinationReady(route)) return null;
		prepareControlIds(route, destination);
		const target = fallbackControl(route, destination);
		if (!target) return null;
		const id = ensureControlId(target, destination);
		if (id) rememberControl(destination, target, id);
		return id;
	}

	async function restoreDestinationFocus(destination: Destination) {
		const request = ++focusRestoreRequest;
		cancelPendingFocusWait?.();
		cancelPendingFocusWait = null;
		await tick();
		await new Promise<void>((resolveFrame) => requestAnimationFrame(() => resolveFrame()));
		const route = await waitForDestinationReady(destination, request);
		if (!route || request !== focusRestoreRequest || summonedWorkflow.active) return;
		prepareControlIds(route, destination);
		const rememberedTarget = resolveRememberedControl(route, destination);
		const target =
			rememberedTarget && route.contains(rememberedTarget) && isFocusableTarget(rememberedTarget)
				? rememberedTarget
				: fallbackControl(route, destination);
		if (!target) return;
		const id = ensureControlId(target, destination);
		if (id) rememberControl(destination, target, id);
		target.focus();
		target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	function waitForDestinationReady(destination: Destination, request: number) {
		const current = destinationRoute(destination);
		if (current && isDestinationReady(current)) return Promise.resolve(current);

		const shell = document.querySelector<HTMLElement>('.app-shell');
		if (!shell) return Promise.resolve(null);
		return new Promise<HTMLElement | null>((resolveReady) => {
			let observer: MutationObserver;
			const finish = (route: HTMLElement | null) => {
				observer.disconnect();
				if (cancelPendingFocusWait === cancel) cancelPendingFocusWait = null;
				resolveReady(route);
			};
			const cancel = () => finish(null);
			const settle = () => {
				if (request !== focusRestoreRequest || activeRoute !== destination) {
					finish(null);
					return;
				}
				const route = destinationRoute(destination);
				if (!route || !isDestinationReady(route)) return;
				finish(route);
			};
			observer = new MutationObserver(settle);
			cancelPendingFocusWait = cancel;
			observer.observe(shell, {
				subtree: true,
				childList: true,
				attributes: true,
				attributeFilter: ['data-initial-state']
			});
			settle();
		});
	}

	function destinationRoute(destination: Destination) {
		return document.querySelector<HTMLElement>(`[data-destination-root="${destination}"]`);
	}

	function isDestinationReady(route: HTMLElement) {
		return route.dataset.initialState === 'ready';
	}

	function prepareControlIds(route: HTMLElement, destination: Destination) {
		focusableControls(route).forEach((control) => ensureControlId(control, destination));
	}

	function ensureControlId(control: HTMLElement, destination: Destination) {
		const identity = control.dataset.destinationFocus;
		if (identity) {
			const variant = control.dataset.destinationVariant;
			control.id = `pksx-${destination}-${identity}${variant ? `-${variant}` : ''}`;
			return control.id;
		}
		if (control.id) return control.id;
		return null;
	}

	function rememberControl(destination: Destination, control: HTMLElement, id: string) {
		const captured = captureDestinationFocus(
			control,
			id,
			destinationFocus.get(destination) ?? null
		);
		if (captured) destinationFocus.set(destination, captured);
	}

	function resolveRememberedControl(route: HTMLElement, destination: Destination) {
		const remembered = destinationFocus.get(destination);
		if (!remembered) return null;
		return resolveDestinationFocus(route, remembered);
	}

	function fallbackControl(route: HTMLElement, destination: Destination) {
		const requested =
			Array.from(route.querySelectorAll<HTMLElement>('[data-destination-initial]')).find(
				isFocusableTarget
			) ?? null;
		if (isFocusableTarget(requested)) return requested;
		if (destination === 'boxes') {
			const firstSlot =
				route
					.querySelector<HTMLElement>('#box-grid')
					?.querySelector<HTMLElement>('[id$="-slot-0"]') ?? null;
			if (isFocusableTarget(firstSlot)) return firstSlot;
		}
		return focusableControls(route).find(isFocusableTarget) ?? null;
	}

	function focusableControls(route: HTMLElement) {
		return Array.from(
			route.querySelectorAll<HTMLElement>(
				'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]):not([type="file"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [data-destination-focus]'
			)
		);
	}

	function controllerNavigation() {
		if (typeof navigator === 'undefined' || typeof requestAnimationFrame === 'undefined') {
			return;
		}

		const nativeHeld = new SvelteSet<ControllerKey>();
		const nativeDiscretePressed = new SvelteSet<ControllerKey>();
		let nativeControllerId: string | null = null;
		let previousPressed = new SvelteSet<ControllerKey>();
		const repeatAt = new SvelteMap<ControllerKey, number>();
		let frame = 0;
		const repeatDelay = 280;
		const repeatInterval = 110;
		const repeatFrameLead = 5;
		const nativePlatform = Capacitor.isNativePlatform();

		const dispatchKey = dispatchControllerKey;

		const handleNativeInput = (event: Event) => {
			const detail = (event as CustomEvent<NativeControllerInput>).detail;
			if (!detail || !isControllerKey(detail.key)) return;

			nativeControllerId = detail.id || 'Controller';
			if (detail.discrete) {
				if (!detail.pressed) {
					nativeDiscretePressed.delete(detail.key);
				} else if (!nativeDiscretePressed.has(detail.key)) {
					nativeDiscretePressed.add(detail.key);
					dispatchKey(detail.key);
				}
				return;
			}

			if (!detail.pressed) {
				nativeHeld.delete(detail.key);
				return;
			}

			// Dispatch held directions immediately; the frame loop only owns key repeat.
			if (!nativeHeld.has(detail.key)) {
				nativeHeld.add(detail.key);
				previousPressed.add(detail.key);
				repeatAt.set(detail.key, performance.now() + repeatDelay - repeatFrameLead);
				dispatchKey(detail.key);
			}
		};

		const handleNativeConnection = (event: Event) => {
			const detail = (event as CustomEvent<NativeControllerConnection>).detail;
			nativeHeld.clear();
			nativeDiscretePressed.clear();
			previousPressed.clear();
			repeatAt.clear();
			nativeControllerId = detail?.id || 'Controller';
		};

		const read = (time: number) => {
			frame = requestAnimationFrame(read);

			// The native bridge is authoritative once seen; on iOS the same controller
			// also surfaces through the Gamepad API and would double every press.
			let gamepad: Gamepad | null = null;
			if (!nativePlatform && nativeControllerId === null) {
				try {
					gamepad = navigator.getGamepads?.().find((pad) => pad) ?? null;
				} catch {
					gamepad = null;
				}
			}

			if (!gamepad && nativeHeld.size === 0 && previousPressed.size === 0) return;
			const pressed = new SvelteSet<ControllerKey>([
				...nativeHeld,
				...(gamepad ? readGamepadKeys(gamepad) : [])
			]);

			for (const key of pressed) {
				const firstPress = !previousPressed.has(key);
				const nextRepeat = repeatAt.get(key) ?? 0;
				if (firstPress || (isRepeatable(key) && time >= nextRepeat)) {
					dispatchKey(key);
					const followingRepeat = nextRepeat + repeatInterval;
					repeatAt.set(
						key,
						firstPress || followingRepeat <= time
							? time + (firstPress ? repeatDelay - repeatFrameLead : repeatInterval)
							: followingRepeat
					);
				}
			}

			for (const key of previousPressed) {
				if (!pressed.has(key)) repeatAt.delete(key);
			}
			previousPressed = pressed;
		};

		window.addEventListener('pksxcontroller', handleNativeInput);
		window.addEventListener('pksxcontrollerconnection', handleNativeConnection);
		frame = requestAnimationFrame(read);

		return () => {
			window.removeEventListener('pksxcontroller', handleNativeInput);
			window.removeEventListener('pksxcontrollerconnection', handleNativeConnection);
			cancelAnimationFrame(frame);
		};
	}

	function isRepeatable(key: ControllerKey) {
		return key.startsWith('Arrow');
	}

	function isControllerKey(key: string): key is ControllerKey {
		return [
			'ArrowUp',
			'ArrowDown',
			'ArrowLeft',
			'ArrowRight',
			'Enter',
			'Escape',
			'PageUp',
			'PageDown',
			'Select',
			'Menu',
			'x',
			'y'
		].includes(key);
	}

	type NativeControllerInput = {
		key: string;
		pressed: boolean;
		discrete?: boolean;
		id?: string;
	};

	type NativeControllerConnection = {
		id?: string;
	};
</script>

<LinkedSaveDiscovery />
<Seo pathname={page.url.pathname} />

<svelte:head>
	<link rel="icon" type="image/png" href="/icons/icon-192.png" />
	<link rel="manifest" href="/manifest.webmanifest" />
	<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
	<meta name="theme-color" content="#2a241c" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
</svelte:head>

<main
	class={[
		'app-shell',
		'pksx-density',
		theme.dark && 'dark',
		(summonedWorkflow.active?.kind === 'backup-browser' ||
			quickSearchOpen ||
			saveFileLegalityReportOpen) &&
			'takeover-active'
	]}
	aria-label="PKSX"
	onfocusin={handleShellFocusIn}
	{@attach controllerNavigation}
	{@attach controllerFocusSystem}
	{@attach trackControllerConnection}
	{@attach heightBandLock}
>
	{@render children()}

	{#if !summonedWorkflow.active && !appChrome.carryActive}
		<button
			id="main-menu-opener"
			data-pksx-control-category="icon-only"
			class="main-menu-opener"
			type="button"
			tabindex="-1"
			aria-label="Open Main Menu"
			onpointerdown={(event) => event.preventDefault()}
			onclick={() => void openMainMenu()}
		>
			<svg class="main-menu-icon" aria-hidden="true" viewBox="3 3 18 18">
				<path d="M4 6h16M4 12h16M4 18h16" />
			</svg>
		</button>
	{/if}

	{#if mainMenuOpen}
		<MainMenu
			entries={mainMenuEntries}
			activeDestination={activeRoute}
			activeIndex={mainMenuIndex}
			onFocusEntry={(index) => (mainMenuIndex = index)}
			onSelectEntry={(entry) => void selectMainMenuEntry(entry)}
			onClose={closeMainMenu}
		/>
	{:else if summonedWorkflow.active?.kind === 'backup-browser'}
		<BackupBrowser />
	{:else if quickSearchOpen && quickSearchSaveFile}
		<QuickSearch
			saveFile={quickSearchSaveFile}
			onSelect={selectQuickSearchResult}
			onClose={closeQuickSearch}
		/>
	{:else if saveFileLegalityReportOpen && saveFileLegalityReport.fileName}
		<SaveFileLegalityReport
			fileName={saveFileLegalityReport.fileName}
			state={saveFileLegalityReport.state}
			onRun={saveFileLegalityReport.run}
			onPreviewFixes={saveFileLegalityReport.previewFixes}
			onApplyFixes={saveFileLegalityReport.applyFixes}
			onCancel={saveFileLegalityReport.cancel}
			onClose={saveFileLegalityReport.close}
			onJumpToSlot={saveFileLegalityReport.jumpToSlot}
			onOpenPokemonReport={saveFileLegalityReport.openPokemonReport}
		/>
	{/if}

	<ToastRegion toasts={toastHost.toasts} />
	{#if controllerConnection.connected}
		<ControllerGuide hints={controllerGuide} />
	{/if}
</main>
<AppUpdatePrompt />

<style>
	.main-menu-opener {
		position: fixed;
		z-index: 400;
		top: calc(var(--pksx-safe-area-top) + var(--pksx-space-2, 8px));
		right: calc(var(--pksx-safe-area-right) + var(--pksx-space-2, 8px));
		width: var(--pksx-control-height);
		height: var(--pksx-control-height);
		display: grid;
		place-items: center;
		padding: 0;
		border: var(--pksx-border-width, 1px) solid var(--pksx-color-border-strong);
		border-radius: 50%;
		background: var(--pksx-color-surface-panel);
		box-shadow: var(--pksx-shadow-raised);
		color: var(--pksx-color-accent-primary);
		cursor: pointer;
		transition: transform 120ms var(--pksx-ease-out);
	}

	.main-menu-opener:hover,
	.main-menu-opener:active {
		background: var(--pksx-color-accent-wash);
	}

	.main-menu-opener:active {
		transform: scale(0.97);
	}

	.main-menu-icon {
		width: var(--pksx-icon-size, 16px);
		height: var(--pksx-icon-size, 16px);
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
</style>
