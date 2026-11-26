import type { StoredSaveFile } from '../saves';
import {
	focusActionCommand,
	type ControllerFocus,
	type NavigationAction,
	type SlotFocus
} from '../box-navigation';

export type SummonedWorkflowKind =
	| 'slot-menu'
	| 'virtual-record-menu'
	| 'recently-deleted-menu'
	| 'recently-deleted-confirmation'
	| 'box-menu'
	| 'main-menu'
	| 'quick-search'
	| 'save-file-menu'
	| 'save-file-delete'
	| 'save-file-rename'
	| 'storage-backup-menu'
	| 'add-saves-menu'
	| 'save-file-chooser'
	| 'save-import-match'
	| 'storage-backup-confirmation'
	| 'source-picker'
	| 'box-picker'
	| 'storage-batch'
	| 'selection-actions'
	| 'storage-box-organizer'
	| 'clear-slot-confirmation'
	| 'pokemon-editor'
	| 'pokemon-actions'
	| 'legality-report'
	| 'save-file-legality-report'
	| 'backup-browser'
	| 'trade-with-switch'
	| 'folder-import';

export type SummonedWorkflowLauncher =
	| {
			type: 'slot';
			id: string;
			paneId: string;
			box: number | null;
			focus: SlotFocus;
	  }
	| {
			type: 'control';
			id: string;
	  };

export type SummonedWorkflow = {
	launcher: SummonedWorkflowLauncher;
	returnTo: SummonedWorkflow | null;
} & (
	| { kind: 'backup-browser'; backupOwner: StoredSaveFile }
	| { kind: SummonedWorkflowKind; backupOwner?: never }
);

export type SummonedWorkflowLaunch =
	| [kind: 'backup-browser', launcher: SummonedWorkflowLauncher, backupOwner: StoredSaveFile]
	| [kind: SummonedWorkflowKind, launcher: SummonedWorkflowLauncher];

export type SummonedWorkflowOwner = {
	active: SummonedWorkflow | null;
};

export type SlotMenuDispatch = {
	focus: ControllerFocus;
	effect: 'none' | 'activate' | 'dismiss';
};

export function createSummonedWorkflowOwner(): SummonedWorkflowOwner {
	return { active: null };
}

export function openSummonedWorkflow(
	owner: SummonedWorkflowOwner,
	...[kind, launcher, backupOwner]: SummonedWorkflowLaunch
): SummonedWorkflowOwner {
	if (owner.active) return owner;
	const active: SummonedWorkflow = backupOwner
		? { kind: 'backup-browser', launcher, returnTo: null, backupOwner }
		: { kind, launcher, returnTo: null };
	return { active };
}

export function openRelatedSummonedWorkflow(
	owner: SummonedWorkflowOwner,
	kind: SummonedWorkflowKind,
	launcher: SummonedWorkflowLauncher
): SummonedWorkflowOwner {
	return { active: { kind, launcher, returnTo: owner.active } };
}

export function dismissSummonedWorkflow(owner: SummonedWorkflowOwner): {
	owner: SummonedWorkflowOwner;
	returnLauncher: SummonedWorkflowLauncher | null;
} {
	if (!owner.active) {
		return { owner, returnLauncher: null };
	}

	return {
		owner: { active: owner.active.returnTo },
		returnLauncher: owner.active.launcher
	};
}

export function remapSummonedWorkflowLaunchers(
	owner: SummonedWorkflowOwner,
	map: (launcher: SummonedWorkflowLauncher) => SummonedWorkflowLauncher
): SummonedWorkflowOwner {
	const remap = (workflow: SummonedWorkflow | null): SummonedWorkflow | null =>
		workflow && {
			...workflow,
			launcher: map(workflow.launcher),
			returnTo: remap(workflow.returnTo)
		};
	return { active: remap(owner.active) };
}

export function closeSummonedWorkflows(): SummonedWorkflowOwner {
	return createSummonedWorkflowOwner();
}

export function dispatchSlotMenuAction(
	focus: ControllerFocus,
	action: NavigationAction,
	commandCount: number
): SlotMenuDispatch {
	const count = Math.max(1, commandCount);
	const index = focus.zone === 'actions' ? focus.index : 0;

	switch (action) {
		case 'left':
		case 'up':
			return { focus: focusActionCommand(index - 1, count), effect: 'none' };
		case 'right':
		case 'down':
			return { focus: focusActionCommand(index + 1, count), effect: 'none' };
		case 'confirm':
			return {
				focus: focusActionCommand(index, count),
				effect: index === count - 1 ? 'dismiss' : 'activate'
			};
		case 'back':
			return { focus: focusActionCommand(index, count), effect: 'dismiss' };
		case 'previousBox':
		case 'nextBox':
		case 'sourceAction':
		case 'carryMode':
			return { focus: focusActionCommand(index, count), effect: 'none' };
	}
}

export function isDestinationInputSuspended(owner: SummonedWorkflowOwner): boolean {
	return owner.active !== null;
}

export function isSummonedWorkflowPresented(
	owner: SummonedWorkflowOwner,
	kind: SummonedWorkflowKind
): boolean {
	return findWorkflow(owner.active, (workflow) => workflow.kind === kind) !== null;
}

export function getLaunchingSlot(
	owner: SummonedWorkflowOwner
): Extract<SummonedWorkflowLauncher, { type: 'slot' }> | null {
	for (let current = owner.active; current; current = current.returnTo) {
		if (current.launcher.type === 'slot') return current.launcher;
	}

	return null;
}

function findWorkflow(
	workflow: SummonedWorkflow | null,
	predicate: (workflow: SummonedWorkflow) => boolean
): SummonedWorkflow | null {
	for (let current = workflow; current; current = current.returnTo) {
		if (predicate(current)) return current;
	}

	return null;
}
