import { BookMarked, Brain, MessageCircle, Users } from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import { OocTab } from './sidebar/OocTab';
import { PartyTab } from './sidebar/PartyTab';
import { SystemTab } from './sidebar/SystemTab';
import { WorldTab } from './sidebar/WorldTab';

export type SidebarTab = 'party' | 'ooc' | 'world' | 'system';

interface WorldSidebarProps {
  activeTab: SidebarTab;
  onSelectTab: (tab: SidebarTab) => void;
  oocCount: number;
}

export function WorldSidebar({ activeTab, onSelectTab, oocCount }: WorldSidebarProps) {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const world = useRpgStore((s) => s.world);

  if (!roomId || !world || !role) return null;

  return (
    <aside className="flex h-full w-full flex-col border-l border-zinc-800/75 bg-zinc-950/68 backdrop-blur-md md:w-80 lg:w-96">
      <div className="shrink-0 border-b border-zinc-800/70 bg-zinc-900/35 p-2">
        <div className="grid grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-[11px]">
          <button
            type="button"
            onClick={() => onSelectTab('party')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
              activeTab === 'party'
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Party
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('ooc')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
              activeTab === 'ooc'
                ? 'bg-sky-500/20 text-sky-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            OOC
            {oocCount > 0 && (
              <span className="rounded-full bg-sky-500/25 px-1 text-[9px] font-bold text-sky-200">
                {oocCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('world')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
              activeTab === 'world'
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" />
            World
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('system')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
              activeTab === 'system'
                ? 'bg-violet-500/20 text-violet-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            System
          </button>
        </div>
      </div>

      {activeTab === 'ooc' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <OocTab />
        </div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {activeTab === 'party' ? <PartyTab /> : activeTab === 'world' ? <WorldTab /> : <SystemTab />}
        </div>
      )}
    </aside>
  );
}
