import { create } from 'zustand';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'warning' | 'danger';
}

interface UiState {
  darkMode: boolean;
  fontSize: 'sm' | 'md' | 'lg';
  highContrast: boolean;
  toasts: ToastItem[];
  toggleDarkMode: () => void;
  setFontSize: (size: 'sm' | 'md' | 'lg') => void;
  toggleHighContrast: () => void;
  addToast: (toast: Omit<ToastItem, 'id'>) => void;
  dismissToast: (id: string) => void;
}

function applyThemeClass(dark: boolean) {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', dark);
  }
}

export const useUiStore = create<UiState>((set) => ({
  darkMode: false,
  fontSize: 'md',
  highContrast: false,
  toasts: [],

  toggleDarkMode: () =>
    set((state) => {
      const next = !state.darkMode;
      applyThemeClass(next);
      return { darkMode: next };
    }),

  setFontSize: (fontSize) => set({ fontSize }),

  toggleHighContrast: () => set((state) => ({ highContrast: !state.highContrast })),

  addToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({ toasts: [...state.toasts.slice(-4), { ...toast, id }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, 5000);
  },

  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
