import { useEffect, useRef, type ReactNode } from 'react';

interface SheetProps {
  title: string;
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}

export default function Sheet({ title, labelledBy, onClose, children }: SheetProps) {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => {
      sectionRef.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, button')?.focus();
    }, 0);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', closeOnEscape);
      previousFocus?.focus();
    };
  }, [onClose]);

  return (
    <div className="overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        ref={sectionRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={title}
        tabIndex={-1}
      >
        {children}
      </section>
    </div>
  );
}
