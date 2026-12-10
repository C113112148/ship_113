// ESC 輸出面板：左右兩顆馬達各一條直條，並排顯示。
// 中線 = 停止；往上填色 = 前進（橘），往下填色 = 後退（青綠）。
// 資料來源：後端轉發的 MAVLink SERVO_OUTPUT_RAW → telemetry.servo_out（OUT1~OUT8，單位 µs）。
//
// ▼ 要換馬達 / 換左右，只要改這個陣列：
//   ch    飛控的輸出編號（M2 = 2，M3 = 3）
//   依飛控參數：SERVO2_FUNCTION=74 是「右」油門，SERVO3_FUNCTION=73 是「左」油門
//   name  面板上顯示的名稱
//   port  面板上顯示的接頭名稱
const MOTORS = [
  { ch: 3, name: '左', port: 'M3' }, // SERVO3_FUNCTION = 73 (ThrottleLeft)
  { ch: 2, name: '右', port: 'M2' }, // SERVO2_FUNCTION = 74 (ThrottleRight)
];

// 可正反轉電調：TRIM 1500 µs = 停止。
// RANGE 要等於飛控的 SERVOn_MAX - SERVOn_TRIM（目前 1700 - 1500 = 200），
// 這樣遙控器推到底才會顯示 100%。若之後把 SERVOn_MIN/MAX 改回 1100/1900，這裡改成 400。
const NEUTRAL = 1500;
const RANGE = 500;
// 油門在 ±3% 以內視為停止，避免中立點附近的小跳動讓前進/後退一直閃
const DEADBAND_PCT = 3;

const FWD_COLOR = '#f08a6c';  // 前進：橘
const REV_COLOR = '#3fb5b0';  // 後退：青綠
const BAR_HEIGHT = 200;       // 直條高度 (px)
const TICKS = [100, 50, 0, -50, -100];

function toPercent(pwm) {
  const p = ((pwm - NEUTRAL) / RANGE) * 100;
  return Math.max(-100, Math.min(100, p));
}

function getDirection(percent) {
  if (percent > DEADBAND_PCT) return { text: '▲ FWD', color: FWD_COLOR };
  if (percent < -DEADBAND_PCT) return { text: '▼ REV', color: REV_COLOR };
  return { text: '■ STOP', color: '#9ca3af' };
}

function tickColor(v) {
  if (v > 0) return FWD_COLOR;
  if (v < 0) return REV_COLOR;
  return '#ffffff';
}

function VerticalBar({ percent }) {
  const mag = Math.abs(percent);
  const reverse = percent < 0;
  return (
    <div className="flex items-stretch gap-1.5" style={{ height: BAR_HEIGHT }}>
      {/* 直條本體 */}
      <div className="relative w-7 rounded-md border-2 border-cyan-800 bg-gray-900/70 overflow-hidden">
        <div
          className="absolute left-0 right-0"
          style={reverse
            ? { top: '50%', height: `${mag / 2}%`, background: REV_COLOR }
            : { bottom: '50%', height: `${mag / 2}%`, background: FWD_COLOR }}
        />
        <div className="absolute left-0 right-0 top-1/2 h-px bg-white/80" />
      </div>
      {/* 刻度 */}
      <div className="relative w-8">
        {TICKS.map((v) => (
          <div
            key={v}
            className="absolute left-0 flex items-center gap-1 -translate-y-1/2"
            style={{ top: `${50 - v / 2}%` }}
          >
            <span className="block w-1.5 h-px bg-gray-300/80" />
            <span className="text-[10px] leading-none" style={{ color: tickColor(v) }}>{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function MotorPanel({ servoOut = [] }) {
  const outputs = Array.isArray(servoOut) ? servoOut : [];
  return (
    <div className="bg-gray-950/55 backdrop-blur-sm border border-cyan-800/70 rounded-lg p-3 shadow-[0_0_15px_rgba(8,145,178,0.25)] [text-shadow:0_0_4px_#000]">
      <h2 className="text-xs text-cyan-500 mb-2 border-b border-cyan-900 pb-1">ESC OUTPUT</h2>
      <div className="flex justify-between gap-2">
        {MOTORS.map(({ ch, name, port }) => {
          const pwm = outputs[ch - 1] || 0;
          const hasData = pwm > 0;
          const percent = hasData ? toPercent(pwm) : 0;
          const dir = hasData ? getDirection(percent) : { text: '--', color: '#6b7280' };
          return (
            <div key={ch} className="flex flex-col items-start">
              <div className="text-[11px] leading-none text-gray-300 mb-1.5">
                {name} <span className="text-gray-500">{port}</span>
              </div>
              <VerticalBar percent={percent} />
              <div className="mt-1.5 text-xs font-bold leading-none tracking-wider" style={{ color: dir.color }}>
                {dir.text}
              </div>
              <div className="mt-1 text-base font-bold leading-none text-cyan-200">
                {hasData ? `${percent > 0 ? '+' : ''}${percent.toFixed(0)}%` : '--'}
              </div>
              <div className="mt-1 text-[10px] leading-none text-gray-500">
                {hasData ? `${pwm} µs` : 'NO DATA'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
