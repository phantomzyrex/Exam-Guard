import { create } from 'zustand';
import type { PublicUser } from '../shared/types';

interface AuthState {
  user: PublicUser | null;
  accessToken: string | null;
  hydrated: boolean;
  setSession: (user: PublicUser, accessToken: string) => void;
  setUser: (user: PublicUser | null) => void;
  clearSession: () => void;
  hydrate: () => Promise<void>;
  logout: () => Promise<void>;
}

// Access tokens are kept strictly in React/Zustand memory (never localStorage) for XSS safety.
// Persistence across page reloads relies on the server-issued httpOnly refresh cookie.
export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  hydrated: false,

  setSession: (user, accessToken) => set({ user, accessToken, hydrated: true }),
  setUser: (user) => set({ user }),
  clearSession: () => set({ user: null, accessToken: null, hydrated: true }),

  hydrate: async () => {
    try {
      const res = await fetch('/api/auth/refresh?optional=1', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'ExamGuard' },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.user && data?.accessToken) {
          set({ user: data.user, accessToken: data.accessToken, hydrated: true });
          return;
        }
      }
    } catch {
      // ignore unauthenticated hydration error
    }
    set({ user: null, accessToken: null, hydrated: true });
  },

  logout: async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'ExamGuard' },
      });
    } catch {
      // ignore network error during logout
    }
    set({ user: null, accessToken: null, hydrated: true });
  },
}));
