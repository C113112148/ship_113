import { useEffect, useRef, useState } from 'react';

// 數字變動時，從目前顯示的值「滾動」到新的值（往上或往下都會）。
// 動畫中途如果目標又變了，會從當下顯示的值接續，不會跳回起點。
// 使用者系統若開啟「減少動態效果」，就直接顯示新值、不做動畫。
function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function useAnimatedNumber(target, duration = 450) {
  const [value, setValue] = useState(target);
  const valueRef = useRef(target); // 目前實際顯示的值（動畫起點）

  useEffect(() => {
    if (prefersReducedMotion() || valueRef.current === target) return undefined;

    const from = valueRef.current;
    const startTime = performance.now();
    let frame;

    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3); // 先快後慢
      const next = progress >= 1 ? target : from + (target - from) * eased;
      valueRef.current = next;
      setValue(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);

  return prefersReducedMotion() ? target : value;
}
