/**
 * Styles for the mail demo. Black, greys and white, with teal for the one live accent.
 * Scoped to .mail-demo, so the demos app and the website can both draw it.
 */
export const MAIL_CSS = `
.mail-demo { --mail-bg: #0e1012; --mail-panel: #14171a; --mail-line: #262b30; --mail-text: #eceeef; --mail-muted: #9aa2a8; --mail-accent: #2ec4b6; --mail-accent-soft: rgba(46, 196, 182, 0.16); }
.mail-demo .cg-root.cg-root { --cg-accent: #2ec4b6; --cg-accent-soft: rgba(46, 196, 182, 0.16); --cg-row-selected: rgba(46, 196, 182, 0.16); --cg-range-bg: rgba(46, 196, 182, 0.08); --cg-bg: #0e1012; --cg-surface: #14171a; --cg-border: #262b30; --cg-border-strong: #3a4148; --cg-text: #eceeef; --cg-text-muted: #9aa2a8; --cg-row-hover: #1a1e22; --cg-group-bg: #181c20; --cg-header-bg: #14171a; --cg-row-stripe: #0e1012; --cg-pinned-bg: #14171a; border: 0; border-radius: 0; }
.mail-frame { display: flex; height: 640px; border: 1px solid var(--mail-line); border-radius: 10px; overflow: hidden; background: var(--mail-bg); color: var(--mail-text); }
.mail-folders { flex: 0 0 236px; display: flex; flex-direction: column; border-right: 1px solid var(--mail-line); min-width: 0; }
.mail-list { flex: 0 0 420px; display: flex; flex-direction: column; border-right: 1px solid var(--mail-line); min-width: 0; }
.mail-reading { position: relative; flex: 1 1 0; min-width: 0; overflow: auto; background: var(--mail-panel); }
.mail-pane-head { flex: none; display: flex; align-items: center; gap: 8px; min-height: 46px; padding: 8px 12px; border-bottom: 1px solid var(--mail-line); background: var(--mail-panel); flex-wrap: wrap; }
.mail-pane-head h3 { margin: 0; font-size: 13.5px; font-weight: 640; letter-spacing: 0.01em; }
.mail-pane-head .mail-sub { font-size: 12px; color: var(--mail-muted); }
.mail-tools { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; width: 100%; }
.mail-search { flex: 1 1 120px; min-width: 0; height: 28px; padding: 0 9px; font: inherit; font-size: 12.5px; color: var(--mail-text); background: var(--mail-bg); border: 1px solid #3a4148; border-radius: 6px; }
.mail-search:focus-visible, .mail-btn:focus-visible, .mail-act:focus-visible, .mail-thread-item:focus-visible { outline: 2px solid var(--mail-accent); outline-offset: 1px; }
.mail-btn { height: 28px; padding: 0 10px; font: inherit; font-size: 12px; font-weight: 520; color: var(--mail-text); background: #1b1f23; border: 1px solid #3a4148; border-radius: 6px; cursor: pointer; white-space: nowrap; }
.mail-btn:hover:not(:disabled) { border-color: #5b656d; }
.mail-btn[aria-pressed='true'] { background: var(--mail-accent); border-color: transparent; color: #04201d; }
.mail-btn:disabled { opacity: 0.4; cursor: default; }
.mail-grid { flex: 1 1 auto; min-height: 0; }
.mail-folders .cg-row { cursor: default; }
.mail-folders .mail-active { background: var(--mail-accent-soft); }
.mail-unread .mail-name, .mail-unread .mail-sender, .mail-unread .mail-subject { font-weight: 700; color: #fff; }
.mail-folder-cell { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; }
.mail-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.mail-badge { flex: none; min-width: 20px; padding: 0 6px; height: 18px; line-height: 18px; text-align: center; font-size: 11px; font-weight: 640; font-variant-numeric: tabular-nums; color: #04201d; background: var(--mail-accent); border-radius: 9px; }
.mail-msg { position: relative; display: flex; flex-direction: column; justify-content: center; gap: 3px; width: 100%; min-width: 0; padding: 4px 2px; }
.mail-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.mail-sender { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.mail-date { flex: none; font-size: 11.5px; color: var(--mail-muted); font-variant-numeric: tabular-nums; }
.mail-unread .mail-date { color: var(--mail-accent); font-weight: 640; }
.mail-subject { flex: none; max-width: 62%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.mail-preview { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--mail-muted); }
.mail-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: transparent; }
.mail-unread .mail-dot { background: var(--mail-accent); }
.mail-icon { flex: none; width: 13px; height: 13px; color: var(--mail-muted); }
.mail-flag-on { color: var(--mail-accent); }
.mail-count { flex: none; font-size: 11px; padding: 0 5px; border: 1px solid #3a4148; border-radius: 8px; color: var(--mail-muted); }
.mail-actions { position: absolute; top: 1px; right: 0; display: flex; opacity: 0; pointer-events: none; gap: 2px; padding: 2px; background: #1f2428; border: 1px solid #3a4148; border-radius: 6px; }
.cg-row:hover .mail-actions, .mail-msg:focus-within .mail-actions { opacity: 1; pointer-events: auto; }
.mail-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.mail-reading:focus-visible { outline: 2px solid var(--mail-accent); outline-offset: -2px; }
.mail-act { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 22px; padding: 0; color: var(--mail-text); background: transparent; border: 0; border-radius: 4px; cursor: pointer; }
.mail-act:hover { background: #343b41; }
.mail-act svg { width: 14px; height: 14px; }
.mail-list .mail-current { box-shadow: inset 3px 0 0 var(--mail-accent); background: var(--mail-accent-soft); }
.mail-group { display: flex; align-items: center; gap: 8px; width: 100%; height: 100%; padding: 0 12px; font: inherit; font-size: 11.5px; font-weight: 640; letter-spacing: 0.06em; text-transform: uppercase; color: var(--mail-muted); background: #181c20; border: 0; cursor: pointer; text-align: left; }
.mail-group:hover { color: var(--mail-text); }
.mail-group .mail-chev { display: inline-block; transition: transform 0.12s; }
.mail-group[aria-expanded='true'] .mail-chev { transform: rotate(90deg); }
.mail-group .mail-n { margin-left: auto; font-weight: 520; letter-spacing: 0; font-variant-numeric: tabular-nums; }
.mail-thread { padding: 4px 8px 6px 38px; }
.mail-thread-item { display: flex; align-items: center; gap: 8px; width: 100%; height: 38px; padding: 0 8px; font: inherit; font-size: 12.5px; color: var(--mail-text); background: transparent; border: 0; border-bottom: 1px solid var(--mail-line); cursor: pointer; text-align: left; }
.mail-thread-item:hover { background: #1a1e22; }
.mail-thread-item[aria-current='true'] { background: var(--mail-accent-soft); }
.mail-thread-item .mail-sender { flex: 0 0 38%; }
.mail-empty { display: flex; align-items: center; justify-content: center; height: 100%; padding: 24px; color: var(--mail-muted); font-size: 13px; text-align: center; }
.mail-read { padding: 20px 24px 28px; }
.mail-read h2 { margin: 0 0 12px; font-size: 19px; line-height: 1.3; letter-spacing: -0.01em; }
.mail-from { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; padding-bottom: 14px; border-bottom: 1px solid var(--mail-line); }
.mail-avatar { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border-radius: 50%; font-size: 13px; font-weight: 700; color: #04201d; background: var(--mail-accent); }
.mail-from strong { display: block; font-size: 13.5px; }
.mail-from span:not(.mail-avatar) { font-size: 12px; color: var(--mail-muted); }
.mail-body p { margin: 0 0 12px; font-size: 13.5px; line-height: 1.6; color: #d6dadc; white-space: pre-line; }
.mail-files { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.mail-file { padding: 6px 10px; font-size: 12px; color: var(--mail-text); border: 1px solid #3a4148; border-radius: 6px; background: #1b1f23; }
.mail-read-tools { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 16px; }
.mail-frame { position: relative; }
.mail-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mail-menu, .mail-back, .mail-scrim { display: none; }
@media (max-width: 1100px) {
  .mail-folders { position: absolute; z-index: 5; top: 0; bottom: 0; left: 0; width: 260px; background: var(--mail-bg); visibility: hidden; }
  .mail-drawer-open .mail-folders { visibility: visible; box-shadow: 6px 0 24px rgba(0, 0, 0, 0.5); }
  .mail-drawer-open .mail-scrim { display: block; position: absolute; z-index: 4; inset: 0; background: rgba(0, 0, 0, 0.5); }
  .mail-menu { display: inline-flex; align-items: center; justify-content: center; width: 32px; padding: 0; }
  .mail-menu svg { width: 16px; height: 16px; }
  .mail-list { flex: 0 0 340px; }
}
@media (max-width: 760px) {
  .mail-list { flex: 1 1 100%; border-right: 0; }
  .mail-reading { position: absolute; z-index: 3; inset: 0; visibility: hidden; }
  .mail-show-read .mail-reading { visibility: visible; }
  .mail-show-read .mail-list { visibility: hidden; }
  .mail-back { display: inline-flex; align-items: center; margin: 10px 12px 0; }
  .mail-read { padding: 14px 16px 24px; }
}
`;
