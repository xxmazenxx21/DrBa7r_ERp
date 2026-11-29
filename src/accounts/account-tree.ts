/** An account with its sub-accounts (nested). */
export type AccountNode<T> = T & { children: AccountNode<T>[] };

/**
 * Turns a flat list of accounts (ONE query) into the tree, in memory.
 * Pass the rows ordered by code: children then come out in code order too.
 * A row whose parent is not in the list (the 5 roots: parentId null) is a root.
 */
export function buildTree<T extends { id: string; parentId: string | null }>(
  rows: T[],
): AccountNode<T>[] {
  const nodes = new Map<string, AccountNode<T>>();
  for (const row of rows) nodes.set(row.id, { ...row, children: [] });

  const roots: AccountNode<T>[] = [];
  for (const row of rows) {
    const node = nodes.get(row.id)!;
    const parent = row.parentId ? nodes.get(row.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}
