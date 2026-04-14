/**
 * Path utilities for agent data directories
 */

import { homedir } from 'os';
import { join } from 'path';

export function getLifeAgentRootDir(): string {
  return process.env.LIFE_AGENT_ROOT || join(homedir(), '.life');
}

export function getAgentDataDir(agentId: string): string {
  return join(getLifeAgentRootDir(), 'agents', agentId);
}

export function getSessionsDir(agentId: string): string {
  return join(getAgentDataDir(agentId), 'sessions');
}

export function getSessionFilePath(agentId: string, sessionId: string): string {
  return join(getSessionsDir(agentId), `${sessionId}.json`);
}

export function getFilesDir(agentId: string): string {
  return join(getAgentDataDir(agentId), 'files');
}

export function getFilePath(agentId: string, fileId: string): string {
  return join(getFilesDir(agentId), fileId);
}
