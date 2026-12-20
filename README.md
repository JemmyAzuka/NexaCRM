# NexaCRM

A responsive CRM starter for general business teams. The first release includes a working browser interface for customer records, sales leads, tasks and basic reporting.

## Included
- Responsive desktop and mobile-browser interface
- Customer list, search and customer creation
- Sales pipeline with editable lead stages
- Task creation and completion tracking
- Basic customer and pipeline reports
- Browser local-storage persistence for the prototype
- Supabase-compatible PostgreSQL schema for workspaces, team roles, customers, leads, tasks, invoices, payments and activity logs
- NGN (Nigerian naira) as the default currency

## Run locally
Requirements: Node.js 18.17+ and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Data and production status
The current UI stores its demo workspace in the browser's local storage. It does **not** yet authenticate users or sync records between devices. The SQL file is a database starting point; it is not automatically applied by the app. Row-level security is enabled without permissive policies, so data is denied by default until reviewed workspace membership policies are added.

WhatsApp Business, email sending, payment processing, invoices UI, staff administration, automation, audit-ready reporting and native mobile apps are not connected in this initial code drop. Do not add live API secrets to the repository.

## Supabase setup (next integration step)
1. Create a Supabase project.
2. Review and apply `supabase/schema.sql` in the SQL editor.
3. Implement and test workspace membership RLS policies before exposing tables to clients.
4. Add project URL and anon key to a local `.env.local` based on `.env.example`.
5. Implement server-side authentication and authorization before production use.

## Deployment
This is a Next.js app and can be deployed to a compatible Node.js host or Vercel. Configure environment variables in the host dashboard. A deployment URL and production integrations have not been created by this repository commit.

## Security notes
- Do not use sample customer data as real customer records.
- Keep service-role keys and payment provider secrets server-side only.
- Enforce tenant isolation and role permissions in the database, not just in the UI.
- Have payment, privacy, messaging and retention workflows reviewed before launch.
