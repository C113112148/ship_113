import React, { useEffect, useState, useRef } from 'react';
import HUD from './components/HUD';
import MapModule from './components/MapModule';
import StatusPanel from './components/StatusPanel';
import DataList from './components/DataList';
import MotorPanel from './components/MotorPanel';
import RadarPanel from './components/RadarPanel';
import ArmControl from './components/ArmControl';
import CameraStream from './components/CameraStream';
import { WS_TELEMETRY_URL } from './config';

export default function App() {
  const [telemetry, setTelemetry] = useState({
    lat: 25.0330, lon: 121.5654, alt: 0, ground_speed: 0, 
    heading: 0, pitch: 0, roll: 0, battery_voltage: 0, gps_fix_type: 0,
    armed: false, mode: 'UNKNOWN', satellites_visible: 0, hdop: 0.0,
    target_lat: 0, target_lon: 0, wp_num: 0, servo_out: [], mission: []
  });

  const [isConnected, setIsConnected] = useState(false);
  const timeoutRef = useRef(null);
  const wsRef = useRef(null);

  useEffect(() => {
    const ws = new WebSocket(WS_TELEMETRY_URL);
    wsRef.current = ws;
    ws.onmessage = (event) => {
      setTelemetry(JSON.parse(event.data));
      setIsConnected(true);
      
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => {
        setIsConnected(false);
      }, 2000);
    };
    return () => {
      ws.close();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  // 把控制指令（解鎖 / 模式）送給後端；成功送出回傳 true，連線不通回傳 false
  const sendCommand = (payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
      return true;
    }
    return false;
  };

  return (
    // FPV / OSD 版面：影像鋪滿整個視窗，其他元件全部疊在影像上方
    <div className="fixed inset-0 overflow-hidden bg-black text-cyan-400 font-mono">
      {/* 底層：即時影像（幾乎全螢幕） */}
      <CameraStream title="FRONT CAMERA" />

      {/* 中上：方位帶 / 中央：仰角 + 傾斜角（不攔截滑鼠事件） */}
      <HUD pitch={telemetry.pitch} roll={telemetry.roll} heading={telemetry.heading} />

      {/* 上方中間（方位帶下方）：MODE / ARMED 顯示與控制 */}
      <ArmControl
        armed={telemetry.armed}
        mode={telemetry.mode}
        connected={isConnected}
        sendCommand={sendCommand}
        cmdResult={telemetry.cmd_result}
        statusTexts={telemetry.status_texts}
      />

      {/* 左上：地圖 250×250 */}
      <div className="absolute top-3 left-3 z-20">
        <MapModule
          lat={telemetry.lat}
          lon={telemetry.lon}
          heading={telemetry.heading}
          target_lat={telemetry.target_lat}
          target_lon={telemetry.target_lon}
          wp_num={telemetry.wp_num}
          mission={telemetry.mission}
          onRefreshMission={() => {
            if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify({ cmd: 'refresh_mission' }));
            }
          }}
        />
      </div>

      {/* 左下角：SYSTEM STATUS */}
      <div className="absolute left-3 bottom-3 z-20 w-[150px] max-h-[calc(100vh-286px)] pointer-events-none flex flex-col justify-end">
        <StatusPanel data={telemetry} />
      </div>

      {/* 右上：標題與連線狀態 */}
      <div className="absolute top-3 right-3 z-20 text-right pointer-events-none [text-shadow:0_0_4px_#000]">
        <h1 className="text-sm font-bold tracking-widest text-cyan-300">USV COMMAND CENTER_</h1>
        <div className="flex items-center justify-end gap-2 mt-1">
          <div className={`w-2.5 h-2.5 rounded-full shadow-[0_0_8px_currentColor] ${isConnected ? 'bg-green-500 text-green-500' : 'bg-red-500 text-red-500'}`}></div>
          <span className={`text-xs font-bold ${isConnected ? 'text-green-500' : 'text-red-500'}`}>
            {isConnected ? 'LINK ACTIVE' : 'NO SIGNAL'}
          </span>
        </div>
      </div>

      {/* 左下角：雷達圖（SYSTEM STATUS 右邊，底部對齊） */}
      <div className="absolute bottom-3 left-[174px] z-20">
        <RadarPanel proximity={telemetry.proximity} />
      </div>

      {/* 右側中間：ESC 輸出 */}
      <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-[200px]">
        <MotorPanel servoOut={telemetry.servo_out} />
      </div>

      {/* 右下：DATABASE LOGS */}
      <div className="absolute right-3 bottom-3 z-20 w-[420px] max-w-[calc(100vw-250px)]">
        <DataList />
      </div>
    </div>
  );
}
