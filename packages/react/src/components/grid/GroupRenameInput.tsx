import React from 'react';
import type { GroupHeaderOptions, GroupHeaderParams } from './groupHeaders.js';

/** The box that edits a group header's name. Enter keeps the text, Escape leaves it, leaving the box keeps it. */
export function GroupRenameInput({ value, label, done }: { value: string; label: string; done: (text: string | null) => void }) {
  return (
    <input
      className="cg-header-rename"
      autoFocus
      defaultValue={value}
      aria-label={label}
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') done(e.currentTarget.value);
        else if (e.key === 'Escape') done(null);
      }}
      onBlur={(e) => done(e.currentTarget.value)}
    />
  );
}

/** The content of a group header cell when the grid is given `groupHeaders`: the rename box, the custom component or the icon, name and arrow. */
export function GroupBandContent({
  options,
  params,
  chevron,
  renaming,
  label,
  done,
}: {
  options: GroupHeaderOptions;
  params: GroupHeaderParams;
  chevron: React.ReactNode;
  renaming: boolean;
  label: string;
  done: (text: string | null) => void;
}) {
  if (renaming) return <GroupRenameInput value={params.name} label={label} done={done} />;
  if (options.render) return <>{options.render({ ...params, chevron })}</>;
  return (
    <>
      {options.icon && (
        <span className="cg-header-icon" aria-hidden="true">
          {options.icon(params)}
        </span>
      )}
      <span className="cg-header-label">{params.name}</span>
      {chevron}
    </>
  );
}
