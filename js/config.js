/**
 * Wheel configuration and its URL format.
 *
 * A wheel is `{ title, options: [{ name, weight }] }`, stored in the URL hash as
 * `#t=Title&o=First&o=Second&w=1,3`. Options with weight 0 stay in the list, but are not
 * on the wheel. The hash is never sent to the server.
 */

export const MAX_WEIGHT = 99;
export const MAX_OPTIONS = 100;
const MAX_NAME_LENGTH = 60;
const MAX_TITLE_LENGTH = 80;

export const DEFAULT_CONFIG = {
  title: "",
  options: [
    { name: "Yes", weight: 1 },
    { name: "No", weight: 1 },
    { name: "Maybe", weight: 1 },
  ],
};

export function parseWeight(value) {
  const weight = Number.parseInt(value, 10);
  return Number.isNaN(weight) ? 1 : Math.min(Math.max(weight, 0), MAX_WEIGHT);
}

export function encodeConfig({ title, options }) {
  const named = options.filter((option) => option.name.trim());
  const params = new URLSearchParams();
  if (title.trim()) params.set("t", title.trim());
  for (const option of named) params.append("o", option.name.trim());
  // Weights go last: chat apps drop trailing punctuation from links, which would
  // otherwise eat the end of an option like "Etc."
  const weights = named.map((option) => option.weight).join(",");
  return `${params}${params.size ? "&" : ""}w=${weights}`;
}

/** Returns null when the hash is empty, i.e. there is no wheel in the URL. */
export function decodeConfig(hash) {
  const query = hash.replace(/^#/, "");
  if (!query) return null;

  const params = new URLSearchParams(query);
  const weights = (params.get("w") ?? "").split(",");
  const options = params
    .getAll("o")
    .slice(0, MAX_OPTIONS)
    .map((name, i) => ({
      name: name.trim().slice(0, MAX_NAME_LENGTH),
      weight: parseWeight(weights[i]),
    }))
    .filter((option) => option.name);
  return { title: (params.get("t") ?? "").slice(0, MAX_TITLE_LENGTH), options };
}
