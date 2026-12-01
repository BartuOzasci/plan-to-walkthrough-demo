# Plan to Walkthrough — demo

Turns a 2D architectural floor plan (**DXF**) into a furnished, lit, **walkable 3D apartment** in the browser.
The geometry is read from the DXF at runtime — walls, openings, rooms, doors, windows and furniture are
detected from the drawing, not hard-coded.

> **Status: v1.0 demo.** Built around one sample plan (`2plus1_kat_plani.dxf`, a 2+1 apartment).
> Other drawings work if they follow the same drafting conventions — see [Limitations](#limitations).

*Türkçe özet aşağıda.*

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:5173 in a normal browser tab. Mouse capture (pointer lock) does not work in some
embedded previews; there you can drag to look around instead.

To load another drawing, put it in `public/` and open `http://localhost:5173/?dxf=your_plan.dxf`.

## Features

- **DXF → 3D**
  - Walls with real openings, sills and lintels.
  - Floors, ceilings, baseboards, façade and balcony with a glass railing.
- **Validation table (V)**: compares what was detected with the reference facts and flags differences.
  Unclassified entities are never dropped: they are logged and drawn in red.
- **First person**
  - WASD, run, jump and fly/noclip, with capsule collision (three-mesh-bvh).
  - Doors, wardrobes and the fridge open with E.
- **Furniture**
  - Every DXF furniture outline becomes a procedural 3D piece, placed in the right room and facing the right way.
  - Generated decor around them: rugs, lamps, plants, art, curtains.
  - Optional GLTF replacement per furniture type.
- **Look**
  - PBR textures, plus a Preetham sky with image-based lighting and an optional HDRI.
  - Sun with soft shadows; time-of-day slider from morning to night.
  - A distant city whose windows light up at night.
- **Light**
  - Window daylight, plus 8 room lights per room zone that never leak through walls.
  - N8AO ambient occlusion, bloom and SMAA.
- **Navigation**
  - Dollhouse view with cut walls.
  - Minimap drawn from the DXF linework, with axes, room names, the player and the view cone.
  - Teleport to any room.
- **Performance**
  - Merged meshes and instancing.
  - Shadows re-rendered only when something moves.
  - Adaptive resolution aiming at 60 fps, with an optional render-stats overlay.

## Controls

| Key | Action |
| --- | --- |
| W A S D / arrows | Move |
| Mouse | Look (drag if the mouse can't be captured) |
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

More settings (time of day, lights, textures, post-processing, adaptive resolution, render stats) are in
the panel shown in the dollhouse view and on the pause screen.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Type-check and production build (`dist/`) |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | TypeScript only |
| `npm run validate` | Print the DXF validation table in the terminal (`-- --fallback` to test the fallback) |
| `npm run textures` | Regenerate the procedural texture sets in `public/textures` |

## Configuration

Every tunable lives in [`src/config.ts`](src/config.ts). This covers:
- DXF layer names
- heights (ceiling, sills, doors)
- materials and textures
- the per-room wall colours
- furniture sizes
- player speed
- the sun's latitude and date
- light levels
- post-processing
- performance

**Textures:** the sets in `public/textures` are generated procedurally by `scripts/make-textures.ts`
and released under CC0. To use scanned CC0 maps (ambientCG, Poly Haven), drop them into a set's folder
and point `public/textures/manifest.json` at them.

**HDRI:** put an equirectangular `.hdr` in `public/hdri` and set `CONFIG.sky.hdri.file`. It is used by day;
the procedural night sky takes over after sunset.

**GLTF furniture:** map a furniture type to a `.glb` in `CONFIG.furniture.models`. The model is scaled to the
DXF footprint, and the procedural piece stays if loading fails.

## Project structure

```
src/
  dxf/        DXF loading, a custom HATCH reader, entity classification, reference facts + fallback
  plan/       plan analysis: openings, rooms, kitchen zone, furniture placement, validation
  build/      3D builders: walls, openings, floors, ceiling, exterior, furniture, materials,
              textures, sky, lights, light masks
  controls/   player, collision, interaction, orbit / dollhouse, modes, teleport
  render/     post-processing, adaptive resolution
  ui/         HUD, start screen, settings panel, validation table, minimap
  textures/   procedural PBR texture generator (shared by the app and the script)
scripts/      validate.ts, make-textures.ts
public/       sample DXF, textures, hdri/
```

## Limitations

- **Blocks (`INSERT`) are not expanded.** Doors, windows or furniture drawn as blocks are marked as
  unclassified. Explode them in your CAD tool first.
- **Expected DXF layers** are `A-DUVAR`, `A-DUVAR-TARAMA`, `A-KAPI`, `A-PENCERE`, `A-MOBILYA`, `A-METIN`,
  `A-BALKON`, `A-AKS`, `A-OLCU` and `A-ANTET`. Map other names in `CONFIG.dxf.layers`.
- **Drafting conventions:**
  - Walls are closed outlines.
  - Openings are 0.30–3.60 m wide, and walls are at most 0.45 m thick.
  - Every room has a name text inside it.
  - Room types are recognised from Turkish or English keywords (SALON, MUTFAK, YATAK, BANYO, HOL, BALKON…).
- **Single storey.** Heights come from `config.ts`, not from the DXF.
- **Plan-specific parts:**
  - The validation facts belong to the sample plan, so another drawing will show differences.
  - The fallback scene (used when the DXF cannot be read) is the sample apartment.
- The light masks use axis-aligned boxes, so non-orthogonal rooms are approximated.

## Stack

three.js · TypeScript · Vite · dxf-parser · polygon-clipping · three-mesh-bvh · postprocessing · n8ao · lil-gui

---

## Türkçe özet

Bu proje bir mimari kat planını (DXF) tarayıcıda gezilebilir, eşyalı ve ışıklandırılmış bir 3D daireye
dönüştürür. Duvarlar, kapılar, pencereler, odalar ve mobilyalar çalışma anında DXF'ten okunur.

**Çalıştırma:** `npm install`, ardından `npm run dev`. Sonra http://localhost:5173 adresini açın.
Başka bir plan için dosyayı `public/` klasörüne koyup adresin sonuna `?dxf=dosya.dxf` ekleyin.

**Kontroller:**
- WASD: yürü
- E: kapı / dolap aç-kapat
- L: odanın ışıkları
- T: saat
- M: harita
- 1–9: odaya ışınlan
- O: kesit (dollhouse) görünümü
- V: doğrulama tablosu

Bu bir **demo** sürümüdür. Bloklar (INSERT) henüz açılmıyor ve katman adları sabit. Ayrıntılar yukarıdaki
*Limitations* bölümünde.
