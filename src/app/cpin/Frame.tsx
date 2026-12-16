import { Button, Card, Logo } from "@/components/ui";
import { FaceScene } from "./FaceScene";

export function CpinFrame({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <main className="relative min-h-screen overflow-hidden bg-page lg:grid lg:grid-cols-[1.1fr_1fr]">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[image:var(--brand-glow)]" />
      <div className="relative px-4 pt-5 lg:p-7">
        <Logo className="text-2xl lg:hidden" />
        <div className="mt-4 overflow-hidden rounded-3xl border border-line-subtle bg-[#15121b] lg:mt-0 lg:flex lg:h-[calc(100vh-3.5rem)] lg:flex-col">
          <div className="h-[220px] sm:h-[280px] lg:h-auto lg:flex-1">
            <FaceScene />
          </div>
          <div className="border-t border-line-subtle bg-[#0f0d14] px-5 py-3 lg:px-7 lg:py-4">
            <p className="text-base font-semibold text-white lg:text-lg">Look up, you&rsquo;re in</p>
            <p className="text-sm text-white/70">A quick check and the door opens.</p>
          </div>
        </div>
      </div>
      <div className="relative grid place-items-center px-4 pb-10 pt-6 lg:py-0">
        <div className="w-full max-w-sm">
          <Logo className="hidden text-2xl lg:block" />
          <h1 className="text-2xl font-semibold leading-tight tracking-tight text-fg lg:mt-8">{title}</h1>
          <p className="mt-1 text-sm text-fg-secondary">{intro}</p>
          <Card className="mt-6 p-5 shadow-meld-md">{children}</Card>
          <form action="/auth/signout" method="post" className="mt-4 text-center">
            <Button variant="ghost" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </div>
    </main>
  );
}
