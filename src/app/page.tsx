import Link from "next/link";
import { ArrowRight, Check, CircleHelp, FileCheck2, Layers3, MessagesSquare, ShieldCheck, Sparkles } from "lucide-react";
import { SourceText } from "@/components/source-text";
import { EXAMPLE_REQUEST, sampleAnalysis } from "@/lib/sample";

const process = [
  { icon: Sparkles, title: "Start with what you know", body: "Describe your project in your own words. Choose a category and add your constraints." },
  { icon: CircleHelp, title: "Clarify the open decisions", body: "Review confirmed details, unclear wording, questions, risks, and suggested deliverables." },
  { icon: FileCheck2, title: "Approve the brief", body: "Add your answers. Choose which suggestions match what you want. Nothing is accepted for you." },
  { icon: MessagesSquare, title: "Publish and hear from freelancers", body: "Share the approved project and compare proposals from freelancers with relevant skills." },
];

export default function Home() {
  const sample = sampleAnalysis();
  return <>
    <section className="wrap grid gap-10 py-12 md:py-16 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
      <div>
        <p className="text-blue text-sm font-semibold">A clearer start for good work</p>
        <h1 className="mt-4 max-w-2xl text-4xl font-bold sm:text-5xl lg:text-6xl">Turn a rough request into work everyone understands.</h1>
        <p className="text-soft mt-5 max-w-xl text-lg">Clarify your requirements, approve a project brief, and connect with freelancers ready to respond.</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/sign-up?role=client" className="btn btn-primary">Post a project <ArrowRight size={17} aria-hidden /></Link>
          <Link href="/projects" className="btn btn-secondary">Find work</Link>
        </div>
        <p className="text-soft mt-4 text-sm">No account yet? Choose your role when you join.</p>
      </div>
      <figure id="product" className="border-line bg-surface min-w-0 overflow-hidden rounded-lg border shadow-[6px_6px_0_0_var(--color-line)]">
        <div className="border-line border-b p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Project brief preview</p><span className="rounded-full bg-teal-wash px-3 py-1 text-xs font-semibold text-teal">Client approved</span></div>
          <p className="text-soft mt-4 text-xs font-semibold">ORIGINAL REQUEST</p>
          <div className="mt-2 text-sm"><SourceText source={EXAMPLE_REQUEST} analysis={sample} /></div>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
          <div><p className="text-teal flex items-center gap-2 text-sm font-semibold"><Check size={16} aria-hidden /> Clear in your request</p><p className="mt-2 font-semibold">A website for the clothing business</p><p className="text-soft mt-1 text-sm">The brief points to the exact words you provided.</p></div>
          <div><p className="text-amber flex items-center gap-2 text-sm font-semibold"><CircleHelp size={16} aria-hidden /> Your decision</p><p className="mt-2 font-semibold">What does “ready ASAP” mean?</p><p className="text-soft mt-1 text-sm">You add a timeline that works for you.</p></div>
        </div>
        <figcaption className="text-soft border-line border-t px-5 py-3 text-xs">Sample project preview. Example content is not a live analysis or marketplace activity.</figcaption>
      </figure>
    </section>

    <section id="how-it-works" className="border-line bg-surface border-y py-14 sm:py-16">
      <div className="wrap"><p className="text-blue text-sm font-semibold">From first thought to shared scope</p><h2 className="mt-2 text-3xl font-bold sm:text-4xl">A clear path from request to proposal.</h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{process.map((step, index) => { const Icon = step.icon; return <li key={step.title} className="border-line border-t pt-4"><div className="flex items-center gap-3"><span className="text-blue font-display text-2xl font-bold">0{index + 1}</span><Icon size={20} aria-hidden /></div><h3 className="mt-3 text-lg font-bold">{step.title}</h3><p className="text-soft mt-2 text-sm">{step.body}</p></li>; })}</ol>
      </div>
    </section>

    <section className="wrap py-14 sm:py-16"><div className="grid gap-8 md:grid-cols-2 md:items-end"><div><p className="text-blue text-sm font-semibold">One platform, two useful journeys</p><h2 className="mt-2 text-3xl font-bold sm:text-4xl">Make the first conversation count.</h2></div><p className="text-soft max-w-xl">Clients bring a request. Freelancers bring their craft. BriefReady gives both sides a shared, approved place to start.</p></div>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <article id="clients" className="bg-surface border-line rounded-lg border p-6 sm:p-8"><Layers3 className="text-blue" size={24} aria-hidden /><h3 className="mt-4 text-2xl font-bold">For clients</h3><p className="text-soft mt-2">Make your requirements easier to understand before you invite proposals.</p><ul className="mt-5 space-y-3 text-sm">{["Keep your original request intact", "Review exact evidence and open decisions", "Approve suggestions and publish your brief", "Compare freelancer proposals in one place"].map((item) => <li key={item} className="flex gap-2"><Check className="text-teal mt-0.5 shrink-0" size={16} aria-hidden />{item}</li>)}</ul><Link href="/sign-up?role=client" className="btn btn-primary mt-6">Hire talent / Post a project</Link></article>
        <article id="freelancers" className="bg-surface border-line rounded-lg border p-6 sm:p-8"><MessagesSquare className="text-teal" size={24} aria-hidden /><h3 className="mt-4 text-2xl font-bold">For freelancers</h3><p className="text-soft mt-2">Find work with a clearer scope and send a thoughtful proposal.</p><ul className="mt-5 space-y-3 text-sm">{["Create a profile with your skills", "Browse published projects by category", "See the client-approved scope", "Track proposals and awarded projects"].map((item) => <li key={item} className="flex gap-2"><Check className="text-teal mt-0.5 shrink-0" size={16} aria-hidden />{item}</li>)}</ul><Link href="/sign-up?role=freelancer" className="btn btn-secondary mt-6">Find work / Join as freelancer</Link></article>
      </div>
    </section>

    <section id="features" className="border-line bg-surface border-y py-14 sm:py-16"><div className="wrap grid gap-8 md:grid-cols-[0.85fr_1.15fr]"><div><p className="text-blue text-sm font-semibold">Clarity you can inspect</p><h2 className="mt-2 text-3xl font-bold sm:text-4xl">Know what came from you and what still needs a decision.</h2></div><dl className="divide-line divide-y">{[["Requirement evidence", "Confirmed details link to words in your original request."], ["Questions and risks", "See what is unclear and what could affect delivery."], ["A structured brief", "Organize goals, requirements, deliverables, and open questions."], ["Relevant discovery", "Freelancers browse published work by category and skills."], ["Proposals and progress", "Compare proposals and follow the awarded project status." ]].map(([title, body]) => <div key={title} className="grid gap-1 py-4 sm:grid-cols-[12rem_1fr] sm:gap-5"><dt className="font-semibold">{title}</dt><dd className="text-soft text-sm">{body}</dd></div>)}</dl></div></section>

    <section className="wrap grid gap-8 py-14 sm:py-16 md:grid-cols-2 md:items-center"><div><ShieldCheck className="text-teal" size={26} aria-hidden /><h2 className="mt-4 text-3xl font-bold">Your request stays yours.</h2></div><div className="space-y-3"><p className="text-soft">BriefReady can surface unclear wording, missing decisions, and possible risks. You decide what to answer and which suggestions to accept.</p><p className="font-semibold">AI suggestions are never applied without your approval.</p></div></section>

    <section className="border-line bg-surface border-y py-14 sm:py-16"><div className="wrap grid gap-8 md:grid-cols-[0.8fr_1.2fr]"><div><p className="text-blue text-sm font-semibold">Common questions</p><h2 className="mt-2 text-3xl font-bold">Before you get started.</h2></div><div className="divide-line divide-y">{[
      ["Does BriefReady write the brief for me?", "It helps organize your request and can suggest clarifications. You review the result and approve each change before the project is published."],
      ["Can I keep my original request?", "Yes. The original text stays unchanged. Approved answers update the working request used for the brief."],
      ["How do freelancers find projects?", "Freelancers can browse published projects by category or search term, review the approved brief, and submit a proposal."],
      ["Does a matching freelancer count mean they are online?", "No. It counts persisted freelancer profiles marked available with a skill matching the project's category. BriefReady does not track online presence."],
    ].map(([question, answer]) => <details key={question} className="py-4"><summary className="cursor-pointer font-semibold">{question}</summary><p className="text-soft mt-2 text-sm">{answer}</p></details>)}</div></div></section>

    <section className="bg-ink text-white"><div className="wrap grid gap-5 py-10 sm:py-12 md:grid-cols-[1fr_auto] md:items-center"><div><h2 className="text-3xl font-bold">A better brief makes room for better work.</h2><p className="mt-2 max-w-2xl text-white/75">Start with your request or look through projects shared by clients.</p></div><div className="flex flex-col gap-3 sm:flex-row"><Link className="btn bg-white text-ink hover:bg-white/90" href="/sign-up?role=client">Post a project</Link><Link className="btn border-white/50 text-white hover:bg-white/10" href="/projects">Find work</Link></div></div></section>
  </>;
}
