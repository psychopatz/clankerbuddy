import { BookMarked, MessageCircle, User, Users, X } from 'lucide-react';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { BodyInspectorPanel } from './sidebar/BodyInspectorPanel';
import { OocTab } from './sidebar/OocTab';
import { PartyTab } from './sidebar/PartyTab';
import { WorldTab } from './sidebar/WorldTab';

export type SidebarTab = 'body' | 'party' | 'ooc' | 'world';

interface WorldSidebarProps {
  activeTab: SidebarTab;
  onSelectTab: (tab: SidebarTab) => void;
  oocCount: number;
  onClose?: () => void;
  onOpenMapModal?: () => void;
}

export function WorldSidebar({
  activeTab,
  onSelectTab,
  oocCount,
  onClose,
  onOpenMapModal,
}: WorldSidebarProps) {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const world = useRpgStore((s) => s.world);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const activeAccount = useRpgStore(getActiveAccount);
  const participants = useRpgStore((s) => s.participants);

  if (!roomId || !world || !role) return null;

  const myAccountId = activeAccount?.id || selfPeerId;
  const myBody = myAccountId ? participants[myAccountId]?.body : undefined;
  const hasUrgentWound = Boolean(
    myBody && (myBody.bleedingRate > 0 || myBody.openWoundCount > 0 || myBody.deceased)
  );

  return (
    <aside className="flex h-full w-full flex-col border-l border-zinc-800/75 bg-zinc-950/68 backdrop-blur-md md:w-[22rem] lg:w-[25rem] xl:w-[27rem]">
      <div className="shrink-0 border-b border-zinc-800/70 bg-zinc-900/35 p-2">
        <div className="flex items-center gap-1.5">
        <div className="grid flex-1 grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-[11px]">
          <button
            type="button"
            onClick={() => onSelectTab('body')}
            className={`relative inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
              activeTab === 'body'
                ? 'bg-rose-500/20 text-rose-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <User className="h-3 w-3" />
            {world.schema?.uiTheme?.bodyTabLabel || 'Character'}
            {hasUrgentWound && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('party')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
              activeTab === 'party'
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Users className="h-3 w-3" />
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
            <MessageCircle className="h-3 w-3" />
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
            <BookMarked className="h-3 w-3" />
            World
          </button>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Hide Side Panel"
            aria-label="Hide Side Panel"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-400 transition hover:border-amber-500/40 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        </div>
      </div>

      {activeTab === 'ooc' ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <OocTab />
        </div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-3 sm:p-4">
          {activeTab === 'body' ? (
            <BodyInspectorPanel />
          ) : activeTab === 'party' ? (
            <PartyTab />
          ) : (
            <WorldTab onOpenMapModal={onOpenMapModal} />
          )}
        </div>
      )}
    </aside>
  );
}
