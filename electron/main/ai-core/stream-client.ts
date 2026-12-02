/**
 * Real SSE Stream Client (`ai-core/stream-client.ts`).
 * Consumes genuine token-by-token Server-Sent Events from Gemini (`:streamGenerateContent?alt=sse`)
 * and OpenAI-compatible providers (OpenAI, DeepSeek, Qwen, OpenRouter, Groq, Ollama),
 * with transparent fallback to JSON parsing for non-streaming responses or mocked unit tests.
 */

export async function consumeSseDataEvents(
  body: ReadableStream<Uint8Array>,
  onEventData: (data: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (trimmed.startsWith('data:')) {
          const data = trimmed.slice(5).trim();
          if (data && data !== '[DONE]') {
            onEventData(data);
          }
        }
      }
    }

    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const data = tail.slice(5).trim();
      if (data && data !== '[DONE]') {
        onEventData(data);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export interface StreamedGeminiAggregate {
  candidates: Array<{
    content: { role: string; parts: Array<Record<string, unknown>> };
    groundingMetadata?: Record<string, unknown>;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

/**
 * Parses a Gemini SSE response into the standard `GenerateContentResponse` shape
 * while firing `onTextDelta` immediately as each token chunk arrives.
 */
export async function parseGeminiSseResponse(
  res: Response,
  onTextDelta?: (delta: string) => void,
): Promise<StreamedGeminiAggregate & { streamedDeltas: boolean }> {
  const contentType = res.headers?.get?.('content-type') ?? '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const json = (await res.json()) as StreamedGeminiAggregate;
    return { ...json, streamedDeltas: false };
  }

  const aggregatedParts: Array<Record<string, unknown>> = [];
  let textBuffer = '';
  let emittedVisibleDelta = false;
  let groundingMetadata: Record<string, unknown> | undefined;
  let usageMetadata: StreamedGeminiAggregate['usageMetadata'];

  await consumeSseDataEvents(res.body, (data) => {
    try {
      const chunk = JSON.parse(data) as Record<string, any>;
      if (chunk['usageMetadata']) {
        usageMetadata = chunk['usageMetadata'];
      }
      const cand = chunk['candidates']?.[0];
      if (cand?.['groundingMetadata']) {
        groundingMetadata = cand['groundingMetadata'];
      }
      const parts = Array.isArray(cand?.['content']?.['parts']) ? cand['content']['parts'] : [];
      for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        const isThought = part['thought'] === true;
        const hasSignature = Boolean(part['thoughtSignature'] || part['thought_signature']);
        const hasText = typeof part['text'] === 'string' && part['text'].length > 0;

        if (isThought) {
          // Preserve thinking parts verbatim for Gemini 3.x/4.x multi-step tool replay;
          // NEVER stream internal reasoning to onTextDelta or merge into user-visible text.
          aggregatedParts.push({ ...part });
        } else if (hasText && hasSignature) {
          // Preserve exact thoughtSignature part verbatim while streaming visible text delta.
          aggregatedParts.push({ ...part });
          emittedVisibleDelta = true;
          onTextDelta?.(part['text']);
        } else if (hasText) {
          textBuffer += part['text'];
          emittedVisibleDelta = true;
          onTextDelta?.(part['text']);
        } else {
          aggregatedParts.push({ ...part });
        }
      }
    } catch {
      // Ignore malformed SSE keep-alive fragments
    }
  });

  const finalParts: Array<Record<string, unknown>> = [...aggregatedParts];
  if (textBuffer.length > 0) {
    finalParts.push({ text: textBuffer });
  }

  return {
    candidates: [
      {
        content: { role: 'model', parts: finalParts },
        groundingMetadata,
      },
    ],
    usageMetadata,
    streamedDeltas: emittedVisibleDelta,
  };
}

export interface StreamedOpenAiAggregate {
  text: string;
  toolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

/**
 * Parses an OpenAI-compatible SSE stream (OpenAI, Groq, DeepSeek, Qwen, OpenRouter, Ollama)
 * emitting real text deltas via `onTextDelta` and reconstructing streamed tool call arguments.
 */
export async function parseOpenAiSseResponse(
  res: Response,
  onTextDelta?: (delta: string) => void,
): Promise<StreamedOpenAiAggregate> {
  const contentType = res.headers?.get?.('content-type') ?? '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = (await res.json()) as Record<string, any>;
    const msg = data['choices']?.[0]?.['message'] ?? {};
    const toolCalls = Array.isArray(msg['tool_calls'])
      ? msg['tool_calls'].map((tc: any) => {
          let args: Record<string, unknown> = {};
          try {
            args =
              typeof tc.function?.arguments === 'string'
                ? JSON.parse(tc.function.arguments || '{}')
                : (tc.function?.arguments ?? {});
          } catch {
            args = {};
          }
          return { id: tc.id, name: tc.function?.name ?? '', args };
        })
      : [];
    return {
      text: typeof msg['content'] === 'string' ? msg['content'] : '',
      toolCalls,
      usage: data['usage']
        ? {
            promptTokens: data['usage']['prompt_tokens'],
            completionTokens: data['usage']['completion_tokens'],
            totalTokens: data['usage']['total_tokens'],
          }
        : undefined,
    };
  }

  let text = '';
  let usage: StreamedOpenAiAggregate['usage'];
  const partialCalls = new Map<number, { id?: string; name: string; argsStr: string }>();

  await consumeSseDataEvents(res.body, (data) => {
    try {
      const chunk = JSON.parse(data) as Record<string, any>;
      if (chunk['usage']) {
        usage = {
          promptTokens: chunk['usage']['prompt_tokens'],
          completionTokens: chunk['usage']['completion_tokens'],
          totalTokens: chunk['usage']['total_tokens'],
        };
      }
      const delta = chunk['choices']?.[0]?.['delta'];
      if (typeof delta?.['content'] === 'string' && delta['content'].length > 0) {
        text += delta['content'];
        onTextDelta?.(delta['content']);
      }
      if (Array.isArray(delta?.['tool_calls'])) {
        for (const tc of delta['tool_calls']) {
          const idx = typeof tc.index === 'number' ? tc.index : 0;
          const existing = partialCalls.get(idx) ?? { name: '', argsStr: '' };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) existing.argsStr += tc.function.arguments;
          partialCalls.set(idx, existing);
        }
      }
    } catch {
      // ignore keep-alive chunk
    }
  });

  const toolCalls = [...partialCalls.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, tc]) => tc.name.length > 0)
    .map(([, tc]) => {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(tc.argsStr || '{}');
      } catch {
        args = {};
      }
      return { id: tc.id, name: tc.name, args };
    });

  return { text, toolCalls, usage };
}
