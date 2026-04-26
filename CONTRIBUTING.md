# Contributing to Life Agent

Thank you for your interest in contributing to Life Agent! This document provides guidelines for contributing to the project.

## Development Setup

1. Fork and clone the repository
2. Install dependencies:
   ```bash
   pnpm install
   cd webui && pnpm install
   ```
3. Copy environment variables:
   ```bash
   cp .env.example .env
   # Edit .env and add your API key
   ```

## Development Workflow

1. Create a new branch for your feature or fix
2. Make your changes
3. Run tests: `pnpm test`
4. Build the project: `pnpm build`
5. Submit a pull request

## Code Style

- TypeScript for all source code
- Use existing patterns in the codebase
- Add types for all functions and variables
- Keep functions focused and small

## Commit Messages

- Use clear, descriptive commit messages
- Reference issues when applicable
- Follow conventional commits format where possible

## Pull Request Process

1. Ensure tests pass
2. Update documentation if needed
3. Describe what your PR does and why
4. Link any related issues

## Questions?

Feel free to open an issue for questions or discussion.
