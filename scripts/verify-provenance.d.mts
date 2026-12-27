/**
 * Types for the npm provenance verifier. The script itself stays plain `.mjs`
 * because the publish job runs it with bare `node` after a checkout, without
 * building the plugin.
 */

export declare const SLSA_PROVENANCE_V1: string
export declare const NPM_PUBLISH_ATTESTATION: string
export declare const RELEASE_WORKFLOW_PATH: string

export interface ProvenanceExpectation {
  name: string
  version: string
  repository: string
  tag: string
  commit?: string
  workflowPath?: string
}

export interface ProvenanceResult {
  subjectName: string
  repository: string
  ref: string
  workflowPath: string
  gitCommit: string
  invocationId: string
}

export declare function decodeAttestationPayload(attestation: unknown): Record<string, unknown>
export declare function verifyPackumentManifest(
  manifest: unknown,
  expected: { name: string; version: string },
): string
export declare function verifyIntegrity(
  manifest: unknown,
  statement: unknown,
  expected: { name: string; version: string },
): string
export declare function verifyProvenanceStatement(
  statement: unknown,
  expected: ProvenanceExpectation,
): ProvenanceResult
export declare function verifyPublishAttestation(
  statement: unknown,
  expected: { name: string; version: string },
): string
export declare function verifyAttestationResponse(
  manifest: unknown,
  response: unknown,
  expected: ProvenanceExpectation,
): ProvenanceResult[]
