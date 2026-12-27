import { describe, expect, it } from 'vitest'
import { ALLOWED_CHILD_ENV_KEYS, childEnv, isForbiddenChildEnvKey } from '../src/host/child-env.ts'
import { captureCommand } from '../src/host/cli.ts'
import { buildDownloadLaunch } from '../src/host/download.ts'

describe('child process environment allowlist', () => {
  const source: NodeJS.ProcessEnv = {
    PATH: '/usr/bin:/bin',
    HOME: '/home/tester',
    TMPDIR: '/tmp',
    LANG: 'en_US.UTF-8',
    CUDA_PATH: '/usr/local/cuda',
    LD_LIBRARY_PATH: '/opt/lib',
    DISPLAY: ':0',
    DSH_SECRET_TOKEN: 'secret',
    DSH_INSTALL_DIR: '/app',
    OPENAI_API_KEY: 'sk-test',
    NPM_TOKEN: 'npm_test',
    GITHUB_TOKEN: 'ghp_test',
    AWS_SECRET_ACCESS_KEY: 'aws',
    NODE_OPTIONS: '--inspect',
    NODE_PATH: '/evil',
    ELECTRON_RUN_AS_NODE: '1',
    npm_config_cache: '/home/tester/.npm',
    SSH_CONNECTION: '1 2 3 4',
    HTTPS_PROXY: 'http://user:pass@proxy',
    MY_PASSWORD: 'pw',
  }

  it('forwards only allowlisted variables and never credentials', () => {
    const env = childEnv({}, source)
    expect(env.PATH).toBe('/usr/bin:/bin')
    expect(env.HOME).toBe('/home/tester')
    expect(env.TMPDIR).toBe('/tmp')
    expect(env.LANG).toBe('en_US.UTF-8')
    expect(env.CUDA_PATH).toBe('/usr/local/cuda')
    expect(env.LD_LIBRARY_PATH).toBe('/opt/lib')
    expect(env.DISPLAY).toBe(':0')
    for (const forbidden of [
      'DSH_SECRET_TOKEN', 'DSH_INSTALL_DIR', 'OPENAI_API_KEY', 'NPM_TOKEN', 'GITHUB_TOKEN',
      'AWS_SECRET_ACCESS_KEY', 'NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE', 'npm_config_cache',
      'SSH_CONNECTION', 'HTTPS_PROXY', 'MY_PASSWORD',
    ]) {
      expect(env, forbidden).not.toHaveProperty(forbidden)
    }
    for (const key of Object.keys(env)) {
      expect(ALLOWED_CHILD_ENV_KEYS).toContain(key)
    }
  })

  it('lets explicit non-secret overrides through and refuses forbidden ones', () => {
    const env = childEnv({
      PYTHONIOENCODING: 'utf-8',
      PYTHONUNBUFFERED: '1',
      VOICE_CLI_PICKER_TITLE: 'Choose the audio.cpp program',
      PATH: '/overridden/bin',
      DSH_SECRET_TOKEN: 'leak',
      OPENAI_API_KEY: 'leak',
      NODE_OPTIONS: '--inspect',
      MY_TOKEN: 'leak',
    }, source)
    expect(env.PYTHONIOENCODING).toBe('utf-8')
    expect(env.PYTHONUNBUFFERED).toBe('1')
    expect(env.VOICE_CLI_PICKER_TITLE).toBe('Choose the audio.cpp program')
    expect(env.PATH).toBe('/overridden/bin')
    expect(Object.keys(env).filter(key => key.toLowerCase() === 'path')).toHaveLength(1)
    expect(env).not.toHaveProperty('DSH_SECRET_TOKEN')
    expect(env).not.toHaveProperty('OPENAI_API_KEY')
    expect(env).not.toHaveProperty('NODE_OPTIONS')
    expect(env).not.toHaveProperty('MY_TOKEN')
  })

  it('classifies credential and runtime injection names as forbidden', () => {
    for (const key of ['DSH_ANYTHING', 'NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_ENABLE_LOGGING', 'NPM_CONFIG_X', 'npm_config_y', 'SOME_TOKEN', 'API_KEY', 'CLIENT_SECRET', 'DB_PASSWORD', 'AWS_CREDENTIALS']) {
      expect(isForbiddenChildEnvKey(key), key).toBe(true)
    }
    for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'DISPLAY', 'CUDA_PATH', 'PYTHONIOENCODING', 'VOICE_CLI_PICKER_TITLE']) {
      expect(isForbiddenChildEnvKey(key), key).toBe(false)
    }
  })

  it('keeps download launch extras while dropping the host credentials', () => {
    const launch = buildDownloadLaunch({
      kind: 'python',
      python: '/usr/bin/python3',
      scriptPath: '/app/tools/model_manager_v2.py',
      specsDir: '/app/model_specs',
      modelsRoot: '/models',
      cliDir: '/app',
      packageId: 'qwen3_asr_0_6b_q8_0',
    })
    const env = childEnv(launch.env, source)
    expect(env.PYTHONIOENCODING).toBe('utf-8')
    expect(env.PYTHONUNBUFFERED).toBe('1')
    expect(env.PATH).toBe('/usr/bin:/bin')
    expect(env).not.toHaveProperty('DSH_SECRET_TOKEN')
    expect(env).not.toHaveProperty('OPENAI_API_KEY')
  })

  it('runs captureCommand children without the host credentials', async () => {
    const previous = process.env.DSH_SECRET_TOKEN
    process.env.DSH_SECRET_TOKEN = 'must-not-leak'
    try {
      const captured = await captureCommand(
        process.execPath,
        ['-e', 'console.log(JSON.stringify(process.env))'],
        { timeoutMs: 8000 },
      )
      expect(captured.code).toBe(0)
      const childEnvironment = JSON.parse(captured.stdout.trim()) as Record<string, string>
      expect(childEnvironment).not.toHaveProperty('DSH_SECRET_TOKEN')
      expect(childEnvironment).not.toHaveProperty('NODE_OPTIONS')
      expect(childEnvironment.PATH ?? childEnvironment.Path).toBeTruthy()
    } finally {
      if (previous === undefined) delete process.env.DSH_SECRET_TOKEN
      else process.env.DSH_SECRET_TOKEN = previous
    }
  })
})
