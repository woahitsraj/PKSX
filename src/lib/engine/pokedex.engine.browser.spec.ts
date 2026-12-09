import { expect, test } from 'vitest';
import { createPkhexEngine } from './pkhex-engine';
import type { PokedexEdit } from './types';

const enginePromise = createPkhexEngine();

const fixtures = import.meta.glob('../../../test-fixtures/save-files/**/*.{sav,gci,bin}', {
	query: '?url',
	import: 'default',
	eager: true
});
const cases = [
	['pkmds-blazor/pokemon-red.sav', 151],
	['pkmds-blazor/pokemon-blue.sav', 151],
	['pkmds-blazor/pokemon-yellow.sav', 151],
	['pkhex-avalonia/gen2-gold.sav', 251],
	['pkmds-blazor/pokemon-silver.sav', 251],
	['pkmds-blazor/pokemon-crystal-jp.sav', 251],
	['pkmds-blazor/pokemon-ruby.sav', 386],
	['pkmds-blazor/pokemon-sapphire.sav', 386],
	['bl1ndbeholder-pokemon-saves/emerald-011020251345.sav', 386],
	['pkmds-blazor/pokemon-firered.sav', 386],
	['pkmds-blazor/pokemon-leafgreen.sav', 386],
	['pkmds-blazor/pokemon-box-ruby-sapphire.gci', 0],
	['bl1ndbeholder-pokemon-saves/colosseum/011020251345.gci', 0],
	['libpkmn-test-files/pokemon-xd.gci', 0],
	['pkhex-avalonia/gen4-diamond.sav', 493],
	['pkmds-blazor/pokemon-pearl.sav', 493],
	['minna-pokemon-saves/pokemon-soulsilver.sav', 493],
	['pkmds-blazor/pokemon-black.sav', 649],
	['minna-pokemon-saves/pokemon-black-2.sav', 649],
	['bl1ndbeholder-pokemon-saves/x/011020252224.sav', 721],
	['pkmds-blazor/pokemon-y.sav', 721],
	['pkhex-avalonia/gen6-omega-ruby.sav', 721],
	['pkmds-blazor/pokemon-alpha-sapphire.sav', 721],
	['pkmds-blazor/pokemon-sun.sav', 802],
	['bl1ndbeholder-pokemon-saves/moon/011020252257.sav', 802],
	['bl1ndbeholder-pokemon-saves/ultra-sun/011020252224.sav', 807],
	['bl1ndbeholder-pokemon-saves/ultra-moon/011020252224.sav', 807]
] as const;

for (const [file, count] of cases) {
	test(`Pokedex capabilities and export round trip: ${file}`, async () => {
		const url = fixtures[`../../../test-fixtures/save-files/${file}`];
		if (typeof url !== 'string') throw new Error(`Missing ${file}`);
		const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
		const engine = await enginePromise;
		const loaded = await engine.loadSaveWorkspace(bytes, file, 0);
		expect(loaded.ok).toBe(true);
		if (!loaded.ok) return;
		const dex = loaded.value.saveFile?.pokedex;
		expect(dex?.status).toBe(count ? 'available' : 'unavailable');
		expect(dex?.species).toHaveLength(count);
		if (!dex) throw new Error('Missing capabilities');
		if (!count) {
			expect(dex.reason).toBeTruthy();
			const rejected = await engine.applySaveFileEditOperation(
				bytes,
				file,
				{ pokedex: { kind: 'seen', species: 1, seen: true } },
				0
			);
			expect(rejected.ok).toBe(false);
			const bulk = await engine.applySaveFileEditOperation(
				bytes,
				file,
				{ pokedex: { kind: 'all-seen' } },
				0
			);
			expect(bulk.ok).toBe(false);
			return;
		}
		expect(dex.fields.map((f) => [f.key, f.species])).toEqual(
			count === 151
				? []
				: count === 251
					? [
							['unown-first', 201],
							['unown-unlocked', 201]
						]
					: count === 386
						? [
								['national', null],
								['unown-pid', 201],
								['spinda-pid', 327]
							]
						: count === 493
							? [
									['national', null],
									...(file.includes('soulsilver') ? [] : [['upgrade', null]]),
									['spinda-pid', 327]
								]
							: count === 649 || count === 721
								? [
										['national', null],
										['national-mode', null],
										['opens-on', null],
										['spinda-pid', 327],
										// Omega Ruby and Alpha Sapphire also count each species seen and obtained.
										...(/ruby|sapphire/.test(file)
											? Array.from({ length: 721 }, (_, i) => [
													[`seen-count-${i + 1}`, i + 1],
													[`obtained-count-${i + 1}`, i + 1]
												]).flat()
											: [])
									]
								: [
										['national', null],
										['last-viewed', null],
										...[0, 1, 2, 3].map((i) => [`spinda-pid-${i}`, 327])
									]
		);
		expect(Boolean(dex.flagSets)).toBe(count > 386);
		for (const [kind, flag, other] of [
			['all-seen', 'seen', 'caught'],
			['all-caught', 'caught', 'seen']
		] as const) {
			const bulk = await engine.applySaveFileEditOperation(bytes, file, { pokedex: { kind } }, 0);
			expect(bulk.ok).toBe(true);
			if (!bulk.ok) return;
			const marked = bulk.value.workspace.saveFile?.pokedex?.species ?? [];
			expect(marked.filter((s) => s[flag])).toHaveLength(count);
			expect(marked.map((s) => s[other])).toEqual(dex.species.map((s) => s[other]));
			expect(bulk.value.mutated).toBe(dex.species.some((s) => !s[flag]));
			const again = await engine.applySaveFileEditOperation(
				bulk.value.bytes,
				file,
				{ pokedex: { kind } },
				0
			);
			expect(again.ok).toBe(true);
			if (!again.ok) return;
			expect(again.value.mutated).toBe(false);
			expect(again.value.bytes).toEqual(bulk.value.bytes);
		}
		const before = dex.species[0];
		const seenEdit = await engine.applySaveFileEditOperation(
			bytes,
			file,
			{ pokedex: { kind: 'seen', species: 1, seen: !before.seen } },
			0
		);
		expect(seenEdit.ok).toBe(true);
		if (!seenEdit.ok) return;
		const changed = await engine.applySaveFileEditOperation(
			seenEdit.value.bytes,
			file,
			{ pokedex: { kind: 'caught', species: 1, caught: !before.caught } },
			0
		);
		expect(changed.ok).toBe(true);
		if (!changed.ok) return;
		const exported = await engine.serializeSave(changed.value.bytes, file);
		expect(exported.ok).toBe(true);
		if (!exported.ok) return;
		const reread = await engine.loadSaveWorkspace(
			Uint8Array.from(atob(exported.value.bytesBase64), (c) => c.charCodeAt(0)),
			file,
			0
		);
		expect(reread.ok).toBe(true);
		if (reread.ok)
			expect(reread.value.saveFile?.pokedex?.species[0]).toMatchObject({
				seen: !before.seen,
				caught: !before.caught
			});
		const nationalDex = dex.fields.find((field) => field.key === 'national');
		if (nationalDex) {
			if (file.includes('emerald-')) expect(nationalDex.value).toBe(0);
			const baseline = await engine.serializeSave(bytes, file);
			expect(baseline.ok).toBe(true);
			if (!baseline.ok) return;
			const unchanged = await engine.applySaveFileEditOperation(
				bytes,
				file,
				{ pokedex: { kind: 'field', field: nationalDex.key, value: nationalDex.value } },
				0
			);
			expect(unchanged.ok).toBe(true);
			if (!unchanged.ok) return;
			expect(unchanged.value.mutated).toBe(false);
			expect(unchanged.value.bytes).toEqual(
				Uint8Array.from(atob(baseline.value.bytesBase64), (c) => c.charCodeAt(0))
			);
		}
		for (const field of dex.fields.filter((f) => !f.key.includes('count-') || f.species === 25)) {
			const value = field.value === field.max ? field.min : field.max;
			const result = await engine.applySaveFileEditOperation(
				bytes,
				file,
				{ pokedex: { kind: 'field', field: field.key, value } },
				0
			);
			expect(result.ok).toBe(true);
			if (result.ok)
				expect(
					result.value.workspace.saveFile?.pokedex?.fields.find((f) => f.key === field.key)?.value
				).toBe(value);
		}
		const rejected = await engine.applySaveFileEditOperation(
			bytes,
			file,
			{ pokedex: { kind: 'caught', species: count + 1, caught: true } },
			0
		);
		expect(rejected.ok).toBe(false);
	}, 60_000);
}

// One representative save per block layout: the flags each game reports, and one edit of each kind.
for (const [file, absent, present] of [
	['pkhex-avalonia/gen4-diamond.sav', [479, 'Form seen'], [422, 'First seen form is East']],
	['minna-pokemon-saves/pokemon-soulsilver.sav', [1, 'Korean'], [172, 'Form seen: Spiky']],
	['pkmds-blazor/pokemon-black.sav', [641, 'Form seen'], [201, 'Form displayed shiny: A']],
	['minna-pokemon-saves/pokemon-black-2.sav', [494, 'Language'], [641, 'Form seen: Therian']],
	[
		'pkmds-blazor/pokemon-y.sav',
		[650, 'earlier generation'],
		[1, 'Caught in an earlier generation']
	],
	[
		'pkhex-avalonia/gen6-omega-ruby.sav',
		[1, 'earlier generation'],
		[351, 'Form seen shiny: Rainy']
	],
	['pkmds-blazor/pokemon-sun.sav', [745, '(Dusk)'], [20, 'Seen: female (Alola)']],
	[
		'bl1ndbeholder-pokemon-saves/ultra-sun/011020252224.sav',
		[722, 'Form'],
		[745, 'Displayed: female (Dusk)']
	]
] as const) {
	test(`Pokedex gender, form and language flags: ${file}`, async () => {
		const url = fixtures[`../../../test-fixtures/save-files/${file}`];
		if (typeof url !== 'string') throw new Error(`Missing ${file}`);
		let bytes: Uint8Array = new Uint8Array(await (await fetch(url)).arrayBuffer());
		const engine = await enginePromise;
		const loaded = await engine.loadSaveWorkspace(bytes, file, 0);
		if (!loaded.ok) throw new Error(loaded.error.message);
		let dex = loaded.value.saveFile?.pokedex;
		const labels = (id: number) => {
			const set = dex?.species[id - 1].flagSet;
			return typeof set === 'number' ? (dex?.flagSets?.[set] ?? []) : [];
		};
		expect(labels(absent[0]).filter((label) => label.includes(absent[1]))).toEqual([]);
		expect(labels(present[0]).some((label) => label.startsWith(present[1]))).toBe(true);
		const gen4 = dex?.species.length === 493;
		// PKHeX orders German and Italian differently in each generation's language block.
		expect(labels(25).filter((label) => /German|Italian/.test(label))).toEqual(
			gen4 ? ['Language: German', 'Language: Italian'] : ['Language: Italian', 'Language: German']
		);
		const edits = [
			[present[0], labels(present[0]).findIndex((label) => label.startsWith(present[1]))],
			[25, labels(25).indexOf('Language: French')],
			[25, labels(25).indexOf(gen4 ? 'Second seen gender is female' : 'Seen: shiny female')]
		];
		const expected = edits.map(([id, flag]) => {
			expect(flag).toBeGreaterThanOrEqual(0);
			return dex?.species[id - 1].flags?.[flag] !== '1';
		});
		for (const [index, [species, flag]] of edits.entries()) {
			const edit = { pokedex: { kind: 'flag', species, flag, on: expected[index] } } as const;
			const result = await engine.applySaveFileEditOperation(bytes, file, edit, 0);
			if (!result.ok) throw new Error(result.error.message);
			expect(result.value.mutated).toBe(true);
			const again = await engine.applySaveFileEditOperation(result.value.bytes, file, edit, 0);
			expect(again.ok && !again.value.mutated).toBe(true);
			bytes = result.value.bytes;
		}
		const exported = await engine.serializeSave(bytes, file);
		if (!exported.ok) throw new Error(exported.error.message);
		const reread = await engine.loadSaveWorkspace(
			Uint8Array.from(atob(exported.value.bytesBase64), (c) => c.charCodeAt(0)),
			file,
			0
		);
		if (!reread.ok) throw new Error(reread.error.message);
		const before = dex;
		dex = reread.value.saveFile?.pokedex;
		for (const [index, [id, flag]] of edits.entries())
			expect(dex?.species[id - 1].flags?.[flag]).toBe(expected[index] ? '1' : '0');
		// Every flag outside the edited species keeps its imported value.
		const touched = new Set(edits.map(([id]) => id));
		expect(dex?.species.filter((s) => !touched.has(s.id)).map((s) => s.flags)).toEqual(
			before?.species.filter((s) => !touched.has(s.id)).map((s) => s.flags)
		);
		const rejected = await engine.applySaveFileEditOperation(
			bytes,
			file,
			{ pokedex: { kind: 'flag', species: 25, flag: 999, on: true } },
			0
		);
		expect(rejected.ok).toBe(false);
	}, 60_000);
}

async function openDex(file: string) {
	const url = fixtures[`../../../test-fixtures/save-files/${file}`];
	if (typeof url !== 'string') throw new Error(`Missing ${file}`);
	let bytes: Uint8Array = new Uint8Array(await (await fetch(url)).arrayBuffer());
	const engine = await enginePromise;
	const loaded = await engine.loadSaveWorkspace(bytes, file, 0);
	if (!loaded.ok) throw new Error(loaded.error.message);
	let dex = loaded.value.saveFile?.pokedex;
	const labels = (id: number) => dex?.flagSets?.[dex.species[id - 1].flagSet ?? -1] ?? [];
	return {
		labels,
		on: (id: number) => labels(id).filter((_, i) => dex?.species[id - 1].flags?.[i] === '1'),
		caught: (id: number) => dex?.species[id - 1].caught,
		field: (key: string) => dex?.fields.find((f) => f.key === key),
		bytes: () => bytes,
		async edit(pokedex: PokedexEdit) {
			const result = await engine.applySaveFileEditOperation(bytes, file, { pokedex }, 0);
			if (!result.ok) return false;
			bytes = result.value.bytes;
			dex = result.value.workspace.saveFile?.pokedex;
			return true;
		},
		async flag(id: number, label: string, on: boolean) {
			const flag = labels(id).indexOf(label);
			expect(await this.edit({ kind: 'flag', species: id, flag, on })).toBe(true);
		}
	};
}

test.each([
	['pkmds-blazor/pokemon-y.sav', 'Caught in an earlier generation'],
	['pkmds-blazor/pokemon-alpha-sapphire.sav', null],
	['bl1ndbeholder-pokemon-saves/ultra-sun/011020252224.sav', null]
])(
	'Seen off clears Displayed as PKHeX does: %s',
	async (file, earlier) => {
		const dex = await openDex(file);
		const displayed = () => dex.on(25).filter((label) => label.startsWith('Displayed: '));
		const base = displayed();
		const seen = dex.labels(25).filter((label) => /^Seen: [^(]*$/.test(label));
		for (const label of seen) await dex.flag(25, label, true);
		if (!base.length) await dex.flag(25, 'Displayed: female', true);
		if (earlier) await dex.flag(25, earlier, true);
		// The last Seen flag takes Displayed with it, and an earlier one does not.
		for (const label of seen.slice(1)) await dex.flag(25, label, false);
		expect(displayed()).not.toEqual([]);
		await dex.flag(25, seen[0], false);
		expect(displayed()).toEqual([]);
		if (earlier) expect(dex.on(25)).toContain(earlier);
		await dex.edit({ kind: 'seen', species: 25, seen: true });
		expect(displayed()).toHaveLength(1);
		await dex.edit({ kind: 'seen', species: 25, seen: false });
		expect(displayed()).toEqual([]);
		if (earlier) expect(dex.on(25)).not.toContain(earlier);
		if (dex.field('seen-count-25')) expect(dex.field('seen-count-25')?.value).toBe(0);
	},
	60_000
);

test.each([
	['pkmds-blazor/pokemon-sun.sav', 105, false],
	['bl1ndbeholder-pokemon-saves/ultra-sun/011020252224.sav', 105, true]
])(
	'Generation 7 values and form entries: %s',
	async (file, marowak, totem) => {
		const dex = await openDex(file);
		const large = (id: number) => dex.labels(id).some((label) => label.endsWith('(Large)'));
		// PKHeX's form table gives Raticate a Totem bit in every game, and Marowak only in Ultra Sun and Ultra Moon.
		expect([large(20), large(marowak)]).toEqual([true, totem]);
		expect(dex.labels(678)).toContain('Seen: female');
		expect(dex.labels(678).join()).not.toContain('♀');
		const viewed = dex.field('last-viewed');
		expect([viewed?.min, viewed?.max]).toEqual([viewed?.value, viewed?.value]);
		const other = (viewed?.value ?? 0) + 1;
		expect(await dex.edit({ kind: 'field', field: 'last-viewed', value: other })).toBe(false);
		const values = [11, 22, 33, 4294967295];
		for (const [i, value] of values.entries())
			await dex.edit({ kind: 'field', field: `spinda-pid-${i}`, value });
		const engine = await enginePromise;
		const exported = await engine.serializeSave(dex.bytes(), file);
		if (!exported.ok) throw new Error(exported.error.message);
		const reread = await engine.loadSaveWorkspace(
			Uint8Array.from(atob(exported.value.bytesBase64), (c) => c.charCodeAt(0)),
			file,
			0
		);
		if (!reread.ok) throw new Error(reread.error.message);
		const fields = reread.value.saveFile?.pokedex?.fields ?? [];
		expect(fields.filter((f) => f.species === 327).map((f) => f.value)).toEqual(values);
	},
	60_000
);

test.each([
	'bl1ndbeholder-pokemon-saves/x/011020252224.sav',
	'pkmds-blazor/pokemon-alpha-sapphire.sav',
	'pkmds-blazor/pokemon-sun.sav',
	'bl1ndbeholder-pokemon-saves/ultra-sun/011020252224.sav'
])(
	'Seen off also clears Caught: %s',
	async (file) => {
		const dex = await openDex(file);
		const seen = () => dex.on(25).filter((label) => /^Seen: [^(]*$/.test(label));
		for (const last of ['species', 'flag']) {
			await dex.edit({ kind: 'seen', species: 25, seen: true });
			await dex.edit({ kind: 'caught', species: 25, caught: true });
			expect([seen().length > 0, dex.caught(25)]).toEqual([true, true]);
			if (last === 'species') await dex.edit({ kind: 'seen', species: 25, seen: false });
			else for (const label of seen()) await dex.flag(25, label, false);
			expect([seen(), dex.caught(25)]).toEqual([[], false]);
		}
	},
	60_000
);

test.each([
	'pkmds-blazor/pokemon-sun.sav',
	'bl1ndbeholder-pokemon-saves/ultra-sun/011020252224.sav'
])(
	'Generation 7 Seen off clears every form entry: %s',
	async (file) => {
		const dex = await openDex(file);
		const state = /^(Seen|Displayed): /;
		for (const label of dex.labels(6).filter((label) => state.test(label)))
			await dex.flag(6, label, true);
		await dex.edit({ kind: 'caught', species: 6, caught: true });
		expect(dex.on(6).filter((label) => label.includes('(Mega X)'))).not.toEqual([]);
		const count = file.includes('ultra') ? 807 : 802;
		const others = () =>
			Array.from({ length: count }, (_, i) => (i === 5 ? '' : dex.on(i + 1).join()));
		const before = others();
		await dex.edit({ kind: 'seen', species: 6, seen: false });
		expect([dex.on(6).filter((label) => state.test(label)), dex.caught(6)]).toEqual([[], false]);
		expect(others()).toEqual(before);
	},
	60_000
);

// Let's Go is not a main-series Generation 7 save: Kanto plus Meltan and Melmetal, and size records.
for (const file of [
	'pkmds-blazor/pokemon-lets-go-pikachu.bin',
	'raj-pokemon-save-backups/switch/pokemon-lets-go-eevee-2025-03-24-savedata.bin'
]) {
	test(`Let's Go Pokedex: ${file}`, async () => {
		const url = fixtures[`../../../test-fixtures/save-files/${file}`];
		if (typeof url !== 'string') throw new Error(`Missing ${file}`);
		let bytes: Uint8Array = new Uint8Array(await (await fetch(url)).arrayBuffer());
		const engine = await enginePromise;
		const load = async (from: Uint8Array) => {
			const loaded = await engine.loadSaveWorkspace(from, file, 0);
			if (!loaded.ok) throw new Error(loaded.error.message);
			const dex = loaded.value.saveFile?.pokedex;
			if (dex?.status !== 'available') throw new Error('Pokedex unavailable');
			return dex;
		};
		const apply = async (edit: PokedexEdit, mutated = true) => {
			const result = await engine.applySaveFileEditOperation(bytes, file, { pokedex: edit }, 0);
			if (!result.ok) throw new Error(result.error.message);
			expect(result.value.mutated).toBe(mutated);
			bytes = result.value.bytes;
		};
		const dex = await load(bytes);
		const ids = dex.species.map((s) => s.id);
		expect(ids).toEqual([...Array.from({ length: 151 }, (_, i) => i + 1), 808, 809]);
		const labels = (id: number) => {
			const set = dex.species.find((s) => s.id === id)?.flagSet;
			return typeof set === 'number' ? (dex.flagSets?.[set] ?? []) : [];
		};
		// No main-series switches such as National Pokedex, opening species or Spinda.
		expect(dex.fields.filter((f) => f.species === null)).toEqual([]);
		expect(labels(25)).toContain('Seen: shiny female');
		expect(labels(25)).toContain('Language: Chinese (traditional)');
		expect(labels(19)).toContain('Displayed: female (Alola)');
		expect(labels(6)).toContain('Tallest record flag (Mega X)');
		expect(labels(129).filter((label) => /Alola|Mega/.test(label))).toEqual([]);
		for (const id of [152, 807]) {
			const rejected = await engine.applySaveFileEditOperation(
				bytes,
				file,
				{ pokedex: { kind: 'seen', species: id, seen: true } },
				0
			);
			expect(rejected.ok).toBe(false);
		}
		// Size records exist only in the Let's Go block; main-series Generation 7 has no such storage.
		const height = dex.fields.find((f) => f.key === 'tallest-height-24');
		expect(height).toMatchObject({ species: 25, min: 0, max: 255 });
		const pikachu = dex.species.find((s) => s.id === 25);
		const flag = labels(25).indexOf('Seen: female');
		const recordFlag = labels(25).indexOf('Heaviest record flag');
		const value = height?.value === 200 ? 100 : 200;
		const seenFemale = pikachu?.flags?.[flag] !== '1';
		const flagged = pikachu?.flags?.[recordFlag] !== '1';
		await apply({ kind: 'field', field: 'tallest-height-24', value });
		await apply({ kind: 'flag', species: 25, flag, on: seenFemale });
		await apply({ kind: 'flag', species: 25, flag: recordFlag, on: flagged });
		await apply(
			{ kind: 'all-caught' },
			dex.species.some((s) => !s.caught)
		);
		const exported = await engine.serializeSave(bytes, file);
		if (!exported.ok) throw new Error(exported.error.message);
		const reread = await load(
			Uint8Array.from(atob(exported.value.bytesBase64), (c) => c.charCodeAt(0))
		);
		expect(reread.fields.find((f) => f.key === 'tallest-height-24')?.value).toBe(value);
		const after = reread.species.find((s) => s.id === 25)?.flags;
		expect([after?.[flag], after?.[recordFlag]]).toEqual([
			seenFemale ? '1' : '0',
			flagged ? '1' : '0'
		]);
		expect(reread.species.filter((s) => !s.caught).map((s) => s.id)).toEqual([]);
		// Other species keep their imported flags.
		expect(reread.species.filter((s) => s.id !== 25).map((s) => s.flags)).toEqual(
			dex.species.filter((s) => s.id !== 25).map((s) => s.flags)
		);
	}, 60_000);
}

const letsGoFile = 'raj-pokemon-save-backups/switch/pokemon-lets-go-eevee-2025-03-24-savedata.bin';

async function openLetsGo() {
	const url = fixtures[`../../../test-fixtures/save-files/${letsGoFile}`];
	if (typeof url !== 'string') throw new Error(`Missing ${letsGoFile}`);
	let bytes: Uint8Array = new Uint8Array(await (await fetch(url)).arrayBuffer());
	const engine = await enginePromise;
	const load = async () => {
		const loaded = await engine.loadSaveWorkspace(bytes, letsGoFile, 0);
		const dex = loaded.ok ? loaded.value.saveFile?.pokedex : null;
		if (!dex) throw new Error('Pokedex unavailable');
		return dex;
	};
	const labels = async (id: number) => {
		const dex = await load();
		return dex.flagSets?.[dex.species.find((s) => s.id === id)?.flagSet ?? -1] ?? [];
	};
	return {
		load,
		labels,
		on: async (id: number) => {
			const flags = (await load()).species.find((s) => s.id === id)?.flags;
			return (await labels(id)).filter(
				(label, i) => /^(Seen|Disp)/.test(label) && flags?.[i] === '1'
			);
		},
		apply: async (edit: PokedexEdit) => {
			const result = await engine.applySaveFileEditOperation(
				bytes,
				letsGoFile,
				{ pokedex: edit },
				0
			);
			if (!result.ok) throw new Error(result.error.message);
			bytes = result.value.bytes;
		}
	};
}

test("Let's Go lists only the forms that the game stores", async () => {
	const { load, labels } = await openLetsGo();
	const forms = new Map<string, number[]>();
	for (const { id } of (await load()).species)
		for (const label of await labels(id)) {
			const form = /^(?:Seen|Displayed): .* \((.*)\)$/.exec(label)?.[1];
			if (form) forms.set(form, [...new Set([...(forms.get(form) ?? []), id])]);
		}
	expect([...forms.keys()].sort()).toEqual(['Alola', 'Mega', 'Mega X', 'Mega Y']);
	expect(forms.get('Alola')).toEqual([
		19, 20, 26, 27, 28, 37, 38, 50, 51, 52, 53, 74, 75, 76, 88, 89, 103, 105
	]);
	expect(forms.get('Mega X')).toEqual([6, 150]);
}, 60_000);

test("Let's Go Seen off clears Caught and every Displayed flag", async () => {
	const { load, labels, on, apply } = await openLetsGo();
	const alola = (await labels(20)).indexOf('Seen: female (Alola)');
	await apply({ kind: 'seen', species: 20, seen: true });
	await apply({ kind: 'caught', species: 20, caught: true });
	await apply({ kind: 'flag', species: 20, flag: alola, on: true });
	expect(await on(20)).toContain('Displayed: female (Alola)');
	await apply({ kind: 'seen', species: 20, seen: false });
	expect((await load()).species.find((s) => s.id === 20)).toMatchObject({
		seen: false,
		caught: false
	});
	expect(await on(20)).toEqual([]);
}, 60_000);

test.each(['', ' (Alola)'])(
	"Let's Go displays one Seen variant: Raticate%s",
	async (form) => {
		const { labels, on, apply } = await openLetsGo();
		const all = await labels(20);
		const set = async (label: string, value: boolean) =>
			apply({ kind: 'flag', species: 20, flag: all.indexOf(label + form), on: value });
		const named = (...list: string[]) => list.map((label) => label + form);
		await set('Seen: female', true);
		expect(await on(20)).toEqual(named('Seen: female', 'Displayed: female'));
		await set('Displayed: shiny female', true);
		expect(await on(20)).toEqual(
			named('Seen: female', 'Seen: shiny female', 'Displayed: shiny female')
		);
		await set('Seen: shiny female', false);
		expect(await on(20)).toEqual(named('Seen: female', 'Displayed: female'));
		await set('Seen: female', false);
		expect(await on(20)).toEqual([]);
	},
	60_000
);
