import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../src/index.ts'
import type { CliProbe } from '../src/host/cli.ts'
import { validateSettingsTargets } from '../src/host/path-validation.ts'
import type { RouteDefinition } from '../src/host/routes.ts'

const cleanup: string[] = []
const disposers: Array<() => void> = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dispose of disposers.splice(0)) dispose()
  for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'voice-cli-paths-'))
  cleanup.push(dir)
  return dir
}

const readyProbe: CliProbe = { state: 'ready', version: '0.9.9', backends: ['cpu'], devices: [] }
const badOutputProbe: CliProbe = { state: 'error', error: 'bad-output' }

/** Create a file that passes the executable rule on this platform. */
function executableFile(dir: string, name: string): string {
  const path = join(dir, name)
  if (process.platform === 'win32') {
    writeFileSync(path, 'binary')
  } else {
    writeFileSync(path, '#!/bin/sh\nexit 0\n')
    chmodSync(path, 0o755)
  }
  return path
}

function ordinaryFile(dir: string, name: string): string {
  const path = join(dir, name)
  writeFileSync(path, 'data')
  if (process.platform !== 'win32') chmodSync(path, 0o644)
  return path
}

describe('settings path validation', () => {
  it('rejects relative, control-character, missing, directory and non-executable paths', async () => {
    const dir = tempDir()
    const probe = vi.fn(async () => readyProbe)
    const nonExecutable = ordinaryFile(dir, process.platform === 'win32' ? 'tool.txt' : 'tool')
    const cases: Record<string, string>[] = [
      { cliPath: 'relative/audiocpp_cli' },
      { cliPath: `${dir}/missing-cli` },
      { cliPath: dir },
      { cliPath: `${dir}/bad\u0000name` },
      { cliPath: nonExecutable },
      { pythonPath: 'python3' },
      { pythonPath: `${dir}/missing-python` },
      { pythonPath: nonExecutable },
      { modelManagerPath: 'tools/model_manager_v2.py' },
      { modelManagerPath: `${dir}/missing-manager` },
      { modelManagerPath: nonExecutable },
    ]
    for (const patch of cases) {
      const result = await validateSettingsTargets(patch, { probeCli: probe })
      expect(result, JSON.stringify(patch)).toEqual({ ok: false, reason: 'invalid-path' })
    }
    expect(probe).not.toHaveBeenCalled()
  })

  it('accepts empty path fields and leaves them unchanged for automatic detection', async () => {
    const probe = vi.fn(async () => readyProbe)
    const result = await validateSettingsTargets(
      { cliPath: '', pythonPath: '', modelManagerPath: '', modelsRoot: '', backend: 'cpu' },
      { probeCli: probe },
    )
    expect(result).toEqual({
      ok: true,
      patch: { cliPath: '', pythonPath: '', modelManagerPath: '', modelsRoot: '', backend: 'cpu' },
    })
    expect(probe).not.toHaveBeenCalled()
  })

  it('validates the CLI with a version probe and saves the canonical realpath', async () => {
    const dir = tempDir()
    const cli = executableFile(dir, process.platform === 'win32' ? 'audiocpp_cli.exe' : 'audiocpp_cli')
    const probe = vi.fn(async () => readyProbe)
    const result = await validateSettingsTargets({ cliPath: cli, language: 'fr' }, { probeCli: probe })
    expect(result).toEqual({ ok: true, patch: { cliPath: realpathSync(cli), language: 'fr' } })
    expect(probe).toHaveBeenCalledWith(realpathSync(cli))
  })

  it('refuses a CLI that does not answer as audio.cpp and never probed an invalid file', async () => {
    const dir = tempDir()
    const cli = executableFile(dir, process.platform === 'win32' ? 'audiocpp_cli.exe' : 'audiocpp_cli')
    const reject = await validateSettingsTargets({ cliPath: cli }, { probeCli: async () => badOutputProbe })
    expect(reject).toEqual({ ok: false, reason: 'cli-not-verified' })
    const missing = await validateSettingsTargets({ cliPath: `${dir}/missing` }, { probeCli: async () => readyProbe })
    expect(missing).toEqual({ ok: false, reason: 'invalid-path' })
  })

  it('accepts an executable python path and a readable .py model manager', async () => {
    const dir = tempDir()
    const python = executableFile(dir, process.platform === 'win32' ? 'python.exe' : 'python3')
    const pythonResult = await validateSettingsTargets({ pythonPath: python })
    expect(pythonResult).toEqual({ ok: true, patch: { pythonPath: realpathSync(python) } })

    const script = join(dir, 'model_manager_v2.py')
    writeFileSync(script, 'print("hi")\n')
    const managerResult = await validateSettingsTargets({ modelManagerPath: script })
    expect(managerResult).toEqual({ ok: true, patch: { modelManagerPath: realpathSync(script) } })

    const native = executableFile(dir, process.platform === 'win32' ? 'audiocpp_model_manager.exe' : 'audiocpp_model_manager')
    const nativeResult = await validateSettingsTargets({ modelManagerPath: native })
    expect(nativeResult).toEqual({ ok: true, patch: { modelManagerPath: realpathSync(native) } })
  })

  it('requires the models folder to be an existing directory when present', async () => {
    const dir = tempDir()
    const existing = join(dir, 'models')
    mkdirSync(existing)
    expect(await validateSettingsTargets({ modelsRoot: existing }))
      .toEqual({ ok: true, patch: { modelsRoot: existing } })
    const file = ordinaryFile(dir, 'not-a-folder')
    expect(await validateSettingsTargets({ modelsRoot: file }))
      .toEqual({ ok: false, reason: 'invalid-path' })
    expect(await validateSettingsTargets({ modelsRoot: 'models-relative' }))
      .toEqual({ ok: false, reason: 'invalid-path' })
    expect(await validateSettingsTargets({ modelsRoot: join(dir, 'not-created-yet') }))
      .toEqual({ ok: true, patch: { modelsRoot: join(dir, 'not-created-yet') } })
  })
})

describe('config route path validation wiring', () => {
  interface Captured {
    routes: RouteDefinition[]
    edit: ReturnType<typeof vi.fn>
  }

  function makeHost(): Captured {
    const routes: RouteDefinition[] = []
    const edit = vi.fn(async (
      _entry: unknown,
      change: (current: Record<string, unknown>) => Record<string, unknown>,
    ) => {
      change({})
    })
    const ctx = {
      webServer: {
        register: (route: RouteDefinition) => {
          routes.push(route)
          return () => {}
        },
      },
      fiber: { entry: { id: 'voice-cli' } },
      get: (name: string) => name === 'configEditor' ? { edit } : undefined,
      effect: (work: () => (() => void) | void) => {
        const dispose = work()
        if (typeof dispose === 'function') disposers.push(dispose)
      },
    }
    apply(ctx as never, { cliPath: '', modelsRoot: '' })
    return { routes, edit }
  }

  async function postConfig(routes: RouteDefinition[], body: unknown): Promise<Response> {
    const route = routes.find(candidate => candidate.path === '/api/voice-cli/config')!
    const server = createServer((req, res) => {
      void Promise.resolve(route.handler(req, res, { principal: { kind: 'owner' } }))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    try {
      return await fetch(`http://127.0.0.1:${port}/api/voice-cli/config`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }

  it('returns 400 and does not persist an invalid path', async () => {
    const { routes, edit } = makeHost()
    const relative = await postConfig(routes, { cliPath: 'relative/audiocpp_cli' })
    expect(relative.status).toBe(400)
    expect(await relative.json()).toEqual({ ok: false, error: { code: 'invalid-path' } })
    const missing = await postConfig(routes, { pythonPath: '/definitely/missing/python3' })
    expect(missing.status).toBe(400)
    expect(await missing.json()).toEqual({ ok: false, error: { code: 'invalid-path' } })
    expect(edit).not.toHaveBeenCalled()
  })

  it('persists a verified audio.cpp path', async () => {
    if (process.platform === 'win32') return
    const dir = tempDir()
    const cli = join(dir, 'audiocpp_cli')
    writeFileSync(cli, [
      '#!/bin/sh',
      'if [ "$1" = "--version" ]; then',
      '  echo "audio.cpp 0.9.9"',
      '  echo "backends: cpu"',
      '  exit 0',
      'fi',
      'if [ "$1" = "--list-devices" ]; then',
      '  echo \'{"devices":[]}\'',
      '  exit 0',
      'fi',
      'exit 0',
      '',
    ].join('\n'))
    chmodSync(cli, 0o755)
    const { routes, edit } = makeHost()
    const response = await postConfig(routes, { cliPath: cli })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
    expect(edit).toHaveBeenCalledTimes(1)
    const change = edit.mock.calls[0]![1] as (current: Record<string, unknown>) => Record<string, unknown>
    expect(change({ cliPath: '' })).toMatchObject({ cliPath: realpathSync(cli) })
  })

  it('returns cli-not-verified and keeps the old value when the program is not audio.cpp', async () => {
    if (process.platform === 'win32') return
    const dir = tempDir()
    const cli = join(dir, 'not-audio')
    writeFileSync(cli, '#!/bin/sh\necho "some other tool"\nexit 0\n')
    chmodSync(cli, 0o755)
    const { routes, edit } = makeHost()
    const response = await postConfig(routes, { cliPath: cli })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ ok: false, error: { code: 'cli-not-verified' } })
    expect(edit).not.toHaveBeenCalled()
  })
})
