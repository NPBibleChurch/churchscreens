import * as React from 'react';

/** Planning Center tags as toggle pills. */
export function TagPicker({ label, tags, value, onChange, disabled }: { label: string; tags: { id: string; name: string; color?: string | null }[]; value: string[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <span className="body-strong">{label}</span>
      {tags.length ? (
        <div className="flex flex-wrap gap-2">
          {tags.map((t) => {
            const on = value.includes(t.id);
            return <button key={t.id} type="button" disabled={disabled} aria-pressed={on} onClick={() => toggle(t.id)} className={`caption rounded-full border px-3 py-1 ${on ? 'border-pine bg-pine-soft text-pine-ink' : 'border-line text-muted hover:bg-sunk'}`}>{t.name}</button>;
          })}
        </div>
      ) : <span className="caption text-faint">No tags in Planning Center yet.</span>}
    </div>
  );
}
