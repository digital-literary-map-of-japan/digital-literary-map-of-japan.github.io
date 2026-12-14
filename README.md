# Nuxt 3 Minimal Starter

Look at the [Nuxt 3 documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Make sure to install the dependencies:

```bash
# yarn
yarn install

# npm
npm install

# pnpm
pnpm install
```

## Development Server

Start the development server on http://localhost:3000

```bash
npm run dev
```

## Production

Build the application for production:

```bash
npm run build
```

Locally preview production build:

```bash
npm run preview
```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

## Tests

The tests use Node's built-in test runner (no extra dependencies).

```bash
npm run prebuild     # regenerate public/data from the Excel master
npm test             # data tests (fast): counts, required fields, unique IDs, relations, ja/en parity
npm run generate     # build the static site (slow)
npm run test:build   # build smoke test against .output/public
```

`npm test` reads the files produced by `npm run prebuild`, so run that first. CI (`.github/workflows/pages-deploy.yml`) runs the same steps on every pull request to `main` and before each deploy. Known gaps in the Excel master are listed in `tests/data/data.test.mjs` (`KNOWN_EMPTY_SPOT_REFS`).
