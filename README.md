# EarningStrat

A minimal weekly US earnings calendar powered by Financial Modeling Prep.

## Local setup

Install dependencies:

```bash
pnpm install
```

Create your local environment file:

```bash
cp .env.example .env.local
```

Then edit `.env.local`:

```bash
FMP_API_KEY=your_real_financialmodelingprep_api_key
```

Run locally:

```bash
pnpm dev
```

## Vercel environment variables

Add the API key to each Vercel environment where you want the app to run:

```bash
vercel env add FMP_API_KEY development
vercel env add FMP_API_KEY preview
vercel env add FMP_API_KEY production
```

After adding or changing Vercel env vars, redeploy the app.
