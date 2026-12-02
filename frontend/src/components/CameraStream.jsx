import { useEffect, useState } from 'react';
import { Video } from 'lucide-react';
import { VIDEO_BASE_URL, VIDEO_TOPIC } from '../config';

const CONNECT_TIMEOUT_MS = 5000; // 這段時間內沒收到第一幀就重連
const RETRY_DELAY_MS = 2000;     // 連線錯誤後等多久重連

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

// 注意：<img> 串流在「連上之後才中斷」時不會觸發 onError，畫面會停在最後一幀。
// 所以 CONNECTED 只代表曾收到影像，不保證畫面正在更新。
export default function CameraStream({
  topic = VIDEO_TOPIC,
  title = 'CAMERA',
  width = 640,
  height = 360,
  quality = 40,
}) {
  const configured = Boolean(VIDEO_BASE_URL);
  const [attempt, setAttempt] = useState(0);
  const src = configured
    ? buildStreamUrl({ topic, width, height, quality, attempt })
    : '';

  // 狀態綁定在 src 上：topic、畫質或 attempt 改變時，自動回到 connecting
  const [result, setResult] = useState({ src: '', status: 'connecting' });
  const status = result.src === src ? result.status : 'connecting';

  // 還沒連上（或出錯）時，到時間就換一次 attempt 重連；連上後不需要計時
  useEffect(() => {
    if (!configured || status === 'live') return;
    const delay = status === 'error' ? RETRY_DELAY_MS : CONNECT_TIMEOUT_MS;
    const timer = setTimeout(() => setAttempt((n) => n + 1), delay);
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

  return (
    <div className="shrink-0 bg-gray-900 border border-cyan-800 rounded-lg p-4 shadow-[0_0_15px_rgba(8,145,178,0.2)]">
      <div className="flex items-center justify-between mb-4 border-b border-cyan-900 pb-1">
        <h2 className="text-sm text-cyan-600 flex items-center gap-2">
          <Video size={14} /> {title}
        </h2>
        <span className={`text-xs font-bold ${tone}`}>{label}</span>
      </div>

      <div className="relative aspect-video bg-black rounded overflow-hidden">
        {configured && (
          <img
            src={src}
            alt={title}
            className="w-full h-full object-contain"
            onLoad={() => setResult({ src, status: 'live' })}
            onError={() => setResult({ src, status: 'error' })}
          />
        )}
        {status !== 'live' && (
          <div className="absolute inset-0 grid place-items-center text-xs text-gray-500 text-center px-4">
            {configured
              ? 'NO VIDEO SIGNAL'
              : '請在 frontend/.env 設定 VITE_VIDEO_BASE_URL'}
          </div>
        )}
      </div>
    </div>
  );
}
