/**
 * Universal AI Gateway for P2P Decisor.
 * Executes completions and structured function-calling across:
 * - Google Gemini (REST v1beta)
 * - OpenAI (ChatGPT / GPT-4o)
 * - Anthropic (Claude 3.5 Sonnet)
 * - DeepSeek (DeepSeek-V3 / DeepSeek-R1 via OpenAI-compatible REST)
 * - Qwen / OpenRouter (Qwen 2.5 72B)
 */

import type {
  AiProviderType,
  UniversalToolDefinition,
  ChatMessage,
  AiCompletionResult,
  ToolCallRequest,
  AiGatewayConfig,
  GroundingSource,
} from './types';
import { parseOpenAiSseResponse } from '../ai-core/stream-client';

export const DEFAULT_PROVIDER_MODELS: Record<AiProviderType, string> = {
  gemini: 'gemini-3.8-flash',
  openai: 'gpt-4o',
  anthropic: 'claude-3-5-sonnet-20241022',
  deepseek: 'deepseek-chat',
  qwen: 'qwen/qwen-2.5-72b-instruct',
  openrouter: 'qwen/qwen-2.5-72b-instruct',
  groq: 'llama-3.3-70b-versatile',
  ollama: 'llama3.2:latest',
};

export class UniversalAiGateway {
  private buildFetchSignal(callerSignal?: AbortSignal, timeoutMs = 30_000): AbortSignal {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    if (callerSignal && typeof AbortSignal.any === 'function') {
      return AbortSignal.any([timeoutSignal, callerSignal]);
    }
    return callerSignal ?? timeoutSignal;
  }

  /**
   * Dispatches a single chat completion step to the configured AI provider.
   */
  async complete(
    config: AiGatewayConfig,
    messages: ChatMessage[],
    tools: UniversalToolDefinition[] = [],
  ): Promise<AiCompletionResult> {
    const provider = config.provider;
    const model = config.model || DEFAULT_PROVIDER_MODELS[provider] || 'gemini-3.8-flash';

    switch (provider) {
      case 'gemini':
        return this.completeGemini(
          config.apiKey,
          model,
          messages,
          tools,
          config.temperature,
          config.enableGoogleSearch,
          config.signal,
        );
      case 'openai':
      case 'deepseek':
      case 'qwen':
      case 'openrouter':
      case 'groq':
      case 'ollama':
        return this.completeOpenAiCompatible(provider, config.apiKey, model, messages, tools, config);
      case 'anthropic':
        return this.completeAnthropic(
          config.apiKey,
          model,
          messages,
          tools,
          config.temperature,
          config.signal,
        );
      default:
        throw new Error(`Proveedor de IA no reconocido: ${provider}`);
    }
  }

  /**
   * Tests connectivity and credential validity for a selected provider.
   */
  async testConnection(
    provider: AiProviderType,
    apiKey: string,
    model?: string,
    customEndpoint?: string,
  ): Promise<{ success: boolean; model: string; message: string }> {
    const effectiveModel = model || DEFAULT_PROVIDER_MODELS[provider];

    try {
      if (provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(effectiveModel)}`;
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: this.buildFetchSignal(undefined, 12_000),
        });
        if (res.ok) {
          return {
            success: true,
            model: effectiveModel,
            message: `¡Conexión validada con Google Gemini (${effectiveModel})!`,
          };
        }
        const err = await res.text();
        return {
          success: false,
          model: effectiveModel,
          message: `Error de Google Gemini (HTTP ${res.status}): ${err}`,
        };
      }

      if (provider === 'ollama') {
        const safeChatUrl = this.assertLoopbackOllamaEndpoint(customEndpoint);
        const base = safeChatUrl.replace(/\/v1\/chat\/completions\/?$/, '');
        const res = await fetch(`${base}/api/tags`, {
          method: 'GET',
          signal: this.buildFetchSignal(undefined, 6_000),
        });
        if (res.ok) {
          const json = (await res.json()) as { models?: Array<{ name?: string }> };
          const count = Array.isArray(json.models) ? json.models.length : 0;
          return {
            success: true,
            model: effectiveModel,
            message: `¡Ollama local conectado (${count} modelos disponibles en ${base})!`,
          };
        }
        return {
          success: false,
          model: effectiveModel,
          message: `Ollama local respondió HTTP ${res.status}. Verificá que ollama serve esté activo.`,
        };
      }

      if (
        provider === 'openai' ||
        provider === 'deepseek' ||
        provider === 'qwen' ||
        provider === 'openrouter' ||
        provider === 'groq'
      ) {
        const endpoint = this.resolveEndpoint(provider, customEndpoint);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: effectiveModel,
            messages: [{ role: 'user', content: 'Ping' }],
            max_tokens: 5,
          }),
        });
        if (res.ok) {
          return {
            success: true,
            model: effectiveModel,
            message: `¡Conexión exitosa con ${provider.toUpperCase()} (${effectiveModel})!`,
          };
        }
        const err = await res.text();
        return {
          success: false,
          model: effectiveModel,
          message: `Error al conectar con ${provider.toUpperCase()} (HTTP ${res.status}): ${err}`,
        };
      }

      if (provider === 'anthropic') {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: effectiveModel,
            messages: [{ role: 'user', content: 'Ping' }],
            max_tokens: 5,
          }),
        });
        if (res.ok) {
          return {
            success: true,
            model: effectiveModel,
            message: `¡Conexión exitosa con Anthropic Claude (${effectiveModel})!`,
          };
        }
        const err = await res.text();
        return {
          success: false,
          model: effectiveModel,
          message: `Error con Anthropic Claude (HTTP ${res.status}): ${err}`,
        };
      }

      return {
        success: false,
        model: effectiveModel,
        message: `Proveedor ${provider} no soportado para prueba de conexión.`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        model: effectiveModel,
        message: `Error de red al conectar con ${provider}: ${msg}`,
      };
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 1. Google Gemini Implementation
  // ───────────────────────────────────────────────────────────────────────────
  private async completeGemini(
    apiKey: string,
    model: string,
    messages: ChatMessage[],
    tools: UniversalToolDefinition[],
    temperature = 0.2,
    enableGoogleSearch = true,
    callerSignal?: AbortSignal,
  ): Promise<AiCompletionResult> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    // System instruction extraction
    const systemMsg = messages.find((m) => m.role === 'system');
    const systemInstruction = systemMsg
      ? { parts: [{ text: systemMsg.content }] }
      : undefined;

    // Convert messages to Gemini format
    const contents: Array<{
      role: 'user' | 'model';
      parts: any[];
    }> = [];

    for (const msg of messages) {
      if (msg.role === 'system') continue;

      if (msg.role === 'user') {
        contents.push({
          role: 'user',
          parts: [{ text: msg.content }],
        });
      } else if (msg.role === 'assistant') {
        const parts: any[] = [];
        if (msg.content) parts.push({ text: msg.content });
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          for (const tc of msg.toolCalls) {
            const fcPart: Record<string, unknown> = {
              functionCall: {
                name: tc.name,
                args: tc.args,
              },
            };
            const sig = (tc as { thoughtSignature?: string }).thoughtSignature;
            if (sig) {
              fcPart['thoughtSignature'] = sig;
            }
            parts.push(fcPart);
          }
        }
        contents.push({ role: 'model', parts });
      } else if (msg.role === 'tool' && msg.toolResponse) {
        // Function responses in Gemini are sent as role 'user' with functionResponse part
        contents.push({
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: msg.toolResponse.name,
                response: {
                  name: msg.toolResponse.name,
                  content: msg.toolResponse.content,
                },
              },
            },
          ],
        });
      }
    }

    // Convert tools to Gemini functionDeclarations
    const functionDeclarations = tools.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: {
        type: 'OBJECT' as const,
        properties: this.cleanGeminiSchemaProperties(t.parameters.properties),
        required: t.parameters.required || [],
      },
    }));

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens: 2048,
      },
    };

    if (systemInstruction) {
      body['systemInstruction'] = systemInstruction;
    }

    const geminiTools: any[] = [];
    if (functionDeclarations.length > 0) {
      geminiTools.push({ functionDeclarations });
    }
    // Enable real-time Google Search Grounding unless explicitly disabled for deterministic CRM agents
    if (enableGoogleSearch !== false) {
      geminiTools.push({ googleSearch: {} });
    }

    if (geminiTools.length > 0) {
      body['tools'] = geminiTools;
    }

    let res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: this.buildFetchSignal(callerSignal, 30_000),
    });

    if (!res.ok && functionDeclarations.length > 0) {
      // If the model variant rejects googleSearch or grounding quota is unavailable, fallback cleanly with functionDeclarations
      body['tools'] = [{ functionDeclarations }];
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: this.buildFetchSignal(callerSignal, 30_000),
      });
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API Error (HTTP ${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      candidates?: {
        content?: {
          parts?: {
            text?: string;
            thought?: boolean;
            thoughtSignature?: string;
            thought_signature?: string;
            functionCall?: { name: string; args: Record<string, unknown> };
          }[];
        };
        groundingMetadata?: {
          webSearchQueries?: string[];
          groundingChunks?: { web?: { uri?: string; title?: string } }[];
        };
      }[];
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const firstCandidate = data.candidates?.[0];
    const parts = firstCandidate?.content?.parts || [];
    const textPart = parts.find((p) => p.text && !p.thought) ?? parts.find((p) => p.text);
    const functionCalls = parts
      .filter((p) => p.functionCall && p.functionCall.name)
      .map((p) => {
        const sig = p.thoughtSignature ?? p.thought_signature;
        return {
          name: p.functionCall!.name,
          args: p.functionCall!.args || {},
          ...(sig ? { thoughtSignature: sig } : {}),
        };
      });

    const groundingMeta = firstCandidate?.groundingMetadata;
    const sources: GroundingSource[] = [];
    if (groundingMeta?.groundingChunks && Array.isArray(groundingMeta.groundingChunks)) {
      for (const chunk of groundingMeta.groundingChunks) {
        if (chunk.web?.uri) {
          sources.push({
            title: chunk.web.title || chunk.web.uri,
            uri: chunk.web.uri,
          });
        }
      }
    }
    const searchQueries = Array.isArray(groundingMeta?.webSearchQueries)
      ? groundingMeta.webSearchQueries
      : undefined;

    return {
      text: textPart?.text || '',
      toolCalls: functionCalls.length > 0 ? functionCalls : undefined,
      provider: 'gemini',
      model,
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount,
        completionTokens: data.usageMetadata?.candidatesTokenCount,
        totalTokens: data.usageMetadata?.totalTokenCount,
      },
      sources: sources.length > 0 ? sources : undefined,
      searchQueries,
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 2. OpenAI / DeepSeek / Qwen (OpenAI Compatible)
  // ───────────────────────────────────────────────────────────────────────────
  private async completeOpenAiCompatible(
    provider: AiProviderType,
    apiKey: string,
    model: string,
    messages: ChatMessage[],
    tools: UniversalToolDefinition[],
    config: AiGatewayConfig,
  ): Promise<AiCompletionResult> {
    const endpoint = this.resolveEndpoint(provider, config.customEndpoint);

    // Convert messages to OpenAI chat format
    const formattedMessages: any[] = messages.map((m) => {
      if (m.role === 'tool' && m.toolResponse) {
        return {
          role: 'tool',
          tool_call_id: m.toolResponse.id || `call_${m.toolResponse.name}`,
          content: JSON.stringify(m.toolResponse.content),
        };
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc, idx) => ({
            id: tc.id || `call_${tc.name}_${idx}`,
            type: 'function',
            function: {
              name: tc.name,
              arguments: JSON.stringify(tc.args),
            },
          })),
        };
      }
      if (m.role === 'user' && Array.isArray(m.attachments) && m.attachments.length > 0) {
        const parts: Array<Record<string, unknown>> = [{ type: 'text', text: m.content }];
        for (const att of m.attachments) {
          if (att.mimeType.startsWith('image/') && att.dataBase64) {
            parts.push({
              type: 'image_url',
              image_url: { url: `data:${att.mimeType};base64,${att.dataBase64}` },
            });
          }
        }
        return { role: 'user', content: parts };
      }
      return {
        role: m.role,
        content: m.content,
      };
    });

    // Convert tools to OpenAI format
    const formattedTools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: {
          type: 'object',
          properties: this.cleanOpenAiSchemaProperties(t.parameters.properties),
          required: t.parameters.required || [],
        },
      },
    }));

    const wantsStream = Boolean(config.onTextDelta);
    const body: Record<string, unknown> = {
      model,
      messages: formattedMessages,
      temperature: config.temperature ?? 0.2,
      max_tokens: config.maxTokens ?? 2048,
      ...(wantsStream ? { stream: true } : {}),
    };

    if (formattedTools.length > 0) {
      body['tools'] = formattedTools;
      body['tool_choice'] = 'auto';
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey && provider !== 'ollama') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    } else if (apiKey && provider === 'ollama') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: this.buildFetchSignal(config.signal, 30_000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`${provider.toUpperCase()} API Error (HTTP ${res.status}): ${errText}`);
    }

    const parsed = await parseOpenAiSseResponse(res, config.onTextDelta);
    const toolCalls: ToolCallRequest[] | undefined =
      parsed.toolCalls.length > 0 ? parsed.toolCalls : undefined;

    return {
      text: parsed.text,
      toolCalls,
      provider,
      model,
      usage: parsed.usage,
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // 3. Anthropic Claude Implementation
  // ───────────────────────────────────────────────────────────────────────────
  private async completeAnthropic(
    apiKey: string,
    model: string,
    messages: ChatMessage[],
    tools: UniversalToolDefinition[],
    temperature = 0.2,
    callerSignal?: AbortSignal,
  ): Promise<AiCompletionResult> {
    const url = 'https://api.anthropic.com/v1/messages';

    const systemMsg = messages.find((m) => m.role === 'system');
    const systemPrompt = systemMsg ? systemMsg.content : undefined;

    // Convert messages for Anthropic
    const anthropicMessages: any[] = [];
    for (const msg of messages) {
      if (msg.role === 'system') continue;

      if (msg.role === 'user') {
        anthropicMessages.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant') {
        const content: any[] = [];
        if (msg.content) content.push({ type: 'text', text: msg.content });
        if (msg.toolCalls && msg.toolCalls.length > 0) {
          for (const tc of msg.toolCalls) {
            content.push({
              type: 'tool_use',
              id: tc.id || `call_${tc.name}`,
              name: tc.name,
              input: tc.args,
            });
          }
        }
        anthropicMessages.push({ role: 'assistant', content });
      } else if (msg.role === 'tool' && msg.toolResponse) {
        anthropicMessages.push({
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: msg.toolResponse.id || `call_${msg.toolResponse.name}`,
              content: JSON.stringify(msg.toolResponse.content),
              is_error: msg.toolResponse.isError || false,
            },
          ],
        });
      }
    }

    const anthropicTools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: {
        type: 'object',
        properties: this.cleanOpenAiSchemaProperties(t.parameters.properties),
        required: t.parameters.required || [],
      },
    }));

    const body: Record<string, unknown> = {
      model,
      messages: anthropicMessages,
      max_tokens: 2048,
      temperature,
    };

    if (systemPrompt) body['system'] = systemPrompt;
    if (anthropicTools.length > 0) body['tools'] = anthropicTools;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: this.buildFetchSignal(callerSignal, 30_000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Anthropic Claude API Error (HTTP ${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      content?: Array<{
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: Record<string, unknown>;
      }>;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
      };
    };

    let text = '';
    const toolCalls: ToolCallRequest[] = [];

    for (const part of data.content || []) {
      if (part.type === 'text' && part.text) {
        text += part.text;
      } else if (part.type === 'tool_use' && part.name) {
        toolCalls.push({
          id: part.id,
          name: part.name,
          args: part.input || {},
        });
      }
    }

    return {
      text,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      provider: 'anthropic',
      model,
      usage: {
        promptTokens: data.usage?.input_tokens,
        completionTokens: data.usage?.output_tokens,
        totalTokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
      },
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Helper Utilities
  // ───────────────────────────────────────────────────────────────────────────
  private assertLoopbackOllamaEndpoint(customEndpoint?: string): string {
    const raw = (customEndpoint || 'http://127.0.0.1:11434/v1/chat/completions').trim();
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new Error('Ollama endpoint inválido: debe ser una URL HTTP loopback (127.0.0.1 o localhost).');
    }
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'http:' ||
      (host !== '127.0.0.1' && host !== 'localhost') ||
      parsed.username ||
      parsed.password
    ) {
      throw new Error(
        `Ollama bloqueado por política anti-SSRF: solo se permite http://127.0.0.1 o http://localhost sin credenciales (recibido: ${parsed.origin}).`,
      );
    }
    return parsed.toString();
  }

  private resolveEndpoint(provider: AiProviderType, customEndpoint?: string): string {
    if (provider === 'ollama') {
      return this.assertLoopbackOllamaEndpoint(customEndpoint);
    }
    if (customEndpoint) return customEndpoint;
    switch (provider) {
      case 'openai':
        return 'https://api.openai.com/v1/chat/completions';
      case 'deepseek':
        return 'https://api.deepseek.com/chat/completions';
      case 'qwen':
      case 'openrouter':
        return 'https://openrouter.ai/api/v1/chat/completions';
      case 'groq':
        return 'https://api.groq.com/openai/v1/chat/completions';
      default:
        return 'https://api.openai.com/v1/chat/completions';
    }
  }

  private cleanGeminiSchemaProperties(props: Record<string, any>): Record<string, any> {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(props || {})) {
      let rawType = v?.type;
      let isNullable = Boolean(v?.nullable);
      if (Array.isArray(rawType)) {
        isNullable = isNullable || rawType.some((t) => String(t).toLowerCase() === 'null');
        const primary = rawType.find((t) => String(t).toLowerCase() !== 'null') || 'STRING';
        rawType = String(primary).toUpperCase();
      } else {
        rawType = String(rawType || 'STRING').toUpperCase();
      }

      clean[k] = {
        type: rawType,
        description: v?.description || '',
      };
      if (isNullable) clean[k].nullable = true;
      if (v?.enum) clean[k].enum = v.enum.filter((e: unknown) => e !== null);
      if (v?.properties) clean[k].properties = this.cleanGeminiSchemaProperties(v.properties);
      if (v?.required) clean[k].required = v.required;
      if (v?.items) {
        const itemSchema: Record<string, any> = {
          type: String(v.items.type || 'OBJECT').toUpperCase(),
        };
        if (v.items.description) itemSchema.description = v.items.description;
        if (v.items.properties) {
          itemSchema.properties = this.cleanGeminiSchemaProperties(v.items.properties);
        }
        if (v.items.required) itemSchema.required = v.items.required;
        clean[k].items = itemSchema;
      }
    }
    return clean;
  }

  private cleanOpenAiSchemaProperties(props: Record<string, any>): Record<string, any> {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(props || {})) {
      const normalizedType = Array.isArray(v?.type)
        ? v.type.map((t: unknown) => String(t).toLowerCase())
        : String(v?.type || 'string').toLowerCase();

      clean[k] = {
        type: normalizedType,
        description: v?.description || '',
      };
      if (v?.enum) clean[k].enum = v.enum;
      if (v?.properties) clean[k].properties = this.cleanOpenAiSchemaProperties(v.properties);
      if (v?.required) clean[k].required = v.required;
      if (v?.items) {
        const itemSchema: Record<string, any> = {
          type: String(v.items.type || 'object').toLowerCase(),
        };
        if (v.items.description) itemSchema.description = v.items.description;
        if (v.items.properties) {
          itemSchema.properties = this.cleanOpenAiSchemaProperties(v.items.properties);
        }
        if (v.items.required) itemSchema.required = v.items.required;
        clean[k].items = itemSchema;
      }
    }
    return clean;
  }
}
