import { useEffect, useRef, useState } from 'react';
import { VIDEO_BASE_URL, VIDEO_TOPIC } from '../config';

const CONNECT_TIMEOUT_MS = 5000; // 這段時間內沒收到第一幀就重連
const RETRY_DELAY_MS = 2000;     // 連線錯誤後等多久重連
const STALL_SECONDS = 3;         // 連上之後，連續幾秒沒有新畫面就視為中斷並重連

// 是否顯示「畫面延遲 (ms)」。
// 延遲 = 電腦現在時間 − 影像上的時間戳（來自船上 TX2），所以 TX2 和這台電腦的時鐘必須同步
// （例如都有對時，或用 chrony 同步），否則數字會是錯的。確認時鐘同步之後再改成 true。
const SHOW_LATENCY = false;

// 影像串流由船上的 ROS web_video_server 提供（MJPEG）。
// width / height / quality 是「伺服器端」縮放與壓縮參數，用來省無線頻寬；
// 畫面在網頁上的顯示大小由容器決定。
// topic 不做 encodeURIComponent：ROS topic 只含英數、底線與斜線，保持原樣最保險。
function buildStreamUrl({ topic, width, height, quality, attempt }) {
  return (
    `${VIDEO_BASE_URL}/stream?topic=${topic}` +
    `&type=mjpeg&width=${width}&height=${height}&quality=${quality}` +
    `&_=${attempt}` // 改變 attempt 會讓瀏覽器放棄舊連線並重新連線
  );
}

// ---- MJPEG 解析 ----
// 瀏覽器的 <img> 讀 MJPEG 串流時，不會告訴我們「收到了幾張畫面」，所以算不出 FPS。
// 這裡改成自己用 fetch 讀串流、一張一張拆出 JPEG，再放進 <img> 顯示，順便就能算 FPS。
// 串流格式（web_video_server）：每一張畫面前面有一段文字標頭，
// 裡面有 Content-Length（JPEG 大小）和 X-Timestamp（影像時間），標頭以空白行結束。
const latin1 = new TextDecoder('latin1');

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function findHeaderEnd(buf) {
  for (let i = 0; i + 3 < buf.length; i++) {
    if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) return i;
  }
  return -1;
}

// 從緩衝區取出一張完整的 JPEG；資料還不夠就回傳 null；格式不對就丟出錯誤
function extractFrame(buf) {
  const end = findHeaderEnd(buf);
  if (end < 0) return null;
  const header = latin1.decode(buf.subarray(0, end));
  const lengthMatch = /content-length:\s*(\d+)/i.exec(header);
  if (!lengthMatch) throw new Error('串流標頭沒有 Content-Length');
  const length = Number(lengthMatch[1]);
  const start = end + 4;
  if (buf.length < start + length) return null;
  const stampMatch = /x-timestamp:\s*([\d.]+)/i.exec(header);
  return {
    jpeg: buf.subarray(start, start + length),
    stamp: stampMatch ? Number(stampMatch[1]) : null,
    rest: buf.subarray(start + length),
  };
}

// 這個元件是「全螢幕背景」：absolute inset-0，由 App 把它放在最底層。
// 如果覺得畫面糊，可以把 width / height 調大（例如 1280 x 720），代價是無線頻寬。
//
// 兩種模式：
//   fetch：自己解析串流，可以顯示 FPS，也能偵測「畫面停住」並自動重連
//   img  ：退回原本直接用 <img> 的做法（fetch 被瀏覽器擋住或串流格式不符時），沒有 FPS
export default function CameraStream({
  topic = VIDEO_TOPIC,
  title = 'CAMERA',
  width = 640,
  height = 360,
  quality = 40,
}) {
  const configured = Boolean(VIDEO_BASE_URL);
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState('fetch');
  const [stats, setStats] = useState(null); // { fps, latency }，每秒更新一次
  const imgRef = useRef(null);
  const src = configured
    ? buildStreamUrl({ topic, width, height, quality, attempt })
    : '';

  // 狀態綁定在 src 上：topic、畫質或 attempt 改變時，自動回到 connecting
  const [result, setResult] = useState({ src: '', status: 'connecting' });
  const status = result.src === src ? result.status : 'connecting';

  // fetch 模式：讀串流、拆畫面、算 FPS
  useEffect(() => {
    if (!configured || mode !== 'fetch') return undefined;

    const controller = new AbortController();
    let lastUrl = null;
    let frames = 0;
    let zeroSeconds = 0;
    let gotFirst = false;
    let latencySum = 0;
    let latencyCount = 0;

    const timer = setInterval(() => {
      setStats({ fps: frames, latency: latencyCount ? latencySum / latencyCount : null });
      zeroSeconds = frames === 0 ? zeroSeconds + 1 : 0;
      frames = 0;
      latencySum = 0;
      latencyCount = 0;
      // 已經連上、但連續幾秒沒有新畫面：重新連線
      if (gotFirst && zeroSeconds >= STALL_SECONDS) setAttempt((n) => n + 1);
    }, 1000);

    (async () => {
      try {
        const res = await fetch(src, { signal: controller.signal });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        let buf = new Uint8Array(0);
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf = concat(buf, value);
          let frame = extractFrame(buf);
          while (frame) {
            buf = frame.rest;
            const url = URL.createObjectURL(new Blob([frame.jpeg], { type: 'image/jpeg' }));
            if (imgRef.current) imgRef.current.src = url;
            if (lastUrl) URL.revokeObjectURL(lastUrl);
            lastUrl = url;
            frames += 1;
            if (frame.stamp) {
              latencySum += Date.now() - frame.stamp * 1000;
              latencyCount += 1;
            }
            if (!gotFirst) {
              gotFirst = true;
              setResult({ src, status: 'live' });
            }
            frame = extractFrame(buf);
          }
        }
        throw new Error('串流結束');
      } catch {
        if (controller.signal.aborted) return;
        if (!gotFirst) setMode('img'); // 讀不到（例如被 CORS 擋住、格式不符）→ 退回 <img> 做法
        else setResult({ src, status: 'error' });
      }
    })();

    return () => {
      controller.abort();
      clearInterval(timer);
      if (lastUrl) URL.revokeObjectURL(lastUrl);
    };
  }, [configured, mode, src]);

  // 還沒連上（或出錯）時，到時間就換一次 attempt 重連（同時再試一次 fetch 模式）；連上後不需要計時
  useEffect(() => {
    if (!configured || status === 'live') return undefined;
    const delay = status === 'error' ? RETRY_DELAY_MS : CONNECT_TIMEOUT_MS;
    const timer = setTimeout(() => {
      setAttempt((n) => n + 1);
      setMode('fetch');
    }, delay);
    return () => clearTimeout(timer);
  }, [configured, status, src]);

  const label = !configured
    ? 'NOT CONFIGURED'
    : status === 'live'
      ? 'CONNECTED'
      : status === 'error'
        ? 'RETRYING'
        : 'CONNECTING';
  const tone = status === 'live' && configured ? 'text-green-500' : 'text-yellow-500';

  // FPS 與延遲（只有 fetch 模式、而且已經連上才有）
  const showStats = configured && status === 'live' && mode === 'fetch' && stats;
  const fpsTone = !showStats ? 'text-gray-400'
    : stats.fps >= 15 ? 'text-green-500'
      : stats.fps >= 8 ? 'text-yellow-500'
        : 'text-red-500';
  const latencyOk = SHOW_LATENCY && showStats && stats.latency !== null
    && stats.latency >= 0 && stats.latency < 10000;

  return (
    <div className="absolute inset-0 z-0 bg-black">
      {configured && (
        <img
          ref={imgRef}
          src={mode === 'img' ? src : undefined}
          alt={title}
          className="w-full h-full object-contain"
          onLoad={() => { if (mode === 'img') setResult({ src, status: 'live' }); }}
          onError={() => { if (mode === 'img') setResult({ src, status: 'error' }); }}
        />
      )}
      {status !== 'live' && (
        <div className="absolute inset-0 grid place-items-center text-sm text-gray-500 text-center px-4 pointer-events-none">
          {configured
            ? 'NO VIDEO SIGNAL'
            : '請在 frontend/.env 設定 VITE_VIDEO_BASE_URL'}
        </div>
      )}
      {/* 影像狀態：放在畫面最下方中央 */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 text-xs font-bold pointer-events-none [text-shadow:0_0_4px_#000]">
        <span className={tone}>{title} · {label}</span>
        {configured && status === 'live' && (
          <>
            <span className={fpsTone}> · {showStats ? `${stats.fps} FPS` : 'FPS --'}</span>
            {latencyOk && <span className="text-cyan-300"> · {Math.round(stats.latency)} ms</span>}
          </>
        )}
      </div>
    </div>
  );
}
