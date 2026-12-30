# Spin the wheel

A static "spin the wheel" page for making decisions. Add options, give some a higher
weight, spin, and share the wheel as a link.

Plain HTML, CSS and JavaScript: no build step, dependencies or backend.

## Run locally

```bash
python3 -m http.server 8123
```

Then open <http://localhost:8123>. Opening `index.html` directly doesn't work, as
browsers block JavaScript modules on `file://`.

## How it works

- `js/config.js`: the wheel configuration and its URL format
- `js/wheel.js`: picks the winner, draws the wheel and animates it
- `js/effects.js`: sound and confetti
- `js/app.js`: connects the page to the above

The whole wheel is stored in the URL hash, which browsers don't send to the server:

```
#t=Friday+night&o=Cinema&o=Board+games&w=1,3
```

`t` is the title, each `o` an option, and `w` the weights in the same order.

The winner is picked at random by weight before the wheel starts turning. The
animation then ends on that slice.

## Hosting

Upload `index.html`, `favicon.svg`, `css/` and `js/` to any static host. All paths are
relative, so a subfolder works too. Use HTTPS: the browser's copy and share features
need it.
