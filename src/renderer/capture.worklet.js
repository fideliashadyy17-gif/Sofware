/** Reçoit le son du micro et le rend par blocs de 50 ms, en 16 bits. */
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Int16Array(800); this.n = 0; }
  process(inputs) {
    const c = inputs[0]?.[0]; if (!c) return true;
    for (let i = 0; i < c.length; i++) { const v = Math.max(-1, Math.min(1, c[i])); this.b[this.n++] = v < 0 ? v * 32768 : v * 32767; if (this.n === 800) { this.port.postMessage(this.b, [this.b.buffer]); this.b = new Int16Array(800); this.n = 0; } }
    return true;
  }
}
registerProcessor('capture', Capture);
