import { DEFAULT_CONFIG, MAX_OPTIONS, decodeConfig, encodeConfig, parseWeight } from "./config.js";
import { Sound, launchConfetti } from "./effects.js";
import { PALETTE, Wheel, pickWeighted, sliceColors } from "./wheel.js";

const $ = (id) => document.getElementById(id);
const BLANK_ROWS = 3;
const URL_UPDATE_DELAY_MS = 400;
const LANDING_PAUSE_MS = 700;

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const sound = new Sound();
const wheel = new Wheel($("wheel"), $("pointer"), () => sound.tick());

let config = structuredClone(DEFAULT_CONFIG);
let spinning = false;
let urlTimer;

const newOption = () => ({ name: "", weight: 1 });

/** The slices on the wheel: every option that has a name and a weight above 0. */
function activeSlices() {
  const named = config.options.filter((option) => option.name.trim());
  const active = named.filter((option) => option.weight > 0);
  const colors = sliceColors(active.map((option) => named.indexOf(option)));
  return active.map((option, i) => ({
    option,
    name: option.name,
    weight: option.weight,
    color: colors[i],
  }));
}

// --- Configuration and URL

function loadFromUrl() {
  clearTimeout(urlTimer);
  $("result").close();
  config = decodeConfig(location.hash) ?? structuredClone(DEFAULT_CONFIG);
  if (!config.options.length) {
    config.options = Array.from({ length: BLANK_ROWS }, () => newOption());
  }
  $("title").value = config.title;
  renderOptions();
}

function saveToUrl() {
  clearTimeout(urlTimer);
  history.replaceState(null, "", `#${encodeConfig(config)}`);
}

function onConfigChange() {
  refresh();
  // Safari throws when the URL is updated too often, so wait for a typing pause.
  clearTimeout(urlTimer);
  urlTimer = setTimeout(saveToUrl, URL_UPDATE_DELAY_MS);
}

// --- Editor

/** Rebuilds the option rows. Only needed when rows are added or removed. */
function renderOptions() {
  $("options").replaceChildren(...config.options.map(createRow));
  refresh();
}

function focusOption(index) {
  $("options").children[index]?.querySelector(".name").focus();
}

/** Updates everything derived from the config, without touching the inputs. */
function refresh() {
  const slices = activeSlices();
  const total = slices.reduce((sum, slice) => sum + slice.weight, 0);

  config.options.forEach((option, i) => {
    const row = $("options").children[i];
    const slice = slices.find((slice) => slice.option === option);
    row.classList.toggle("off", option.weight === 0);
    row.querySelector(".swatch").style.background = slice?.color.fill ?? "";
    row.querySelector(".less").disabled = option.weight === 0;
    row.querySelector(".chance").textContent = slice
      ? `${Math.round((slice.weight / total) * 100)}%`
      : "";
  });

  wheel.setSlices(slices);
  $("spin").disabled = slices.length < 2;
  // Not `hidden`: that would move the option being typed in on phones.
  $("hint").style.visibility = slices.length < 2 ? "visible" : "hidden";
  $("add").disabled = config.options.length >= MAX_OPTIONS;
  document.title = config.title.trim() || "Spin the wheel";
}

function createRow(option, index) {
  const row = $("option-template").content.cloneNode(true).firstElementChild;
  const name = row.querySelector(".name");
  const weight = row.querySelector(".weight");

  const setWeight = (value) => {
    option.weight = parseWeight(value);
    weight.value = option.weight;
    onConfigChange();
  };

  name.value = option.name;
  name.placeholder = `Option ${index + 1}`;
  name.addEventListener("input", () => {
    option.name = name.value;
    onConfigChange();
  });
  name.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      insertOption(index + 1);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(index + (event.key === "ArrowUp" ? -1 : 1));
    }
  });

  weight.value = option.weight;
  weight.addEventListener("change", () => setWeight(weight.value));
  weight.addEventListener("focus", () => weight.select());
  row.querySelector(".less").addEventListener("click", () => setWeight(option.weight - 1));
  row.querySelector(".more").addEventListener("click", () => setWeight(option.weight + 1));
  row.querySelector(".remove").addEventListener("click", () => removeOption(index));
  return row;
}

function insertOption(index) {
  if (config.options.length >= MAX_OPTIONS) return;
  config.options.splice(index, 0, newOption());
  renderOptions();
  focusOption(index);
  onConfigChange();
}

function removeOption(index) {
  config.options.splice(index, 1);
  if (!config.options.length) config.options.push(newOption());
  renderOptions();
  onConfigChange();
}

/** Sorts the options alphabetically, with unnamed ones last. */
function sortOptions() {
  const isBlank = (option) => !option.name.trim();
  config.options.sort(
    (a, b) =>
      isBlank(a) - isBlank(b) ||
      a.name.trim().localeCompare(b.name.trim(), undefined, { numeric: true }),
  );
  renderOptions();
  onConfigChange();
}

// --- Spinning

function setSpinning(value) {
  spinning = value;
  $("topbar").inert = value;
  $("editor").inert = value;
  $("spin").disabled = value || activeSlices().length < 2;
}

async function spin() {
  const slices = activeSlices();
  if (spinning || slices.length < 2) return;

  sound.unlock();
  setSpinning(true);
  document.body.classList.add("dimmed", "zooming");
  $("stage").scrollIntoView({ block: "nearest", behavior: "smooth" });

  const index = pickWeighted(slices.map((slice) => slice.weight));
  const speed = reducedMotion.matches ? 150 : 650 + Math.random() * 250;
  const completed = await wheel.spin(index, speed);
  if (completed) {
    sound.win();
    await new Promise((resolve) => setTimeout(resolve, LANDING_PAUSE_MS));
  }
  setSpinning(false);
  if (completed) showResult(slices[index]);
  else resetView();
}

function resetView() {
  document.body.classList.remove("dimmed", "zooming");
}

function showResult({ name, color }) {
  const dialog = $("result");
  const pointer = $("pointer").getBoundingClientRect();
  const longestWord = Math.max(6, ...name.split(/\s+/).map((word) => word.length));
  document.documentElement.style.setProperty("--fill", color.fill);
  dialog.style.setProperty("--text", color.text);
  dialog.style.setProperty("--origin", `${pointer.x + pointer.width / 2}px ${pointer.bottom}px`);
  dialog.style.setProperty("--longest-word", longestWord);
  $("result-title").textContent = config.title.trim() || "The wheel says";
  $("winner").textContent = name;
  dialog.showModal();
  if (!reducedMotion.matches) {
    const fills = PALETTE.map(({ fill }) => fill).filter((fill) => fill !== color.fill);
    launchConfetti($("confetti"), fills);
  }
}

async function closeResult() {
  const dialog = $("result");
  const fade = dialog.animate({ opacity: [1, 0] }, { duration: 250, fill: "forwards" });
  await fade.finished;
  dialog.close();
  fade.cancel();
}

// --- Sharing and sound

async function copyLink() {
  saveToUrl();
  try {
    await navigator.clipboard.writeText(location.href);
    $("copy").textContent = "Copied";
    setTimeout(() => ($("copy").textContent = "Copy link"), 2000);
  } catch {
    prompt("Copy this link:", location.href);
  }
}

function setSound(enabled) {
  sound.enabled = enabled;
  $("sound").ariaPressed = enabled;
  localStorage.setItem("sound", enabled ? "on" : "off");
}

$("title").addEventListener("input", (event) => {
  config.title = event.target.value;
  onConfigChange();
});
$("add").addEventListener("click", () => insertOption(config.options.length));
$("sort").addEventListener("click", sortOptions);
$("spin").addEventListener("click", spin);
$("wheel").addEventListener("click", spin);
$("again").addEventListener("click", async () => {
  sound.unlock();
  await closeResult();
  spin();
});
$("close").addEventListener("click", closeResult);
$("result").addEventListener("cancel", (event) => {
  event.preventDefault();
  closeResult();
});
// Zooms back out once the result covers the wheel.
$("result").addEventListener("animationend", () => document.body.classList.remove("zooming"));
$("result").addEventListener("close", () => {
  // Fires just after "Spin again" has started a new spin, which keeps the lights down.
  if (spinning) return;
  resetView();
  $("spin").focus({ preventScroll: true });
});
$("copy").addEventListener("click", copyLink);
$("sound").addEventListener("click", () => setSound(!sound.enabled));
window.addEventListener("hashchange", loadFromUrl);

setSound(localStorage.getItem("sound") !== "off");
loadFromUrl();
