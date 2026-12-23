import { Dialog, dangerButtonClass, filledButtonClass, textButtonClass } from "./Dialog";

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, title, message, confirmLabel, destructive = false, onConfirm, onCancel }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={title}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={destructive ? dangerButtonClass : filledButtonClass} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm text-on-surface-variant">{message}</p>
    </Dialog>
  );
}
