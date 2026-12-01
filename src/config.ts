/**
 * Every tunable value of the app lives here.
 * Units: metres for lengths, degrees only where a field name says `Deg`.
 * Plan coordinates are DXF coordinates (x east, y north); three.js maps (x, y) → (x, 0, −y).
 */

import type { TextureSetKey } from './textures/procedural';

export type LookMode = 'mouse' | 'drag' | 'pointerlock';

export type RoomType = 'living' | 'kitchen' | 'bedroom' | 'bathroom' | 'hall' | 'balcony' | 'other';

/** PBR material definitions: flat values plus an optional texture set (public/textures). */
export interface MaterialDef {
  color: string;
  roughness: number;
  metalness?: number;
  /** MeshPhysicalMaterial transmission (glass). */
  transmission?: number;
  /** Glass opacity when CONFIG.performance.glass is 'transparent'. */
  glassOpacity?: number;
  thickness?: number;
  ior?: number;
  opacity?: number;
  emissive?: string;
  emissiveIntensity?: number;
  side?: 'front' | 'double';
  /** Texture set from public/textures/manifest.json (flat colour when missing or disabled). */
  texture?: TextureSetKey;
  /** Normal-map strength for the texture set (default 1). */
  normalScale?: number;
  /** Outdoor surface: gets the stronger sky reflections (CONFIG.lighting.environment). */
  exterior?: boolean;
  /** Emissive fixture that follows its room's lights (bulbs, shades, downlight lenses). */
  lamp?: boolean;
}

export const MATERIALS = {
  // walls & finishes
  paintWarmWhite: { color: '#f1ece3', roughness: 0.92, texture: 'plaster', normalScale: 0.12 },
  paintHall: { color: '#ece6dc', roughness: 0.92, texture: 'plaster', normalScale: 0.12 },
  paintSage: { color: '#c4cfb8', roughness: 0.92, texture: 'plaster', normalScale: 0.12 },
  paintLightBlue: { color: '#c9d9e6', roughness: 0.92, texture: 'plaster', normalScale: 0.12 },
  paintBath: { color: '#f4f3ef', roughness: 0.85, texture: 'plaster', normalScale: 0.12 },
  bathTile: { color: '#e4e2dc', roughness: 0.22, texture: 'bathTile' },
  reveal: { color: '#f3efe8', roughness: 0.9, texture: 'plaster', normalScale: 0.12 },
  facade: { color: '#e6ddcf', roughness: 0.95, texture: 'facadePlaster', exterior: true },
  slabEdge: { color: '#bdb5a8', roughness: 0.9, texture: 'concrete', exterior: true },
  poche: { color: '#3a3e44', roughness: 0.95 },
  ceiling: { color: '#fbfaf7', roughness: 0.95, texture: 'plaster', normalScale: 0.05 },
  // floors
  oakParquet: { color: '#ffffff', roughness: 0.55, texture: 'oakFloor' },
  porcelainTile: { color: '#d6d3cd', roughness: 0.28, texture: 'porcelain' },
  deck: { color: '#ffffff', roughness: 0.8, texture: 'deck' },
  threshold: { color: '#e7e3db', roughness: 0.3, texture: 'stone' },
  baseboard: { color: '#f4f2ee', roughness: 0.55 },
  // openings
  aluminium: { color: '#383b40', roughness: 0.42, metalness: 0.65 },
  glass: { color: '#ffffff', roughness: 0.02, metalness: 0, transmission: 1, thickness: 0.012, ior: 1.5, glassOpacity: 0.14 },
  glassFrosted: { color: '#f6f8f8', roughness: 0.55, metalness: 0, transmission: 1, thickness: 0.012, ior: 1.5, glassOpacity: 0.86 },
  sillStone: { color: '#ebe7df', roughness: 0.3, texture: 'stone' },
  doorLeaf: { color: '#f1efea', roughness: 0.38 },
  doorLining: { color: '#ecebe6', roughness: 0.45 },
  steelDoor: { color: '#3a3d42', roughness: 0.38, metalness: 0.55 },
  chrome: { color: '#d4d6d8', roughness: 0.18, metalness: 1 },
  rubber: { color: '#1c1c1d', roughness: 0.8 },
  // exterior
  railingGlass: { color: '#eaf2f2', roughness: 0.04, metalness: 0, transmission: 1, thickness: 0.012, ior: 1.5, glassOpacity: 0.16, exterior: true },
  stainless: { color: '#c9ccce', roughness: 0.25, metalness: 1, exterior: true },
  ground: { color: '#6d8a52', roughness: 1, texture: 'grass', exterior: true },
  pavement: { color: '#a8a39a', roughness: 0.95, texture: 'concrete', exterior: true },
  // fixtures
  downlightTrim: { color: '#f5f5f2', roughness: 0.35, metalness: 0.2 },
  downlightLens: { color: '#fffaf0', roughness: 0.4, emissive: '#fff3dc', emissiveIntensity: 0.35, lamp: true },
  // furniture
  sofaFabric: { color: '#8d8f92', roughness: 0.96, texture: 'fabric' },
  sofaCushion: { color: '#9b9ea2', roughness: 0.97, texture: 'fabric' },
  accentMustard: { color: '#c9a160', roughness: 0.95, texture: 'fabric' },
  accentTeal: { color: '#5d7a86', roughness: 0.95, texture: 'fabric' },
  accentTerracotta: { color: '#b26b4c', roughness: 0.95, texture: 'fabric' },
  walnut: { color: '#6a4932', roughness: 0.55, texture: 'woodGrain' },
  oakWood: { color: '#c39a6b', roughness: 0.55, texture: 'woodGrain' },
  whiteLacquer: { color: '#f0efeb', roughness: 0.32 },
  greyLacquer: { color: '#8f9692', roughness: 0.4 },
  blackMetal: { color: '#222325', roughness: 0.45, metalness: 0.6 },
  brass: { color: '#b8924a', roughness: 0.3, metalness: 1 },
  worktop: { color: '#e9e7e2', roughness: 0.18, texture: 'stone' },
  backsplash: { color: '#dfe3e1', roughness: 0.15, texture: 'subway' },
  cooktopGlass: { color: '#111214', roughness: 0.06 },
  hobRing: { color: '#4a3a36', roughness: 0.4 },
  ceramic: { color: '#f8f8f6', roughness: 0.12 },
  mattress: { color: '#f3f2ee', roughness: 0.9, texture: 'fabric' },
  duvet: { color: '#e8e2d6', roughness: 0.96, texture: 'fabric' },
  duvetBlue: { color: '#c3cfd8', roughness: 0.96, texture: 'fabric' },
  linen: { color: '#f6f3ed', roughness: 0.95, texture: 'fabric' },
  throwBrown: { color: '#86684f', roughness: 0.97, texture: 'fabric' },
  upholstery: { color: '#b4aa9c', roughness: 0.95, texture: 'fabric' },
  rugBeige: { color: '#bbb09f', roughness: 1, texture: 'rug' },
  rugBlue: { color: '#6e7f8a', roughness: 1, texture: 'rug' },
  rugRust: { color: '#a57b5e', roughness: 1, texture: 'rug' },
  rugDark: { color: '#4b4846', roughness: 1, texture: 'rug' },
  leaf: { color: '#3f6a3a', roughness: 0.7, side: 'double' },
  leafLight: { color: '#5d8a4b', roughness: 0.7, side: 'double' },
  trunk: { color: '#5b4633', roughness: 0.9 },
  terracotta: { color: '#b4643d', roughness: 0.85 },
  potWhite: { color: '#e9e6e0', roughness: 0.5 },
  soil: { color: '#3a2b20', roughness: 1 },
  curtain: { color: '#ebe5da', roughness: 0.98, side: 'double', texture: 'fabric' },
  tvScreen: { color: '#0b0c0e', roughness: 0.12, metalness: 0.3 },
  mirror: { color: '#eef2f4', roughness: 0.02, metalness: 1 },
  bookRed: { color: '#8c3b33', roughness: 0.8 },
  bookBlue: { color: '#2f4c6e', roughness: 0.8 },
  bookGreen: { color: '#4f6b4a', roughness: 0.8 },
  bookCream: { color: '#e5d8bd', roughness: 0.85 },
  lampShade: { color: '#f2ebdd', roughness: 0.9, side: 'double', emissive: '#ffe9c4', emissiveIntensity: 0.08, lamp: true },
  fridge: { color: '#dadcdd', roughness: 0.28, metalness: 0.6 },
  applianceBlack: { color: '#1d1e20', roughness: 0.35, metalness: 0.2 },
  towel: { color: '#ebe5d9', roughness: 1, texture: 'rug' },
  towelBlue: { color: '#9db2be', roughness: 1, texture: 'rug' },
  artFrame: { color: '#1d1d1e', roughness: 0.5 },
  coat: { color: '#4c4a47', roughness: 0.95, texture: 'fabric' },
  coatCamel: { color: '#b08a5e', roughness: 0.95, texture: 'fabric' },
  outdoorWood: { color: '#9a7350', roughness: 0.75, texture: 'woodGrain' },
  sinkSteel: { color: '#c3c6c8', roughness: 0.3, metalness: 1, side: 'double' },
  bulb: { color: '#fff6e0', roughness: 0.3, emissive: '#ffe7b8', emissiveIntensity: 1.2, lamp: true },
  fruitOrange: { color: '#e08a2e', roughness: 0.6 },
  fruitGreen: { color: '#8fb045', roughness: 0.6 },
  interior: { color: '#d9d2c5', roughness: 0.8 },
  // surroundings
  cityFacade: { color: '#d8d2c8', roughness: 0.9, texture: 'cityFacade', exterior: true },
  cityFacadeWarm: { color: '#cfb79c', roughness: 0.9, texture: 'cityFacade', exterior: true },
  cityFacadeGrey: { color: '#a7abaf', roughness: 0.9, texture: 'cityFacade', exterior: true },
  cityRoof: { color: '#8d8a86', roughness: 0.95, texture: 'concrete', exterior: true },
  treeCanopy: { color: '#4d6b3c', roughness: 0.9, exterior: true },
  treeTrunk: { color: '#5a4636', roughness: 0.95, exterior: true },
} satisfies Record<string, MaterialDef>;

export type MaterialKey = keyof typeof MATERIALS;

/** GLTF replacement of a procedural furniture type (CONFIG.furniture.models). */
export interface FurnitureModel {
  url: string;
  rotationDeg?: number;
  /** 'contain' (default): fit the DXF footprint; 'real': keep the model's own size. */
  fit?: 'contain' | 'real';
  /** Scale the model to the placement height as well (with 'contain'). */
  keepHeight?: boolean;
  /** Materials of procedural parts to keep, set on top of the model (e.g. a table lamp). */
  keep?: MaterialKey[];
  /** Real floor size [width, depth] (m) of a 'real'-fit model, used for placement and the audit. */
  size?: [number, number];
}

/** A vertical band of a room's wall finish, from the previous band's top up to `upTo`. */
export interface FinishBand {
  upTo: number;
  material: MaterialKey;
}

/** DXF layer names per semantic role (exact, case-insensitive). */
const LAYER_ROLES = {
  walls: ['A-DUVAR'],
  wallHatch: ['A-DUVAR-TARAMA'],
  doors: ['A-KAPI'],
  windows: ['A-PENCERE'],
  furniture: ['A-MOBILYA'],
  text: ['A-METIN'],
  balcony: ['A-BALKON'],
  axes: ['A-AKS'],
  dimensions: ['A-OLCU'],
  titleBlock: ['A-ANTET'],
};

export const CONFIG = {
  dxf: {
    /** File in /public, fetched at runtime. */
    file: '2plus1_kat_plani.dxf',
    /** Semantic role → DXF layer names (case-insensitive). */
    layers: LAYER_ROLES as Record<keyof typeof LAYER_ROLES, string[]>,
    /** Other drawings in /public offered on the start screen (?dxf=…). */
    samples: [
      { file: '2plus1_kat_plani.dxf', label: '2+1 · Turkish layers' },
      { file: 'sample_1plus1_blocks.dxf', label: '1+1 · blocks, English layers' },
    ],
    /**
     * Layers not listed above are matched by the words of their name (first match wins, in this
     * order; a word matches when it starts with the keyword). Dimensions and title block come
     * first so "A-ANNO-DIMS" is not taken for room text.
     */
    autoDetectLayers: true,
    layerKeywords: [
      ['titleBlock', ['ANTET', 'TITL', 'BORDER', 'SHEET', 'PAFTA']],
      ['dimensions', ['OLCU', 'ÖLÇÜ', 'DIM', 'KOT']],
      ['axes', ['AKS', 'GRID', 'AXIS', 'AXES']],
      ['wallHatch', ['TARAMA', 'HATCH', 'PATT', 'POCHE']],
      ['walls', ['DUVAR', 'WALL', 'PERDE', 'KOLON', 'COLS', 'COLUMN']],
      ['doors', ['KAPI', 'DOOR']],
      ['windows', ['PENCERE', 'WIND', 'GLAZ']],
      ['balcony', ['BALKON', 'BALC', 'TERAS', 'TERR']],
      ['furniture', ['MOBILYA', 'MOBİLYA', 'FURN', 'EQPM', 'EQUIP', 'FIXT', 'SANITARY', 'VITRIFIYE']],
      ['text', ['METIN', 'METİN', 'YAZI', 'TEXT', 'ANNO', 'IDEN', 'NAME', 'ROOM', 'MAHAL']],
    ] as [keyof typeof LAYER_ROLES, string[]][],
    /** Tessellation of bulges / arcs / ellipses: segments per 90°. */
    arcSegmentsPerQuarter: 12,
    /** Units assumed when $INSUNITS is 0 (unitless). 6 = metres. */
    assumeInsUnits: 6,
  },

  /** Geometric matching tolerances. */
  tolerance: {
    /** Coincident points (door hinge on arc centre, line endpoints). */
    point: 0.02,
    /** Relative tolerance of door leaf length vs arc radius. */
    radiusRel: 0.05,
    /** Angle tolerance when pairing a door leaf with an arc end. */
    angleDeg: 3,
    /** Validation: max deviation that still counts as a match with the reference facts. */
    validation: 0.011,
    /** Area validation tolerance (m²). */
    area: 0.02,
  },

  classify: {
    /** Closed squares on the wall layer within this size range are columns. */
    columnMinSize: 0.18,
    columnMaxSize: 0.6,
    columnSquareTolerance: 0.02,
    /** Area text, e.g. "51.75 m²". */
    areaPattern: '^\\s*([0-9]+(?:[.,][0-9]+)?)\\s*m(?:²|2|\\^2)\\s*$',
    /** Level marks, e.g. "±0.00", "+3.00". */
    levelPattern: '^\\s*(?:±|\\+|-|%%p)?\\s*[0-9]+(?:[.,][0-9]+)?\\s*$',
    /** Name texts that mark the entrance instead of a room. */
    entranceKeywords: ['GİRİŞ', 'GIRIS', 'GİRIŞ', 'ENTRANCE', 'ENTRY'],
    /** Max distance between a room name and its area text below it. */
    areaPairMaxDistance: 0.65,
    /** North-arrow letters (Turkish "K" = Kuzey). */
    northLetters: ['K', 'N'],
  },

  /** Opening (gap) detection in the wall footprints. */
  gaps: {
    /** Jamb edges are short: at most this long (≈ max wall thickness + margin). */
    maxJambLength: 0.45,
    minWidth: 0.3,
    maxWidth: 3.6,
    /** Jamb overlap must cover this fraction of the shorter jamb. */
    minOverlapRatio: 0.9,
    /** Window symbol ↔ gap match threshold (intersection over union). */
    windowMinIoU: 0.6,
  },

  heights: {
    ceiling: 2.85,
    windowSill: 0.9,
    windowHead: 2.2,
    /** Sill overrides per room type (high, small bathroom window). */
    windowSillByRoomType: { bathroom: 1.5 } as Partial<Record<RoomType, number>>,
    doorHead: 2.1,
    entranceDoorHead: 2.1,
    balconyDoorHead: 2.4,
    /** Open passage (no door) head height; set ≥ ceiling for a full-height opening. */
    passageHead: 2.1,
    floorSlab: 0.2,
    roofSlab: 0.2,
    /** Height of the apartment floor above the ground ("normal kat"). */
    floorElevation: 6.0,
  },

  rooms: {
    /** Keyword (upper-case, Turkish-aware) → room type. First match in this order wins. */
    typeKeywords: [
      ['living', ['SALON', 'OTURMA', 'LIVING']],
      ['kitchen', ['MUTFAK', 'KITCHEN']],
      ['bathroom', ['BANYO', 'WC', 'BATH', 'DUŞ', 'TUVALET']],
      ['bedroom', ['YATAK', 'BEDROOM', 'ÇOCUK']],
      ['hall', ['HOL', 'ANTRE', 'KORİDOR', 'HALL', 'CORRIDOR']],
      ['balcony', ['BALKON', 'BALCONY', 'TERAS']],
    ] as [RoomType, string[]][],
    /** Floor material per zone type. */
    floorByType: {
      living: 'oakParquet',
      bedroom: 'oakParquet',
      hall: 'oakParquet',
      kitchen: 'porcelainTile',
      bathroom: 'porcelainTile',
      balcony: 'deck',
      other: 'oakParquet',
    } as Record<RoomType, MaterialKey>,
    /** Wall finishes: by exact DXF room name first, then by room type, then default. */
    wallFinish: {
      default: [{ upTo: Infinity, material: 'paintWarmWhite' }] as FinishBand[],
      byType: {
        living: [{ upTo: Infinity, material: 'paintWarmWhite' }],
        hall: [{ upTo: Infinity, material: 'paintHall' }],
        bathroom: [
          { upTo: 2.1, material: 'bathTile' },
          { upTo: Infinity, material: 'paintBath' },
        ],
      } as Partial<Record<RoomType, FinishBand[]>>,
      byName: {
        'YATAK ODASI 1': [{ upTo: Infinity, material: 'paintSage' }],
        'YATAK ODASI 2': [{ upTo: Infinity, material: 'paintLightBlue' }],
      } as Record<string, FinishBand[]>,
    },
    /**
     * Open-plan living + kitchen: the kitchen zone starts `margin` before the first kitchen
     * counter and snaps to a column face within `columnSnap`. `fallbackSplit` is the brief's value.
     */
    kitchenZone: { margin: 0.1, columnSnap: 0.15, fallbackSplit: 7.9 },
    /** Window frosting per room type. */
    frostedRoomTypes: ['bathroom'] as RoomType[],
  },

  windows: {
    frameFace: 0.06,
    frameDepth: 0.07,
    sashFace: 0.05,
    sashDepth: 0.06,
    glassThickness: 0.024,
    /** Number of sashes = round(width / paneTargetWidth), at least 1. */
    paneTargetWidth: 1.0,
    sillBoardThickness: 0.025,
    sillBoardOverhang: 0.03,
    sillBoardEars: 0.03,
    outerSillThickness: 0.03,
    outerSillOverhang: 0.04,
  },

  doors: {
    liningThickness: 0.02,
    casingWidth: 0.07,
    casingThickness: 0.012,
    leafGap: 0.003,
    /** Above the rug thickness so leaves clear the rugs. */
    floorGap: 0.016,
    leafThickness: { interior: 0.04, entrance: 0.07, balcony: 0.07 },
    handleHeight: 1.0,
    /** Seconds for a full open/close swing (used from step 2). */
    swingDuration: 0.7,
  },

  baseboard: {
    height: 0.07,
    thickness: 0.012,
    skipRoomTypes: ['bathroom', 'balcony'] as RoomType[],
  },

  ceiling: {
    downlightSpacing: 1.35,
    downlightInset: 0.55,
    downlightRadius: 0.05,
  },

  balcony: {
    slabThickness: 0.15,
    /** Balcony deck sits this much below the interior floor. */
    floorDrop: 0.02,
    curbHeight: 0.1,
    railingHeight: 1.1,
    railingGlassThickness: 0.012,
    handrailSize: 0.045,
  },

  /** Furniture: sizes of procedural pieces and placement rules. */
  furniture: {
    sofa: { seat: 0.42, back: 0.82, arm: 0.62, armWidth: 0.18, backDepth: 0.22, legs: 0.08 },
    coffeeTable: { height: 0.42 },
    tvUnit: { height: 0.46, tvWidth: 1.23, tvHeight: 0.71, tvCentre: 1.3 },
    diningTable: { height: 0.75 },
    chair: { seat: 0.46, back: 0.88 },
    counter: { height: 0.9, plinth: 0.1, worktop: 0.04, overhang: 0.02, doorWidth: 0.6 },
    wallCabinet: { bottom: 1.45, top: 2.15, depth: 0.35 },
    island: { height: 0.92, overhang: 0.28 },
    barStool: { seat: 0.66, spacing: 0.55, offset: 0.32 },
    fridge: { width: 0.7, depth: 0.68, height: 1.9 },
    bed: { frame: 0.3, mattress: 0.22, headboard: 1.05, gapToWindow: 0.04 },
    nightstand: { height: 0.5 },
    wardrobe: { height: 2.2, doorWidth: 0.5 },
    desk: { height: 0.75 },
    bathtub: { height: 0.56 },
    wc: { seat: 0.42, tank: 0.8 },
    vanity: { height: 0.85, mirrorBottom: 1.2, mirrorTop: 1.95 },
    shoeCabinet: { height: 0.95 },
    pendant: { bottom: 1.95, maxPerTable: 3, spacing: 0.65 },
    art: { centre: 1.55, maxWidth: 1.2, minSegment: 1.0 },
    curtain: { above: 0.14, beyond: 0.28, panelWidth: 0.42, offset: 0.1 },
    plant: { clearance: 0.32, perLiving: 2, perBedroom: 1 },
    rugThickness: 0.012,
    /** Placement audit (src/plan/audit.ts): overlap tolerance (m²) and doorway walking-zone depth (m). */
    audit: { overlapArea: 0.004, doorwayDepth: 0.6 },
    /** Optional GLTF replacements: furniture type → .glb under /public (fitted to the DXF footprint). */
    /**
     * GLTF replacements: furniture type → model under /public. `fit`: 'contain' scales the model
     * (uniformly) into the DXF footprint; 'real' keeps the model's real size, centred on it.
     * `keep`: procedural parts (by material) kept and set on top of the model, e.g. the bedside lamp.
     * Models: Poly Haven (CC0), see public/models/LICENSE.txt.
     */
    models: {
      sofa: { url: 'models/sofa_03/sofa_03.gltf', fit: 'contain' },
      coffeeTable: { url: 'models/modern_coffee_table_01/modern_coffee_table_01.gltf', fit: 'contain', rotationDeg: 90 },
      diningTable: { url: 'models/dining_table/dining_table.gltf', fit: 'contain' },
      diningChair: { url: 'models/dining_chair_02/dining_chair_02.gltf', fit: 'real', size: [0.43, 0.58] },
      nightstand: { url: 'models/side_table_01/side_table_01.gltf', fit: 'contain', keep: ['ceramic', 'lampShade', 'bulb'] },
      plant: { url: 'models/potted_plant_02/potted_plant_02.gltf', fit: 'real', size: [0.7, 0.66] },
    } as Partial<Record<string, FurnitureModel>>,
  },

  /** First-person player. */
  player: {
    eyeHeight: 1.65,
    /** Capsule: total height and radius. */
    height: 1.8,
    radius: 0.28,
    walkSpeed: 1.3,
    runSpeed: 2.6,
    flySpeed: 3.5,
    flyFastSpeed: 8,
    /** Exponential smoothing rates (1/s) towards the target velocity. */
    acceleration: 9,
    deceleration: 12,
    /** Fraction of the acceleration available in the air. */
    airControl: 0.25,
    gravity: 9.81,
    jumpSpeed: 3.2,
    /** Edges up to this height (door sill rails, thresholds) are stepped over while walking. */
    stepHeight: 0.2,
    headBob: true,
    bobAmplitude: 0.022,
    bobLateral: 0.011,
    strideLength: 0.72,
    /** PointerLockControls.pointerSpeed. */
    mouseSensitivity: 1.0,
    /**
     * How the mouse turns the view in first person:
     * 'mouse': just move the mouse (no click); near the left / right screen edge the view keeps turning.
     * 'drag': hold the left button and drag.
     * 'pointerlock': the browser captures the mouse (hidden cursor, unlimited turning; Esc frees it).
     */
    lookMode: 'mouse' as LookMode,
    /** 'mouse' look: radians per pixel of mouse movement (× mouse sensitivity). */
    mouseLookSensitivity: 0.0032,
    /** 'mouse' look: edge band (fraction of the width) and turn speed there (rad/s at the very edge). */
    edgeTurnZone: 0.06,
    edgeTurnSpeed: 1.6,
    /** 'drag' look: radians per pixel (× mouse sensitivity). */
    dragSensitivity: 0.0045,
    /** Physics substeps per second (capped per frame). */
    substepRate: 120,
    maxSubsteps: 8,
    /** Respawn when falling this far below the ground. */
    fallLimit: 20,
    /** Invisible blocker depth outside exterior doors without a landing. */
    exteriorBlockerDepth: 0.4,
  },

  interact: {
    /** Max distance to a door leaf hit by the view ray. */
    maxDistance: 2.2,
    /** Fallback: doorway centre within this distance and in front of the player. */
    proximity: 1.3,
    proximityConeDeg: 40,
  },

  view: {
    fov: 50,
    fovFirstPerson: 72,
    /** Seconds for the camera flight between first person and the dollhouse. */
    transitionSeconds: 1.0,
    near: 0.05,
    far: 600,
    /** Dollhouse: walls cut to this height, ceiling and roof hidden. */
    dollhouseCut: 1.2,
    /** Orbit start: azimuth from south (deg, + toward east), elevation (deg), distance. */
    orbitAzimuthDeg: -28,
    orbitElevationDeg: 52,
    orbitDistance: 19,
    maxPixelRatio: 2,
  },

  /** PBR textures (public/textures, written by `npm run textures`). */
  textures: {
    enabled: true,
    manifest: 'textures/manifest.json',
    anisotropy: 8,
    /** Regenerate a set in the browser when its files are missing (else: flat colour). */
    proceduralFallback: true,
  },

  /** Sky, image-based lighting and the surroundings. */
  sky: {
    /**
     * Optional HDRI (.hdr in /public/hdri, loaded with HDRLoader — the renamed RGBELoader — and
     * prefiltered with PMREM). When set it replaces the procedural sky for daytime reflections;
     * the time of day still drives the sun and scales its intensity. null = procedural sky only.
     */
    hdri: { file: null as string | null, intensity: 1, rotationDeg: 0, background: true },
    /** Preetham sky (three/addons Sky). */
    turbidity: 3.2,
    rayleigh: 1.4,
    mieCoefficient: 0.004,
    mieDirectionalG: 0.8,
    /** Minimum time-of-day change (hours) before the environment map is re-filtered. */
    envUpdateHours: 0.08,
    /** Dusk "eye adaptation" of the sky: gain = (1 / relative sun irradiance)^this, capped. */
    duskAdaptation: 0.6,
    maxSkyGain: 8,
    nightZenith: '#0a1224',
    nightHorizon: '#26324a',
    stars: 1800,
    fogNear: 60,
    fogFar: 430,
    /** Distant city: box buildings with lit windows at night. */
    city: { count: 120, innerRadius: 85, outerRadius: 290, minHeight: 9, maxHeight: 45, minWidth: 12, maxWidth: 26, spacing: 10, seed: 7 },
    /** Trees on the ground around the building. */
    trees: { count: 34, innerRadius: 11, outerRadius: 45, seed: 3 },
  },

  /** Time of day: sun path from a simple solar model, oriented by the DXF north arrow. */
  time: {
    initialHour: 15.5,
    minHour: 5.5,
    maxHour: 23.5,
    latitudeDeg: 41.0,
    /** Early October: a lower sun reaches deeper into the rooms. */
    dayOfYear: 280,
    /** Room lights switch on automatically when the sun is lower than this (if "auto" is on). */
    autoLightsBelowDeg: 3,
  },

  lighting: {
    sun: {
      intensity: 3.4,
      shadowMapSize: 4096,
      /** PCF filter radius (texels): soft shadow edges. */
      shadowRadius: 4,
      shadowBias: -0.0002,
      shadowNormalBias: 0.025,
      /** Shadow frustum margin around the apartment (m). */
      shadowMargin: 1.5,
    },
    hemi: { day: 0.14, night: 0.03, skyDay: '#eef0ef', groundDay: '#b09878', skyNight: '#1d2840', groundNight: '#0c0c0f' },
    environment: { day: 0.2, night: 0.04, exteriorBoost: 2 },
    exposure: { day: 1.0, dusk: 1.1, night: 1.35 },
    /** Soft daylight through every window (RectAreaLights, masked to their room). */
    windowLight: { intensity: 5, sunFacingBoost: 0.8, inset: 0.025, max: 12, colorDay: '#f7f3ec', colorLow: '#f6c79a', colorDusk: '#5a6f9c' },
    /** Interior lights: shadow-free point lights, one or two per room zone (≈8 total). */
    room: {
      color: '#ffd7a8',
      /** Candela of one light. */
      intensity: 9,
      decay: 2,
      /** Zones larger than this get a second light. */
      secondLightArea: 24,
      maxLights: 8,
      belowCeiling: 0.45,
      /** Light reach relative to the zone's half-diagonal. */
      reach: 2.2,
      /** Lights end at the room's walls (± margin) so they never leak through walls. */
      maskMargin: 0.05,
      maxMaskBoxes: 4,
      fadeSeconds: 0.35,
      /** Emissive intensity of fixtures when their room is lit / dark. */
      lampOn: { bulb: 6, lampShade: 0.9, downlightLens: 3.5 } as Record<string, number>,
      lampOff: 0.02,
    },
  },

  /** Post-processing (pmndrs/postprocessing): N8AO ambient occlusion, bloom, SMAA. */
  post: {
    enabled: true,
    toneMapping: 'ACES_FILMIC' as 'ACES_FILMIC' | 'AGX' | 'NEUTRAL',
    ao: { enabled: true, radius: 0.55, distanceFalloff: 1.0, intensity: 2.6, quality: 'Medium' as 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra', halfRes: false },
    bloom: { enabled: true, intensity: 0.55, threshold: 1.0, smoothing: 0.2, radius: 0.7 },
    smaa: true,
  },

  /** Minimap (M): drawn from the DXF linework. */
  minimap: {
    /** 'corner' | 'large' | 'off' at start (M cycles through them). */
    startMode: 'corner' as 'corner' | 'large' | 'off',
    cornerWidth: 270,
    cornerHeight: 220,
    /** Large map: fraction of the window. */
    largeFraction: 0.82,
    padding: 16,
    /** Layers drawn (DXF roles, see dxf.layers). */
    layers: ['wallHatch', 'walls', 'windows', 'doors', 'furniture', 'balcony', 'axes'] as const,
    colors: {
      background: 'rgba(16, 19, 25, 0.84)',
      walls: '#ece6db',
      wallHatch: 'rgba(236, 230, 219, 0.28)',
      windows: '#7cbcff',
      doors: '#f2a65a',
      furniture: 'rgba(205, 195, 180, 0.5)',
      balcony: '#86cfa2',
      axes: 'rgba(255, 120, 120, 0.5)',
      roomLit: 'rgba(255, 196, 110, 0.16)',
      roomHover: 'rgba(255, 255, 255, 0.08)',
      player: '#ff7a1a',
      cone: 'rgba(255, 122, 26, 0.3)',
      text: '#f3efe7',
      muted: 'rgba(243, 239, 231, 0.55)',
    },
  },

  /** Teleports (keys 1–9 = DXF room label order). */
  teleport: {
    /** Search step and max distance from the room label for a free standing spot. */
    step: 0.2,
    maxSearch: 3.5,
    /** Clearance from walls and furniture beyond the capsule radius. */
    clearance: 0.08,
    fadeSeconds: 0.35,
  },

  /** Performance: frame-rate target and adaptive resolution. */
  performance: {
    targetFps: 60,
    /** Lower the pixel ratio when the frame rate stays below target − tolerance. */
    adaptiveResolution: true,
    minPixelRatio: 0.75,
    pixelRatioStep: 0.25,
    tolerance: 4,
    /** Seconds of low / steady frame rate before stepping down / trying a step up. */
    downAfter: 1.5,
    upAfter: 6,
    /** Window glass: 'transparent' (cheap) or 'transmission' (renders the scene twice). */
    glass: 'transparent' as 'transparent' | 'transmission',
    /** Render the sun shadow map only when something moved (doors, sun, dollhouse cut). */
    shadowsOnDemand: true,
    /** Ambient occlusion at half resolution when the drawing buffer exceeds this (megapixels). */
    aoHalfResAboveMP: 3.5,
  },

  /** Player start, used from step 2: just inside the entrance door, facing the hall. */
  spawn: { insetFromDoor: 0.45 },

  debug: {
    unclassifiedColor: '#ff2a2a',
    layerColors: {
      'A-DUVAR': '#202020',
      'A-DUVAR-TARAMA': '#7a7a7a',
      'A-KAPI': '#d9822b',
      'A-PENCERE': '#2b7bd9',
      'A-MOBILYA': '#6c5a46',
      'A-METIN': '#444444',
      'A-BALKON': '#2f8a57',
      'A-AKS': '#c0392b',
      'A-OLCU': '#8e44ad',
      'A-ANTET': '#555555',
    } as Record<string, string>,
    /** Height of the DXF linework overlay above the floor. */
    overlayHeight: 0.012,
  },
};

export type Config = typeof CONFIG;
