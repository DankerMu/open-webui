import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMap, parse, parseDocument } from 'yaml';
import { readNativeSkillFile } from './skill-markdown';

const skill = {
	id: 'notes',
	name: '会议 "纪要": 是',
	description: '归纳事项\n---\n负责人\t和日期',
	content: '# Notes\r\n\r\n原文 🔖\r\n---\r\n'
};

afterEach(() => {
	vi.unstubAllGlobals();
});

async function read(content: string, description: string | null = skill.description) {
	const fetch = vi.fn().mockResolvedValue(Response.json({ ...skill, description, content }));
	vi.stubGlobal('fetch', fetch);
	const file = await readNativeSkillFile('session', skill.id);
	expect(fetch).toHaveBeenCalledOnce();
	const [path, options] = fetch.mock.calls[0];
	expect(path).toBe('/api/v1/skills/id/notes');
	expect(options.method).toBe('GET');
	expect(new Headers(options.headers).get('authorization')).toBe('Bearer session');
	expect(file.type).toBe('text/markdown;charset=utf-8');
	const raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
	expect(raw.startsWith('---\n')).toBe(true);
	const end = raw.indexOf('\n---\n', 4);
	expect(end).toBeGreaterThan(4);
	const yaml = raw.slice(4, end + 1);
	const fields = parse(yaml, { intAsBigInt: true });
	const doc = parseDocument(yaml);
	expect(doc.directives.docStart).not.toBe(true);
	expect(isMap(doc.contents) && doc.contents.items.length).toBe(Object.keys(fields).length);
	expect(fields).toMatchObject({ name: skill.name, description: description ?? '' });
	return { fields, body: raw.slice(end + 5) };
}

describe('the native SKILL.md download', () => {
	it('overrides only the two stored fields and preserves the original body bytes', async () => {
		const header = [
			'---',
			'name: &old stale',
			'description: old',
			'metadata: {categories: ["1", "true"], original: *old}',
			'big: 9007199254740993',
			'__proto__: retained',
			'example: |',
			'  ---',
			'  body',
			'---',
			''
		].join('\r\n');
		const { fields, body } = await read(header + skill.content);
		expect(fields.metadata).toEqual({ categories: ['1', 'true'], original: 'stale' });
		expect(fields.big).toBe(9007199254740993n);
		expect(fields['__proto__']).toBe('retained');
		expect(fields.example).toBe('---\nbody\n');
		expect(body).toBe(skill.content);
	});

	it('accepts a leading BOM, flow mapping, trailing spaces and no final newline', async () => {
		const { fields, body } = await read('\uFEFF---  \n{title: Title, description: old}\n---', null);
		expect(fields.title).toBe('Title');
		expect(body).toBe('');
	});

	it('keeps explicit YAML types and anchor values outside the replaced fields', async () => {
		const { fields, body } = await read(
			'---\nname: &old [one, two]\noriginal: *old\nwhen: !!timestamp 2026-12-25\nbytes: !!binary YWJj\n---\nText'
		);
		expect(fields.when).toEqual(new Date('2026-12-25'));
		expect([...fields.bytes]).toEqual([97, 98, 99]);
		expect(fields.original).toEqual(['one', 'two']);
		expect(body).toBe('Text');
	});

	it('keeps decimal values and numeric types when a small number ends in zeros', async () => {
		const { fields, body } = await read(
			'---\ntolerance: &t 0.00000010\nmetadata: {limits: [0.000000120, *t, 1.50]}\n---\n' +
				skill.content
		);
		expect(fields).toMatchObject({ tolerance: 1e-7, metadata: { limits: [1.2e-7, 1e-7, 1.5] } });
		expect(body).toBe(skill.content);
	});

	it.each(['name', 'description'])(
		'keeps nested references to the original anchor when moving the old %s',
		async (key) => {
			const { fields, body } = await read(
				`---\nfirst: &x one\n${key}: &old [*x]\nsecond: &x two\ncopy: *old\nlatest: *x\n---\n` +
					skill.content
			);
			expect(fields).toMatchObject({ first: 'one', second: 'two', copy: ['one'], latest: 'two' });
			expect(body).toBe(skill.content);
		}
	);

	it('replaces a name spelled with an alias without a second name or opening delimiter', async () => {
		const { fields, body } = await read('---\n--- # metadata\nk: &n name\n*n : stale\n---\nBody');
		expect(fields.k).toBe('name');
		expect(body).toBe('Body');
	});

	it.each([
		'',
		skill.content,
		'text\n---\nextra: 1\n---\nmarkdown',
		'---\nname: bad\n---suffix\ntext',
		'---\nname: [bad\n---\ntext',
		'---\nname: *missing\n---\ntext',
		'---\n- list\n---\ntext',
		'---\n!!set {title: null}\n---\ntext',
		'---\nname: a\nname: b\n---\ntext',
		'---\na: &a value\nb: [' + '*a,'.repeat(120) + ']\n---\ntext'
	])('keeps non-header or invalid input %# intact as Markdown', async (content) => {
		expect((await read(content)).body).toBe(content);
	});

	it.each([
		null,
		{ ...skill, id: 'other' },
		{ ...skill, description: 0 },
		{ ...skill, name: null },
		{ ...skill, content: [] }
	])('does not produce a file from invalid detail %#', async (body) => {
		vi.stubGlobal('fetch', async () => Response.json(body));
		await expect(readNativeSkillFile('session', skill.id)).rejects.toThrow();
	});
});
