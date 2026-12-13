import { describe, expect, it } from 'vitest';
import {
  buildHfSearchUrl,
  formatCompactCount,
  inferRecommendedDtype,
  parseHfSearchResults,
} from './onnxSearch';

describe('Hugging Face ONNX search helpers', () => {
  it('builds valid transformers.js Hub API search URLs', () => {
    const url = buildHfSearchUrl({
      task: 'text-generation',
      query: 'qwen3',
      sort: 'downloads',
      limit: 20,
    });
    expect(url).toContain('filter=transformers.js');
    expect(url).toContain('pipeline_tag=text-generation');
    expect(url).toContain('search=qwen3');
    expect(url).toContain('sort=downloads');
    expect(url).toContain('limit=20');
  });

  it('filters out gated, private, and disabled repos from search results', () => {
    const parsed = parseHfSearchResults([
      {
        id: 'onnx-community/Qwen3-4B-ONNX',
        downloads: 12500,
        likes: 94,
        gated: false,
        tags: ['onnx', 'transformers.js'],
      },
      {
        id: 'meta-llama/Llama-3.2-3B-Gated',
        downloads: 99999,
        gated: 'manual',
      },
      {
        id: 'someone/private-model',
        private: true,
      },
      {
        id: 'HuggingFaceTB/SmolLM2-360M-Instruct',
        downloads: 54000,
        likes: 210,
      },
    ]);

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      id: 'onnx-community/Qwen3-4B-ONNX',
      author: 'onnx-community',
      modelName: 'Qwen3-4B-ONNX',
      recommendedDtype: 'q4f16',
    });
    expect(parsed[1]).toMatchObject({
      id: 'HuggingFaceTB/SmolLM2-360M-Instruct',
      recommendedDtype: 'q4',
    });
  });

  it('formats download counts and infers dtypes cleanly', () => {
    expect(formatCompactCount(450)).toBe('450');
    expect(formatCompactCount(12_400)).toBe('12.4k');
    expect(formatCompactCount(1_850_000)).toBe('1.9M');
    expect(inferRecommendedDtype('onnx-community/Model-q4f16')).toBe('q4f16');
    expect(inferRecommendedDtype('onnx-community/Model-int8')).toBe('q8');
  });
});
