'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import Link from 'next/link';

declare global {
  interface Window {
    kakao: any;
  }
}

interface ParkingLot {
  id: string;
  name: string;
  type: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
  distance: number;    // 미터
  isFree: boolean;
  freeLabel: string;   // '무료' | '유료' | ''
  baseTime: number;    // 기본주차 시간(분)
  baseFee: number;     // 기본주차 요금(원)
  addTime: number;     // 추가 단위시간(분)
  addFee: number;      // 추가 단위요금(원)
  weekdayStart: string;
  weekdayEnd: string;
  saturdayStart: string;
  saturdayEnd: string;
  holidayStart: string;
  holidayEnd: string;
  managingOrg: string;
  capacity: number;
}

type Radius = 500 | 1000 | 2000;

function formatDistance(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${m}m`;
}

function formatFee(lot: ParkingLot): string {
  if (lot.isFree) return '무료';
  if (lot.baseFee === 0) return '정보 없음';
  return `${lot.baseTime}분 ${lot.baseFee.toLocaleString()}원`;
}

function buildDetailHref(lot: ParkingLot): string {
  return (
    `/parking/${encodeURIComponent(lot.id)}` +
    `?name=${encodeURIComponent(lot.name)}` +
    `&address=${encodeURIComponent(lot.address)}` +
    `&phone=${encodeURIComponent(lot.phone)}` +
    `&lat=${lot.lat}&lng=${lot.lng}` +
    `&isFree=${lot.isFree}` +
    `&baseTime=${lot.baseTime}&baseFee=${lot.baseFee}` +
    `&addTime=${lot.addTime}&addFee=${lot.addFee}` +
    `&weekdayStart=${lot.weekdayStart}&weekdayEnd=${lot.weekdayEnd}` +
    `&satStart=${lot.saturdayStart}&satEnd=${lot.saturdayEnd}` +
    `&holStart=${lot.holidayStart}&holEnd=${lot.holidayEnd}` +
    `&managingOrg=${encodeURIComponent(lot.managingOrg)}` +
    `&capacity=${lot.capacity}`
  );
}

function LoadingSkeleton() {
  return (
    <div className="divide-y divide-gray-100 animate-pulse">
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex justify-between items-start px-4 py-3">
          <div className="flex-1 pr-3 space-y-2">
            <div className="h-3.5 bg-gray-200 rounded w-2/3" />
            <div className="h-2.5 bg-gray-100 rounded w-full" />
            <div className="h-2.5 bg-gray-100 rounded w-1/3" />
          </div>
          <div className="space-y-2 items-end flex flex-col">
            <div className="h-2.5 bg-gray-100 rounded w-10" />
            <div className="h-2.5 bg-gray-100 rounded w-12" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function KakaoMap() {
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<Map<string, { marker: any; infowindow: any }>>(new Map());
  const userMarkerRef = useRef<any>(null);

  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [parkingLots, setParkingLots] = useState<ParkingLot[]>([]);
  const [displayedLots, setDisplayedLots] = useState<ParkingLot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterFreeOnly, setFilterFreeOnly] = useState(false);
  const [sortByPrice, setSortByPrice] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [radius, setRadius] = useState<Radius>(1000);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [mapMoved, setMapMoved] = useState(false);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number } | null>(null);

  // localStorage에서 즐겨찾기 복원
  useEffect(() => {
    try {
      const saved = localStorage.getItem('parking-favorites');
      if (saved) setFavorites(new Set(JSON.parse(saved)));
    } catch {}
  }, []);

  const toggleFavorite = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem('parking-favorites', JSON.stringify([...next]));
      } catch {}
      return next;
    });
  }, []);

  // ─── 1단계: 현재 위치 ────────────────────────────────────────────────────
  useEffect(() => {
    if (!navigator.geolocation) {
      setUserLocation({ lat: 37.5665, lng: 126.978 });
      setNotice('위치 서비스를 지원하지 않아 서울시청으로 설정합니다.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {
        setUserLocation({ lat: 37.5665, lng: 126.978 });
        setNotice('위치 권한이 거부되어 서울시청으로 설정합니다.');
      }
    );
  }, []);

  // ─── 2단계: 공공데이터포털 주차장 fetch ──────────────────────────────────
  const fetchParking = useCallback(async (lat: number, lng: number, r?: Radius) => {
    setIsLoading(true);
    setMapMoved(false);
    const fetchRadius = r ?? radius;
    try {
      const res = await fetch(`/api/parking?lat=${lat}&lng=${lng}&radius=${fetchRadius}`);
      const data = await res.json();
      if (data.parkingLots) {
        setParkingLots(data.parkingLots);
      } else {
        setNotice(data.error ?? '주차장 데이터를 불러오는데 실패했습니다.');
      }
    } catch {
      setNotice('주차장 데이터를 불러오는데 실패했습니다.');
    } finally {
      setIsLoading(false);
    }
  }, [radius]);

  // ─── 1단계: 지도 초기화 + 내 위치 마커 ───────────────────────────────────
  useEffect(() => {
    if (!userLocation) return;

    const tryInit = () => {
      if (!window.kakao?.maps || !mapDivRef.current) return false;

      window.kakao.maps.load(() => {
        if (!mapDivRef.current) return;
        const center = new window.kakao.maps.LatLng(userLocation.lat, userLocation.lng);
        const map = new window.kakao.maps.Map(mapDivRef.current, { center, level: 4 });
        mapRef.current = map;

        // 빨간 원형 SVG 마커 (내 위치)
        const svgSrc =
          'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
              '<circle cx="16" cy="16" r="13" fill="#EF4444" stroke="white" stroke-width="3"/>' +
              '<circle cx="16" cy="16" r="5" fill="white"/>' +
            '</svg>'
          );

        const userMarker = new window.kakao.maps.Marker({
          position: center,
          image: new window.kakao.maps.MarkerImage(
            svgSrc,
            new window.kakao.maps.Size(32, 32),
            { offset: new window.kakao.maps.Point(16, 16) }
          ),
          map,
          zIndex: 10,
        });
        userMarkerRef.current = userMarker;

        const myInfoWindow = new window.kakao.maps.InfoWindow({
          content: '<div style="padding:5px 10px;font-size:12px;font-weight:700;color:#EF4444;">내 위치</div>',
        });
        myInfoWindow.open(map, userMarker);

        // 지도 드래그/줌 끝나면 "이 지역 재검색" 버튼 표시
        window.kakao.maps.event.addListener(map, 'dragend', () => {
          const c = map.getCenter();
          setMapCenter({ lat: c.getLat(), lng: c.getLng() });
          setMapMoved(true);
        });
        window.kakao.maps.event.addListener(map, 'zoom_changed', () => {
          const c = map.getCenter();
          setMapCenter({ lat: c.getLat(), lng: c.getLng() });
          setMapMoved(true);
        });

        fetchParking(userLocation.lat, userLocation.lng);
      });

      return true;
    };

    if (tryInit()) return;
    const timer = setInterval(() => { if (tryInit()) clearInterval(timer); }, 100);
    return () => clearInterval(timer);
  }, [userLocation, fetchParking]);

  // 반경 변경 시 재검색
  useEffect(() => {
    if (!mapRef.current || !userLocation) return;
    const c = mapRef.current.getCenter();
    fetchParking(c.getLat(), c.getLng(), radius);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radius]);

  // ─── 4단계: 필터 / 정렬 ─────────────────────────────────────────────────
  useEffect(() => {
    let lots = [...parkingLots];
    if (filterFreeOnly) lots = lots.filter((l) => l.isFree);
    if (sortByPrice) lots.sort((a, b) => a.baseFee - b.baseFee);
    setDisplayedLots(lots);
  }, [parkingLots, filterFreeOnly, sortByPrice]);

  // ─── 2단계: 마커 갱신 ────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapRef.current || !window.kakao?.maps) return;

    markersRef.current.forEach(({ marker }) => marker.setMap(null));
    markersRef.current.clear();

    displayedLots.forEach((lot) => {
      const position = new window.kakao.maps.LatLng(lot.lat, lot.lng);
      const marker = new window.kakao.maps.Marker({ position, map: mapRef.current });

      const detailHref = buildDetailHref(lot);

      const feeHtml = lot.isFree
        ? '<span style="color:#16A34A;font-weight:700;">무료</span>'
        : lot.baseFee > 0
          ? `<span style="color:#4B5563;">${lot.baseTime}분 ${lot.baseFee.toLocaleString()}원</span>`
          : '<span style="color:#9CA3AF;">요금 정보 없음</span>';

      const content =
        '<div style="padding:10px 12px 20px;min-width:170px;font-family:sans-serif;line-height:1.5;">' +
          `<strong style="font-size:13px;color:#111827;">${lot.name}</strong>` +
          `<p style="margin:3px 0 0;font-size:11px;color:#6B7280;">${lot.address}</p>` +
          `<p style="margin:3px 0 0;font-size:11px;">요금: ${feeHtml}</p>` +
          `<p style="margin:2px 0 0;font-size:11px;color:#9CA3AF;">${formatDistance(lot.distance)}</p>` +
          `<a href="${detailHref}" style="display:inline-block;margin-top:12px;font-size:11px;color:#3B82F6;text-decoration:none;">상세보기 →</a>` +
        '</div>';

      const infowindow = new window.kakao.maps.InfoWindow({ content, removable: true });

      window.kakao.maps.event.addListener(marker, 'click', () => {
        markersRef.current.forEach(({ infowindow: iw }) => iw.close());
        infowindow.open(mapRef.current, marker);
        setSelectedId(lot.id);
      });

      markersRef.current.set(lot.id, { marker, infowindow });
    });
  }, [displayedLots]);

  // ─── 4단계: 장소 검색 (카카오 services) ─────────────────────────────────
  const handleSearch = useCallback(
    (e: { preventDefault(): void }) => {
      e.preventDefault();
      if (!searchQuery.trim() || !mapRef.current || !window.kakao?.maps) return;

      const places = new window.kakao.maps.services.Places();
      places.keywordSearch(searchQuery, (result: any[], status: string) => {
        if (status === window.kakao.maps.services.Status.OK && result[0]) {
          const lat = parseFloat(result[0].y);
          const lng = parseFloat(result[0].x);
          mapRef.current.panTo(new window.kakao.maps.LatLng(lat, lng));
          fetchParking(lat, lng);
        } else {
          setNotice('검색 결과가 없습니다.');
        }
      });
    },
    [searchQuery, fetchParking]
  );

  // ─── 내 위치로 돌아가기 ──────────────────────────────────────────────────
  const handleGoToMyLocation = useCallback(() => {
    if (!mapRef.current || !userLocation) return;
    mapRef.current.panTo(new window.kakao.maps.LatLng(userLocation.lat, userLocation.lng));
    fetchParking(userLocation.lat, userLocation.lng);
  }, [userLocation, fetchParking]);

  // ─── 이 지역 재검색 ──────────────────────────────────────────────────────
  const handleReSearch = useCallback(() => {
    if (!mapCenter) return;
    fetchParking(mapCenter.lat, mapCenter.lng);
  }, [mapCenter, fetchParking]);

  // ─── 3단계: 목록 클릭 → panTo ────────────────────────────────────────────
  const handleLotClick = useCallback((lot: ParkingLot) => {
    if (!mapRef.current) return;
    mapRef.current.panTo(new window.kakao.maps.LatLng(lot.lat, lot.lng));
    setSelectedId(lot.id);
    const entry = markersRef.current.get(lot.id);
    if (entry) {
      markersRef.current.forEach(({ infowindow: iw }) => iw.close());
      entry.infowindow.open(mapRef.current, entry.marker);
    }
    setIsExpanded(false);
  }, []);

  // ─── 렌더링 ──────────────────────────────────────────────────────────────
  return (
    <div className="relative w-screen h-screen overflow-hidden">
      {/* 지도 */}
      <div ref={mapDivRef} className="w-full h-full" />

      {/* 검색바 */}
      <div className="absolute top-3 left-3 right-3 z-10">
        <form onSubmit={handleSearch}>
          <div className="flex gap-2 bg-white rounded-2xl px-3 py-2 shadow-lg">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="장소를 검색하세요"
              className="flex-1 border-none outline-none text-sm text-gray-700 placeholder-gray-400"
            />
            <button
              type="submit"
              className="bg-blue-500 text-white text-xs font-semibold px-3 py-1.5 rounded-xl"
            >
              검색
            </button>
          </div>
        </form>
      </div>

      {/* 이 지역 재검색 버튼 */}
      {mapMoved && (
        <div className="absolute top-16 left-0 right-0 z-10 flex justify-center">
          <button
            onClick={handleReSearch}
            className="bg-white text-gray-700 text-xs font-semibold px-4 py-2 rounded-full shadow-lg border border-gray-200 flex items-center gap-1.5"
          >
            <span>🔄</span> 이 지역 재검색
          </button>
        </div>
      )}

      {/* 알림 토스트 */}
      {notice && (
        <div
          className="absolute left-3 right-3 z-10 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-xs text-amber-800 flex justify-between items-center"
          style={{ top: mapMoved ? '5.5rem' : '4rem' }}
        >
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="ml-2 font-bold text-amber-500">✕</button>
        </div>
      )}

      {/* 내 위치로 버튼 (우하단 플로팅) */}
      <button
        onClick={handleGoToMyLocation}
        className="absolute right-4 z-10 bg-white rounded-full shadow-lg border border-gray-200 w-11 h-11 flex items-center justify-center text-lg"
        style={{ bottom: '120px' }}
        title="내 위치로 이동"
      >
        📍
      </button>

      {/* ─ 하단 바텀시트 ─ */}
      <div
        className="absolute bottom-0 left-0 right-0 z-10 bg-white flex flex-col"
        style={{
          borderRadius: '20px 20px 0 0',
          boxShadow: '0 -4px 20px rgba(0,0,0,0.12)',
          maxHeight: '70vh',
          transform: isExpanded ? 'translateY(0)' : 'translateY(calc(100% - 116px))',
          transition: 'transform 0.3s ease',
        }}
      >
        {/* 핸들 */}
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex flex-col items-center pt-3 pb-2 w-full bg-transparent border-none cursor-pointer"
        >
          <div className="w-10 h-1 bg-gray-300 rounded-full mb-2" />
          <span className="text-xs text-gray-500">
            {isLoading ? '주차장 검색 중...' : `주변 주차장 ${displayedLots.length}개`}
          </span>
        </button>

        {/* 필터 + 반경 선택 */}
        <div className="flex gap-2 px-4 pb-3 flex-shrink-0 flex-wrap">
          {/* 반경 선택 */}
          {([500, 1000, 2000] as Radius[]).map((r) => (
            <button
              key={r}
              onClick={() => setRadius(r)}
              className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
              style={{
                border: `1.5px solid ${radius === r ? '#8B5CF6' : '#E5E7EB'}`,
                background: radius === r ? '#F5F3FF' : 'white',
                color: radius === r ? '#7C3AED' : '#6B7280',
              }}
            >
              {r >= 1000 ? `${r / 1000}km` : `${r}m`}
            </button>
          ))}

          <div className="w-px bg-gray-200 self-stretch mx-0.5" />

          {/* 무료 필터 */}
          <button
            onClick={() => setFilterFreeOnly(!filterFreeOnly)}
            className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
            style={{
              border: `1.5px solid ${filterFreeOnly ? '#3B82F6' : '#E5E7EB'}`,
              background: filterFreeOnly ? '#EFF6FF' : 'white',
              color: filterFreeOnly ? '#3B82F6' : '#6B7280',
            }}
          >
            무료만
          </button>

          {/* 최저가순 */}
          <button
            onClick={() => setSortByPrice(!sortByPrice)}
            className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
            style={{
              border: `1.5px solid ${sortByPrice ? '#3B82F6' : '#E5E7EB'}`,
              background: sortByPrice ? '#EFF6FF' : 'white',
              color: sortByPrice ? '#3B82F6' : '#6B7280',
            }}
          >
            최저가순
          </button>

          {/* 즐겨찾기만 */}
          {favorites.size > 0 && (
            <button
              onClick={() => {
                setParkingLots((prev) =>
                  [...prev].sort((a, b) =>
                    favorites.has(b.id) ? 1 : favorites.has(a.id) ? -1 : 0
                  )
                );
              }}
              className="px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
              style={{
                border: '1.5px solid #F59E0B',
                background: '#FFFBEB',
                color: '#D97706',
              }}
            >
              ★ 즐겨찾기
            </button>
          )}
        </div>

        {/* 목록 */}
        <div className="overflow-y-auto flex-1">
          {isLoading ? (
            <LoadingSkeleton />
          ) : (
            <>
              {displayedLots.map((lot) => (
                <div
                  key={lot.id}
                  onClick={() => handleLotClick(lot)}
                  className="flex justify-between items-start px-4 py-3 border-t border-gray-100 cursor-pointer hover:bg-gray-50"
                  style={{ background: selectedId === lot.id ? '#EFF6FF' : undefined }}
                >
                  <div className="flex-1 min-w-0 pr-3">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-semibold text-gray-900 truncate">{lot.name}</p>
                      {lot.isFree && (
                        <span className="text-xs bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full flex-shrink-0">
                          무료
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{lot.address}</p>
                    <p className="text-xs text-blue-600 mt-0.5 font-medium">{formatFee(lot)}</p>
                  </div>
                  <div className="flex flex-col items-end flex-shrink-0 gap-1">
                    <span className="text-xs text-gray-400">{formatDistance(lot.distance)}</span>
                    <div className="flex items-center gap-2">
                      {/* 즐겨찾기 버튼 */}
                      <button
                        onClick={(e) => toggleFavorite(lot.id, e)}
                        className="text-base leading-none"
                        title={favorites.has(lot.id) ? '즐겨찾기 해제' : '즐겨찾기 추가'}
                      >
                        {favorites.has(lot.id) ? '★' : '☆'}
                      </button>
                      <Link
                        href={buildDetailHref(lot)}
                        className="text-xs text-blue-500 hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        상세보기
                      </Link>
                    </div>
                  </div>
                </div>
              ))}

              {displayedLots.length === 0 && (
                <p className="text-center text-gray-400 text-sm py-8">주변에 주차장이 없습니다.</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
