# Sprout — Student Finance

A small starter app for student budget onboarding. A student enters their monthly income, fixed bills, and savings target. The server validates and saves the profile in MongoDB Atlas. This first version contains the onboarding task only.

## Project structure

```text
client/
  index.html
  package.json
  src/
    App.jsx
    main.jsx
    styles.css
server/
  .env.example
  package.json
  src/
    index.js
.gitignore
README.md
```

## Requirements

- Node.js 20 or newer
- A MongoDB Atlas cluster and database user

## Configure MongoDB Atlas

1. Create a database and database user in MongoDB Atlas.
2. In Atlas Network Access, allow the IP address of the computer running the server.
3. Copy `server/.env.example` to `server/.env` and replace the example URI values with your Atlas connection string. Keep the database name `student_finance` or choose a different name in the URI.
4. Do not commit `server/.env`; it is ignored by Git.

## Run the app

Open two terminals from the project root.

In the first terminal:

```bash
cd server
npm install
npm run dev
```

In the second terminal:

```bash
cd client
npm install
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`. The server listens on port `5000` by default. To use another server URL, create `client/.env` with `VITE_API_URL=http://localhost:5000` and replace the value as needed.

## Deploy the client to Vercel

Create a Vercel project for this repository and set its **Root Directory** to `client`. Use `npm run build` as the build command and `dist` as the output directory. The client build is also available locally with `cd client && npm run build`.

The API is a separate Express app in `server/`; deploy it separately and set the Vercel project's `VITE_API_URL` environment variable to the deployed API's base URL. The API must allow requests from the deployed client origin.

## API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Reports that the API is running and whether MongoDB is connected. |
| `POST` | `/api/profile` | Creates or updates a student profile using the email address as its identifier. |
| `GET` | `/api/transactions` | Returns the signed-in user's savings balance and latest 100 transactions. Requires a bearer token. |
| `POST` | `/api/transactions` | Adds or removes money from the signed-in user's savings. Requires a bearer token. |

### `POST /api/transactions` body

```json
{
  "type": "deposit",
  "amount": 500,
  "note": "Monthly savings"
}
```

Use `type: "withdrawal"` to remove money. Amounts are whole rupees from ₹1 to ₹10,000,000, and a withdrawal cannot exceed the recorded savings balance. Transaction history is stored per authenticated user in MongoDB.

### `POST /api/profile` body

```json
{
  "name": "Aanya Sharma",
  "email": "aanya@college.edu",
  "allowance": 8000,
  "stipend": 2000,
  "fixedBills": 4500,
  "savingsGoal": 1000
}
```

All amount fields are non-negative numbers in Indian rupees. `stipend` can be zero. A successful request returns the saved profile and its creation/update timestamps. If the same email is submitted again, the existing profile is updated.

## Notes

- The app uses React and Vite in `client/`, and Express, Mongoose, and dotenv in `server/`.
- MongoDB stores one profile per email address. The server creates the collection and indexes when it first connects.
- The form uses rupees and currently provides only a simple profile setup. Expense tracking, forecasting, savings rules, and investment simulations are future features.
- This is a learning starter, not a production financial service. It does not include authentication or investment advice.
