# Cloudflare Workers web deployments

The four Next.js web apps have parallel vinext builds for Cloudflare Workers. Their ordinary `next dev` and `next build` scripts remain available. Workers are named `amigo-resident`, `amigo-office`, `amigo-jobs`, and `amigo-platform`.

From the repository root, run `pnpm install` and `pnpm --filter @amigo/shared build`. For each web app, use `pnpm --filter @amigo/<app> build:vinext` to check the Workers build and `pnpm --filter @amigo/<app> deploy:vinext` to publish it. The four app filters are `resident-web`, `admin-web`, `provider-web`, and `platform-web`.

Set `API_URL` on every Worker to the deployed API's `/api/v1` URL. Set the same `BFF_SECRET` on the API and each Worker. Set `RESIDENT_WEB_URL`, `ADMIN_WEB_URL`, and `PROVIDER_WEB_URL` to the final app origins so install-page links go to the live apps. Set `STORAGE_ORIGIN` to the private bucket's origin when cloud uploads are configured. The install pages can be built ahead of time, so rebuild and redeploy after changing these URLs.

The API, PostgreSQL, object storage, SMS provider, and push keys are separate deployment steps. A public page returning HTTP 200 does not verify sign-in or data workflows. Complete the live acceptance checks in [UAT.md](UAT.md) after those services are connected.
