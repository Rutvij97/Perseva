import { SETTINGS_CARD_SURFACE } from "@/lib/surfaces";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Check, ChevronRight, Copy, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";

export const SIMPLE_CARD = "ui-card py-2";
export const SIMPLE_BUTTONS = cn(
  "[&_.ui-button]:h-8 [&_.ui-button]:rounded-full [&_.ui-button]:border-0 [&_.ui-button]:px-3 [&_.ui-button]:text-[14px] [&_.ui-button]:font-normal",
  "[&_.ui-button:not(.ui-button-primary)]:bg-ink/5 [&_.ui-button:not(.ui-button-primary)]:text-ink [&_.ui-button:not(.ui-button-primary):enabled:hover]:bg-ink/10",
  "[&_.ui-button-primary]:bg-ink [&_.ui-button-primary]:text-app [&_.ui-button-primary:enabled:hover]:bg-ink/85",
);

/** The switch as drawn, for a row that is itself the control. */
export function SwitchFace({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={cn("block h-5 w-8 shrink-0 rounded-full p-0.5 transition-colors", on ? "bg-ink" : "bg-ink/[0.12] ring-1 ring-inset ring-ink/45")}>
      <span className={cn("block size-4 rounded-full transition-[translate,background-color] duration-(--motion) ease-out", on ? "translate-x-3 bg-app rtl:-translate-x-3" : "bg-white")} />
    </span>
  );
}

export function Switch({
  checked,
  className,
  ...props
}: Omit<ComponentProps<"button">, "children" | "role" | "aria-checked"> & { checked: boolean }) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={checked}
      className={cn("cursor-pointer rounded-full disabled:cursor-not-allowed disabled:opacity-50 touch:relative touch:before:absolute touch:before:-inset-x-2 touch:before:-inset-y-3", className)}
    >
      <SwitchFace on={checked} />
    </button>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn(SETTINGS_CARD_SURFACE, "p-4")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {title && <div className="text-[15px] font-semibold text-ink in-data-[settings-look=simple]:text-[14px] in-data-[settings-look=simple]:leading-5 in-data-[settings-look=simple]:font-medium">{title}</div>}
          {subtitle && <div className={cn(title && "mt-0.5", "text-[13px] leading-relaxed text-ink-secondary in-data-[settings-look=simple]:leading-[18px]")}>{subtitle}</div>}
        </div>
        {action}
      </div>
      {children && <div className={title || subtitle ? "mt-4" : undefined}>{children}</div>}
    </div>
  );
}

export function SettingRow({
  title,
  subtitle,
  children,
  message,
  className,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  message?: React.ReactNode;
  className?: string;
}) {
  const titleId = useId();
  return (
    <div role="group" aria-labelledby={titleId} className={cn("px-4 in-data-[settings-look=simple]:py-2.5", className)}>
      <div className="grid min-w-0 grid-cols-1 items-center gap-3 has-[>:last-child>[role=switch]:only-child]:grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6 in-data-[settings-look=simple]:flex in-data-[settings-look=simple]:min-h-6 in-data-[settings-look=simple]:flex-wrap in-data-[settings-look=simple]:gap-x-5 in-data-[settings-look=simple]:gap-y-2">
        <div className="min-w-0 in-data-[settings-look=simple]:flex in-data-[settings-look=simple]:min-w-[min(100%,9rem)] in-data-[settings-look=simple]:lg:min-w-[15rem] in-data-[settings-look=simple]:flex-1 in-data-[settings-look=simple]:flex-col in-data-[settings-look=simple]:gap-0.5">
          <div id={titleId} className="text-[14px] font-medium text-ink in-data-[settings-look=simple]:font-normal in-data-[settings-look=simple]:leading-5">{title}</div>
          {subtitle && <div className="mt-1 text-[12px] leading-relaxed text-pretty text-ink-secondary in-data-[settings-look=simple]:mt-0 in-data-[settings-look=simple]:text-[13px] in-data-[settings-look=simple]:leading-[18px]">{subtitle}</div>}
        </div>
        <div className="min-w-0 sm:max-w-[240px] in-data-[settings-look=simple]:ml-auto in-data-[settings-look=simple]:flex in-data-[settings-look=simple]:max-w-full in-data-[settings-look=simple]:shrink-0 in-data-[settings-look=simple]:items-center in-data-[settings-look=simple]:sm:max-w-none">{children}</div>
      </div>
      {message && <div className="mt-2 text-[12px]">{message}</div>}
    </div>
  );
}

export function SettingsGroup({ label, block, actions, footnote, children }: {
  label?: string;
  block?: string;
  actions?: ReactNode;
  footnote?: ReactNode;
  children: ReactNode;
}) {
  const labelId = useId();
  return (
    <section
      data-settings-block={block}
      aria-labelledby={label ? labelId : undefined}
      className="flex scroll-mt-4 flex-col gap-2 has-[>[data-settings-rows]:empty]:hidden"
    >
      {(label || actions) && (
        <div className="flex min-h-4 items-center justify-between gap-3 pl-4 pr-1">
          {label && <h3 id={labelId} className="text-[13px] leading-4 font-semibold text-ink-secondary">{label}</h3>}
          {actions}
        </div>
      )}
      {children}
      {footnote && <p className="-mt-0.5 pl-4 text-[12px] leading-4 text-ink-tertiary empty:hidden">{footnote}</p>}
    </section>
  );
}

export function SettingsRows({ children }: { children: ReactNode }) {
  return <div data-settings-rows="" className={cn(SIMPLE_CARD, "flex flex-col empty:hidden")}>{children}</div>;
}

export function SettingsDisclosureRow({ id, title, subtitle, trailing, block, open, onToggle, children }: {
  id: string;
  title: string;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  block?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const regionId = useId();
  return (
    <section data-settings-disclosure={id} data-settings-block={block} className="flex scroll-mt-4 flex-col gap-3">
      <div className={SIMPLE_CARD}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={regionId}
          onClick={onToggle}
          className="group flex w-full cursor-pointer flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 text-left"
        >
          <span className="flex min-w-[min(100%,9rem)] in-data-[settings-look=simple]:lg:min-w-[15rem] flex-1 flex-col gap-0.5">
            <span className="text-[14px] leading-5 text-ink">{title}</span>
            {subtitle && <span className="text-[13px] leading-[18px] text-ink-secondary">{subtitle}</span>}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-3">
            {trailing}
            <ChevronRight size={14} aria-hidden="true" className={cn("text-ink-secondary transition-transform motion-reduce:transition-none", open && "rotate-90")} />
          </span>
        </button>
      </div>
      <div id={regionId} hidden={!open} className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

export function CommandLine({ command, copyLabel = "Copy command" }: { command: string; copyLabel?: string }) {
  const { state, copy } = useCopyFeedback(command);

  return (
    <div className="flex items-center gap-2 rounded-lg bg-inset px-3 py-2">
      <code className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap font-mono text-[12px] text-ink">
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={state === "failed" ? t("common.copyFailed") : copyLabel}
        className="ui-icon-button shrink-0"
      >
        {state === "copied" ? <Check size={13} className="text-success" /> : state === "failed" ? <X size={13} className="text-danger" /> : <Copy size={13} />}
      </button>
    </div>
  );
}
