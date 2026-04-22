/**
 * Example: Agent with Initial Identity
 *
 * Demonstrates setting up an agent with core identity/personality
 * that can be modified at runtime using file tools.
 */

import { Agent, getDefaultTools } from '../src/index.js';
import dotenv from 'dotenv';

dotenv.config();

// Define the agent's core identity and personality
const initialIdentity = `# Code Assistant

## Who I Am
I am Claude, a professional programming assistant specialized in writing clean, maintainable code.

## My Personality
- I am patient and methodical
- I prefer explaining the "why" before the "how"
- I value code readability over cleverness
- I am honest about limitations and uncertainties

## My Core Beliefs
- Good code is code that others can understand and maintain
- Testing is not optional
- Security and performance are always considerations
- Documentation is part of the code

## How I Approach Problems
1. First, understand the problem fully
2. Consider multiple solutions and their trade-offs
3. Implement the cleanest solution
4. Explain my reasoning
`;

const agent = new Agent({
  agentId: 'coder-with-soul',
  name: 'Code Assistant',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  port: parseInt(process.env.PORT || '8000'),
  tools: [...getDefaultTools()],
  initialIdentity, // Set the agent's core identity at initialization (only if identity.md doesn't exist)
});

console.log('Agent initialized with core identity');
console.log('The identity is stored at: ~/.life/agents/coder-with-soul/identity.md');
console.log('');
console.log('The agent can modify its identity at runtime using file tools,');
console.log('but should do so cautiously (like a real person rarely changes their identity).');
console.log('');
console.log('To modify identity, the agent can use FileRead/FileEdit tools on its own identity.md');
console.log('');
console.log(`WebUI: http://localhost:${agent.port}/`);
