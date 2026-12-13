import { create } from 'zustand';

export type ConfirmTone = 'warning' | 'danger';

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
}

interface ConfirmState {
  active: ConfirmRequest | null;
  resolveFn: ((accepted: boolean) => void) | null;
  ask: (req: ConfirmRequest) => Promise<boolean>;
  respond: (accepted: boolean) => void;
}

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  active: null,
  resolveFn: null,

  ask: (req) => {
    const prev = get().resolveFn;
    if (prev) prev(false);
    return new Promise<boolean>((resolve) => {
      set({ active: req, resolveFn: resolve });
    });
  },

  respond: (accepted) => {
    const fn = get().resolveFn;
    set({ active: null, resolveFn: null });
    fn?.(accepted);
  },
}));

export function confirmAction(req: ConfirmRequest): Promise<boolean> {
  return useConfirmStore.getState().ask(req);
}
