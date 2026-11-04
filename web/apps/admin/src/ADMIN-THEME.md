# Authenticated admin theme

The workspace follows the supplied public pages: deep purple canvas, lavender
text and charts, gold actions, translucent-looking gradient panels and subtle
background particles. Business data, navigation and role checks remain unchanged.

`useAdminTheme` sets `data-admin-workspace` only while an authenticated shell is
mounted. `admin-theme.css` scopes the palette to the admin portal plus that flag,
including dialogs and toasts outside the shell DOM. Cleanup restores the public
login, landing and recovery pages. Reduced-motion disables the background drift.

Shared component CSS exposes optional semantic tokens for primary and selected
foregrounds, panel surfaces, modal overlays, switches and select arrows. All
fallbacks preserve the original light theme used by the branch portal. `--ink`
remains the heading/chart-text color; selected backgrounds use `--solid-bg` so
light headings do not produce white-on-white selected controls.

Validation covers route cleanup, existing admin/component suites, real-data
read-only browser checks, desktop, 375px mobile and landscape, modal keyboard
navigation and color contrast. No transaction or settings data is changed.
