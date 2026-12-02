// 集中管理所有外部服務的位址，來源是 frontend/.env（範本見 .env.example）。
// 不要在元件裡直接寫死 IP 或 port。

// 後端 FastAPI（遙測 WebSocket 與 REST API）
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

// http -> ws、https -> wss，不用另外維護一個 WebSocket 網址
export const WS_TELEMETRY_URL =
  API_BASE_URL.replace(/^http/, 'ws') + '/ws/telemetry';

// 船上 ROS web_video_server。未設定時為空字串，CameraStream 會顯示「未設定」
export const VIDEO_BASE_URL = (import.meta.env.VITE_VIDEO_BASE_URL || '').replace(/\/$/, '');
export const VIDEO_TOPIC =
  import.meta.env.VITE_VIDEO_TOPIC || '/zed2i/zed_node/rgb/image_rect_color';
