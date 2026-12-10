import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.js';
import type { Extractor } from './types.js';

const readJson = (rel: string) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

/** Known fixture packets (incl. the injection packet), used to find the fixture draft by exact text. */
export function fixturePackets(): { packet_id: string; vendor_id: string; text: string }[] {
  return [...readJson('fixtures/vendor_packets.json'), readJson('fixtures/injection_packet.json')];
}

/**
 * Deterministic SIMULATED extractor: reads fixtures/drafts.<version>.json, falling back to v2 when the packet is absent.
 * Lookup is by exact packet text (a pasted packet has no id of its own). Unknown text -> throws -> manual form.
 */
export function createFixtureExtractor(defaultVersion: string): Extractor {
  const packets = fixturePackets();
  return {
    async extract({ text, promptVersion }) {
      const key = packets.find((p) => p.text === text)?.packet_id;
      if (!key) throw new Error('fixture mode: no fixture draft for this packet text');
      for (const version of [promptVersion ?? defaultVersion, 'v2']) {
        const file = path.join(ROOT, `fixtures/drafts.${version}.json`);
        if (!fs.existsSync(file)) continue;
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (data.drafts?.[key]) {
          return { draft: data.drafts[key], mode: 'fixture', promptVersion: version, simulated: true,
            controlledMistake: data.controlled_mistake === true };
        }
      }
      throw new Error(`fixture mode: no fixture draft for ${key}`);
    },
  };
}
