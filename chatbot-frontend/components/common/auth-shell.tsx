import { CheckCircle2, FileText, ShieldCheck, Sparkles } from "lucide-react";

import { ThemeToggle } from "@components/common/theme-toggle";
import { APP_NAME } from "@data";

type AuthShellProps = {
  headline: string;
  description: string;
  mobileSubtitle: string;
  footerText: string;
  highlights: readonly AuthHighlightItem[];
  children: React.ReactNode;
};

const HIGHLIGHT_ICON_MAP = {
  documents: {
    Icon: FileText,
    desktopAccent: "text-indigo-300",
    mobileAccent: "text-indigo-500 dark:text-indigo-400",
  },
  agents: {
    Icon: CheckCircle2,
    desktopAccent: "text-violet-300",
    mobileAccent: "text-violet-500 dark:text-violet-400",
  },
  security: {
    Icon: ShieldCheck,
    desktopAccent: "text-emerald-400",
    mobileAccent: "text-emerald-600 dark:text-emerald-400",
  },
} as const;

export function AuthShell({
  headline,
  description,
  mobileSubtitle,
  footerText,
  highlights,
  children,
}: AuthShellProps) {
  return (
    <div className="min-h-dvh w-full overflow-x-hidden bg-background lg:grid lg:grid-cols-12">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-950 via-violet-950 to-slate-950 p-8 text-white lg:col-span-6 lg:flex xl:p-12 2xl:p-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.08)_1px,transparent_1px)] [background-size:24px_24px]"
        />
        <div className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-fuchsia-500/20 blur-3xl" />

        <div className="relative mx-auto flex h-full w-full max-w-xl flex-col justify-between gap-8">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 backdrop-blur">
                <Sparkles className="h-5 w-5 text-indigo-300" />
              </div>
              <span className="text-lg font-semibold tracking-tight">
                {APP_NAME}
              </span>
            </div>
            <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-medium text-indigo-100 backdrop-blur">
              Enterprise RAG
            </span>
          </div>

          <div className="space-y-6">
            <div className="space-y-3">
              <h1 className="text-3xl font-bold leading-tight tracking-tight xl:text-4xl">
                {headline}
              </h1>
              <p className="max-w-lg text-sm leading-relaxed text-indigo-100/80 xl:text-base">
                {description}
              </p>
            </div>

            <div className="space-y-3">
              {highlights.map((item) => {
                const { Icon, desktopAccent } = HIGHLIGHT_ICON_MAP[item.icon];
                return (
                  <div
                    key={item.title}
                    className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5 backdrop-blur xl:p-4"
                  >
                    <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${desktopAccent}`} />
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-white">
                        {item.title}
                      </p>
                      <p className="text-xs leading-relaxed text-indigo-100/80">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-indigo-200/70">{footerText}</p>
        </div>
      </div>

      <div className="relative flex min-h-dvh flex-col bg-muted/20 lg:col-span-6 lg:min-h-0">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-gradient-to-b from-indigo-500/5 via-violet-500/5 to-transparent"
        />

        <header className="relative z-10 flex w-full items-center justify-between border-b border-border/50 bg-background/80 px-4 py-3 backdrop-blur-md sm:px-6 lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-sm shadow-indigo-500/25">
              <Sparkles className="h-4 w-4" />
            </div>
            <span className="truncate text-base font-semibold tracking-tight">
              {APP_NAME}
            </span>
            <span className="hidden rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground sm:inline-flex">
              Enterprise RAG
            </span>
          </div>
          <ThemeToggle />
        </header>

        <div className="hidden lg:absolute lg:right-6 lg:top-6 lg:z-30 lg:block">
          <ThemeToggle />
        </div>

        <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-10 lg:px-10 lg:py-12">
          <p className="mb-4 w-full max-w-md text-center text-xs text-muted-foreground sm:mb-5 sm:text-sm lg:hidden">
            {mobileSubtitle}
          </p>

          <div className="w-full max-w-md">{children}</div>

          <div className="mt-5 grid w-full max-w-md grid-cols-1 gap-2 sm:mt-6 sm:grid-cols-3 lg:hidden">
            {highlights.map((item) => {
              const { Icon, mobileAccent } = HIGHLIGHT_ICON_MAP[item.icon];
              return (
                <div
                  key={item.title}
                  className="flex items-center gap-2 rounded-lg border border-border/60 bg-card/70 px-3 py-2 text-xs backdrop-blur-sm sm:flex-col sm:items-center sm:justify-center sm:text-center"
                >
                  <Icon className={`h-4 w-4 shrink-0 ${mobileAccent}`} />
                  <span className="font-medium text-foreground/90">
                    {item.shortLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </main>

        <footer className="relative z-10 px-4 pb-5 text-center text-[11px] text-muted-foreground lg:hidden">
          {footerText}
        </footer>
      </div>
    </div>
  );
}
