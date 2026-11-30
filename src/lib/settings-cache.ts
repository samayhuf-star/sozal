const store = new Map<string, string>();

export function cachedSetting(key: string) {
  const value = store.get(key)?.trim();
  return value ? value : undefined;
}

export function replaceSettingsCache(rows: { key: string; value: string }[]) {
  store.clear();
  for (const row of rows) {
    const value = row.value.trim();
    if (value) store.set(row.key, value);
  }
}

export function setCachedSetting(key: string, value: string | null) {
  if (value && value.trim()) store.set(key, value.trim());
  else store.delete(key);
}
