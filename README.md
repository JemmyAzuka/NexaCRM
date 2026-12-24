# NexaCRM

A responsive, multi-tenant CRM SaaS foundation for businesses and their teams, built with Next.js, Supabase and PostgreSQL.

## Features implemented

- Public account registration; each new business gets an isolated workspace
- Supabase email/password sign-up, sign-in and sign-out
- Workspace-scoped customers, leads, tasks, invoices, payments and activity
- PostgreSQL Row Level Security for tenant data isolation
- Staff invitations, roles, activation and deactivation
- Sales pipeline, dashboard metrics and basic reports
- Invoices with external checkout links from any payment provider, provider-labelled payment records, and optional Paystack, Flutterwave and Stripe checkout
- Customer email and WhatsApp messaging, consent checks and communication history
- Scheduled email and approved WhatsApp template messages
- Lead, invoice and inactive-lead task automations
- Workspace currency selection
- Tenant-specific Resend, Meta WhatsApp Cloud API, Paystack, Flutterwave and Stripe credentials
- Responsive desktop and mobile-browser layout
- SaaS subscription foundation with Free, Starter, Growth and Scale plans, workspace entitlements and usage caps
- Workspace billing screen, Stripe subscription checkout and customer billing portal

## Run locally

Requirements: Node.js 18.17+ and npm.

1. Clone the repository.
2. Copy `.env.example` to `.env.local`.
3. Install dependencies and start the development server:

```bash
npm install
npm run dev
```

Open http://localhost:3000.

The Supabase project URL and publishable key are listed in `.env.example`. Publishable keys are intended for browser use; never put a Supabase secret or service-role key in a `NEXT_PUBLIC_` variable.

## Supabase project

- Project: NexaCRM
- Project reference: `eityouqodufhqccwtgxc`
- URL: https://eityouqodufhqccwtgxc.supabase.co
- Default workspace currency: NGN

The database stores workspaces, profiles, customers, leads, tasks, invoices, payments, communications and automation rules. Workspace membership policies are active. A database signup trigger creates a new workspace and initial admin profile for each public signup. Invited staff join the inviting workspace rather than creating a separate one.

## Provider connections for each business

Workspace admins open **Settings → Business provider connections** and connect the accounts owned by their business:

- **Email:** Resend API key and a sender address verified by Resend.
- **WhatsApp:** Meta WhatsApp Business access token, Phone Number ID and Graph API version.
- **Payments:** Paystack secret key, Flutterwave secret key, or Stripe secret key plus webhook signing secret. Each business connects only the providers it uses.

Provider credentials are stored encrypted with Supabase Vault. The browser can submit a credential to the integration manager, but saved credentials are never returned to the app. Each workspace has a separate credential record. Do not put tenant provider keys in GitHub, frontend environment variables or chat.

Paystack, Flutterwave and Stripe each have native checkout paths with tenant-owned credentials and server-side payment verification. Stripe uses both its secret key and a webhook signing secret; configure the endpoint `https://eityouqodufhqccwtgxc.supabase.co/functions/v1/stripe-webhook` in the business Stripe dashboard and subscribe to `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Stripe signature timestamps are checked, and webhook and redirect processing share idempotent payment recording. Other providers can still be used by adding a provider-generated checkout URL to an invoice and recording the settled payment manually. Native adapters for additional gateways can be added provider by provider.

WhatsApp free-form text is subject to Meta's 24-hour customer-service window; outside it, use an approved template. Obtain customer consent before sending messages. NexaCRM blocks WhatsApp sends unless the customer's opt-in flag is enabled.

## Platform operations

The following are platform-level settings, not information that each NexaCRM customer needs to supply:

- Supabase project credentials and hosting configuration.
- The Vault-generated scheduled-message worker authorization token.
- `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` for the Meta webhook endpoint. These belong to the NexaCRM Meta app/webhook configuration, not to individual workspace WhatsApp tokens.

The scheduled-message authorization token is generated automatically by the database migration and stored in Supabase Vault as `nexacrm_cron_secret`. The worker retrieves it server-side for constant-time comparison; no `CRON_SECRET` Edge Function setting or manual token copy is required. The token is never returned to the browser or committed to source control.

The scheduled-message worker checks the queue every five minutes. It claims each scheduled message once; interrupted sends are marked failed after 15 minutes rather than retried automatically. Check the provider dashboard before scheduling a replacement.

For inbound WhatsApp events, configure the Meta callback URL as:

`https://eityouqodufhqccwtgxc.supabase.co/functions/v1/whatsapp-webhook`

Set the platform Meta app secret and webhook verification token in Edge Function Secrets, subscribe to the `messages` webhook field, and subscribe the Meta app to the relevant WhatsApp Business Account. The per-workspace WhatsApp Phone Number ID mapping is updated when a business saves its WhatsApp connection.

Supabase Auth invitation and confirmation email delivery also requires a production SMTP provider configured in Supabase Auth.

## Deployment and verification

The project has a GitHub Actions workflow that installs dependencies and runs a Next.js production build on pushes and pull requests. Check the repository's Actions tab for the latest run result. No public deployment URL has been created yet.

Before production launch, complete end-to-end tests for signup, workspace isolation, staff invitations, tenant credential save/read/disconnect, email and WhatsApp sends, scheduled messages, Paystack, Flutterwave and Stripe sandbox transactions, external payment-link flows and additional provider adapters, backups, monitoring, rate limits, and abuse protection. Native mobile apps, activation of paid platform subscriptions, legal documents and production deployment remain to be completed.

## Security notes

- Never expose a Supabase secret or service-role key in browser code or the repository.
- Keep tenant isolation enforced by PostgreSQL RLS and server-side workspace checks.
- Provider credentials are stored in Vault and read by server-side Edge Functions only.
- Paystack, Flutterwave and Stripe payments are verified server-side before being recorded.
- Review privacy, consent, retention and support workflows before opening public registration at scale.


## Native Flutterwave checkout

Workspace admins can connect their own Flutterwave secret key in Workspace Settings. Finance users can launch checkout from an invoice; NexaCRM verifies the transaction server-side and records the payment only after the invoice, workspace, currency, reference and successful status are checked. Credentials remain tenant-scoped in Vault. Merchant account and provider currency availability apply.


## Native Stripe checkout

Each workspace admin can connect a Stripe secret key and webhook signing secret under **Settings → Business provider connections**. Stripe Checkout is created server-side for the invoice’s remaining balance and currency. The redirect verification and signed webhook both validate the invoice/workspace and expected amount; payment recording is idempotent across both paths. Configure the Stripe webhook endpoint shown in Settings and subscribe to `checkout.session.completed` and `checkout.session.async_payment_succeeded`. No platform-wide Stripe account is used.

## SaaS subscriptions and platform billing

Every new workspace is assigned the Free plan automatically. The initial plan catalogue contains Free, Starter, Growth and Scale tiers. Database triggers enforce customer, lead, staff and active automation limits; outbound email and WhatsApp sends are checked against the workspace's monthly message allowance. Workspace members can view their current plan, while only workspace admins can start or manage billing.

Paid checkout is deliberately disabled until the NexaCRM platform owner configures the platform's own Stripe billing account. These are platform operations credentials, separate from the Stripe keys that businesses connect for collecting their customers' invoice payments:

- Set Edge Function secrets `NEXACRM_STRIPE_SECRET_KEY`, `NEXACRM_STRIPE_WEBHOOK_SECRET`, and `NEXACRM_APP_URL` in Supabase. `NEXACRM_APP_URL` must be the deployed HTTPS app origin.
- Create recurring monthly and annual Stripe Prices for Starter, Growth and Scale.
- Populate `stripe_monthly_price_id`, `stripe_yearly_price_id`, `monthly_amount_minor`, and `yearly_amount_minor` in `public.billing_plans` with those Stripe Price IDs and amounts in each plan's currency.
- Configure the platform Stripe webhook endpoint as `https://eityouqodufhqccwtgxc.supabase.co/functions/v1/stripe-billing-webhook`.
- Subscribe to `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, and `invoice.payment_failed`.

The webhook verifies Stripe signatures, claims events idempotently, and updates workspace subscription state from Stripe's subscription record. Cancellation at period end preserves paid access through the paid period; when a subscription ends, the workspace returns to the Free tier. The customer billing portal is used to update payment methods and cancel or manage an existing subscription.

Plan prices have intentionally not been invented. Until platform Stripe credentials, recurring Price IDs and the deployed app URL are configured, paid plan buttons remain unavailable and workspaces can use the Free plan. Subscription checkout has not yet been tested against a live or sandbox platform Stripe account.

## Platform-owner administration

NexaCRM has a separate platform administration console at `/platform-admin`. It is not controlled by a workspace's `admin` or `super_admin` role. The `platform-admin` Edge Function validates the caller's Supabase Auth access token and checks the email against the server-side `NEXACRM_PLATFORM_ADMIN_EMAILS` comma-separated allowlist. Keep this secret in Supabase Edge Function Secrets; never place it in browser configuration or source control.

To enable the first platform operator, add the operator's verified Supabase Auth email to `NEXACRM_PLATFORM_ADMIN_EMAILS` in the Supabase project Edge Function secrets, then sign in to NexaCRM and open `/platform-admin`. The console supports viewing registered workspaces, suspending/restoring businesses, applying manual plan overrides where no Stripe subscription is active, editing subscription plan prices/limits and Stripe recurring Price IDs, and reviewing platform audit records. Plan prices are stored in the currency's minor units (for example, NGN 1,000 = 100000 kobo). Stripe Price IDs must belong to the NexaCRM platform Stripe account. Platform actions are written to a service-role-only audit table. The console does not expose tenant customer records or provider credentials.


### Workspace suspension and platform overrides

The platform console can suspend or restore a business workspace and can apply a manual plan/status override when that workspace does not have a Stripe-managed subscription. A manual override is limited to active/trialing status and an active plan. Stripe-managed subscriptions must be changed in the Stripe billing portal to avoid webhook reconciliation overwriting a manual database change. Suspension blocks workspace-scoped RLS access and is also checked by customer messaging, scheduled message delivery, staff administration, provider integration management, invoice checkout and platform subscription checkout. Suspension reason and all changes are recorded in the platform audit log.

## Deploy on Netlify

NexaCRM is configured for Netlify's managed Next.js runtime. Netlify detects Next.js 14 and installs its maintained OpenNext adapter automatically; do not add a static SPA fallback or pin the adapter version.

1. Sign in to Netlify and choose **Add new project → Import an existing project**.
2. Connect GitHub and select `JemmyAzuka/NexaCRM`, branch `main`.
3. Keep the repository build settings from `netlify.toml`: build command `npm run build`, publish directory `.next`, Node.js 22.
4. In **Project configuration → Environment variables**, add these two values from `.env.example` for the **Production** and **Deploy Preview** contexts:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   These are the public Supabase project URL and publishable key. Never add a Supabase secret/service-role key to Netlify's `NEXT_PUBLIC_*` variables.
5. Trigger the first deploy. Netlify's Next.js runtime handles the app routes and server-side features; do not add a `/* /index.html 200` redirect.
6. After Netlify assigns the site URL, open Supabase **Authentication → URL Configuration** and set the Site URL to the deployed HTTPS origin. Add the production origin and any preview origin you intend to use to the allowed Redirect URLs.
7. Set the Supabase Edge Function secret `NEXACRM_APP_URL` to the production HTTPS origin. This is used for platform subscription checkout and billing-portal return links. Redeploy the relevant Edge Functions after changing their secrets if required by the Supabase deployment workflow.
8. Test signup, sign-in, password recovery, staff invitations, and the platform billing return flow on the deployed site before sharing it publicly.

The Supabase database and Edge Functions remain hosted on Supabase; Netlify hosts the Next.js web app. Tenant provider keys, platform Stripe secrets, Meta webhook secrets, and other server-only credentials belong in Supabase Vault or Supabase Edge Function Secrets, not in Netlify's public build variables.

The repository currently has no custom domain or connected Netlify site. The first import and authorization of the Netlify account must be completed by an account owner in the Netlify dashboard.
