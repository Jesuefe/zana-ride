import type { StyleSpecification } from 'maplibre-gl';

/**
 * Zana Maps style: OpenStreetMap data for Rwanda from our own PMTiles file
 * (OpenMapTiles schema). Roads, water, parks and 3D buildings; no external services.
 */
export function zanaStyle(tilesUrl: string): StyleSpecification {
  const road = (id: string, classes: string[], color: string, w: number[], casing = '#FFFFFF'): any[] => [
    { id: `${id}-casing`, type: 'line', source: 'zana', 'source-layer': 'transportation',
      filter: ['all', ['in', 'class', ...classes], ['!=', 'brunnel', 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': casing, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, w[0] + 1, 18, w[1] + 4] } },
    { id: id, type: 'line', source: 'zana', 'source-layer': 'transportation',
      filter: ['all', ['in', 'class', ...classes], ['!=', 'brunnel', 'tunnel']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, w[0], 18, w[1]] } },
  ];
  return {
    version: 8,
    sources: { zana: { type: 'vector', tiles: [`${tilesUrl}/{z}/{x}/{y}.mvt`], minzoom: 0, maxzoom: 14, attribution: '© OpenStreetMap contributors · Zana Maps' } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#F3F1EC' } },
      { id: 'landcover', type: 'fill', source: 'zana', 'source-layer': 'landcover', paint: { 'fill-color': '#DDE9D0', 'fill-opacity': 0.7 } },
      { id: 'park', type: 'fill', source: 'zana', 'source-layer': 'park', paint: { 'fill-color': '#CFE5C3' } },
      { id: 'landuse', type: 'fill', source: 'zana', 'source-layer': 'landuse',
        filter: ['in', 'class', 'residential', 'commercial', 'industrial', 'retail', 'cemetery', 'school', 'hospital'],
        paint: { 'fill-color': ['match', ['get', 'class'], 'residential', '#ECE9E2', 'cemetery', '#D6E4CB', '#E6E2DA'], 'fill-opacity': 0.8 } },
      { id: 'water', type: 'fill', source: 'zana', 'source-layer': 'water', paint: { 'fill-color': '#A8D3F0' } },
      { id: 'waterway', type: 'line', source: 'zana', 'source-layer': 'waterway', paint: { 'line-color': '#A8D3F0', 'line-width': 2 } },
      ...road('r-minor', ['minor', 'service', 'track'], '#FFFFFF', [1, 8]),
      ...road('r-tertiary', ['tertiary'], '#FFFFFF', [2, 12]),
      ...road('r-secondary', ['secondary'], '#FFF3C4', [2, 14], '#E8D9A0'),
      ...road('r-primary', ['primary', 'trunk'], '#FFE08A', [3, 16], '#E2C268'),
      ...road('r-motorway', ['motorway'], '#F9B97A', [3, 18], '#D99A5A'),
      { id: 'buildings-3d', type: 'fill-extrusion', source: 'zana', 'source-layer': 'building', minzoom: 15,
        paint: {
          'fill-extrusion-color': '#DAD6CE',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.9,
        } },
    ],
  };
}
// Zana Maps style v2
