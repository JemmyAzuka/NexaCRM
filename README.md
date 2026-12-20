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

The live app syncs customers, leads, tasks, invoices and payments. Finance users can create NGN invoices, record offline payments and start Paystack Checkout. WhatsApp inbound messages, approved template messaging, workspace phone-number mapping, consent tracking, stage-triggered lead follow-up tasks and scheduled invoice/lead reminder tasks are implemented. Scheduled rules run daily at 9:00 AM Lagos time and create deduplicated team tasks for invoices due soon, overdue invoices and inactive leads; they do not send customer messages. Scheduled outbound campaigns, chatbot flows, advanced reporting, audit workflows and native mobile apps remain future work. Staff invitations and basic administration are implemented; email delivery still depends on the Supabase Auth email provider and SMTP configuration.

Staff invitation and administration endpoints live in `supabase/functions/invite-staff` and `supabase/functions/manage-staff`. Paystack endpoints live in `supabase/functions/initialize-paystack-payment` and `supabase/functions/verify-paystack-payment`. Customer messaging is handled by `supabase/functions/send-customer-message`; configure a workspace phone number with `supabase/functions/configure-whatsapp-number`; inbound events are received by `supabase/functions/whatsapp-webhook`. Lead-stage follow-up rules live in `public.follow_up_rules` and create tasks through a database trigger. Scheduled rules live in `public.scheduled_task_rules`; a `pg_cron` job calls the private task generator daily. Customer sending and WhatsApp-number configuration require a valid user JWT and perform workspace checks server-side. The inbound webhook disables Supabase JWT verification and validates Meta's HMAC signature before processing events. Configure a production SMTP provider in Supabase Auth for reliable invitation delivery. Add `PAYSTACK_SECRET_KEY` in Supabase Dashboard → Edge Functions → Secrets. Start with a Paystack test secret (`sk_test_...`) and switch to the live secret only after successful test transactions and business verification. Never add the Paystack secret to frontend environment variables or source control.

For email, add `RESEND_API_KEY` and `RESEND_FROM_EMAIL` as Edge Function secrets; the sender must be permitted by your Resend account (verify your domain before production use). For WhatsApp Cloud API, add `WHATSAPP_ACCESS_TOKEN` and a workspace-specific WhatsApp Phone Number ID in the Messages section (no global phone-number secret is needed); optionally set `WHATSAPP_GRAPH_VERSION` (defaults to `v26.0`). Keep all provider tokens in Supabase secrets, not in the browser or repository. WhatsApp free-form text is subject to Meta's 24-hour customer-service window; outside it, use an approved template. Obtain customer consent before sending messages. NexaCRM records the WhatsApp opt-in flag per customer and blocks WhatsApp sends when it is not enabled. For inbound webhooks, set `WHATSAPP_APP_SECRET` and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` in Supabase Function Secrets, then set the Meta callback URL to `https://eityouqodufhqccwtgxc.supabase.co/functions/v1/whatsapp-webhook`, subscribe to the `messages` webhook field, and subscribe your app to the relevant WhatsApp Business Account. The Graph API version can be set with `WHATSAPP_GRAPH_VERSION` (currently defaults to `v26.0`).



For scheduled outbound customer messages, the Messages tab lets staff queue email and approved WhatsApp templates for a future time. A database worker checks the queue every five minutes. Scheduled WhatsApp sends require an approved template and the customer's recorded opt-in; free-form WhatsApp text is not queued.

To activate the worker, create a long random token (for example, run `openssl rand -hex 32` on your own computer). Add it as `CRON_SECRET` in [Supabase Edge Function Secrets](https://supabase.com/dashboard/project/eityouqodufhqccwtgxc/functions/secrets), then store the same value in Supabase Vault by running this once in the SQL Editor:

```sql
select vault.create_secret(
  'PASTE_THE_SAME_CRON_SECRET_HERE',
  'nexacrm_cron_secret',
  'NexaCRM scheduled message worker authorization'
)
where not exists (
  select 1 from vault.secrets where name = 'nexacrm_cron_secret'
);
```

Do not paste the token into chat, frontend environment variables or GitHub. The cron job sends this dedicated token to the protected `process-scheduled-messages` Edge Function; the worker uses its server-side Supabase credentials internally. The project URL and publishable key are already stored in Vault. The worker sends queued messages only after this token and the relevant Resend or WhatsApp provider secrets are configured. The worker runs every five minutes and claims each scheduled message once; interrupted sends are marked failed after 15 minutes rather than retried automatically, so check the provider before scheduling a replacement.

Email confirmation behavior depends on the Supabase Auth settings. If confirmation is enabled, new users must confirm their email before signing in.

## Deployment

This is a Next.js app and can be deployed to a compatible Node.js host or Vercel. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the deployment environment. No hosted deployment URL has been created yet.

## Security notes

- Never expose a Supabase secret or service-role key in browser code or the repository.
- Keep tenant isolation and permissions enforced in PostgreSQL RLS, not only in the interface.
- Paystack transactions are initialized and verified server-side. A payment is recorded only after Paystack confirms `data.status = success`, NGN currency and the exact expected amount.
- Review payment, privacy, messaging and data-retention workflows before enabling those integrations.
- The repository changes have not yet been run through a local production build; run `npm run build` before deployment.
