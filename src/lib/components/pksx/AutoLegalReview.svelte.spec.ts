import { mount, unmount } from 'svelte';
import { afterEach, expect, test } from 'vitest';
import AutoLegalReview from './AutoLegalReview.svelte';

let component: ReturnType<typeof mount> | null = null;

afterEach(async () => {
	if (component) await unmount(component);
	component = null;
	document.body.replaceChildren();
});

const report = {
	legal: true,
	judgement: 'Legal',
	summary: '',
	fixableProblems: [],
	warnings: [],
	messages: []
};

test('warns and names the encounter changes of a candidate', () => {
	component = mount(AutoLegalReview, {
		target: document.body,
		props: {
			pokemonLabel: 'PIKACHU',
			state: {
				status: 'ready',
				preview: {
					status: 'repaired',
					method: 'automod',
					reason: null,
					token: 'auto-legal:1',
					changes: [
						{ field: 'PID', before: '00000000', after: '7A523F07' },
						{ field: 'Hatched from an Egg', before: 'No', after: 'Yes' },
						{ field: 'Origin Game', before: 'MN', after: 'UM' },
						{ field: 'Met Location', before: 'None', after: 'Paniola Ranch' }
					],
					source: { ...report, legal: false },
					candidate: report,
					candidateBytesBase64: null,
					elapsedMilliseconds: 1
				}
			}
		}
	});
	const warning = document.querySelector('[data-auto-legal-encounter-warning]')?.textContent;
	expect(warning).toContain('Warning: this candidate changes where the Pokemon came from.');
	expect(warning).toContain('It becomes hatched from an Egg.');
	expect(warning).toContain('Origin Game: MN → UM');
	expect(warning).toContain('Met Location: None → Paniola Ranch');
	expect(warning).not.toContain('PID');
});
