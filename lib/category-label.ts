export type NamedCategory = {
  slug: string;
  name: string;
  children?: NamedCategory[];
};

/** Name from the live category tree, including admin renames. */
export function findNamedCategory(nodes: NamedCategory[] | undefined, slug: string | null): string | null {
  if (!slug || !nodes?.length) return null;
  for (const node of nodes) {
    if (node.slug === slug) return node.name;
    const nested = findNamedCategory(node.children, slug);
    if (nested) return nested;
  }
  return null;
}

/** A category and every category under it, from the live tree (admin-added ones included). */
export function categorySubtreeSlugs(nodes: NamedCategory[] | undefined, slug: string | null): string[] {
  if (!slug) return [];
  const walk = (list: NamedCategory[] | undefined): NamedCategory | null => {
    for (const node of list ?? []) {
      if (node.slug === slug) return node;
      const hit = walk(node.children);
      if (hit) return hit;
    }
    return null;
  };
  const found = walk(nodes);
  if (!found) return [slug];
  const out: string[] = [];
  const collect = (node: NamedCategory) => {
    out.push(node.slug);
    for (const child of node.children ?? []) collect(child);
  };
  collect(found);
  return out;
}
