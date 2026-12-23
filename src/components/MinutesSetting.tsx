import { useEffect, useRef, useState } from "react";

import { api, useStore, type ConfigStatus } from "@/state/store";

export function MinutesSetting({ id, min, max, parse, change, read, words }: {
  id: string;
  min: number;
  max: number;
  parse: (value: string) => { ok: true; minutes: number } | { ok: false };
  change: (minutes: number) => object;
  read: (config: ConfigStatus | null) => number;
  words: { label: string; minutes: string; help: string; range: string; error: string };
}) {
  const { state, dispatch } = useStore();
  const confirmedMinutes = read(state.config);
  const [value, setValue] = useState(String(confirmedMinutes));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);

  useEffect(() => {
    if (!dirty) setValue(String(confirmedMinutes));
  }, [confirmedMinutes, dirty]);

  const save = async () => {
    if (!dirty || saveInFlight.current) return;
    const parsed = parse(value);
    if (!parsed.ok) {
      setError(words.range);
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    try {
      const config: ConfigStatus = await api("/api/config", {
        method: "PUT",
        body: JSON.stringify(change(parsed.minutes)),
      });
      dispatch({ type: "configStatus", config });
      setValue(String(read(config)));
      setDirty(false);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : words.error);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium text-ink">
        {words.label}
      </label>
      <div
        className="ui-field flex max-w-[220px] items-center p-0"
      >
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step={1}
          inputMode="numeric"
          value={value}
          disabled={saving}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error ${id}-help` : `${id}-help`}
          onChange={(event) => {
            setValue(event.target.value);
            setDirty(true);
            setError("");
          }}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-[14px] tabular-nums text-ink focus:outline-none"
        />
        <span className="pr-3 text-[13px] text-ink-secondary">{words.minutes}</span>
      </div>
      <p id={`${id}-help`} className="text-[12px] leading-relaxed text-ink-secondary">
        {words.help}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[12px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
