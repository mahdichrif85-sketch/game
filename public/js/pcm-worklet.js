// Ultra-lightweight AudioWorkletProcessor for 16kHz Live Relay Voice streaming
class LiveMicCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._sampleTarget = Math.max(1280, Math.round(sampleRate * 0.12)); // ~120ms chunks
  }

  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length) {
      const ch = input[0];
      for (let i = 0; i < ch.length; i++) {
        this._buffer.push(ch[i]);
      }
      if (this._buffer.length >= this._sampleTarget) {
        const chunk = new Float32Array(this._buffer);
        this._buffer = [];
        this.port.postMessage(chunk, [chunk.buffer]);
      }
    }
    return true;
  }
}

registerProcessor('live-mic-capture', LiveMicCaptureProcessor);
