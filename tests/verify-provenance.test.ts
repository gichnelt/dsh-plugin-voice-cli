import { describe, expect, it } from 'vitest'
import {
  NPM_PUBLISH_ATTESTATION,
  SLSA_PROVENANCE_V1,
  decodeAttestationPayload,
  verifyAttestationResponse,
  verifyPackumentManifest,
  verifyProvenanceStatement,
} from '../scripts/verify-provenance.mjs'

const NAME = 'dsh-plugin-voice-cli'
const VERSION = '0.3.4'
const TAG = 'v0.3.4'
const REPOSITORY = 'example/voice'
const COMMIT = 'a'.repeat(40)
const SUBJECT = `pkg:npm/${NAME}@${VERSION}`
const DIGEST = 'ab'.repeat(32)
const INTEGRITY = `sha512-${Buffer.from(DIGEST, 'hex').toString('base64')}`

const expected = { name: NAME, version: VERSION, repository: REPOSITORY, tag: TAG, commit: COMMIT }

function integrityManifest(overrides: Record<string, unknown> = {}) {
  return {
    name: NAME,
    version: VERSION,
    dist: {
      integrity: INTEGRITY,
      attestations: { url: `https://registry.npmjs.org/-/npm/v1/attestations/${NAME}@${VERSION}` },
      ...overrides,
    },
  }
}

function subject() {
  return [{ name: SUBJECT, digest: { sha512: DIGEST } }]
}

function provenanceStatement(overrides: {
  repository?: string
  ref?: string
  path?: string
  commit?: string
} = {}) {
  return {
    _type: 'https://in-toto.io/Statement/v1',
    subject: subject(),
    predicateType: SLSA_PROVENANCE_V1,
    predicate: {
      buildDefinition: {
        buildType: 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
        externalParameters: {
          workflow: {
            ref: overrides.ref ?? `refs/tags/${TAG}`,
            repository: overrides.repository ?? `https://github.com/${REPOSITORY}`,
            path: overrides.path ?? '.github/workflows/release.yml',
          },
        },
        resolvedDependencies: [{
          uri: `git+https://github.com/${REPOSITORY}@refs/tags/${TAG}`,
          digest: { gitCommit: overrides.commit ?? COMMIT },
        }],
      },
      runDetails: {
        builder: { id: 'https://github.com/actions/runner/github-hosted' },
        metadata: { invocationId: 'https://github.com/example/voice/actions/runs/1/attempts/1' },
      },
    },
  }
}

function publishStatement() {
  return {
    _type: 'https://in-toto.io/Statement/v1',
    subject: subject(),
    predicateType: NPM_PUBLISH_ATTESTATION,
    predicate: { name: NAME, version: VERSION, registry: 'https://registry.npmjs.org' },
  }
}

function envelope(payload: unknown) {
  return {
    predicateType: (payload as { predicateType?: string }).predicateType,
    bundle: {
      dsseEnvelope: {
        payload: Buffer.from(JSON.stringify(payload)).toString('base64'),
      },
    },
  }
}

describe('npm provenance verification', () => {
  it('accepts matching SLSA provenance and npm publish attestations', () => {
    const results = verifyAttestationResponse(
      integrityManifest(),
      { attestations: [envelope(publishStatement()), envelope(provenanceStatement())] },
      expected,
    )
    expect(results).toEqual([{
      subjectName: SUBJECT,
      repository: `https://github.com/${REPOSITORY}`,
      ref: `refs/tags/${TAG}`,
      workflowPath: '.github/workflows/release.yml',
      gitCommit: COMMIT,
      invocationId: 'https://github.com/example/voice/actions/runs/1/attempts/1',
    }])
  })

  it('rejects provenance from another repository, workflow, tag or commit', () => {
    const wrongRepository = envelope(provenanceStatement({ repository: 'https://github.com/other/repo' }))
    expect(() => verifyAttestationResponse(integrityManifest(), { attestations: [wrongRepository] }, expected))
      .toThrow(/repository/)
    const wrongPath = envelope(provenanceStatement({ path: '.github/workflows/other.yml' }))
    expect(() => verifyAttestationResponse(integrityManifest(), { attestations: [wrongPath] }, expected))
      .toThrow(/workflow path/)
    const wrongRef = envelope(provenanceStatement({ ref: 'refs/heads/main' }))
    expect(() => verifyAttestationResponse(integrityManifest(), { attestations: [wrongRef] }, expected))
      .toThrow(/ref is/)
    const wrongCommit = envelope(provenanceStatement({ commit: 'b'.repeat(40) }))
    expect(() => verifyAttestationResponse(integrityManifest(), { attestations: [wrongCommit] }, expected))
      .toThrow(/commit/)
  })

  it('rejects a missing attestation URL, mismatched integrity, or missing SLSA provenance', () => {
    expect(() => verifyPackumentManifest({ name: NAME, version: VERSION, dist: {} }, { name: NAME, version: VERSION }))
      .toThrow(/dist\.attestations/)
    const mismatched = {
      name: NAME,
      version: VERSION,
      dist: {
        integrity: `sha512-${Buffer.from('cd'.repeat(32), 'hex').toString('base64')}`,
        attestations: { url: 'https://registry.npmjs.org/-/npm/v1/attestations/x' },
      },
    }
    expect(() => verifyAttestationResponse(mismatched, { attestations: [envelope(provenanceStatement())] }, expected))
      .toThrow(/sha512/)
    expect(() => verifyAttestationResponse(integrityManifest(), { attestations: [] }, expected))
      .toThrow(/no SLSA provenance/)
    expect(() => verifyAttestationResponse(integrityManifest(), { attestations: [envelope(publishStatement())] }, expected))
      .toThrow(/no SLSA provenance/)
  })

  it('rejects malformed payloads and wrong subjects', () => {
    expect(() => decodeAttestationPayload({})).toThrow(/DSSE payload/)
    const wrongSubject = { ...provenanceStatement(), subject: [{ name: `pkg:npm/${NAME}@0.0.1`, digest: { sha512: DIGEST } }] }
    expect(() => verifyProvenanceStatement(wrongSubject, expected)).toThrow(/subject/)
    const wrongType = { ...provenanceStatement(), predicateType: 'https://slsa.dev/provenance/v0.2' }
    expect(() => verifyProvenanceStatement(wrongType, expected)).toThrow(/predicate type/)
  })
})
