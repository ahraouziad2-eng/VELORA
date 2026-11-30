import L from 'leaflet';

/**
 * Map tile sources are isolated here so they can be changed without touching
 * map components. All sources use OpenStreetMap-compatible tile servers with
 * clear usage policies. Do not use paid API keys or Google Maps.
 *
 * Usage policies:
 * - OpenStreetMap tiles: https://operations.osmfoundation.org/policies/tiles/
 * - Esri World Imagery (satellite): free for non-commercial use per Esri terms.
 *   Attribution required. See https://www.arcgis.com/home/item.html?id=10d2278a...
 *
 * Cache limits: OSM public tiles are rate-limited. Heavy users must run their
 * own tile server. This config points to the standard public endpoints.
 */

export interface TileLayerConfig {
  url: string;
  attribution: string;
  maxZoom: number;
  subdomains?: string;
}

export const TILE_LAYERS: Record<string, TileLayerConfig> = {
  standard: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics & the GIS User Community',
    maxZoom: 19,
  },
  labels: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    maxZoom: 20,
    subdomains: 'abcd',
  },
};

export const DEFAULT_CENTER: L.LatLngExpression = [28.0, 2.6];
export const DEFAULT_ZOOM = 5;
export const ALGERIA_BOUNDS: L.LatLngBoundsExpression = [
  [35.5, -9.0],
  [18.0, 12.5],
];

export function createTileLayer(key: string): L.TileLayer {
  const cfg = TILE_LAYERS[key] || TILE_LAYERS.standard;
  return L.tileLayer(cfg.url, {
    attribution: cfg.attribution,
    maxZoom: cfg.maxZoom,
    subdomains: cfg.subdomains as unknown as string[] | undefined,
  });
}

const VELORA_GREEN = '#15803d';
const VELORA_GREEN_DARK = '#14532d';

export function createVeloraDivIcon(label: string | number): L.DivIcon {
  return L.divIcon({
    className: 'velora-marker',
    html: `<div style="
      background:${VELORA_GREEN};
      border:2px solid ${VELORA_GREEN_DARK};
      color:#fff;
      border-radius:50%;
      width:32px;height:32px;
      display:flex;align-items:center;justify-content:center;
      font-size:12px;font-weight:800;font-family:'Cairo',sans-serif;
      box-shadow:0 2px 6px rgba(0,0,0,0.3);
    ">${label}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -18],
  });
}

export function createClusterIcon(count: number): L.DivIcon {
  return L.divIcon({
    className: 'velora-cluster',
    html: `<div style="
      background:${VELORA_GREEN};
      border:2px solid ${VELORA_GREEN_DARK};
      color:#fff;
      border-radius:50%;
      width:40px;height:40px;
      display:flex;align-items:center;justify-content:center;
      font-size:14px;font-weight:800;font-family:'Cairo',sans-serif;
      box-shadow:0 2px 8px rgba(0,0,0,0.3);
      opacity:0.92;
    ">${count}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}
