import { NextRequest, NextResponse } from 'next/server';
import { readFileSync } from 'fs';
import { join } from 'path';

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

// 모듈 로드 시 파일에서 한 번만 읽음 (Vercel 인스턴스 재시작 시에도 빠름)
let parkingData: any[] = [];
try {
  const raw = readFileSync(join(process.cwd(), 'data', 'parking.json'), 'utf-8');
  parkingData = JSON.parse(raw);
} catch {
  console.error('[parking] data/parking.json 파일이 없습니다. scripts/fetch-parking-data.mjs를 먼저 실행하세요.');
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const lat = parseFloat(searchParams.get('lat') ?? '');
  const lng = parseFloat(searchParams.get('lng') ?? '');
  const radiusM = parseInt(searchParams.get('radius') ?? '1000');

  if (isNaN(lat) || isNaN(lng)) {
    return NextResponse.json({ error: 'lat, lng 파라미터가 필요합니다.' }, { status: 400 });
  }

  if (parkingData.length === 0) {
    return NextResponse.json(
      { error: '주차장 데이터가 없습니다. data/parking.json을 생성해 주세요.' },
      { status: 503 }
    );
  }

  const parkingLots = parkingData
    .map((item) => {
      const distance = haversineMeters(lat, lng, item.lat, item.lng);
      if (distance > radiusM) return null;
      return { ...item, distance: Math.round(distance) };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.distance - b.distance);

  return NextResponse.json({ parkingLots, total: parkingLots.length });
}
