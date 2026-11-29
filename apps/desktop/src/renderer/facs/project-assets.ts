/**
 * Project assets that can be shown on the editor's stage next to the packaged CF01 production head (the
 * production head itself needs no project). The stand-alone preview panel that used to live here was replaced
 * by the integrated editor's own 3D stage.
 */

import { useEffect, useState } from 'react';
import type { AssetInfoResponse } from '@hairuibo/ipc-contracts';

export type AssetOptionsState =
  | { readonly status: 'loading' }
  | { readonly status: 'no-project' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly assets: readonly AssetInfoResponse[] };

export function useProjectAssets(enabled: boolean): AssetOptionsState {
  const [state, setState] = useState<AssetOptionsState>({ status: 'loading' });
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let active = true;
    setState({ status: 'loading' });
    const load = async (): Promise<AssetOptionsState> => {
      const projectId = await window.hairuiboAPI.getCurrentProjectId();
      if (projectId === null) {
        return { status: 'no-project' };
      }
      const result = await window.hairuiboAPI.listAssets({
        projectId,
        filter: { lifecycleState: 'ACTIVE' },
        limit: 200,
      });
      return { status: 'ready', assets: result.assets };
    };
    load()
      .then((next) => {
        if (active) {
          setState(next);
        }
      })
      .catch(() => {
        if (active) {
          setState({ status: 'error' });
        }
      });
    return () => {
      active = false;
    };
  }, [enabled]);
  return state;
}
