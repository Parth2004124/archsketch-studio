// Sun position checks against known values: run with `node tests/environment/solar.test.mjs`.
import { computeSolarPosition, computeSunTimes } from '../../src/environment/SolarSkySystem.js';

let failures = 0;
const near = (label, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  console.log(ok ? 'PASS' : 'FAIL', `${label}: ${got.toFixed(3)} (expected ${want} ± ${tol})`);
  if (!ok) failures++;
};
const pune = { year: 2026, month: 12, day: 21, hour: 12, latitude: 18.52, longitude: 73.86, utcOffset: 5.5, northAngle: 0, animating: false };

/** Highest altitude over the day and the azimuth at that moment. */
function solarNoon(s) {
  let best = { alt: -99, az: 0, h: 0 };
  for (let h = 10; h < 15; h += 0.005) {
    const p = computeSolarPosition({ ...s, hour: h });
    if (p.altitudeDeg > best.alt) best = { alt: p.altitudeDeg, az: p.azimuthDeg, h };
  }
  return best;
}

// Geometric noon altitude = 90 - |lat - declination|, plus ~0.01-0.02° refraction
const dec = solarNoon(pune);
near('Pune 21 Dec noon altitude (°)', dec.alt, 90 - 18.52 - 23.44, 0.15);
near('Pune 21 Dec noon azimuth (°, due south)', dec.az, 180, 0.5);
const jun = solarNoon({ ...pune, month: 6, day: 21 });
near('Pune 21 Jun noon altitude (°)', jun.alt, 90 - (23.44 - 18.52), 0.15);

// Almanac tables list Pune on 21 Dec at roughly 07:01 sunrise and 18:04 sunset IST
const t = computeSunTimes(pune);
near('Pune 21 Dec sunrise (h)', t.sunrise, 7 + 1 / 60, 3 / 60);
near('Pune 21 Dec sunset (h)', t.sunset, 18 + 4 / 60, 3 / 60);

// Near the equinox, London's sunrise and sunset are roughly 06:03 and 18:13 GMT
const l = computeSunTimes({ ...pune, year: 2026, month: 3, day: 20, latitude: 51.507, longitude: -0.128, utcOffset: 0 });
near('London 20 Mar sunrise (h)', l.sunrise, 6 + 3 / 60, 4 / 60);
near('London 20 Mar sunset (h)', l.sunset, 18 + 13 / 60, 4 / 60);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
