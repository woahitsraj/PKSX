import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, test } from 'vitest';
import { appChrome } from '$lib/pksx/app-chrome.svelte';
import type { AutoLegalState } from '$lib/pksx/pokemon-actions';
import LegalityReportDialog from './LegalityReportDialog.svelte';

let component: ReturnType<typeof mount> | null = null;

afterEach(async () => {
	if (component) await unmount(component);
	component = null;
	document.body.replaceChildren();
});

const report = {
	legal: false,
	judgement: 'Illegal',
	summary: 'This Pokemon has legality issues.',
	fixableProblems: [],
	warnings: [],
	messages: []
};

test('tells the Controller Guide that B cancels a running Auto Legal search', () => {
	const props = $state({ autoLegal: { status: 'loading' } as AutoLegalState });
	const noop = () => {};
	component = mount(LegalityReportDialog, {
		target: document.body,
		props: {
			state: { status: 'ready', location: 'Box 1', pokemonLabel: 'PIKACHU', report },
			actionState: { status: 'idle' },
			get autoLegal() {
				return props.autoLegal;
			},
			onApplyFix: noop,
			onApplyAllFixes: noop,
			onAutoLegal: noop,
			onApplyAutoLegal: noop,
			onLeaveAutoLegal: noop,
			onClose: noop
		}
	});
	flushSync();
	expect(appChrome.takeoverBack).toBe('Cancel');
	expect(document.getElementById('auto-legal-back')?.textContent?.trim()).toBe('Cancel');

	props.autoLegal = { status: 'idle' };
	flushSync();
	expect(appChrome.takeoverBack).toBeNull();
});
