import React, { useEffect, useState } from 'react';
import { API_BASE_URL } from '../config';

export default function DataList() {
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/logs`);
        const data = await res.json();
        setLogs(data);
      } catch (e) {}
    };
    const interval = setInterval(fetchLogs, 2000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="bg-gray-950/55 backdrop-blur-sm border border-cyan-800/70 rounded-lg p-3 shadow-[0_0_15px_rgba(8,145,178,0.25)] [text-shadow:0_0_4px_#000]">
      <h2 className="text-xs text-cyan-500 mb-1 border-b border-cyan-900 pb-1">DATABASE LOGS (LAST 10)</h2>
      <div className="overflow-auto max-h-[26vh] text-xs">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="text-gray-500 border-b border-gray-800 sticky top-0 bg-gray-950/90">
              <th className="px-2 py-1 whitespace-nowrap">TIME</th>
              <th className="px-2 py-1 whitespace-nowrap">LAT / LON</th>
              <th className="px-2 py-1 whitespace-nowrap">ALT</th>
              <th className="px-2 py-1 whitespace-nowrap">SPD</th>
            </tr>
          </thead>
          <tbody>
            {logs.map(log => (
              <tr key={log.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                <td className="px-2 py-1 whitespace-nowrap">{new Date(log.timestamp).toLocaleTimeString()}</td>
                <td className="px-2 py-1 whitespace-nowrap">{log.lat}, {log.lon}</td>
                <td className="px-2 py-1 whitespace-nowrap">{log.alt.toFixed(1)}m</td>
                <td className="px-2 py-1 whitespace-nowrap">{log.ground_speed.toFixed(1)}m/s</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
