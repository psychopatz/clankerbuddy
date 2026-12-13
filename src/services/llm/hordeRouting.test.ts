import { describe, expect, it } from 'vitest';
import {
  isSmallOrDebugHordeModel,
  selectHordeAutoModels,
  type HordeModelRaw,
} from './client';

const SAMPLE_LIVE_MODELS: HordeModelRaw[] = [
  { name: 'koboldcpp/Qwen_Qwen3-0.6B-IQ4_XS', count: 1, queued: 0, eta: 2 },
  { name: 'koboldcpp/hamzah0asadullah/Schauspieler-1B', count: 1, queued: 0, eta: 3 },
  { name: 'koboldcpp/debug-Gemma-4-E2B-it-ARA', count: 1, queued: 0, eta: 3 },
  { name: 'koboldcpp/Llama-3.2-3B-Instruct', count: 2, queued: 0, eta: 4 },
  { name: 'aphrodite/Mistral-Nemo-Instruct-2407-12B', count: 3, queued: 1, eta: 12 },
  { name: 'Qwen/Qwen2.5-14B-Instruct', count: 2, queued: 2, eta: 18 },
  { name: 'koboldcpp/Llama-3.3-70B-Instruct', count: 1, queued: 4, eta: 35 },
];

describe('AI Horde text model quality filter & Fast Mode routing', () => {
  it('classifies <7B and debug models accurately while keeping 7B+ models', () => {
    expect(isSmallOrDebugHordeModel('koboldcpp/Qwen_Qwen3-0.6B-IQ4_XS')).toBe(true);
    expect(isSmallOrDebugHordeModel('koboldcpp/hamzah0asadullah/Schauspieler-1B')).toBe(true);
    expect(isSmallOrDebugHordeModel('koboldcpp/debug-Gemma-4-E2B-it-ARA')).toBe(true);
    expect(isSmallOrDebugHordeModel('koboldcpp/Llama-3.2-3B-Instruct')).toBe(true);
    expect(isSmallOrDebugHordeModel('HuggingFaceTB/SmolLM2-360M-Instruct')).toBe(true);

    expect(isSmallOrDebugHordeModel('aphrodite/Mistral-Nemo-Instruct-2407-12B')).toBe(false);
    expect(isSmallOrDebugHordeModel('Qwen/Qwen2.5-14B-Instruct')).toBe(false);
    expect(isSmallOrDebugHordeModel('koboldcpp/Llama-3.3-70B-Instruct')).toBe(false);
  });

  it('filters out <7B models by default and honors sticky session model + exclusions', () => {
    const quality = selectHordeAutoModels({
      liveModels: SAMPLE_LIVE_MODELS,
      fastMode: false,
    });
    expect(quality.usedFastFallback).toBe(false);
    expect(quality.models).toEqual([
      'aphrodite/Mistral-Nemo-Instruct-2407-12B',
      'Qwen/Qwen2.5-14B-Instruct',
      'koboldcpp/Llama-3.3-70B-Instruct',
    ]);

    const sticky = selectHordeAutoModels({
      liveModels: SAMPLE_LIVE_MODELS,
      fastMode: false,
      preferredModel: 'Qwen/Qwen2.5-14B-Instruct',
      excludedModels: ['aphrodite/Mistral-Nemo-Instruct-2407-12B'],
    });
    expect(sticky.models[0]).toBe('Qwen/Qwen2.5-14B-Instruct');
    expect(sticky.models).not.toContain('aphrodite/Mistral-Nemo-Instruct-2407-12B');
  });

  it('unlocks fast <7B workers when Fast Mode is explicitly enabled', () => {
    const fast = selectHordeAutoModels({
      liveModels: SAMPLE_LIVE_MODELS,
      fastMode: true,
    });
    expect(fast.models[0]).toBe('koboldcpp/Llama-3.2-3B-Instruct');
  });
});
