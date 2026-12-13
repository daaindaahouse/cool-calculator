# cool-calculator

A small static site of calculators for The Kingdoms of Chaos, one per tab:

- **Attack calculator**: paste your own province page and a "Spy on Province"
  result, tick the units and bonuses that apply, and it shows raw values, bonus
  multipliers, morale and the final attack and defence.
- **Magic calculator**: pick a spell, set WPA, mana and modifiers for both
  sides, and it shows the exact chance the cast succeeds, check by check. Dispel
  and Cleanse also show the chance a spell is removed.
- **Thievery calculator**: set TPA and modifiers for both sides and it shows the
  exact success chance of every operation.

The Magic and Thievery tabs can chart the chance against any one input.
Everything is kept in the browser's local storage.

No build step: `index.html`, `style.css` and the `.js` files are served as they
are. Unit stats and bonus figures live in the constants at the top of `app.js`;
spell, operation and modifier figures at the top of `odds.js`.

## Sharing SOPs

The page can share the latest "Spy on Province" for each province with a few
people. Reports are stored by a small Cloudflare Worker (`worker/`), keyed by
kingdom number and province name, and protected by a shared passphrase.

To deploy the Worker (once):

    cd worker
    npx wrangler login
    npx wrangler kv namespace create SOPS    # put the printed id in wrangler.toml
    npx wrangler secret put PASSPHRASE
    npx wrangler deploy

Then set `SHARE_URL` in `app.js` to the Worker's address. Each person opens
"Sync" on the page and enters the passphrase once.

For local testing, put `PASSPHRASE=something` in `worker/.dev.vars` and run
`npx wrangler dev`.
