import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface PlanCatalogItem {
  id: 'free' | 'pro' | 'business';
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  itemLimit: number | null;
  features: string[];
}

const PLAN_CATALOG: PlanCatalogItem[] = [
  {
    id: 'free',
    name: 'Free',
    audience: 'For individuals getting organized',
    monthlyPriceUsd: 0,
    annualPriceUsd: 0,
    itemLimit: 5,
    features: [
      'Up to 5 tracked renewals',
      'Active, Due Soon & Expired tracking',
      'Monthly renewal calendar view',
      'In-app 30, 7 & 1-day reminders',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    audience: 'For professionals & power users',
    monthlyPriceUsd: 5.99,
    annualPriceUsd: 59,
    itemLimit: null,
    features: [
      'Unlimited tracked subscriptions & contracts',
      'Advanced 30, 7 & 1-day reminder schedules',
      'Annualized cost & category analytics',
      'CSV & JSON export backups',
    ],
  },
  {
    id: 'business',
    name: 'Business',
    audience: 'For finance, ops & IT teams',
    monthlyPriceUsd: 12.99,
    annualPriceUsd: 129,
    itemLimit: null,
    features: [
      'Everything in Pro',
      'Multi-member team workspace architecture',
      'Shared vendor & contract tracking',
      'Server-side email digest integrations',
    ],
  },
];

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'renewly-server',
      timestamp: new Date().toISOString(),
      capabilities: {
        emailIntegrationConfigured: Boolean(
          process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM_ADDRESS
        ),
        paymentIntegrationConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
      },
    });
  });

  app.get('/api/billing/plans', (_req: Request, res: Response) => {
    res.json({
      plans: PLAN_CATALOG,
      currency: 'USD',
      paymentProviderReady: Boolean(process.env.STRIPE_SECRET_KEY),
    });
  });

  app.post('/api/billing/prepare-checkout', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const planId = sanitizeText(body?.planId, 20);
    const billingCycle = sanitizeText(body?.billingCycle, 12);
    const email = sanitizeText(body?.email, 160);

    const plan = PLAN_CATALOG.find((p) => p.id === planId);
    if (!plan || plan.id === 'free') {
      res.status(400).json({ error: 'Select a valid paid plan (pro or business).' });
      return;
    }

    if (billingCycle !== 'monthly' && billingCycle !== 'annual') {
      res.status(400).json({ error: 'Billing cycle must be monthly or annual.' });
      return;
    }

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Provide a valid account email address.' });
      return;
    }

    const amountUsd = billingCycle === 'annual' ? plan.annualPriceUsd : plan.monthlyPriceUsd;
    const isStripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);

    res.status(200).json({
      status: isStripeConfigured ? 'provider_configured' : 'payments_coming_soon',
      paymentsEnabled: isStripeConfigured,
      liveChargeExecuted: false,
      intent: {
        planId: plan.id,
        planName: plan.name,
        billingCycle,
        amountUsd,
        currency: 'USD',
        customerEmail: email,
        preparedAt: new Date().toISOString(),
        referenceId: `ren_intent_${Date.now().toString(36)}`,
      },
      message: isStripeConfigured
        ? 'Stripe credentials detected. Ready to create checkout session.'
        : 'Payments are coming soon. Payment processing is disabled until Stripe credentials are configured.',
    });
  });

  app.post('/api/reminders/email-preview', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const recipientEmail = sanitizeText(body?.recipientEmail, 160);
    const workspaceName = sanitizeText(body?.workspaceName, 80) || 'Renewly Workspace';
    const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 25) : [];

    if (!isValidEmail(recipientEmail)) {
      res.status(400).json({ error: 'Please enter a valid recipient email address.' });
      return;
    }

    const sanitizedItems = rawItems
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const record = item as Record<string, unknown>;
        const name = sanitizeText(record.name, 100);
        const provider = sanitizeText(record.provider, 80);
        const expirationDate = sanitizeText(record.expirationDate, 20);
        const currency = sanitizeText(record.currency, 8) || 'USD';
        const price = typeof record.price === 'number' && Number.isFinite(record.price) ? record.price : 0;
        const daysLeft = typeof record.daysLeft === 'number' && Number.isFinite(record.daysLeft) ? Math.round(record.daysLeft) : 0;
        if (!name) return null;
        return { name, provider, expirationDate, currency, price, daysLeft };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const subject =
      sanitizedItems.length > 0
        ? `[Renewly] ${sanitizedItems.length} upcoming renewal${sanitizedItems.length === 1 ? '' : 's'} for ${workspaceName}`
        : `[Renewly] All renewals are clear for ${workspaceName}`;

    const lines = [
      `Renewly Reminder Digest — ${workspaceName}`,
      `Recipient: ${recipientEmail}`,
      `Generated: ${new Date().toUTCString()}`,
      '',
      sanitizedItems.length === 0
        ? 'No items match your active 30, 7, or 1-day reminder windows right now.'
        : 'Upcoming & Attention Required:',
      ...sanitizedItems.map((item, idx) => {
        const timing =
          item.daysLeft < 0
            ? `Expired ${Math.abs(item.daysLeft)} day(s) ago`
            : item.daysLeft === 0
              ? 'Due today'
              : `Due in ${item.daysLeft} day(s)`;
        return `${idx + 1}. ${item.name} (${item.provider || 'No provider'}) — ${item.currency} ${item.price.toFixed(2)} · ${timing} (${item.expirationDate})`;
      }),
      '',
      'Manage reminders anytime inside Renewly Settings.',
    ];

    const emailConfigured = Boolean(
      process.env.EMAIL_PROVIDER_API_KEY && process.env.EMAIL_FROM_ADDRESS
    );

    res.json({
      ok: true,
      emailProviderConfigured: emailConfigured,
      deliveryMode: emailConfigured ? 'configured_ready' : 'disabled_preview_only',
      message: emailConfigured
        ? 'Email credentials configured. Digest formatted.'
        : 'Email delivery is disabled until EMAIL_PROVIDER_API_KEY and EMAIL_FROM_ADDRESS are configured. No email was sent.',
      preview: {
        to: recipientEmail,
        from: process.env.EMAIL_FROM_ADDRESS || 'Not configured',
        subject,
        textBody: lines.join('\n'),
        itemCount: sanitizedItems.length,
        generatedAt: new Date().toISOString(),
      },
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Renewly server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Renewly server:', err);
  process.exit(1);
});
