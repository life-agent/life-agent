/**
 * Tools index - Export all built-in tools
 */

export { buildTool, textResult, errorResult, jsonResult } from './base.js';
export { FileReadTool } from './file-read.js';
export { FileWriteTool } from './file-write.js';
export { FileEditTool } from './file-edit.js';
export { GlobTool } from './glob.js';
export { GrepTool } from './grep.js';
export { BashTool } from './bash.js';

import { FileReadTool } from './file-read.js';
import { FileWriteTool } from './file-write.js';
import { FileEditTool } from './file-edit.js';
import { GlobTool } from './glob.js';
import { GrepTool } from './grep.js';
import { BashTool } from './bash.js';
import type { Tool } from '../types.js';

/**
 * Get default tools set
 */
export function getDefaultTools(): Tool[] {
  return [
    FileReadTool,
    FileWriteTool,
    FileEditTool,
    GlobTool,
    GrepTool,
    BashTool,
  ];
}
