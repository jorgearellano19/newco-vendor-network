/**
 * Local stdio MCP server for the live product agent (spec 6.1). Exposes ONLY two tools:
 *  - check_expiry(expires_on): pure, uses AS_OF_DATE from env (policy as_of_date), never the clock.
 *  - submit_vendor_draft(draft): zod-validates and writes the draft to DRAFT_OUT. Errors go back to the model.
 * No DB, no network, no approval/verification tool. Started by the CLI via --mcp-config.
 */
import fs from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { VendorDraft } from '@newco/shared';
import { checkExpiry } from '../policy/checkExpiry.js';

const asOf = process.env.AS_OF_DATE;
const draftOut = process.env.DRAFT_OUT;
if (!asOf || !draftOut) {
  console.error('mcp-tools: AS_OF_DATE and DRAFT_OUT are required');
  process.exit(1);
}

const server = new McpServer({ name: 'vendor_tools', version: '1.0.0' });
const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });

server.registerTool('check_expiry', {
  description: 'Compare a credential expiry date (YYYY-MM-DD) with the policy as-of date. Expiry is inclusive. Does not decide approval.',
  inputSchema: { expires_on: z.string().describe('Expiry date as YYYY-MM-DD') },
}, async ({ expires_on }) => text(JSON.stringify(checkExpiry(expires_on, asOf))));

server.registerTool('submit_vendor_draft', {
  description: 'Submit the full vendor DRAFT for staff review. Call exactly once, last. Staff review every field; this approves nothing.',
  inputSchema: VendorDraft.shape,
}, async (input) => {
  const parsed = VendorDraft.safeParse(input);
  if (!parsed.success) return { ...text(`invalid draft: ${z.prettifyError(parsed.error)}`), isError: true };
  fs.writeFileSync(draftOut, JSON.stringify(parsed.data));
  return text('draft received for staff review');
});

await server.connect(new StdioServerTransport());
