import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { format } from 'prettier';
import sharp from 'sharp';

// Center each icon on a square canvas with a 12% margin and a 64-pixel minimum side.
const minimumSide = 64;
const margin = 1.12;
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const iconBaseUrl = 'https://img.pokemondb.net/sprites/scarlet-violet/icon';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const homeManifestPath = path.join(repoRoot, 'static/sprites/pokemon/catalog.json');
const iconRoot = path.join(repoRoot, 'static/sprites/pokemon/icons');
const reportPath = path.join(repoRoot, 'scripts/data/icon-sprite-catalog.json');
const runtimePath = path.join(repoRoot, 'src/lib/pksx/sprite-catalog/icon-catalog.generated.json');

type HomeEntry = {
	speciesId: number;
	form: number;
	isEgg: boolean;
	isShiny: boolean;
	displaySex: 'default' | 'male' | 'female';
	name: string;
	sourceUrl: string;
};
type Entry = {
	speciesId: number;
	form: number;
	name: string;
	sourceUrl: string;
	crop: { left: number; top: number; width: number; height: number };
	width: number;
	height: number;
	byteSize: number;
};
type Report = {
	source: { name: string; page: string; imageHost: string; selfHostingNote: string };
	retrievedAt: string;
	totals: { assetCount: number; rawBytes: number; gzipBytes: number; missingCount: number };
	entries: Record<string, Entry>;
	missing: { key: string; name: string; sourceUrl: string }[];
};

function iconKey(speciesId: number, form: number) {
	return `${String(speciesId).padStart(4, '0')}-form-${String(form).padStart(2, '0')}`;
}

// One icon per species and form. Shiny and female variants share the normal icon.
function iconSources(home: Record<string, HomeEntry>) {
	const bySex = { default: 0, male: 1, female: 2 };
	const sources = new Map<string, HomeEntry>();
	for (const entry of Object.values(home)
		.filter((entry) => !entry.isShiny && !entry.isEgg)
		.sort((left, right) => bySex[left.displaySex] - bySex[right.displaySex])) {
		const key = iconKey(entry.speciesId, entry.form);
		if (!sources.has(key)) sources.set(key, entry);
	}
	return [...sources].sort(([left], [right]) => left.localeCompare(right));
}

// The icon set names Alcremie by cream only; the sweet is not part of the PKHeX form.
function iconFile(homeFile: string) {
	return homeFile.replace(/^(alcremie-.+)-strawberry\.png$/, '$1.png');
}

async function acquire() {
	const home = JSON.parse(await readFile(homeManifestPath, 'utf8')).entries as Record<
		string,
		HomeEntry
	>;
	const files = new Map<string, Buffer>();
	const report: Report = {
		source: {
			name: 'PokemonDB Scarlet and Violet icon sprites',
			page: 'https://pokemondb.net/sprites',
			imageHost: 'https://img.pokemondb.net',
			selfHostingNote:
				'PokemonDB permits saving sprite images and uploading them to your own hosting as an alternative to hotlinking. PKSX packages these files locally and does not hotlink PokemonDB at runtime.'
		},
		retrievedAt: new Date().toISOString(),
		totals: { assetCount: 0, rawBytes: 0, gzipBytes: 0, missingCount: 0 },
		entries: {},
		missing: []
	};
	const queue = iconSources(home);
	await Promise.all(
		Array.from({ length: 8 }, async () => {
			for (let next = queue.shift(); next; next = queue.shift()) {
				const [key, entry] = next;
				const sourceUrl = `${iconBaseUrl}/${iconFile(path.posix.basename(entry.sourceUrl))}`;
				const response = await fetch(sourceUrl);
				if (response.status === 404) {
					report.missing.push({ key, name: entry.name, sourceUrl });
					continue;
				}
				if (!response.ok) throw new Error(`${sourceUrl} returned ${response.status}.`);
				const { bytes, crop } = await cropToContent(Buffer.from(await response.arrayBuffer()));
				files.set(key, bytes);
				report.entries[key] = {
					speciesId: entry.speciesId,
					form: entry.form,
					name: entry.name,
					sourceUrl,
					crop,
					...describe(bytes, sourceUrl)
				};
			}
		})
	);

	// Delete the old set only after every download succeeded.
	await rm(iconRoot, { recursive: true, force: true });
	await mkdir(iconRoot, { recursive: true });
	for (const [key, bytes] of files) await writeFile(path.join(iconRoot, `${key}.png`), bytes);
	report.entries = Object.fromEntries(Object.entries(report.entries).sort());
	report.missing.sort((left, right) => left.key.localeCompare(right.key));
	report.totals = totals(report, [...files.values()]);
	await writeOutputs(report);
	printSummary(report);
}

// Each source icon sits on a 120 by 112 canvas with empty space; keep only its content.
async function cropToContent(source: Buffer) {
	const { data, info } = await sharp(source)
		.ensureAlpha()
		.raw()
		.toBuffer({ resolveWithObject: true });
	let [left, top, right, bottom] = [info.width, info.height, -1, -1];
	for (let y = 0; y < info.height; y++)
		for (let x = 0; x < info.width; x++)
			if (data[(y * info.width + x) * 4 + 3] > 16) {
				left = Math.min(left, x);
				top = Math.min(top, y);
				right = Math.max(right, x);
				bottom = Math.max(bottom, y);
			}
	if (right < 0) throw new Error('Icon has no visible pixels.');
	const crop = { left, top, width: right - left + 1, height: bottom - top + 1 };
	const bytes = await sharp(source)
		.extract(crop)
		.extend(squarePadding(crop))
		.png({ compressionLevel: 9, adaptiveFiltering: true })
		.toBuffer();
	return { bytes, crop };
}

function squarePadding({ width, height }: { width: number; height: number }) {
	const side = Math.max(minimumSide, Math.ceil(Math.max(width, height) * margin));
	const left = Math.floor((side - width) / 2);
	const top = Math.floor((side - height) / 2);
	return {
		left,
		right: side - width - left,
		top,
		bottom: side - height - top,
		background: transparent
	};
}

function describe(bytes: Buffer, source: string) {
	if (bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error(`${source} is not a PNG.`);
	return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), byteSize: bytes.length };
}

function totals(report: Report, files: Buffer[]) {
	return {
		assetCount: files.length,
		rawBytes: files.reduce((sum, bytes) => sum + bytes.length, 0),
		gzipBytes: files.reduce((sum, bytes) => sum + gzipSync(bytes).length, 0),
		missingCount: report.missing.length
	};
}

// Compact runtime shape: `first~last` ranges of base-form species, then `species-form` tokens.
function runtimeManifest(report: Report) {
	const base = Object.values(report.entries)
		.filter((entry) => entry.form === 0)
		.map((entry) => entry.speciesId);
	const ranges: string[] = [];
	for (const id of base.sort((left, right) => left - right)) {
		const last = ranges.at(-1)?.split('~');
		if (last && Number(last.at(-1)) === id - 1) ranges[ranges.length - 1] = `${last[0]}~${id}`;
		else ranges.push(String(id));
	}
	const forms = Object.values(report.entries)
		.filter((entry) => entry.form > 0)
		.map((entry) => `${entry.speciesId}-${entry.form}`);
	return { icons: [...ranges, ...forms].join(' ') };
}

async function formatJson(value: unknown) {
	return format(JSON.stringify(value), { parser: 'json', useTabs: true, printWidth: 100 });
}

async function writeOutputs(report: Report) {
	await writeFile(reportPath, await formatJson(report));
	await writeFile(runtimePath, await formatJson(runtimeManifest(report)));
}

function printSummary(report: Report) {
	const { assetCount, rawBytes, gzipBytes, missingCount } = report.totals;
	console.log(
		`${assetCount} icons, ${rawBytes} raw bytes, ${gzipBytes} gzip bytes, ${missingCount} HOME identities without an icon.`
	);
}

async function validate() {
	const report = JSON.parse(await readFile(reportPath, 'utf8')) as Report;
	const problems: string[] = [];
	const onDisk = new Set(await readdir(iconRoot));
	const files: Buffer[] = [];
	for (const [key, entry] of Object.entries(report.entries)) {
		if (!onDisk.delete(`${key}.png`)) {
			problems.push(`${key}.png is missing.`);
			continue;
		}
		const bytes = await readFile(path.join(iconRoot, `${key}.png`));
		files.push(bytes);
		const actual = describe(bytes, key);
		if (
			actual.width !== entry.width ||
			actual.height !== entry.height ||
			actual.byteSize !== entry.byteSize
		)
			problems.push(`${key}.png changed.`);
	}
	for (const file of onDisk) problems.push(`${file} is not in the report.`);
	if (!problems.length && JSON.stringify(totals(report, files)) !== JSON.stringify(report.totals))
		problems.push('Report totals are stale.');
	if ((await readFile(runtimePath, 'utf8')) !== (await formatJson(runtimeManifest(report))))
		problems.push('Runtime list does not match the report.');
	if (problems.length) {
		console.error(problems.join('\n'));
		process.exit(1);
	}
	printSummary(report);
}

if (process.argv.includes('--validate')) await validate();
else await acquire();
