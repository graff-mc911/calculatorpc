import { useState, type CSSProperties } from 'react';
import { Share2 } from 'lucide-react';
import { useToastContext } from '../../contexts/ToastContext';
import { SHARE_MESSAGE, shareFile, type ShareInput } from '../../lib/share';

/**
 * «Поділитися»: builds the file on tap, opens the system share sheet, or saves the file
 * when sharing files is not supported. Shows the outcome as a toast.
 */
export function ShareButton({
  make,
  label = 'Поділитися',
  className = 'm-btn',
  disabled,
  style,
}: {
  make: () => Promise<ShareInput>;
  label?: string;
  className?: string;
  disabled?: boolean;
  style?: CSSProperties;
}) {
  const { showSuccess, showError } = useToastContext();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      style={style}
      disabled={disabled || busy}
      onClick={async () => {
        setBusy(true);
        try {
          const outcome = await shareFile(await make());
          if (SHARE_MESSAGE[outcome]) showSuccess(SHARE_MESSAGE[outcome]);
        } catch (e) {
          showError((e as Error).message === 'NO_WORKS' ? 'Для акта додайте роботи з кількістю й ціною' : 'Не вдалося підготувати файл');
        } finally {
          setBusy(false);
        }
      }}
    >
      <Share2 size={16} /> {busy ? 'Готуємо…' : label}
    </button>
  );
}
