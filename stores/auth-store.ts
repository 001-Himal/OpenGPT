import { create } from "zustand";

import { authClient } from "../lib/auth-client";

/**
 * Auth store (Task 6 brief; consumed by the Task 7 shell).
 *
 * `refresh()` maps the better-auth session user ({id, email}) into state;
 * `signOut()` calls `authClient.signOut()` and always clears the user.
 * `loading` starts true (session unknown until the first refresh).
 */

export interface AuthUser {
	id: string;
	email: string;
}

export interface AuthStoreState {
	user: AuthUser | null;
	loading: boolean;
	refresh: () => Promise<void>;
	signOut: () => Promise<void>;
}

export const useAuthStore = create<AuthStoreState>()((set) => ({
	user: null,
	loading: true,

	refresh: async () => {
		set({ loading: true });
		try {
			const res = await authClient.getSession();
			const sessionUser = res?.data?.user;
			set({
				user: sessionUser
					? { id: sessionUser.id, email: sessionUser.email }
					: null,
				loading: false,
			});
		} catch {
			set({ user: null, loading: false });
		}
	},

	signOut: async () => {
		try {
			await authClient.signOut();
		} finally {
			set({ user: null, loading: false });
		}
	},
}));
