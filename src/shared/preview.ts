import type { Track } from './replay';

// A north-up Web Mercator projection shared by the SVG route and satellite tiles.
// Track longitudes are already unwrapped, so only the tile indices need wrapping.
export function projectPreview(track: Track, width: number, height: number) {
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  const points = track.points.map(({ lat, lng }) => {
    const x = (lng + 180) / 360;
    const radians = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    const y = (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2;
    west = Math.min(west, x);
    east = Math.max(east, x);
    north = Math.min(north, y);
    south = Math.max(south, y);
    return { x, y };
  });
  const scale = Math.min((width - 44) / (east - west), (height - 52) / (south - north), 256 * 2 ** 17);
  const left = (west + east) / 2 - width / (2 * scale);
  const top = (north + south) / 2 - (height - 8) / (2 * scale);
  const zoom = Math.max(0, Math.ceil(Math.log2(scale / 256)));
  const count = 2 ** zoom;
  const size = scale / count;
  const tiles = [];
  for (let x = Math.floor(left * count); x < (left + width / scale) * count; x++) {
    for (let y = Math.floor(top * count); y < (top + height / scale) * count; y++) {
      if (y < 0 || y >= count) continue;
      const column = ((x % count) + count) % count;
      tiles.push({
        x: (x / count - left) * scale,
        y: (y / count - top) * scale,
        url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${column}`,
      });
    }
  }
  const route = points.map(p => ({ x: (p.x - left) * scale, y: (p.y - top) * scale }));
  return {
    size, tiles, start: route[0], end: route[route.length - 1],
    path: 'M' + route.map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' '),
  };
}
