# PulseRelay web

Dashboard for the PulseRelay API: React 19, TypeScript and Tailwind CSS 4, built with Vite.

```bash
npm install
npm run dev     # http://localhost:5173, proxies /api to http://localhost:5050
npm test        # Vitest + Testing Library
npm run build
```

Set `VITE_API_URL` if the API runs somewhere other than the dev proxy.

## Layout

- `src/App.tsx` holds the session, loads workspace data (retrying once with a refreshed token after a 401) and renders the sidebar.
- `src/pages/` has one file per screen: login, overview, send a test, templates, deliveries, API keys.
- `src/components/ui.tsx` has the shared buttons, inputs, sections and status badge.
- `src/lib/api.ts` is the typed API client.

Colors and fonts are Tailwind theme tokens in `src/index.css` (`ink`, `line`, `signal` and so on), so components don't hardcode hex values.
