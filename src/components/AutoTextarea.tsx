import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { TextareaHTMLAttributes } from 'react';

interface AutoTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  minRows?: number;
  maxHeightPx?: number;
}

/**
 * Controlled textarea that automatically grows vertically as text lengthens
 * (including when programmatically filled by AI Auto-Fill or Surprise Me).
 */
export const AutoTextarea = forwardRef<HTMLTextAreaElement, AutoTextareaProps>(
  function AutoTextarea({ minRows = 1, maxHeightPx = 320, className = '', value, style, ...rest }, ref) {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);

    useImperativeHandle(ref, () => innerRef.current as HTMLTextAreaElement);

    useEffect(() => {
      const el = innerRef.current;
      if (!el) return;
      el.style.height = 'auto';
      const nextHeight = Math.min(el.scrollHeight, maxHeightPx);
      el.style.height = `${nextHeight}px`;
      el.style.overflowY = el.scrollHeight > maxHeightPx ? 'auto' : 'hidden';
    }, [value, maxHeightPx]);

    return (
      <textarea
        ref={innerRef}
        rows={minRows}
        value={value}
        style={style}
        className={`resize-none ${className}`}
        {...rest}
      />
    );
  }
);
