import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { mergeWaypoints, parseWaypoints, readWaypoints, updateWaypointCatalog } from '../cli/waypoints';
import { prepareTrack } from '../src/shared/replay';
import { nearbyWaypoints } from '../src/shared/waypoints';

const header = 'OziExplorer Waypoint File Version 1.1\r\nWGS 84\r\nReserved 2\r\nReserved 3\r\n';

test('the SB Hoedown file supplies 69 named landmarks without placeholder altitudes', () => {
  const points = parseWaypoints(readFileSync('waypoints/SBHoedown26Waypoints.wpt', 'utf8'));
  assert.equal(points.length, 69);
  assert.deepEqual(points.find(p => p.code === 'EJBOWL'), {
    code: 'EJBOWL', name: 'EJ Bowl', lat: 34.494406, lon: -119.703032,
  });
  const nearby = nearbyWaypoints(points, [{ lat: 34.49435, lng: -119.702867 }]);
  assert.ok(nearby.some(p => p.name === 'Cathedral'));
  assert.ok(!nearby.some(p => p.code === 'AJFP'));
  assert.deepEqual(nearbyWaypoints(points, [{ lat: 37.47, lng: -121.86 }]), []);
});

test('waypoint names support quoted commas, blank descriptions and CRLF files', () => {
  const points = parseWaypoints('\uFEFF' + header +
    '1,END,0,0,,0,1,3,0,65535,"Landing, ""A""",0,0,0,-777\r\n\r\n' +
    '2,START,1,2,,0,1,3,0,65535,,0,0,0,-777\r\n');
  assert.deepEqual(points.map(p => p.name), ['Landing, "A"', 'START']);
});

test('a description can stand in for a missing code, and unnamed points keep their coordinates', () => {
  const points = parseWaypoints(header +
    '19, ,32.040330,76.709330,,0,1,3,0,65535,Landing field,0,0,400,4593,6,0,17\n' +
    '20,,32.036270,76.712330,,0,1,3,0,65535,,0,0,400,4622,6,0,17\n' +
    '21,,32.036270,76.712330,,0,1,3,0,65535,,0,0,400,4622,6,0,17');
  assert.equal(points[0].code, 'Landing field');
  assert.equal(points[1].name, '32.03627, 76.71233');
  const catalog = points.slice(0, 1);
  assert.deepEqual(mergeWaypoints(catalog, points.slice(1)), { added: 1, merged: 0, duplicates: 1 });
  const named = { code: 'FIELD', name: 'South field', lat: 32.03628, lon: 76.71233 };
  assert.equal(mergeWaypoints(catalog, [named]).merged, 1);
  assert.equal(mergeWaypoints(catalog, points).duplicates, 3);
  assert.deepEqual(catalog[1], { ...named, lat: 32.03627 });
  assert.throws(() => parseWaypoints(header + '1,,,76.71233'), /line 5/);
});

test('rejects unsupported datums and invalid waypoint positions with source context', () => {
  assert.throws(() => parseWaypoints(header), /No waypoints/);
  assert.throws(() => parseWaypoints(header.replace('WGS 84', 'other')), /WGS 84/);
  for (const pair of [',1', '1,', 'bad,2', '91,4', '4,-181']) {
    assert.throws(() => parseWaypoints(header + '1,TEST,' + pair, 'area.wpt'), /area.wpt at line 5/);
  }
});

test('nearby names merge without shifting anchors or joining distinct landmarks', () => {
  const pin = (metres: number, code: string, name = code) => ({ lat: metres / 111195, lon: 0, code, name });
  const catalog = [pin(0, 'RIDGE')];
  const incoming = [
    pin(24, 'CREST', 'Eagle’s Nest'), // renamed at the same location
    pin(99, 'NE', 'Eagles-Nest'), // equivalent name farther out
    pin(-90, 'cReSt'), // previously saved alias
    pin(-26, 'LZ'), // different landmark
    pin(101, 'RIDGE'), // same name outside the limit
  ];
  assert.deepEqual(mergeWaypoints(catalog, incoming), { added: 2, merged: 2, duplicates: 1 });
  assert.deepEqual(catalog[0], { ...pin(0, 'RIDGE', 'Eagle’s Nest'), aliases: ['CREST', 'NE'] });
  assert.deepEqual(catalog.slice(1), [pin(-26, 'LZ'), pin(101, 'RIDGE')]);
  assert.deepEqual(mergeWaypoints(catalog, incoming), { added: 0, merged: 0, duplicates: 5 });
});

test('an import survives reloading without a WPT file and resending it makes no changes', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pglog-catalog-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'catalog.json');
  const input = parseWaypoints(header + '1,A,0,179.99998\n2,B,0,-179.99998\n3,A,0,179.99998');
  assert.deepEqual(updateWaypointCatalog(dir, input), { added: 1, merged: 1, duplicates: 1, total: 1 });
  const first = readFileSync(file, 'utf8');
  assert.deepEqual(updateWaypointCatalog(dir, input), { added: 0, merged: 0, duplicates: 3, total: 1 });
  assert.equal(readFileSync(file, 'utf8'), first);
  assert.deepEqual(readWaypoints(dir), [input[0]]);
  writeFileSync(path.join(dir, 'local.wpt'), header + '1,C,10,20');
  assert.equal(updateWaypointCatalog(dir).total, 2);
  writeFileSync(file, 'broken');
  assert.throws(() => updateWaypointCatalog(dir, input));
  assert.equal(readFileSync(file, 'utf8'), 'broken');
});

test('waypoints follow the whole route within 10 km, including across the date line', () => {
  const points = parseWaypoints(header + '1,NEAR,0,-179.98\n2,FAR,0,-179.85\n3,NORTH,0.1,179.99');
  const track = prepareTrack([[0, 0, 179, 1400], [8000, 0, -179.99, 900]]);
  const nearby = nearbyWaypoints(points, track.points);
  assert.deepEqual(nearby.map(p => p.code), ['NEAR']);
});

test('each replay selects its own landmarks from the same catalog using every recorded fix', () => {
  const catalog = parseWaypoints(header + '1,A,0,0\n2,B,0,1\n3,C,0,2');
  const west = prepareTrack([[0, 0, 0, 500], [100, 0, 1, 750], [200, 0, 0, 500]]);
  const east = prepareTrack([[0, 0, 1, 600], [100, 0, 2, 600]]);
  assert.deepEqual(nearbyWaypoints(catalog, west.points).map(p => p.code), ['A', 'B']);
  assert.deepEqual(nearbyWaypoints(catalog, east.points).map(p => p.code), ['B', 'C']);
  assert.deepEqual(nearbyWaypoints(catalog, [{ lat: 0, lng: 0.5 }]), []);
  assert.equal(catalog.length, 3);
});
