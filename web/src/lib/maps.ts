import type { StyleSpecification } from 'maplibre-gl';
import type { Lang } from './i18n';
import { API_BASE } from './api';
import { COUNTRY_SPOTS } from './countries';
import { countryName } from './format';
import { isFestive } from './theme';

/** World tiles made by scripts/fetch-map.mjs and served from our own domain. */
export const MAP_FILE = 'world-20261223.pmtiles';

type MapLib = typeof import('maplibre-gl');
let loading: Promise<MapLib> | null = null;

/** Loads the map engine once, separately from the rest of the site. */
export function loadMapLib(): Promise<MapLib> {
  loading ??= Promise.all([
    import('maplibre-gl'),
    import('pmtiles'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ])
    .then(([lib, { Protocol }, worker]) => {
      lib.setWorkerUrl(new URL(worker.default, location.href).href);
      lib.addProtocol('pmtiles', new Protocol().tile);
      return lib;
    })
    .catch((e) => { loading = null; throw e; });
  return loading;
}

const LABELS = ['label-water', 'label-region', 'label-town', 'label-city', 'label-country'];
export const labelLayers = () => LABELS;

/**
 * Close to the classic Google roadmap: light blue sea, off-white land, mint forests,
 * dark country borders. Hard mode hides every name.
 */
export function mapStyle(hard: boolean, lang: Lang): StyleSpecification {
  const base = API_BASE || location.origin;
  // Tiles carry the local name too; it is skipped when it is not in Latin letters.
  const local = ['coalesce', ['get', `name:${lang}`], ['get', 'name:en'], ['case', ['has', 'script'], '', ['get', 'name']]];
  const name = ['case', ['==', ['get', 'name:en'], 'Turkey'], 'Türkiye', local];
  const font = (weight: string) => [`Roboto ${weight}`, `Arial ${weight}`];
  const zoomed = (...stops: number[]) => ['interpolate', ['linear'], ['zoom'], ...stops];
  const visibility = hard ? 'none' : 'visible';
  const kind = (...k: string[]) => ['in', ['get', 'kind'], ['literal', k]];
  const halo = { 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 };

  return {
    version: 8,
    sources: {
      world: {
        type: 'vector',
        url: `pmtiles://${base}/map/${MAP_FILE}`,
        attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>',
      },
      countries: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: COUNTRY_SPOTS.map((c, i) => ({
            type: 'Feature',
            // When names do not all fit, Türkiye comes first, then the big ones.
            properties: { name: countryName(c.code, lang), order: c.code === 'TR' ? -1 : i },
            geometry: { type: 'Point', coordinates: [c.lng, c.lat] },
          })),
        },
      },
      lines: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': '#94d0f5' } },
      { id: 'land', type: 'fill', source: 'world', 'source-layer': 'earth', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#f6f5ef' } },
      {
        id: 'cover', type: 'fill', source: 'world', 'source-layer': 'landcover',
        paint: {
          'fill-antialias': false,
          'fill-opacity': zoomed(6, 1, 7.9, 0),
          'fill-color': ['match', ['get', 'kind'],
            'forest', '#bfe5c6', 'grassland', '#dcefd6', 'scrub', '#e6eed6', 'farmland', '#e9f2df',
            'barren', '#f7f0df', 'glacier', '#ffffff', 'urban_area', '#e8eaed', '#f6f5ef'],
        },
      },
      {
        id: 'use', type: 'fill', source: 'world', 'source-layer': 'landuse', minzoom: 6,
        filter: kind('forest', 'wood', 'park', 'national_park', 'nature_reserve', 'glacier', 'sand', 'residential'),
        paint: {
          'fill-opacity': zoomed(6, 0, 7.9, 0.85),
          'fill-color': ['match', ['get', 'kind'], 'glacier', '#ffffff', 'sand', '#f7f0df', 'residential', '#e8eaed', '#c9e9ce'],
        },
      },
      { id: 'water', type: 'fill', source: 'world', 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#94d0f5' } },
      {
        id: 'rivers', type: 'line', source: 'world', 'source-layer': 'water', minzoom: 5,
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': '#94d0f5', 'line-width': zoomed(5, 0.6, 10, 2.5) },
      },
      {
        id: 'roads', type: 'line', source: 'world', 'source-layer': 'roads', minzoom: 5.5,
        filter: kind('highway', 'major_road'),
        paint: {
          'line-color': ['match', ['get', 'kind'], 'highway', '#f3d27a', '#ffffff'],
          'line-width': zoomed(5.5, 0.5, 8, 1.4, 10, 3),
          'line-opacity': zoomed(5.5, 0, 6.5, 0.9),
        },
      },
      {
        id: 'regions', type: 'line', source: 'world', 'source-layer': 'boundaries', minzoom: 3,
        filter: ['==', ['get', 'kind'], 'region'],
        paint: { 'line-color': '#aebdc9', 'line-width': zoomed(3, 0.5, 8, 1.3) },
      },
      {
        id: 'borders', type: 'line', source: 'world', 'source-layer': 'boundaries',
        filter: ['all', ['==', ['get', 'kind'], 'country'], ['!', ['to-boolean', ['get', 'disputed']]]],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': '#586c7d', 'line-width': zoomed(0, 0.6, 4, 1.2, 8, 2) },
      },
      {
        id: 'disputed', type: 'line', source: 'world', 'source-layer': 'boundaries',
        filter: ['any', ['==', ['get', 'kind'], 'unrecognized_country'], ['all', ['==', ['get', 'kind'], 'country'], ['to-boolean', ['get', 'disputed']]]],
        paint: { 'line-color': '#7f909e', 'line-width': zoomed(0, 0.6, 4, 1.1, 8, 1.8), 'line-dasharray': [3, 2] },
      },
      {
        id: 'label-water', type: 'symbol', source: 'world', 'source-layer': 'water',
        filter: ['==', ['geometry-type'], 'Point'],
        layout: { visibility, 'text-field': name, 'text-font': ['Roboto Italic', 'Arial Italic'], 'text-size': zoomed(1, 11, 7, 14), 'text-max-width': 7, 'text-letter-spacing': 0.05 },
        paint: { 'text-color': '#3b6f97', 'text-halo-color': '#cfeafb', 'text-halo-width': 1 },
      },
      {
        id: 'label-region', type: 'symbol', source: 'world', 'source-layer': 'places', minzoom: 5,
        filter: ['==', ['get', 'kind'], 'region'],
        layout: { visibility, 'text-field': name, 'text-font': font('Regular'), 'text-size': 11, 'text-letter-spacing': 0.08, 'text-max-width': 7 },
        paint: { 'text-color': '#7d8e9b', ...halo },
      },
      {
        id: 'label-town', type: 'symbol', source: 'world', 'source-layer': 'places', minzoom: 7,
        filter: ['all', ['==', ['get', 'kind'], 'locality'], ['!=', ['get', 'kind_detail'], 'city']],
        layout: { visibility, 'text-field': name, 'text-font': font('Regular'), 'text-size': 11.5, 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'sort_key'], 0] },
        paint: { 'text-color': '#4c5b66', ...halo },
      },
      {
        id: 'label-city', type: 'symbol', source: 'world', 'source-layer': 'places', minzoom: 3.5,
        filter: ['all', ['==', ['get', 'kind'], 'locality'], ['==', ['get', 'kind_detail'], 'city']],
        layout: {
          visibility, 'text-field': name, 'text-font': font('Medium'), 'text-max-width': 8, 'text-padding': 4,
          'text-size': ['interpolate', ['linear'], ['zoom'],
            4, ['case', ['has', 'capital'], 12.5, 11.5],
            8, ['case', ['>=', ['coalesce', ['get', 'population_rank'], 0], 11], 17, 13.5]],
          'symbol-sort-key': ['coalesce', ['get', 'sort_key'], 0],
        },
        paint: { 'text-color': '#2b3944', ...halo },
      },
      {
        id: 'label-country', type: 'symbol', source: 'countries', maxzoom: 7.5,
        // The smallest places would only crowd the furthest view.
        filter: ['<', ['get', 'order'], ['step', ['zoom'], 140, 2.5, 999]],
        layout: {
          visibility, 'text-field': ['get', 'name'], 'text-font': font('Bold'), 'text-max-width': 6,
          'text-size': ['interpolate', ['linear'], ['zoom'], 0, 9, 1, 10.5, 3, 12.5, 6, 18],
          'symbol-sort-key': ['get', 'order'], 'text-padding': 1,
          'text-variable-anchor': ['center', 'top', 'bottom'], 'text-radial-offset': 0.3,
        },
        paint: { 'text-color': '#1f2b33', ...halo },
      },
      {
        id: 'links', type: 'line', source: 'lines', layout: { 'line-cap': 'butt' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 3.5, 'line-dasharray': [2, 2] },
      },
    ],
  } as unknown as StyleSpecification;
}

interface Point { lat: number; lng: number }

/** Great-circle path between two points, split where it would cross the edge of the map. */
export function geodesic(a: Point, b: Point): [number, number][][] {
  const rad = Math.PI / 180;
  const vec = (p: Point) => [
    Math.cos(p.lat * rad) * Math.cos(p.lng * rad),
    Math.cos(p.lat * rad) * Math.sin(p.lng * rad),
    Math.sin(p.lat * rad),
  ];
  const [u, v] = [vec(a), vec(b)];
  const angle = Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])));
  if (angle < 1e-6 || Math.PI - angle < 1e-6) return [[[a.lng, a.lat], [b.lng, b.lat]]];
  const parts: [number, number][][] = [[]];
  let last: number | null = null;
  for (let i = 0; i <= 64; i++) {
    const f = i / 64;
    const [p, q] = [Math.sin((1 - f) * angle) / Math.sin(angle), Math.sin(f * angle) / Math.sin(angle)];
    const [x, y, z] = u.map((n, k) => p * n + q * v[k]);
    const lng = Math.atan2(y, x) / rad;
    if (last !== null && Math.abs(lng - last) > 180) parts.push([]);
    parts[parts.length - 1].push([lng, Math.atan2(z, Math.hypot(x, y)) / rad]);
    last = lng;
  }
  return parts.filter((x) => x.length > 1);
}

export type PinTone = 'you' | 'foe' | 'truth';

const TONES: Record<PinTone, { fill: string; ring: string }> = {
  you: { fill: '#2563eb', ring: '#ffffff' },
  foe: { fill: '#7c3aed', ring: '#ffffff' },
  truth: { fill: '#e11d48', ring: '#ffffff' },
};

/** Where the needle tip sits inside the 36x54 pin picture. */
export const PIN_TIP = { x: 18, y: 48 };

export function pinIcon(tone: PinTone): HTMLImageElement {
  const { fill, ring } = TONES[tone];
  // İğne uçlu harita pini + uçta hafif hedef halkası: sivri uç tam olarak (18, 48) pikseline oturur
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="54" viewBox="0 0 36 54">
    <circle cx="18" cy="48" r="5" fill="${fill}" fill-opacity="0.24" stroke="${fill}" stroke-opacity="0.6" stroke-width="1"/>
    <ellipse cx="18" cy="48" rx="2.6" ry="1.2" fill="rgba(15,23,42,.38)"/>
    <line x1="18" y1="24" x2="18" y2="48" stroke="#14142b" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="18" cy="48" r="1.4" fill="${fill}" stroke="#14142b" stroke-width="0.6"/>
    <circle cx="18" cy="14" r="11" fill="${fill}" stroke="#14142b" stroke-width="2.4"/>
    <circle cx="18" cy="14" r="4.3" fill="${ring}"/>
    ${isFestive() && tone === 'you' ? '<path d="M7.4 10.5C8.6 4.6 13 1.8 18 1.8s9.4 2.8 10.6 8.7c-2 1.6-3.6 1.2-4.8-.4-1.4 2.6-4 2.6-5.6.2-1.6 2.2-4.2 2.2-5.4-.4-1.4 1.8-3.4 2-5.4.6z" fill="#fff" stroke="#14142b" stroke-width="1.2"/>' : ''}
    ${tone === 'truth' ? '<circle cx="18" cy="14" r="2.2" fill="#e11d48"/>' : ''}
  </svg>`;
  const img = new Image(36, 54);
  img.src = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  img.alt = '';
  img.className = 'map-pin';
  return img;
}
