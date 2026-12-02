/** Fields that differ between the saved course and the draft, merged into manually_edited_fields. */
export function mergeEditedFields(
  saved: Record<string, unknown>,
  draft: Record<string, unknown>,
  previous: readonly string[] = [],
  ignore: readonly string[] = ["id", "user_id", "created_at", "last_synced_at", "manually_edited_fields", "literature_list"],
): string[] {
  const out = new Set(previous);
  for (const key of Object.keys(draft)) {
    if (ignore.includes(key)) continue;
    if (JSON.stringify(draft[key] ?? null) !== JSON.stringify(saved[key] ?? null)) out.add(key);
  }
  return [...out];
}
