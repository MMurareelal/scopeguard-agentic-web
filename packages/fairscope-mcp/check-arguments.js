/**
 * Check a tool call's arguments against the tool's input schema, so a misspelled or
 * mistyped argument comes back as a reason the calling model can act on. Without this,
 * "budget" in place of "budgetUsd" would be ignored and the answer would be wrong.
 *
 * Covers the JSON Schema keywords the actions use, listed in KEYWORDS. The tests fail when
 * an action starts using another one.
 */

/** Every schema keyword the check handles, or can safely leave alone (description). */
export const KEYWORDS = Object.freeze(["type", "description", "properties", "required", "additionalProperties", "enum", "maxLength", "minLength", "minimum", "maximum", "items", "maxItems"]);

function typeOf(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function hasType(value, type) {
  return type === "integer" ? Number.isInteger(value) : typeOf(value) === type;
}

/**
 * Find the first problem with a value. Reasons name the field, never the value: it can be
 * private text.
 *
 * :param schema: The JSON Schema.
 * :param value: The value to check.
 * :param name: How to name the value in the reason.
 * :return: The reason, or null when the value fits.
 */
export function argumentProblem(schema, value, name = "arguments") {
  if (schema.type && !hasType(value, schema.type)) {
    return `${name} must be of type ${schema.type}, not ${typeOf(value)}.`;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    return `${name} must be one of ${schema.enum.join(", ")}.`;
  }
  if (typeof value === "string") {
    if (value.length > (schema.maxLength ?? Infinity)) return `${name} is ${value.length} characters; at most ${schema.maxLength} are accepted.`;
    if (value.length < (schema.minLength ?? 0)) return `${name} must be at least ${schema.minLength} characters.`;
  }
  if (typeof value === "number") {
    if (value < (schema.minimum ?? -Infinity)) return `${name} must be at least ${schema.minimum}.`;
    if (value > (schema.maximum ?? Infinity)) return `${name} must be at most ${schema.maximum}.`;
  }
  if (schema.type === "array") {
    if (value.length > (schema.maxItems ?? Infinity)) return `${name} takes at most ${schema.maxItems} items.`;
    for (const [i, item] of value.entries()) {
      const problem = schema.items && argumentProblem(schema.items, item, `${name}[${i}]`);
      if (problem) return problem;
    }
  }
  if (schema.type === "object") {
    const properties = schema.properties || {};
    const inside = (key) => (name === "arguments" ? key : `${name}.${key}`);
    for (const key of schema.required || []) {
      if (!Object.hasOwn(value, key)) return `${inside(key)} is required.`;
    }
    for (const [key, item] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) {
        const problem = argumentProblem(properties[key], item, inside(key));
        if (problem) return problem;
      } else if (schema.additionalProperties === false) {
        const known = Object.keys(properties);
        return `${inside(key).slice(0, 80)} is not an argument. ${known.length ? `Use ${known.join(", ")}.` : "This tool takes none."}`;
      }
    }
  }
  return null;
}
