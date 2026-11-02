# Frontend and backend migration report

## 1. Original architecture

The project was a React 19, Vite, and TypeScript single page store. Browser code accessed Supabase Auth, Postgres, and Storage directly. Cart state was browser-local, and authenticated account and admin screens queried Supabase from the client.

## 2. New architecture

- React/Vite remains the frontend and calls a same-origin REST API through `src/services/api.ts`.
- `server/` is a Node.js 20.19+ and Express 5 TypeScript workspace.
- Supabase Auth, Postgres, Row Level Security, and Storage remain the data services, as required by the migration brief. No MongoDB was introduced.
- Supabase requests are made by the API with the caller's user JWT. No service-role key is used or required.
- Checkout and payment processing remain disabled. The API does not create orders or fabricate payment states.

## 3. Files created

- `server/src/`: Express app, environment validation, Supabase client, typed database access, middleware, API routes, and server entry point.
- `server/test/validators.test.ts`: request validation tests.
- `server/.env.example`: server-only configuration template.
- `src/services/api.ts`, `src/services/orderService.ts`, `src/types/api.ts`, and `src/types/json.ts`: centralized API transport and response types.
- `supabase/migrations/20261030000000_server_api_access.sql`: public category reads, admin fulfillment-only order updates, and persistent account carts.
- `MIGRATION_REPORT.md`: this report.

## 4. Files modified

- Root `package.json` and `package-lock.json` now define the frontend/server workspace, scripts, and updated dependencies; `.env.example`, `.gitignore`, `vite.config.ts`, and `README.md` cover local development and deployment.
- `src/App.tsx`, auth/cart/order/wishlist contexts, product services, and the account, catalog, category, customer, dashboard, order, product detail, and cart components now use the API.
- Removed the browser Supabase client `src/lib/supabase.ts` and obsolete frontend Supabase database types `src/types/database.ts`.

## 5. Dependencies

- Added server dependencies: Express, Supabase JS, CORS, Helmet, cookie-parser, express-rate-limit, Multer, Zod, and dotenv, with TypeScript tooling and type packages.
- Added root `concurrently` for the combined development command.
- Removed `@supabase/supabase-js` from the browser workspace and moved it to `server/`.
- Updated Vite to 8.3.3. The full `npm audit` reports zero vulnerabilities.

## 6. Database changes

The new local migration:

- Allows storefront roles to read categories only when they contain a published product.
- Permits admins to update only `orders.fulfillment_status`.
- Creates account-owned `cart_items` with RLS, product publication checks, and quantity bounds of 1–99.

The migration has **not** been pushed to the linked Supabase project. Review its remote migration history, then apply it with the steps in `README.md`. Existing account data is preserved.

## 7. API endpoints

- **Health:** `GET /api/health`.
- **Auth:** `GET /api/auth/csrf`, `GET /api/auth/me`, `POST /api/auth/signup`, `/login`, `/session`, `/password-reset`, `/logout`, `PUT /api/auth/password`, `PATCH /api/auth/profile`.
- **Storefront:** `GET /api/products`, `GET /api/products/:id`, `GET /api/categories`, `POST /api/cart/validate`.
- **Account cart:** `GET /api/account/cart`, `POST /api/account/cart/sync`, `PUT /api/account/cart`, `DELETE /api/account/cart`, `DELETE /api/account/cart/items/:productId`.
- **Addresses:** `GET` and `POST /api/account/addresses`, `PUT` and `DELETE /api/account/addresses/:id`, `POST /api/account/addresses/default`.
- **Wishlist:** `GET` and `POST /api/account/wishlist`, `DELETE /api/account/wishlist/:productId`.
- **Products and categories (admin):** paginated `GET /api/admin/products`, `POST /api/admin/products`, `PUT` and `DELETE /api/admin/products/:id`; category list/create/update/delete under `/api/admin/categories`; image upload and delete under `/api/admin/product-images`.
- **Orders:** owner-scoped `GET /api/orders` and `/api/orders/:id`; admin dashboard, paginated orders/customers, order detail, and fulfillment update under `/api/admin`.

The storefront product API supports search, category filters, sorting, and pagination. Admin and customer directory/order listings are paginated.

## 8. Authentication and authorization

Supabase Auth continues to own account creation and password hashing. The server exchanges callback tokens for sessions, uses HttpOnly access/refresh cookies, verifies the user with Supabase, and derives admin access from the profile role. Admin authorization is enforced in both API middleware and database RLS. Account data is scoped to the authenticated owner.

## 9. Security improvements

The server uses signed double-submit CSRF tokens, exact-origin credentialed CORS, Helmet headers, bounded JSON bodies, rate limits, Zod validation, safe error responses, and strict upload size/type/signature checks. User-supplied IDs, prices, totals, stock, roles, and payment states are not trusted. Image uploads require admin authorization and use sanitized generated storage paths. No secrets are placed in `VITE_*` variables.

## 10. Performance and maintainability

Product, order, and customer listings use bounded pagination. Cart validation batches product lookups and refreshes price/stock from the database. The API is split into auth, account, catalog, and order route modules with shared middleware and typed data access. No cache, Redis, or microservice layer was added.

## 11. Validation performed

- `npm run build`: passed for frontend and server.
- `npm test --workspace=server`: 6 tests passed for product, address ownership, fulfillment, pagination, and cart validation.
- `npm run lint`: passed with React `set-state-in-effect` warnings; no lint errors.
- `npm audit`: passed, zero vulnerabilities.
- `git diff --check`: passed.
- No live Supabase end-to-end test was run because it requires configured runtime secrets and a non-production test account/database.

## 12. Remaining work before production launch

- Set `server/.env` values, review and apply the new Supabase migration, and verify Auth redirect/email settings.
- Configure HTTPS, a same-site `/api` proxy, backups, monitoring, deployment secrets, and rollback.
- Checkout, order creation, payment provider/webhooks, tax/shipping rules, inventory reservation, refunds, and order/customer email notifications remain unimplemented, as the brief says to leave payments untouched and no checkout market rules were provided.
- Run browser-level acceptance checks against a dedicated staging Supabase project before launch.

## 13. Run locally

Use Node.js 20.19+ or 22.12+, configure root `.env` and `server/.env` from their examples, then run:

```powershell
npm install
npm run dev
```

Build and start with `npm run build` and `npm start`. Setup, admin promotion, and migration review commands are in `README.md`.
