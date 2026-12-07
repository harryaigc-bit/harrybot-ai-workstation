import { createContext, useContext } from 'react';

/** Portal container inside `.u2-arc-bay-actions` (right of the theme toggle chip). */
export const U2ArcActionsContext = createContext<HTMLElement | null>(null);

export const useU2ArcActionsSlot = (): HTMLElement | null => useContext(U2ArcActionsContext);
