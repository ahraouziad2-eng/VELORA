import { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput, Platform } from 'react-native';
import { router } from 'expo-router';
import { MapPin, Navigation, Search, SlidersHorizontal, Layers, X, ChevronLeft } from 'lucide-react-native';
import { useI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { Colors } from '@/constants/colors';
import { radius, spacing } from '@/constants/theme';
import { LoadingState } from '@/components/ui/LoadingState';
import { EmptyState } from '@/components/ui/EmptyState';
import { SafeImage } from '@/components/SafeImage';
import { FALLBACK_IMAGE } from '@/src/data/demoImages';
import { WILAYAS } from '@/constants/wilayas';
import {
  useLeafletMap,
  useDebounce,
  searchNominatim,
  getCurrentPosition,
  clusterMarkers,
  L,
} from '@/lib/useLeaflet';
import {
  DEFAULT_CENTER,
  DEFAULT_ZOOM,
  ALGERIA_BOUNDS,
  createTileLayer,
  createVeloraDivIcon,
  createClusterIcon,
} from '@/lib/mapConfig';

interface MapLand {
  id: string;
  name: string;
  wilaya: string;
  commune: string;
  area: number;
  offer_type: string;
  land_type: string;
  price: number | null;
  verification_status: string;
  latitude: number | null;
  longitude: number | null;
  land_images: { image_url: string; is_primary: boolean }[];
}

interface Filters {
  offerType: string;
  landType: string;
  wilaya: string;
  minPrice: string;
  maxPrice: string;
  minArea: string;
  maxArea: string;
}

const DEFAULT_FILTERS: Filters = {
  offerType: '',
  landType: '',
  wilaya: '',
  minPrice: '',
  maxPrice: '',
  minArea: '',
  maxArea: '',
};

export default function MapScreen() {
  const { t } = useI18n();
  const [lands, setLands] = useState<MapLand[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 800);
  const [searchResults, setSearchResults] = useState<Array<{ lat: number; lon: number; displayName: string }>>([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [tileKey, setTileKey] = useState<'standard' | 'satellite'>('standard');
  const [locating, setLocating] = useState(false);
  const [listVisible, setListVisible] = useState(true);

  const { setContainer: setMapContainer, map } = useLeafletMap({
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
    minZoom: 4,
    maxBounds: ALGERIA_BOUNDS,
    zoomControl: Platform.OS === 'web',
  });
  const didFitBoundsRef = useRef(false);

  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const labelsLayerRef = useRef<L.TileLayer | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const userLocationRef = useRef<L.Marker | null>(null);
  const selectedMarkerRef = useRef<L.Marker | null>(null);

  const loadLands = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const { data, error } = await supabase
        .from('lands')
        .select(`
          id, name, wilaya, commune, area, offer_type, land_type, price, verification_status, latitude, longitude,
          land_images(image_url, is_primary)
        `)
        .eq('is_published', true)
        .eq('verification_status', 'VERIFIED')
        .not('latitude', 'is', null)
        .not('longitude', 'is', null)
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) {
        setLoadFailed(true);
        return;
      }
      setLands((data as unknown as MapLand[]) || []);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLands();
  }, [loadLands]);

  // Subscribe to realtime changes on lands table
  useEffect(() => {
    const channel = supabase
      .channel('map-lands-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lands' }, (payload) => {
        const row = payload.new as Record<string, unknown> | null;
        if (payload.eventType === 'DELETE' || !row) {
          const deleted = payload.old as Record<string, unknown>;
          if (deleted?.id) {
            setLands((prev) => prev.filter((l) => l.id !== (deleted.id as string)));
          }
          return;
        }
        const r = row as Partial<MapLand> & { id: string; is_published?: boolean; verification_status?: string };
        setLands((prev) => {
          if (!r.is_published || r.verification_status !== 'VERIFIED' || r.latitude == null || r.longitude == null) {
            return prev.filter((l) => l.id !== r.id);
          }
          const idx = prev.findIndex((l) => l.id === r.id);
          const updated = { ...(prev[idx] || {}), ...r } as MapLand;
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = updated;
            return next;
          }
          return [updated, ...prev];
        });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const filteredLands = lands.filter((land) => {
    if (filters.offerType && land.offer_type !== filters.offerType) return false;
    if (filters.landType && land.land_type !== filters.landType) return false;
    if (filters.wilaya && land.wilaya !== filters.wilaya) return false;
    if (filters.minPrice && (land.price == null || land.price < parseFloat(filters.minPrice))) return false;
    if (filters.maxPrice && (land.price == null || land.price > parseFloat(filters.maxPrice))) return false;
    if (filters.minArea && land.area < parseFloat(filters.minArea)) return false;
    if (filters.maxArea && land.area > parseFloat(filters.maxArea)) return false;
    return true;
  });

  const getOfferLabel = (offer: string) => {
    const map: Record<string, string> = {
      FOR_RENT: t('offerType.forRent'),
      FOR_PARTNERSHIP: t('offerType.forPartnership'),
      FOR_INVESTMENT: t('offerType.forInvestment'),
      NONE: t('offerType.none'),
    };
    return map[offer] || '';
  };

  const getLandTypeLabel = (type: string) => {
    const map: Record<string, string> = {
      AGRICULTURAL: t('landType.agricultural'),
      GRAZING: t('landType.grazing'),
      ARABLE: t('landType.arable'),
      IRRIGATED: t('landType.irrigated'),
      GREENHOUSE: t('landType.greenhouse'),
      ORCHARD: t('landType.orchard'),
      OTHER: t('landType.other'),
    };
    return map[type] || type;
  };

  // Tile layer management
  useEffect(() => {
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      if (labelsLayerRef.current) map.removeLayer(labelsLayerRef.current);
    }
    const layer = createTileLayer(tileKey);
    layer.addTo(map);
    tileLayerRef.current = layer;
    if (tileKey === 'satellite') {
      const labels = createTileLayer('labels');
      labels.addTo(map);
      labelsLayerRef.current = labels;
    }
  }, [map, tileKey]);

  // Marker rendering with clustering
  useEffect(() => {
    if (!map) return;
    if (markersRef.current) {
      map.removeLayer(markersRef.current);
    }
    const group = L.layerGroup();
    const simpleMarkers = filteredLands.map((l) => ({ lat: l.latitude!, lng: l.longitude!, id: l.id }));
    const clusters = clusterMarkers(simpleMarkers, map);

    for (const c of clusters) {
      if (c.type === 'single') {
        const land = filteredLands.find((l) => l.id === c.marker.id);
        if (!land) continue;
        const adNumber = land.id.slice(0, 6).toUpperCase();
        const marker = L.marker([c.marker.lat, c.marker.lng], { icon: createVeloraDivIcon(adNumber) });
        const cover = land.land_images.find((img) => img.is_primary)?.image_url ?? land.land_images[0]?.image_url;
        const priceText = land.price != null ? `${land.price.toLocaleString('en-US')} ${t('ads.currency')}` : t('explore.price');
        const popupHtml = `
          <div style="font-family:'Cairo',sans-serif;max-width:240px;direction:rtl;">
            <img src="${cover || ''}" onerror="this.style.display='none'" style="width:100%;height:120px;object-fit:cover;border-radius:8px;margin-bottom:8px;" />
            <div style="font-size:11px;color:#888;margin-bottom:2px;">#${adNumber}</div>
            <div style="font-size:15px;font-weight:800;color:#171717;margin-bottom:4px;">${escapeHtml(land.name)}</div>
            <div style="font-size:13px;color:#525252;margin-bottom:4px;">${getLandTypeLabel(land.land_type)} • ${getOfferLabel(land.offer_type)}</div>
            <div style="font-size:13px;color:#525252;margin-bottom:2px;">${escapeHtml(land.wilaya)} - ${escapeHtml(land.commune)}</div>
            <div style="font-size:14px;font-weight:700;color:#15803d;margin-bottom:4px;">${land.area} ${t('land.hectare')} • ${priceText}</div>
            <a href="#/land/${land.id}" style="display:inline-block;background:#15803d;color:#fff;text-decoration:none;padding:8px 16px;border-radius:8px;font-size:13px;font-weight:700;">${t('land.viewDetails')}</a>
          </div>
        `;
        marker.bindPopup(popupHtml, { maxWidth: 280 });
        marker.on('click', () => setSelectedId(land.id));
        group.addLayer(marker);
        if (selectedId === land.id) selectedMarkerRef.current = marker;
      } else {
        const clusterMarker = L.marker([c.lat, c.lng], { icon: createClusterIcon(c.count) });
        clusterMarker.on('click', () => {
          map.flyTo([c.lat, c.lng], Math.min(map.getZoom() + 3, 16), { duration: 0.5 });
        });
        group.addLayer(clusterMarker);
      }
    }
    group.addTo(map);
    markersRef.current = group;
  }, [map, filteredLands, selectedId, t]);

  // Re-render markers on zoom/pan (clustering depends on viewport)
  useEffect(() => {
    if (!map) return;
    const handler = () => {
      // Trigger re-render by toggling a dummy state
      setSelectedId((prev) => prev);
    };
    map.on('zoomend moveend', handler);
    return () => { map.off('zoomend moveend', handler); };
  }, [map]);

  // Fit Algeria bounds once the map exists, then fit markers once data loads
  useEffect(() => {
    if (!map) return;
    if (loading) return;
    if (didFitBoundsRef.current) return;
    didFitBoundsRef.current = true;
    if (filteredLands.length > 0) {
      const bounds = L.latLngBounds(
        filteredLands
          .filter((l) => l.latitude != null && l.longitude != null)
          .map((l) => [l.latitude!, l.longitude!] as [number, number])
      );
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 10 });
    } else {
      map.fitBounds(ALGERIA_BOUNDS as unknown as L.LatLngBoundsExpression, { padding: [10, 10] });
    }
    map.invalidateSize();
  }, [map, loading, filteredLands]);

  // Geolocation
  const handleLocateMe = async () => {
    if (!map) return;
    setLocating(true);
    try {
      const { lat, lng } = await getCurrentPosition();
      if (userLocationRef.current) map.removeLayer(userLocationRef.current);
      const userIcon = L.divIcon({
        className: 'velora-user-marker',
        html: `<div style="background:#2563eb;border:3px solid #fff;border-radius:50%;width:16px;height:16px;box-shadow:0 0 8px rgba(37,99,235,0.5);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      const m = L.marker([lat, lng], { icon: userIcon }).addTo(map);
      m.bindPopup(t('map.yourLocation'));
      userLocationRef.current = m;
      map.flyTo([lat, lng], 13, { duration: 0.8 });
    } catch {
      // silent — user denied or unsupported
    } finally {
      setLocating(false);
    }
  };

  // Nominatim search
  useEffect(() => {
    if (debouncedSearch.trim().length < 2) {
      setSearchResults([]);
      setShowSearchResults(false);
      return;
    }
    let active = true;
    (async () => {
      const results = await searchNominatim(debouncedSearch);
      if (active) {
        setSearchResults(results);
        setShowSearchResults(true);
      }
    })();
    return () => { active = false; };
  }, [debouncedSearch]);

  const handleSearchSelect = (result: { lat: number; lon: number; displayName: string }) => {
    if (map) map.flyTo([result.lat, result.lon], 13, { duration: 0.8 });
    setShowSearchResults(false);
    setSearchQuery(result.displayName.split(',')[0]);
  };

  const flyToLand = (land: MapLand) => {
    if (map && land.latitude && land.longitude) {
      map.flyTo([land.latitude, land.longitude], 14, { duration: 0.6 });
      setSelectedId(land.id);
    }
  };

  const clearFilters = () => setFilters(DEFAULT_FILTERS);

  const activeFilterCount = Object.values(filters).filter((v) => v !== '').length;

  return (
    <View style={styles.container}>
      {/* Search bar */}
      <View style={styles.searchRow}>
        <View style={styles.searchInputWrap}>
          <Search size={18} color={Colors.neutral.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('map.searchPlaceholder')}
            placeholderTextColor={Colors.neutral.light}
            onFocus={() => showSearchResults && setShowSearchResults(true)}
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => { setSearchQuery(''); setShowSearchResults(false); }}>
              <X size={18} color={Colors.neutral.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity
          style={[styles.iconBtn, activeFilterCount > 0 && styles.iconBtnActive]}
          onPress={() => setShowFilters(!showFilters)}
        >
          <SlidersHorizontal size={20} color={activeFilterCount > 0 ? Colors.neutral.white : Colors.primary.main} />
          {activeFilterCount > 0 && <View style={styles.filterBadge}><Text style={styles.filterBadgeText}>{activeFilterCount}</Text></View>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconBtn} onPress={() => setTileKey(tileKey === 'standard' ? 'satellite' : 'standard')}>
          <Layers size={20} color={Colors.primary.main} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.iconBtn} onPress={handleLocateMe} disabled={locating}>
          <Navigation size={20} color={Colors.primary.main} />
        </TouchableOpacity>
      </View>

      {/* Search results dropdown */}
      {showSearchResults && searchResults.length > 0 && (
        <View style={styles.searchDropdown}>
          <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled>
            {searchResults.map((r, i) => (
              <TouchableOpacity key={i} style={styles.searchItem} onPress={() => handleSearchSelect(r)}>
                <MapPin size={16} color={Colors.primary.main} />
                <Text style={styles.searchItemText} numberOfLines={2}>{r.displayName}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Filters panel */}
      {showFilters && (
        <View style={styles.filtersPanel}>
          <View style={styles.filtersHeader}>
            <Text style={styles.filtersTitle}>{t('map.filters')}</Text>
            <TouchableOpacity onPress={clearFilters}>
              <Text style={styles.clearText}>{t('explore.clearFilters')}</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled>
            <Text style={styles.filterLabel}>{t('explore.offerType')}</Text>
            <FilterChips
              value={filters.offerType}
              onChange={(v) => setFilters({ ...filters, offerType: v })}
              options={[
                { label: t('offerType.forRent'), value: 'FOR_RENT' },
                { label: t('offerType.forPartnership'), value: 'FOR_PARTNERSHIP' },
                { label: t('offerType.forInvestment'), value: 'FOR_INVESTMENT' },
                { label: t('offerType.forSale'), value: 'FOR_SALE' },
              ]}
            />
            <Text style={styles.filterLabel}>{t('explore.landType')}</Text>
            <FilterChips
              value={filters.landType}
              onChange={(v) => setFilters({ ...filters, landType: v })}
              options={[
                { label: t('landType.agricultural'), value: 'AGRICULTURAL' },
                { label: t('landType.arable'), value: 'ARABLE' },
                { label: t('landType.irrigated'), value: 'IRRIGATED' },
                { label: t('landType.orchard'), value: 'ORCHARD' },
                { label: t('landType.greenhouse'), value: 'GREENHOUSE' },
                { label: t('landType.grazing'), value: 'GRAZING' },
              ]}
            />
            <Text style={styles.filterLabel}>{t('land.wilaya')}</Text>
            <FilterChips
              value={filters.wilaya}
              onChange={(v) => setFilters({ ...filters, wilaya: v })}
              options={WILAYAS.slice(0, 12).map((w) => ({ label: w.nameAr, value: w.nameAr }))}
            />
            <View style={styles.priceRow}>
              <View style={styles.priceInputWrap}>
                <Text style={styles.filterLabel}>{t('map.minPrice')}</Text>
                <TextInput style={styles.priceInput} value={filters.minPrice} onChangeText={(v) => setFilters({ ...filters, minPrice: v })} placeholder="0" keyboardType="numeric" placeholderTextColor={Colors.neutral.light} />
              </View>
              <View style={styles.priceInputWrap}>
                <Text style={styles.filterLabel}>{t('map.maxPrice')}</Text>
                <TextInput style={styles.priceInput} value={filters.maxPrice} onChangeText={(v) => setFilters({ ...filters, maxPrice: v })} placeholder="∞" keyboardType="numeric" placeholderTextColor={Colors.neutral.light} />
              </View>
            </View>
            <View style={styles.priceRow}>
              <View style={styles.priceInputWrap}>
                <Text style={styles.filterLabel}>{t('map.minArea')}</Text>
                <TextInput style={styles.priceInput} value={filters.minArea} onChangeText={(v) => setFilters({ ...filters, minArea: v })} placeholder="0" keyboardType="numeric" placeholderTextColor={Colors.neutral.light} />
              </View>
              <View style={styles.priceInputWrap}>
                <Text style={styles.filterLabel}>{t('map.maxArea')}</Text>
                <TextInput style={styles.priceInput} value={filters.maxArea} onChangeText={(v) => setFilters({ ...filters, maxArea: v })} placeholder="∞" keyboardType="numeric" placeholderTextColor={Colors.neutral.light} />
              </View>
            </View>
          </ScrollView>
        </View>
      )}

      {/* Map container — always mounted so Leaflet can attach; loading/error are overlays */}
      <View style={styles.mapWrap}>
        <div
          ref={setMapContainer}
          style={{ width: '100%', height: '100%', background: '#e5e5e5' }}
        />
        {loading && !loadFailed && (
          <View style={styles.mapOverlay}>
            <LoadingState />
          </View>
        )}
        {loadFailed && (
          <View style={styles.mapOverlay}>
            <EmptyState
              icon={<MapPin size={48} color={Colors.neutral.border} />}
              title={t('map.loadError')}
              action={
                <TouchableOpacity style={styles.retryBtn} onPress={loadLands}>
                  <Text style={styles.retryText}>{t('common.retry')}</Text>
                </TouchableOpacity>
              }
            />
          </View>
        )}
        {filteredLands.length === 0 && !loadFailed && (
          <View style={styles.mapOverlay}>
            <EmptyState icon={<MapPin size={48} color={Colors.neutral.border} />} title={t('map.noLands')} />
          </View>
        )}
        {/* List toggle button */}
        <TouchableOpacity
          style={styles.listToggleBtn}
          onPress={() => setListVisible(!listVisible)}
        >
          <Text style={styles.listToggleText}>{listVisible ? t('map.hideList') : t('map.showList')}</Text>
          <ChevronLeft size={16} color={Colors.primary.main} style={{ transform: [{ rotate: listVisible ? '0deg' : '180deg' }] }} />
        </TouchableOpacity>
        {/* Result count badge */}
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>{filteredLands.length} {t('explore.results')}</Text>
        </View>
      </View>

      {/* Land list panel */}
      {listVisible && (
        <View style={styles.listPanel}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 100 }} showsVerticalScrollIndicator={false}>
            {filteredLands.map((land) => {
              const adNumber = land.id.slice(0, 6).toUpperCase();
              const cover = land.land_images.find((img) => img.is_primary)?.image_url ?? land.land_images[0]?.image_url;
              return (
                <TouchableOpacity
                  key={land.id}
                  onPress={() => flyToLand(land)}
                  activeOpacity={0.85}
                  style={[styles.landItem, selectedId === land.id && styles.landItemSelected]}
                >
                  <SafeImage uri={cover} fallback={FALLBACK_IMAGE.lands} style={styles.landImage} />
                  <View style={styles.landInfo}>
                    <Text style={styles.landAdNum}>#{adNumber}</Text>
                    <Text style={styles.landName} numberOfLines={1}>{land.name}</Text>
                    <Text style={styles.landLocation} numberOfLines={1}>{land.wilaya} - {land.commune}</Text>
                    <View style={styles.landTags}>
                      <View style={styles.landTag}><Text style={styles.landTagText}>{getLandTypeLabel(land.land_type)}</Text></View>
                      {getOfferLabel(land.offer_type) ? <View style={[styles.landTag, styles.landTagOffer]}><Text style={styles.landTagTextOffer}>{getOfferLabel(land.offer_type)}</Text></View> : null}
                    </View>
                    <Text style={styles.landPrice}>{land.area} {t('land.hectare')}{land.price != null ? ` • ${land.price.toLocaleString('en-US')} ${t('ads.currency')}` : ''}</Text>
                  </View>
                  <TouchableOpacity style={styles.detailsBtn} onPress={() => router.push(`/land/${land.id}`)}>
                    <Text style={styles.detailsBtnText}>{t('land.viewDetails')}</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
            {filteredLands.length === 0 && (
              <View style={{ padding: 40, alignItems: 'center' }}>
                <Text style={{ color: Colors.neutral.textMuted, fontFamily: 'System' }}>{t('explore.noResults')}</Text>
              </View>
            )}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

function FilterChips({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { label: string; value: string }[] }) {
  return (
    <View style={styles.chipsRow}>
      {options.map((opt) => (
        <TouchableOpacity
          key={opt.value}
          style={[styles.chip, value === opt.value && styles.chipActive]}
          onPress={() => onChange(value === opt.value ? '' : opt.value)}
        >
          <Text style={[styles.chipText, value === opt.value && styles.chipTextActive]}>{opt.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.neutral.bg },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, backgroundColor: Colors.neutral.white, borderBottomWidth: 1, borderBottomColor: Colors.neutral.borderLight, paddingTop: 16 },
  searchInputWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.neutral.surface, borderRadius: radius.md, paddingHorizontal: 12, height: 44 },
  searchInput: { flex: 1, fontSize: 15, color: Colors.neutral.text, fontFamily: 'System', outlineStyle: 'none' as any },
  iconBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: Colors.primary.bg, alignItems: 'center', justifyContent: 'center', position: 'relative' as any },
  iconBtnActive: { backgroundColor: Colors.primary.main },
  filterBadge: { position: 'absolute', top: -4, right: -4, backgroundColor: Colors.error.main, borderRadius: 10, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  filterBadgeText: { color: Colors.neutral.white, fontSize: 10, fontWeight: '800', fontFamily: 'System' },
  searchDropdown: { position: 'absolute', top: 72, right: 12, left: 12, backgroundColor: Colors.neutral.white, borderRadius: radius.md, elevation: 5, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, zIndex: 1000 },
  searchItem: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderBottomWidth: 1, borderBottomColor: Colors.neutral.borderLight },
  searchItemText: { flex: 1, fontSize: 13, color: Colors.neutral.text, fontFamily: 'System' },
  filtersPanel: { backgroundColor: Colors.neutral.white, borderBottomWidth: 1, borderBottomColor: Colors.neutral.borderLight, padding: 12, maxHeight: 340 },
  filtersHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  filtersTitle: { fontSize: 16, fontWeight: '700', color: Colors.neutral.text, fontFamily: 'System' },
  clearText: { fontSize: 13, color: Colors.primary.main, fontWeight: '600', fontFamily: 'System' },
  filterLabel: { fontSize: 12, fontWeight: '600', color: Colors.neutral.textMuted, marginTop: 8, marginBottom: 4, fontFamily: 'System' },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.full, backgroundColor: Colors.neutral.surface, borderWidth: 1, borderColor: Colors.neutral.border },
  chipActive: { backgroundColor: Colors.primary.main, borderColor: Colors.primary.main },
  chipText: { fontSize: 12, color: Colors.neutral.text, fontFamily: 'System' },
  chipTextActive: { color: Colors.neutral.white, fontWeight: '600' },
  priceRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
  priceInputWrap: { flex: 1 },
  priceInput: { backgroundColor: Colors.neutral.surface, borderRadius: radius.sm, paddingHorizontal: 10, height: 38, fontSize: 14, color: Colors.neutral.text, fontFamily: 'System', borderWidth: 1, borderColor: Colors.neutral.border, outlineStyle: 'none' as any },
  mapWrap: { flex: 1, position: 'relative' as any },
  mapOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(250,250,250,0.9)', alignItems: 'center', justifyContent: 'center', zIndex: 500 },
  retryBtn: { backgroundColor: Colors.primary.main, paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.md, marginTop: 12 },
  retryText: { color: Colors.neutral.white, fontWeight: '700', fontFamily: 'System' },
  listToggleBtn: { position: 'absolute', bottom: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.neutral.white, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.full, elevation: 3, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, zIndex: 600 },
  listToggleText: { fontSize: 13, fontWeight: '600', color: Colors.primary.main, fontFamily: 'System' },
  countBadge: { position: 'absolute', top: 12, right: 12, backgroundColor: 'rgba(255,255,255,0.95)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.full, elevation: 2, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 4, zIndex: 600 },
  countBadgeText: { fontSize: 13, fontWeight: '700', color: Colors.primary.main, fontFamily: 'System' },
  listPanel: { height: '38%', backgroundColor: Colors.neutral.white, borderTopWidth: 1, borderTopColor: Colors.neutral.borderLight },
  landItem: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderBottomWidth: 1, borderBottomColor: Colors.neutral.borderLight },
  landItemSelected: { backgroundColor: Colors.primary.bg },
  landImage: { width: 64, height: 64, borderRadius: radius.md },
  landInfo: { flex: 1, gap: 2 },
  landAdNum: { fontSize: 10, color: Colors.neutral.textMuted, fontWeight: '700', fontFamily: 'System' },
  landName: { fontSize: 15, fontWeight: '700', color: Colors.neutral.text, fontFamily: 'System' },
  landLocation: { fontSize: 12, color: Colors.neutral.textMuted, fontFamily: 'System' },
  landTags: { flexDirection: 'row', gap: 6, marginTop: 2 },
  landTag: { backgroundColor: Colors.neutral.surface, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm },
  landTagText: { fontSize: 10, color: Colors.neutral.text, fontFamily: 'System' },
  landTagOffer: { backgroundColor: Colors.primary.bg },
  landTagTextOffer: { fontSize: 10, color: Colors.primary.main, fontWeight: '600', fontFamily: 'System' },
  landPrice: { fontSize: 12, color: Colors.primary.main, fontWeight: '600', fontFamily: 'System', marginTop: 2 },
  detailsBtn: { backgroundColor: Colors.primary.main, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm },
  detailsBtnText: { color: Colors.neutral.white, fontSize: 12, fontWeight: '700', fontFamily: 'System' },
});
