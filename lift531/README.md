# 531 Trainer

A guided barbell strength app in the spirit of Couch to 5K, using Jim Wendler's
5/3/1 as the training method. It tells you which lift to do today, what to load
on the bar, which plates that means, when to rest, and when to add weight.

Static and self-contained: no build step, no dependencies, no network calls.
It installs as a PWA and works offline. All state lives in `localStorage` under
the key `lift531.v1`, so a training log never leaves the device.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | App shell. Everything else is rendered by JS into `#view`. |
| `app.js` | Program model, state, views, router. Sectioned and numbered. |
| `app.css` | Design tokens and layout, sharing the parent site's type language. |
| `sw.js` | Service worker. Network-first, cache as fallback. |
| `manifest.webmanifest`, `icon.svg` | Install metadata. |

## The program

Four main lifts in Wendler's order: press, deadlift, bench, squat. Every
percentage comes off a *training max* set at 85 or 90 percent of a real one-rep
max, not off the one-rep max itself.

A cycle is four weeks by four lifts, so sixteen sessions:

| Week | Sets | Notes |
| --- | --- | --- |
| 1 | 65% x5, 75% x5, 85% x5+ | last set is all-out |
| 2 | 70% x3, 80% x3, 90% x3+ | last set is all-out |
| 3 | 75% x5, 85% x3, 95% x1+ | last set is all-out |
| 4 | 40% x5, 50% x5, 60% x5 | deload |

At the end of a cycle each lift that hit its prescribed reps on all three
all-out sets goes up (5 lb upper body, 10 lb lower; 2.5 and 5 kg in metric).
Any lift that missed reps is cut to 90 percent of its training max instead,
which is Wendler's reset.

The all-out set is scored with the Epley estimate (`w * r * 0.0333 + w`), which
is what drives the records and the progress chart.

## Changing things

* Assistance templates live in `TEMPLATES` in `app.js`. Each returns a list of
  `{ name, sets, reps, note }` for a given lift id. Adding one means adding a
  key there; the settings screen picks them up automatically.
* Week percentages are in `WEEKS`, warm-ups in `WARMUP`.
* Bar weights, plate inventories, rounding, and per-cycle jumps are in `UNITS`.
* Chart geometry is in `buildChart`. The four series colours are validated for
  colour-vision deficiency against both the light and dark chart surfaces; if
  you change them, re-run a palette validator rather than eyeballing it.

## Testing

```
node lift531/test/logic.test.js
```

The program logic is pure, so `test/harness.js` loads everything above the boot
section into a sandbox with DOM stubs and no browser. The suite covers the
loading maths for every week, warm-ups, plate breakdowns in both units, the
Epley estimate, a full clean cycle, the reset after a missed all-out set, cycle
wraparound, unit conversion of both training maxes and history, and each
assistance template.

## Note

This is an unofficial tool and is not affiliated with Jim Wendler or 5/3/1.
