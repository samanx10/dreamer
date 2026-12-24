# Mascot engine

Copied unchanged from [bloub](https://github.com/jeremy-prt/bloub) `src/bot/` at commit `b4bb3c1`,
MIT licensed (see `LICENSE` in this folder). Comments are in French, as upstream.

Framework-free and clock-free: `new BotEngine(...).sample(t)` is a pure function of time.
The numeric constants are measurements; do not round them. Dreamer-specific choices (triangle body,
grey/blue ribbons, montages) live outside this folder: `components/mascot/Mascot.tsx` and
`lib/mascot/montages.ts`. Keep this folder byte-identical to upstream so it can be re-synced.

Not copied: tests (vitest, upstream), Vue UI, export, i18n.
