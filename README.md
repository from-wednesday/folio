# a folio from-wednesday

I wanted a way to share my physical folio of drawings with people remotely. It's not just a series of images. Each is an object and so is the portfolio itself. Open the cover, turn the sheets and inspect the work as closely as you like.

the folio is built with vanilla HTML, CSS and JavaScript. No dependencies, no build step, no telemetry.

## Features (at 1/1/2027)

- **Folio:** tap, drag, flick or use the keyboard to open the covers and turn sheets.
- **Close look:** pinch or scroll to zoom, with a high-resolution loupe image, rulers in inches and centimetres (pixels for digital works) and optional text descriptions.
- **Index:** a tracing-paper drawer with a rotary list of titles. Jump to a sheet, share it, or enquire about and buy originals.
- **Deep links:** `?sheet=12` opens the folio and turns to that sheet.
- **Accessibility:** high contrast, large type (on screens with room for it), reduced motion, text descriptions, tool material, a left-handed index and full keyboard navigation.

## Running locally

The manifest is loaded with `fetch`, so serve the folder over HTTP rather than opening `index.html` from disk:

```sh
python3 -m http.server 8000
```

Then visit <http://localhost:8000>.

Artwork images are loaded from ImageKit, so you need a network connection to see them.

## Keyboard controls

| Where | Keys | Action |
| --- | --- | --- |
| Folio | `Enter` / `Space` | Open |
| Folio | `←` / `↓` | Next sheet |
| Folio | `→` / `↑` | Previous sheet |
| Folio | `Esc` / `Home` | Close |
| Close look | `+` / `-` | Zoom in / out |
| Close look | Arrow keys | Pan |
| Close look | `Esc` | Leave |
| Index | `I` | Open or close |
| Index | `↑` / `↓` | Move through titles |
| Index | `Tab` | Move to the buttons |
| Index | `Enter` / `Space` | Choose a title or press a button |
| Index | `Esc` | Close |

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page markup |
| `folio.css` | All styling |
| `folio.json` | Manifest of works |
| `folio.js` | Covers, sheets, gestures and deep links |
| `zoom.js` | Close look and rulers |
| `protractor.js` | The protractor in the close look |
| `drawer.js` | Index drawer |
| `rotary.js` | Rotary title list, sharing and enquiries |
| `a11y.js` | Accessibility settings |

Script order in `index.html` matters. `a11y.js` loads first so it receives input before the other layers, and `folio.js` loads last because it creates the drawer and close look.

## Adding a work

Add an entry to `works` in `folio.json`:

```json
{
  "sheet": 65,
  "title": "Title",
  "alt": "A description of the artwork.",
  "original": 400,
  "width": 1200,
  "height": 1600,
  "inMM": 210,
  "previewSource": "https://example.com/preview.jpg",
  "loupeSource": "https://example.com/loupe.jpg"
}
```

| Field | Meaning |
| --- | --- |
| `sheet` | Order in the folio, and the number used by `?sheet=` |
| `alt` | Used as image alt text and as the close look description |
| `original` | Price of the original in whole AUD. `0` means no longer available |
| `width`, `height` | Image dimensions in pixels, used for proportions |
| `inMM` | Real width of the artwork in millimetres. `0` marks a digital painting |
| `previewSource` | Image shown in the folio |
| `loupeSource` | High-resolution image fetched for the close look |

Set `folio.updated` to the current year to extend the copyright line.

To load a different manifest, use `?manifest=<url>`.

## Licence

The code is free for nonprofit use only. All artworks are © Wednesday Dessauer, all rights reserved. See [LICENSE](LICENSE).
