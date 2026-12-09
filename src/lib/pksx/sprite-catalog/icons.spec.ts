import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import report from '../../../../scripts/data/icon-sprite-catalog.json';
import {
	getIconSpriteCount,
	resolvePokemonSpritePath,
	resolveSpriteCatalogEntry,
	type SpriteIdentity
} from './index';

const pokemon = (overrides: Partial<SpriteIdentity> = {}): SpriteIdentity => ({
	speciesId: 25,
	form: 0,
	isEgg: false,
	isShiny: false,
	displaySex: 'default',
	...overrides
});
const game = (identity: SpriteIdentity) => resolvePokemonSpritePath(identity, 'game');
const home = (identity: SpriteIdentity) => resolveSpriteCatalogEntry(identity)?.path ?? null;

describe('Game icons', () => {
	test('keeps HOME art in HOME style', () => {
		expect(resolvePokemonSpritePath(pokemon(), 'home')).toBe(home(pokemon()));
	});

	test('shows one icon for each species and form, whatever the shiny state or sex', () => {
		const icon = '/sprites/pokemon/icons/0025-form-00.png';
		expect(game(pokemon())).toBe(icon);
		expect(game(pokemon({ isShiny: true, displaySex: 'female' }))).toBe(icon);
		expect(game(pokemon({ speciesId: 19, form: 1 }))).toBe(
			'/sprites/pokemon/icons/0019-form-01.png'
		);
	});

	test('falls back to HOME for eggs and forms without an icon', () => {
		const egg = pokemon({ isEgg: true });
		expect(game(egg)).toBe(home(egg));
		const pattern = pokemon({ speciesId: 664, form: 3 });
		expect(game(pattern)).toBe(home(pattern));
		expect(game(pokemon({ speciesId: 9999 }))).toBeNull();
	});

	test('crops every icon onto a square canvas of at least 64 pixels', () => {
		const entries = Object.values(report.entries);
		expect(entries.filter(({ width, height }) => width !== height || width < 64)).toEqual([]);
	});

	test('packages a local file for every icon', () => {
		const keys = Object.keys(report.entries);
		expect(getIconSpriteCount()).toBe(keys.length);
		expect(
			keys.filter((key) => !existsSync(path.resolve('static/sprites/pokemon/icons', `${key}.png`)))
		).toEqual([]);
	});
});
