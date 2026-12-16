# Personal Vercel preview

Import the vercel-demo branch of ajaygummalla20/morphUI as a separate Next.js project. Use the repository root, Node.js 24.x and the build settings in vercel.json. Keep deployment protection enabled. Do not attach a custom domain, client gateway, credentials or production environment variables.

This is a shared synthetic demo with a rule-based planner. Anyone with access may see prompts and changes on the same warm instance. Separate instances have independent SQLite databases and rate limits. Saved views can disappear between requests or after a restart. Simulated review history stays in local browser storage for up to 30 events per record. Anyone using that browser profile can see those simulated tasks. Signing out, session expiry or clearing site data removes them. They never create real approvals. Use sample data only. The Cloudflare deployment remains independent.

For a local smoke test after dependency installation, run `npx --no-install next build --webpack` then `MORPH_AUTH_MODE=demo MORPH_ALLOW_RULE_BASED_PLANNER=true MORPH_AI_PLANNER_ENABLED=false npx --no-install next start`. Open http://localhost:3000 and request “Show active policies grouped by product”. Check for sample policies and the temporary session label.
