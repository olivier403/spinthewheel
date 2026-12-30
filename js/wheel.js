const INK = "#14172a";
const WHITE = "#ffffff";
const RIM = "#2b3152";

export const PALETTE = [
  { fill: "#d93a30", text: WHITE },
  { fill: "#f6b82e", text: INK },
  { fill: "#3457d5", text: WHITE },
  { fill: "#f590b9", text: INK },
  { fill: "#197a62", text: WHITE },
  { fill: "#f4812f", text: INK },
  { fill: "#5b2a86", text: WHITE },
  { fill: "#7fcbea", text: INK },
];

const FULL_TURN = 360;
const WIND_UP_DEGREES = 14;
const WIND_UP_MS = 650;
const PEG_SPACING_DEGREES = 20;

const toRadians = (degrees) => (degrees * Math.PI) / 180;
const mod = (value, n) => ((value % n) + n) % n;
const easeInOut = (t) => (1 - Math.cos(Math.PI * t)) / 2;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;

export function segmentColor(index, count) {
  // Without this the last slice could match the first one, which it touches.
  const wraps = index > 0 && index === count - 1 && index % PALETTE.length === 0;
  return PALETTE[wraps ? 4 : index % PALETTE.length];
}

/** Picks a random index, with probability proportional to its weight. */
export function pickWeighted(weights) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let remaining = (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * total;
  return weights.findIndex((weight) => (remaining -= weight) < 0);
}

/**
 * Draws the wheel and animates it. Angles are in degrees, clockwise from the
 * pointer at the top.
 */
export class Wheel {
  #canvas;
  #onTick;
  #segments = [];
  #pegs = [];
  #rotation = 0;
  #cancelSpin = null;

  /** @param onTick called whenever a peg on the rim passes the pointer */
  constructor(canvas, onTick) {
    this.#canvas = canvas;
    this.#onTick = onTick;
    new ResizeObserver(() => this.#draw()).observe(canvas);
  }

  /** Replaces the options shown, and cancels any spin in progress. */
  setOptions(options) {
    this.#cancelSpin?.();
    const total = options.reduce((sum, option) => sum + option.weight, 0);
    let start = 0;
    this.#segments = options.map(({ name, weight }, i) => {
      const sweep = (weight / total) * FULL_TURN;
      const segment = { name, start, sweep, color: segmentColor(i, options.length) };
      start += sweep;
      return segment;
    });
    // One peg on every slice boundary, plus extras so that wide slices tick too.
    this.#pegs = this.#segments.flatMap(({ start, sweep }) => {
      const count = Math.max(1, Math.round(sweep / PEG_SPACING_DEGREES));
      return Array.from({ length: count }, (_, i) => start + (i * sweep) / count);
    });
    this.#draw();
  }

  /** Spins to the given option. Resolves to false if the spin was cancelled. */
  spin(index, { duration, turns }) {
    const { start, sweep } = this.#segments[index];
    // Anywhere in the slice, so near misses happen, but never exactly on a line.
    const landing = start + sweep * (0.03 + 0.94 * Math.random());
    const from = this.#rotation;
    const pulledBack = from - WIND_UP_DEGREES;
    const target = from + turns * FULL_TURN + mod(-landing - from, FULL_TURN);

    return new Promise((resolve) => {
      let frame = 0;
      let startTime = null;
      const finish = (completed) => {
        cancelAnimationFrame(frame);
        this.#cancelSpin = null;
        this.#rotation = mod(this.#rotation, FULL_TURN);
        resolve(completed);
      };
      const step = (now) => {
        startTime ??= now;
        const elapsed = now - startTime;
        const progress = Math.min((elapsed - WIND_UP_MS) / duration, 1);
        if (progress < 0) {
          this.#rotate(from - WIND_UP_DEGREES * easeInOut(elapsed / WIND_UP_MS));
        } else {
          this.#rotate(pulledBack + (target - pulledBack) * easeOutCubic(progress));
        }
        if (progress === 1) finish(true);
        else frame = requestAnimationFrame(step);
      };
      this.#cancelSpin = () => finish(false);
      frame = requestAnimationFrame(step);
    });
  }

  #pegAtPointer() {
    const angle = mod(-this.#rotation, FULL_TURN);
    return this.#pegs.findLastIndex((peg) => peg <= angle);
  }

  #rotate(rotation) {
    const previousPeg = this.#pegAtPointer();
    const isForward = rotation > this.#rotation;
    this.#rotation = rotation;
    // Rotating the element instead of redrawing keeps this smooth on phones.
    this.#canvas.style.transform = `rotate(${rotation}deg)`;
    if (isForward && this.#pegAtPointer() !== previousPeg) this.#onTick();
  }

  #draw() {
    const size = this.#canvas.clientWidth;
    if (!size) return;
    const scale = window.devicePixelRatio || 1;
    this.#canvas.width = this.#canvas.height = Math.round(size * scale);

    const ctx = this.#canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.translate(size / 2, size / 2);
    const radius = size / 2;
    const rim = Math.max(10, size * 0.032);

    ctx.fillStyle = RIM;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();

    if (!this.#segments.length) {
      ctx.fillStyle = "#9aa0b8";
      ctx.beginPath();
      ctx.arc(0, 0, radius - rim, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const segment of this.#segments) this.#drawSegment(ctx, segment, radius - rim);

    ctx.fillStyle = WHITE;
    for (const peg of this.#pegs) {
      const angle = toRadians(peg - 90);
      const distance = radius - rim / 2;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, rim * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  #drawSegment(ctx, { name, start, sweep, color }, radius) {
    // Canvas measures angles from the right-hand side, hence the -90.
    const from = toRadians(start - 90);
    const to = toRadians(start + sweep - 90);
    ctx.fillStyle = color.fill;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, radius, from, to);
    ctx.closePath();
    ctx.fill();

    const sliceHeight = toRadians(Math.min(sweep, 90)) * radius * 0.6;
    const largestFont = Math.min(radius * 0.115, sliceHeight * 0.75);
    if (largestFont < 5) return;

    ctx.save();
    ctx.rotate((from + to) / 2);
    ctx.fillStyle = color.text;
    const maxWidth = radius * 0.65;
    const setFont = (size) => {
      ctx.font = `700 ${size}px ${getComputedStyle(this.#canvas).fontFamily}`;
    };
    setFont(largestFont);
    // Shrink long names to fit, but only so far: beyond that they get cut off.
    // In steps, because system fonts space their letters wider at small sizes.
    for (let scale = 0.95; scale >= 0.5 && ctx.measureText(name).width > maxWidth; scale -= 0.05) {
      setFont(largestFont * scale);
    }
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(truncate(ctx, name, maxWidth), radius * 0.93, 0);
    ctx.restore();
  }
}

function truncate(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const characters = [...text];
  while (characters.length && ctx.measureText(`${characters.join("")}…`).width > maxWidth) {
    characters.pop();
  }
  return `${characters.join("").trimEnd()}…`;
}
