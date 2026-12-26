import { Alias, Document, isMap, isScalar, parseDocument, Scalar, visit, type Node } from 'yaml';
import { getSkillById } from '$lib/apis/skills';

function frontmatter(content: string) {
	const start = /^\uFEFF?---[ \t]*\r?\n/.exec(content);
	if (!start) return;
	const end = /\n---[ \t]*(?:\r?\n|$)/.exec(content);
	if (!end) return;
	try {
		const header = content.slice(start[0].length, end.index + 1);
		const doc = parseDocument(header, {
			intAsBigInt: true, // Preserve metadata integers beyond Number.MAX_SAFE_INTEGER.
			prettyErrors: false // Invalid input is retained as prose, never reported with source text.
		});
		if (doc.errors.length || !isMap(doc.contents)) return;

		// Validate references using the parser's bounded alias handling. Keep the syntax
		// tree for output so typed fields such as !!timestamp are not converted to strings.
		const fields = doc.toJS({ mapAsMap: true });
		if (!(fields instanceof Map) || fields.size !== doc.contents.items.length) return;
		return { doc, body: content.slice(end.index + end[0].length) };
	} catch {
		// Unresolved or excessive aliases do not form usable metadata. Keep the full input.
		return;
	}
}

function setMetadata(doc: Document, name: string, description: string) {
	// A replaced value may define an anchor still referenced by an extra field.
	// Move that value to its first surviving reference rather than expanding the tree.
	const anchors = new Map<string, Node>();
	const references = new Map<Alias, Node>();
	let anchorId = 0;
	visit(doc, {
		Value(_, node) {
			// Decimal padding on exponential output would append zeros to the exponent.
			if (isScalar(node) && node.minFractionDigits && String(node.value).includes('e')) {
				node.format = 'EXP';
			}
			if (node.anchor) {
				// Bind aliases before moving values across a redefinition of the same anchor.
				anchors.set(node.anchor, node);
				node.anchor = `a${++anchorId}`;
			}
		},
		Alias(key, node) {
			const target = anchors.get(node.source);
			// Document.set compares scalar keys, not aliases referring to those keys.
			if (
				key === 'key' &&
				isScalar(target) &&
				['name', 'description'].includes(String(target.value))
			)
				return new Scalar(target.value);
			if (target?.anchor) {
				node.source = target.anchor;
				references.set(node, target);
			}
		}
	});
	for (const [key, value] of Object.entries({ name, description })) {
		const scalar = new Scalar(value);
		scalar.type = Scalar.QUOTE_DOUBLE;
		doc.set(key, scalar);
	}
	const emitted = new Set<Node>();
	visit(doc, {
		Value(_, node) {
			if (!node.anchor) return;
			if (emitted.has(node)) return new Alias(node.anchor);
			emitted.add(node);
		},
		Alias(_, node) {
			const target = references.get(node);
			if (target && !emitted.has(target)) return target;
		}
	});
}

export async function readNativeSkillFile(token: string, id: string): Promise<Blob> {
	const skill = await getSkillById(token, encodeURIComponent(id));
	if (
		skill?.id !== id ||
		typeof skill.name !== 'string' ||
		(skill.description !== null && typeof skill.description !== 'string') ||
		typeof skill.content !== 'string'
	)
		throw new Error('Invalid skill detail');

	const { doc, body } = frontmatter(skill.content) ?? {
		doc: new Document({}),
		body: skill.content
	};
	setMetadata(doc, skill.name, skill.description ?? '');
	const header = doc.toString({
		directives: false, // The outer Markdown delimiters already mark the document.
		doubleQuotedAsJSON: true, // Escape newlines and delimiter lines in descriptions.
		lineWidth: 0 // Do not wrap long quoted values.
	});
	return new Blob(['---\n', header, '---\n', body], { type: 'text/markdown;charset=utf-8' });
}
