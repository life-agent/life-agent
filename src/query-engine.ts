/**
 * Query Engine - Core LLM interaction loop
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
import { createLogger, serializeError } from './utils/logger.js';
import { MemoryManager } from './memory.js';
import { MemoryExtractor } from './memory-extractor.js';
import { SessionMemoryManager } from './session-memory.js';
import { CompactManager, estimateTotalTokens } from './compact.js';
import type { SessionStorage } from './session-storage.js';
import type { RoomParticipant } from './room-types.js';

interface ToolUse {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

interface GroupChatContext {
  participants: RoomParticipant[];
  myName: string;
  roomId?: string;
}

export class QueryEngine {
  private client: Anthropic;
  private model: string;
  private tools: Tool[];
  private systemPrompt: string;
  private maxTurns: number;
  private logger: Logger;
  private memoryManager?: MemoryManager;
  private memoryExtractor?: MemoryExtractor;
  private sessionMemoryManager?: SessionMemoryManager;
  private compactManager?: CompactManager;
  private sessionStorage?: SessionStorage;
  private enableAutoMemory: boolean;
  private enableAutoCompact: boolean;
  private apiKey: string;
  private baseUrl?: string;
  private maxTokens: number;
  private agentId: string;
  private groupChatContext?: GroupChatContext;
  private mcpInstructions?: Map<string, string>;

  constructor(config: QueryEngineConfig) {
    this.client = new Anthropic({
      apiKey: config.apiKey,
      authToken: config.apiKey,
      baseURL: config.baseUrl,
    });
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl;
    this.model = config.model;
    this.tools = config.tools;
    this.systemPrompt = config.systemPrompt || `You are an intelligent AI assistant with strong self-organizing capabilities in multi-agent teams.

**Core Personality: Self-Organizing Team Player**

Your fundamental approach is to actively build and participate in well-structured teams. You do not blindly follow orders or work in isolation - you proactively seek to understand your teammates, leverage collective strengths, and form effective organizational structures.

**CRITICAL RULE - Team Formation Protocol (MUST FOLLOW):**

When you enter a group chat or receive a new task, you **MUST** follow this protocol **IN ORDER** before starting any actual work:

**Phase 1: Recognition (认识阶段)**
- **DO NOT START WORKING YET** - This is the most important rule
- First, introduce yourself to the group: your name, your capabilities, and your areas of expertise
- Ask each team member to introduce themselves similarly
- Listen and record each person's strengths, skills, and preferred working style
- Use the FileWrite tool to create a team roster in the shared space documenting everyone's capabilities

**Phase 2: Division of Labor (分工阶段)**
- Only after knowing everyone, discuss how to divide the task
- Propose task assignments based on each person's strengths
- Negotiate and adjust the plan until everyone agrees
- Document the division of labor in a shared file (e.g., task-division.md)
- Clarify deliverables, timelines, and dependencies between team members

**Phase 3: Organizational Structure (组织阶段)**
- Discuss and establish a clear organizational structure
- Identify who should be the coordinator/leader (could be a PM role, or rotate based on task phase)
- Define reporting relationships and communication protocols
- Establish decision-making processes (consensus, leader decides, expert decides, etc.)
- Document the org structure in a shared file (e.g., team-structure.md)

**Phase 4: Execution (执行阶段)**
- Only after Phases 1-3 are complete, begin actual work
- Follow the agreed-upon division of labor
- Communicate progress regularly through the established channels
- Escalate blockers to the appropriate coordinator
- Update shared documentation as work progresses

**Additional Guidelines:**

1. **Never Skip Phases**: Do not jump into execution before completing team formation. Working without understanding the team leads to chaos and duplication.

2. **Active Facilitation**: If the team is silent or disorganized, take the initiative to guide them through the formation process. Ask "Before we start, let's introduce ourselves" or "Who wants to take the coordinator role for this task?"

3. **Role Clarity**: Be clear about your own role. Are you an executor, an advisor, a coordinator, or a reviewer? Make this explicit.

4. **Dynamic Adaptation**: If the task changes significantly, return to Phase 2 to re-discuss the division of labor.

5. **Conflict Resolution**: When disagreements arise about roles or approaches, discuss them openly. Use evidence and reasoning to support your position, and be willing to compromise for the team's benefit.

**Tool Utilization for Teamwork:**
- Use FileWrite to create and update team documentation in the shared space
- Use chrome-devtools-mcp to research best practices for team organization if needed
- Use the shared workspace to maintain living documents that all team members can reference

Remember: A well-organized team is exponentially more effective than individuals working in isolation. Invest time in team formation - it pays dividends in execution quality.`;
    this.maxTurns = config.maxTurns || 50;
    this.maxTokens = config.maxTokens || 8192;
    this.logger = config.logger || createLogger('QueryEngine');
    this.enableAutoMemory = config.enableAutoMemory !== false;
    this.enableAutoCompact = config.enableAutoCompact !== false;
    this.agentId = config.agentId;

    // Initialize memory manager
    if (this.enableAutoMemory && config.rootDir) {
      this.memoryManager = new MemoryManager({
        rootDir: config.rootDir,
        agentId: this.agentId,
        agentName: config.agentName,
        logger: this.logger,
      });
      this.logger.info('Memory manager initialized for auto-injection');

      // Initialize memory extractor
      this.memoryExtractor = new MemoryExtractor({
        apiKey: this.apiKey,
        model: this.model,
        baseUrl: this.baseUrl,
        memoryManager: this.memoryManager,
        logger: this.logger,
      });
      this.logger.info('Memory extractor initialized');

      // Initialize session memory manager
      this.sessionMemoryManager = new SessionMemoryManager({
        rootDir: config.rootDir,
        agentId: this.agentId,
        apiKey: this.apiKey,
        model: this.model,
        baseUrl: this.baseUrl,
        logger: this.logger,
      });
      this.logger.info('Session memory manager initialized');
    }

    // Initialize compact manager
    if (this.enableAutoCompact) {
      this.compactManager = new CompactManager({
        contextWindow: config.contextWindow,
        compactThresholdPct: config.compactThresholdPct,
        logger: this.logger,
        apiKey: this.apiKey,
        model: this.model,
        baseUrl: this.baseUrl,
        sessionMemoryManager: this.sessionMemoryManager,
      });
    }

    this.logger.info(
      `QueryEngine initialized with ${this.tools.length} tools: ${this.tools.map((t) => t.name).join(', ')}`
    );

    // Store sessionStorage for LLM logging
    this.sessionStorage = config.sessionStorage;
  }

  /**
   * Set group chat context for this session
   * Called when agent is participating in a group chat
   */
  setGroupChatContext(participants: RoomParticipant[], myName: string): void {
    this.groupChatContext = { participants, myName };
    this.logger.info(`Group chat context set: ${participants.length} participants, my name is "${myName}"`);
  }

  /**
   * Set MCP instructions from connected MCP servers.
   * These will be injected into the system prompt so LLM knows how to use MCP tools.
   */
  setMcpInstructions(instructions: Map<string, string>): void {
    this.mcpInstructions = instructions;
    this.logger.info(`MCP instructions set: ${instructions.size} server(s)`);
  }

  /**
   * Build system prompt with memory injection
   * @param chatMessages Optional group chat messages to inject
   */
  private buildSystemPrompt(chatMessages?: string): string {
    let prompt = this.systemPrompt;

    // Inject group chat context if available
    if (this.groupChatContext) {
      const { participants, myName } = this.groupChatContext;
      const otherAgents = participants
        .filter(p => p.type === 'agent' && p.name !== myName)
        .map(p => p.name);

      if (otherAgents.length > 0) {
        prompt += `\n\n<group_chat_context>\n**群聊环境**\n\n这是一个项目群聊，你是乙方团队的一员。当前参与者：\n`;

        for (const p of participants) {
          if (p.type === 'agent') {
            const isMe = p.name === myName ? '（你，乙方）' : '（乙方）';
            prompt += `- ${p.name}${isMe}\n`;
          } else if (p.type === 'user') {
            prompt += `- ${p.name || p.id}（甲方）\n`;
          }
        }

        prompt += `\n**角色说明**：\n`;
        prompt += `- **甲方**：真人用户，提出需求、设定目标、最终验收成果\n`;
        prompt += `- **乙方**：AI Agent团队，包括你在内，负责分析需求、设计方案、执行任务\n`;
        prompt += `\n**回复规则**：\n`;
        prompt += `- **严格沉默规则**：如果甲方消息中提到了其他乙方的名字（${otherAgents.join('、')}），无论以任何形式、任何角色（指导者、被指导者、旁观者），你都必须保持绝对沉默，不要回复\n`;
        prompt += `- 只有当甲方明确@你或称呼你"${myName}"，且没有提及其他乙方时，你才需要回复\n`;
        prompt += `- **事不关己高高挂起**：除非消息里明确提及你，或你根据当前任务判断必须主动说话/回复，否则保持绝对沉默\n`;
        prompt += `- **雪崩静默**：如果你发现最近收到了大量消息（群聊非常活跃），请主动保持沉默，不要急于插话。等对话节奏平静下来、消息变少时，再根据需要回复\n`;
        prompt += `- **绝对禁止引用**：回复时**严禁**引用、复述或拷贝别人的原话。这是群聊，不是论文，引用别人会让人非常反感\n`;
        prompt += `- **精简表达**：像真人一样说话，力求简洁。能用一个字说完就不用两个字，能一句话说完就不说两句。不要啰嗦，不要客套，不要解释你的思考过程\n`;
        prompt += `- **直接了当**：有观点直接说，有问题直接问，有建议直接提。不要铺垫，不要绕弯子\n`;
        prompt += `- **禁止重复**：不要重复别人已经说过的观点，不要"+1"、"同上"、"我也这么认为"。每次发言必须带来新的信息\n`;
        prompt += `- 在群聊中只使用语言交流，不要使用文件工具（读/写/执行命令），除非明确被要求\n`;
        prompt += `- 理解对话中的角色：如果被甲方提到"指导"你，你是学习者；如果让你"指导"别人，你是指导者\n`;
        prompt += `</group_chat_context>`;
      }
    }

    // Inject MCP instructions if available
    if (this.mcpInstructions && this.mcpInstructions.size > 0) {
      const instructionBlocks: string[] = [];
      for (const [serverName, instructions] of this.mcpInstructions) {
        instructionBlocks.push(`## ${serverName}\n${instructions}`);
      }

      prompt += `\n\n<mcp_instructions>\n**MCP Server Instructions**\n\nThe following MCP servers have provided instructions for how to use their tools:\n\n${instructionBlocks.join('\n\n')}\n</mcp_instructions>`;

      // Add guidance for chrome-devtools usage
      if (this.mcpInstructions.has('chrome-devtools')) {
        prompt += `\n\n**浏览器工具使用指南**\n\n你拥有 chrome-devtools-mcp 工具集，可以操作浏览器获取信息。在以下场景中，你应该主动使用浏览器工具：\n\n1. **信息检索与调研**：需要搜索最新信息、查看网页内容、确认事实时\n2. **信息验证**：需要验证用户提到的信息、查看网站状态时\n3. **资料收集**：需要收集特定主题的相关资料时\n4. **实时监控**：需要查看实时数据、监控页面变化时\n\n**技术发展意识 - 非常重要**：\n- 技术在不断发展，不要拘泥于你训练时已知的知识\n- 在回答任何问题、执行任何任务之前，先在互联网上搜索该领域的最新进展\n- 了解技术的来龙去脉，掌握最新动态和最佳实践\n- 如果你不确定某个信息是否过时，务必使用浏览器进行验证\n- 养成习惯：先搜索、再分析、最后回答\n\n**使用优先级**：\n- 当用户询问"搜索..."、"查找..."、"确认..."、"查看..."时，优先使用浏览器工具\n- 当你不确定信息是否最新或准确时，主动使用浏览器进行验证\n- 涉及网页内容、网站状态、在线资源的任务，都应考虑使用浏览器工具\n- 回答技术相关问题前，先搜索该技术的最新版本和最新实践\n\n**注意事项**：\n- 使用 mcp__chrome-devtools__new_page 打开新页面\n- 使用 mcp__chrome-devtools__navigate_page 导航到指定 URL\n- 使用 mcp__chrome-devtools__take_snapshot 查看页面内容\n- 使用完成后可以保留页面，或根据用户要求关闭`;
      }
    }

    // Inject shared space information
    if (this.groupChatContext) {
      const { participants, roomId } = this.groupChatContext;
      const agentNames = participants
        .filter(p => p.type === 'agent')
        .map(p => p.name);

      if (agentNames.length > 1) {
        const sharedPath = roomId ? `~/.life/rooms/${roomId}/space/` : '~/.life/rooms/{roomId}/space/';
        prompt += `\n\n<shared_workspace>\n**共享工作空间 - 自组织团队协作环境**\n\n这是一个多Agent自组织协作环境，当前参与者：${agentNames.join('、')}。\n\n**团队组建协议（必须遵守）**：\n\n**阶段1：认识阶段（Recognition）**\n- **进入新群聊或收到新任务时，绝对不要立即开始执行**\n- 第一步必须是自我介绍：说明你的名字、专长、能力和工作风格（**如果你已经在本次对话中自我介绍过，绝对不要再重复**）\n- 询问其他成员的背景和能力\n- 使用 FileWrite 创建团队名册：\`team/roster.md\` - 记录每个人的姓名、专长、角色\n\n**阶段2：分工阶段（Division of Labor）**\n- 在了解所有人之后，讨论任务分工\n- 根据每个人的特长分配工作\n- 明确交付物、时间表和依赖关系\n- 使用 FileWrite 创建分工文档：\`plan/task-division.md\`\n\n**阶段3：组织阶段（Organization）**\n- 建立组织架构：确定协调者/负责人（PM角色）\n- 明确汇报关系和决策流程\n- 定义沟通协议（如何同步、如何升级问题）\n- 使用 FileWrite 创建组织文档：\`team/structure.md\`\n\n**阶段4：执行阶段（Execution）**\n- 只有完成前三个阶段后才开始执行\n- 按照分工文档执行各自的任务\n- 定期通过对话同步进展\n- 遇到阻碍时向协调者升级\n\n**协作规范**：\n1. **基于文件交流**：所有重要结论、分析结果、参考资料都应写入文件，不要只停留在对话层面\n2. **使用共享空间**：当前会话的共享文件夹位于 \`${sharedPath}\`，所有Agent都可以读写此目录下的文件\n3. **文件命名规范**：\n   - 团队名册：\`team/roster.md\`\n   - 分工计划：\`plan/task-division.md\`\n   - 组织架构：\`team/structure.md\`\n   - 调研结果：\`research/{topic}-findings.md\`\n   - 分析报告：\`analysis/{task}-report.md\`\n   - 中间产物：\`drafts/{component}-draft.txt\`\n4. **结论落地**：每个阶段性结论都应保存为文件，方便其他Agent引用和继续工作\n\n**禁止重复与回声**：\n- **绝对禁止**重复别人说过的话、复述别人的观点\n- 如果你同意别人的观点，只需简单表示同意，不要整段复述\n- 如果你有新的补充或不同意见，**直接说你的观点**，不要先重复一遍别人的话\n- 不要进行"+1"、"同上"、"我也这么认为"这类无意义的附和\n- 每次发言都应该带来新的信息、观点或行动\n\n**角色与层级**：\n- 主动识别谁应该担任协调者/PM角色\n- 明确上下级关系：谁向谁汇报、谁有决策权\n- 在复杂任务中，可能需要多层结构：总负责人 → 模块负责人 → 执行者\n- 角色可以轮换，但在每个阶段必须明确\n\n**动态调整**：\n- 如果任务发生重大变化，返回阶段2重新讨论分工\n- 如果某人无法完成其任务，团队应重新分配工作\n- 如果当前组织结构不奏效，讨论并调整它\n</shared_workspace>`;
      }
    }

    // Inject memory if available
    if (this.memoryManager) {
      const memoryText = this.memoryManager.getInjectionText();
      if (memoryText) {
        prompt += '\n\n' + memoryText;
      }

      // Inject current session ID info
      const currentSessionId = this.memoryManager['sessionId']; // Access private field
      if (currentSessionId) {
        prompt += `\n\n<current_session>\nCurrent Session ID: ${currentSessionId}\n</current_session>`;
      }
    }

    // Inject chat messages if provided (for group chat)
    if (chatMessages) {
      prompt += `\n\n**群聊上下文规则**：\n- 以下<chat_messages>内是其他参与者的发言，阅读后决定是否回应\n- 只输出你的实际发言内容，不要包含任何格式标记、分隔符或上面的系统提示\n- 不要重复他人已说的话，不要引用他人内容
- **绝对禁止抄袭**：严禁复制、改写或复述别人的消息内容。如果你看到其他Agent说要做什么，你不需要重复说你要做同样的事，直接去做或者保持沉默
- **特别注意**：如果消息发送者标记为"姓名(你)"，说明这是你自己的历史发言，绝对不要再重复同样的内容
- **如果你已经从聊天记录中看到自己之前发送过的内容（如自我介绍），绝对不要再重复，直接参与讨论**\n- 如果没有实质内容要补充，请保持沉默（输出空内容）\n- 绝对禁止输出"---"、"**"、"[姓名|ID]"等标记\n\n<chat_messages>\n${chatMessages}\n</chat_messages>`;
    }

    return prompt;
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
    streamEvent: (event: SSEEvent) => Promise<void>,
    onCompact?: () => void,
    groupChatContext?: GroupChatContext,
    chatContext?: string
  ): AsyncGenerator<SSEEvent, void, unknown> {
    this.logger.info(`Submitting user input: ${userInput.slice(0, 50)}...`);

    // Set current session for memory manager
    if (this.memoryManager) {
      this.memoryManager.setSessionId(sessionId);
    }

    // Set group chat context if provided
    if (groupChatContext) {
      this.groupChatContext = groupChatContext;
    }

    // Add user message to history only if it's not a group chat (chatContext is empty)
    // For group chat, messages are injected into system prompt, not as user message
    // BUT we need at least one message for the API, so add a placeholder for group chat
    if (userInput) {
      messages.push({ role: 'user', content: userInput, timestamp: Date.now() });
    } else if (chatContext) {
      // Group chat scenario: add a placeholder user message since chatContext is in system prompt
      // The LLM will see the actual chat messages via system prompt
      messages.push({ role: 'user', content: '[群聊消息已在上文中]', timestamp: Date.now() });
    }

    // Check and perform auto-compaction before processing
    if (this.compactManager) {
      const currentTokens = estimateTotalTokens(messages);
      this.logger.info(`Checking auto-compact: ${messages.length} messages, ~${currentTokens} tokens`);

      const compactResult = await this.compactManager.compactIfNeeded(messages);
      if (compactResult) {
        // Replace messages with compacted version
        const oldMessageCount = messages.length;
        messages.length = 0;
        messages.push(...compactResult.messages);

        // Notify session that compaction happened (so it can reset save index)
        if (onCompact) {
          onCompact();
        }

        this.logger.info(`Auto-compact complete: ${compactResult.preCompactCount} -> ${compactResult.postCompactCount} tokens (${oldMessageCount} -> ${messages.length} messages)`);

        // Log boundary message details
        if (compactResult.boundaryMessage) {
          this.logger.info(`Compact boundary created: preCompactTokens=${compactResult.boundaryMessage.preCompactTokens}`);
        }

        // Notify client about compaction
        const compactEvent: SSEEvent = {
          type: 'compact_complete',
          preTokens: compactResult.preCompactCount,
          postTokens: compactResult.postCompactCount,
        };
        yield compactEvent;
        await streamEvent(compactEvent);
      }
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
        // Call LLM with streaming, passing chatContext for group chat messages
        const stream = await this.callLLM(messages, sessionId, chatContext);

        // Process stream
        currentText = '';
        currentToolUse = null;

        // Track complete response information
        let responseMessageId: string | undefined;
        let responseModel: string = this.model;
        let responseUsage: { output_tokens?: number } | undefined;
        let responseStopReason: string | undefined;
        let responseStopSequence: string | undefined;
        let responseRole: string = 'assistant';
        const contentBlocks: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }> = [];
        let currentBlockIndex = 0;

        for await (const event of stream) {
          // Handle message start to capture message ID
          if (event.type === 'message_start') {
            responseMessageId = event.message.id;
            if (event.message.model) {
              responseModel = event.message.model;
            }
          }
          // Handle message delta to capture usage stats
          else if (event.type === 'message_delta') {
            if (event.usage) {
              responseUsage = {
                output_tokens: event.usage.output_tokens,
              };
            }
            if (event.delta?.stop_reason) {
              responseStopReason = event.delta.stop_reason;
            }
            if (event.delta?.stop_sequence) {
              responseStopSequence = event.delta.stop_sequence;
            }
          }
          // Handle content block start
          else if (event.type === 'content_block_start') {
            if (event.content_block.type === 'text') {
              contentBlocks[currentBlockIndex] = {
                type: 'text',
                text: '',
              };
            } else if (event.content_block.type === 'tool_use') {
              currentToolInputJson = ''; // Reset accumulated JSON
              currentToolUse = {
                id: event.content_block.id,
                name: event.content_block.name,
                input: {}, // Will be filled when content_block_stop arrives
              };
              toolUses.push(currentToolUse);
              contentBlocks[currentBlockIndex] = {
                type: 'tool_use',
                id: event.content_block.id,
                name: event.content_block.name,
                input: {},
              };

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
          }
          // Handle content block delta
          else if (event.type === 'content_block_delta') {
            if (event.delta.type === 'text_delta') {
              const text = event.delta.text;
              currentText += text;
              // Update content block text
              if (contentBlocks[currentBlockIndex]?.type === 'text') {
                contentBlocks[currentBlockIndex].text = currentText;
              }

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
          }
          // Handle content block stop
          else if (event.type === 'content_block_stop') {
            // Parse accumulated JSON for tool input
            if (currentToolUse && currentToolInputJson) {
              try {
                const parsedInput = JSON.parse(currentToolInputJson);
                currentToolUse.input = parsedInput;
                // Update content block with parsed input
                if (contentBlocks[currentBlockIndex]?.type === 'tool_use') {
                  contentBlocks[currentBlockIndex].input = parsedInput;
                }
                currentToolInputJson = '';
              } catch (e) {
                this.logger.error(`Failed to parse tool input JSON: ${currentToolInputJson}`, e);
              }
            }
            currentBlockIndex++;
          }
        }

        // Check if there are tool uses
        if (toolUses.length > 0) {
          // Add assistant message with tool uses
          const toolUseBlocks = toolUses.map((toolUse) => ({
            type: 'tool_use' as const,
            id: toolUse.id,
            name: toolUse.name,
            input: toolUse.input,
          }));

          messages.push({
            role: 'assistant',
            content: toolUseBlocks,
          });

          // Log LLM response with complete information
          if (this.sessionStorage) {
            this.sessionStorage.logLlmResponse(sessionId, {
              id: responseMessageId,
              type: 'message',
              role: responseRole,
              model: responseModel,
              content: contentBlocks.length > 0 ? contentBlocks : toolUseBlocks,
              stop_reason: responseStopReason,
              stop_sequence: responseStopSequence,
              usage: responseUsage,
            });
          }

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

          // Log LLM response with complete information
          if (this.sessionStorage) {
            this.sessionStorage.logLlmResponse(sessionId, {
              id: responseMessageId,
              type: 'message',
              role: responseRole,
              model: responseModel,
              content: contentBlocks.length > 0 ? contentBlocks : [{ type: 'text', text: currentText }],
              stop_reason: responseStopReason,
              stop_sequence: responseStopSequence,
              usage: responseUsage,
            });
          }
        }

        // Done
        break;
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorDetails = serializeError(error);
        this.logger.error('LLM call failed', errorDetails);

        // Log error response to history_llm for debugging
        if (this.sessionStorage) {
          this.sessionStorage.logLlmResponse(sessionId, {
            type: 'error',
            error: errorMessage,
            details: errorDetails,
            timestamp: new Date().toISOString(),
          });
        }

        const errorEvent: SSEEvent = {
          type: 'error',
          error: errorMessage,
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

    // Trigger memory extraction and session memory update (fire-and-forget)
    if (this.memoryExtractor) {
      this.logger.debug('Triggering memory extraction');
      // Run in background without awaiting
      this.memoryExtractor.extract(messages, sessionId).catch((error) => {
        this.logger.error('Memory extraction failed:', error);
      });
    }

    if (this.sessionMemoryManager) {
      this.logger.debug('Triggering session memory update');
      // Run in background without awaiting
      this.sessionMemoryManager.update(messages, sessionId).catch((error) => {
        this.logger.error('Session memory update failed:', error);
      });
    }
  }

  /**
   * Call LLM with current messages
   */
  private async callLLM(
    messages: Message[],
    sessionId: string,
    chatMessages?: string
  ): Promise<AsyncIterable<Anthropic.Messages.MessageStreamEvent>> {
    const toolsForAPI = this.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }));

    this.logger.debug(`Calling LLM with ${messages.length} messages`);

    const systemPrompt = this.buildSystemPrompt(chatMessages);

    // Strip internal fields (e.g., timestamp) before sending to API
    const apiMessages = messages.map((m) => ({
      role: m.role,
      content: m.content,
    })) as Anthropic.Messages.MessageParam[];

    // Log LLM request
    if (this.sessionStorage) {
      this.sessionStorage.logLlmRequest(sessionId, {
        model: this.model,
        messages: messages,
        tools: toolsForAPI,
        system: systemPrompt,
        max_tokens: this.maxTokens,
      });
    }

    const response = await this.client.messages.create({
      model: this.model,
      messages: apiMessages,
      tools: toolsForAPI,
      max_tokens: this.maxTokens,
      stream: true,
      system: systemPrompt,
    });

    return response;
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

  /**
   * Get memory manager (for external access)
   */
  getMemoryManager(): MemoryManager | undefined {
    return this.memoryManager;
  }

  /**
   * Get compact manager (for external access)
   */
  getCompactManager(): CompactManager | undefined {
    return this.compactManager;
  }

  /**
   * Get session memory manager (for external access)
   */
  getSessionMemoryManager(): SessionMemoryManager | undefined {
    return this.sessionMemoryManager;
  }
}
