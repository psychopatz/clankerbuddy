import { describe, expect, it } from 'vitest';
import { extractModelIdFromCacheUrl, extractQuantFromFilename } from './onnxCache';

describe('onnxCache helpers', () => {
  it('parses Hugging Face repo ID and filename from transformers-cache URLs', () => {
    expect(
      extractModelIdFromCacheUrl(
        'https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/main/onnx/model_q4.onnx'
      )
    ).toEqual({
      modelId: 'HuggingFaceTB/SmolLM2-360M-Instruct',
      filename: 'onnx/model_q4.onnx',
    });

    expect(
      extractModelIdFromCacheUrl(
        'https://huggingface.co/TaylorAI/bge-micro-v2/resolve/main/onnx/model_quantized.onnx'
      )
    ).toEqual({
      modelId: 'TaylorAI/bge-micro-v2',
      filename: 'onnx/model_quantized.onnx',
    });

    expect(extractModelIdFromCacheUrl('not-a-url')).toBeNull();
  });

  it('extracts quant label from ONNX weight filenames', () => {
    expect(extractQuantFromFilename('onnx/model_q4f16.onnx')).toBe('q4f16');
    expect(extractQuantFromFilename('onnx/model_q4.onnx')).toBe('q4');
    expect(extractQuantFromFilename('onnx/model_quantized.onnx')).toBe('quantized');
    expect(extractQuantFromFilename('onnx/model.onnx')).toBe('fp32');
    expect(extractQuantFromFilename('config.json')).toBeNull();
  });
});
