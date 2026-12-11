import { createContext, useContext } from 'react';

export const ShellRadialOpenContext = createContext<boolean>(false);

export function useShellRadialOpen(): boolean {
  return useContext(ShellRadialOpenContext);
}
