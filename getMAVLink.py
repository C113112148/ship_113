import asyncio
import os
import json
import time
from collections import deque
from datetime import datetime
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pymavlink import mavutil
import aiomysql
from dotenv import load_dotenv

load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_CONFIG = {
    'host': os.getenv('DB_HOST', '127.0.0.1'),
    'port': int(os.getenv('DB_PORT', 3306)),
    'user': os.getenv('DB_USER', 'root'),
    'password': os.getenv('DB_PASSWORD', 'password'),
    'db': os.getenv('DB_NAME', 'mavlink_db'),
    'autocommit': True
}

MAV_PORT = os.getenv('MAV_PORT', '14552')
MAV_HOST = os.getenv('MAV_HOST', '0.0.0.0') # 0.0.0.0 表示接收所有來源
MAV_CONNECTION_STRING = f"udpin:{MAV_HOST}:{MAV_PORT}"

# 記憶體內快取的當前狀態
current_telemetry = {
    "lat": 0, "lon": 0, "alt": 0, "ground_speed": 0, 
    "heading": 0, "pitch": 0, "roll": 0, "battery_voltage": 0, "gps_fix_type": 0,
    "armed": False, "mode": "UNKNOWN", "satellites_visible": 0, "hdop": 0.0,
    "target_lat": 0, "target_lon": 0, "wp_num": 0,
    "servo_out": [0] * 8,   # SERVO_OUTPUT_RAW：飛控 OUT1~OUT8 的 PWM 輸出 (µs)，0 代表還沒收到
    "proximity": {"active": False, "max": 0, "items": []},  # 近距離障礙物（雷達圖用）
    "cmd_result": None,   # 最近一次控制指令（解鎖/模式）的結果
    "status_texts": [],   # 飛控最近的 STATUSTEXT 訊息（解鎖失敗原因會出現在這裡）
    "mission": []
}

connected_clients = set()

pool_global = None
async def connect_db():
    global pool_global
    try:
        pool_global = await aiomysql.create_pool(**DB_CONFIG)
        return pool_global
    except Exception as e:
        print(f"Simulation Mode: DB skipped ({e})")
        return None

force_mission_refresh = False

# ---- 近距離障礙物 (Proximity)，給前端雷達圖用 ----
# 兩種 MAVLink 來源都支援：
#   DISTANCE_SENSOR   ：每個方位一則（orientation 0~7 = 正前方起每 45° 順時針一個扇區）
#   OBSTACLE_DISTANCE ：一則含 72 個距離值（每格 increment 度，從 angle_offset 開始順時針）
# 前端收到的格式：{"active": 有沒有最新資料, "max": 感測器最大量程(m),
#                  "items": [{"a": 角度(0=船頭,順時針), "w": 弧寬(度), "d": 距離(m)}]}
PROX_STALE_SEC = 2.0
prox_sensor = {}  # {角度: (距離m 或 None=無障礙, 最大量程m, 收到時間)}
prox_obstacle = {"t": 0.0, "items": [], "max": 0.0}

def build_proximity():
    now = time.time()
    if now - prox_obstacle["t"] < PROX_STALE_SEC:
        return {"active": True, "max": round(prox_obstacle["max"], 1), "items": prox_obstacle["items"]}
    items, max_m, active = [], 0.0, False
    for angle, (d, m, t) in prox_sensor.items():
        if now - t < PROX_STALE_SEC:
            active = True
            max_m = max(max_m, m)
            if d is not None:
                items.append({"a": angle, "w": 45, "d": round(d, 2)})
    return {"active": active, "max": round(max_m, 1), "items": items}

# ---- 網頁控制指令：解鎖 / 解除武裝 / 切換模式 ----
# 跟飛控的連線物件 master 是在 mavlink_listener() 裡才建立的，WebSocket 處理程式碰不到它，
# 所以網頁收到的指令先放進這個佇列，由 mavlink_listener() 取出後送給飛控。
command_queue = deque()
ALLOWED_MODES = ('MANUAL', 'HOLD', 'AUTO')  # 網頁只允許切換這幾個模式
pending_acks = {}                           # {MAVLink 指令編號: 前端指令 id}
status_texts = deque(maxlen=6)

MAV_RESULT_TEXT = {
    1: "暫時被拒絕（稍後再試）",
    2: "被拒絕",
    3: "飛控不支援此指令",
    4: "執行失敗",
    6: "已取消",
}

def handle_command(master, c):
    cid = c["id"]
    try:
        if c["cmd"] in ("arm", "disarm"):
            pending_acks[mavutil.mavlink.MAV_CMD_COMPONENT_ARM_DISARM] = cid
            master.mav.command_long_send(
                master.target_system, master.target_component,
                mavutil.mavlink.MAV_CMD_COMPONENT_ARM_DISARM, 0,
                1 if c["cmd"] == "arm" else 0, 0, 0, 0, 0, 0, 0
            )
        elif c["cmd"] == "set_mode":
            pending_acks[mavutil.mavlink.MAV_CMD_DO_SET_MODE] = cid
            master.set_mode(c["mode"])  # pymavlink 會用該載具的模式對照表轉成編號
        current_telemetry["cmd_result"] = {"id": cid, "ok": None, "text": "已送出，等待飛控回應", "t": time.time()}
    except Exception as e:
        current_telemetry["cmd_result"] = {"id": cid, "ok": False, "text": f"指令送出失敗：{e}", "t": time.time()}

async def mavlink_listener():
    global force_mission_refresh
    import time
    try:
        master = mavutil.mavlink_connection(MAV_CONNECTION_STRING)
        print(f"Listening for MAVLink on {MAV_CONNECTION_STRING}")
        
        mission_state = 'IDLE'
        mission_count = 0
        mission_items = []
        last_req_time = 0

        while True:
            msg = master.recv_match(
                type=['GLOBAL_POSITION_INT', 'VFR_HUD', 'ATTITUDE', 'SYS_STATUS', 
                      'GPS_RAW_INT', 'HEARTBEAT', 'POSITION_TARGET_GLOBAL_INT', 
                      'MISSION_CURRENT', 'MISSION_COUNT', 'MISSION_ITEM_INT', 'MISSION_ITEM',
                      'SERVO_OUTPUT_RAW', 'DISTANCE_SENSOR', 'OBSTACLE_DISTANCE',
                      'COMMAND_ACK', 'STATUSTEXT'], 
                blocking=False
            )
            
            if force_mission_refresh:
                mission_state = 'IDLE'
                mission_items = []
                force_mission_refresh = False
                
            # Mission retry mechanism (resend request if timeout after 2 seconds)
            now = time.time()
            if mission_state in ['REQ_LIST', 'FETCHING'] and (now - last_req_time) > 2.0:
                if mission_state == 'REQ_LIST':
                    master.waypoint_request_list_send()
                elif mission_state == 'FETCHING' and len(mission_items) < mission_count:
                    master.waypoint_request_send(len(mission_items))
                last_req_time = now

            while command_queue:
                handle_command(master, command_queue.popleft())

            if not msg:
                await asyncio.sleep(0.01)
                continue
                
            msg_type = msg.get_type()
            
            if msg_type == 'GLOBAL_POSITION_INT':
                current_telemetry['lat'] = msg.lat / 1e7
                current_telemetry['lon'] = msg.lon / 1e7
                current_telemetry['alt'] = msg.alt / 1000.0    
                current_telemetry['heading'] = msg.hdg / 100.0
            elif msg_type == 'VFR_HUD':
                current_telemetry['ground_speed'] = msg.groundspeed
            elif msg_type == 'ATTITUDE':
                current_telemetry['pitch'] = msg.pitch
                current_telemetry['roll'] = msg.roll
            elif msg_type == 'SYS_STATUS':
                raw_voltage = msg.voltage_battery / 1000.0
                if current_telemetry['battery_voltage'] == 0:
                    current_telemetry['battery_voltage'] = raw_voltage
                else:
                    # 使用低通濾波器來平滑電壓跳動 (0.05 權重)
                    current_telemetry['battery_voltage'] = 0.95 * current_telemetry['battery_voltage'] + 0.05 * raw_voltage
            elif msg_type == 'GPS_RAW_INT':
                current_telemetry['gps_fix_type'] = msg.fix_type
                current_telemetry['satellites_visible'] = getattr(msg, 'satellites_visible', 0)
                current_telemetry['hdop'] = getattr(msg, 'eph', 0) / 100.0
            elif msg_type == 'HEARTBEAT':
                current_telemetry['armed'] = (msg.base_mode & mavutil.mavlink.MAV_MODE_FLAG_SAFETY_ARMED) != 0
                current_telemetry['mode'] = mavutil.mode_string_v10(msg)
                
                # If connected and mission not downloaded, request it
                if mission_state == 'IDLE':
                    master.waypoint_request_list_send()
                    mission_state = 'REQ_LIST'
                    last_req_time = time.time()
                    
            elif msg_type == 'MISSION_COUNT':
                mission_count = msg.count
                mission_items = []
                if mission_count > 0:
                    mission_state = 'FETCHING'
                    master.waypoint_request_send(0)
                    last_req_time = time.time()
                else:
                    mission_state = 'DONE'
                    current_telemetry['mission'] = []
                    
            elif msg_type in ['MISSION_ITEM_INT', 'MISSION_ITEM']:
                if mission_state == 'FETCHING' and msg.seq == len(mission_items):
                    lat = msg.x / 1e7 if msg_type == 'MISSION_ITEM_INT' else msg.x
                    lon = msg.y / 1e7 if msg_type == 'MISSION_ITEM_INT' else msg.y
                    if msg.command == mavutil.mavlink.MAV_CMD_NAV_WAYPOINT or msg.command == mavutil.mavlink.MAV_CMD_NAV_SPLINE_WAYPOINT:
                        mission_items.append({"seq": msg.seq, "lat": lat, "lon": lon})
                    else:
                        # Append anyway to keep sequence index correct even if it's a DO_ command
                        mission_items.append({"seq": msg.seq, "lat": lat, "lon": lon})

                    if len(mission_items) < mission_count:
                        master.waypoint_request_send(len(mission_items))
                        last_req_time = time.time()
                    else:
                        mission_state = 'DONE'
                        # Filter out waypoints that have lat/lon = 0 (like DO_ commands)
                        current_telemetry['mission'] = [w for w in mission_items if w["lat"] != 0 and w["lon"] != 0]

            elif msg_type == 'POSITION_TARGET_GLOBAL_INT':
                # 防止讀取到尚未設置的目標 (0)
                if msg.lat_int != 0 and msg.lon_int != 0:
                    current_telemetry['target_lat'] = msg.lat_int / 1e7
                    current_telemetry['target_lon'] = msg.lon_int / 1e7
            elif msg_type == 'MISSION_CURRENT':
                current_telemetry['wp_num'] = msg.seq
            elif msg_type == 'SERVO_OUTPUT_RAW':
                current_telemetry['servo_out'] = [
                    getattr(msg, f'servo{i}_raw', 0) for i in range(1, 9)
                ]
            elif msg_type == 'DISTANCE_SENSOR':
                # orientation 0~7 才是水平方位（24/25 是朝上/朝下，不放進雷達圖）
                if msg.orientation <= 7:
                    no_obstacle = msg.current_distance >= msg.max_distance
                    prox_sensor[msg.orientation * 45] = (
                        None if no_obstacle else msg.current_distance / 100.0,
                        msg.max_distance / 100.0,
                        time.time(),
                    )
            elif msg_type == 'OBSTACLE_DISTANCE':
                inc = getattr(msg, 'increment_f', 0) or msg.increment or 5
                offset = getattr(msg, 'angle_offset', 0.0)
                items = []
                for i, d in enumerate(msg.distances):
                    # 65535 = 未知；>= max_distance = 範圍內沒有障礙
                    if d == 0 or d == 65535 or d >= msg.max_distance or d < msg.min_distance:
                        continue
                    items.append({"a": round((offset + i * inc) % 360, 1), "w": inc, "d": round(d / 100.0, 2)})
                prox_obstacle["items"] = items
                prox_obstacle["max"] = msg.max_distance / 100.0
                prox_obstacle["t"] = time.time()

            elif msg_type == 'COMMAND_ACK':
                cid = pending_acks.pop(msg.command, None)
                if cid is not None:
                    ok = msg.result in (mavutil.mavlink.MAV_RESULT_ACCEPTED, mavutil.mavlink.MAV_RESULT_IN_PROGRESS)
                    current_telemetry['cmd_result'] = {
                        "id": cid, "ok": ok, "t": time.time(),
                        "text": "飛控已接受" if ok else MAV_RESULT_TEXT.get(msg.result, f"飛控拒絕（結果碼 {msg.result}）"),
                    }
            elif msg_type == 'STATUSTEXT':
                text = msg.text
                if isinstance(text, bytes):
                    text = text.decode(errors='ignore')
                status_texts.append({"t": time.time(), "sev": msg.severity, "text": text.rstrip('\x00')})
                current_telemetry['status_texts'] = list(status_texts)

            current_telemetry['proximity'] = build_proximity()

            # 透過 WS 廣播到所有前端
            if connected_clients:
                payload = json.dumps(current_telemetry)
                for client in connected_clients.copy():
                    try:
                        await client.send_text(payload)
                    except Exception:
                        connected_clients.remove(client)

    except Exception as e:
        print(f"MAVLink Error: {e}")

async def db_writer(pool):
    while True:
        await asyncio.sleep(1.0) # 每秒寫入一次
        if not pool: continue
        if current_telemetry['lat'] != 0 and current_telemetry['lon'] != 0:
            async with pool.acquire() as conn:
                async with conn.cursor() as cur:
                    await cur.execute("""
                        INSERT INTO telemetry_logs 
                        (lat, lon, alt, ground_speed, heading, pitch, roll, battery_voltage, gps_fix_type)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """, (
                        current_telemetry['lat'], current_telemetry['lon'], current_telemetry['alt'], 
                        current_telemetry['ground_speed'], current_telemetry['heading'], 
                        current_telemetry['pitch'], current_telemetry['roll'],
                        current_telemetry['battery_voltage'], current_telemetry['gps_fix_type']
                    ))

@app.on_event("startup")
async def startup_event():
    pool = await connect_db()
    asyncio.create_task(mavlink_listener())
    asyncio.create_task(db_writer(pool))

@app.websocket("/ws/telemetry")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    connected_clients.add(websocket)
    try:
        while True:
            data = await websocket.receive_text() # keep-alive
            try:
                cmd = json.loads(data)
                if cmd.get('cmd') == 'refresh_mission':
                    global force_mission_refresh
                    force_mission_refresh = True
                elif cmd.get('cmd') in ('arm', 'disarm'):
                    command_queue.append({"cmd": cmd['cmd'], "id": str(cmd.get('id', ''))[:40]})
                elif cmd.get('cmd') == 'set_mode' and cmd.get('mode') in ALLOWED_MODES:
                    command_queue.append({"cmd": "set_mode", "mode": cmd['mode'], "id": str(cmd.get('id', ''))[:40]})
            except:
                pass
    except WebSocketDisconnect:
        connected_clients.remove(websocket)

@app.get("/api/logs")
async def get_recent_logs():
    global pool_global
    if not pool_global:
        return [{"id": 1, "timestamp": datetime.now().isoformat(), "lat": 25.033, "lon": 121.565, "alt": 100, "ground_speed": 15}]
    async with pool_global.acquire() as conn:
        async with conn.cursor(aiomysql.DictCursor) as cur:
            await cur.execute("SELECT * FROM telemetry_logs ORDER BY id DESC LIMIT 10")
            result = await cur.fetchall()
            # 修正 datetime 序列化
            for row in result:
                row['timestamp'] = row['timestamp'].isoformat()
            return result