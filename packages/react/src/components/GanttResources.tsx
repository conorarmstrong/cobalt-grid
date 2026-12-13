'use client';

import React, { useMemo } from 'react';
import { isWorkingDay, resourceLoad, type ResourceAssignment, type WorkCalendar } from '@cobalt-grid/core';
import type { Translate } from './grid/locale.js';

const DAY_MS = 86_400_000;
const BAR_AREA = 34;

export interface GanttResourcesProps {
  assignments: ResourceAssignment[];
  calendar?: WorkCalendar;
  /** The first day drawn, as milliseconds. */
  minMs: number;
  totalDays: number;
  pxPerDay: number;
  t: Translate;
}

/** The load of each resource, a day at a time. A day over the hours a working day holds is drawn in red. */
export default function GanttResources({ assignments, calendar, minMs, totalDays, pxPerDay, t }: GanttResourcesProps) {
  const loads = useMemo(() => resourceLoad(assignments, calendar), [assignments, calendar]);
  const capacity = calendar?.hoursPerDay && calendar.hoursPerDay > 0 ? calendar.hoursPerDay : 8;
  const firstDay = Math.round(minMs / DAY_MS);
  const scale = Math.max(capacity, ...loads.map((l) => l.peak)) * 1.1;
  if (loads.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={t('ganttResources')}
      data-resource-load
      style={{ display: 'flex', borderTop: '2px solid var(--cg-border-strong, rgba(148,163,184,0.28))', maxHeight: 260, overflow: 'hidden' }}
    >
      <div style={{ width: 310, flexShrink: 0, background: 'var(--cg-surface, #121724)', borderRight: '2px solid var(--cg-border-strong, rgba(148,163,184,0.28))', overflowY: 'auto' }}>
        <div style={{ height: 28, padding: '0 10px', display: 'flex', alignItems: 'center', fontSize: 11.5, fontWeight: 700 }}>{t('ganttResources')}</div>
        {loads.map((l) => (
          <div
            key={l.resource}
            data-resource-name={l.resource}
            style={{ height: 40, padding: '0 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, borderBottom: '1px solid var(--cg-border)' }}
          >
            <span>{l.resource}</span>
            <span style={{ color: l.overloaded.length > 0 ? 'var(--cg-danger, #f43f5e)' : 'var(--cg-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
              {l.overloaded.length > 0 ? `${t('ganttOverloaded')} · ` : ''}
              {t('ganttPeakHours', { n: Math.round(l.peak * 10) / 10 })}
            </span>
          </div>
        ))}
      </div>
      <div style={{ flex: 1, overflow: 'auto' }}>
        <div style={{ width: totalDays * pxPerDay, minWidth: '100%', position: 'relative' }}>
          <div style={{ height: 28 }} />
          {loads.map((l) => {
            const by = new Map(l.days.map((d) => [d.day, d.hours]));
            return (
              <div key={l.resource} data-resource-row={l.resource} style={{ position: 'relative', height: 40, borderBottom: '1px solid var(--cg-border)' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 3 + (capacity / scale) * BAR_AREA,
                    borderTop: '1px dashed var(--cg-border-strong, rgba(148,163,184,0.5))',
                  }}
                />
                {Array.from({ length: totalDays }, (_, i) => {
                  const day = firstDay + i;
                  const hours = by.get(day);
                  if (!hours) return null;
                  const over = hours > capacity + 1e-9;
                  return (
                    <div
                      key={i}
                      data-load-day={day}
                      data-hours={hours}
                      data-over={over ? 'true' : undefined}
                      title={t('ganttLoadTitle', { resource: l.resource, hours: Math.round(hours * 10) / 10 })}
                      style={{
                        position: 'absolute',
                        left: i * pxPerDay + 1,
                        width: Math.max(2, pxPerDay - 2),
                        bottom: 3,
                        height: Math.max(2, (hours / scale) * BAR_AREA),
                        borderRadius: 2,
                        background: over ? 'var(--cg-danger, #f43f5e)' : isWorkingDay(day, calendar) ? 'var(--cg-accent, #6366f1)' : 'var(--cg-text-muted, #94a3b8)',
                      }}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
