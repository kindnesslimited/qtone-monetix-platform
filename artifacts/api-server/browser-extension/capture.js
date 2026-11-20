/* First-party extension page. Not exposed to websites; no external network access. */
let recording;
let capture;
let chunks = Promise.resolve();

globalThis.stopVideo = async () => {
  if (recording && recording.state !== "inactive") recording.stop();
  if (capture) capture.getTracks().forEach(track => track.stop());
  recording = undefined;
  capture = undefined;
};

globalThis.startVideo = async ({ mimeTypes, bitsPerSecond, width, height, generation }) => {
  await globalThis.stopVideo();
  const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw new Error("No mutually supported video codec");
  capture = await new Promise((resolve, reject) => {
    chrome.tabCapture.capture({
      video: true,
      audio: true,
      videoConstraints: { mandatory: {
        minWidth: width, minHeight: height, maxWidth: width, maxHeight: height, minFrameRate: 15, maxFrameRate: 30,
      } },
    }, stream => {
      if (chrome.runtime.lastError || !stream) reject(new Error(chrome.runtime.lastError?.message || "Tab capture unavailable"));
      else resolve(stream);
    });
  });
  const recorder = new MediaRecorder(capture, { mimeType, videoBitsPerSecond: bitsPerSecond, audioBitsPerSecond: 128000 });
  recording = recorder;
  recorder.ondataavailable = event => {
    if (!event.data.size) return;
    chunks = chunks.catch(() => {}).then(async () => {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        // Codec lists themselves contain commas; only the base64 marker delimits the payload.
        reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf("base64,") + 7));
        reader.onerror = reject;
        reader.readAsDataURL(event.data);
      });
      await globalThis.deliverVideo(data, generation);
    });
  };
  recorder.onerror = () => { void globalThis.stopVideo(); };
  recorder.start(100);
  return { mimeType: recorder.mimeType, width: capture.getVideoTracks()[0].getSettings().width,
    height: capture.getVideoTracks()[0].getSettings().height };
};
