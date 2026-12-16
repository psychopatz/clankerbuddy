import { useEffect, useState } from 'react';
import { Brain, Cpu, Gauge, HardDrive, Image as ImageIcon, Info, Palette, Settings, ShieldCheck, X } from 'lucide-react';
import {
  deleteCachedOnnxModel,
  listCachedOnnxModels,
  type CachedOnnxModelInfo,
} from '../services/storage/onnxCache';
import { confirmAction } from '../store/useConfirmStore';
import { useRpgStore } from '../store/useRpgStore';
import { APP_VERSION_LABEL } from '../version';
import { AboutPanel } from './AboutPanel';
import { AppearanceTab } from './settings/AppearanceTab';
import { DecisionTab } from './settings/DecisionTab';
import { ImageGenTab } from './studio/ImageGenTab';
import { RagSharingTab } from './studio/RagSharingTab';
import { TextLlmTab } from './studio/TextLlmTab';
import { SystemTab } from './sidebar/SystemTab';

export type SettingsTabId = 'appearance' | 'text' | 'image' | 'decision' | 'rag' | 'system' | 'about';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: SettingsTabId;
}

export function SettingsModal({ open, onClose, initialTab = 'appearance' }: SettingsModalProps) {
  const llmProvider = useRpgStore((s) => s.llmSettings.provider);
  const availableModelsCount = useRpgStore((s) => s.availableModels.length);
  const loadingModels = useRpgStore((s) => s.loadingModels);
  const refreshModels = useRpgStore((s) => s.refreshModels);

  const imageProvider = useRpgStore((s) => s.imageSettings.provider);
  const availableImageModelsCount = useRpgStore((s) => s.availableImageModels.length);
  const loadingImageModels = useRpgStore((s) => s.loadingImageModels);
  const refreshImageModels = useRpgStore((s) => s.refreshImageModels);

  const ragWorkerStatus = useRpgStore((s) => s.ragWorkerStatus);
  const decisionWorkerStatus = useRpgStore((s) => s.decisionWorkerStatus);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const pushToast = useRpgStore((s) => s.pushToast);

  const [section, setSection] = useState<SettingsTabId>(initialTab);
  const [cachedModels, setCachedModels] = useState<Record<string, CachedOnnxModelInfo>>({});

  const refreshCachedModels = () => {
    void listCachedOnnxModels().then(setCachedModels);
  };

  useEffect(() => {
    if (open) {
      setSection(initialTab);
      refreshCachedModels();
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (
      open &&
      (onnxLlmStatus.state === 'ready' ||
        ragWorkerStatus.state === 'ready' ||
        decisionWorkerStatus.state === 'ready')
    ) {
      refreshCachedModels();
    }
  }, [open, onnxLlmStatus.state, ragWorkerStatus.state, decisionWorkerStatus.state]);

  useEffect(() => {
    if (
      open &&
      section === 'text' &&
      llmProvider === 'horde' &&
      availableModelsCount === 0 &&
      !loadingModels
    ) {
      void refreshModels();
    }
    if (
      open &&
      section === 'image' &&
      imageProvider === 'horde' &&
      availableImageModelsCount === 0 &&
      !loadingImageModels
    ) {
      void refreshImageModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, section, llmProvider, imageProvider]);

  if (!open) return null;

  const isAnyOnnxDownloading =
    onnxLlmStatus.state === 'loading' ||
    ragWorkerStatus.state === 'loading' ||
    decisionWorkerStatus.state === 'loading';

  const handleRequestClose = async () => {
    if (isAnyOnnxDownloading) {
      const ok = await confirmAction({
        title: 'ONNX Download in Progress',
        message:
          'An ONNX model is currently downloading/compiling.\n\nClosing Settings hides the progress bar, though the Web Worker will keep finishing in the background. Close anyway?',
        confirmLabel: 'Close Settings',
        cancelLabel: 'Stay & Monitor',
        tone: 'warning',
      });
      if (!ok) return;
    }
    onClose();
  };

  const handleDeleteCachedModel = async (modelId: string) => {
    const ok = await confirmAction({
      title: 'Delete Downloaded ONNX Model?',
      message: `Remove cached weights for "${modelId}" from browser storage? You will need to download it again before running it offline.`,
      confirmLabel: 'Delete Cache',
      cancelLabel: 'Keep Model',
      tone: 'danger',
    });
    if (!ok) return;
    const removed = await deleteCachedOnnxModel(modelId);
    refreshCachedModels();
    if (removed > 0) {
      pushToast({
        variant: 'info',
        title: 'Cached ONNX weights removed',
        description: `Freed ${removed} cached file(s) for ${modelId}.`,
      });
    }
  };

  return (
    <div
      onClick={() => void handleRequestClose()}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 transition-colors ${
        section === 'appearance' ? 'bg-black/40' : 'bg-black/70 backdrop-blur-xs'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="cb-animate-modal flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/95 shadow-2xl backdrop-blur-md"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-100">
              <Settings className="h-4 w-4 text-amber-400" />
              Settings
            </h2>
            <p className="text-xs text-zinc-400">
              Customize appearance, backdrop visibility, audio, AI engines, image generation, and
              party compute sharing.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRequestClose()}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-zinc-800 bg-zinc-900/40 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setSection('appearance')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'appearance'
                ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            Appearance &amp; Audio
          </button>
          <button
            type="button"
            onClick={() => setSection('text')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'text'
                ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            Text LLM
          </button>
          <button
            type="button"
            onClick={() => setSection('image')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'image'
                ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            Image Gen
          </button>
          <button
            type="button"
            onClick={() => setSection('decision')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'decision'
                ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            Decision
          </button>
          <button
            type="button"
            onClick={() => setSection('rag')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'rag'
                ? 'bg-violet-500/20 text-violet-200 ring-1 ring-violet-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            RAG &amp; Sharing
          </button>
          <button
            type="button"
            onClick={() => setSection('system')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'system'
                ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            System &amp; Storage
          </button>
          <button
            type="button"
            onClick={() => setSection('about')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              section === 'about'
                ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/40'
                : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
            }`}
          >
            <Info className="h-3.5 w-3.5" />
            About
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {section === 'appearance' ? (
            <AppearanceTab />
          ) : section === 'text' ? (
            <TextLlmTab
              cachedModels={cachedModels}
              onDeleteCachedModel={handleDeleteCachedModel}
            />
          ) : section === 'image' ? (
            <ImageGenTab />
          ) : section === 'decision' ? (
            <DecisionTab
              cachedModels={cachedModels}
              onDeleteCachedModel={handleDeleteCachedModel}
            />
          ) : section === 'rag' ? (
            <RagSharingTab
              cachedModels={cachedModels}
              onDeleteCachedModel={handleDeleteCachedModel}
            />
          ) : section === 'system' ? (
            <SystemTab />
          ) : (
            <AboutPanel />
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-emerald-400/90">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            All preferences, API keys, and endpoints stay strictly in your browser&apos;s
            localStorage and are never shared over WebRTC.
          </p>
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3">
          <span className="font-mono text-[11px] text-zinc-500">ClankersRealm {APP_VERSION_LABEL}</span>
          <button
            type="button"
            onClick={() => void handleRequestClose()}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
