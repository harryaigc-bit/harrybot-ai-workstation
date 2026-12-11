import { useEffect, useState } from 'react';
import type { PortfolioVideoEngine } from './portfolio-video-tasks';

function readEngine(projectId: string | null): PortfolioVideoEngine {
  try {
    return projectId &&
      localStorage.getItem(`hairuibo:portfolio:video-engine:${projectId}`) === 'TELA'
      ? 'TELA'
      : 'COMFYUI';
  } catch {
    return 'COMFYUI';
  }
}

export function usePortfolioVideoEngine(
  projectId: string | null,
): readonly [PortfolioVideoEngine, (engine: PortfolioVideoEngine) => void] {
  const [engine, setEngine] = useState(() => readEngine(projectId));
  useEffect(() => {
    setEngine(readEngine(projectId));
  }, [projectId]);
  return [
    engine,
    (next) => {
      setEngine(next);
      try {
        if (projectId) localStorage.setItem(`hairuibo:portfolio:video-engine:${projectId}`, next);
      } catch {
        /* selection still applies for this view */
      }
    },
  ];
}
