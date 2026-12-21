// @ts-check
// Environment presets. A preset is only a starting point: every value can be changed in
// the Site & Environment panel afterwards, and the changed values are saved with the
// project.

/**
 * @typedef {Object} EnvironmentPreset
 * @property {string} label
 * @property {import('./TerrainGenerator.js').TerrainMode} terrainMode
 * @property {number} amplitude
 * @property {number} slopeGrade
 * @property {number} slopeDirDeg
 * @property {number} size
 * @property {boolean} water
 * @property {number} waterLevel
 * @property {boolean} horizon
 * @property {import('./FoliageScatter.js').FoliageDensity} density
 * @property {import('./FoliageScatter.js').FoliageMix} mix
 * @property {number} fogDensity
 * @property {'daylight'|'studio'} skyTheme
 * @property {import('./TerrainGenerator.js').TerrainPalette} palette
 */

const GREEN_PALETTE = {
  grass: [0.42, 0.56, 0.27],
  grassDry: [0.55, 0.58, 0.32],
  dirt: [0.50, 0.42, 0.31],
  sand: [0.84, 0.78, 0.62],
  rock: [0.52, 0.50, 0.47],
  soil: [0.47, 0.37, 0.27],
  soilDark: [0.33, 0.26, 0.20],
};

/** @type {Record<string, EnvironmentPreset>} */
export const ENVIRONMENT_PRESETS = {
  studio_minimal: {
    label: 'Studio Minimal',
    terrainMode: 'flat',
    amplitude: 0,
    slopeGrade: 0,
    slopeDirDeg: 0,
    size: 50,
    water: false,
    waterLevel: -0.6,
    horizon: false,
    density: 'off',
    mix: { treesPerHa: 0, coniferShare: 0, shrubsPerHa: 0, grassPerHa: 0, treeSpacing: 6, clearingBias: 6 },
    fogDensity: 0,
    skyTheme: 'studio',
    palette: {
      grass: [0.90, 0.90, 0.88],
      grassDry: [0.88, 0.88, 0.86],
      dirt: [0.86, 0.86, 0.84],
      sand: [0.90, 0.89, 0.86],
      rock: [0.84, 0.84, 0.82],
      soil: [0.78, 0.76, 0.72],
      soilDark: [0.70, 0.68, 0.64],
    },
  },
  suburban_green: {
    label: 'Suburban Green',
    terrainMode: 'heightmap',
    amplitude: 0.8,
    slopeGrade: 0,
    slopeDirDeg: 0,
    size: 90,
    water: false,
    waterLevel: -0.6,
    horizon: true,
    density: 'medium',
    mix: { treesPerHa: 85, coniferShare: 0.15, shrubsPerHa: 170, grassPerHa: 9000, treeSpacing: 6, clearingBias: 8 },
    fogDensity: 0.0055,
    skyTheme: 'daylight',
    palette: GREEN_PALETTE,
  },
  coastal_slope: {
    label: 'Coastal Slope',
    terrainMode: 'slope',
    amplitude: 0.5,
    slopeGrade: 0.07,
    slopeDirDeg: 180,
    size: 110,
    water: true,
    waterLevel: -2.2,
    horizon: true,
    density: 'low',
    mix: { treesPerHa: 50, coniferShare: 0.0, shrubsPerHa: 220, grassPerHa: 7000, treeSpacing: 7, clearingBias: 10 },
    fogDensity: 0.0038,
    skyTheme: 'daylight',
    palette: {
      grass: [0.50, 0.58, 0.32],
      grassDry: [0.66, 0.64, 0.42],
      dirt: [0.62, 0.53, 0.38],
      sand: [0.88, 0.81, 0.64],
      rock: [0.58, 0.55, 0.50],
      soil: [0.62, 0.52, 0.38],
      soilDark: [0.45, 0.37, 0.27],
    },
  },
  forest_clearing: {
    label: 'Forest Clearing',
    terrainMode: 'heightmap',
    amplitude: 3.2,
    slopeGrade: 0,
    slopeDirDeg: 0,
    size: 120,
    water: false,
    waterLevel: -1.5,
    horizon: true,
    density: 'medium',
    mix: { treesPerHa: 300, coniferShare: 0.6, shrubsPerHa: 260, grassPerHa: 11000, treeSpacing: 4.2, clearingBias: 16 },
    fogDensity: 0.0095,
    skyTheme: 'daylight',
    palette: {
      grass: [0.34, 0.48, 0.22],
      grassDry: [0.44, 0.48, 0.26],
      dirt: [0.42, 0.34, 0.25],
      sand: [0.72, 0.66, 0.50],
      rock: [0.46, 0.45, 0.43],
      soil: [0.40, 0.31, 0.22],
      soilDark: [0.28, 0.22, 0.17],
    },
  },
};

export const DEFAULT_PRESET_ID = 'suburban_green';
