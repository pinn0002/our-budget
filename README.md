# Our Budget

A private budgeting and bill-splitting app for two people. You add it to your iPhone home screens like a regular app.

- **Your data is end-to-end encrypted.** Each expense is encrypted on your phone with AES-256-GCM, using a key made from your shared passphrase, before it's saved or synced. Supabase only ever stores scrambled data.
- **Nothing gets linked.** No cards, no banks, no Splitwise. You type expenses in or scan a receipt.
- **Receipt scanning happens on your phone.** The photo never gets uploaded anywhere.
- **Face ID unlock.** You enter the passphrase once on each phone and use Face ID after that (needs iOS 18 or newer).
- **A percentage plan each.** Split your take-home pay into essentials, wants, investments and savings. Home shows what you have left to spend and a bar for each part, and each phone shows its owner's plan. Shared costs count by each person's share. Changing a plan doesn't change earlier months.
- **One number on Home.** Above those bars, then who owes whom and your latest expenses. Details are under Money, in four parts: Expenses, Budget, Settle up and Savings.
- **Quick add.** Type the amount, tap a category, tap Add. It assumes today, paid by you, split 50/50. Anything else is under *More options*.
- **Splitting is built in.** Mark each expense as shared (50/50 or a custom split) or personal. The app keeps a running "who owes whom" total and lets you record payments to settle up.
- **Split bills.** One receipt with both your things on it? Choose *For → Separate items* and type each person's part, tax included. Anything left is shared 50/50.
- **Refunds.** Open the purchase and tap *Add a refund*. It lowers the month you bought it in and updates who owes whom. If the money came back in a later month, that month's Expenses list shows it too, for tracking only.
- **Projects (Money → Budget).** Track what home improvement, plants and so on have cost. A project is yours, your partner's, or joint (split equally), and still counts in your monthly spending.
- **Daily reminder.** A notification at 9pm, or any time you pick (optional, see below).
- **Fitness.** A 2027 workout plan with weights and reps, habits, a weekly barbell you both fill, check-ins, progress charts and quarterly goals. Apple Watch workouts can check themselves off (optional, see below).
- **Gifts.** Tick *Gift: hide from…* on an expense and your partner's app never shows it, not even in the totals.
- **USD and INR.** Enter expenses in either currency. Budgets and totals show in USD, using the daily rate or a fixed rate you set.
- **Limits (optional).** One shared limit for the month, or limits per category.
- **Recurring expenses.** Rent and subscriptions are added automatically each month. You can edit any month's amount.
- **Import from a CSV (Settings → Import expenses).** Bring in a spreadsheet or a bank download. You check every line first, anything already imported is skipped, and you can undo your last import.
- **Income & savings (Money → Savings).**
  - **Paychecks:** each one has the full pay stub breakdown (gross, 401k, taxes, health insurance, other deductions, take-home, employer match). Regular paychecks are added automatically, monthly or every 2 weeks, and any single one can be edited.
  - **Extra income:** added separately for each of you.
  - **Savings:** log transfers to brokerage, savings and India investments. The 401k and employer match from paychecks count automatically.
  - **Summary:** monthly cash flow (take-home − spending − savings = left over), savings rate, and net worth over time from the account balances you enter.

> **Trying the new layout:** the copy at `/simple/` uses your real budget, next to the current app. Run on your own computer (`localhost`), the app opens with sample data instead and can't sync. See [`js/env.js`](js/env.js).

## What each service can see

| Service | What it gets | What it can't see |
|---|---|---|
| GitHub Pages | The app's code (it's the web host) | Any of your data |
| Supabase | A random household id, record ids, timestamps, encrypted data | Amounts, names, categories, descriptions, anything else |
| Supabase, only if you turn on the reminder | Each phone's notification address, time zone and reminder time | Anything about your spending |
| Supabase, only if you connect an Apple Watch | When each workout ended, plus minutes, calories and type if you send them, **readable until that person next opens the app**, then deleted | Your budget, weights, reps, check-ins and goals |
| Apple's notification service, same | That a notification was sent to your phone | Its text (it's sent empty; the words are stored on your phone) |
| frankfurter.dev | A request for the USD/INR rate, once a day | Anything about you |
| cdn.jsdelivr.net | A download of the scanner engine, the first time you scan | Your receipt photos |

> ⚠️ **If you both forget the passphrase, the data can't be recovered.** Write it down somewhere safe, and export a backup now and then (Settings → Backup).

---

## Setup (about 15 minutes, once)

### Step 1: Create the sync database (Supabase, free)

1. Go to <https://supabase.com>, sign up, and click **New project**. Choose any name, a strong database password (you won't need it again), and a nearby region.
2. When the project is ready, open **SQL Editor → New query**, paste everything from [`supabase/setup.sql`](supabase/setup.sql), and click **Run**. It should say "Success".
3. Go to **Project Settings → API Keys** (or **Settings → API**) and keep two values handy:
   - the **Project URL** (`https://xxxx.supabase.co`)
   - the **publishable** key (`sb_publishable_…`), or the legacy **anon public** key (`eyJ…`).
   ❌ Never use the `service_role` or secret key.

### Step 2: Put the app online (GitHub Pages, free)

1. Sign up at <https://github.com> and click **New repository**. Name it something like `our-budget`. A **public** repo is required for free GitHub Pages; that's fine because the repo only holds code, never data or keys.
2. Click **uploading an existing file** and drag in everything inside this `our-budget` folder (`index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, and the `js`, `icons`, and `supabase` folders). Click **Commit changes**.
3. Go to **Settings → Pages**, set Source to **Deploy from a branch**, choose `main` / `(root)`, and click **Save**.
4. After about a minute, your app is live at `https://YOUR-USERNAME.github.io/our-budget/`.

### Step 3: First phone

1. Open the link in **Safari** on your iPhone.
2. Tap the **Share** button, then **Add to Home Screen**, then open **Our Budget** from the home screen.
3. Tap **Start a new household**, then enter your name and choose a passphrase. Open **Sync between our phones** and paste the Project URL and key.
4. When it asks, turn on **Face ID**.

### Step 4: Second phone

1. On the first phone, go to **Settings → Invite partner → Copy code** and send the code to your partner (a text message is fine).
2. **Tell your partner the passphrase in person or by phone**, not in the same message as the code.
3. Your partner opens the link in Safari, adds it to their Home Screen, taps **Join my partner's household**, pastes the code and the passphrase, and picks their name.

That's it. Changes sync within a few seconds whenever the app is open.

---

## Updating an app you already use

Your data isn't in these files, so replacing them doesn't touch it. **Don't** use *Remove from this phone*, and don't delete the Home Screen icon.

1. In the app: **Settings → Backup → Export encrypted backup**, and save the file.
2. On GitHub, open your repo → **Add file → Upload files**, and drag in everything inside this folder, replacing the old files. Click **Commit changes**.
3. Wait about 2 minutes. On **both** phones, close the app fully and open it again. You should see a **Fitness** tab, and **Projects** under *Money → Budget*. Update both phones before adding anything new, because the old version doesn't understand it.

To undo, put the old files back. Entries stay, but the old version ignores refunds and shows split bills as 50/50.

## Daily reminder (optional, about 5 minutes)

1. In Supabase, open **SQL Editor → New query**, paste everything from [`supabase/reminders.sql`](supabase/reminders.sql), and click **Run**. It only adds new tables.
2. Open **Edge Functions → Deploy a new function → Via Editor**. Name it exactly `reminders`, replace the sample code with everything from [`supabase/functions/reminders/index.ts`](supabase/functions/reminders/index.ts), and deploy.
3. In that function's settings, turn **off** *Verify JWT*, and save.
4. On each phone, open the app from its Home Screen icon: **Settings → Daily reminder → Turn on**, tap **Allow**, then **Send a test**.

The reminder can arrive up to 5 minutes after the time you pick. It follows your phone's time zone once you open the app after travelling.

## Fitness: bring in your plan

On **one** phone, open **Fitness → Import plan file** and choose your plan file (`life-os-plan.json`). It syncs to the other phone.

**Never upload the plan file to GitHub.** This repo is public, and the file holds your personal goals. Once imported, the goals are encrypted like everything else.

The workout routine itself (exercises, sets, dates) is in `js/plan.js`.

## Apple Watch (optional)

A web app can't read the Apple Watch directly, so an iPhone Shortcut tells it when a workout ends.

**Once, in Supabase:**

1. **SQL Editor → New query**: paste everything from [`supabase/watch.sql`](supabase/watch.sql) and click **Run**. It only adds new tables.
2. Deploy the `reminders` function exactly as in steps 2 and 3 of "Daily reminder" above. The reminder and the Watch share it. **If you deployed it before, replace its code with the new version.** Keep *Verify JWT* off.

**On each phone:**

3. In the app, open **Fitness → Today → Apple Watch** (at the bottom) → **Create my link**, then follow the steps shown there. Each person uses their own link.

This checks off the workout. Bringing in minutes and calories too needs the free *Actions* app (iOS 26), because Apple's own Shortcuts app can't read workouts. If the phone is locked or offline when you finish, the numbers or the check mark may not arrive, and you can always tick it yourself.

## Tips

- **Going out with friends who use Splitwise:** add one expense for just *your* share (for example, "Dinner w/ friends (our share)" for $40) and split it between you two as usual. Settle up with your friends in Splitwise as you normally would.
- **One of you paid for the other's personal thing:** set *Paid by* to the person who paid and *For* to the other person. The app adds it to the settle-up balance.
- **Recurring bill was different this month:** open that month's expense (it has a 🔁) and change the amount. Future months still use the usual amount.
- **Balances are all-time.** Settle-up totals carry across months until you record a payment.
- **The app locks itself** after 3 minutes in the background.

## Importing a CSV

**Settings → Import expenses → Import from a CSV file.** The file is read on your phone and never uploaded. **Don't put your CSV files in this GitHub repo**, because it's public.

- **Needed columns:** Description (or Expense), Amount, and Date or Month. A row with only a month is dated the 1st.
- **Optional columns:** Category, For (`Both` or a name), Paid by, Card, Currency (`USD` or `INR`).
- **Returns:** use a negative amount. To tie a return to its purchase instead, open the purchase and tap *Add a refund*.
- **Card payments** in bank downloads start unticked, because the purchases already count.

## Running it on your Mac (for testing)

```bash
cd our-budget && python3 -m http.server 8080
```

Then open <http://localhost:8080>. Tap **Try a demo with sample data** to explore. The demo passphrase is `demo-passphrase`.

Run the math tests with `npm test` (needs Node 20+).

## How the security works

- **The key:** your passphrase is stretched with PBKDF2-SHA256 (600,000 rounds), salted with your random household id, into a 256-bit AES key. The passphrase is never stored anywhere.
- **Each record:** every record (expense, category, and so on) is encrypted separately with AES-GCM, using a fresh random IV and the record id as associated data. On this phone, the IndexedDB copy is the same encrypted data.
- **While unlocked:** decrypted data exists only in memory. Locking the app, or leaving it in the background for 3 minutes, wipes the key from memory.
- **Face ID:** this uses a passkey with the WebAuthn **PRF** extension. The passkey produces a secret only after Face ID succeeds, and that secret unlocks a copy of the data key stored on this phone.
- **Supabase access:** row-level security only returns rows for the 48-character random household id the phone sends. Deletes are disabled, and deleted items sync as encrypted "tombstones".
- **Browser protection:** a strict Content-Security-Policy only allows the app's own code, the scanner engine, Supabase, and the exchange-rate API.
