import { APP_VERSION_LABEL } from '../version';
import { ClankersRealmLogo, ClankersRealmWordmark } from './ClankersRealmLogo';

export function AboutPanel() {
  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center">
        <ClankersRealmLogo size={72} />
        <ClankersRealmWordmark size="hero" />
        <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-0.5 font-mono text-[11px] font-semibold text-amber-200">
          Version {APP_VERSION_LABEL}
        </span>
        <p className="max-w-md text-xs leading-relaxed text-zinc-400">
          A multiplayer AI adventure &amp; survival RPG engine built for grounded worlds, living
          NPCs, and emergent storytelling — right in your browser.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
          <div className="font-semibold text-zinc-100">Private &amp; Local-First</div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
            No sign-ups or central accounts. Your profiles, saved campaigns, custom worlds, and
            artwork stay safely on your own device.
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
          <div className="font-semibold text-zinc-100">Direct Multiplayer &amp; Optional Lock</div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
            Invite friends straight into your adventure with a room link and an optional secret
            passphrase to keep private sessions encrypted.
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
          <div className="font-semibold text-zinc-100">Bring Your Own AI</div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
            Works with free AI Horde, local in-browser models, or your own OpenAI-compatible
            endpoint — with built-in story memory.
          </p>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
          <div className="font-semibold text-zinc-100">Make-Everything World Mold</div>
          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
            Build any genre with custom survival meters, rules, living NPC schedules, weather,
            lighting, and shareable Community Scenarios.
          </p>
        </div>
      </div>
    </div>
  );
}
