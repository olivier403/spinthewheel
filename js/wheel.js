import { createPins, pinAt, planSpin } from "./motion.js";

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
const POINTER_SNAP_MS = 45;

// Relative to the size of the wheel. The pivot must match `.pointer` in the CSS.
const RIM_WIDTH = 0.032;
const PIN_DISTANCE = 0.5 - RIM_WIDTH / 2;
const POINTER_PIVOT_HEIGHT = 0.06;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/** The angle at which the pointer rests against a pin that has pushed it this far. */
function pointerBend(travel) {
  const sideways = toRadians(travel) * PIN_DISTANCE;
  const distanceToPin = POINTER_PIVOT_HEIGHT + RIM_WIDTH / 2;
  return (Math.atan(sideways / distanceToPin) * 180) / Math.PI;
}

/**
 * Picks a color for each slice, given the places of their options in the full list.
 * Options keep their color when others are taken off the wheel, unless that puts two
 * slices of the same color side by side.
 */
export function sliceColors(places) {
  const preferred = places.map((place) => place % PALETTE.length);
  const chosen = [];
  preferred.forEach((color, i) => {
    const isLast = i > 0 && i === places.length - 1;
    const previous = chosen[i - 1];
    const next = isLast ? chosen[0] : preferred[i + 1];
    if (color !== previous && !(isLast && color === next)) {
      chosen.push(color);
      return;
    }
    // Look for a replacement halfway along the palette, away from the usual neighbors.
    let replacement = (color + 4) % PALETTE.length;
    while (replacement === previous || replacement === next) {
      replacement = (replacement + 1) % PALETTE.length;
    }
    chosen.push(replacement);
  });
  return chosen.map((color) => PALETTE[color]);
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
  #pointer;
  #onTick;
  #segments = [];
  #pins = [];
  // Slightly turned, so that the pointer doesn't start out on a pin.
  #rotation = -8;
  #bend = 0;
  #cancelSpin = null;

  /** @param onTick called whenever the pointer snaps back from a pin on the rim */
  constructor(canvas, pointer, onTick) {
    this.#canvas = canvas;
    this.#canvas.style.transform = `rotate(${this.#rotation}deg)`;
    this.#pointer = pointer;
    this.#onTick = onTick;
    new ResizeObserver(() => this.#draw()).observe(canvas);
  }

  /**
   * Replaces the slices shown, and cancels any spin in progress.
   *
   * @param slices the slices as `{ name, weight, color }`
   */
  setSlices(slices) {
    this.#cancelSpin?.();
    const total = slices.reduce((sum, slice) => sum + slice.weight, 0);
    let start = 0;
    this.#segments = slices.map(({ name, weight, color }) => {
      const sweep = (weight / total) * FULL_TURN;
      const segment = { name, start, sweep, color };
      start += sweep;
      return segment;
    });
    this.#pins = createPins(this.#segments);
    // Changing the options can move a pin to where the pointer is.
    const current = this.#pins.length ? pinAt(this.#pins, this.#rotation) : null;
    this.#bendPointer(current?.isTouching ? pointerBend(current.travel) : 0);
    this.#draw();
  }

  /**
   * Spins to the given option, launched at roughly the given speed in degrees per
   * second. Resolves to false if the spin was cancelled.
   */
  spin(index, speed) {
    const { length, positionAt } = planSpin(this.#pins, index, this.#rotation, speed);

    return new Promise((resolve) => {
      let frame = 0;
      let startTime = null;
      let previousTime = null;
      const finish = (completed) => {
        cancelAnimationFrame(frame);
        this.#cancelSpin = null;
        this.#rotation %= FULL_TURN;
        resolve(completed);
      };
      const step = (now) => {
        startTime ??= now;
        this.#rotate(positionAt(now - startTime), now - (previousTime ?? now));
        previousTime = now;
        if (now - startTime >= length) finish(true);
        else frame = requestAnimationFrame(step);
      };
      this.#cancelSpin = () => finish(false);
      frame = requestAnimationFrame(step);
    });
  }

  #rotate(rotation, elapsedMs) {
    const before = pinAt(this.#pins, this.#rotation);
    const after = pinAt(this.#pins, rotation);
    const hasReleased =
      rotation > this.#rotation &&
      (before.index === after.index
        ? before.isTouching && !after.isTouching
        : before.isTouching || !after.isTouching);

    this.#rotation = rotation;
    // Rotating the element instead of redrawing keeps this smooth on phones.
    this.#canvas.style.transform = `rotate(${rotation}deg)`;

    let bend = this.#bend * Math.exp(-elapsedMs / POINTER_SNAP_MS);
    if (hasReleased) bend = Math.max(bend, pointerBend(before.pin.reach));
    if (after.isTouching) bend = Math.max(bend, pointerBend(after.travel));
    this.#bendPointer(bend);
    if (hasReleased) this.#onTick();
  }

  #bendPointer(degrees) {
    this.#bend = degrees;
    this.#pointer.style.transform = `rotate(${-degrees}deg)`;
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
    const rim = size * RIM_WIDTH;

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
    for (const pin of this.#pins) {
      const angle = toRadians(pin.angle - 90);
      const distance = size * PIN_DISTANCE;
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
