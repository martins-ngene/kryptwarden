'use client';

import { useTheme } from 'next-themes';
import { use, useEffect, useId, useState } from 'react';

export function Mermaid({ chart }: { chart: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="my-6 min-h-24" aria-hidden />;
  return <MermaidContent chart={chart} />;
}

const cache = new Map<string, Promise<unknown>>();

function cachePromise<T>(key: string, setPromise: () => Promise<T>): Promise<T> {
  const cached = cache.get(key);
  if (cached) return cached as Promise<T>;
  const promise = setPromise();
  cache.set(key, promise);
  return promise;
}

function MermaidContent({ chart }: { chart: string }) {
  const id = useId();
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  const { default: mermaid } = use(cachePromise('mermaid', () => import('mermaid')));

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    fontFamily: 'inherit',
    sequence: { actorFontSize: 15, messageFontSize: 15, noteFontSize: 14, mirrorActors: false, useMaxWidth: true },
    theme: 'base',
    themeVariables: dark
      ? {
          darkMode: true,
          background: '#050608',
          primaryColor: '#0b1a22',
          primaryTextColor: '#e8f7fd',
          primaryBorderColor: '#33d1ff',
          lineColor: '#5fa9c4',
          secondaryColor: '#11141a',
          tertiaryColor: '#11141a',
          actorBkg: '#0b1a22',
          actorBorder: '#33d1ff',
          actorTextColor: '#e8f7fd',
          signalColor: '#9fb3bd',
          signalTextColor: '#e8f7fd',
          noteBkgColor: '#141922',
          noteTextColor: '#e8f7fd',
          edgeLabelBackground: '#0b0d11',
          labelBackground: '#0b0d11',
          fontSize: '15px',
        }
      : {
          primaryColor: '#e6f6fc',
          primaryTextColor: '#0b2530',
          primaryBorderColor: '#0b84ad',
          lineColor: '#4a7d90',
          secondaryColor: '#f3f6f8',
          tertiaryColor: '#f3f6f8',
          actorBkg: '#e6f6fc',
          actorBorder: '#0b84ad',
          edgeLabelBackground: '#ffffff',
          labelBackground: '#ffffff',
          fontSize: '15px',
        },
  });

  const { svg, bindFunctions } = use(
    cachePromise(`${chart}-${resolvedTheme}`, () =>
      mermaid.render(`m${id.replace(/[^a-zA-Z0-9]/g, '')}`, chart.replaceAll('\\n', '\n')),
    ),
  );

  return (
    <div
      className="my-6 flex justify-center overflow-x-auto rounded-xl border bg-fd-card p-4 [&_svg]:max-w-full"
      ref={(el) => {
        if (el) bindFunctions?.(el);
      }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
