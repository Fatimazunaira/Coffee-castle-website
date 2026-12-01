# NUST Coffee Castle

A cafe website: customers browse the menu, log in, order dine-in or takeaway. Dine-in guests pick a free table on a zoomable floor plan. Guests follow each order live (received, preparing, ready, completed). The admin manages incoming
orders, changes the menu and the promo banner, sees customers and their carts, and frees tables.

Built with React (Vite) for the website, Express for the server and MongoDB for the database.

## What you need

- **Node.js 22.13 or newer** (`node -v` shows yours).
- A MongoDB database, such as a MongoDB Atlas cluster.

## Setup (once)

1. `git clone https://github.com/Fatimazunaira/Coffee-castle-website`
2. Client: `cd client` then `npm install`
3. Server: `cd server` then `npm install`
4. In `server/`, copy `.env.example` to `.env`. Generate a secret by running:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Paste the output as the value of `JWT_SECRET` in `server/.env`, then fill in
   `MONGODB_URI` and `ADMIN_PASSWORD` (see `DATABASE.md`). Keep `.env` private; never
   commit or share the generated secret.

## Run (two terminals, both must stay open)

- Terminal 1, in `server/`: `node index.js` (you should see `Server running on http://localhost:5000`)
- Terminal 2, in `client/`: `npm run dev`, then open http://localhost:5173

If the page says it cannot reach the server, terminal 1 is not running.

## Order tracking

- Guests: **MY ORDERS** in the navigation (`/orders`) lists their orders with a progress tracker; after checkout
  the **TRACK MY ORDER** button opens `/orders/<number>`. Pages update by themselves.
- Admin: the **ORDERS** tab shows live statistics, search, filters and buttons to start, finish or cancel an
  order. A badge on the tab counts new orders; sound and browser notifications are optional and off by default.
- Completing or cancelling a dine-in order frees its table. Details, API and database fields: `DATABASE.md`.
- Tests (in `server/`): `npm test`. Set `MONGODB_TEST_URI` to also run the MongoDB tests (see `DATABASE.md`).

## Accounts

- Customers sign up on the **Login** page.
- The admin is made from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `server/.env` the first time the server
  starts. After logging in, an **ADMIN** link appears in the navigation bar.
  (With no `ADMIN_PASSWORD`, the development login is `admin@coffeecastle.pk` / `admin12345`.)

## Folders

- `client/src/pages`: Home, Menu, Tables (floor plan), Cart, Orders (order tracking), Login, Admin
- `client/src/components/admin`: the five admin tabs (Orders, Customers, Tables, Menu, Promo banner)
- `client/src/components/orders`: progress tracker, order card and status badge shared by guests and admin
- `server/orderStatus.js`: the order lifecycle rules (the only place that decides which status changes are allowed)
- `server/orderService.js`: saves status changes and releases tables
- `client/src/data/menuStore.js`: the only file that talks to the server about menu items
- `server/routes`: the API (`public`, `auth`, `cart`, `orders`, `tables`, `admin`)
- `server/tableLayout.js`: the 7 tables and where they sit on the floor plan
- `server/db.js`: MongoDB connection, indexes, and initial data

More about the database: see `DATABASE.md`.

## Not finished yet

- "Pay by card (Stripe)" saves the order but does not charge a card.
- Order tracking refreshes by polling every few seconds (no push messages).
