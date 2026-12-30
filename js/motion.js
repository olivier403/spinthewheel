/**
 * How the wheel moves, independent of how it is drawn.
 *
 * Positions are rotations of the wheel in degrees. Pins on the rim push the pointer
 * aside as they pass: `travel` is how far a pin has moved since first touching it,
 * and once that reaches the pin's `reach`, the pointer snaps back.
 */

const FULL_TURN = 360;
const PIN_SPACING = 20;

// A pin touches the side of the pointer just before reaching the middle.
const CONTACT_LEAD = 1.6;
const MAX_REACH = 6;

const WIND_UP_DEGREES = 14;
const WIND_UP_SECONDS = 0.65;
const PUSH_SECONDS = 0.25;

// Slowdown in degrees per second squared. Low values make the wheel roll slowly for
// longer, so that it's hard to tell early on where it will stop.
const FRICTION = 5;
const PIN_DRAG = 6;
// Air resistance, as a fraction of the speed per second. Only matters at high speed.
const AIR_DRAG = 0.35;
// How hard the bent pointer pushes the wheel back, compared to the push it took.
const POINTER_REBOUND = 0.5;
// Above this speed (degrees per second) pins are averaged out into a constant drag.
const PIN_BY_PIN_SPEED = 120;

const TIME_STEP = 0.002;

const mod = (value, n) => ((value % n) + n) % n;
const lerp = (from, to, t) => from + (to - from) * t;
const easeInOut = (t) => (1 - Math.cos(Math.PI * t)) / 2;

/**
 * Places a pin on every slice boundary, plus extras so that wide slices have some too.
 * Returned in the order in which they pass the pointer.
 *
 * @param segments slices as `{ start, sweep }`, in degrees clockwise from the top
 */
export function createPins(segments) {
  const pins = segments
    .flatMap(({ start, sweep }, segment) => {
      const count = Math.max(1, Math.round(sweep / PIN_SPACING));
      return Array.from({ length: count }, (_, i) => ({
        angle: start + (i * sweep) / count,
        /** The slice at the pointer until this pin has passed. */
        segment,
      }));
    })
    .reverse();

  const neighbor = (i, offset) => pins[mod(i + offset, pins.length)];
  const distance = (from, to) => mod(from.angle - to.angle, FULL_TURN) || FULL_TURN;
  pins.forEach((pin, i) => {
    const smallestGap = Math.min(distance(neighbor(i, -1), pin), distance(pin, neighbor(i, 1)));
    // Pins that are close together can't bend the pointer as far.
    pin.contact = -pin.angle - Math.min(CONTACT_LEAD, smallestGap * 0.2);
  });
  pins.forEach((pin, i) => {
    pin.gap = mod(neighbor(i, 1).contact - pin.contact, FULL_TURN) || FULL_TURN;
    pin.reach = Math.min(MAX_REACH, pin.gap * 0.45);
    // Bending the pointer all the way takes as much energy as PIN_DRAG over the gap.
    pin.stiffness = (2 * PIN_DRAG * pin.gap) / pin.reach ** 2;
  });
  return pins;
}

/** Finds the last pin that touched the pointer, and how far it has moved since. */
export function pinAt(pins, position) {
  const first = pins[0].contact;
  const wrapped = first + mod(position - first, FULL_TURN);
  const index = pins.findLastIndex((pin) => pin.contact <= wrapped);
  const pin = pins[index];
  const travel = wrapped - pin.contact;
  return { index, pin, travel, isTouching: travel < pin.reach };
}

/**
 * Plans a spin that ends on the given slice, launched at roughly the given speed in
 * degrees per second.
 *
 * The slice is fixed beforehand, so the physics don't affect the odds. A faster launch
 * never stops earlier, so a binary search finds all launch speeds that end on the slice.
 * Picking one at random leaves it to chance how close a call it is.
 *
 * @returns the total time in milliseconds, and the position at a given time
 */
export function planSpin(pins, segment, from, speed) {
  const pullBack = Math.min(WIND_UP_DEGREES, roomBehind(pins, from) * 0.9);
  const launch = (launchSpeed) => simulate(pins, from - pullBack, launchSpeed);
  const firstPin = nextPin(pins, from - pullBack).index;
  const segmentAfter = (passed) => pins[mod(firstPin + passed, pins.length)].segment;

  let entry = launch(speed).passed;
  // Start from the beginning of a slice, rather than somewhere halfway.
  while (segmentAfter(entry) !== segment || segmentAfter(entry - 1) === segment) {
    entry++;
  }
  let exit = entry;
  while (segmentAfter(exit) === segment) exit++;

  const slowest = slowestLaunch(launch, entry, speed);
  const tooFast = slowestLaunch(launch, exit, slowest);
  let spin = launch(lerp(slowest, tooFast, Math.random()));
  // The search can miss slices that are too thin to see. This gets as close as possible.
  if (segmentAfter(spin.passed) !== segment) spin = launch(slowest);

  const windUp = WIND_UP_SECONDS * 1000;
  const step = TIME_STEP * 1000;
  return {
    length: windUp + (spin.positions.length - 1) * step,
    positionAt(time) {
      if (time < windUp) return from - pullBack * easeInOut(time / windUp);
      const index = Math.min((time - windUp) / step, spin.positions.length - 1);
      const before = Math.floor(index);
      const after = Math.min(before + 1, spin.positions.length - 1);
      return lerp(spin.positions[before], spin.positions[after], index - before);
    },
  };
}

/** Finds the lowest launch speed that gets the wheel past the given number of pins. */
function slowestLaunch(launch, passed, minSpeed) {
  let tooSlow = minSpeed;
  let fastEnough = minSpeed + 50;
  while (launch(fastEnough).passed < passed) fastEnough += 50;
  for (let i = 0; i < 20; i++) {
    const middle = (tooSlow + fastEnough) / 2;
    if (launch(middle).passed < passed) tooSlow = middle;
    else fastEnough = middle;
  }
  return fastEnough;
}

/** Pushes the wheel up to the given speed, then lets it roll until it stands still. */
function simulate(pins, from, launchSpeed) {
  const first = nextPin(pins, from);
  const positions = [from];
  let position = from;
  let speed = 0;
  let passed = 0;
  let isPinByPin = false;

  let pin = pins[first.index];
  let contact = first.contact;
  let lastRelease = -Infinity;

  for (let time = 0; ; time += TIME_STEP) {
    if (time < PUSH_SECONDS) {
      speed = launchSpeed * Math.min((time + TIME_STEP) / PUSH_SECONDS, 1);
    } else {
      const travel = position - contact;
      const push = isPinByPin && travel > 0 ? pin.stiffness * travel : 0;
      const isRolling = speed > 0;
      const pinForce = isRolling ? push : push * POINTER_REBOUND;
      if (speed === 0 && pinForce <= FRICTION) break;

      const drag = FRICTION + AIR_DRAG * Math.abs(speed) + (isPinByPin ? 0 : PIN_DRAG);
      const pushed = speed - pinForce * TIME_STEP;
      // Friction can stop the wheel, but never turn it around.
      speed = Math.sign(pushed) * Math.max(0, Math.abs(pushed) - drag * TIME_STEP);
      // Let the pointer push back from a standstill, rather than in the same step.
      if (isRolling && speed < 0) speed = 0;
    }

    position += speed * TIME_STEP;
    if (position < lastRelease) {
      // Rolled back against the previous pin, which is now behind the pointer.
      position = lastRelease;
      positions.push(position);
      break;
    }
    while (position - contact >= pin.reach) {
      lastRelease = contact + pin.reach;
      contact += pin.gap;
      passed++;
      pin = pins[(first.index + passed) % pins.length];
      isPinByPin = time > PUSH_SECONDS && speed < PIN_BY_PIN_SPEED;
    }
    positions.push(position);
  }
  return { positions, passed };
}

/** Finds the next pin to snap past the pointer, and the position where it makes contact. */
function nextPin(pins, position) {
  const { index, pin, travel, isTouching } = pinAt(pins, position);
  if (isTouching) return { index, contact: position - travel };
  return { index: (index + 1) % pins.length, contact: position - travel + pin.gap };
}

/** How far the wheel can turn backwards without hitting a pin. */
function roomBehind(pins, position) {
  const { index, pin, travel, isTouching } = pinAt(pins, position);
  if (!isTouching) return travel - pin.reach;
  const previous = pins[mod(index - 1, pins.length)];
  return travel + previous.gap - previous.reach;
}
