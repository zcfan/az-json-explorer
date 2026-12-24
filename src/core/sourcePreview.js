import { canParseStringAsJson } from './parseCache.js';
import { previewHtml } from './htmlSource.js';

const languages = [{ name: 'html', preview: previewHtml }];

export function createSourcePreview(value) {
  if (value.length > 1024 * 1024 || canParseStringAsJson(value)) return null;

  try {
    for (const language of languages) {
      const result = language.preview(value);
      if (result) return { language: language.name, ...result };
    }
  } catch {
    // A failed preview must never make the original string unreadable.
  }
  return null;
}
