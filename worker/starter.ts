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
    <main>
      <p class="eyebrow">Shipped</p>
      <h1>It works</h1>
      <p>Edit these files, save, and this page updates.</p>
      <button id="greet" type="button">Say hello</button>
    </main>
    <script src="main.js"></script>
  </body>
</html>
`,
  },
  {
    path: "styles.css",
    content: `:root {
  color: #1c1915;
  background: #f6f3ec;
  font-family: Georgia, "Iowan Old Style", serif;
}

body {
  margin: 0;
}

main {
  max-width: 36rem;
  margin: 12vh auto;
  padding: 0 1.5rem;
}

.eyebrow {
  letter-spacing: 0.14em;
  text-transform: uppercase;
  font-size: 0.75rem;
}

button {
  font: inherit;
  background: #1c1915;
  color: #f6f3ec;
  border: 0;
  padding: 0.6rem 0.9rem;
  cursor: pointer;
}
`,
  },
  {
    path: "main.js",
    content: `document.querySelector("#greet")?.addEventListener("click", () => {
  const title = document.querySelector("h1");
  if (title) title.textContent = "Hello from the shared folder";
});
`,
  },
];
