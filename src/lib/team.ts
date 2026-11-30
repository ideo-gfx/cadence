import type { Profile } from "@/lib/supabase/server";

/** Everyone below `rootId` in the reporting tree, from the profiles we can see. */
export function treeBelow(rootId: string, people: Profile[]) {
  const below = new Set<string>();
  let frontier = [rootId];
  while (frontier.length) {
    const next = people.filter((p) => p.manager_id && frontier.includes(p.manager_id) && !below.has(p.id));
    next.forEach((p) => below.add(p.id));
    frontier = next.map((p) => p.id);
  }
  below.delete(rootId);
  return below;
}
