#!/usr/bin/env node
/**
 * 공공데이터 전국주차장정보를 받아 data/parking.json으로 저장합니다.
 * 실행: node scripts/fetch-parking-data.mjs
 * (PARK_API_KEY 환경변수 필요 — .env.local 값 사용 시 dotenv 없이 직접 export)
 */

import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import https from 'https';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENDPOINT = 'https://api.data.go.kr/openapi/tn_pubr_prkplce_info_api';
const PER_PAGE = 1000;
const BATCH = 3;

// PARK_API_KEY가 없으면 .env.local에서 읽기
let apiKey = process.env.PARK_API_KEY;
if (!apiKey) {
  try {
    const { readFileSync } = await import('fs');
    const envText = readFileSync(join(ROOT, '.env.local'), 'utf-8');
    const match = envText.match(/^PARK_API_KEY=(.+)$/m);
    if (match) apiKey = match[1].trim();
  } catch {}
}
if (!apiKey) {
  console.error('PARK_API_KEY를 찾을 수 없습니다. .env.local에 설정되어 있는지 확인하세요.');
  process.exit(1);
}

// Node.js https 모듈로 요청 (Node.js 24 fetch의 TLS 호환성 문제 우회)
function httpsGet(url, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { Connection: 'close' } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf-8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`타임아웃: ${timeoutMs / 1000}초 내 응답 없음`));
    });
  });
}

async function fetchPage(page, retries = 3) {
  const url = `${ENDPOINT}?serviceKey=${apiKey}&pageNo=${page}&numOfRows=${PER_PAGE}&type=json`;
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const { status, text } = await httpsGet(url);
      if (status !== 200) throw new Error(`API ${status}: ${text.slice(0, 300)}`);

      const sanitized = text.replace(/[\x00-\x1F\x7F]/g, '');
      let data;
      try {
        data = JSON.parse(sanitized);
      } catch {
        console.warn(`  페이지 ${page} JSON 파싱 실패, 건너뜀`);
        return { items: [], totalCount: 0 };
      }

      const body = data.response?.body;
      const rawItem = body?.items?.item;
      const raw = rawItem ?? body?.items ?? [];
      return {
        items: Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [],
        totalCount: parseInt(body?.totalCount ?? '0'),
      };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err ?? '알 수 없는 오류'));
      if (attempt < retries) {
        process.stdout.write(`  페이지 ${page} 실패(${attempt}회), 재시도...\n`);
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
  throw lastErr;
}

function mapItem(item) {
  const lat = parseFloat(item.latitude);
  const lng = parseFloat(item.longitude);
  if (isNaN(lat) || isNaN(lng)) return null;
  return {
    id: item.prkplceNo ?? '',
    name: item.prkplceNm ?? '',
    type: item.prkplceSe ?? '',
    address: item.rdnmadr || item.lnmadr || '',
    phone: item.phoneNumber ?? '',
    lat,
    lng,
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
}

console.log('주차장 데이터 다운로드 시작...');

const { items: firstItems, totalCount } = await fetchPage(1);
const totalPages = Math.ceil(totalCount / PER_PAGE);
console.log(`전체 ${totalCount}건, ${totalPages}페이지`);

const allRaw = [...firstItems];
for (let i = 2; i <= totalPages; i++) {
  process.stdout.write(`  페이지 ${i} / ${totalPages} 로드 중...\r`);
  const result = await fetchPage(i);
  allRaw.push(...result.items);
}
console.log('');

const seen = new Set();
const parkingData = allRaw
  .map(mapItem)
  .filter((item) => {
    if (!item) return false;
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

console.log(`유효한 주차장: ${parkingData.length}건`);

mkdirSync(join(ROOT, 'data'), { recursive: true });
writeFileSync(join(ROOT, 'data', 'parking.json'), JSON.stringify(parkingData), 'utf-8');
console.log('data/parking.json 저장 완료');
