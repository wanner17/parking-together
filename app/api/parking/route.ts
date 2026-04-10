import { NextRequest, NextResponse } from 'next/server';

/** 위도·경도 두 점 사이 거리 (미터, Haversine) */
function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const lat = parseFloat(searchParams.get('lat') ?? '');
  const lng = parseFloat(searchParams.get('lng') ?? '');
  const radiusM = parseInt(searchParams.get('radius') ?? '1000'); // 기본 1km

  if (isNaN(lat) || isNaN(lng)) {
    return NextResponse.json({ error: 'lat, lng 파라미터가 필요합니다.' }, { status: 400 });
  }

  const apiKey = process.env.PARK_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'PARK_API_KEY 환경변수가 설정되지 않았습니다.' },
      { status: 500 }
    );
  }

  // 위도 1° ≈ 111km, 경도 1° ≈ 88km(서울 기준) → bounding box 계산
  const latDelta = radiusM / 111000;
  const lngDelta = radiusM / 88000;

  // 공공데이터포털 service key는 이미 URL 인코딩된 값이므로
  // URLSearchParams를 통하면 이중 인코딩됨 → 쿼리스트링을 직접 조합
  const params = new URLSearchParams({
    page: '1',
    perPage: '50',
    [`cond[위도::GTE]`]: String(lat - latDelta),
    [`cond[위도::LTE]`]: String(lat + latDelta),
    [`cond[경도::GTE]`]: String(lng - lngDelta),
    [`cond[경도::LTE]`]: String(lng + lngDelta),
  });

  const endpoint =
    'https://api.odcloud.kr/api/15070282/v1/uddi:e64df9b9-9fc6-472d-b0c5-40ebb4aa1d95';
  // serviceKey만 raw로 붙여 이중 인코딩 방지
  const fetchUrl = `${endpoint}?serviceKey=${apiKey}&${params.toString()}`;

  const res = await fetch(fetchUrl, { next: { revalidate: 300 } }); // 5분 캐시
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return NextResponse.json(
      { error: '공공데이터포털 API 호출 실패', status: res.status, detail: body },
      { status: res.status }
    );
  }

  const raw = await res.json();
  const items: any[] = raw.data ?? [];

  // 거리 계산 후 반경 내 항목만 필터링, 가까운 순 정렬
  const parkingLots = items
    .map((item) => {
      const itemLat = parseFloat(item['위도']);
      const itemLng = parseFloat(item['경도']);
      const distance = haversineMeters(lat, lng, itemLat, itemLng);
      return {
        id: item['관리번호'] ?? '',
        name: item['주차장명'] ?? '',
        type: item['주차장유형구분코드명'] ?? '',
        address: item['소재지도로명주소'] || item['소재지지번주소'] || '',
        phone: item['전화번호'] ?? '',
        lat: itemLat,
        lng: itemLng,
        distance: Math.round(distance),
        isFree: item['유료무료구분코드명'] === '무료',
        freeLabel: item['유료무료구분코드명'] ?? '',
        baseTime: parseInt(item['기본주차시간'] ?? '0') || 0,    // 분
        baseFee: parseInt(item['기본주차요금'] ?? '0') || 0,     // 원
        addTime: parseInt(item['추가단위시간'] ?? '0') || 0,
        addFee: parseInt(item['추가단위요금'] ?? '0') || 0,
        weekdayStart: item['평일운영시작시각'] ?? '',
        weekdayEnd: item['평일운영종료시각'] ?? '',
        saturdayStart: item['토요일운영시작시각'] ?? '',
        saturdayEnd: item['토요일운영종료시각'] ?? '',
        holidayStart: item['공휴일운영시작시각'] ?? '',
        holidayEnd: item['공휴일운영종료시각'] ?? '',
        managingOrg: item['관리기관명'] ?? '',
        capacity: parseInt(item['총주차면'] ?? '0') || 0,
      };
    })
    .filter((lot) => !isNaN(lot.lat) && !isNaN(lot.lng) && lot.distance <= radiusM)
    .sort((a, b) => a.distance - b.distance);

  return NextResponse.json({ parkingLots, total: parkingLots.length });
}
