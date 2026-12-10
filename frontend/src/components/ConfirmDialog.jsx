import { useEffect, useRef, useState } from 'react';

// 確認視窗：用在「解鎖」「切換到 AUTO」這類會讓船動起來的操作。
// - 預設焦點在「取消」，按 Esc 也是取消
// - 「確認」鍵要等 delayMs 毫秒才能按，避免反射性連點
// - timeoutMs 毫秒內沒有操作就自動取消
function DialogBody({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, delayMs, timeoutMs }) {
  const [ready, setReady] = useState(delayMs <= 0);

  // 父元件每次重新渲染（遙測資料每秒更新很多次）都會產生新的 onCancel 函式；
  // 用 ref 記住最新的，才不會讓下面的計時器每次都被重設。
  const cancelRef = useRef(onCancel);
  useEffect(() => { cancelRef.current = onCancel; });

  useEffect(() => {
    const readyTimer = delayMs > 0 ? setTimeout(() => setReady(true), delayMs) : null;
    const closeTimer = setTimeout(() => cancelRef.current(), timeoutMs);
    const onKey = (e) => { if (e.key === 'Escape') cancelRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => {
      if (readyTimer) clearTimeout(readyTimer);
      clearTimeout(closeTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [delayMs, timeoutMs]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 pointer-events-auto">
      <div
        role="alertdialog"
        aria-modal="true"
        className="w-[360px] max-w-[90vw] rounded-lg border border-amber-500/70 bg-gray-950/95 p-5 shadow-[0_0_30px_rgba(245,158,11,0.35)]"
      >
        <h3 className="text-base font-bold text-amber-400 mb-2">⚠ {title}</h3>
        <p className="text-sm leading-relaxed text-gray-200 mb-5">{message}</p>
        <div className="flex justify-end gap-3">
          <button
            autoFocus
            onClick={onCancel}
            className="px-4 py-1.5 rounded border border-cyan-600 text-cyan-300 hover:bg-cyan-900/60 cursor-pointer transition-transform active:scale-90 motion-reduce:active:scale-100"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            disabled={!ready}
            className="px-4 py-1.5 rounded border border-amber-500 bg-amber-600/80 font-bold text-white hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-transform active:scale-90 motion-reduce:active:scale-100"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ConfirmDialog({
  open, title, message, confirmLabel = '確認', cancelLabel = '取消',
  onConfirm, onCancel, delayMs = 1000, timeoutMs = 10000,
}) {
  if (!open) return null;
  return (
    <DialogBody
      title={title} message={message}
      confirmLabel={confirmLabel} cancelLabel={cancelLabel}
      onConfirm={onConfirm} onCancel={onCancel}
      delayMs={delayMs} timeoutMs={timeoutMs}
    />
  );
}
