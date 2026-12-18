import { describe, expect, it } from 'vitest';

import { getErrorMessage } from './index';

// The error formatter of 19 callers (openspec/changes/archive/2026-12-18-webui-agent-center, task 39.1): a 422's
// `detail` is a list of `{ loc, msg, type }`, in a body or thrown alone; its texts are the message.
const invalid = [
	{ loc: ['body', 'name'], msg: 'Field required', type: 'missing' },
	{ loc: ['body', 'meta'], msg: 'Input should be a valid string', type: 'string_type' }
];
const fallback = 'Server connection failed';

describe('getErrorMessage', () => {
	it.each([
		[
			'an array detail in a body',
			{ detail: invalid },
			'Field required; Input should be a valid string'
		],
		['an array thrown alone', invalid, 'Field required; Input should be a valid string'],
		['entries without a msg text skipped', [{ loc: ['body'] }, { msg: 'only' }], 'only']
	])('%s gives the joined msg texts', (_case, err, message) => {
		expect(getErrorMessage(err)).toBe(message);
	});

	it.each([
		['an array detail without msg texts', { detail: [{ loc: ['body'] }, { msg: 3 }] }, fallback],
		['an array alone without msg texts', [{}, null, 'text', { msg: '' }], fallback],
		['an empty array', [], fallback],
		['an array detail beside a message', { detail: [{ msg: 'a' }], message: 'm' }, 'm'],
		['a string detail', { detail: 'd' }, 'd'],
		['a detail error message', { detail: { error: { message: 'de' } } }, 'de'],
		['a detail message', { detail: { message: 'dm' } }, 'dm'],
		['an error message', { error: { message: 'em' } }, 'em'],
		['an Error', new TypeError('Failed to fetch'), 'Failed to fetch'],
		['a string', 'plain', 'plain'],
		['an empty object', {}, fallback],
		['null', null, fallback],
		['undefined', undefined, fallback]
	])('%s keeps its result', (_case, err, message) => {
		expect(getErrorMessage(err)).toBe(message);
	});

	it('an unreadable error gives the caller’s fallback', () => {
		expect(getErrorMessage({ detail: [] }, 'custom')).toBe('custom');
	});
});
