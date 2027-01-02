// Capture directly from Safari. No dependency on Siri or Web Speech.
export function capture(context, status, submit, fail, session) {
  let stream,
    source,
    processor,
    timer,
    cancelled = false,
    ended = false;
  const frames = [];
  let samples = 0,
    lastSpeech = 0,
    speech = 0,
    floor = 0.002;
  function release() {
    clearTimeout(timer);
    if (processor) {
      processor.onaudioprocess = null;
      processor.disconnect();
    }
    source?.disconnect();
    stream?.getTracks().forEach((track) => {
      if (session && !cancelled && session.stream === stream)
        track.enabled = false;
      else track.stop();
    });
  }
  function abort() {
    cancelled = true;
    release();
  }
  function error(message) {
    if (cancelled) return;
    abort();
    fail(message);
  }
  async function finish() {
    if (ended || cancelled) return;
    ended = true;
    release();
    if (!speech) return error("No speech detected. Tap to start again.");
    if (samples < context.sampleRate * 0.2)
      return error(
        "I didn’t hear anything. Check your microphone and try again.",
      );
    status("thinking", "Transcribing on your Mac…");
    try {
      const offline = new OfflineAudioContext(
        1,
        Math.ceil((samples * 16000) / context.sampleRate),
        16000,
      );
      const clip = offline.createBuffer(1, samples, context.sampleRate);
      let offset = 0;
      for (const frame of frames) {
        clip.copyToChannel(frame, 0, offset);
        offset += frame.length;
      }
      const node = offline.createBufferSource();
      node.buffer = clip;
      node.connect(offline.destination);
      node.start();
      const data = (await offline.startRendering()).getChannelData(0);
      const pcm = Int16Array.from(
        data,
        (v) => Math.max(-1, Math.min(1, v)) * 32767,
      );
      if (!cancelled) await submit(pcm.buffer);
    } catch (e) {
      error(e.message || "Couldn’t process your recording. Try again.");
    }
  }
  async function start() {
    status("starting", "Waiting for microphone access…");
    try {
      const pending = session?.stream?.active
        ? session.stream
        : navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
      context.resume().catch(() => {});
      stream = await pending;
      if (cancelled || ended) return release();
      if (session) session.stream = stream;
      stream.getAudioTracks()[0].enabled = true;
      source = context.createMediaStreamSource(stream);
      // A silent output keeps the iOS audio graph running without mic feedback.
      processor = context.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = (event) => {
        if (cancelled || ended) return;
        const frame = event.inputBuffer.getChannelData(0).slice();
        frames.push(frame);
        samples += frame.length;
        let power = 0;
        for (const v of frame) power += v * v;
        const rms = Math.sqrt(power / frame.length);
        const threshold = Math.max(0.005, Math.min(0.035, floor * 3));
        if (rms < threshold) floor = 0.92 * floor + 0.08 * rms;
        if (rms > threshold) {
          if (!speech) {
            clearTimeout(timer);
            timer = setTimeout(finish, 30000);
          }
          speech += frame.length;
          lastSpeech = samples;
        }
        // Keep a short lead-in, not the entire quiet wait between turns.
        if (!speech && samples > context.sampleRate * 0.45)
          samples -= frames.shift().length;
        if (
          speech > context.sampleRate * 0.18 &&
          samples - lastSpeech > context.sampleRate * (speech < context.sampleRate * 2.8 ? 0.5 : 0.82)
        )
          void finish();
        else if (samples >= context.sampleRate * 30) void finish();
      };
      source.connect(processor);
      processor.connect(context.destination);
      stream.getAudioTracks()[0].onended = () => {
        if (!ended) error("Microphone disconnected. Tap to reconnect.");
      };
      timer = setTimeout(finish, 20000);
      status("listening", "Listening · Tap again to finish");
      await context.resume();
    } catch (e) {
      error(
        e.name === "NotAllowedError" || e.name === "SecurityError"
          ? "Microphone blocked. In Safari, open Page Menu → Website Settings → Microphone → Allow, then reload."
          : e.name === "NotFoundError"
            ? "No microphone found. Check your audio device."
            : "Can’t start the microphone. Close any active call and try again, or use keyboard dictation.",
      );
    }
  }
  return { start, finish, abort };
}
