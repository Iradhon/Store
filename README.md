# Storefront

React and Vite provide the storefront and admin interface. A Node.js and Express API now owns account sessions, authorization, catalog changes, account data, order reads, and fulfillment updates. Supabase Auth, Postgres, Row Level Security, and Storage remain the data services; the browser no longer connects to Supabase directly.

Checkout remains deliberately disabled. This migration does not add a payment provider, create orders, or charge customers. Guest carts stay in the browser; signed-in customer carts are stored under their account and both are checked against current server product prices and stock.

## Local setup

1. Install Node.js 20.19+ or 22.12+, then install workspace packages:

   ```powershell
   npm install
   ```

2. Copy `.env.example` to `.env` in the project root. `VITE_API_BASE_URL=/api` uses Vite's same-origin proxy during development.

3. Copy `server/.env.example` to `server/.env` and set:
   - `CLIENT_URL=http://localhost:5173`
   - `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from the Supabase project
   - `CSRF_SECRET` to a fresh random secret of at least 32 characters

   Do not put the Supabase key in a `VITE_*` variable. Do not configure a Supabase service-role key; requests use the signed-in user's JWT so database RLS remains active.

4. In Supabase Auth URL Configuration, allow `http://localhost:5173/auth` for development. Set production site and redirect URLs before sending production confirmation and password reset emails.

5. Apply outstanding migrations only after reviewing the linked project's migration history and schema:

   ```powershell
   npx supabase login
   npx supabase link --project-ref zrmffqbxyfzwncutqzxu
   npx supabase migration list
   npx supabase db push
   ```

   The new `20261030000000_server_api_access.sql` migration exposes only categories with published products to the storefront and gives admins permission to update only order fulfillment status. Do not reset a database or mark migrations applied without checking existing data.

6. Start the client and API together:

   ```powershell
   npm run dev
   ```

   Use `npm run dev:client` or `npm run dev:server` to start one process. The API health endpoint is `/api/health`.

## Admin setup

Create and confirm an operator account, then promote its profile from the Supabase SQL Editor using the verified Auth user ID:

```sql
update public.profiles
set role = 'admin'
where id = '<auth-user-uuid>';
```

The role is never accepted from browser input. Admin APIs check the profile role and database policies enforce the same restriction.

## Deployment notes

- Build both applications with `npm run build`; run the API using `npm start`.
- Deploy the Vite `dist/` output as the frontend and the `server/` workspace as the API.
- In production, serve `/api` through the same site or a same-site reverse proxy so HttpOnly cookies and CSRF checks work predictably. Set `CLIENT_URL` to the exact frontend origin and `NODE_ENV=production`.
- Configure HTTPS, Supabase Auth email delivery and redirects, secrets, database backups, monitoring, and a rollback plan before launch.
- The API does not expose order creation. Choose the payment provider, sales market, currency, tax, shipping, refund, and inventory reservation rules before implementing checkout and verified payment webhooks.

## Verification

```powershell
npm run lint
npm run build
npm test --workspace=server
npm audit
```
