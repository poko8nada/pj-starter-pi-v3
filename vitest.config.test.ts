import { afterEach, describe, expect, it, vi } from 'vitest';

describe('vitest config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("(happy) TEST_VERBOSE=1 → reporters が ['verbose'] になる", async () => {
    vi.stubEnv('TEST_VERBOSE', '1');
    vi.resetModules();
    const config = (await import('./vitest.config.ts')).default;
    expect(config.test?.reporters).toEqual(['verbose']);
  });

  it("(empty) TEST_VERBOSE='' → reporters が [['default', { summary: false }]] になる", async () => {
    vi.stubEnv('TEST_VERBOSE', '');
    vi.resetModules();
    const config = (await import('./vitest.config.ts')).default;
    expect(config.test?.reporters).toEqual([['default', { summary: false }]]);
  });
});
