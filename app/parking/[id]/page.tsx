import Link from 'next/link';
import CopyButton from '@/components/CopyButton';

function formatTime(t: string): string {
  if (!t || t.length < 3) return '-';
  const padded = t.padStart(4, '0');
  return `${padded.slice(0, 2)}:${padded.slice(2)}`;
}

export default async function ParkingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await params;
  const sp = await searchParams;

  const str = (key: string) => (sp[key] as string) ?? '';
  const num = (key: string) => parseInt(str(key)) || 0;
  const bool = (key: string) => str(key) === 'true';

  const name = str('name') || '주차장';
  const address = str('address');
  const phone = str('phone');
  const lat = str('lat');
  const lng = str('lng');
  const isFree = bool('isFree');
  const baseTime = num('baseTime');
  const baseFee = num('baseFee');
  const addTime = num('addTime');
  const addFee = num('addFee');
  const weekdayStart = str('weekdayStart');
  const weekdayEnd = str('weekdayEnd');
  const satStart = str('satStart');
  const satEnd = str('satEnd');
  const holStart = str('holStart');
  const holEnd = str('holEnd');
  const managingOrg = str('managingOrg');
  const capacity = num('capacity');

  // 길찾기 URL
  const kakaoAppUrl = `kakaomap://route?ep=${lat},${lng}&by=CAR`;
  const kakaoWebUrl = `https://map.kakao.com/link/to/${encodeURIComponent(name)},${lat},${lng}`;

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      {/* 헤더 */}
      <div className="bg-white border-b border-gray-200 px-4 py-4 flex items-center gap-3 sticky top-0 z-10">
        <Link href="/" className="text-gray-500 text-xl leading-none">←</Link>
        <h1 className="text-base font-bold text-gray-900 truncate">{name}</h1>
      </div>

      {/* 요금 요약 배지 */}
      <div className="mx-4 mt-4 bg-white rounded-2xl shadow-sm px-5 py-4 flex items-center justify-between">
        <div>
          <p className="text-xs text-gray-400 mb-1">주차 요금</p>
          {isFree ? (
            <p className="text-2xl font-bold text-green-600">무료</p>
          ) : baseFee > 0 ? (
            <div>
              <p className="text-lg font-bold text-gray-900">
                {baseTime}분 {baseFee.toLocaleString()}원
              </p>
              {addFee > 0 && (
                <p className="text-xs text-gray-500 mt-0.5">
                  이후 {addTime}분마다 {addFee.toLocaleString()}원
                </p>
              )}
            </div>
          ) : (
            <p className="text-base text-gray-400">요금 정보 없음</p>
          )}
        </div>
        {capacity > 0 && (
          <div className="text-right">
            <p className="text-xs text-gray-400 mb-1">총 주차면</p>
            <p className="text-xl font-bold text-blue-600">{capacity.toLocaleString()}</p>
          </div>
        )}
      </div>

      {/* 상세 정보 */}
      <div className="mx-4 mt-3 bg-white rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 space-y-4">

          {/* 주소 */}
          <InfoRow icon="📍" label="주소">
            <div className="flex items-center gap-2">
              <span className="flex-1">{address || '정보 없음'}</span>
              {address && <CopyButton text={address} />}
            </div>
          </InfoRow>

          {/* 전화번호 */}
          <InfoRow icon="📞" label="전화번호">
            {phone ? (
              <a href={`tel:${phone}`} className="text-blue-500 hover:underline">{phone}</a>
            ) : '정보 없음'}
          </InfoRow>

          {/* 관리기관 */}
          {managingOrg && (
            <InfoRow icon="🏢" label="관리기관">{managingOrg}</InfoRow>
          )}

          {/* 운영시간 */}
          <InfoRow icon="🕐" label="운영시간">
            <div className="space-y-1">
              {weekdayStart && weekdayEnd && (
                <p>평일 {formatTime(weekdayStart)} ~ {formatTime(weekdayEnd)}</p>
              )}
              {satStart && satEnd && (
                <p>토요일 {formatTime(satStart)} ~ {formatTime(satEnd)}</p>
              )}
              {holStart && holEnd && (
                <p>공휴일 {formatTime(holStart)} ~ {formatTime(holEnd)}</p>
              )}
              {!weekdayStart && !satStart && !holStart && (
                <p className="text-gray-400">정보 없음</p>
              )}
            </div>
          </InfoRow>

        </div>

        <div className="border-t border-gray-100 px-5 py-2.5">
          <p className="text-xs text-gray-400">데이터 출처: 공공데이터포털 전국주차장정보표준데이터</p>
        </div>
      </div>

      {/* 길찾기 버튼 고정 (5단계) */}
      <div className="fixed bottom-0 left-0 right-0 px-4 pb-6 pt-3 bg-gradient-to-t from-gray-50 via-gray-50/95">
        <a
          href={kakaoAppUrl}
          className="block w-full text-center bg-yellow-400 hover:bg-yellow-500 text-gray-900 font-bold text-sm py-4 rounded-2xl shadow-md transition-colors"
        >
          🗺️ 카카오맵으로 길찾기
        </a>
        <a
          href={kakaoWebUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block w-full text-center mt-2 text-sm text-gray-500 py-1.5"
        >
          앱이 없으신가요? 웹에서 열기
        </a>
      </div>
    </div>
  );
}

function InfoRow({
  icon,
  label,
  children,
}: {
  icon: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-lg mt-0.5 flex-shrink-0">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-400 font-medium mb-0.5">{label}</p>
        <div className="text-sm text-gray-800">{children}</div>
      </div>
    </div>
  );
}
