/**
 * Pre-M14 G-01c — rejections of the sealed Prompt (M09) and Portfolio (M10) handlers reach the
 * Renderer as a decodable Chinese payload instead of "[object Object]", while the object they throw
 * (enumerable fields, English `message`) stays exactly what the sealed tests assert.
 */
import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), removeHandler: vi.fn() } }));

import { decodeIpcError } from '@hairuibo/ipc-contracts';
import { HairuiboError, PORTFOLIO_ERROR_CODES, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { portfolioIpcError } from './portfolio-ipc-error';
import { promptIpcError } from './prompt-handlers';

/** What Electron hands the Renderer for a rejected handler: "Error invoking remote method …: " + String(value). */
function asRendererError(thrown: unknown): Error {
  return new Error(`Error invoking remote method 'hairuibo:test:channel': ${String(thrown)}`);
}

describe('sealed handler rejections (G-01c)', () => {
  it.each([
    ['portfolio', portfolioIpcError, PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_REVISION],
    ['prompt', promptIpcError, PROMPT_ERROR_CODES.PROMPT_TRANSPORT_FAILURE],
  ] as const)('%s: the Renderer decodes code and Chinese message', (_name, build, code) => {
    const thrown = build(new HairuiboError(code, 'raw developer text C:/secret/path token=abc'));
    expect(String(thrown)).not.toContain('[object Object]');
    const decoded = decodeIpcError(asRendererError(thrown));
    expect(decoded.code).toBe(code);
    expect(decoded.message).toMatch(/[一-鿿]/);
    expect(decoded.message).not.toMatch(/操作失败，请稍后重试$/);
    expect(JSON.stringify(decoded)).not.toMatch(/secret|token|C:\//);
  });

  it('keeps the sealed shape: English message, enumerable fields only, no extra keys', () => {
    const portfolio = portfolioIpcError(new Error('SQLITE C:/private apiKey=secret'));
    expect(portfolio).toMatchObject({
      message: 'Portfolio production operation could not be completed.',
    });
    expect(Object.keys(portfolio).sort()).toEqual(
      ['code', 'context', 'message'].filter((key) => key in portfolio).sort(),
    );
    expect(JSON.stringify(portfolio)).not.toContain('toString');
    const prompt = promptIpcError(new Error('anything'));
    expect(prompt).toMatchObject({ message: 'Prompt Workspace operation could not be completed.' });
    expect(Object.keys(prompt)).not.toContain('toString');
  });

  it('an unregistered failure maps to the domain fallback code with a Chinese message', () => {
    for (const build of [portfolioIpcError, promptIpcError]) {
      const decoded = decodeIpcError(asRendererError(build(new TypeError('boom'))));
      expect(decoded.message).toMatch(/[一-鿿]/);
      expect(decoded.code).toMatch(/^HAIRUIBO_(PTF|PRM)/);
    }
  });

  it('every Portfolio and Prompt error code has a specific Chinese message through this transport', () => {
    for (const [build, codes] of [
      [portfolioIpcError, Object.values(PORTFOLIO_ERROR_CODES)],
      [promptIpcError, Object.values(PROMPT_ERROR_CODES)],
    ] as const) {
      for (const code of codes) {
        const decoded = decodeIpcError(asRendererError(build(new HairuiboError(code, 'x'))));
        expect(decoded.code, code).toBe(code);
        expect(decoded.message, code).toMatch(/[一-鿿]/);
        expect(decoded.message, code).not.toMatch(/操作失败，请稍后重试$/);
      }
    }
  });

  it("passes the gateway's own description of a service / network failure to the page, and nothing else", () => {
    const message =
      '连不上提示词服务（modelservice.jdcloud.com）：连接被对方中断（ECONNRESET）。发生在第 2 次模型调用（生成提示词方案）。';
    for (const code of [
      PROMPT_ERROR_CODES.PROMPT_PROVIDER_UNREACHABLE,
      PROMPT_ERROR_CODES.PROMPT_PROVIDER_TIMEOUT,
      PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
    ]) {
      const decoded = decodeIpcError(
        asRendererError(promptIpcError(new HairuiboError(code, message))),
      );
      expect(decoded).toMatchObject({ code, message });
    }
    // other codes keep their fixed message even when an error carries Chinese text
    const other = decodeIpcError(
      asRendererError(
        promptIpcError(
          new HairuiboError(PROMPT_ERROR_CODES.PROMPT_PROVIDER_AUTH_REJECTED, message),
        ),
      ),
    );
    expect(other.message).not.toContain('modelservice');
    // an English message is never passed on
    const english = decodeIpcError(
      asRendererError(
        promptIpcError(
          new HairuiboError(
            PROMPT_ERROR_CODES.PROMPT_PROVIDER_TIMEOUT,
            'raw provider text sk-leak',
          ),
        ),
      ),
    );
    expect(english.message).not.toContain('sk-leak');
    expect(english.message).toMatch(/[一-鿿]/);
  });
});
