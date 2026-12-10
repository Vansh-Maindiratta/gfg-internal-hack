# Sprout — Student Finance

Sprout is a student budget and transaction tracker. The React/Vite client talks to an Express API backed by MongoDB/Mongoose. It supports email/password and Google sign-in, a monthly budget profile, savings activity, an income/expense ledger, UPI and bill OCR, PDF invoice extraction, CSV statement preview/import, and financial summaries.

## Architecture

```text
client/src/
  App.jsx, AuthPanel.jsx, Dashboard.jsx, Transactions.jsx, SmartInvest.jsx, api.js
server/src/
  config/         Passport Google OAuth setup
  controllers/    HTTP handlers for ledger, documents, and dashboard summary
  middleware/     JWT authentication
  models/         User, Profile, SavingsTransaction, Transaction
  repositories/   Ledger database queries
  routes/         Auth and transaction endpoints
  services/       Ledger rules, OCR, PDF extraction, document parsing, CSV parsing, and cash-flow forecasts
  index.js        Express app, profile and legacy savings endpoints
ml_service/       FastAPI savings-rate estimator, training script, and saved Linear Regression model
```

The ledger API derives the owner from the verified bearer token. Transaction amounts are accepted as rupees and stored as integer paise (`amountMinor`). Balances include paid records only and are derived from the opening balance plus paid income less paid expenses; editing and deleting a ledger entry therefore recomputes the result naturally. Unpaid invoices remain in history without reducing available balance. The old savings ledger remains separate.

The User model stores local and Google identity providers on one MongoDB user record. Legacy `googleId` and `authProvider` fields remain readable so existing IDs and users continue to work. Google sign-in requires a verified provider email before it can link to an existing email account. Existing users are upgraded when they next authenticate through Google; no user IDs are replaced.

## Requirements and setup

- Node.js 22.13 or newer (required by the PDF.js renderer used for scanned PDFs)
- MongoDB (Atlas or local)
- Google OAuth credentials only if Google sign-in is enabled
- An English Tesseract model at `server/eng.traineddata`, or internet access for Tesseract.js to download it on first OCR use

Copy `server/.env.example` to `server/.env` and configure:

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/student_finance
CLIENT_URL=http://localhost:5173
JWT_SECRET=replace-with-a-long-random-secret
PORT=5000
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://localhost:5000/api/auth/google/callback
```

Run the API and client in separate terminals:

```bash
cd server
npm install
npm run dev
```

```bash
cd client
npm install
npm run dev
```

Vite uses `http://localhost:5000` by default. Set `client/.env` with `VITE_API_URL` to point it at a deployed API. The server creates MongoDB indexes from the Mongoose schemas at startup. No data migration is required for existing users; ledger transactions are stored in a new collection. Existing profiles receive a zero opening balance by default.

## Authentication endpoints

- `POST /api/auth/register` — `{ "name": "Aanya Sharma", "email": "aanya@example.com", "password": "..." }`
- `POST /api/auth/login` — `{ "email": "aanya@example.com", "password": "..." }`
- `GET /api/auth/me` — bearer token required
- `GET /api/auth/google` and `GET /api/auth/google/callback` — configured OAuth flow
- `POST /api/auth/logout` — client token is cleared; JWTs expire after seven days

Successful register/login responses contain `{ "token", "user" }`. Passwords are bcrypt hashed and omitted from normal user queries.

## Profile and legacy savings endpoints

- `GET /api/profile` and `POST /api/profile` — authenticated budget profile. Amount fields include `allowance`, `stipend`, `fixedBills`, `savingsGoal`, and optional `openingBalance`, all in rupees.
- `GET /api/savings` and `POST /api/savings` — authenticated savings deposit/withdrawal ledger. Its POST body is `{ "type": "deposit" | "withdrawal", "amount": 500, "note": "Monthly savings" }`; the response includes transaction and derived savings balance.

The savings model/API from the starter is retained in the server as a separate ledger and savings balance is computed from its deposits and withdrawals. The new income/expense ledger is the source for dashboard balance and spending summaries.

## Finance ledger API

All routes require `Authorization: Bearer <token>`.

- `POST /api/transactions` — create `{ amount, type, category, description, merchant, transactionDate, transactionTime, paymentMethod, transactionReference, paymentStatus, source, notes }`. `amount` is a positive rupee amount with up to two decimal places; `type` is `income` or `expense`; payment status is `paid`, `unpaid`, or `unknown`. Responds `201 { "transaction": ... }`.
- `GET /api/transactions?page=1&limit=20&type=expense&category=Food&from=YYYY-MM-DD&to=YYYY-MM-DD&search=cafe` — paginated list `{ transactions, page, limit, total, pages }`.
- `GET /api/transactions/:id` — one owned transaction.
- `PATCH /api/transactions/:id` — update supplied transaction fields using the same validation as creation.
- `DELETE /api/transactions/:id` — deletes an owned transaction and returns `204`.
- `POST /api/transactions/extract` — multipart field `file`; accepts PNG, JPEG, WebP, or PDF up to 10 MB. Returns classified, partially extracted fields and raw OCR/text; never creates a transaction.
- `POST /api/transactions/csv/preview` — multipart field `file`, CSV only, up to 5 MB and 500 rows. Returns headers, row cells, suggested column mappings, ambiguous mappings, and a preview. The `balance` column is never suggested as the transaction amount.
- `POST /api/transactions/csv/duplicates` — JSON `{ "transactions": [...] }`; returns per-row likely duplicate candidates based on reference, or matching user/date/type/amount and merchant. Heuristic matches are warnings, not silently discarded.
- `POST /api/transactions/csv/import` — JSON `{ "transactions": [...] }`, up to 500 selected rows. Each row passes through the same transaction service and validation as manual entry. Response includes per-row successes and failures.
- `GET /api/dashboard/summary` — authenticated lifetime and current-month totals, current balance, monthly budget remainder, daily safe-to-spend estimate, and category spending.
- `GET /api/finance/cash-flow` — authenticated current balance, month totals/net cash flow, daily safe-to-spend and today's spend, forecast, runway, health indicator, and actual/projected chart series.
- `GET /api/investment/overview` — authenticated profile income, paid ledger totals, available balance, savings ledger, unpaid obligations, model estimate, and model evaluation.
- `POST /api/investment/recommend` — authenticated liquidity check using current records plus risk preference, duration, and emergency-fund target (`riskPreference`, `horizonMonths`, `emergencyMonths`).
- `POST /api/investment/simulate` — authenticated monthly contribution scenario (`categoryId`, `monthlyContribution`, `durationMonths`, `annualRate`) with total contributions, estimated value/gain, and a month-wise series.
- `GET /api/micro-savings/rules` — authenticated settings, savings balance, this month's automatic deposits, streak progress, and recent deposit/skip activity. Evaluates completed low-spend days when the endpoint is read.
- `PUT /api/micro-savings/rules` — authenticated partial update of rule settings (`roundUpsEnabled`, `roundUpIncrement`, `streakRewardsEnabled`, `dailySpendLimit`, `streakDays`, `streakReward`, `monthlyCap`, `cashSafetyFloor`, and `timezone`). Both automatic rules start paused.

The cash-flow endpoint uses the authenticated user's paid ledger (and legacy ledger rows with no payment-status field). The balance is opening balance plus all-time paid income less all-time paid expenses and net savings allocations; monthly net cash flow is reported separately. A seven-day history window is required before showing spending forecasts. Forecast spending is the average daily expense over the observed portion of the last 30 days. The current profile's fixed bills are reserved, less paid current-month Housing, Education, and Health expenses to reduce double counting. No scheduled-income or scheduled-expense model exists, so confirmed upcoming income is zero and no unrecorded future values are assumed. The page shows two graphs: actual balance history with a 30-day projected balance line, and grouped daily income/expense bars with an average-expense reference line. These outputs are estimates, not guarantees.

Micro-savings round-ups run after a paid expense is created or imported. Streaks count completed dates in the saved user timezone; dates with no recorded expenses count as qualifying. There is no background scheduler, so streak evaluation catches up on the next transaction or micro-savings status request. The monthly cap applies to gross automatic deposits only; manual savings activity does not consume it. Automatic deposits and manual savings ledger balances are deducted from available cash, and the cap/cash-floor reservations are atomic per user's rule document. Round-ups link to their source expense and are reversed with a unique adjustment entry if the expense is later changed or deleted. A reversal does not reopen the monthly cap. Savings are in-app ledger allocations only; no money moves outside Sprout.

Uploads are held in memory only and discarded after processing. Tesseract.js performs English image OCR and OCR of rendered scanned PDF pages. PDF.js extracts embedded PDF text first, handles up to 12 pages, and uses `@napi-rs/canvas` to render pages only when the text layer is empty. The structured document parser classifies UPI receipts, bills, and other financial documents; it prioritizes labelled paid/grand-total/amount-due values, excludes subtotal/tax/discount/prior-balance lines from the payable total, and returns partial fields instead of requiring payment-success wording. Invoice payment status stays `unpaid` or `unknown` until reviewed. `csv-parse` handles quoted values, commas in descriptions, common delimiters, BOMs, and Windows-1252 fallback. Ambiguous CSV mappings are exposed for user correction before import. OCR does not return uncalibrated confidence scores.

## Notes and limitations

- The API’s auth token is stored in browser local storage by the existing client.
- OCR performance depends on server CPU and the English Tesseract model. The parser targets English-language documents and common UPI/bill layouts; unclear scans and unusual layouts need manual correction. The UI preview is the confirmation step before saving or importing.
- CSV dates in ambiguous numeric formats are interpreted day-first (common Indian bank statement format); check the preview before import. The importer is capped at 500 transactions per batch.
- Month-to-date totals use the server’s local calendar. Safe-to-spend is a planning estimate based on profile income, fixed bills, recorded monthly expenses, and days remaining; it is not investment advice.
- Google OAuth needs valid client credentials and a callback URL registered in Google Cloud. Without those values, password auth remains available and the Google button returns a configuration message.

### Smart Invest and local ML service

Smart Invest uses the existing profile, paid transaction ledger, savings ledger, and unpaid expense records. It adds no collections or tables. Its liquidity check keeps the savings estimate separate from actual cash, reserves the remaining fixed-bill budget and unpaid expenses, and requires a configurable emergency-fund buffer. The existing savings ledger is counted toward that buffer because Sprout does not yet store a separate emergency-fund designation; treat the buffer as an estimate. Suggested monthly allocations are capped by the lowest of the model estimate, the existing profile budget headroom, and cash after obligations.

The root `student_spending (1).csv` has 1,000 profile rows and no time series. The unnamed index column is discarded; missing values, duplicate rows, and invalid negative financial amounts are checked during training. Savings is derived as monthly income plus aid less the recurring expense categories. Tuition is excluded because the dataset does not say whether its amount is monthly, term-based, or annual. The currency is also unspecified. The Linear Regression predicts a savings rate from financial-aid share and normalized expense-category mix, avoiding raw target inputs; the app treats the profile stipend as a proxy for supplemental aid and scales that rate by the student's own total profile income in rupees. Training-target tails are clipped at the training split's 1st and 99th percentiles; held-out labels stay unchanged. The held-out score is shown in the UI. If it is poor, the page labels the estimate experimental and shows the existing budget calculation separately.

Set up and start the model service in a third terminal:

```bash
cd ml_service
python -m venv .venv
# Windows PowerShell
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python train_model.py
uvicorn main:app --host 127.0.0.1 --port 8001
```

`python train_model.py` retrains from the root CSV and writes `ml_service/models/student_savings.joblib` and `ml_service/models/metrics.json`. The Express API proxies only the authenticated student's financial features to `http://127.0.0.1:8001`; set `ML_SERVICE_URL` if the local service uses another address. If the model service is offline, actual balances and the simulator still load, while prediction-based eligibility stays unavailable.

The simulator assumes end-of-month contributions and monthly compounding. Scenario rates are educational inputs only, not market data or return forecasts. A SIP is a recurring investment method, not an asset category. Index funds are market-linked; liquid funds can fluctuate; digital gold has price, platform, and custody risks; recurring deposits follow provider-specific interest and withdrawal terms.

## Build check

```bash
cd client
npm run build
```
