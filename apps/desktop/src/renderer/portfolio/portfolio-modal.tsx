import { useEffect } from 'react';
import type { ReactNode } from 'react';

export function PortfolioModal({
  title,
  wide = false,
  children,
  onClose,
}: {
  title: string;
  wide?: boolean;
  children: ReactNode;
  onClose: () => void;
}): React.ReactElement {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="backdrop open pf-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={wide ? 'dialog wide pf-modal' : 'dialog pf-modal'}
      >
        <h3>{title}</h3>
        <div className="body">{children}</div>
      </section>
    </div>
  );
}

export function PortfolioConfirmModal({
  title,
  body,
  okLabel = '确认',
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  body: ReactNode;
  okLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}): React.ReactElement {
  return (
    <PortfolioModal title={title} onClose={onClose}>
      <div>{body}</div>
      <div className="foot">
        <button
          type="button"
          className="btn btn-secondary"
          aria-label="关闭对话框"
          onClick={onClose}
        >
          取消
        </button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {okLabel}
        </button>
      </div>
    </PortfolioModal>
  );
}
