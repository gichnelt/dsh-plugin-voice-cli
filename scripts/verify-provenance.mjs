#!/usr/bin/env node
/**
 * Verify that a published version carries an npm provenance attestation
 * matching this repository, the release workflow, the tag and the commit.
 *
 * Usage: node scripts/verify-provenance.mjs v0.3.4 [owner/repo]
 *
 * The release workflow runs this right after `npm publish`; it retries while
 * the registry catches up. It checks:
 *   - the version manifest exists and advertises dist.attestations;
 *   - dist.integrity matches the sha512 subject digest in the attestation;
 *   - the SLSA provenance names this repository, `.github/workflows/release.yml`,
 *     the release tag ref, and the expected git commit (GITHUB_SHA, or the
 *     local tag/HEAD when run by hand);
 *   - the npm publish attestation (when present) names the same package.
 * Cryptographic signature verification is performed separately by
 * `npm audit signatures` in the publish job.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const SLSA_PROVENANCE_V1 = 'https://slsa.dev/provenance/v1'
export const NPM_PUBLISH_ATTESTATION = 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1'
export const RELEASE_WORKFLOW_PATH = '.github/workflows/release.yml'

export function decodeAttestationPayload(attestation) {
  const payload = attestation?.bundle?.dsseEnvelope?.payload
  if (typeof payload !== 'string' || payload === '') {
    throw new Error('attestation has no DSSE payload')
  }
  return JSON.parse(Buffer.from(payload, 'base64').toString('utf8'))
}

/** Verify the integrity binding between the manifest and the attestation. */
export function verifyPackumentManifest(manifest, expected) {
  if (manifest?.name !== expected.name || manifest?.version !== expected.version) {
    throw new Error(`registry manifest is ${manifest?.name}@${manifest?.version}, expected ${expected.name}@${expected.version}`)
  }
  const attestations = manifest?.dist?.attestations
  if (attestations === undefined || typeof attestations?.url !== 'string' || attestations.url === '') {
    throw new Error(`${expected.name}@${expected.version} has no dist.attestations URL`)
  }
  return attestations.url
}

/** Verify the subject digest in one statement against dist.integrity. */
export function verifyIntegrity(manifest, statement, expected) {
  const subjectName = `pkg:npm/${expected.name}@${expected.version}`
  const subject = Array.isArray(statement?.subject)
    ? statement.subject.find(candidate => candidate?.name === subjectName)
    : undefined
  if (subject === undefined) {
    throw new Error(`attestation subject does not name ${subjectName}`)
  }
  const integrity = manifest?.dist?.integrity
  if (typeof integrity !== 'string' || !integrity.startsWith('sha512-')) {
    throw new Error('registry manifest has no sha512 integrity')
  }
  const expectedDigest = Buffer.from(integrity.slice('sha512-'.length), 'base64').toString('hex')
  if (subject.digest?.sha512 !== expectedDigest) {
    throw new Error('attestation subject sha512 does not match dist.integrity')
  }
  return subjectName
}

/** Verify one decoded in-toto statement as SLSA provenance for this release. */
export function verifyProvenanceStatement(statement, expected) {
  if (statement?.predicateType !== SLSA_PROVENANCE_V1) {
    throw new Error(`unexpected provenance predicate type: ${statement?.predicateType}`)
  }
  const subjectName = `pkg:npm/${expected.name}@${expected.version}`
  const subject = Array.isArray(statement.subject)
    ? statement.subject.find(candidate => candidate?.name === subjectName)
    : undefined
  if (subject === undefined) {
    throw new Error(`provenance subject does not name ${subjectName}`)
  }
  const workflow = statement?.predicate?.buildDefinition?.externalParameters?.workflow
  const expectedRepository = `https://github.com/${expected.repository}`
  if (workflow?.repository !== expectedRepository) {
    throw new Error(`provenance repository is ${workflow?.repository}, expected ${expectedRepository}`)
  }
  const expectedPath = expected.workflowPath ?? RELEASE_WORKFLOW_PATH
  if (workflow?.path !== expectedPath) {
    throw new Error(`provenance workflow path is ${workflow?.path}, expected ${expectedPath}`)
  }
  const expectedRef = `refs/tags/${expected.tag}`
  if (workflow?.ref !== expectedRef) {
    throw new Error(`provenance ref is ${workflow?.ref}, expected ${expectedRef}`)
  }
  const dependencies = Array.isArray(statement?.predicate?.buildDefinition?.resolvedDependencies)
    ? statement.predicate.buildDefinition.resolvedDependencies
    : []
  const gitDependency = dependencies.find(dependency =>
    typeof dependency?.uri === 'string' && dependency.uri.startsWith('git+https://github.com/'))
  const gitCommit = gitDependency?.digest?.gitCommit
  if (typeof gitCommit !== 'string' || !/^[0-9a-f]{40}$/i.test(gitCommit)) {
    throw new Error('provenance has no git commit digest')
  }
  if (expected.commit !== undefined && gitCommit.toLowerCase() !== expected.commit.toLowerCase()) {
    throw new Error(`provenance commit is ${gitCommit}, expected ${expected.commit}`)
  }
  return {
    subjectName,
    repository: expectedRepository,
    ref: workflow.ref,
    workflowPath: workflow.path,
    gitCommit,
    invocationId: statement?.predicate?.runDetails?.metadata?.invocationId ?? '',
  }
}

/** Verify the npm publish attestation when npm emits one alongside SLSA. */
export function verifyPublishAttestation(statement, expected) {
  if (statement?.predicateType !== NPM_PUBLISH_ATTESTATION) {
    throw new Error(`unexpected publish attestation predicate type: ${statement?.predicateType}`)
  }
  const subjectName = `pkg:npm/${expected.name}@${expected.version}`
  const subject = Array.isArray(statement.subject)
    ? statement.subject.find(candidate => candidate?.name === subjectName)
    : undefined
  if (subject === undefined) {
    throw new Error(`publish attestation subject does not name ${subjectName}`)
  }
  if (statement?.predicate?.name !== expected.name || statement?.predicate?.version !== expected.version) {
    throw new Error('publish attestation names a different package')
  }
  return subjectName
}

/**
 * Verify a complete attestation response against the expected release.
 * Exported for tests; the CLI main below drives the registry fetch.
 */
export function verifyAttestationResponse(manifest, response, expected) {
  verifyPackumentManifest(manifest, expected)
  const statements = (Array.isArray(response?.attestations) ? response.attestations : [])
    .map(decodeAttestationPayload)
  const provenance = statements.filter(statement => statement?.predicateType === SLSA_PROVENANCE_V1)
  if (provenance.length === 0) throw new Error('no SLSA provenance attestation found')
  const results = provenance.map(statement => verifyProvenanceStatement(statement, expected))
  for (const statement of statements) {
    if (statement?.predicateType === SLSA_PROVENANCE_V1) {
      verifyIntegrity(manifest, statement, expected)
    } else if (statement?.predicateType === NPM_PUBLISH_ATTESTATION) {
      verifyPublishAttestation(statement, expected)
    }
  }
  if (!statements.some(statement => statement?.predicateType === NPM_PUBLISH_ATTESTATION)) {
    console.warn('warning: npm publish attestation not present; SLSA provenance was verified')
  }
  return results
}

function expectedCommitOf(tag) {
  if (typeof process.env.GITHUB_SHA === 'string' && /^[0-9a-f]{40}$/i.test(process.env.GITHUB_SHA)) {
    return process.env.GITHUB_SHA
  }
  for (const args of [['rev-parse', `${tag}^{commit}`], ['rev-parse', 'HEAD']]) {
    try {
      const commit = execFileSync('git', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
      if (/^[0-9a-f]{40}$/i.test(commit)) return commit
    } catch {
      // Try the next source.
    }
  }
  return undefined
}

async function fetchJsonWithRetry(url, attempts = 12, delayMs = 5000) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { accept: 'application/json' } })
      if (response.ok) return await response.json()
      lastError = new Error(`GET ${url} returned HTTP ${response.status}`)
      if (response.status !== 404 && response.status < 500) break
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))
    }
    if (attempt < attempts) await new Promise(resolvePromise => setTimeout(resolvePromise, delayMs))
  }
  throw lastError ?? new Error(`GET ${url} failed`)
}

function repositoryOf(pkg) {
  if (typeof process.env.GITHUB_REPOSITORY === 'string' && process.env.GITHUB_REPOSITORY !== '') {
    return process.env.GITHUB_REPOSITORY
  }
  const url = typeof pkg?.repository?.url === 'string' ? pkg.repository.url : ''
  const match = /github\.com[/:]([^/]+\/[^/.#]+?)(?:\.git)?$/.exec(url)
  return match?.[1]
}

async function main(argv) {
  const tag = argv[0] ?? ''
  if (!/^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(tag)) {
    console.error('usage: verify-provenance.mjs vX.Y.Z [owner/repo]')
    process.exitCode = 2
    return
  }
  const version = tag.slice(1)
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  if (pkg.version !== version) {
    throw new Error(`package.json version ${pkg.version} does not match tag ${tag}`)
  }
  const repository = argv[1] ?? repositoryOf(pkg)
  if (typeof repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error('cannot determine the GitHub repository (pass owner/repo)')
  }
  const commit = expectedCommitOf(tag)
  const registry = process.env.NPM_REGISTRY_URL ?? 'https://registry.npmjs.org'
  const manifestUrl = `${registry}/${encodeURIComponent(pkg.name)}/${encodeURIComponent(version)}`
  console.log(`Verifying ${pkg.name}@${version} provenance in ${repository} (${commit ?? 'commit not known locally'})`)
  const manifest = await fetchJsonWithRetry(manifestUrl)
  const attestationsUrl = verifyPackumentManifest(manifest, { name: pkg.name, version })
  const response = await fetchJsonWithRetry(attestationsUrl)
  const results = verifyAttestationResponse(manifest, response, {
    name: pkg.name,
    version,
    repository,
    tag,
    ...(commit === undefined ? {} : { commit }),
  })
  console.log(`dist.integrity matches attestation subject ${results[0].subjectName}`)
  console.log(`workflow ${results[0].workflowPath} @ ${results[0].ref}`)
  console.log(`commit ${results[0].gitCommit}`)
  if (results[0].invocationId !== '') console.log(`run ${results[0].invocationId}`)
  console.log(`Provenance verified for ${pkg.name}@${version}`)
}

if (process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch(error => {
    console.error(`provenance verification failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
