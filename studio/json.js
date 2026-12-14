export function parseJSON(text, file, fail) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    fail(2, "INVALID_JSON", { file });
  }
  // JSON.parse accepts duplicate keys. Inspect string tokens before using the result.
  const stack = [];
  for (const [token] of text.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}\[\]]/g)) {
    if (token === "{" || token === "[") stack.push(new Set());
    else if (token === "}" || token === "]") stack.pop();
    else if (token.endsWith(":")) {
      const key = JSON.parse(token.slice(0, -1));
      const keys = stack.at(-1);
      if (keys.has(key)) fail(2, "DUPLICATE_KEY", { file });
      if (["__proto__", "prototype", "constructor"].includes(key))
        fail(4, "UNSAFE_KEY", { file });
      keys.add(key);
    }
    if (stack.length > 12) fail(4, "DEPTH_LIMIT", { file });
  }
  return data;
}
