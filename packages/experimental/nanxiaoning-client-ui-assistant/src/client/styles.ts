/**
 * Inline styles shared by the assistant surfaces. Plain objects keep the
 * package free of a CSS pipeline and new dependencies.
 *
 * @module @nanxiaoning/dsh-client-ui-assistant/client
 */

import type { CSSProperties } from 'react'

/** Shared style tokens. */
export const styles = {
  bar: {
    display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '2px 8px',
    border: '1px solid #cbd5e1', borderRadius: '999px', background: '#fff', cursor: 'pointer',
    font: '12px/1.4 system-ui, sans-serif', color: '#334155',
  },
  label: { fontWeight: 600, color: '#0f172a' },
  count: { padding: '0 4px', borderRadius: '999px', background: '#f1f5f9' },
  taskBody: { display: 'flex', flexDirection: 'column', gap: '12px', padding: '12px', font: '13px/1.5 system-ui, sans-serif' },
  empty: { margin: 0, color: '#64748b' },
  heading: { margin: 0, fontSize: '15px' },
  sectionHeading: { margin: '0 0 6px', fontSize: '13px', color: '#475569' },
  card: { border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '6px' },
  title: { margin: 0, fontSize: '14px' },
  summary: { margin: 0, color: '#475569' },
  meta: { margin: 0, color: '#64748b', fontSize: '12px' },
  list: { margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' },
  inlineList: { display: 'flex', flexWrap: 'wrap', gap: '6px', margin: 0, padding: 0, listStyle: 'none' },
  step: { display: 'flex', flexDirection: 'column', gap: '2px' },
  stepLine: { display: 'flex', gap: '8px', alignItems: 'baseline' },
  stepStatus: { color: '#64748b', fontSize: '12px' },
  footer: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' },
  button: {
    padding: '4px 10px', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#fff',
    cursor: 'pointer', font: '12px/1.4 system-ui, sans-serif',
  },
  primary: {
    padding: '4px 10px', border: '1px solid #2b6cb0', borderRadius: '6px', background: '#2b6cb0',
    color: '#fff', cursor: 'pointer', font: '12px/1.4 system-ui, sans-serif',
  },
  disabled: { opacity: 0.55, cursor: 'not-allowed' },
  status: { margin: 0, color: '#0f766e', fontSize: '12px' },
  error: { margin: 0, color: '#b91c1c', fontSize: '12px' },
  body: { display: 'flex', flexDirection: 'column', gap: '6px', font: '13px/1.5 system-ui, sans-serif' },
  tag: { padding: '0 6px', borderRadius: '999px', background: '#eff6ff', color: '#1d4ed8', fontSize: '11px' },
} satisfies Record<string, CSSProperties>
