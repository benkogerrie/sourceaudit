import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type InventoryServer = {
  name: string; title: string; description: string; url: string;
  status: "open" | "key_required" | "unreachable" | "no_mcp_answer" | "no_tool_list";
  ms?: number; tools?: number; read_only_tools?: number; tool_names?: string[];
};
export type Inventory = {
  checked_at: string; source: string; registry_entries: number; remote_endpoints: number; checked: number;
  not_checked_host_limit: number; counts: Record<string, number>; servers: InventoryServer[];
};

export function loadInventory(root: string): Inventory | null {
  const path = join(root, "data/inventory/latest.json");
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}
