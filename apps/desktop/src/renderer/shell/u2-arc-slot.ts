import { createContext, useContext } from 'react';
export const U2ArcActionsContext = createContext<HTMLElement | null>(null);
export const useU2ArcActionsSlot = (): HTMLElement | null => useContext(U2ArcActionsContext);
