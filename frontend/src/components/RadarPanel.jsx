import { useState } from 'react';
import useAnimatedNumber from '../hooks/useAnimatedNumber';

// 近距離障礙物雷達圖（類似 Mission Planner 的 Proximity 視窗）。
// 以船為中心、船頭朝上（0°），角度順時針；紅色弧線 = 該方向有障礙物，離中心越遠代表越遠。
//
// 資料來源：後端轉發的 telemetry.proximity
//   { active: 有沒有最新資料, max: 感測器最大量程(m),
//     items: [{ a: 角度(0=船頭), w: 弧寬(度), d: 距離(m) }] }
const RADIUS_OPTIONS = [2.5, 5, 10, 15, 20, 30]; // 可切換的顯示半徑 (m)
const DEFAULT_RADIUS_INDEX = 1;                  // 預設 5 m
const RING_COUNT = 5;
const SIZE = 208;                                // 圖的邊長 (px)；viewBox 為 -104~104，所以 1 單位 = 1 px
const R = 84;                                    // 最外圈半徑 (SVG 單位)
const OBSTACLE_COLOR = '#ef4444';
const GRID_COLOR = 'rgba(103, 232, 249, 0.28)';
const LABEL_COLOR = '#67e8f9';

// 按鈕按下去縮小一點、放開後回彈（同 MapModule）
const PRESS = 'transition-[transform,background-color,color] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-90 active:duration-75 motion-reduce:transition-none motion-reduce:active:scale-100';

const formatSettled = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

// 數字改變時從舊值滾動到新值；滾動途中固定顯示 1 位小數，停下後用正常格式
function AnimatedNumber({ value }) {
  const shown = useAnimatedNumber(value);
  return <>{Math.abs(shown - value) < 1e-6 ? formatSettled(value) : shown.toFixed(1)}</>;
}

function polar(angleDeg, r) {
  const rad = (angleDeg * Math.PI) / 180;
  return [r * Math.sin(rad), -r * Math.cos(rad)];
}

function arcPath(angleDeg, widthDeg, r) {
  const [x1, y1] = polar(angleDeg - widthDeg / 2, r);
  const [x2, y2] = polar(angleDeg + widthDeg / 2, r);
  const large = widthDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

export default function RadarPanel({ proximity }) {
  const [radiusIndex, setRadiusIndex] = useState(DEFAULT_RADIUS_INDEX);
  const radiusM = RADIUS_OPTIONS[radiusIndex];
  const items = Array.isArray(proximity?.items) ? proximity.items : [];
  const active = Boolean(proximity?.active);

  const step = radiusM / RING_COUNT;

  return (
    <div className="w-[232px] bg-gray-950/55 backdrop-blur-sm border border-cyan-800/70 rounded-lg p-3 shadow-[0_0_15px_rgba(8,145,178,0.25)] [text-shadow:0_0_4px_#000]">
      <div className="flex items-center justify-between mb-2 border-b border-cyan-900 pb-1">
        <h2 className="text-sm text-cyan-500">PROXIMITY</h2>
        <div className="pointer-events-auto flex items-center gap-1 text-xs text-cyan-300">
          <button
            onClick={() => setRadiusIndex((i) => Math.max(0, i - 1))}
            disabled={radiusIndex === 0}
            className={`w-5 h-5 leading-none rounded border border-cyan-800 hover:bg-cyan-900/80 disabled:opacity-30 cursor-pointer ${PRESS}`}
            title="縮小顯示範圍"
          >−</button>
          <span className="w-10 text-center"><AnimatedNumber value={radiusM} />m</span>
          <button
            onClick={() => setRadiusIndex((i) => Math.min(RADIUS_OPTIONS.length - 1, i + 1))}
            disabled={radiusIndex === RADIUS_OPTIONS.length - 1}
            className={`w-5 h-5 leading-none rounded border border-cyan-800 hover:bg-cyan-900/80 disabled:opacity-30 cursor-pointer ${PRESS}`}
            title="放大顯示範圍"
          >+</button>
        </div>
      </div>

      <svg width={SIZE} height={SIZE} viewBox="-104 -104 208 208" className="block mx-auto">
        {/* 距離圈 */}
        {Array.from({ length: RING_COUNT }, (_, i) => (
          <circle key={i} cx="0" cy="0" r={(R * (i + 1)) / RING_COUNT} fill="none" stroke={GRID_COLOR} strokeWidth="0.8" />
        ))}
        {/* 每 45° 一條放射線 */}
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
          const [x, y] = polar(a, R);
          return <line key={a} x1="0" y1="0" x2={x} y2={y} stroke={GRID_COLOR} strokeWidth="0.8" />;
        })}
        {/* 距離標示：放在每個圓線正上方的正中間（壓在線上，黑色描邊讓字清楚） */}
        {Array.from({ length: RING_COUNT }, (_, i) => (
          <text
            key={i}
            x="0" y={-(R * (i + 1)) / RING_COUNT + 4}
            fontSize="11" fill={LABEL_COLOR} opacity="0.9" textAnchor="middle"
            stroke="#000" strokeWidth="2" paintOrder="stroke"
          >
            <AnimatedNumber value={step * (i + 1)} />
          </text>
        ))}
        {/* 方位字 */}
        <text x="0" y="-92" fontSize="12" fill="#fff" textAnchor="middle" stroke="#000" strokeWidth="2" paintOrder="stroke">0</text>
        <text x="101" y="4" fontSize="12" fill={LABEL_COLOR} textAnchor="end" stroke="#000" strokeWidth="2" paintOrder="stroke">90</text>
        <text x="0" y="99" fontSize="12" fill={LABEL_COLOR} textAnchor="middle" stroke="#000" strokeWidth="2" paintOrder="stroke">180</text>
        <text x="-101" y="4" fontSize="12" fill={LABEL_COLOR} textAnchor="start" stroke="#000" strokeWidth="2" paintOrder="stroke">270</text>

        {/* 障礙物弧線 */}
        {items.map((it, i) => {
          if (!(it.d > 0) || it.d > radiusM) return null;
          return (
            <path
              key={`${it.a}-${i}`}
              d={arcPath(it.a, it.w || 45, (it.d / radiusM) * R)}
              fill="none" stroke={OBSTACLE_COLOR} strokeWidth="5" strokeLinecap="butt"
            />
          );
        })}

        {/* 船（頭朝上） */}
        <polygon points="0,-9 6,8 0,4 -6,8" fill="#22d3ee" stroke="#000" strokeWidth="0.8" />

        {!active && (
          <text x="0" y="30" fontSize="12" fill="#9ca3af" textAnchor="middle" stroke="#000" strokeWidth="2.5" paintOrder="stroke">NO DATA</text>
        )}
      </svg>
    </div>
  );
}
