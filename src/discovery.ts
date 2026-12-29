import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_URL } from "./engine/types";

export const MCP_SERVER_NAME = "io.github.benkogerrie/sourceaudit";
export const MCP_REMOTE_URL = `${SITE_URL}/mcp`;
export const SERVER_JSON_SCHEMA = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";
export const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
/** Canonical Server Card URL (SEP-2127 / PulseMCP: GET &lt;streamable-http-url&gt;/server-card). */
export const SERVER_CARD_URL = `${SITE_URL}/mcp/server-card`;
/** Additional well-known copy requested for agent directories. */
export const SERVER_CARD_WELL_KNOWN = `${SITE_URL}/.well-known/mcp/server-card.json`;
export const AI_CATALOG_URL = `${SITE_URL}/.well-known/ai-catalog.json`;

const DESCRIPTION =
  "Independent MCP ratings of public AI sources. Five-pillar scores, task checks, official lookups.";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

export function packageVersion(root: string): string {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  if (!pkg.version) throw Error("package.json missing version");
  return pkg.version;
}

function repository() {
  return {
    url: "https://github.com/benkogerrie/sourceaudit",
    source: "github",
    id: "1514330677",
  };
}

export function serverJson(version: string) {
  if (DESCRIPTION.length > 100) throw Error("server.json description exceeds 100 characters");
  return {
    $schema: SERVER_JSON_SCHEMA,
    name: MCP_SERVER_NAME,
    title: "SourceAudit",
    description: DESCRIPTION,
    version,
    websiteUrl: SITE_URL,
    repository: repository(),
    remotes: [
      {
        type: "streamable-http",
        url: MCP_REMOTE_URL,
      },
    ],
  };
}

export function serverCard(version: string) {
  if (DESCRIPTION.length > 100) throw Error("server-card description exceeds 100 characters");
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: MCP_SERVER_NAME,
    title: "SourceAudit",
    description: DESCRIPTION,
    version,
    websiteUrl: SITE_URL,
    repository: repository(),
    remotes: [
      {
        type: "streamable-http",
        url: MCP_REMOTE_URL,
        supportedProtocolVersions: PROTOCOL_VERSIONS,
      },
    ],
  };
}

export function aiCatalog() {
  return {
    specVersion: "1.0",
    host: {
      identifier: SITE_URL,
      displayName: "SourceAudit",
      documentationUrl: `${SITE_URL}/llms.txt`,
    },
    entries: [
      {
        url: SERVER_CARD_URL,
        type: "application/mcp-server-card+json",
        identifier: "urn:air:sourceaudit.org:mcp:sourceaudit",
        description: DESCRIPTION,
        displayName: "SourceAudit",
      },
    ],
  };
}

export function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}
