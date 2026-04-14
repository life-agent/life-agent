/**
 * Query Engine - Core LLM interaction loop
 * Reference: Claude Code src/QueryEngine.ts, shenbi-agent-sdk query_engine.py
 */

import Anthropic from '@anthropic-ai/sdk';
import type {
  Message,
  Tool,
  SSEEvent,
  ToolContext,
  ToolResult,
  Logger,
  QueryEngineConfig,
} from './types.js';
import { createLogger } from './utils/logger.js';

interface ToolUse {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export class QueryEngine {
  private client: Anthropic;
  private model: string;
  private tools: Tool[];
  private systemPrompt: string;
  private maxTurns: number;
  private logger: Logger;

  constructor(config: QueryEngineConfig) {
    this.client = new Anthropic({
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
    });
    this.model = config.model;
    this.tools = config.tools;
    this.systemPrompt = config.systemPrompt || 'You are a helpful assistant.';
    this.maxTurns = config.maxTurns || 50;
    this.logger = config.logger || createLogger('QueryEngine');

    this.logger.info(
      `QueryEngine initialized with ${this.tools.length} tools: ${this.tools.map((t) => t.name).join(', ')}`
    );
  }

  /**
   * Submit user input and generate SSE event stream
   * This is the main entry point - implements the core while(true) loop
   */
  async *submit(
    messages: Message[],
    userInput: string,
    sessionId: string,
    agentDataDir: string,
    streamEvent: (event: SSEEvent) => Promise<void>
  ): AsyncGenerator<SSEEvent, void, unknown> {
    this.logger.info(`Submitting user input: ${userInput.slice(0, 50)}...`);

    // Add user message to history
    if (userInput) {
      messages.push({ role: 'user', content: userInput });
    }

    // Track tool uses for this turn
    const toolUses: ToolUse[] = [];
    let currentText = '';
    let currentToolUse: ToolUse | null = null;
    let currentToolInputJson = ''; // Accumulate partial JSON

    // Yield message start
    const startEvent: SSEEvent = {
      type: 'message_start',
      message: { id: sessionId, role: 'assistant' },
    };
    yield startEvent;
    await streamEvent(startEvent);

    let turnCount = 0;

    while (turnCount < this.maxTurns) {
      turnCount++;
      this.logger.info(`Turn ${turnCount}/${this.maxTurns}`);

      try {
        // Call LLM with streaming
        const stream = await this.callLLM(messages);

        // Process stream
        currentText = '';
        currentToolUse = null;

        for await (const event of stream) {
          // Handle different event types
          if (event.type === 'content_block_delta') {
            if (event.delta.type === 'text_delta') {
              const text = event.delta.text;
              currentText += text;

              const deltaEvent: SSEEvent = {
                type: 'content_block_delta',
                delta: { type: 'text', text },
              };
              yield deltaEvent;
              await streamEvent(deltaEvent);
            } else if (event.delta.type === 'input_json_delta') {
              // Accumulate partial JSON
              if (currentToolUse) {
                currentToolInputJson += event.delta.partial_json;
              }
            }
          } else if (event.type === 'content_block_start') {
            if (event.content_block.type === 'tool_use') {
              currentToolInputJson = ''; // Reset accumulated JSON
              currentToolUse = {
                id: event.content_block.id,
                name: event.content_block.name,
                input: {}, // Will be filled when content_block_stop arrives
              };
              toolUses.push(currentToolUse);

              // Notify about tool use start
              const startEvent: SSEEvent = {
                type: 'content_block_start',
                content_block: {
                  type: 'tool_use',
                  id: currentToolUse.id,
                  name: currentToolUse.name,
                  input: currentToolUse.input,
                },
              };
              yield startEvent;
              await streamEvent(startEvent);
            }
          } else if (event.type === 'content_block_stop') {
            // Parse accumulated JSON for tool input
            if (currentToolUse && currentToolInputJson) {
              try {
                const parsedInput = JSON.parse(currentToolInputJson);
                currentToolUse.input = parsedInput;
                currentToolInputJson = '';
              } catch (e) {
                this.logger.error(`Failed to parse tool input JSON: ${currentToolInputJson}`, e);
              }
            }
          }
        }

        // Check if there are tool uses
        if (toolUses.length > 0) {
          // Add assistant message with tool uses
          const assistantContent: Message['content'] = toolUses.map((toolUse) => ({
            type: 'tool_use',
            id: toolUse.id,
            name: toolUse.name,
            input: toolUse.input,
          }));

          messages.push({
            role: 'assistant',
            content: assistantContent,
          });

          // Execute tools
          for (const toolUse of toolUses) {
            const result = await this.executeTool(toolUse, sessionId, agentDataDir, streamEvent);

            // Add tool result to messages
            messages.push({
              role: 'user',
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: toolUse.id,
                  content: result.content,
                  is_error: result.isError,
                },
              ],
            });

            // Clear tool uses for next iteration
            toolUses.length = 0;
          }

          // Continue loop for next LLM call
          continue;
        }

        // No tool uses - add assistant message with text
        if (currentText) {
          messages.push({
            role: 'assistant',
            content: currentText,
          });
        }

        // Done
        break;
      } catch (error) {
        this.logger.error(error, 'LLM call failed');
        const errorEvent: SSEEvent = {
          type: 'error',
          error: error instanceof Error ? error.message : String(error),
        };
        yield errorEvent;
        await streamEvent(errorEvent);
        return;
      }
    }

    if (turnCount >= this.maxTurns) {
      this.logger.warn(`Reached max turns (${this.maxTurns})`);
    }

    // Yield message stop
    const stopEvent: SSEEvent = { type: 'message_stop' };
    yield stopEvent;
    await streamEvent(stopEvent);
  }

  /**
   * Call LLM with current messages
   */
  private async callLLM(messages: Message[]): Promise<AsyncIterable<Anthropic.Messages.MessageStreamEvent>> {
    const toolsForAPI = this.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }));

    this.logger.debug(`Calling LLM with ${messages.length} messages`);

    return this.client.messages.create({
      model: this.model,
      messages: messages as Anthropic.Messages.MessageParam[],
      tools: toolsForAPI,
      max_tokens: 4096,
      stream: true,
      system: this.systemPrompt,
    });
  }

  /**
   * Execute a tool
   */
  private async executeTool(
    toolUse: ToolUse,
    sessionId: string,
    agentDataDir: string,
    streamEvent: (event: SSEEvent) => Promise<void>
  ): Promise<ToolResult> {
    this.logger.info(`Executing tool: ${toolUse.name}`);

    // Find tool
    const tool = this.tools.find((t) => t.name === toolUse.name);
    if (!tool) {
      return { content: { error: `Tool not found: ${toolUse.name}` }, isError: true };
    }

    // Create tool context
    const context: ToolContext = {
      sessionId,
      toolUseId: toolUse.id,
      agentDataDir,
      streamEvent,
      fileRegistry: new Map(),
    };

    const startTime = Date.now();

    try {
      const result = await tool.execute(toolUse.input, context);
      const duration = Date.now() - startTime;

      // Stream tool result
      const resultEvent: SSEEvent = {
        type: 'tool_result',
        tool_use_id: toolUse.id,
        content: result.content as Record<string, unknown>,
        duration,
      };
      await streamEvent(resultEvent);

      this.logger.info(`Tool ${toolUse.name} completed in ${duration}ms`);
      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      this.logger.error(`Tool ${toolUse.name} failed:`, error);

      const errorResult: ToolResult = {
        content: { error: error instanceof Error ? error.message : String(error) },
        isError: true,
      };

      const resultEvent: SSEEvent = {
        type: 'tool_result',
        tool_use_id: toolUse.id,
        content: errorResult.content as Record<string, unknown>,
        duration,
      };
      await streamEvent(resultEvent);

      return errorResult;
    }
  }
}
