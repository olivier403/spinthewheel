/** Sound effects, generated on the fly so there are no audio files to load. */
export class Sound {
  enabled = true;
  #context = null;
  #lastTick = 0;

  /** Must be called from a click handler, browsers block audio otherwise. */
  unlock() {
    if (!this.enabled) return;
    this.#context ??= new AudioContext();
    this.#context.resume();
  }

  tick() {
    // At full speed pins pass faster than the ear can separate.
    const now = performance.now();
    if (now - this.#lastTick < 35) return;
    this.#lastTick = now;
    this.#play({ type: "square", frequency: 1100, length: 0.035, volume: 0.06 });
  }

  win() {
    [523, 659, 784, 1047].forEach((frequency, i) => {
      this.#play({ type: "triangle", frequency, length: 0.45, volume: 0.2, delay: i * 0.09 });
    });
  }

  #play({ type, frequency, length, volume, delay = 0 }) {
    if (!this.enabled || !this.#context) return;
    const start = this.#context.currentTime + delay;
    const oscillator = new OscillatorNode(this.#context, { type, frequency });
    const gain = new GainNode(this.#context, { gain: 0 });
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    oscillator.connect(gain).connect(this.#context.destination);
    oscillator.start(start);
    oscillator.stop(start + length);
  }
}

/** Rains confetti until every piece has left the canvas or the canvas is hidden. */
export function launchConfetti(canvas, colors) {
  const width = (canvas.width = canvas.clientWidth);
  const height = (canvas.height = canvas.clientHeight);
  const ctx = canvas.getContext("2d");
  const random = (min, max) => min + Math.random() * (max - min);

  let pieces = Array.from({ length: Math.min(160, Math.round(width / 5)) }, () => ({
    x: random(0, width),
    y: random(-height, -10),
    size: random(7, 14),
    fall: random(220, 460),
    drift: random(-40, 40),
    angle: random(0, Math.PI * 2),
    turn: random(-5, 5),
    color: colors[Math.floor(Math.random() * colors.length)],
  }));

  let previous = performance.now();
  const step = (now) => {
    const seconds = Math.min((now - previous) / 1000, 0.05);
    previous = now;
    ctx.clearRect(0, 0, width, height);
    for (const piece of pieces) {
      piece.y += piece.fall * seconds;
      piece.x += piece.drift * seconds;
      piece.angle += piece.turn * seconds;
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.angle);
      ctx.fillStyle = piece.color;
      // Squashing one side makes the flat rectangles look like they tumble.
      ctx.scale(1, Math.cos(piece.angle * 2));
      ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      ctx.restore();
    }
    pieces = pieces.filter((piece) => piece.y < height + 20);
    if (pieces.length && canvas.clientWidth) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
