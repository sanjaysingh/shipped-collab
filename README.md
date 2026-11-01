# Shipped

A shared browser editor for static HTML, CSS, and JavaScript. People with the website-edit-code can edit one website. Anyone with the site link can view its saved files. Only an administrator can see the full list.

For a website named `blue-otter`, with the hosts you choose at deploy time:

| | Address |
|---|---|
| Home | `https://admin.example.com/` |
| Editor | `https://edit.example.com/blue-otter` |
| Live site | `https://sites.example.com/blue-otter/` |

A link written as `styles.css` or `css/site.css` stays inside that website. A link written as `/styles.css` does not: the leading slash points at the host root, which is shared by every website.

## Local use

```sh
npm install
copy .dev.vars.example .dev.vars
npm run dev
```

Open http://shipped.localhost:8787. `http://127.0.0.1:8787` is the same home page. The local administrator password in `.dev.vars` is `ship-local`.

Log in to see the websites, create one, or reset its website-edit-code. Logging in sets a cookie for that host, so a refresh stays logged in. Open is the live site at `http://sites.localhost:8787/<slug>/`. The editor address is `http://edit.localhost:8787/<slug>`. The website-edit-code is shown once. On the editor host it is kept in a cookie for that website, so a refresh stays in the editor until you leave or the code is reset.

Names use letters, numbers, and dashes. Capital letters are stored in lowercase.

You can still create from the command line:

```sh
npm run website:create -- blue-otter
```

## Deploy

1. Create the storage. Keep the D1 database id for the `D1_DATABASE_ID` variable. Do not paste it into a file in this repo:

```sh
npx wrangler d1 create shipped-collab
npx wrangler r2 bucket create shipped-collab-files
npx wrangler d1 migrations apply shipped-collab --remote
npx wrangler secret put CREATOR_PASSPHRASE
```

Use a long administrator password. The local `ship-local` value is only for your machine. `CREATOR_PASSPHRASE` is the secret name for that password.

2. On your zone, add one proxied DNS record for each host: the home, the editor, and the sites host. Each record is a single name, not a wildcard. The free certificate on the zone covers one label under the zone.

3. Push to `main`. The deploy workflow publishes the Worker. The API token is a repository secret. The other deployment values are repository variables. None of them belong in a file in this repo:

| Name | Stored as | Purpose |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Secret | Deploy access |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Cloudflare account |
| `ADMIN_HOST` | Variable | Home hostname |
| `EDITOR_HOST` | Variable | Editor hostname |
| `SITES_HOST` | Variable | Live-site hostname |
| `D1_DATABASE_ID` | Variable | D1 database id |

`npm run deploy` builds first, then writes those values into the build output before publishing. The committed `wrangler.jsonc` has empty hosts and a placeholder database id.

Pull requests run the unit tests and the type check.

Create a production website against the deployed host:

```sh
npm run website:create -- blue-otter https://admin.example.com
```

`CREATOR_PASSPHRASE` must be set in the environment for that command.

## Limits

This stays on the Workers Free plan for personal or classroom use: 100,000 Worker requests per day, 10 GB of R2, and the included D1 and Durable Object daily caps. Each open editor polls the file list about every 3 seconds while its tab is visible. A busy public site needs the $5 Workers Paid plan.
