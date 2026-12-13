import { useState } from 'react';
import { BookMarked, Brain, Users } from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import { PartyTab } from './sidebar/PartyTab';
import { SystemTab } from './sidebar/SystemTab';
import { WorldTab } from './sidebar/WorldTab';

type SidebarTab = 'party' | 'world' | 'system';

export function WorldSidebar() {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const world = useRpgStore((s) => s.world);
  const [tab, setTab] = useState<SidebarTab>('party');

  if (!roomId || !world || !role) return null;

  return (
    <aside className="flex h-full w-full flex-col border-l border-zinc-800/90 bg-zinc-950 md:w-80 lg:w-96">
      <div className="shrink-0 border-b border-zinc-800/80 bg-zinc-900/40 p-2.5">
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('party')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
              tab === 'party'
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Party
          </button>
          <button
            type="button"
            onClick={() => setTab('world')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
              tab === 'world'
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" />
            World
          </button>
          <button
            type="button"
            onClick={() => setTab('system')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
              tab === 'system'
                ? 'bg-violet-500/20 text-violet-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            System
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {tab === 'party' ? <PartyTab /> : tab === 'world' ? <WorldTab /> : <SystemTab />}
      </div>
    </aside>
  );
}
