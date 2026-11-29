/**
 * Shared AI settings state: the single Prompt API configuration and the Video API providers, read
 * from the main process. 总设置 and the business pages use the same data, so a change made in one
 * place is visible everywhere after `reload()`. Secrets never reach the renderer: only whether a key
 * is configured and its status.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { SettingsProviderView } from '@hairuibo/ipc-contracts';
import { describeIpcError } from '../shell/ipc-error';

export interface ApiSettingsValue {
  readonly phase: 'loading' | 'ready' | 'failed';
  readonly message: string | null;
  readonly prompt: SettingsProviderView | null;
  readonly video: readonly SettingsProviderView[];
  /** False when the OS cannot encrypt: saving a key is then refused by the main process. */
  readonly secureStorageAvailable: boolean;
  readonly reload: () => Promise<void>;
}

interface LoadedState {
  readonly phase: ApiSettingsValue['phase'];
  readonly message: string | null;
  readonly prompt: SettingsProviderView | null;
  readonly video: readonly SettingsProviderView[];
  readonly secureStorageAvailable: boolean;
}

const INITIAL: LoadedState = {
  phase: 'loading',
  message: null,
  prompt: null,
  video: [],
  secureStorageAvailable: true,
};

const ApiSettingsContext = createContext<ApiSettingsValue | null>(null);

export function ApiSettingsProvider({
  children,
}: {
  readonly children: ReactNode;
}): React.ReactElement {
  const [state, setState] = useState<LoadedState>(INITIAL);

  const reload = useCallback(async (): Promise<void> => {
    const api = window.hairuiboAPI;
    try {
      const [prompt, video] = await Promise.all([
        api.getPromptApiConfig({}),
        api.listAiProviders({ purpose: 'VIDEO' }),
      ]);
      setState({
        phase: 'ready',
        message: null,
        prompt: prompt.config,
        video: video.records,
        secureStorageAvailable: prompt.secureStorageAvailable,
      });
    } catch (error) {
      setState((current) => ({
        ...current,
        phase: 'failed',
        message: describeIpcError(error),
      }));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const value = useMemo(() => ({ ...state, reload }), [state, reload]);
  return <ApiSettingsContext.Provider value={value}>{children}</ApiSettingsContext.Provider>;
}

export function useOptionalApiSettings(): ApiSettingsValue | null {
  return useContext(ApiSettingsContext);
}

export function useApiSettings(): ApiSettingsValue {
  const value = useContext(ApiSettingsContext);
  if (!value) throw new Error('useApiSettings must be used inside ApiSettingsProvider');
  return value;
}
