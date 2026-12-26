# eddy

A touch playground for particles, liquid and flowing ink. The simulation is Blood compiled to
WebAssembly; the page around it draws the result with WebGL 2 and builds its controls from a table
the simulation hands over.

Three layers share one force field and can push each other:

- **Particles**: up to 100,000 of them, free, flocking, or following attraction rules between
  kinds. The code and the setting keys call them sparks, because liquid is made of particles too.
- **Liquid**: up to 9,000 drops that keep a target density, drawn as one skin.
- **Ink**: an incompressible fluid on a grid, carrying colour and heat.

## Build

```sh
blood build eddy --cdylib --target wasm32-unknown-unknown -o target/eddy/eddy.wasm
blood build eddy.main -o target/eddy/pack
target/eddy/pack apps/eddy/web target/eddy/eddy.wasm target/eddy/eddy.html
```

The result is one HTML file with everything inside. Open it in a browser with WebAssembly SIMD and
WebGL 2 (iOS 16.4 or later).

## Where things are

| File | What it holds |
|---|---|
| `knobs.blood` | Every setting: name, range, start and help. The controls are built from this |
| `world.blood` | The live world: fingers, waves, and the order the layers step in |
| `ink.blood`, `liquid.blood`, `sparks.blood` | The three layers |
| `field.blood`, `stroke.blood` | Forces that act everywhere, and what a finger does |
| `code.blood`, `presets.blood` | Setups as one line of text, the built-in ones, and Surprise |
| `wire.blood` | The `eddy_*` exports the page calls |
| `main.blood` | The packer |
| `web/` | The page: drawing, controls, input. `meter.js` is the frame counter and Performance page |

To add a setting, add a variant to `Knob` and a row to `KNOBS` at the same place, then read it with
`w.dial(.Name)`. The page picks it up by itself.

## Setups as text

`eddy1 gravity=1.5~sine,0.5,0.25,0 @whirl,0.5,0.5,1,0.3,0,0,0.5,0` sets gravity, makes it sway, and
places a whirl in the middle. Settings at their starting value are left out, unknown words are
skipped, and every number is fitted to its range.
