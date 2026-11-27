# Split

A free bill-splitting app you add to your phone's home screen. No account, no password, and your friends don't need the app.

**Live:** https://nicoandronowicz.github.io/split-app/

## What it does

- Add an expense in two steps. It can stay on its own or go into a group (a trip, a flat).
- Split equally, by custom amounts, or by item (for example, wine only for the people who drank).
- Handle several people paying different amounts for the same bill.
- Mix currencies in a group (some in USD, some in ARS). Debts stay separate per currency, never converted.
- Settle up with a short plan of who pays whom. Every number has a "why" receipt, and if the plan changes you see exactly what changed and because of which expense.
- Works offline. Everything is stored on your phone. Pull down to sync shared groups.
- Share a group by link. Changes sync between phones, end-to-end encrypted: the relay only sees scrambled data.
- English and Spanish, picked from your phone's language.

## Develop

```bash
npm install
npm run dev     # http://localhost:5173/split-app/
npm test        # money math tests
npm run build
```

- `src/money.ts`: all the math (splits, balances, settle-up plan), pure and tested.
- `src/model.ts`: app state, saved in the browser (IndexedDB).
- `src/ui/`: screens and sheets (Preact).
- `design/`: the HTML design explorations and the clickable prototype this app is built from.
