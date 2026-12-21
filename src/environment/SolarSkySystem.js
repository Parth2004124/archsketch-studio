// @ts-check
// Physical sun position and sky colour for solar studies.
//
// Sun position uses the NOAA solar calculator equations (Jean Meeus, "Astronomical
// Algorithms"), which are accurate to well under a degree between 1800 and 2100.
// Inputs are local clock time, calendar date, latitude, longitude and the site's UTC
// offset, so a study at "Pune, 21 Dec, 16:30 IST" gives the real shadow direction.
//
// Model orientation: the app is Z-up with +Y as north when northAngle = 0. northAngle
// rotates true north inside the model, so a model whose +Y side faces east uses -90.

/**
 * @typedef {Object} SunState
 * @property {number} hour        Local clock time in hours, 0 to 24 (14.5 = 14:30).
 * @property {number} year
 * @property {number} month       1 to 12.
 * @property {number} day         1 to 31.
 * @property {number} latitude    Degrees, north positive.
 * @property {number} longitude   Degrees, east positive.
 * @property {number} utcOffset   Hours (India = 5.5).
 * @property {number} northAngle  Degrees: compass bearing rotation applied to model +Y.
 * @property {boolean} animating
 */

/**
 * @typedef {Object} SolarPosition
 * @property {number} altitudeDeg  Apparent elevation above the horizon, refraction corrected.
 * @property {number} azimuthDeg   Compass bearing, 0 = north, 90 = east.
 * @property {number} declinationDeg
 * @property {number} equationOfTimeMin
 */

/**
 * @typedef {{x:number, y:number, z:number}} Vec3
 */

/**
 * @typedef {Object} SunLighting
 * @property {Vec3} sunDir          Direction TOWARD the key light used for shading and shadows.
 * @property {number[]} sunColor    Linear-ish RGB of the key light, already scaled by daylight.
 * @property {number} altitudeDeg   True sun altitude (negative at night).
 * @property {number} azimuthDeg    True compass azimuth of the sun.
 * @property {Vec3} trueSunDir      Unclamped sun direction in model space (for the sky dome).
 * @property {number} ambient       Sky ambient multiplier, 0.1 at night to 1.0 in daylight.
 * @property {number} day           0 at night to 1 in full day (sky blend).
 * @property {number} twilight      0 to 1, peaks around sunrise and sunset.
 */

const DEG = Math.PI / 180;

/** @param {number} x */
const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** @param {number} a @param {number} b @param {number} x */
const sstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Default site: Pune, India, using today's date as the study date.
 * @returns {SunState}
 */
export function createDefaultSunState() {
  const now = new Date();
  return {
    hour: 14.5,
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    latitude: 18.52,
    longitude: 73.86,
    utcOffset: 5.5,
    northAngle: 0,
    animating: false,
  };
}

/**
 * Julian Day for a UTC calendar date and fractional UTC hour.
 * @param {number} year @param {number} month @param {number} day @param {number} utcHour
 */
export function julianDay(year, month, day, utcHour) {
  // Date.UTC handles day/hour overflow (e.g. negative UTC hours) for us.
  const ms = Date.UTC(year, month - 1, day, 0, 0, 0) + utcHour * 3600000;
  return ms / 86400000 + 2440587.5;
}

/**
 * NOAA solar position for local clock time.
 * @param {SunState} s
 * @returns {SolarPosition}
 */
export function computeSolarPosition(s) {
  const utcHour = s.hour - s.utcOffset;
  const jd = julianDay(s.year, s.month, s.day, utcHour);
  const T = (jd - 2451545.0) / 36525.0;

  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C =
    Math.sin(M * DEG) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * DEG) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * DEG) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * DEG);
  const meanObliq = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const obliq = meanObliq + 0.00256 * Math.cos(omega * DEG);
  const decl = Math.asin(Math.sin(obliq * DEG) * Math.sin(appLong * DEG));

  const y = Math.tan((obliq / 2) * DEG) ** 2;
  const eqTime =
    4 *
    (y * Math.sin(2 * L0 * DEG) -
      2 * e * Math.sin(M * DEG) +
      4 * e * y * Math.sin(M * DEG) * Math.cos(2 * L0 * DEG) -
      0.5 * y * y * Math.sin(4 * L0 * DEG) -
      1.25 * e * e * Math.sin(2 * M * DEG)) /
    DEG;

  const localMinutes = s.hour * 60;
  const tst = ((((localMinutes + eqTime + 4 * s.longitude - 60 * s.utcOffset) % 1440) + 1440) % 1440);
  const ha = tst / 4 < 0 ? tst / 4 + 180 : tst / 4 - 180;

  const lat = s.latitude * DEG;
  const cosZen = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha * DEG);
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZen)));
  const elev = 90 - zen / DEG;

  // Atmospheric refraction (NOAA approximation)
  let refr = 0;
  if (elev <= 85) {
    const te = Math.tan(elev * DEG);
    if (elev > 5) refr = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
    else if (elev > -0.575) refr = 1735 + elev * (-518.2 + elev * (103.4 + elev * (-12.79 + elev * 0.711)));
    else refr = -20.772 / te;
    refr /= 3600;
  }

  const sinZen = Math.sin(zen);
  let az;
  if (Math.abs(sinZen) < 1e-9 || Math.abs(Math.cos(lat)) < 1e-9) {
    az = ha > 0 ? 270 : 90;
  } else {
    const azDen = (Math.sin(lat) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(lat) * sinZen);
    const a = Math.acos(Math.min(1, Math.max(-1, azDen))) / DEG;
    az = ha > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }

  return {
    altitudeDeg: elev + refr,
    azimuthDeg: az,
    declinationDeg: decl / DEG,
    equationOfTimeMin: eqTime,
  };
}

/**
 * Convert compass altitude/azimuth to a model-space unit vector.
 * @param {number} altDeg @param {number} azDeg @param {number} northAngleDeg
 * @returns {Vec3}
 */
export function compassToModel(altDeg, azDeg, northAngleDeg) {
  const alt = altDeg * DEG;
  const az = (azDeg + northAngleDeg) * DEG;
  return { x: Math.cos(alt) * Math.sin(az), y: Math.cos(alt) * Math.cos(az), z: Math.sin(alt) };
}

/**
 * Key light, ambient and sky blend factors for a sun state.
 * Below the horizon the key light hands over to a faint cool moonlight so night views
 * stay readable and the shadow map keeps a sensible direction.
 * @param {SunState} s
 * @returns {SunLighting}
 */
export function computeSunLighting(s) {
  const pos = computeSolarPosition(s);
  const trueSunDir = compassToModel(pos.altitudeDeg, pos.azimuthDeg, s.northAngle);
  const sinA = Math.sin(pos.altitudeDeg * DEG);

  const daylight = sstep(-0.026, 0.07, sinA); // fades in between -1.5° and +4°
  const moon = sstep(-0.05, -0.2, sinA) * 0.11; // fades in after civil dusk

  const keyAlt = Math.max(3, pos.altitudeDeg);
  const low = 1 - clamp01((keyAlt * DEG - 0.06) / 0.45);
  const sunRgb = [1.0, 1.0 - low * 0.25, 0.96 - low * 0.45];

  let sunDir;
  let sunColor;
  if (daylight > 0.0005) {
    sunDir = compassToModel(keyAlt, pos.azimuthDeg, s.northAngle);
    sunColor = sunRgb.map((c) => c * daylight);
  } else {
    sunDir = compassToModel(38, pos.azimuthDeg + 180, s.northAngle);
    sunColor = [0.55 * moon, 0.66 * moon, 0.92 * moon];
  }

  const day = sstep(-0.105, 0.12, sinA);
  const twilight = sstep(-0.21, -0.02, sinA) * (1 - sstep(0.04, 0.3, sinA));
  const ambient = 0.1 + 0.9 * sstep(-0.2, 0.15, sinA);

  return {
    sunDir,
    sunColor,
    altitudeDeg: pos.altitudeDeg,
    azimuthDeg: pos.azimuthDeg,
    trueSunDir,
    ambient,
    day,
    twilight,
  };
}

/**
 * Local clock hours of sunrise and sunset (sun centre at -0.833°), or null for
 * polar day/night. Found by scanning the day, so it stays consistent with
 * computeSolarPosition.
 * @param {SunState} s
 * @returns {{sunrise: number|null, sunset: number|null}}
 */
export function computeSunTimes(s) {
  const f = (/** @type {number} */ h) => computeSolarPosition({ ...s, hour: h }).altitudeDeg + 0.833;
  let sunrise = null;
  let sunset = null;
  let prevH = 0;
  let prev = f(0);
  for (let h = 0.1; h <= 24.0001; h += 0.1) {
    const cur = f(h);
    if ((prev < 0) !== (cur < 0)) {
      let lo = prevH, hi = h, flo = prev;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        const fm = f(mid);
        if ((fm < 0) === (flo < 0)) { lo = mid; flo = fm; } else hi = mid;
      }
      const root = (lo + hi) / 2;
      if (prev < 0 && sunrise === null) sunrise = root;
      else if (prev >= 0 && sunset === null) sunset = root;
    }
    prev = cur;
    prevH = h;
  }
  return { sunrise, sunset };
}

/** @param {number[]} a @param {number[]} b @param {number} t */
function mix3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * CPU mirror of SKY_FN in shaders.js (minus stars and sun disk). Used to pick a fog
 * colour that matches the sky at the horizon, so geometry fades into the sky instead
 * of into a flat grey. Keep the constants in sync with SKY_FN.
 * @param {Vec3} dir Unit view direction.
 * @param {SunLighting} L
 * @returns {number[]}
 */
export function skyColorCPU(dir, L) {
  const sz = L.trueSunDir.z;
  const s = clamp01(sz * 2.0);
  const zenDay = mix3([0.30, 0.52, 0.86], [0.22, 0.47, 0.88], s);
  const horDay = mix3([0.95, 0.74, 0.55], [0.78, 0.88, 0.98], s);
  const zen = mix3([0.010, 0.016, 0.040], zenDay, L.day);
  let hor = mix3([0.045, 0.065, 0.12], horDay, L.day);

  const fl = Math.hypot(dir.x, dir.y) || 1;
  const sl = Math.hypot(L.trueSunDir.x, L.trueSunDir.y) || 1;
  const toward = Math.max(0, (dir.x / fl) * (L.trueSunDir.x / sl) + (dir.y / fl) * (L.trueSunDir.y / sl));
  const z = Math.max(-1, Math.min(1, dir.z));
  const glow = Math.pow(1 - Math.abs(z), 4);
  const tw = L.twilight * (0.35 + 0.65 * toward * toward) * glow;
  hor = [hor[0] + 0.85 * tw, hor[1] + 0.40 * tw, hor[2] + 0.16 * tw];

  if (z >= 0) return mix3(hor, zen, Math.pow(z, 0.5));
  const ground = mix3([0.05, 0.06, 0.08], [0.62, 0.66, 0.70], L.day);
  return mix3(hor, ground, Math.pow(-z, 0.4));
}

/**
 * Format a fractional hour as HH:MM.
 * @param {number} h
 */
export function formatClock(h) {
  let mins = Math.round(h * 60);
  mins = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}
