import Link from "next/link";
import { currentUser, homeForRole } from "@/lib/auth";
import { ProviderDisclosure } from "./provider-disclosure";
import { SignOutButton } from "./auth-form";
import { MessageNavigation } from "./message-navigation";

function Wordmark() {
  return <Link href="/" className="font-display inline-flex min-h-11 items-center text-xl font-bold tracking-tight">Brief<span className="mark-confirmed">Ready</span></Link>;
}

export async function SiteHeader() {
  const user = await currentUser().catch(() => null);
  const maintenanceMode = process.env.BRIEFREADY_MAINTENANCE_MODE === "1";
  return <>
    <header className="border-line bg-paper z-30 border-b md:sticky md:top-0">
      <div className="wrap flex flex-wrap items-center justify-between gap-x-4 py-2">
        <Wordmark />
        <nav aria-label="Main" className="order-3 -mx-2 flex w-full justify-between md:order-none md:mx-0 md:w-auto md:gap-3">
          <Link href="/#how-it-works" className="text-soft hover:text-ink inline-flex min-h-11 items-center px-2 text-sm font-medium">How it works</Link>
          <Link href="/#clients" className="text-soft hover:text-ink inline-flex min-h-11 items-center px-2 text-sm font-medium">For clients</Link>
          <Link href="/#freelancers" className="text-soft hover:text-ink inline-flex min-h-11 items-center px-2 text-sm font-medium">For freelancers</Link>
          <Link href="/projects" className="text-soft hover:text-ink inline-flex min-h-11 items-center px-2 text-sm font-medium">Find work</Link>
        </nav>
        <div className="flex items-center gap-2">
          {user ? <><MessageNavigation userId={user.id} /><Link className="btn btn-secondary hidden sm:inline-flex" href={homeForRole(user.role)}>My dashboard</Link><SignOutButton /></> : <><Link className="btn btn-quiet" href="/sign-in">Sign in</Link><Link className="btn btn-primary" href="/sign-up">Join BriefReady</Link></>}
        </div>
      </div>
    </header>
    {maintenanceMode && (
      <div className="border-line bg-amber-50 border-b px-4 py-3 text-sm text-ink" role="status" aria-live="polite">
        <p className="wrap">
          BriefReady is temporarily read-only while we prepare the launch. Changes are paused. If a save is blocked,
          keep this page open and copy your text before leaving; try again shortly.
        </p>
      </div>
    )}
  </>;
}

export function SiteFooter() {
  return <footer className="border-line border-t py-8">
    <div className="wrap grid gap-5 sm:grid-cols-[1fr_1fr_2fr] sm:items-center">
      <Wordmark />
      <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1 text-sm"><Link className="text-soft underline underline-offset-2" href="/sign-up?role=client">Post a project</Link><Link className="text-soft underline underline-offset-2" href="/projects">Find work</Link><Link className="text-soft underline underline-offset-2" href="/sign-in">Sign in</Link></nav>
      <p className="text-soft max-w-2xl text-sm">AI suggestions always stay subject to your approval. Text submitted for analysis is sent to <ProviderDisclosure /> and stored with your project session.</p>
    </div>
  </footer>;
}
