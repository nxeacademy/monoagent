import React, { useState, useEffect, useCallback } from 'react';

interface SplitterProps {
  direction: 'horizontal' | 'vertical';
  onResize: (delta: number) => void;
  className?: string;
}

export const Splitter: React.FC<SplitterProps> = ({ direction, onResize, className = '' }) => {
  const [isDragging, setIsDragging] = useState(false);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    let prevPos = direction === 'horizontal' ? 0 : 0;
    let initialized = false;

    const handleMouseMove = (e: MouseEvent) => {
      const currentPos = direction === 'horizontal' ? e.clientX : e.clientY;
      if (!initialized) {
        prevPos = currentPos;
        initialized = true;
        return;
      }
      const delta = currentPos - prevPos;
      prevPos = currentPos;
      onResize(delta);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, direction, onResize]);

  if (direction === 'horizontal') {
    return (
      <div
        onMouseDown={handleMouseDown}
        className={`w-1 hover:w-1.5 transition-all cursor-col-resize select-none relative group z-30 shrink-0 ${
          isDragging ? 'bg-cyan-400 w-1.5 shadow-[0_0_12px_rgba(6,182,212,0.8)]' : 'bg-[#1e293b]/60 hover:bg-cyan-500/60'
        } ${className}`}
      >
        <div className="absolute inset-y-0 -left-1.5 -right-1.5 cursor-col-resize" />
      </div>
    );
  }

  return (
    <div
      onMouseDown={handleMouseDown}
      className={`h-1 hover:h-1.5 transition-all cursor-row-resize select-none relative group z-30 shrink-0 ${
        isDragging ? 'bg-cyan-400 h-1.5 shadow-[0_0_12px_rgba(6,182,212,0.8)]' : 'bg-[#1e293b]/60 hover:bg-cyan-500/60'
      } ${className}`}
    >
      <div className="absolute inset-x-0 -top-1.5 -bottom-1.5 cursor-row-resize" />
    </div>
  );
};

