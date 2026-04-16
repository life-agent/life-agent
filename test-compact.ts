/**
 * Test script for Auto Compact feature
 */

import { Agent } from './src/index.js';
import dotenv from 'dotenv';

dotenv.config();

// Create agent with low threshold for testing
const agent = new Agent({
  agentId: 'compact-test-agent',
  name: 'Compact Test Agent',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  port: 8001, // Different port to avoid conflict
  tools: [],
  autoStart: false, // Don't start server
  // Auto-compact configuration (very low threshold for testing)
  contextWindow: 5000,
  compactThresholdPct: 50, // Trigger at 50% = 2500 tokens
});

async function testAutoCompact() {
  console.log('Testing Auto Compact feature...\n');

  // Get a session
  const session = agent.getSession('test-session-1');
  console.log('Session created:', session.id);

  // Send first message
  console.log('\n--- Sending message 1 (short) ---');
  const stream1 = session.stream('Hello, this is a test message.', agent.dataDir);
  for await (const event of stream1) {
    if (event.type === 'message_stop') {
      console.log('Message 1 complete');
    }
  }

  // Send second message with more content
  console.log('\n--- Sending message 2 (medium) ---');
  const stream2 = session.stream(
    'This is a longer message to increase token count. '.repeat(100),
    agent.dataDir
  );
  for await (const event of stream2) {
    if (event.type === 'compact_complete') {
      console.log('✅ COMPACT EVENT RECEIVED!');
      console.log(`   Pre-compact tokens: ${event.preTokens}`);
      console.log(`   Post-compact tokens: ${event.postTokens}`);
    }
    if (event.type === 'message_stop') {
      console.log('Message 2 complete');
    }
  }

  // Send third very long message to trigger compaction
  console.log('\n--- Sending message 3 (very long - should trigger compact) ---');
  const longMessage = 'This is a very long sentence that will be repeated many times. '.repeat(200);
  const stream3 = session.stream(longMessage, agent.dataDir);

  let compactTriggered = false;
  for await (const event of stream3) {
    if (event.type === 'compact_complete') {
      compactTriggered = true;
      console.log('✅ COMPACT EVENT RECEIVED!');
      console.log(`   Pre-compact tokens: ${event.preTokens}`);
      console.log(`   Post-compact tokens: ${event.postTokens}`);
    }
    if (event.type === 'message_stop') {
      console.log('Message 3 complete');
    }
  }

  if (!compactTriggered) {
    console.log('\n⚠️  Auto-compact was NOT triggered');
    console.log('   Current message count:', session.messages.length);
  }

  // Check session memory
  const compactManager = agent.queryEngine.getCompactManager();
  if (compactManager) {
    console.log('\n--- Compact Manager State ---');
    console.log('Threshold:', compactManager.getThreshold(), 'tokens');
    console.log('Auto-compact state:', compactManager.getAutoCompactState());
  }

  console.log('\nTest complete!');
  process.exit(0);
}

testAutoCompact().catch((error) => {
  console.error('Test failed:', error);
  process.exit(1);
});
