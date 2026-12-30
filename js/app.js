import {
  DEFAULT_CONFIG,
  MAX_OPTIONS,
  cleanName,
  decodeConfig,
  encodeConfig,
  parseWeight,
} from "./config.js";
import { Sound, launchConfetti } from "./effects.js";
import { PALETTE, Wheel, pickWeighted, segmentColor } from "./wheel.js";

const $ = (id) => document.getElementById(id);
const BLANK_ROWS = 3;
const URL_UPDATE_DELAY_MS = 400;
const LANDING_PAUSE_MS = 700;

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const sound = new Sound();
const wheel = new Wheel($("wheel"), onTick);

let config = structuredClone(DEFAULT_CONFIG);
let spinning = false;
let urlTimer;

const newOption = (name = "") => ({ name, weight: 1 });
const activeOptions = () => config.options.filter((option) => option.name.trim());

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
function renderOptions(focusIndex = null) {
  $("options").replaceChildren(...config.options.map(createRow));
  refresh();
  if (focusIndex !== null) $("options").children[focusIndex]?.querySelector(".name").focus();
}

/** Updates everything derived from the config, without touching the inputs. */
function refresh() {
  const active = activeOptions();
  const total = active.reduce((sum, option) => sum + option.weight, 0);

  config.options.forEach((option, i) => {
    const row = $("options").children[i];
    const position = active.indexOf(option);
    const isActive = position !== -1;
    row.querySelector(".swatch").style.background = isActive
      ? segmentColor(position, active.length).fill
      : "";
    row.querySelector(".chance").textContent = isActive
      ? `${Math.round((option.weight / total) * 100)}%`
      : "";
  });

  wheel.setOptions(active);
  $("spin").disabled = active.length < 2;
  // Not `hidden`: that would move the option being typed in on phones.
  $("hint").style.visibility = active.length < 2 ? "visible" : "hidden";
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
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      insertOptions(index + 1, [newOption()]);
    } else if (event.key === "Backspace" && !name.value && config.options.length > 1) {
      event.preventDefault();
      removeOption(index, Math.max(index - 1, 0));
    }
  });
  name.addEventListener("paste", (event) => {
    const lines = event.clipboardData.getData("text").split(/\r?\n/).map(cleanName).filter(Boolean);
    if (lines.length < 2) return;
    event.preventDefault();
    if (!name.value.trim()) config.options.splice(index, 1);
    insertOptions(name.value.trim() ? index + 1 : index, lines.map(newOption));
  });

  weight.value = option.weight;
  weight.addEventListener("change", () => setWeight(weight.value));
  weight.addEventListener("focus", () => weight.select());
  row.querySelector(".less").addEventListener("click", () => setWeight(option.weight - 1));
  row.querySelector(".more").addEventListener("click", () => setWeight(option.weight + 1));
  row.querySelector(".remove").addEventListener("click", () => removeOption(index));
  return row;
}

/** Inserts options and focuses the last one inserted. */
function insertOptions(index, options) {
  const inserted = options.slice(0, MAX_OPTIONS - config.options.length);
  if (!inserted.length) return;
  config.options.splice(index, 0, ...inserted);
  renderOptions(index + inserted.length - 1);
  onConfigChange();
}

function removeOption(index, focusIndex = null) {
  config.options.splice(index, 1);
  if (!config.options.length) config.options.push(newOption());
  renderOptions(focusIndex);
  onConfigChange();
}

// --- Spinning

function onTick() {
  sound.tick();
  $("pointer").animate([{ transform: "rotate(-22deg)" }, { transform: "rotate(0)" }], {
    duration: 160,
    easing: "ease-out",
  });
}

function setSpinning(value) {
  spinning = value;
  $("topbar").inert = value;
  $("editor").inert = value;
  $("spin").disabled = value || activeOptions().length < 2;
}

async function spin() {
  const options = activeOptions();
  if (spinning || options.length < 2) return;

  sound.unlock();
  setSpinning(true);
  document.body.classList.add("dimmed", "zooming");
  $("stage").scrollIntoView({ block: "nearest", behavior: "smooth" });

  const index = pickWeighted(options.map((option) => option.weight));
  const completed = await wheel.spin(
    index,
    reducedMotion.matches
      ? { duration: 1200, turns: 1 }
      : { duration: 7000 + Math.random() * 2000, turns: 8 + Math.floor(Math.random() * 3) },
  );
  if (completed) {
    sound.win();
    await new Promise((resolve) => setTimeout(resolve, LANDING_PAUSE_MS));
  }
  setSpinning(false);
  if (completed) showResult(options[index].name, segmentColor(index, options.length));
  else resetView();
}

function resetView() {
  document.body.classList.remove("dimmed", "zooming");
}

function showResult(name, color) {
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

async function share() {
  saveToUrl();
  const url = location.href;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    // Rejects when the visitor closes the share sheet, which is fine.
    await navigator.share({ title: document.title, url }).catch(() => {});
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    $("share").textContent = "Link copied";
    setTimeout(() => ($("share").textContent = "Share link"), 2000);
  } catch {
    prompt("Copy this link:", url);
  }
}

function setSound(enabled) {
  sound.enabled = enabled;
  $("sound").textContent = enabled ? "Sound on" : "Sound off";
  localStorage.setItem("sound", enabled ? "on" : "off");
}

$("title").addEventListener("input", (event) => {
  config.title = event.target.value;
  onConfigChange();
});
$("add").addEventListener("click", () => insertOptions(config.options.length, [newOption()]));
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
$("share").addEventListener("click", share);
$("sound").addEventListener("click", () => setSound(!sound.enabled));
window.addEventListener("hashchange", loadFromUrl);

setSound(localStorage.getItem("sound") !== "off");
loadFromUrl();
