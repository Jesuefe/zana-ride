import type { StyleSpecification } from 'maplibre-gl';

/**
 * Zana Maps style: OpenStreetMap data for Rwanda from our own tiles (OpenMapTiles schema).
 * Roads with casing, water, parks, 3D buildings, and labels (streets, neighbourhoods, places, shops)
 * using our own font files. No external services.
 */
export function zanaStyle(tilesUrl: string, glyphsUrl: string): StyleSpecification {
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
    paint: { 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.6, 'text-color': '#5F5B53', ...extra.paint },
    ...extra.top,
  });

  return {
    version: 8,
    glyphs: `${glyphsUrl}/{fontstack}/{range}.pbf`,
    sources: { zana: { type: 'vector', tiles: [`${tilesUrl}/{z}/{x}/{y}.mvt`], minzoom: 0, maxzoom: 14, attribution: '© OpenStreetMap contributors · Zana Maps' } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#F2EFE9' } },
      { id: 'landcover', type: 'fill', source: 'zana', 'source-layer': 'landcover',
        paint: { 'fill-color': ['match', ['get', 'class'], 'wood', '#C8DFB4', 'grass', '#D8E8C8', 'farmland', '#EDEBD3', 'wetland', '#CFE3D6', '#DCE8CC'], 'fill-opacity': 0.8 } },
      { id: 'park', type: 'fill', source: 'zana', 'source-layer': 'park', paint: { 'fill-color': '#C8E3B4', 'fill-opacity': 0.85 } },
      { id: 'landuse', type: 'fill', source: 'zana', 'source-layer': 'landuse',
        paint: { 'fill-color': ['match', ['get', 'class'],
          'residential', '#EBE7DF', 'commercial', '#F0DCD8', 'retail', '#F2D9C8', 'industrial', '#E4DDE8',
          'cemetery', '#CFE3C0', 'hospital', '#F6D6D6', 'school', '#F1E8C9', 'pitch', '#BFE0B0', 'playground', '#BFE0B0',
          'stadium', '#BFE0B0', 'railway', '#E1DDD6', '#EBE7DF'], 'fill-opacity': 0.9 } },
      { id: 'water', type: 'fill', source: 'zana', 'source-layer': 'water', paint: { 'fill-color': '#AAD3F0' } },
      { id: 'waterway', type: 'line', source: 'zana', 'source-layer': 'waterway', paint: { 'line-color': '#AAD3F0', 'line-width': W(1, 4) } },
      { id: 'aeroway', type: 'line', source: 'zana', 'source-layer': 'aeroway', paint: { 'line-color': '#D8D4CC', 'line-width': W(2, 14) } },
      ...road('r-path', ['path', 'pedestrian', 'track'], '#E8E2D6', [0.5, 2], '#D5CEBF', 15),
      ...road('r-service', ['service'], '#FFFFFF', [0.6, 5], '#D9D4CA', 14),
      ...road('r-minor', ['minor'], '#FFFFFF', [1, 9], '#D3CEC3', 12),
      ...road('r-tertiary', ['tertiary'], '#FFFFFF', [2, 13], '#CFC9BD', 11),
      ...road('r-secondary', ['secondary'], '#FDF0A8', [2.5, 15], '#DCC863', 9),
      ...road('r-primary', ['primary', 'trunk'], '#FCD772', [3, 17], '#D6A63A', 7),
      ...road('r-motorway', ['motorway'], '#F6AE62', [3, 19], '#D18A3C', 5),
      { id: 'buildings-3d', type: 'fill-extrusion', source: 'zana', 'source-layer': 'building', minzoom: 15,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['zoom'], 15, '#E3DFD7', 18, '#DAD5CC'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.92,
        } },
      // Labels
      label('water-name', { top: { 'source-layer': 'water_name', minzoom: 10 },
        layout: { 'text-font': ['Noto Sans Italic'], 'text-size': 12 }, paint: { 'text-color': '#4F86B7' } }),
      label('road-name', { top: { 'source-layer': 'transportation_name', minzoom: 13, filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary'] },
        layout: { 'symbol-placement': 'line', 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 18, 14], 'text-max-angle': 35 } }),
      label('road-name-minor', { top: { 'source-layer': 'transportation_name', minzoom: 15, filter: ['in', 'class', 'minor', 'service', 'track', 'path'] },
        layout: { 'symbol-placement': 'line', 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10, 18, 13], 'text-max-angle': 35 } }),
      label('place-suburb', { top: { 'source-layer': 'place', minzoom: 11, filter: ['in', 'class', 'suburb', 'neighbourhood', 'quarter', 'hamlet', 'village'] },
        layout: { 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11, 16, 15], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 8 },
        paint: { 'text-color': '#7A7366' } }),
      label('place-city', { top: { 'source-layer': 'place', minzoom: 4, maxzoom: 14, filter: ['in', 'class', 'city', 'town'] },
        layout: { 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 12, 12, 20] }, paint: { 'text-color': '#3C3A35' } }),
      { id: 'poi-dot', type: 'circle', source: 'zana', 'source-layer': 'poi', minzoom: 16,
        filter: ['has', 'name'], paint: { 'circle-radius': 4, 'circle-color': '#E08A2E', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5 } },
      label('poi-name', { top: { 'source-layer': 'poi', minzoom: 16, filter: ['has', 'name'] },
        layout: { 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-max-width': 8, 'text-optional': true },
        paint: { 'text-color': '#8A5A1E' } }),
      label('housenumber', { top: { 'source-layer': 'housenumber', minzoom: 18 },
        layout: { 'text-field': ['get', 'housenumber'], 'text-size': 10 }, paint: { 'text-color': '#8C877D', 'text-halo-width': 1 } }),
    ],
  };
}
