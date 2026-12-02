import { useEffect, useState } from 'react';
import { getOllamaModelTier, type OllamaHardware } from '../../shared/ollama-model-presets';

interface Props {
  readonly installed: readonly { id: string }[];
  readonly disabled: boolean;
  readonly onSelect: (model: string) => void;
}

export function OllamaModelRecommendations({ installed, disabled, onSelect }: Props): React.ReactElement {
  const [hardware, setHardware] = useState<OllamaHardware>();
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let live = true;
    void window.hairuiboOllama?.getOllamaHardware?.().then((result) => {
      if (live) setHardware(result);
    }).catch(() => {
      if (live) setHardware(undefined);
    });
    return () => { live = false; };
  }, []);

  const tier = getOllamaModelTier(hardware);
  const free = hardware?.freeVramMiB;
  async function copyPullCommand(id: string): Promise<void> {
    const command = `ollama pull ${id}`;
    try {
      await navigator.clipboard.writeText(command);
      setNotice(`已复制 ${command}`);
    } catch {
      setNotice(command);
    }
  }

  return (
    <details className="hrb-ollama-recommendations">
      <summary title={hardware?.gpuName}>
        常用模型 · {tier.label}
        {free !== undefined && ` · 检测时空闲 ${(free / 1024).toFixed(1)} GiB`}
      </summary>
      <ul>
        {tier.models.map(([id, role]) => {
          const localId = installed.find((model) =>
            model.id.toLowerCase() === id.toLowerCase()
            || model.id.toLowerCase() === `${id.toLowerCase()}:latest`
          )?.id;
          return (
            <li key={id}>
              <span>{role} · <code>{id}</code></span>
              {localId ? (
                <button type="button" disabled={disabled} aria-label={`选用 ${id}`} onClick={() => onSelect(localId)}>
                  选用
                </button>
              ) : (
                <button type="button" aria-label={`复制 ollama pull ${id}`} onClick={() => void copyPullCommand(id)}>
                  复制命令
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {notice && <output>{notice}</output>}
    </details>
  );
}
