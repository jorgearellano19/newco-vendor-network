import type { VendorDraft } from '@newco/shared';

// Spec §6: one interface for every adapter (fixture, live CLI, ...).
export interface ExtractInput { packetId: string; text: string; promptVersion?: string }
export interface ExtractResult {
  draft: VendorDraft;
  mode: 'fixture' | 'live';
  promptVersion: string;
  model?: string;
  simulated: boolean;
  controlledMistake?: boolean;
  toolChosenByModel?: boolean;
  trace?: unknown;
}
export interface Extractor { extract(p: ExtractInput): Promise<ExtractResult> }
