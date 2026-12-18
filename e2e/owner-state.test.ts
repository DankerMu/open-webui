import { describe, expect, it } from 'vitest';
import { OWNER_STATE_VARIABLE, readOwnerState } from './owner-state';

const STATE = {
	cookies: [
		{
			name: 'token',
			value: 'cookie-value',
			domain: '127.0.0.1',
			path: '/',
			expires: -1,
			httpOnly: false,
			secure: false,
			sameSite: 'Lax' as const
		}
	],
	origins: [{ origin: 'http://127.0.0.1:5173', localStorage: [{ name: 'token', value: 'ls' }] }]
};

// Node's JSON.parse quotes the start of an input it cannot parse; this value starts with it.
const SECRET = 'eyJSECRET-session-token-1189';

function caught(run: () => unknown): Error {
	try {
		run();
	} catch (error) {
		return error as Error;
	}
	throw new Error('expected a throw');
}

describe('readOwnerState', () => {
	it('returns the stored storage state', () => {
		expect(readOwnerState({ [OWNER_STATE_VARIABLE]: JSON.stringify(STATE) })).toEqual(STATE);
	});

	it('names the variable when it is missing', () => {
		expect(() => readOwnerState({})).toThrow(OWNER_STATE_VARIABLE);
		expect(() => readOwnerState({ [OWNER_STATE_VARIABLE]: '' })).toThrow(OWNER_STATE_VARIABLE);
	});

	it('names the variable and quotes no part of an unparsable value', () => {
		// The raw parse error does quote the value, so the assertions below can fail.
		expect(caught(() => JSON.parse(SECRET)).message).toContain(SECRET.slice(0, 10));
		const error = caught(() => readOwnerState({ [OWNER_STATE_VARIABLE]: SECRET }));
		expect(error.message).toContain(OWNER_STATE_VARIABLE);
		for (let start = 0; start + 4 <= SECRET.length; start++)
			expect(error.message).not.toContain(SECRET.slice(start, start + 4));
		expect(error.cause).toBeUndefined();
	});

	it('returns a fresh object on every call', () => {
		const env = { [OWNER_STATE_VARIABLE]: JSON.stringify(STATE) };
		const first = readOwnerState(env);
		const second = readOwnerState(env);
		expect(second).not.toBe(first);
		expect(second.cookies).not.toBe(first.cookies);
		first.cookies[0].value = 'changed';
		expect(readOwnerState(env).cookies[0].value).toBe('cookie-value');
	});
});
