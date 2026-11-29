import assert from 'node:assert/strict';
/** Records real browser frames; bytes are test-only media, never a vendor execution claim. */
export async function seedDecodedVideo(application, page, config) {
  const recorded = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const context = canvas.getContext('2d');
    const stream = canvas.captureStream(10),
      chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    const stopped = new Promise((resolve) => {
      recorder.onstop = resolve;
    });
    const started = performance.now();
    recorder.start();
    for (let index = 0; index < 12; index++) {
      context.fillStyle = index % 2 ? '#f5f5f7' : '#d2d2d7';
      context.fillRect(0, 0, 320, 180);
      context.fillStyle = '#1d1d1f';
      context.font = '18px sans-serif';
      context.fillText('M10 LOCAL TEST VIDEO', 35, 90);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
    const data = [...new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())];
    return { data, durationMs: Math.round(performance.now() - started) };
  });
  assert.ok(recorded.data.length > 1000);
  const source = await application.evaluate(
    (_electron, { config, recorded }) => globalThis.__m10RegisterTestMedia(config, recorded),
    { config, recorded },
  );
  assert.ok(source.assetId && source.versionId);
  return source;
}
