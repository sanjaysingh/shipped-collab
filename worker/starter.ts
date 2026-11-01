export const STARTER_FILES: { path: string; content: string }[] = [
  {
    path: "index.html",
    content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>New website</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <main class="page">
      <header class="top">
        <div>
          <p class="eyebrow">New website</p>
          <h1>Weekly overview</h1>
        </div>
        <label class="search">
          Search orders
          <input id="search" type="search" placeholder="Name, item, or status" />
        </label>
      </header>
      <section class="stats" aria-label="Summary">
        <article>
          <p>Orders</p>
          <strong id="count">0</strong>
        </article>
        <article>
          <p>Open</p>
          <strong id="open">0</strong>
        </article>
        <article>
          <p>Total</p>
          <strong id="revenue">$0</strong>
        </article>
      </section>
      <section class="panel">
        <div class="panel-head">
          <h2>Recent orders</h2>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Item</th>
                <th>Status</th>
                <th class="num">Amount</th>
              </tr>
            </thead>
            <tbody id="orders"></tbody>
          </table>
        </div>
        <p id="empty" class="empty" hidden>No orders match that search.</p>
      </section>
      <p class="note">Edit index.html, styles.css, and main.js. Save, and this page updates.</p>
    </main>
    <script src="main.js"></script>
  </body>
</html>
`,
  },
  {
    path: "styles.css",
    content: `:root {
  color: #142033;
  background: #f3f6fb;
  font-family: "Segoe UI", system-ui, sans-serif;
}

* { box-sizing: border-box; }

body { margin: 0; }

.page {
  width: min(960px, calc(100% - 32px));
  margin: 0 auto;
  padding: 40px 0 64px;
}

.top {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 24px;
}

.eyebrow {
  margin: 0 0 6px;
  color: #5c6b80;
  font-size: 0.78rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

h1, h2, p { margin: 0; }

h1 {
  font-size: clamp(2rem, 4vw, 2.6rem);
  font-weight: 600;
  letter-spacing: -0.04em;
}

.search {
  display: grid;
  gap: 6px;
  min-width: min(280px, 100%);
  color: #5c6b80;
  font-size: 0.82rem;
}

input {
  height: 42px;
  padding: 0 12px;
  border: 1px solid #d7dfeb;
  border-radius: 12px;
  background: #fff;
  color: inherit;
  font: inherit;
  font-size: 0.95rem;
}

input:focus {
  outline: 2px solid #2457d6;
  border-color: transparent;
}

.stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
  margin: 28px 0 16px;
}

.stats article,
.panel {
  background: #fff;
  border: 1px solid #e4eaf3;
  border-radius: 16px;
  box-shadow: 0 10px 30px rgba(20, 32, 51, 0.05);
}

.stats article { padding: 16px 18px; }

.stats p {
  color: #5c6b80;
  font-size: 0.82rem;
}

.stats strong {
  display: block;
  margin-top: 6px;
  font-size: 1.7rem;
  letter-spacing: -0.03em;
}

.panel { overflow: hidden; }

.panel-head { padding: 16px 18px 0; }

h2 { font-size: 1.05rem; }

.table-wrap { overflow-x: auto; }

table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 8px;
}

th, td {
  padding: 13px 18px;
  text-align: left;
  white-space: nowrap;
}

th {
  color: #5c6b80;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

td { border-top: 1px solid #eef2f7; }

.num { text-align: right; font-variant-numeric: tabular-nums; }

.badge {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
}

.badge-paid { color: #0f7b4c; background: #e7f6ee; }
.badge-pending { color: #8a5a00; background: #fff4d8; }
.badge-refunded { color: #9b3b3b; background: #fdecec; }

.empty { padding: 8px 18px 18px; color: #5c6b80; }

.note {
  margin-top: 18px;
  color: #5c6b80;
  font-size: 0.9rem;
}

@media (max-width: 720px) {
  .top { align-items: stretch; flex-direction: column; }
  .stats { grid-template-columns: 1fr; }
}
`,
  },
  {
    path: "main.js",
    content: `const orders = [
  { id: "1048", name: "Mina Chen", item: "Linen notebook", status: "Paid", amount: 28 },
  { id: "1047", name: "Jonah Adler", item: "Desk lamp", status: "Pending", amount: 64 },
  { id: "1046", name: "Priya Shah", item: "Ceramic cup", status: "Paid", amount: 22 },
  { id: "1045", name: "Evan Brooks", item: "Wool throw", status: "Refunded", amount: 86 },
  { id: "1044", name: "Lila Ortiz", item: "Field notes", status: "Paid", amount: 16 },
  { id: "1043", name: "Noah Park", item: "Oak tray", status: "Pending", amount: 48 },
];

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

const search = document.querySelector("#search");
search.addEventListener("input", () => render(search.value));
render("");

function render(query) {
  const needle = query.trim().toLowerCase();
  const visible = orders.filter((order) =>
    [order.id, order.name, order.item, order.status].join(" ").toLowerCase().includes(needle),
  );
  const body = document.querySelector("#orders");
  body.replaceChildren();
  for (const order of visible) {
    const row = document.createElement("tr");
    for (const value of [order.id, order.name, order.item]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    const status = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = "badge badge-" + order.status.toLowerCase();
    badge.textContent = order.status;
    status.append(badge);
    const total = document.createElement("td");
    total.className = "num";
    total.textContent = money.format(order.amount);
    row.append(status, total);
    body.append(row);
  }
  document.querySelector("#empty").hidden = visible.length > 0;
  document.querySelector("#count").textContent = String(visible.length);
  document.querySelector("#open").textContent = String(visible.filter((order) => order.status !== "Paid").length);
  document.querySelector("#revenue").textContent = money.format(visible.reduce((sum, order) => sum + order.amount, 0));
}
`,
  },
];
