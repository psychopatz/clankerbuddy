import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Heart, Loader2, Search, ShieldCheck } from 'lucide-react';
import {
  formatCompactCount,
  inspectHuggingFaceOnnxRepo,
  searchHuggingFaceOnnxModels,
  type HfOnnxSearchResult,
  type HfSearchSort,
  type HfSearchTask,
} from '../services/hf/onnxSearch';
import type { CachedOnnxModelInfo } from '../services/storage/onnxCache';
import type { OnnxDtype } from '../types/rpg';

interface OnnxHubSearchBoxProps {
  task: HfSearchTask;
  selectedModelId: string;
  loadedModelId?: string;
  cachedModels: Record<string, CachedOnnxModelInfo>;
  onSelectModel: (modelId: string, recommendedDtype: OnnxDtype) => void;
}

export function OnnxHubSearchBox({
  task,
  selectedModelId,
  loadedModelId,
  cachedModels,
  onSelectModel,
}: OnnxHubSearchBoxProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<HfSearchSort>('downloads');
  const [results, setResults] = useState<HfOnnxSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [inspectNote, setInspectNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = async (searchQuery: string, searchSort: HfSearchSort) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    setError(null);
    try {
      const list = await searchHuggingFaceOnnxModels({
        task,
        query: searchQuery,
        sort: searchSort,
        limit: 25,
        signal: ctrl.signal,
      });
      setResults(list);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setError(err instanceof Error ? err.message : 'Hugging Face search failed.');
      }
    } finally {
      if (abortRef.current === ctrl) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void runSearch('', sort);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task]);

  const handlePickResult = async (item: HfOnnxSearchResult) => {
    setInspectingId(item.id);
    setInspectNote(null);
    try {
      const inspected = await inspectHuggingFaceOnnxRepo(item.id);
      if (!inspected.ok) {
        setInspectNote(
          inspected.gated
            ? `"${item.id}" requires gated access and cannot be downloaded anonymously.`
            : `"${item.id}" does not appear to contain .onnx weight files.`
        );
        return;
      }
      onSelectModel(item.id, inspected.recommendedDtype);
      const quantsText =
        inspected.availableDtypes.length > 0
          ? `Quants: ${inspected.availableDtypes.join(', ')}`
          : `${inspected.onnxFiles.length} ONNX file(s)`;
      setInspectNote(`Verified public ONNX repo "${item.id}" (${quantsText}).`);
    } catch (err) {
      // Fallback to direct selection if metadata inspect hits rate-limit
      onSelectModel(item.id, item.recommendedDtype);
      setInspectNote(
        err instanceof Error
          ? `Selected "${item.id}" (could not verify quant list: ${err.message}).`
          : `Selected "${item.id}".`
      );
    } finally {
      setInspectingId(null);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runSearch(query, sort);
              }
            }}
            placeholder={
              task === 'text-generation'
                ? 'Search Hugging Face ONNX LLMs (e.g., qwen3, phi-4, gemma, llama, mistral)...'
                : 'Search Hugging Face ONNX embeddings (e.g., bge, nomic, minilm, gemma)...'
            }
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pr-3 pl-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
          />
        </div>
        <div className="flex gap-1.5">
          <select
            value={sort}
            onChange={(e) => {
              const nextSort = e.target.value as HfSearchSort;
              setSort(nextSort);
              void runSearch(query, nextSort);
            }}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-2 text-xs text-zinc-200 focus:border-violet-500 focus:outline-none"
          >
            <option value="downloads">Most Downloaded</option>
            <option value="likes">Most Liked</option>
            <option value="lastModified">Recently Updated</option>
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={() => void runSearch(query, sort)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-violet-400 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Search
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2 text-[11px] text-rose-300">
          {error}
        </div>
      )}

      {inspectNote && (
        <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-2.5 py-1.5 text-[11px] text-emerald-200">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span className="truncate">{inspectNote}</span>
        </div>
      )}

      <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-2">
        {loading && results.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
            Searching Hugging Face Hub (transformers.js ONNX)...
          </div>
        ) : results.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500">
            No public ungated transformers.js ONNX models matched &ldquo;{query}&rdquo;. Try a broader
            keyword like <code>qwen</code>, <code>llama</code>, <code>phi</code>, or <code>gemma</code>.
          </div>
        ) : (
          results.map((item) => {
            const isSelected = selectedModelId.trim() === item.id;
            const isLoaded = loadedModelId === item.id;
            const isCached = Boolean(cachedModels[item.id]);
            const isInspecting = inspectingId === item.id;

            return (
              <button
                key={item.id}
                type="button"
                disabled={isInspecting}
                onClick={() => void handlePickResult(item)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                  isSelected
                    ? 'border-violet-400/70 bg-violet-500/15 text-violet-100'
                    : 'border-zinc-800/80 bg-zinc-900/50 text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {isInspecting ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-300" />
                    ) : (
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isSelected ? 'text-violet-400' : 'text-zinc-700'
                        }`}
                      />
                    )}
                    <span className="truncate font-mono text-[11px] font-semibold">
                      {item.id}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 pl-5 text-[10px] text-zinc-400">
                    <span className="inline-flex items-center gap-0.5">
                      <Download className="h-2.5 w-2.5" />
                      {formatCompactCount(item.downloads)}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Heart className="h-2.5 w-2.5" />
                      {formatCompactCount(item.likes)}
                    </span>
                    <span className="font-mono text-zinc-500">{item.recommendedDtype}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {isLoaded ? (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                      Loaded
                    </span>
                  ) : isCached ? (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300">
                      Downloaded
                    </span>
                  ) : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
