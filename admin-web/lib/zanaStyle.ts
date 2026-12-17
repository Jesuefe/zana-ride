import type { StyleSpecification } from 'maplibre-gl';

/**
 * Zana Maps style: OpenStreetMap data for Rwanda from our own tiles (OpenMapTiles schema).
 * Roads with casing, water, parks, 3D buildings, and labels (streets, neighbourhoods, places, shops)
 * using our own font files. No external services.
 */
/** True from 18:00 to 05:59 Kigali time. */
export function isNightInKigali(now = new Date()): boolean {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Kigali' }).format(now));
  return h >= 18 || h < 6;
}

const DAY = {
  bg: '#F6F6F3', wood: '#DDEAD2', grass: '#E8EFE0', farm: '#F2F1E6', wet: '#DCEAE4', lc: '#E6EEDC', park: '#DAEACF',
  res: '#F3F2EE', com: '#F4EAE6', ret: '#F5EBE2', ind: '#ECE8EE', cem: '#DCEBD2', hosp: '#F7E4E4', sch: '#F4EFDC', pitch: '#D3E8C8', rail: '#E8E6E1',
  water: '#BCDCF3', air: '#E3E3DE',
  path: ['#F4F4F1', '#C9CED6'], service: ['#FFFFFF', '#BAC1CC'], minor: ['#FFFFFF', '#B3BBC7'], tert: ['#FFFFFF', '#AEB6C3'],
  sec: ['#FFFFFF', '#A5AEBD'], pri: ['#FFFFFF', '#9AA4B5'], mot: ['#FFFFFF', '#8F9AAE'],
  b1: '#E9E9E5', b2: '#E9E9E5',
  text: '#5F5B53', halo: '#FFFFFF', placeTxt: '#7A7366', cityTxt: '#3C3A35', waterTxt: '#4F86B7', poiTxt: '#8A5A1E', houseTxt: '#8C877D',
};
const NIGHT = {
  bg: '#1E2B45', wood: '#1F3A3C', grass: '#21363F', farm: '#24354A', wet: '#1F3A4A', lc: '#22363F', park: '#1F3C42',
  res: '#223252', com: '#2A3050', ret: '#2C3150', ind: '#282F4E', cem: '#1F3A3F', hosp: '#3A2F4A', sch: '#2B3350', pitch: '#1F3C42', rail: '#222E48',
  water: '#14202F', air: '#2A3652',
  path: ['#33456C', '#27375A'], service: ['#3A4F7C', '#27375A'], minor: ['#41578A', '#27375A'], tert: ['#4A619A', '#27375A'],
  sec: ['#5B72AA', '#2A3A62'], pri: ['#6E86BF', '#2D3E68'], mot: ['#8199D0', '#2F416C'],
  b1: '#2C3F66', b2: '#344A74',
  text: '#C9D4EC', halo: '#1B2740', placeTxt: '#A8B6D6', cityTxt: '#E3E9F7', waterTxt: '#6F95C4', poiTxt: '#E9B57A', houseTxt: '#8392B3',
};

/** Building height expression. Buildings are scaled down at a distance and grow as you zoom in; k (0..1) drives the rise-in animation. */
export const buildingHeight = (k = 1): any => {
  const h: any = ['coalesce', ['get', 'render_height'], 6];
  return ['interpolate', ['linear'], ['zoom'], 15, ['*', h, 0.3 * k], 16.5, ['*', h, 0.6 * k], 18, ['*', h, 0.8 * k]];
};

export function zanaStyle(tilesUrl: string, glyphsUrl: string, night = false): StyleSpecification {
  const C = night ? NIGHT : DAY;
  const W = (a: number, b: number): any => ['interpolate', ['exponential', 1.5], ['zoom'], 10, a, 18, b];
  const road = (id: string, classes: string[], color: string, w: [number, number], casing: string, minzoom = 0): any[] => {
    const filter = ['all', ['in', 'class', ...classes], ['!=', 'brunnel', 'tunnel'], ['!=', 'brunnel', 'bridge']];
    const bridgeFilter = ['all', ['in', 'class', ...classes], ['==', 'brunnel', 'bridge']];
    const layout = { 'line-cap': 'round', 'line-join': 'round' };
    return [
      { id: `${id}-casing`, type: 'line', source: 'zana', 'source-layer': 'transportation', minzoom, filter, layout,
        paint: { 'line-color': casing, 'line-width': W(w[0] + 1, w[1] + 3) } },
      { id, type: 'line', source: 'zana', 'source-layer': 'transportation', minzoom, filter, layout,
        paint: { 'line-color': color, 'line-width': W(w[0], w[1]) } },
      { id: `${id}-bridge`, type: 'line', source: 'zana', 'source-layer': 'transportation', minzoom, filter: bridgeFilter, layout,
        paint: { 'line-color': color, 'line-width': W(w[0], w[1]), 'line-gap-width': 0 } },
    ];
  };
  const font = ['Noto Sans Regular'];
  const label = (id: string, extra: any): any => ({
    id, type: 'symbol', source: 'zana',
    layout: { 'text-font': font, 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']], ...extra.layout },
    paint: { 'text-halo-color': C.halo, 'text-halo-width': 1.6, 'text-color': C.text, ...extra.paint },
    ...extra.top,
  });

  return {
    version: 8,
    glyphs: `${glyphsUrl}/{fontstack}/{range}.pbf`,
    sources: { zana: { type: 'vector', tiles: [`${tilesUrl}/{z}/{x}/{y}.mvt`], minzoom: 0, maxzoom: 14, attribution: '© OpenStreetMap contributors · Zana Maps' } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': C.bg } },
      { id: 'landcover', type: 'fill', source: 'zana', 'source-layer': 'landcover',
        paint: { 'fill-color': ['match', ['get', 'class'], 'wood', C.wood, 'grass', C.grass, 'farmland', C.farm, 'wetland', C.wet, C.lc], 'fill-opacity': 0.8 } },
      { id: 'park', type: 'fill', source: 'zana', 'source-layer': 'park', paint: { 'fill-color': C.park, 'fill-opacity': 0.85 } },
      { id: 'landuse', type: 'fill', source: 'zana', 'source-layer': 'landuse',
        paint: { 'fill-color': ['match', ['get', 'class'],
          'residential', C.res, 'commercial', C.com, 'retail', C.ret, 'industrial', C.ind,
          'cemetery', C.cem, 'hospital', C.hosp, 'school', C.sch, 'pitch', C.pitch, 'playground', C.pitch,
          'stadium', C.pitch, 'railway', C.rail, C.res], 'fill-opacity': 0.9 } },
      { id: 'water', type: 'fill', source: 'zana', 'source-layer': 'water', paint: { 'fill-color': C.water } },
      { id: 'waterway', type: 'line', source: 'zana', 'source-layer': 'waterway', paint: { 'line-color': C.water, 'line-width': W(1, 4) } },
      { id: 'aeroway', type: 'line', source: 'zana', 'source-layer': 'aeroway', paint: { 'line-color': C.air, 'line-width': W(2, 14) } },
      ...road('r-path', ['path', 'pedestrian', 'track'], C.path[0], [0.5, 2], C.path[1], 15),
      ...road('r-service', ['service'], C.service[0], [0.6, 5], C.service[1], 14),
      ...road('r-minor', ['minor'], C.minor[0], [1, 9], C.minor[1], 12),
      ...road('r-tertiary', ['tertiary'], C.tert[0], [2, 13], C.tert[1], 11),
      ...road('r-secondary', ['secondary'], C.sec[0], [2.5, 15], C.sec[1], 9),
      ...road('r-primary', ['primary', 'trunk'], C.pri[0], [3, 17], C.pri[1], 7),
      ...road('r-motorway', ['motorway'], C.mot[0], [3, 19], C.mot[1], 5),
      ...(night ? [{ id: 'buildings-3d', type: 'fill-extrusion', source: 'zana', 'source-layer': 'building', minzoom: 15,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['zoom'], 15, C.b1, 18, C.b2],
          'fill-extrusion-height': buildingHeight(0),
          'fill-extrusion-base': 0,
          'fill-extrusion-vertical-gradient': true,
          'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0.55, 17, 0.85],
        } }] : [
        // Day: flat pale footprints with a thin outline, like phone navigation apps
        { id: 'buildings-flat', type: 'fill', source: 'zana', 'source-layer': 'building', minzoom: 14.5,
          paint: { 'fill-color': C.b1, 'fill-outline-color': '#D6D6D1', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 16, 1] } },
      ]),
      // Labels
      label('water-name', { top: { 'source-layer': 'water_name', minzoom: 10 },
        layout: { 'text-font': ['Noto Sans Italic'], 'text-size': 12 }, paint: { 'text-color': C.waterTxt } }),
      label('road-name', { top: { 'source-layer': 'transportation_name', minzoom: 13, filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary'] },
        layout: { 'symbol-placement': 'line', 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 18, 14], 'text-max-angle': 35 } }),
      label('road-name-minor', { top: { 'source-layer': 'transportation_name', minzoom: 15, filter: ['in', 'class', 'minor', 'service', 'track', 'path'] },
        layout: { 'symbol-placement': 'line', 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10, 18, 13], 'text-max-angle': 35 } }),
      label('place-suburb', { top: { 'source-layer': 'place', minzoom: 11, filter: ['in', 'class', 'suburb', 'neighbourhood', 'quarter', 'hamlet', 'village'] },
        layout: { 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11, 16, 15], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 8 },
        paint: { 'text-color': C.placeTxt } }),
      label('place-city', { top: { 'source-layer': 'place', minzoom: 4, maxzoom: 14, filter: ['in', 'class', 'city', 'town'] },
        layout: { 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 12, 12, 20] }, paint: { 'text-color': C.cityTxt } }),
      { id: 'poi-dot', type: 'circle', source: 'zana', 'source-layer': 'poi', minzoom: 16,
        filter: ['has', 'name'], paint: { 'circle-radius': 4, 'circle-color': '#E08A2E', 'circle-stroke-color': C.halo, 'circle-stroke-width': 1.5 } },
      label('poi-name', { top: { 'source-layer': 'poi', minzoom: 16, filter: ['has', 'name'] },
        layout: { 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-max-width': 8, 'text-optional': true },
        paint: { 'text-color': C.poiTxt } }),
      label('housenumber', { top: { 'source-layer': 'housenumber', minzoom: 18 },
        layout: { 'text-field': ['get', 'housenumber'], 'text-size': 10 }, paint: { 'text-color': C.houseTxt, 'text-halo-width': 1 } }),
    ],
  };
}
