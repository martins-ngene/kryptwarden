import Link from 'next/link';
import {
  BookOpen,
  Boxes,
  FileCode2,
  Network,
  Rocket,
  Server,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { links } from '@/lib/shared';
import { DotOrb } from '@/components/dot-orb';

const cards: { href: string; icon: ReactNode; title: string; body: string }[] = [
  {
    href: '/docs/quickstart',
    icon: <Rocket className="size-5" />,
    title: 'Quickstart',
    body: 'See it work in 2 minutes, then run a real agent against your own wallet in about 15.',
  },
  {
    href: '/docs/concepts/how-it-works',
    icon: <BookOpen className="size-5" />,
    title: 'How it works',
    body: 'Policies, holds and the zero-XLM relayer, and why the contract decides, not the agent.',
  },
  {
    href: '/docs/sdk',
    icon: <Terminal className="size-5" />,
    title: 'Agent SDK',
    body: '@kryptwarden/sdk: a drop-in fetch() that pays x402 APIs within the owner’s limits.',
  },
  {
    href: '/docs/api',
    icon: <Server className="size-5" />,
    title: 'REST APIs',
    body: 'Spend API, facilitator and relayer, and the paid demo sellers, with request and response shapes.',
  },
  {
    href: '/docs/contracts',
    icon: <FileCode2 className="size-5" />,
    title: 'Smart contracts',
    body: 'Every wallet and factory function, error code and type in the Soroban contracts.',
  },
  {
    href: '/docs/network',
    icon: <Network className="size-5" />,
    title: 'Network & addresses',
    body: 'Testnet contract IDs, hosted endpoints, demo sellers and prices in one place.',
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <section className="relative overflow-hidden border-b">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-50 [background:radial-gradient(45%_70%_at_78%_45%,color-mix(in_oklab,var(--kw-accent)_22%,transparent),transparent_70%)]"
        />
        <div className="relative mx-auto grid w-full max-w-(--fd-layout-width) items-center gap-10 px-6 py-16 md:py-24 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
          <div>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium text-fd-muted-foreground">
            <ShieldCheck className="size-3.5 text-fd-primary" /> Live on Stellar Testnet
          </p>
          <h1 className="max-w-3xl font-semibold tracking-tight text-[2.4rem] leading-[1.1] sm:text-5xl md:text-6xl">
            Let your agents pay.
            <br />
            <span className="text-fd-primary">Keep the limits on-chain.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-fd-muted-foreground">
            KryptWarden gives each AI agent its own budget inside a Soroban smart wallet. Small
            x402 payments settle on their own, big ones wait for you, and anything off-policy is
            refused by the contract.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/docs/quickstart"
              className="rounded-full bg-fd-primary px-5 py-2.5 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90"
            >
              Start the quickstart
            </Link>
            <a
              href={links.dashboard}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border px-5 py-2.5 text-sm font-medium transition-colors hover:bg-fd-accent"
            >
              Open the dashboard
            </a>
          </div>
          <pre className="mt-10 w-fit max-w-full overflow-x-auto rounded-xl border bg-fd-card px-4 py-3 font-mono text-sm">
            <span className="text-fd-muted-foreground select-none">$ </span>npm install @kryptwarden/sdk
          </pre>
          </div>
          <DotOrb className="mx-auto aspect-square w-[min(360px,88vw)] sm:w-[432px] lg:w-[460px] xl:w-[528px]" />
        </div>
      </section>

      <section className="mx-auto w-full max-w-(--fd-layout-width) px-6 py-16">
        <h2 className="mb-6 text-xl font-semibold tracking-tight">Explore the docs</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="group rounded-2xl border bg-fd-card p-5 transition-colors hover:border-fd-primary/50 hover:bg-fd-accent"
            >
              <span className="mb-3 inline-flex size-9 items-center justify-center rounded-lg bg-fd-primary/10 text-fd-primary">
                {c.icon}
              </span>
              <h3 className="font-semibold">{c.title}</h3>
              <p className="mt-1 text-sm text-fd-muted-foreground">{c.body}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto w-full max-w-(--fd-layout-width) px-6 pb-20">
        <div className="grid grid-cols-1 gap-6 rounded-2xl border bg-fd-card p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:p-8">
          <div>
            <span className="mb-3 inline-flex size-9 items-center justify-center rounded-lg bg-fd-primary/10 text-fd-primary">
              <Boxes className="size-5" />
            </span>
            <h2 className="text-xl font-semibold tracking-tight">Judging the Buildathon?</h2>
            <p className="mt-2 text-sm text-fd-muted-foreground">
              Everything is hosted, so you don’t need to clone or deploy anything. The quickstart
              walks you through the read-only demo, then a full run with your own Testnet wallet:
              auto-pay, an approval hold, an unlisted seller and a blown budget.
            </p>
            <Link href="/docs/quickstart" className="mt-4 inline-block text-sm font-medium text-fd-primary">
              Go to the judge’s path →
            </Link>
          </div>
          <ul className="grid min-w-0 gap-2 text-sm">
            {[
              ['Dashboard', 'www.kryptwarden.xyz'],
              ['Spend API (indexer)', 'api.kryptwarden.xyz'],
              ['Facilitator & relayer', 'pay.kryptwarden.xyz'],
              ['Paid demo sellers', 'demo-apis.kryptwarden.xyz'],
              ['SDK', 'npmjs.com/package/@kryptwarden/sdk'],
            ].map(([k, v]) => (
              <li key={k} className="flex min-w-0 flex-col gap-0.5 rounded-lg border px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="shrink-0 text-fd-muted-foreground">{k}</span>
                <code className="min-w-0 truncate font-mono text-xs">{v}</code>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
