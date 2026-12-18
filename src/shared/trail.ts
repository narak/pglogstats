import { segment } from './replay';

// Convert a replay timestamp to the texture coordinate used by each Cesium
// primitive. Polylines and walls use vertex indices, shadows use distance.
function fractionAt(samples: { t: number }[], values: number[], time: number) {
  const last = values.length - 1;
  if (!values[last] || time <= samples[0].t) return 0;
  if (time >= samples[last].t) return 1;
  const i = segment(samples, time);
  const u = (time - samples[i].t) / (samples[i + 1].t - samples[i].t);
  return (values[i] + (values[i + 1] - values[i]) * u) / values[last];
}

export function clipTrail(uniforms: { trailStart: number; trailEnd: number },
  samples: { t: number }[], values: number[], start: number, end: number) {
  uniforms.trailStart = fractionAt(samples, values, start);
  uniforms.trailEnd = fractionAt(samples, values, end);
  return uniforms.trailEnd > uniforms.trailStart;
}
