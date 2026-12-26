type Viewer = { role: string; permissions?: { workspace?: { skills?: boolean } } };

// The native list and detail endpoints report ownership and write grants separately
// from the workspace permission. Admin management does not depend on the read bypass.
export function mayManageNativeSkill(
	user: Viewer | null | undefined,
	skill: { write_access?: boolean | null }
): boolean {
	return (
		user?.role === 'admin' ||
		(user?.role === 'user' &&
			user.permissions?.workspace?.skills === true &&
			skill.write_access === true)
	);
}
