// OSD 風格的姿態顯示：上方方位帶 + 中央人工地平線（仰角 / 傾斜角）。
// 整個元件疊在影像上方，pointer-events-none，不會擋到下面的按鈕。
//
// 如果實機上發現方向相反（抬頭時地平線往上、右傾時地平線順時針轉），
// 把下面對應的 SIGN 改成 -1 即可。
const PITCH_SIGN = 1;
const ROLL_SIGN = 1;

const RAD2DEG = 57.2958;
const PX_PER_DEG = 6;      // 仰角梯每 1° 對應的像素
const TAPE_PX_PER_DEG = 5.5; // 方位帶每 1° 對應的像素
const COLOR = '#22d3ee';
const WARN = '#ff5555';

const CARDINAL = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

function HeadingTape({ heading }) {
  const h = ((heading % 360) + 360) % 360;
  const start = Math.floor(h / 5) * 5 - 50;
  const marks = [];
  for (let a = start; a <= start + 100; a += 5) {
    const x = (a - h) * TAPE_PX_PER_DEG;
    if (Math.abs(x) > 255) continue;
    const v = ((a % 360) + 360) % 360;
    const major = v % 15 === 0;
    marks.push(
      <g key={a}>
        <line x1={x} x2={x} y1={major ? 22 : 28} y2={34} stroke={COLOR} strokeWidth="1.5" />
        {major && (
          <text x={x} y={16} textAnchor="middle" fontSize={CARDINAL[v] ? 15 : 13}
                fontWeight={CARDINAL[v] ? 700 : 400} fill={CARDINAL[v] ? '#ffffff' : COLOR}>
            {CARDINAL[v] ?? v}
          </text>
        )}
      </g>
    );
  }
  return (
    <svg
      className="absolute top-3 left-1/2 -translate-x-1/2 pointer-events-none"
      width="520" height="72" viewBox="-260 0 520 72"
      style={{ filter: 'drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000)', fontFamily: 'monospace' }}
    >
      <line x1="-255" x2="255" y1="34" y2="34" stroke={COLOR} strokeWidth="1.5" />
      {marks}
      {/* 中央指針 + 目前方位 */}
      <polygon points="0,36 -6,46 6,46" fill="#ffffff" />
      <rect x="-24" y="48" width="48" height="20" rx="3" fill="rgba(0,0,0,0.55)" stroke={COLOR} />
      <text x="0" y="63" textAnchor="middle" fontSize="15" fontWeight="700" fill="#ffffff">
        {String(Math.round(h) % 360).padStart(3, '0')}°
      </text>
    </svg>
  );
}

function AttitudeIndicator({ pitch, roll }) {
  const pitchDeg = pitch * RAD2DEG * PITCH_SIGN;
  const rollDeg = roll * RAD2DEG * ROLL_SIGN;

  // 仰角梯：-40° ~ +40°，每 5° 一條，10° 的倍數寫數字
  const ladder = [];
  for (let p = -40; p <= 40; p += 5) {
    if (p === 0) continue;
    const y = -p * PX_PER_DEG;
    const major = p % 10 === 0;
    const x1 = 28;
    const x2 = major ? 78 : 48;
    ladder.push(
      <g key={p}>
        <line x1={-x2} x2={-x1} y1={y} y2={y} stroke={COLOR} strokeWidth="1.5" />
        <line x1={x1} x2={x2} y1={y} y2={y} stroke={COLOR} strokeWidth="1.5" />
        {major && (
          <>
            <text x={-x2 - 6} y={y + 4} textAnchor="end" fontSize="12" fill={COLOR}>{p}</text>
            <text x={x2 + 6} y={y + 4} textAnchor="start" fontSize="12" fill={COLOR}>{p}</text>
          </>
        )}
      </g>
    );
  }

  // 傾斜角刻度弧（跟著地平線一起轉）
  const R = 150;
  const rollTicks = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].map((a) => {
    const rad = (a * Math.PI) / 180;
    const len = a % 30 === 0 || a === 45 ? 12 : 7;
    const labelR = R + 25;
    return (
      <g key={a}>
        <line
          x1={R * Math.sin(rad)} y1={-R * Math.cos(rad)}
          x2={(R + len) * Math.sin(rad)} y2={-(R + len) * Math.cos(rad)}
          stroke={COLOR} strokeWidth="1.5"
        />
        {a !== 0 && (
          <text
            transform={`translate(${labelR * Math.sin(rad)} ${-labelR * Math.cos(rad)}) rotate(${a})`}
            textAnchor="middle" dominantBaseline="middle" fontSize="12" fill={COLOR}
          >
            {Math.abs(a)}
          </text>
        )}
      </g>
    );
  });

  return (
    <svg
      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
      width="600" height="420" viewBox="-300 -210 600 420"
      style={{ maxWidth: '100%', filter: 'drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000)', fontFamily: 'monospace' }}
    >
      <defs>
        <clipPath id="ladder-clip">
          <rect x="-190" y="-138" width="380" height="276" />
        </clipPath>
      </defs>

      {/* 跟著傾斜角旋轉的部分：刻度弧 + 地平線 + 仰角梯 */}
      <g transform={`rotate(${-rollDeg})`}>
        {rollTicks}
        <g clipPath="url(#ladder-clip)">
          <g transform={`translate(0 ${pitchDeg * PX_PER_DEG})`}>
            {/* 地平線 */}
            <line x1="-170" x2="-28" y1="0" y2="0" stroke={COLOR} strokeWidth="2.5" />
            <line x1="28" x2="170" y1="0" y2="0" stroke={COLOR} strokeWidth="2.5" />
            {ladder}
          </g>
        </g>
      </g>

      {/* 固定的傾斜角指針（指在刻度弧上） */}
      <polygon points={`0,${-R + 2} -7,${-R + 16} 7,${-R + 16}`} fill="#ffffff" />

      {/* 固定的機身參考符號 */}
      <path d="M-55 0 H-22 L0 16 L22 0 H55" fill="none" stroke={WARN} strokeWidth="3" strokeLinejoin="round" />
      <circle cx="0" cy="0" r="2.5" fill={WARN} />

      {/* 數值：R / P */}
      <text x="-110" y="196" textAnchor="middle" fontSize="15" fill={COLOR}>R: {(roll * RAD2DEG).toFixed(1)}°</text>
      <text x="110" y="196" textAnchor="middle" fontSize="15" fill={COLOR}>P: {(pitch * RAD2DEG).toFixed(1)}°</text>
    </svg>
  );
}

export default function HUD({ pitch, roll, heading }) {
  return (
    <div className="absolute inset-0 z-10 pointer-events-none overflow-hidden">
      <HeadingTape heading={heading} />
      <AttitudeIndicator pitch={pitch} roll={roll} />
    </div>
  );
}
