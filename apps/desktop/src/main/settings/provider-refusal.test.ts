import { describe, expect, it } from 'vitest';
import { classifyProviderRefusal } from './provider-refusal';

describe('classifyProviderRefusal', () => {
  it.each([
    [400, '{"error":{"message":"异常apikey"}}', 'AUTH_REJECTED'],
    [401, '', 'AUTH_REJECTED'],
    [
      403,
      '{"error":{"message":"模型服务为预览状态，暂未开放","status":"PERMISSION_DENIED"}}',
      'MODEL_UNAVAILABLE',
    ],
    [400, '{"error":{"message":"该key不允许访问该模型"}}', 'MODEL_UNAVAILABLE'],
    [400, '{"error":{"message":"The model `gpt-x` does not exist"}}', 'MODEL_UNAVAILABLE'],
    [400, '{"error":{"message":"Unknown model: foo"}}', 'MODEL_UNAVAILABLE'],
    [404, '{"error":{"message":"model not found"}}', 'MODEL_UNAVAILABLE'],
    [404, 'Not Found', 'ENDPOINT_INVALID'],
    [400, '{"error":{"message":"参数解析失败"}}', 'ENDPOINT_INVALID'],
    [403, '{}', 'PERMISSION_DENIED'],
    [402, '', 'QUOTA_EXCEEDED'],
    [429, '', 'QUOTA_EXCEEDED'],
    [400, '{"error":{"message":"余额不足"}}', 'QUOTA_EXCEEDED'],
    [502, '<html>bad gateway</html>', 'UNREACHABLE'],
  ])('HTTP %i %s → %s', (status, body, expected) => {
    expect(classifyProviderRefusal(status, body)).toBe(expected);
  });

  it('does not take a bare mention of "model" in an unrelated request error for a refusal of the model', () => {
    const emptySystem =
      '{"error":{"cause":"{\\"error\\":{\\"message\\":\\"Invalid request: the message at position 0 with role system must not be empty\\",\\"type\\":\\"invalid_request_error\\"}}","code":400,"message":"model request invalid","status":"INVALID_ARGUMENT"}}';
    expect(classifyProviderRefusal(400, emptySystem)).toBe('ENDPOINT_INVALID');
    expect(classifyProviderRefusal(400, 'max_tokens exceeds the model context window')).toBe(
      'ENDPOINT_INVALID',
    );
  });
});
