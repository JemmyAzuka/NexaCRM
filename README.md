# NexaCRM

A responsive, multi-tenant CRM SaaS foundation for businesses and their teams, built with Next.js, Supabase and PostgreSQL.

## Features implemented

- Public account registration; each new business gets an isolated workspace
- Supabase email/password sign-up, sign-in and sign-out
- Workspace-scoped customers, leads, tasks, invoices, payments and activity
- PostgreSQL Row Level Security for tenant data isolation
- Staff invitations, roles, activation and deactivation
- Sales pipeline, dashboard metrics and basic reports
- Invoices with external checkout links from any payment provider, provider-labelled payment records, and optional Paystack checkout for NGN invoices
- Customer email and WhatsApp messaging, consent checks and communication history
- Scheduled email and approved WhatsApp template messages
- Lead, invoice and inactive-lead task automations
- Workspace currency selection
- Tenant-specific Resend and Meta WhatsApp Cloud API connections; optional Paystack checkout credentials
- Responsive desktop and mobile-browser layout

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
- **Payments:** Paystack secret key (test or live).

Provider credentials are stored encrypted with Supabase Vault. The browser can submit a credential to the integration manager, but saved credentials are never returned to the app. Each workspace has a separate credential record. Do not put tenant provider keys in GitHub, frontend environment variables or chat.

Paystack is optional and its built-in checkout currently supports NGN invoices only. For any other payment provider (or for other currencies), paste the provider-generated checkout/payment URL into the invoice when creating it. NexaCRM opens that URL and finance staff record the settled amount with the provider or method name (for example Stripe, Flutterwave, bank transfer, cash, or another gateway). These entries are staff-confirmed records; they do not independently verify an external transaction. Dedicated automated checkout and webhook verification adapters can be added provider by provider. A Paystack business must be verified before live processing.

WhatsApp free-form text is subject to Meta's 24-hour customer-service window; outside it, use an approved template. Obtain customer consent before sending messages. NexaCRM blocks WhatsApp sends unless the customer's opt-in flag is enabled.

## Platform operations

The following are platform-level settings, not information that each NexaCRM customer needs to supply:

- Supabase project credentials and hosting configuration.
- `CRON_SECRET` for authorizing the scheduled-message worker.
- `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` for the Meta webhook endpoint. These belong to the NexaCRM Meta app/webhook configuration, not to individual workspace WhatsApp tokens.

To activate scheduled customer messaging, generate a long random token on the platform operator's own computer (for example, `openssl rand -hex 32`). Add it as `CRON_SECRET` in [Supabase Edge Function Secrets](https://supabase.com/dashboard/project/eityouqodufhqccwtgxc/functions/secrets), then store the same value in Supabase Vault under the name `nexacrm_cron_secret` using the SQL Editor. Never put it in frontend settings or source control.

The scheduled-message worker checks the queue every five minutes. It claims each scheduled message once; interrupted sends are marked failed after 15 minutes rather than retried automatically. Check the provider dashboard before scheduling a replacement.

For inbound WhatsApp events, configure the Meta callback URL as:

`https://eityouqodufhqccwtgxc.supabase.co/functions/v1/whatsapp-webhook`

Set the platform Meta app secret and webhook verification token in Edge Function Secrets, subscribe to the `messages` webhook field, and subscribe the Meta app to the relevant WhatsApp Business Account. The per-workspace WhatsApp Phone Number ID mapping is updated when a business saves its WhatsApp connection.

Supabase Auth invitation and confirmation email delivery also requires a production SMTP provider configured in Supabase Auth.

## Deployment and verification

The project has a GitHub Actions workflow that installs dependencies and runs a Next.js production build on pushes. The latest build is being checked. No public deployment URL has been created yet.

Before production launch, complete end-to-end tests for signup, workspace isolation, staff invitations, tenant credential save/read/disconnect, email and WhatsApp sends, scheduled messages, Paystack test transactions, external payment-link flows, future provider adapters and webhooks, backups, monitoring, rate limits, and abuse protection. Native mobile apps, subscription billing, legal documents and production deployment remain to be completed.

## Security notes

- Never expose a Supabase secret or service-role key in browser code or the repository.
- Keep tenant isolation enforced by PostgreSQL RLS and server-side workspace checks.
- Provider credentials are stored in Vault and read by server-side Edge Functions only.
- Paystack payments are verified server-side before being recorded.
- Review privacy, consent, retention and support workflows before opening public registration at scale.


## Native Flutterwave checkout

Workspace admins can connect their own Flutterwave secret key in Workspace Settings. Finance users can launch checkout from an invoice; NexaCRM verifies the transaction server-side and records the payment only after the invoice, workspace, currency, reference and successful status are checked. Credentials remain tenant-scoped in Vault. Merchant account and provider currency availability apply.
