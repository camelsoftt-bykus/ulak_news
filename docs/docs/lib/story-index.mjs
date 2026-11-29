/**
 * Validate that Gemini story records carry one unique, in-range integer index
 * for every source article. The array may be reordered; mapping is done by index.
 * @param {unknown} stories
 * @param {number} expectedCount
 * @returns {boolean}
 */
export function validateStoryIndexes(stories, expectedCount) {
  if (!Array.isArray(stories) || stories.length !== expectedCount) {
    return false;
  }

  const seen = new Set();

  for (const story of stories) {
    if (story === null || typeof story !== "object" || Array.isArray(story)) {
      return false;
    }

    const index = story.index;
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 1 ||
      index > expectedCount ||
      seen.has(index)
    ) {
      return false;
    }

    seen.add(index);
  }

  return seen.size === expectedCount;
}
