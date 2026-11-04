# Public admin pages

`LandingPage` and `LoginPage` port the supplied `index 2.html` and `masuk 1.html`
without redesigning their layout, palette, copy or holographic chart formations.
The source animation formulas live in `landing-scene.js` and `login-scene.js`.

Integration changes:

- Anonymous `/` renders the landing page. Authenticated `/` retains the dashboard,
  existing search filters and role-aware shell. Other protected URLs still require login.
- `/masuk` submits through `useSesi().masuk`, with the existing API client,
  host-only session cookie and server error handling. `/lupa` retains password recovery.
- HTML links point to application routes. Logos and Three.js r128 are self-hosted
  under `public/holographic`; the original Three.js MIT license is included.
  Typography uses the existing local Plus Jakarta Sans variable font.
- Reference CSS is scoped by `html[data-public-page]` and mounted only with the
  page. A route change disposes WebGL resources, animation frames, listeners and
  observers. DOM scroll effects and login remain usable without WebGL.

Validation: `NODE_ENV=test npm run test --workspace @grahita/admin`,
`npm run typecheck --workspace @grahita/admin`, and
`npm run build --workspace @grahita/admin` from `web/`.
Browser verification covers desktop/mobile, scroll, password visibility, failed
and successful login, recovery navigation and production CSP.
