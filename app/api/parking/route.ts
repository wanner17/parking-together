import { NextRequest, NextResponse } from 'next/server';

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

const ENDPOINT = 'https://api.data.go.kr/openapi/tn_pubr_prkplce_info_api';
const PER_PAGE = 1000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24시간

// 모듈 수준 캐시 (서버 프로세스 재시작 전까지 유지)
let parkingCache: any[] = [];
let cacheBuiltAt = 0;
let cachePromise: Promise<void> | null = null;

async function fetchPage(apiKey: string, page: number) {
  const url = `${ENDPOINT}?serviceKey=${apiKey}&pageNo=${page}&numOfRows=${PER_PAGE}&type=json`;
  console.log(`[parking-cache] fetchPage ${page}:`, url.slice(0, 80) + '...');
  const res = await fetch(url, { cache: 'no-store' });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`공공데이터 API ${res.status}: ${text.slice(0, 200)}`);
  }
  // 일부 레코드 문자열 필드에 JSON 비허용 제어문자(\x00-\x1F, \x7F)가 포함됨
  // 미니파이드 JSON이므로 전체 제거해도 구조에 영향 없음
  const sanitized = text.replace(/[\x00-\x1F\x7F]/g, '');
  let data: any;
  try {
    data = JSON.parse(sanitized);
  } catch (parseErr) {
    console.warn(`[parking-cache] page ${page} JSON parse failed, skipping:`, parseErr);
    return { items: [], totalCount: 0 };
  }
  console.log(`[parking-cache] page ${page} resultCode:`, data.response?.header?.resultCode, 'body keys:', Object.keys(data.response?.body ?? {}));
  const body = data.response?.body;
  const rawItem = body?.items?.item;
  console.log(`[parking-cache] page ${page} items.item type:`, typeof rawItem, Array.isArray(rawItem) ? `array[${rawItem.length}]` : String(rawItem)?.slice(0, 80));
  const raw = rawItem ?? body?.items ?? [];
  return {
    items: Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? [raw] : []),
    totalCount: parseInt(body?.totalCount ?? '0'),
  };
}

async function buildCache(apiKey: string): Promise<void> {
  const { items: firstItems, totalCount } = await fetchPage(apiKey, 1);
  const totalPages = Math.ceil(totalCount / PER_PAGE);
  console.log(`[parking-cache] 전체 ${totalCount}건, ${totalPages}페이지 로드 시작`);

  const allItems = [...firstItems];

  // 나머지 페이지를 배치 3개씩 병렬 요청 (과도한 동시 연결로 인한 ECONNRESET 방지)
  const BATCH = 3;
  for (let i = 2; i <= totalPages; i += BATCH) {
    const pages = Array.from({ length: Math.min(BATCH, totalPages - i + 1) }, (_, j) => i + j);
    const results = await Promise.all(pages.map((p) => fetchPage(apiKey, p)));
    for (const r of results) allItems.push(...r.items);
  }

  parkingCache = allItems;
  cacheBuiltAt = Date.now();
  console.log(`[parking-cache] 캐시 완료: ${allItems.length}건`);
}

async function ensureCache(apiKey: string): Promise<void> {
  if (parkingCache.length > 0 && Date.now() - cacheBuiltAt < CACHE_TTL_MS) return;

  // 동시 요청이 와도 빌드는 한 번만
  if (!cachePromise) {
    cachePromise = buildCache(apiKey).finally(() => {
      cachePromise = null;
    });
  }
  await cachePromise;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const lat = parseFloat(searchParams.get('lat') ?? '');
  const lng = parseFloat(searchParams.get('lng') ?? '');
  const radiusM = parseInt(searchParams.get('radius') ?? '1000');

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

  try {
    await ensureCache(apiKey);
  } catch (e) {
    console.error('[parking-cache] 빌드 실패:', e);
    return NextResponse.json({ error: '주차장 데이터 로드 실패', detail: String(e) }, { status: 502 });
  }

  // 공공데이터에 prkplceNo 중복 레코드가 존재하므로 사전 제거
  const seen = new Set<string>();
  const dedupedCache = parkingCache.filter((item) => {
    if (seen.has(item.prkplceNo)) return false;
    seen.add(item.prkplceNo);
    return true;
  });

  const parkingLots = dedupedCache
    .map((item) => {
      const itemLat = parseFloat(item.latitude);
      const itemLng = parseFloat(item.longitude);
      if (isNaN(itemLat) || isNaN(itemLng)) return null;
      const distance = haversineMeters(lat, lng, itemLat, itemLng);
      if (distance > radiusM) return null;
      return {
        id: item.prkplceNo ?? '',
        name: item.prkplceNm ?? '',
        type: item.prkplceSe ?? '',
        address: item.rdnmadr || item.lnmadr || '',
        phone: item.phoneNumber ?? '',
        lat: itemLat,
        lng: itemLng,
        distance: Math.round(distance),
        isFree: item.parkingchrgeInfo === '무료',
        freeLabel: item.parkingchrgeInfo ?? '',
        baseTime: parseInt(item.basicTime ?? '0') || 0,
        baseFee: parseInt(item.basicCharge ?? '0') || 0,
        addTime: parseInt(item.addUnitTime ?? '0') || 0,
        addFee: parseInt(item.addUnitCharge ?? '0') || 0,
        weekdayStart: item.weekdayOperOpenHhmm ?? '',
        weekdayEnd: item.weekdayOperColseHhmm ?? '',
        saturdayStart: item.satOperOperOpenHhmm ?? '',
        saturdayEnd: item.satOperCloseHhmm ?? '',
        holidayStart: item.holidayOperOpenHhmm ?? '',
        holidayEnd: item.holidayCloseOpenHhmm ?? '',
        managingOrg: item.institutionNm ?? '',
        capacity: parseInt(item.prkcmprt ?? '0') || 0,
      };
    })
    .filter((lot): lot is NonNullable<typeof lot> => lot !== null)
    .sort((a, b) => a.distance - b.distance);

  return NextResponse.json({ parkingLots, total: parkingLots.length });
}
