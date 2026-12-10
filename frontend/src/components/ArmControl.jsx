import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import ConfirmDialog from './ConfirmDialog';

// 畫面上方的 MODE / ARMED 顯示與控制。
//   MODE          ：點下去選 MANUAL / HOLD / AUTO（AUTO 會多一道確認）
//   ARMED 按鈕    ：未解鎖 → 跳出確認視窗；已解鎖 → 直接解除武裝（不需確認，停下來要快）
// 按下去之後不會直接當作成功，要等飛控心跳回報的狀態真的改變才算（最多等 5 秒）。
const MODES = ['MANUAL', 'HOLD', 'AUTO'];
const WAIT_MS = 5000;

const PRESS = 'transition-[transform,background-color,color] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-90 active:duration-75 motion-reduce:transition-none motion-reduce:active:scale-100';

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

// 由目前的 pending 與飛控回報，算出現在該顯示什麼（純計算，不改 state）
function getStatus(pending, { armed, mode, cmdResult, statusTexts }) {
  if (!pending) return { kind: 'idle' };
  const matched =
    (pending.kind === 'arm' && armed === true) ||
    (pending.kind === 'disarm' && armed === false) ||
    (pending.kind === 'mode' && String(mode).toUpperCase() === pending.target);
  if (matched) return { kind: 'ok', text: '完成' };

  if (cmdResult && cmdResult.id === pending.id && cmdResult.ok === false) {
    const reasons = (statusTexts || [])
      .filter((s) => s.sev <= 4 && Math.abs(s.t - cmdResult.t) <= 5)
      .map((s) => s.text);
    return { kind: 'fail', text: cmdResult.text, reasons };
  }
  if (pending.timedOut) return { kind: 'fail', text: '飛控沒有回應（等了 5 秒）', reasons: [] };
  return { kind: 'busy', text: '處理中…' };
}

export default function ArmControl({ armed, mode, connected, sendCommand, cmdResult, statusTexts }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);       // null | { kind: 'arm' } | { kind: 'mode', target }
  const [pending, setPending] = useState(null);       // { kind, target, id, timedOut }

  const status = getStatus(pending, { armed, mode, cmdResult, statusTexts });
  const canOperate = connected && status.kind !== 'busy';

  // 斷線時一律收起選單與確認視窗
  useEffect(() => {
    if (connected) return undefined;
    const timer = setTimeout(() => { setMenuOpen(false); setConfirm(null); }, 0);
    return () => clearTimeout(timer);
  }, [connected]);

  // 等待飛控回應：5 秒沒變化就視為失敗；成功顯示 1.5 秒、失敗顯示 8 秒後清掉
  useEffect(() => {
    if (!pending) return undefined;
    const id = pending.id;
    let timer;
    if (status.kind === 'busy') {
      timer = setTimeout(() => setPending((p) => (p && p.id === id ? { ...p, timedOut: true } : p)), WAIT_MS);
    } else {
      timer = setTimeout(() => setPending((p) => (p && p.id === id ? null : p)), status.kind === 'ok' ? 1500 : 8000);
    }
    return () => clearTimeout(timer);
  }, [pending, status.kind]);

  const send = (kind, target) => {
    const id = newId();
    const payload = kind === 'mode' ? { cmd: 'set_mode', mode: target, id } : { cmd: kind, id };
    if (sendCommand(payload)) setPending({ kind, target, id, timedOut: false });
    else setPending({ kind, target, id, timedOut: true });
  };

  const onArmClick = () => {
    if (!canOperate) return;
    if (armed) send('disarm');
    else setConfirm({ kind: 'arm' });
  };

  const onPickMode = (m) => {
    setMenuOpen(false);
    if (m === String(mode).toUpperCase()) return;
    if (m === 'AUTO') setConfirm({ kind: 'mode', target: 'AUTO' });
    else send('mode', m);
  };

  const onConfirm = () => {
    const c = confirm;
    setConfirm(null);
    if (!c) return;
    if (c.kind === 'arm') send('arm');
    else send('mode', c.target);
  };
  const onCancel = () => setConfirm(null);

  const noticeTone = status.kind === 'fail' ? 'text-red-400' : status.kind === 'ok' ? 'text-green-400' : 'text-yellow-300';

  return (
    <>
      <div className="absolute top-[92px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 pointer-events-auto [text-shadow:0_0_4px_#000]">
        <div className="flex items-center gap-2">
          {/* 模式 */}
          <div className="relative">
            <button
              onClick={() => { if (canOperate) setMenuOpen((o) => !o); }}
              disabled={!canOperate}
              className={`h-8 px-3 flex items-center gap-1.5 rounded border border-cyan-800 bg-gray-950/55 backdrop-blur-sm text-sm font-bold text-cyan-300 enabled:cursor-pointer enabled:hover:bg-cyan-900/60 disabled:opacity-70 ${PRESS}`}
            >
              <span className="text-[10px] font-normal text-gray-400">MODE</span>
              {mode || '--'}
              {canOperate && <ChevronDown size={14} />}
            </button>
            {menuOpen && canOperate && (
              <div className="absolute top-full left-0 mt-1 min-w-full rounded border border-cyan-800 bg-gray-950/95 backdrop-blur-sm overflow-hidden">
                {MODES.map((m) => (
                  <button
                    key={m}
                    onClick={() => onPickMode(m)}
                    className={`block w-full px-3 py-1.5 text-left text-sm font-bold cursor-pointer hover:bg-cyan-900/70 ${
                      m === String(mode).toUpperCase() ? 'text-cyan-300 bg-cyan-900/40' : 'text-gray-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 解鎖狀態 */}
          <button
            onClick={onArmClick}
            disabled={!canOperate}
            title={armed ? '解除武裝（立即停止推進器）' : '解鎖（會先請你確認）'}
            className={`h-8 px-3 flex items-center gap-2 rounded border backdrop-blur-sm text-sm font-bold enabled:cursor-pointer disabled:opacity-70 ${PRESS} ${
              armed
                ? 'border-red-500 bg-red-600/60 text-white enabled:hover:bg-red-500/70'
                : 'border-green-600 bg-gray-950/55 text-green-400 enabled:hover:bg-green-900/50'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${armed ? 'bg-red-300' : 'bg-green-400'}`} />
            {armed ? 'ARMED' : 'DISARMED'}
          </button>
        </div>

        {/* 處理結果與失敗原因 */}
        {status.kind !== 'idle' && (
          <div className={`max-w-[420px] rounded bg-gray-950/70 px-3 py-1 text-center text-xs ${noticeTone}`}>
            <div className="font-bold">{status.text}</div>
            {status.kind === 'fail' && status.reasons.map((r, i) => (
              <div key={i} className="font-normal text-red-300">{r}</div>
            ))}
          </div>
        )}
        {!connected && <div className="text-xs text-red-400">連線中斷，控制已停用</div>}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'arm' ? '確定要解鎖嗎？' : '確定要切換到 AUTO 嗎？'}
        message={
          confirm?.kind === 'arm'
            ? '解鎖後推進器可以被控制並轉動。請確認螺旋槳附近沒有人、船已固定或水域安全。'
            : 'AUTO 模式下船會依照航點自動行駛。請確認航點正確、周圍水域安全。'
        }
        confirmLabel={confirm?.kind === 'arm' ? '解鎖' : '切換到 AUTO'}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </>
  );
}
