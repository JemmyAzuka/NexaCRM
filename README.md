# NexaCRM

A responsive CRM workspace for business teams, built with Next.js and Supabase.

## Connected features

- Supabase email/password sign-up, sign-in and sign-out
- New account setup creates a separate workspace and assigns its creator the initial admin role
- Shared customer records, sales leads and tasks stored in PostgreSQL
- Workspace-level Row Level Security policies
- Customer search, lead stage updates and task completion
- Admin-only staff invitation emails, workspace role management and account deactivation
- Invitation acceptance automatically provisions the invited user in the inviting workspace
- Overview metrics and basic reports
- NGN invoices, manual payment records and Paystack online checkout
- Customer email and WhatsApp messaging with workspace-scoped communication history
- Nigerian naira (NGN) as the default currency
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

The Supabase project URL and publishable key are already listed in `.env.example`. Publishable keys are intended for browser use; never put a Supabase secret or service-role key in a `NEXT_PUBLIC_` variable.

## Supabase project

- Project: NexaCRM
- Project reference: `eityouqodufhqccwtgxc`
- URL: https://eityouqodufhqccwtgxc.supabase.co
- Database currency default: NGN

The database contains workspaces, profiles, customers, leads, tasks, invoices, payments and activity logs. Row Level Security is enabled on all public application tables. Workspace membership policies are active. The signup trigger in `supabase/migrations/20261220000000_bootstrap_workspace_on_signup.sql` creates a workspace and first admin profile for each new account; the role is assigned by the database and is not taken from editable signup metadata.

## Current limits

The live app syncs customers, leads, tasks, invoices and payments. Finance users can create NGN invoices, record offline payments and start Paystack Checkout. WhatsApp inbound conversations, approved template messaging outside the customer-service window, email campaigns, automations, advanced reporting, audit workflows and native mobile apps remain future work. Staff invitations and basic administration are implemented; email delivery still depends on the Supabase Auth email provider and SMTP configuration.

Staff invitation and administration endpoints live in `supabase/functions/invite-staff` and `supabase/functions/manage-staff`. Paystack endpoints live in `supabase/functions/initialize-paystack-payment` and `supabase/functions/verify-paystack-payment`. Customer messaging is handled by `supabase/functions/send-customer-message`. Both require a valid user JWT and perform role and workspace checks server-side. Configure a production SMTP provider in Supabase Auth for reliable invitation delivery. Add `PAYSTACK_SECRET_KEY` in Supabase Dashboard → Edge Functions → Secrets. Start with a Paystack test secret (`sk_test_...`) and switch to the live secret only after successful test transactions and business verification. Never add the Paystack secret to frontend environment variables or source control.\n\nFor email, add `RESEND_API_KEY` and `RESEND_FROM_EMAIL` as Edge Function secrets; the sender must be permitted by your Resend account (verify your domain before production use). For WhatsApp Cloud API, add `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`; optionally set `WHATSAPP_GRAPH_VERSION` (defaults to `v27.0`). Keep all provider tokens in Supabase secrets, not in the browser or repository. WhatsApp free-form text is subject to Meta's 24-hour customer-service window; outside it, use an approved template. Obtain customer consent before sending messages.

Email confirmation behavior depends on the Supabase Auth settings. If confirmation is enabled, new users must confirm their email before signing in.

## Deployment

This is a Next.js app and can be deployed to a compatible Node.js host or Vercel. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the deployment environment. No hosted deployment URL has been created yet.

## Security notes

- Never expose a Supabase secret or service-role key in browser code or the repository.
- Keep tenant isolation and permissions enforced in PostgreSQL RLS, not only in the interface.
- Paystack transactions are initialized and verified server-side. A payment is recorded only after Paystack confirms `data.status = success`, NGN currency and the exact expected amount.
- Review payment, privacy, messaging and data-retention workflows before enabling those integrations.
- The repository changes have not yet been run through a local production build; run `npm run build` before deployment.
