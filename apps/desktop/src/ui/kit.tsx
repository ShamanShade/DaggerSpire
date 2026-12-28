/** Small UI kit used by every screen: buttons, fields, panels, modals, tabs, badges, toasts. */
import { createContext, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { X, ChevronDown, Search, Loader2 } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'subtle' | 'hope' | 'fear'; size?: 'sm' | 'md' | 'lg'; icon?: ReactNode; busy?: boolean };
export function Button({ variant = 'subtle', size = 'md', icon, busy, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap',
        size === 'sm' && 'h-7 px-2.5 text-xs pointer-coarse:h-9',
        size === 'md' && 'h-9 px-3.5 text-sm pointer-coarse:h-10',
        size === 'lg' && 'h-11 px-5 text-base',
        variant === 'primary' && 'bg-accent text-accent-ink hover:brightness-110 shadow-sm',
        variant === 'subtle' && 'bg-panel2 text-ink border border-line hover:border-accent/60',
        variant === 'ghost' && 'text-muted hover:text-ink hover:bg-panel2',
        variant === 'danger' && 'bg-danger/90 text-white hover:bg-danger',
        variant === 'hope' && 'bg-hope text-black hover:brightness-110',
        variant === 'fear' && 'bg-fear text-white hover:brightness-110',
        className,
      )}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...rest} title={label} aria-label={label} className={cx('inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted pointer-coarse:size-10 hover:bg-panel2 hover:text-ink disabled:opacity-40', className)}>
      {children}
    </button>
  );
}

export const inputCls = 'w-full rounded-lg border border-line bg-bg2 px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none';
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, 'h-9', className)} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(inputCls, 'min-h-20 resize-y', className)} />;
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cx('relative', className)}>
      <select {...p} className={cx(inputCls, 'h-9 appearance-none py-0! pr-8')}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 size-4 text-muted" />
    </div>
  );
}
export function NumberInput({ value, onChange, min, max, className }: { value: number; onChange: (n: number) => void; min?: number; max?: number; className?: string }) {
  return (
    <Input
      type="number"
      value={Number.isFinite(value) ? value : 0}
      min={min}
      max={max}
      className={cx('w-20 text-center', className)}
      onChange={(e) => {
        let n = Number(e.target.value);
        if (!Number.isFinite(n)) n = 0;
        if (min !== undefined) n = Math.max(min, n);
        if (max !== undefined) n = Math.min(max, n);
        onChange(n);
      }}
    />
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block space-y-1', className)}>
      <span className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</span>
      {children}
      {hint && <span className="block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (s: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="absolute left-2.5 top-2.5 size-4 text-faint" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-8" />
    </div>
  );
}

export function Panel({ title, actions, children, className, bodyClass }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx('rounded-xl border border-line bg-panel shadow-[var(--shadow)]', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          <div className="flex items-center gap-1">{actions}</div>
        </header>
      )}
      <div className={cx('p-4', bodyClass)}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, icon }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-center gap-3">
        {icon && <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">{icon}</div>}
        <div>
          <h1 className="text-2xl font-bold text-ink">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'hope' | 'fear' | 'danger' | 'ok' | 'gm'; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold',
        tone === 'neutral' && 'bg-panel2 text-muted border border-line',
        tone === 'accent' && 'bg-accent/15 text-accent',
        tone === 'hope' && 'bg-hope/20 text-hope',
        tone === 'fear' && 'bg-fear/20 text-fear',
        tone === 'danger' && 'bg-danger/15 text-danger',
        tone === 'ok' && 'bg-ok/15 text-ok',
        tone === 'gm' && 'bg-fear/15 text-fear border border-fear/30',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line p-10 text-center">
      {icon && <div className="text-faint">{icon}</div>}
      <div className="font-display text-lg text-ink">{title}</div>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean | 'xl' }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('pop flex max-h-full w-full flex-col rounded-2xl border border-line bg-panel shadow-2xl', wide === 'xl' ? 'max-w-5xl' : wide ? 'max-w-3xl' : 'max-w-lg')}>
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </header>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { id: T; label: ReactNode; hidden?: boolean }[]; value: T; onChange: (t: T) => void; className?: string }) {
  return (
    <div className={cx('flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]', className)}>
      {tabs.filter((t) => !t.hidden).map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={cx('-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors', value === t.id ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink')}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-line')}
      >
        <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow transition-all', checked ? 'left-4.5' : 'left-0.5')} />
      </button>
      <span>
        <span className="block text-sm text-ink">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** A row of checkable boxes for trackers (HP, Stress, Hope, Armor). */
export function Pips({ total, marked, onChange, tone = 'accent', label, disabled, crossed = 0 }: { total: number; marked: number; onChange?: (n: number) => void; tone?: 'accent' | 'hope' | 'danger' | 'fear' | 'muted'; label?: string; disabled?: boolean; crossed?: number }) {
  const colors = { accent: 'bg-accent border-accent', hope: 'bg-hope border-hope', danger: 'bg-danger border-danger', fear: 'bg-fear border-fear', muted: 'bg-muted border-muted' };
  return (
    <div className="flex flex-wrap gap-1" aria-label={label}>
      {Array.from({ length: total + crossed }, (_, i) => {
        const isCrossed = i >= total;
        const on = i < marked;
        return (
          <button
            key={i}
            disabled={disabled || isCrossed || !onChange}
            title={isCrossed ? 'Scarred' : `${label ?? ''} ${i + 1}`}
            onClick={() => onChange?.(on && i === marked - 1 ? i : i + 1)}
            className={cx('size-5 rounded-md border transition-all', onChange && !disabled && 'pointer-coarse:size-8', on ? colors[tone] : 'border-line bg-bg2 hover:border-muted', isCrossed && 'opacity-40 line-through bg-[repeating-linear-gradient(45deg,var(--border)_0_2px,transparent_2px_5px)]')}
          />
        );
      })}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'hope' | 'fear' | 'accent' }) {
  return (
    <div className="rounded-xl border border-line bg-bg2 px-3 py-2 text-center">
      <div className="text-[10px] font-semibold uppercase tracking-widest text-muted">{label}</div>
      <div className={cx('font-display text-2xl font-bold', tone === 'hope' && 'text-hope', tone === 'fear' && 'text-fear', tone === 'accent' && 'text-accent')}>{value}</div>
      {sub && <div className="text-[11px] text-faint">{sub}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ toasts & confirm

type Toast = { id: number; text: string; tone: 'info' | 'error' | 'ok' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
type ConfirmOpts = { title: string; body?: ReactNode; confirm?: string; danger?: boolean; typeToConfirm?: string };

export function Feedback({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirm, setConfirm] = useState<(ConfirmOpts & { resolve: (b: boolean) => void }) | null>(null);
  const [typed, setTyped] = useState('');
  const n = useRef(0);
  const toast = (text: string, tone: Toast['tone'] = 'info') => {
    const id = ++n.current;
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3500);
  };
  const ask = (o: ConfirmOpts) => new Promise<boolean>((resolve) => (setTyped(''), setConfirm({ ...o, resolve })));
  const close = (v: boolean) => {
    confirm?.resolve(v);
    setConfirm(null);
  };
  return (
    <ToastCtx.Provider value={toast}>
      <ConfirmCtx.Provider value={ask}>
        {children}
        <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
          {toasts.map((t) => (
            <div key={t.id} className={cx('pop pointer-events-auto max-w-sm rounded-xl border px-4 py-3 text-sm shadow-xl', t.tone === 'error' ? 'border-danger/50 bg-panel text-danger' : t.tone === 'ok' ? 'border-ok/50 bg-panel text-ink' : 'border-line bg-panel text-ink')}>
              {t.text}
            </div>
          ))}
        </div>
        <Modal
          open={!!confirm}
          onClose={() => close(false)}
          title={confirm?.title}
          footer={
            <>
              <Button onClick={() => close(false)}>Cancel</Button>
              <Button variant={confirm?.danger ? 'danger' : 'primary'} disabled={!!confirm?.typeToConfirm && typed !== confirm.typeToConfirm} onClick={() => close(true)}>
                {confirm?.confirm ?? 'Confirm'}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-muted">
            {confirm?.body}
            {confirm?.typeToConfirm && (
              <Field label={<>Type <b className="text-ink">{confirm.typeToConfirm}</b> to confirm</>}>
                <Input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
              </Field>
            )}
          </div>
        </Modal>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);
export const useConfirm = () => useContext(ConfirmCtx);

/** Runs an async action with a busy flag and toasts errors. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const out = await fn();
      if (success) toast(success, 'ok');
      return out;
    } catch (e) {
      toast((e as Error).message || 'Something went wrong.', 'error');
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

export function Avatar({ name, url, size = 32, online }: { name: string; url?: string | null; size?: number; online?: boolean }) {
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt="" className="size-full rounded-full object-cover" />
      ) : (
        <div className="flex size-full items-center justify-center rounded-full bg-accent/20 font-semibold text-accent" style={{ fontSize: size * 0.38 }}>
          {initials}
        </div>
      )}
      {online !== undefined && <span className={cx('absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-panel', online ? 'bg-ok' : 'bg-faint')} />}
    </div>
  );
}

export const timeAgo = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString();
};
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
