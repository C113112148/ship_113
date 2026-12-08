import { useState, useEffect } from 'react';
import { Battery, Rss, Gauge, ArrowUpFromLine, Anchor, ShieldAlert, Satellite, MapPin, Route, Clock } from 'lucide-react';

function getDistance(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
  const R = 6371e3; // meters
  const p1 = lat1 * Math.PI/180;
  const p2 = lat2 * Math.PI/180;
  const dp = (lat2-lat1) * Math.PI/180;
  const dl = (lon2-lon1) * Math.PI/180;
  const a = Math.sin(dp/2) * Math.sin(dp/2) +
            Math.cos(p1) * Math.cos(p2) *
            Math.sin(dl/2) * Math.sin(dl/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

export default function StatusPanel({ data }) {
  const wpDist = getDistance(data.lat, data.lon, data.target_lat, data.target_lon);
  const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString('zh-TW', { hour12: false }));

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString('zh-TW', { hour12: false }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="pointer-events-auto flex flex-col min-h-0 overflow-y-auto bg-gray-950/55 backdrop-blur-sm border border-cyan-800/70 rounded-lg p-3 shadow-[0_0_15px_rgba(8,145,178,0.25)] [text-shadow:0_0_4px_#000]">
      <h2 className="text-xs text-cyan-500 mb-2 border-b border-cyan-900 pb-1">SYSTEM STATUS</h2>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          <Gauge size={18} className="text-cyan-400" />
          <div>
            <div className="text-[10px] leading-none text-gray-400">SPEED</div>
            <div className="text-base leading-tight font-bold">{data.ground_speed.toFixed(1)} <span className="text-[10px]">m/s</span></div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <ArrowUpFromLine size={18} className="text-cyan-400" />
          <div>
            <div className="text-[10px] leading-none text-gray-400">ALTITUDE</div>
            <div className="text-base leading-tight font-bold">{data.alt.toFixed(1)} <span className="text-[10px]">m</span></div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Battery size={18} className={data.battery_voltage < 14 ? "text-red-500" : "text-green-400"} />
          <div>
            <div className="text-[10px] leading-none text-gray-400">BATTERY</div>
            <div className="text-base leading-tight font-bold">{data.battery_voltage.toFixed(2)} <span className="text-[10px]">V</span></div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Rss size={18} className={data.gps_fix_type >= 3 ? "text-green-400" : "text-yellow-500"} />
          <div>
            <div className="text-[10px] leading-none text-gray-400">GPS FIX</div>
            <div className="text-base leading-tight font-bold">{data.gps_fix_type}</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Anchor size={18} className="text-cyan-400" />
          <div>
            <div className="text-[10px] leading-none text-gray-400">MODE</div>
            <div className="text-base leading-tight font-bold">{data.mode || 'MANUAL'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <ShieldAlert size={18} className={data.armed ? "text-red-500" : "text-green-400"} />
          <div>
            <div className="text-[10px] leading-none text-gray-400">STATUS</div>
            <div className="text-base leading-tight font-bold">{data.armed ? 'ARMED' : 'DISARMED'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Satellite size={18} className="text-cyan-400" />
          <div>
            <div className="text-[10px] leading-none text-gray-400">SATS</div>
            <div className="text-base leading-tight font-bold">{data.satellites_visible || 0}</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <MapPin size={18} className="text-cyan-400" />
          <div>
            <div className="text-[10px] leading-none text-gray-400">HDOP</div>
            <div className="text-base leading-tight font-bold">{data.hdop ? data.hdop.toFixed(1) : '0.0'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Route size={18} className={wpDist > 0 ? "text-cyan-400" : "text-gray-600"} />
          <div>
            <div className="text-[10px] leading-none text-gray-400">WP DIST</div>
            <div className="text-base leading-tight font-bold">{wpDist > 0 ? (wpDist > 1000 ? (wpDist/1000).toFixed(2) + ' km' : wpDist.toFixed(1) + ' m') : '--'}</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Clock size={18} className="text-cyan-400" />
          <div>
            <div className="text-[10px] leading-none text-gray-400">LOCAL TIME</div>
            <div className="text-base leading-tight font-bold text-cyan-200 tracking-wider">
              {currentTime}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
