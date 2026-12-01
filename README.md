# Plan to Walkthrough — demo

[![CI](https://github.com/BartuOzasci/plan-to-walkthrough-demo/actions/workflows/ci.yml/badge.svg)](https://github.com/BartuOzasci/plan-to-walkthrough-demo/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Turns a 2D architectural floor plan (**DXF**) into a furnished, lit, **walkable 3D apartment** in the browser.
Walls, openings, rooms, doors, windows and furniture are detected from the drawing at runtime — nothing about a
specific plan is hard-coded.

**▶ Live demo: https://bartuozasci.github.io/plan-to-walkthrough-demo/**

> **Status: v1.0 demo.** Tested on two sample drawings in different drafting styles (see [Sample plans](#sample-plans)).

*Türkçe özet aşağıda.*

| | |
| --- | --- |
| ![Living room by day](docs/screenshots/living-day.jpg) | ![Bedroom at night](docs/screenshots/bedroom-night.jpg) |
| *Living room + kitchen, afternoon sun* | *Bedroom at night, lamps and city lights* |
| ![Dollhouse view](docs/screenshots/dollhouse.jpg) | ![Exterior at sunset](docs/screenshots/exterior-sunset.jpg) |
| *Dollhouse view (walls cut at 1.2 m)* | *Exterior at sunset* |
| ![Minimap](docs/screenshots/minimap.jpg) | ![Second sample plan](docs/screenshots/sample-1plus1-blocks.jpg) |
| *Map drawn from the DXF linework (M)* | *Second sample: blocks + English layer names* |

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:5173. To load another drawing, put it in `public/` and open
`http://localhost:5173/?dxf=your_plan.dxf`. The start screen links to the bundled sample plans.

## Features

- **DXF → 3D**
  - Walls with real openings, sills and lintels.
  - Floors, ceilings, baseboards, façade, and a balcony with a glass railing.
- **Any reasonable DXF**
  - Block references (INSERT) are expanded, including scaled, rotated, mirrored and nested blocks.
  - Layer roles are recognised by name (A-WALL / DUVAR, A-DOOR / KAPI, A-GLAZ / PENCERE, A-FURN / MOBILYA…).
  - Unclassified entities are never dropped: they are logged and drawn in red.
- **Validation table (V)**
  - For the original sample: a comparison with the reference facts.
  - For any other drawing: an inventory of what was detected, plus consistency checks (area texts vs computed areas).
- **First person**
  - Move the mouse to look around (no click; the screen edge keeps turning); WASD, run, jump and fly/noclip.
  - Low edges such as door sill rails and thresholds are stepped over.
- **Furniture placement rules**
  - Generated pieces never overlap, never stand in a door swing or in front of a doorway, and stay
    inside their room.
  - Pieces drawn in a door's way are slid along their wall (a bed together with its nightstands);
    if there is no room, a warning is logged.
  - A placement audit (`npm run audit-furniture`, part of the tests) checks both sample plans.
  - Capsule collision (three-mesh-bvh).
  - Doors, wardrobes and the fridge open with E.
- **Furniture**
  - Every DXF furniture outline becomes a 3D piece, placed in the right room and facing the right way.
  - Sofas, coffee table, dining table and chairs, nightstands and plants use CC0 glTF models from
    [Poly Haven](https://polyhaven.com). The rest is procedural.
  - Generated decor around them: rugs, lamps, plants, art, curtains.
- **Look**
  - PBR textures: scanned CC0 maps from Poly Haven (wood floor, marble and travertine tiles, concrete,
    fabric) plus procedurally generated sets.
  - A physically based sky that also lights the scene. An HDRI is optional.
  - Sun with soft shadows; time of day from morning to night.
  - A distant city whose windows light up at night.
- **Light**
  - Window daylight, plus room lights that never leak through walls.
  - Ambient occlusion (N8AO), bloom and SMAA.
- **Navigation**
  - Dollhouse view with cut walls.
  - A minimap drawn from the DXF linework.
  - Teleport to any room.
- **Performance**
  - Merged meshes and instancing.
  - Shadows re-rendered only when something moves.
  - Adaptive resolution aiming at 60 fps, with an optional render-stats overlay.

## Controls

| Input | Action |
| --- | --- |
| Mouse movement | Look around. No cursor and no click: you aim with the centre dot. The mouse is captured when the browser allows it; otherwise the hidden cursor at the left / right edge keeps turning. Drag-to-look can be chosen in the settings. |
| W A S D / arrows | Move |
| Shift | Run |
| Space | Jump (fly: up) |
| E | Open / close a door, wardrobe or fridge |
| L | Lights of the current room on / off |
| T / Shift+T | Time of day +1 h / −1 h |
| F | Fly / noclip (C: down) |
| O | Dollhouse view ↔ walk |
| M | Minimap: corner → large → off |
| 1 – 9 | Teleport to a room (DXF label order) |
| V | Validation table |
| R | Reset the dollhouse camera |
| Esc | Pause |

More settings (time of day, lights, textures, post-processing, adaptive resolution, render stats, mouse mode) are
in the panel shown in the dollhouse view and on the pause screen.

## Sample plans

| File | Style |
| --- | --- |
| `public/2plus1_kat_plani.dxf` | 2+1 apartment, Turkish layer names (A-DUVAR, A-KAPI…), plain geometry. Has reference facts. |
| `public/sample_1plus1_blocks.dxf` | 1+1 apartment, English layer names (A-WALL, A-DOOR, A-GLAZ, A-FURN…). Doors, windows and furniture are blocks (scaled, rotated, mirrored); rotated north arrow. Generated by `npm run sample-plan`. |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Type-check and production build (`dist/`) |
| `npm run preview` | Serve the production build |
| `npm test` | Unit and end-to-end tests (Vitest): geometry, block transforms, layer roles, both sample plans |
| `npm run lint` / `npm run format` | Biome: lint + formatting check / fix |
| `npm run typecheck` | TypeScript only |
| `npm run validate [file.dxf]` | Print the validation table in the terminal |
| `npm run textures` | Regenerate the procedural texture sets in `public/textures` |
| `npm run sample-plan` | Regenerate the second sample DXF |
| `npm run audit-furniture [file.dxf]` | List furniture that overlaps, stands in a door swing or doorway, or leaves its room |

CI runs lint, typecheck, tests, both validations and the build on every push. Pushes to `main` are deployed to
GitHub Pages.

## Configuration

Every tunable lives in [`src/config.ts`](src/config.ts). This covers:
- DXF layer names and keywords
- heights (ceiling, sills, doors)
- materials and textures
- the per-room wall colours
- furniture sizes
- player speed and mouse mode
- the sun's latitude and date
- light levels
- post-processing
- performance

**Textures:** the sets in `public/textures` are generated procedurally by `scripts/make-textures.ts`
(CC0). Scanned maps listed in `public/textures/scanned.json` replace them (currently five Poly Haven sets
in `public/textures/ph`); the generated set stays as each one's fallback. A per-set `roughnessScale`
tames glossy scans.

**HDRI:** put an equirectangular `.hdr` in `public/hdri` and set `CONFIG.sky.hdri.file`.

**GLTF furniture:** `CONFIG.furniture.models` maps a furniture type to a glTF model.
- `fit: 'contain'` scales the model into the DXF footprint; `'real'` keeps its real size.
- `keep` lists procedural parts to keep on top of the model (the bedside lamp on the nightstand model).
- If loading fails, the procedural piece stays.

The bundled models are in `public/models` (Poly Haven, CC0).

## What a drawing needs

- **Walls:** closed outlines on a wall layer, with gaps at the openings.
  - Openings 0.30–3.60 m wide.
  - Walls at most 0.45 m thick.
- **Doors:** a leaf line plus a swing arc. **Windows:** parallel lines across the wall thickness.
- **Room names:** a name text inside every room, with an optional area text right below it
  (e.g. `12.23 m²`). Room types come from Turkish or English keywords (SALON / LIVING, MUTFAK / KITCHEN,
  YATAK / BEDROOM, BANYO / BATH, HOL / HALL, BALKON / BALCONY…).
- **Single storey.** Heights come from `config.ts`, not from the DXF.

## Limitations

- **Single storey.** No stairs and no multiple floors.
- **Light masks** use axis-aligned boxes, so non-orthogonal rooms are approximated.
- **Furniture style is mixed.** The Poly Haven models are classic or rustic (a tufted sofa, a wooden table
  with a cloth), while the rest of the procedural furniture is modern.
- **The L-shaped sofa** becomes two separate sofa models.
- **Reference facts** (the validation comparison) exist only for the original sample. Other drawings get an inventory.

## Project structure

```
src/
  dxf/        DXF loading, block expansion, layer roles, HATCH reader, entity classification, reference facts
  plan/       plan analysis: openings, rooms, kitchen zone, furniture placement, validation
  build/      3D builders: walls, openings, floors, ceiling, exterior, furniture, materials, textures,
              sky, lights, light masks
  controls/   player, collision, interaction, orbit / dollhouse, modes, teleport
  render/     post-processing, adaptive resolution
  ui/         HUD, start screen, settings panel, validation table, minimap
  textures/   procedural PBR texture generator (shared by the app and the script)
scripts/      validate, make-textures, make-sample-plan
tests/        Vitest suites
public/       sample DXFs, textures, hdri/
```

## Stack

three.js · TypeScript · Vite · dxf-parser · polygon-clipping · three-mesh-bvh · postprocessing · n8ao ·
lil-gui · Biome · Vitest

## License

[MIT](LICENSE). Textures and models are CC0: the generated sets, plus the scanned textures and
furniture models from [Poly Haven](https://polyhaven.com). See `public/textures/LICENSE.txt` and
`public/models/LICENSE.txt`.

---

## Türkçe özet

Bu proje bir mimari kat planını (DXF) tarayıcıda gezilebilir, eşyalı ve ışıklandırılmış bir 3D daireye
dönüştürür. Duvarlar, kapılar, pencereler, odalar ve mobilyalar çalışma anında DXF'ten okunur.

**Canlı demo:** https://bartuozasci.github.io/plan-to-walkthrough-demo/

**Çalıştırma:** `npm install`, ardından `npm run dev`. Sonra http://localhost:5173 adresini açın.
Başka bir plan için dosyayı `public/` klasörüne koyup adresin sonuna `?dxf=dosya.dxf` ekleyin.

**Desteklenenler:**
- **Bloklar (INSERT):** açılıyor; ölçekli, döndürülmüş ve aynalanmış olanlar da.
- **Katman adları:** anahtar kelimeyle tanınıyor (DUVAR / WALL, KAPI / DOOR, PENCERE / GLAZ…).
- **Örnek planlar:** iki adet (Türkçe katmanlı 2+1, bloklu ve İngilizce katmanlı 1+1).

**Kontroller:**
- Fareyi hareket ettir: etrafa bak (tıklamak gerekmez)
- WASD: yürü
- E: kapı / dolap aç-kapat
- L: odanın ışıkları
- T: saat
- M: harita
- 1–9: odaya ışınlan
- O: kesit görünümü
- V: doğrulama tablosu

**Modeller ve texture'lar:** Koltuk, sehpa, yemek masası, sandalye, komodin ve bitkiler Poly Haven'ın
CC0 modelleri. Parke, mermer ve traverten karo, beton ve kumaş dokuları da Poly Haven'dan.

**Sınırlar:** Tek kat desteklenir. Hazır modeller klasik tarzda, diğer mobilyalar modern; tarz karışık.
