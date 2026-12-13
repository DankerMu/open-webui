// Modal and ConfirmDialog create a focus trap while shown. The real trap throws in jsdom:
// tabbable sees no client rects, so nothing is focusable. Load this double with
// vi.mock('focus-trap', () => import('<relative path>/test/focus-trap-double')).
export const createFocusTrap = () => {
	const trap = {
		activate: () => trap,
		deactivate: () => trap,
		pause: () => trap,
		unpause: () => trap
	};
	return trap;
};
