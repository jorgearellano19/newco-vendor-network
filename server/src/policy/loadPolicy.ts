import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ROOT } from '../config.js';

export const Policy = z.object({
  as_of_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  target_service_area: z.string().min(1),
  service_categories: z.array(z.string()).min(1),
  license_required_categories: z.array(z.string()),
  approval_requirements: z.array(z.string()),
}).passthrough();
export type Policy = z.infer<typeof Policy>;

/** fixtures/demo_policy.json, validated. as_of_date is the ONLY "today" used for policy decisions. */
export function loadPolicy(file = path.join(ROOT, 'fixtures/demo_policy.json')): Policy {
  return Policy.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}
